import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException
} from '@nestjs/common'
import { randomInt, randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { DatabaseService } from '../database/database.service.js'
import { getDistanceInMeters } from '../location/distance-in-meters.helper.js'
import { WORLD_INTERACTION_RADIUS_METERS } from '../location/world-interaction.constants.js'
import { reverseGeocodeCity } from './reverse-geocode-city.helper.js'
import {
  GAMEPLAY_SPECIES,
  type GameplayEncounterData
} from './gameplay-catalog.js'
import {
  createAccessPointProfile,
  createCaptureProfile
} from './gameplay-progression.helper.js'

type PlayerRow = { id: string; state: Record<string, unknown> }
type SpawnRow = {
  id: string
  species_id: string
  latitude: number
  longitude: number
  expires_at: Date | string
  encounter_data: GameplayEncounterData
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function getPlayerCollection(state: Record<string, unknown>) {
  return Array.isArray(state.collection) ? state.collection : []
}

function getSpawnState(state: Record<string, unknown>) {
  const value = asRecord(state.spawnState)

  return {
    ...value,
    encounters: { ...asRecord(value.encounters) },
    dismissed: { ...asRecord(value.dismissed) }
  }
}

@Injectable()
export class GameplayActionsService {
  constructor(private readonly database: DatabaseService) {}

  private async lockPlayer(
    userId: string,
    client: PoolClient
  ): Promise<PlayerRow> {
    await client.query(
      `INSERT INTO players (auth_user_id, state)
       VALUES ($1, '{}'::jsonb)
       ON CONFLICT (auth_user_id) DO NOTHING`,
      [userId]
    )

    const result = await client.query<PlayerRow>(
      'SELECT id, state FROM players WHERE auth_user_id = $1 FOR UPDATE',
      [userId]
    )
    const player = result.rows[0]

    if (!player) {
      throw new UnauthorizedException('Jogador não encontrado.')
    }

    return player
  }

  async captureSpawn(userId: string, spawnId: string, noErrors: boolean) {
    if (!spawnId.trim()) {
      throw new BadRequestException('Spawn inválido.')
    }

    const previousCapture = await this.database.query<{ id: string }>(
      `SELECT captures.id
       FROM player_captures AS captures
       INNER JOIN players ON players.id = captures.player_id
       WHERE players.auth_user_id = $1 AND captures.spawn_id = $2
       LIMIT 1`,
      [userId, spawnId]
    )
    let city: string | undefined

    if (!previousCapture.rows[0]) {
      const spawnPreview = await this.database.query<{
        latitude: number
        longitude: number
      }>(
        `SELECT latitude, longitude
         FROM spawn_instances
         WHERE id = $1 AND expires_at > NOW()`,
        [spawnId]
      )
      const preview = spawnPreview.rows[0]

      if (!preview) {
        throw new NotFoundException('Este spawn não está mais disponível.')
      }

      city =
        (await reverseGeocodeCity(preview.latitude, preview.longitude)) ??
        undefined
    }

    return this.database.transaction(async (client) => {
      const player = await this.lockPlayer(userId, client)
      const existing = await client.query<{ result: Record<string, unknown> }>(
        'SELECT result FROM player_captures WHERE player_id = $1 AND spawn_id = $2',
        [player.id, spawnId]
      )

      if (existing.rows[0]) {
        return {
          ...existing.rows[0].result,
          state: player.state,
          replayed: true
        }
      }

      const spawnResult = await client.query<SpawnRow>(
        `SELECT id, species_id, latitude, longitude, expires_at, encounter_data
         FROM spawn_instances
         WHERE id = $1 AND expires_at > NOW()
         FOR SHARE`,
        [spawnId]
      )
      const spawn = spawnResult.rows[0]

      if (!spawn) {
        throw new NotFoundException('Este spawn não está mais disponível.')
      }

      const sightingResult = await client.query<{ seen_at: Date | string }>(
        `SELECT seen_at
         FROM player_spawn_sightings
         WHERE player_id = $1 AND spawn_id = $2
         FOR SHARE`,
        [player.id, spawnId]
      )

      if (!sightingResult.rows[0]) {
        throw new NotFoundException(
          'Este spawn não foi apresentado ao jogador.'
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
          latitude: spawn.latitude,
          longitude: spawn.longitude
        }) > WORLD_INTERACTION_RADIUS_METERS
      ) {
        throw new ForbiddenException(
          'O Digimon está fora do alcance de captura.'
        )
      }

      const species = GAMEPLAY_SPECIES[spawn.species_id]

      if (!species) {
        throw new ConflictException(
          'A espécie deste spawn não possui configuração de gameplay.'
        )
      }

      const encounter = spawn.encounter_data

      if (
        !encounter ||
        !Number.isFinite(encounter.level) ||
        !encounter.ivs ||
        !encounter.fastAttack ||
        !encounter.chargedAttack
      ) {
        throw new ConflictException(
          'Os dados deste encontro ainda não estão disponíveis.'
        )
      }

      const capturedAt = Date.now()
      const digimon = {
        id: `${spawn.id}-${randomUUID()}`,
        speciesId: species.id,
        name: species.name,
        capturedAt,
        level: encounter.level,
        ivs: encounter.ivs,
        fastAttack: encounter.fastAttack,
        chargedAttack: encounter.chargedAttack,
        ...(city ? { city } : {})
      }
      const codeFragments = randomInt(
        species.codeFragmentDrop.min,
        species.codeFragmentDrop.max + 1
      )
      const currentState = asRecord(player.state)
      const profile = asRecord(currentState.profile)

      if (
        !Object.keys(profile).length ||
        typeof profile.name !== 'string' ||
        !profile.name.trim()
      ) {
        throw new ConflictException(
          'O jogador precisa ter um nome antes de capturar Digimons.'
        )
      }

      const { profile: nextProfile, rewards } = createCaptureProfile(
        profile,
        species.id,
        species.fields,
        species.attribute,
        species.patternDropChance,
        codeFragments,
        new Date(capturedAt),
        noErrors
      )
      const spawnState = getSpawnState(currentState)
      const encounters = asRecord(spawnState.encounters)
      const dismissed = asRecord(spawnState.dismissed)

      delete encounters[spawn.id]
      dismissed[spawn.id] = new Date(spawn.expires_at).getTime()

      const nextState = {
        ...currentState,
        profile: nextProfile,
        collection: [...getPlayerCollection(currentState), digimon],
        spawnState: { ...spawnState, encounters, dismissed }
      }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const result = { digimon, rewards }

      await client.query(
        'INSERT INTO player_captures (player_id, spawn_id, result) VALUES ($1, $2, $3::jsonb)',
        [player.id, spawnId, JSON.stringify(result)]
      )

      return { ...result, state: updated.rows[0].state, replayed: false }
    })
  }

  async collectAccessPoint(
    userId: string,
    accessPointId: string,
    idempotencyKey: string
  ) {
    if (!accessPointId.trim()) {
      throw new BadRequestException('Access Point inválido.')
    }

    if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(idempotencyKey ?? '')) {
      throw new BadRequestException('Chave de idempotência inválida.')
    }

    return this.database.transaction(async (client) => {
      const player = await this.lockPlayer(userId, client)
      const previousRequest = await client.query<{
        access_point_id: string
        result: Record<string, unknown>
      }>(
        'SELECT access_point_id, result FROM player_access_point_interactions WHERE player_id = $1 AND idempotency_key = $2',
        [player.id, idempotencyKey]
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
      const existing = await client.query<{
        collected_at: Date | string
        result: Record<string, unknown>
      }>(
        'SELECT collected_at, result FROM player_access_point_interactions WHERE player_id = $1 AND access_point_id = $2 ORDER BY collected_at DESC LIMIT 1',
        [player.id, accessPointId]
      )
      const lastInteraction = existing.rows[0]
      const cooldownMs = 5 * 60 * 1000

      if (lastInteraction) {
        const collectedAt = new Date(lastInteraction.collected_at).getTime()

        if (nowMs - collectedAt < cooldownMs) {
          await client.query(
            `INSERT INTO player_access_point_interactions
               (player_id, idempotency_key, access_point_id, collected_at, result)
             VALUES ($1, $2, $3, $4, $5::jsonb)`,
            [
              player.id,
              idempotencyKey,
              accessPointId,
              lastInteraction.collected_at,
              JSON.stringify(lastInteraction.result)
            ]
          )

          return {
            ...lastInteraction.result,
            state: player.state,
            replayed: true
          }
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
      const { profile: nextProfile, rewards } = createAccessPointProfile(
        profile,
        accessPointId,
        cooldownUntil,
        now
      )
      const nextState = { ...currentState, profile: nextProfile }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const result = { cooldownUntil, rewards }

      await client.query(
        `INSERT INTO player_access_point_interactions
           (player_id, idempotency_key, access_point_id, collected_at, result)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [player.id, idempotencyKey, accessPointId, now, JSON.stringify(result)]
      )

      return { ...result, state: updated.rows[0].state, replayed: false }
    })
  }
}
