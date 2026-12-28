import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import type { PoolClient } from 'pg'
import {
  GAMEPLAY_PATTERNS,
  GAMEPLAY_SPECIES,
  selectGameplayAttacks
} from './gameplay-catalog.js'
import {
  asRecord,
  getPlayerCollection,
  validateGameplayActionIdempotencyKey
} from './player-gameplay.helper.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'

type EvolutionSelection = {
  type: string
  resourceId: string
  quantity: number
}

type InventoryRow = {
  item_id: string
  quantity: number
}

function parseComposition(value: string): EvolutionSelection[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new BadRequestException('A composição de evolução é inválida.')
  }

  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > 32 ||
    !parsed.every(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.type === 'string' &&
        typeof item.resourceId === 'string' &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0
    )
  ) {
    throw new BadRequestException('A composição de evolução é inválida.')
  }

  return parsed as EvolutionSelection[]
}

@Injectable()
export class PlayerDigimonEvolutionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PlayerGameplayRepository
  ) {}

  private async getInventory(playerId: string, client: PoolClient) {
    const result = await client.query<InventoryRow>(
      "SELECT item_id, quantity FROM player_inventory WHERE player_id = $1 AND item_id <> 'gift' ORDER BY item_id",
      [playerId]
    )

    return {
      items: result.rows.map((row) => ({
        itemId: row.item_id,
        quantity: Number(row.quantity)
      }))
    }
  }

  async evolveDigimon(
    userId: string,
    digimonId: string,
    patternId: string,
    compositionJson: string,
    idempotencyKey: string
  ) {
    const targetId = digimonId.trim()
    const key = validateGameplayActionIdempotencyKey(idempotencyKey)
    if (!targetId || !patternId.trim()) {
      throw new BadRequestException('A evolução solicitada é inválida.')
    }
    const composition = parseComposition(compositionJson)

    return this.database.transaction(async (client) => {
      const player = await this.repository.lockPlayer(userId, client)
      const previous = await this.repository.findActionReceipt(
        client,
        player.id,
        'digimon-evolve',
        targetId,
        key,
        player.state
      )
      if (previous) {
        return {
          ...previous,
          inventory: await this.getInventory(player.id, client)
        }
      }

      const currentState = asRecord(player.state)
      const collection = getPlayerCollection(currentState)
      const digimonIndex = collection.findIndex(
        (item) => asRecord(item).id === targetId
      )
      if (digimonIndex < 0) {
        throw new NotFoundException('Digimon não encontrado na coleção.')
      }

      const digimon = asRecord(collection[digimonIndex])
      const sourceSpeciesId =
        typeof digimon.speciesId === 'string' ? digimon.speciesId : ''
      const sourceSpecies = GAMEPLAY_SPECIES[sourceSpeciesId]
      const pattern = GAMEPLAY_PATTERNS[patternId]
      const targetSpecies = pattern
        ? GAMEPLAY_SPECIES[pattern.targetSpeciesId]
        : undefined

      if (
        !sourceSpecies ||
        !pattern ||
        !sourceSpecies.patternIds?.includes(patternId) ||
        !targetSpecies
      ) {
        throw new ConflictException(
          'Este Digimon não possui esse Pattern de evolução.'
        )
      }

      const mandatoryRequirements = pattern.requirements.filter(
        (requirement) => requirement.mandatory
      )
      const energyRequirements = pattern.requirements.filter(
        (requirement) => requirement.type === 'digitalEnergy'
      )
      const itemRequirements = pattern.requirements.filter(
        (requirement) => requirement.type === 'item'
      )
      const energyRequirement = energyRequirements[0]
      if (
        energyRequirements.length !== 1 ||
        !energyRequirement?.mandatory ||
        energyRequirement.resourceId !== 'digitalEnergy' ||
        mandatoryRequirements.length !== 1 + itemRequirements.length ||
        mandatoryRequirements.some(
          (requirement) =>
            requirement.percentage !== 0 ||
            !Number.isSafeInteger(requirement.amountPerUnit) ||
            requirement.amountPerUnit <= 0 ||
            (requirement.type === 'digitalEnergy'
              ? requirement.resourceId !== 'digitalEnergy'
              : requirement.type !== 'item')
        ) ||
        itemRequirements.some((requirement) => !requirement.mandatory)
      ) {
        throw new ConflictException(
          'O Pattern não possui os materiais obrigatórios de evolução válidos.'
        )
      }

      const hasAllMandatorySelections = mandatoryRequirements.every(
        (requirement) => {
          const selected = composition.filter(
            (item) =>
              item.type === requirement.type &&
              item.resourceId === requirement.resourceId
          )
          return selected.length === 1 && selected[0].quantity === 1
        }
      )
      if (!hasAllMandatorySelections) {
        throw new BadRequestException(
          'A composição precisa incluir todos os materiais obrigatórios.'
        )
      }

      const profile = asRecord(currentState.profile)
      const speciesCodes = { ...asRecord(profile.speciesCodes) }
      const fieldCodes = { ...asRecord(profile.fieldCodes) }
      const attributeCodes = { ...asRecord(profile.attributeCodes) }
      let digitalEnergy = Number(profile.digitalEnergy) || 0
      const itemIds = itemRequirements.map(
        (requirement) => requirement.resourceId
      )
      const itemInventory = itemIds.length
        ? await client.query<InventoryRow>(
            'SELECT item_id, quantity FROM player_inventory WHERE player_id = $1 AND item_id = ANY($2::text[]) FOR UPDATE',
            [player.id, itemIds]
          )
        : { rows: [] as InventoryRow[] }
      const itemQuantities = new Map(
        itemInventory.rows.map((row) => [row.item_id, Number(row.quantity)])
      )
      const usedRequirements = new Set<string>()
      let contributionPercent = 0
      const consumed: Record<string, unknown>[] = []

      for (const selected of composition) {
        const keyForRequirement = selected.type + ':' + selected.resourceId
        const requirement = pattern.requirements.find(
          (item) =>
            item.type === selected.type &&
            item.resourceId === selected.resourceId
        )
        if (!requirement || usedRequirements.has(keyForRequirement)) {
          throw new BadRequestException(
            'A composição contém um requisito inválido ou repetido.'
          )
        }
        usedRequirements.add(keyForRequirement)

        const amount = selected.quantity * requirement.amountPerUnit
        let available = 0
        let resourceMap: Record<string, unknown> | null = null

        switch (requirement.type) {
          case 'digitalEnergy':
            available = digitalEnergy
            break
          case 'fieldCode':
            resourceMap = fieldCodes
            available = Number(fieldCodes[requirement.resourceId]) || 0
            break
          case 'attributeCode':
            resourceMap = attributeCodes
            available = Number(attributeCodes[requirement.resourceId]) || 0
            break
          case 'speciesCode':
            resourceMap = speciesCodes
            available = Number(speciesCodes[requirement.resourceId]) || 0
            break
          case 'item':
            available = itemQuantities.get(requirement.resourceId) ?? 0
            break
        }

        if (!Number.isSafeInteger(amount) || available < amount) {
          throw new ConflictException(
            'Recursos insuficientes para concluir a evolução.'
          )
        }

        if (requirement.type === 'digitalEnergy') {
          digitalEnergy -= amount
        } else if (requirement.type === 'item') {
          const remaining = available - amount
          itemQuantities.set(requirement.resourceId, remaining)
          if (remaining === 0) {
            await client.query(
              'DELETE FROM player_inventory WHERE player_id = $1 AND item_id = $2',
              [player.id, requirement.resourceId]
            )
          } else {
            await client.query(
              'UPDATE player_inventory SET quantity = $3, updated_at = NOW() WHERE player_id = $1 AND item_id = $2',
              [player.id, requirement.resourceId, remaining]
            )
          }
        } else if (resourceMap) {
          resourceMap[requirement.resourceId] = available - amount
        }

        contributionPercent += selected.quantity * requirement.percentage
        consumed.push({
          type: requirement.type,
          resourceId: requirement.resourceId,
          quantity: amount,
          contributionPercent: selected.quantity * requirement.percentage
        })
      }

      if (contributionPercent < 100) {
        throw new ConflictException(
          'A composição precisa alcançar pelo menos 100% de progresso.'
        )
      }

      let attacks: ReturnType<typeof selectGameplayAttacks>
      try {
        attacks = selectGameplayAttacks(targetSpecies.attackIds)
      } catch {
        throw new ConflictException(
          'A forma de destino não possui ataques válidos.'
        )
      }

      const nextProfile = {
        ...profile,
        digitalEnergy,
        speciesCodes,
        fieldCodes,
        attributeCodes
      }
      const nextCollection = collection.map((item, index) =>
        index === digimonIndex
          ? {
              ...asRecord(item),
              speciesId: targetSpecies.id,
              name: targetSpecies.name,
              ...attacks
            }
          : item
      )
      const nextState = {
        ...currentState,
        profile: nextProfile,
        collection: nextCollection
      }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const actionResult = {
        digimonId: targetId,
        fromSpeciesId: sourceSpeciesId,
        toSpeciesId: targetSpecies.id,
        patternId,
        contributionPercent,
        consumed
      }
      const inventory = await this.getInventory(player.id, client)
      await this.repository.saveActionReceipt(
        client,
        player.id,
        'digimon-evolve',
        targetId,
        key,
        actionResult
      )

      return {
        ...actionResult,
        state: updated.rows[0].state,
        inventory,
        replayed: false
      }
    })
  }
}
