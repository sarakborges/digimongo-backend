import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { randomInt, randomUUID } from 'node:crypto'
import { DatabaseService } from '../database/database.service.js'
import { SPAWN_CAPTURE_GRACE_SECONDS } from '../spawns/spawn.constants.js'
import { getDistanceInMeters } from '../location/distance-in-meters.helper.js'
import { WORLD_INTERACTION_RADIUS_METERS } from '../location/world-interaction.constants.js'
import { reverseGeocodeCity } from './reverse-geocode-city.helper.js'
import {
  GAMEPLAY_SPECIES,
  type GameplayEncounterData
} from './gameplay-catalog.js'
import {
  createCaptureProfile,
  normalizePlayerDailyStreaks
} from './gameplay-progression.helper.js'
import { normalizePlayerProfileStatistics } from './player-profile-statistics.helper.js'
import {
  asRecord,
  getPlayerCollection,
  getSpawnState
} from './player-gameplay.helper.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'

type SpawnRow = {
  id: string
  species_id: string
  latitude: number
  longitude: number
  expires_at: Date | string
  encounter_data: GameplayEncounterData
}

@Injectable()
export class PlayerCaptureActionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PlayerGameplayRepository
  ) {}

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
        player_latitude: number
        player_longitude: number
      }>(
        `SELECT spawn.latitude, spawn.longitude,
                presence.latitude AS player_latitude,
                presence.longitude AS player_longitude
         FROM spawn_instances AS spawn
         INNER JOIN players ON players.auth_user_id = $1
         INNER JOIN player_spawn_sightings AS sightings
           ON sightings.player_id = players.id AND sightings.spawn_id = spawn.id
         INNER JOIN player_world_presence AS presence
           ON presence.player_id = players.id
          AND presence.recorded_at >= NOW() - INTERVAL '45 seconds'
         WHERE spawn.id = $2
           AND spawn.expires_at > NOW() - ($3::int * INTERVAL '1 second')`,
        [userId, spawnId, SPAWN_CAPTURE_GRACE_SECONDS]
      )
      const preview = spawnPreview.rows[0]

      if (
        preview &&
        getDistanceInMeters(
          {
            latitude: preview.player_latitude,
            longitude: preview.player_longitude
          },
          { latitude: preview.latitude, longitude: preview.longitude }
        ) <= WORLD_INTERACTION_RADIUS_METERS
      ) {
        city =
          (await reverseGeocodeCity(preview.latitude, preview.longitude)) ??
          undefined
      }
    }

    return this.database.transaction(async (client) => {
      const player = await this.repository.lockPlayer(userId, client)
      const existing = await client.query<{ result: Record<string, unknown> }>(
        'SELECT result FROM player_captures WHERE player_id = $1 AND spawn_id = $2',
        [player.id, spawnId]
      )

      if (existing.rows[0]) {
        const currentState = asRecord(player.state)
        const currentSpawnState = getSpawnState(currentState)
        const currentProfile = asRecord(currentState.profile)
        const normalizedProfile = {
          ...currentProfile,
          statistics: normalizePlayerProfileStatistics(
            currentProfile.statistics
          ),
          dailyStreaks: normalizePlayerDailyStreaks(currentProfile.dailyStreaks)
        }
        const normalizedState = {
          ...currentState,
          profile: normalizedProfile
        }

        await client.query(
          'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1',
          [player.id, JSON.stringify(normalizedState)]
        )

        const previousResult = asRecord(existing.rows[0].result)
        const previousRewards = asRecord(previousResult.rewards)

        return {
          ...previousResult,
          rewards: {
            ...previousRewards,
            fieldCodes: Array.isArray(previousRewards.fieldCodes)
              ? previousRewards.fieldCodes
              : [],
            attributeCodes: Array.isArray(previousRewards.attributeCodes)
              ? previousRewards.attributeCodes
              : []
          },
          profile: normalizedProfile,
          spawnExpiresAt: Number(currentSpawnState.dismissed[spawnId]) || 0
        }
      }

      const spawnResult = await client.query<SpawnRow>(
        `SELECT id, species_id, latitude, longitude, expires_at, encounter_data
         FROM spawn_instances
         WHERE id = $1
           AND expires_at > NOW() - ($2::int * INTERVAL '1 second')
         FOR SHARE`,
        [spawnId, SPAWN_CAPTURE_GRACE_SECONDS]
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
      const dismissedUntil = Number(
        getSpawnState(currentState).dismissed[spawn.id]
      )

      if (dismissedUntil > Date.now()) {
        throw new ConflictException('Este encontro já foi descartado.')
      }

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
      await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [player.id, JSON.stringify(nextState)]
      )
      const result = { digimon, rewards }

      await client.query(
        'INSERT INTO player_captures (player_id, spawn_id, result) VALUES ($1, $2, $3::jsonb)',
        [player.id, spawnId, JSON.stringify(result)]
      )

      return {
        ...result,
        profile: nextProfile,
        spawnExpiresAt: new Date(spawn.expires_at).getTime()
      }
    })
  }
}
