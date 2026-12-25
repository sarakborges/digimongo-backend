import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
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
      if (previous) return previous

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
      const mandatoryRequirement = mandatoryRequirements[0]
      if (
        mandatoryRequirements.length !== 1 ||
        !mandatoryRequirement ||
        mandatoryRequirement.type !== 'digitalEnergy' ||
        mandatoryRequirement.resourceId !== 'digitalEnergy' ||
        mandatoryRequirement.amountPerUnit !== 5000 ||
        mandatoryRequirement.percentage !== 0
      ) {
        throw new ConflictException(
          'O Pattern não possui o custo obrigatório de evolução válido.'
        )
      }

      const mandatorySelection = composition.filter(
        (selected) =>
          selected.type === mandatoryRequirement.type &&
          selected.resourceId === mandatoryRequirement.resourceId
      )
      if (
        mandatorySelection.length !== 1 ||
        mandatorySelection[0].quantity !== 1
      ) {
        throw new BadRequestException(
          'A composição precisa incluir os 5.000 de Digital Energy obrigatórios.'
        )
      }

      const profile = asRecord(currentState.profile)
      const speciesCodes = { ...asRecord(profile.speciesCodes) }
      const fieldCodes = { ...asRecord(profile.fieldCodes) }
      const attributeCodes = { ...asRecord(profile.attributeCodes) }
      let digitalEnergy = Number(profile.digitalEnergy) || 0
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
        }

        if (!Number.isSafeInteger(amount) || available < amount) {
          throw new ConflictException(
            'Recursos insuficientes para concluir a evolução.'
          )
        }

        if (requirement.type === 'digitalEnergy') {
          digitalEnergy -= amount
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
        replayed: false
      }
    })
  }
}
