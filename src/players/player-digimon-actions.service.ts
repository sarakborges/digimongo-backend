import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import {
  asRecord,
  getPlayerCollection,
  validateGameplayActionIdempotencyKey
} from './player-gameplay.helper.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'

@Injectable()
export class PlayerDigimonActionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PlayerGameplayRepository
  ) {}

  async decomposeDigimon(
    userId: string,
    digimonId: string,
    idempotencyKey: string
  ) {
    const targetId = digimonId.trim()
    if (!targetId) throw new BadRequestException('Digimon inválido.')
    const key = validateGameplayActionIdempotencyKey(idempotencyKey)

    return this.database.transaction(async (client) => {
      const player = await this.repository.lockPlayer(userId, client)
      const previous = await this.repository.findActionReceipt(
        client,
        player.id,
        'digimon-decompose',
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
      const speciesId =
        typeof digimon.speciesId === 'string' ? digimon.speciesId.trim() : ''
      if (!speciesId) {
        throw new ConflictException('A espécie deste Digimon é inválida.')
      }

      const profile = asRecord(currentState.profile)
      const speciesCodes = asRecord(profile.speciesCodes)
      const nextState = {
        ...currentState,
        profile: {
          ...profile,
          speciesCodes: {
            ...speciesCodes,
            [speciesId]: (Number(speciesCodes[speciesId]) || 0) + 1
          }
        },
        collection: collection.filter((_, index) => index !== digimonIndex)
      }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const actionResult = {
        digimonId: targetId,
        speciesId,
        rewards: { speciesCode: 1 }
      }
      await this.repository.saveActionReceipt(
        client,
        player.id,
        'digimon-decompose',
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

  async powerUpDigimon(
    userId: string,
    digimonId: string,
    idempotencyKey: string
  ) {
    const targetId = digimonId.trim()
    if (!targetId) throw new BadRequestException('Digimon inválido.')
    const key = validateGameplayActionIdempotencyKey(idempotencyKey)

    return this.database.transaction(async (client) => {
      const player = await this.repository.lockPlayer(userId, client)
      const previous = await this.repository.findActionReceipt(
        client,
        player.id,
        'digimon-power-up',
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
      const speciesId =
        typeof digimon.speciesId === 'string' ? digimon.speciesId.trim() : ''
      const currentLevel =
        digimon.level === undefined ? 1 : Number(digimon.level)

      if (
        !speciesId ||
        !Number.isFinite(currentLevel) ||
        currentLevel < 1 ||
        currentLevel >= 50 ||
        !Number.isInteger(currentLevel * 2)
      ) {
        throw new ConflictException(
          'Este Digimon não pode receber outro Power Up.'
        )
      }

      const levelTier = Math.min(Math.floor((currentLevel - 1) / 10), 4)
      const digitalEnergyCost = 100 * (levelTier + 1)
      const speciesCodeCost = 1 * (levelTier + 1)
      const profile = asRecord(currentState.profile)
      const digitalEnergy = Number(profile.digitalEnergy) || 0
      const speciesCodes = asRecord(profile.speciesCodes)
      const speciesCodeCount = Number(speciesCodes[speciesId]) || 0

      if (
        digitalEnergy < digitalEnergyCost ||
        speciesCodeCount < speciesCodeCost
      ) {
        throw new ConflictException('Recursos insuficientes para Power Up.')
      }

      const nextLevel = currentLevel + 0.5
      const nextState = {
        ...currentState,
        profile: {
          ...profile,
          digitalEnergy: digitalEnergy - digitalEnergyCost,
          speciesCodes: {
            ...speciesCodes,
            [speciesId]: speciesCodeCount - speciesCodeCost
          }
        },
        collection: collection.map((item, index) =>
          index === digimonIndex
            ? { ...asRecord(item), level: nextLevel }
            : item
        )
      }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const actionResult = {
        digimonId: targetId,
        speciesId,
        previousLevel: currentLevel,
        level: nextLevel,
        cost: {
          digitalEnergy: digitalEnergyCost,
          speciesCode: speciesCodeCost
        }
      }
      await this.repository.saveActionReceipt(
        client,
        player.id,
        'digimon-power-up',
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

  async renameDigimon(userId: string, digimonId: string, nickname: string) {
    const targetId = digimonId.trim()
    const normalizedNickname = nickname.trim()
    if (!targetId) throw new BadRequestException('Digimon inválido.')
    if (normalizedNickname.length > 24) {
      throw new BadRequestException('O apelido deve ter até 24 caracteres.')
    }

    return this.database.transaction(async (client) => {
      const player = await this.repository.lockPlayer(userId, client)
      const currentState = asRecord(player.state)
      const collection = getPlayerCollection(currentState)
      const digimonIndex = collection.findIndex(
        (item) => asRecord(item).id === targetId
      )
      if (digimonIndex < 0) {
        throw new NotFoundException('Digimon não encontrado na coleção.')
      }

      const nextCollection = collection.map((item, index) => {
        if (index !== digimonIndex) return item

        const updatedDigimon = { ...asRecord(item) }
        if (normalizedNickname) {
          updatedDigimon.nickname = normalizedNickname
        } else {
          delete updatedDigimon.nickname
        }

        return updatedDigimon
      })
      const nextState = { ...currentState, collection: nextCollection }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )

      return {
        digimonId: targetId,
        nickname: normalizedNickname || null,
        state: updated.rows[0].state
      }
    })
  }
}
