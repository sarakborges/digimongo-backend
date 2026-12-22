import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { getDistanceInMeters } from '../location/distance-in-meters.helper.js'
import { WORLD_INTERACTION_RADIUS_METERS } from '../location/world-interaction.constants.js'
import { createAccessPointProfile } from './gameplay-progression.helper.js'
import {
  asRecord,
  validateGameplayActionIdempotencyKey
} from './player-gameplay.helper.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'
import { createPlayerDigitama } from './create-player-digitama.helper.js'

const MAX_PLAYER_DIGITAMAS = 9
const MAX_PLAYER_GIFTS = 20

@Injectable()
export class PlayerAccessPointActionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PlayerGameplayRepository
  ) {}

  async collectAccessPoint(
    userId: string,
    accessPointId: string,
    idempotencyKey: string
  ) {
    if (!accessPointId.trim()) {
      throw new BadRequestException('Access Point inválido.')
    }

    const key = validateGameplayActionIdempotencyKey(idempotencyKey)

    return this.database.transaction(async (client) => {
      const player = await this.repository.lockPlayer(userId, client)
      const previousRequest = await client.query<{
        access_point_id: string
        result: Record<string, unknown>
      }>(
        'SELECT access_point_id, result FROM player_access_point_interactions WHERE player_id = $1 AND idempotency_key = $2',
        [player.id, key]
      )

      if (previousRequest.rows[0]) {
        if (previousRequest.rows[0].access_point_id !== accessPointId) {
          throw new ConflictException(
            'A chave de idempotência já foi usada em outra ação.'
          )
        }

        return {
          ...previousRequest.rows[0].result,
          state: player.state,
          replayed: true
        }
      }
      const pointResult = await client.query<{
        id: string
        latitude: number
        longitude: number
      }>(
        'SELECT id, latitude, longitude FROM access_points WHERE id = $1 AND available = TRUE',
        [accessPointId]
      )

      const point = pointResult.rows[0]

      if (!point) {
        throw new NotFoundException(
          'Access Point não encontrado ou indisponível.'
        )
      }

      const presenceResult = await client.query<{
        latitude: number
        longitude: number
      }>(
        `SELECT latitude, longitude
         FROM player_world_presence
         WHERE player_id = $1
           AND recorded_at >= NOW() - INTERVAL '45 seconds'
         FOR SHARE`,
        [player.id]
      )
      const presence = presenceResult.rows[0]

      if (!presence) {
        throw new ConflictException(
          'A posição do jogador está desatualizada. Aguarde a atualização da localização.'
        )
      }

      if (
        getDistanceInMeters(presence, {
          latitude: point.latitude,
          longitude: point.longitude
        }) > WORLD_INTERACTION_RADIUS_METERS
      ) {
        throw new ForbiddenException(
          'O Access Point está fora do alcance de coleta.'
        )
      }

      const now = new Date()
      const nowMs = now.getTime()
      const existing = await client.query<{ collected_at: Date | string }>(
        'SELECT collected_at FROM player_access_point_interactions WHERE player_id = $1 AND access_point_id = $2 ORDER BY collected_at DESC LIMIT 1',
        [player.id, accessPointId]
      )
      const lastInteraction = existing.rows[0]
      const cooldownMs = 5 * 60 * 1000

      if (lastInteraction) {
        const collectedAt = new Date(lastInteraction.collected_at).getTime()

        if (nowMs - collectedAt < cooldownMs) {
          throw new ConflictException(
            'Este Access Point ainda está em cooldown.'
          )
        }
      }

      const currentState = asRecord(player.state)
      const profile = asRecord(currentState.profile)

      if (
        !Object.keys(profile).length ||
        typeof profile.name !== 'string' ||
        !profile.name.trim()
      ) {
        throw new ConflictException(
          'O jogador precisa ter um nome antes de interagir com Access Points.'
        )
      }

      const existingCooldowns = asRecord(profile.pointOfInterestCooldowns)
      const cooldownFromProfile = Number(existingCooldowns[accessPointId]) || 0

      if (cooldownFromProfile > nowMs) {
        throw new ConflictException('Este Access Point ainda está em cooldown.')
      }

      const cooldownUntil = nowMs + cooldownMs
      const { profile: progressedProfile, rewards } = createAccessPointProfile(
        profile,
        accessPointId,
        cooldownUntil,
        now
      )
      const currentAvailableGifts = Math.min(
        MAX_PLAYER_GIFTS,
        Math.max(0, Math.floor(Number(profile.availableGifts) || 0))
      )
      const nextAvailableGifts = Math.min(
        MAX_PLAYER_GIFTS,
        currentAvailableGifts + 1
      )
      const grantedGifts = nextAvailableGifts - currentAvailableGifts
      const nextProfile = {
        ...progressedProfile,
        availableGifts: nextAvailableGifts
      }
      const storedDigitamas = Array.isArray(currentState.digitamas)
        ? currentState.digitamas
        : []
      const digitama =
        storedDigitamas.length < MAX_PLAYER_DIGITAMAS
          ? createPlayerDigitama(nowMs)
          : null
      const digitamas = digitama
        ? [...storedDigitamas, digitama]
        : storedDigitamas
      const nextState = { ...currentState, profile: nextProfile, digitamas }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const itemRewards =
        grantedGifts > 0
          ? [
              {
                itemId: 'gift',
                quantity: grantedGifts,
                totalQuantity: nextAvailableGifts,
                maxQuantity: MAX_PLAYER_GIFTS
              }
            ]
          : []
      const result = {
        cooldownUntil,
        rewards: {
          ...rewards,
          items: itemRewards,
          digitamas: digitama ? [digitama] : []
        }
      }

      await client.query(
        `INSERT INTO player_access_point_interactions
           (player_id, idempotency_key, access_point_id, collected_at, result)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [player.id, key, accessPointId, now, JSON.stringify(result)]
      )

      return { ...result, state: updated.rows[0].state, replayed: false }
    })
  }
}
