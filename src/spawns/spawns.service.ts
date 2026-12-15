import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { SPAWN_CAPTURE_GRACE_SECONDS } from './spawn.constants.js'
import spawnModifiersCatalog from '../catalogs/spawns/modifiers.json' with { type: 'json' }
import spawnPoolsCatalog from '../catalogs/spawns/pools.json' with { type: 'json' }
import spawnProfilesCatalog from '../catalogs/spawns/profiles.json' with { type: 'json' }
import {
  createGameplayEncounterData,
  type GameplayEncounterData
} from '../players/gameplay-catalog.js'
import { PlayersService } from '../players/players.service.js'
import { getDistanceInMeters } from '../location/distance-in-meters.helper.js'

type SpawnContext = {
  habitatId?: string
  nestId?: string
  nestSpeciesId?: string
  nestMigrationStartsAt?: number
  eventIds?: string[]
}

type SpawnPointRow = {
  [key: string]: unknown
  id: string
  latitude: number
  longitude: number
  habitat_id: string | null
  profile_id: string
  schedule_offset_seconds: number
}

type SpawnProfileRow = {
  [key: string]: unknown
  id: string
  version: number
  poolId: string
  spawnIntervalSeconds: number
  encounterDurationSeconds: number
}

type SpawnPoolEntry = {
  speciesId: string
  weight: number
}

type SpawnPoolRow = {
  [key: string]: unknown
  id: string
  kind: 'wild' | 'nest'
  version: number
  entries: SpawnPoolEntry[]
}

type SpawnModifierRow = {
  [key: string]: unknown
  id: string
  version: number
  conditions: Partial<SpawnContext>
  speciesWeightMultipliers: Record<string, number>
  excludedSpeciesIds: string[]
}

const SPAWN_PROFILES = spawnProfilesCatalog as unknown as SpawnProfileRow[]
const SPAWN_POOLS = spawnPoolsCatalog as unknown as SpawnPoolRow[]
const SPAWN_MODIFIERS = spawnModifiersCatalog as unknown as SpawnModifierRow[]

type Position = readonly [number, number, ...number[]]
type Ring = readonly Position[]
type PolygonGeometry = {
  type: 'Polygon'
  coordinates: readonly Ring[]
}
type MultiPolygonGeometry = {
  type: 'MultiPolygon'
  coordinates: readonly (readonly Ring[])[]
}
type SpawnGeometry = PolygonGeometry | MultiPolygonGeometry

type SpawnAreaRow = {
  [key: string]: unknown
  id: string
  geometry: SpawnGeometry
  properties: Record<string, unknown>
  min_latitude: number
  max_latitude: number
  min_longitude: number
  max_longitude: number
}

type SpawnInstance = {
  id: string
  spawnPointId: string
  speciesId: string
  latitude: number
  longitude: number
  spawnedAt: number
  expiresAt: number
  source: 'natural'
  profileVersion: number
  poolVersion: number
  modifierVersions: Record<string, number>
  context: SpawnContext
  encounter: GameplayEncounterData
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const NEST_MIGRATION_INTERVAL_MS = 14 * 24 * 60 * 60 * 1000
const NEST_RESIDENT_SPAWN_CHANCE = 0.25

function createSeededRandom(seed: string): () => number {
  let state = 2166136261

  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index)
    state = Math.imul(state, 16777619)
  }

  return () => {
    state += 0x6d2b79f5

    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function selectWeightedSpecies(
  entries: readonly SpawnPoolEntry[],
  random: () => number
): string | null {
  const ids = new Set<string>()
  const candidates = entries.filter((entry) => {
    if (!entry.speciesId.trim() || ids.has(entry.speciesId)) {
      throw new Error('As espécies do pool precisam ter IDs únicos.')
    }

    ids.add(entry.speciesId)

    if (!Number.isFinite(entry.weight) || entry.weight < 0) {
      throw new Error('Os pesos do pool precisam ser números não negativos.')
    }

    return entry.weight > 0
  })
  const totalWeight = candidates.reduce((sum, entry) => sum + entry.weight, 0)

  if (!candidates.length) return null
  if (!Number.isFinite(totalWeight)) {
    throw new Error('O peso total do pool precisa ser finito.')
  }

  const roll = random()

  if (!Number.isFinite(roll) || roll < 0 || roll >= 1) {
    throw new Error('A fonte aleatória precisa retornar um valor entre 0 e 1.')
  }

  let cumulativeWeight = 0

  for (const candidate of candidates) {
    cumulativeWeight += candidate.weight
    if (roll * totalWeight < cumulativeWeight) return candidate.speciesId
  }

  return candidates[candidates.length - 1]?.speciesId ?? null
}

function isPointInRing(longitude: number, latitude: number, ring: Ring) {
  let inside = false

  for (let index = 0; index < ring.length; index += 1) {
    const previous = ring[index === 0 ? ring.length - 1 : index - 1]
    const current = ring[index]

    if (!current || !previous) continue

    const [currentLongitude, currentLatitude] = current
    const [previousLongitude, previousLatitude] = previous

    if (
      currentLongitude === undefined ||
      currentLatitude === undefined ||
      previousLongitude === undefined ||
      previousLatitude === undefined
    ) {
      continue
    }

    const crossesLatitude =
      currentLatitude > latitude !== previousLatitude > latitude
    const crossingLongitude =
      ((previousLongitude - currentLongitude) * (latitude - currentLatitude)) /
        (previousLatitude - currentLatitude) +
      currentLongitude

    if (crossesLatitude && longitude < crossingLongitude) inside = !inside
  }

  return inside
}

function geometryContainsPoint(
  geometry: SpawnGeometry,
  longitude: number,
  latitude: number
): boolean {
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates

  for (const rings of polygons) {
    const outerRing = rings[0]

    if (!outerRing || !isPointInRing(longitude, latitude, outerRing)) {
      continue
    }

    if (
      !rings.slice(1).some((hole) => isPointInRing(longitude, latitude, hole))
    ) {
      return true
    }
  }

  return false
}

function matchesModifier(
  modifier: SpawnModifierRow,
  context: SpawnContext
): boolean {
  const conditions = modifier.conditions ?? {}

  return Object.entries(conditions).every(([key, value]) => {
    if (key === 'eventIds') {
      const activeEvents = new Set(context.eventIds ?? [])
      return (
        Array.isArray(value) &&
        value.every((id) => activeEvents.has(String(id)))
      )
    }

    return context[key as keyof SpawnContext] === value
  })
}

function applyModifiers(
  entries: readonly SpawnPoolEntry[],
  modifiers: readonly SpawnModifierRow[]
): SpawnPoolEntry[] {
  const excludedSpecies = new Set(
    modifiers.flatMap((modifier) => modifier.excludedSpeciesIds ?? [])
  )

  return entries.flatMap((entry) => {
    if (excludedSpecies.has(entry.speciesId)) return []

    const weight = modifiers.reduce((current, modifier) => {
      const multiplier = modifier.speciesWeightMultipliers?.[entry.speciesId]

      return multiplier === undefined ? current : current * multiplier
    }, entry.weight)

    return Number.isFinite(weight) && weight > 0
      ? [{ speciesId: entry.speciesId, weight }]
      : []
  })
}

function createSpawnSeed(
  pointId: string,
  startsAt: number,
  profile: SpawnProfileRow,
  pool: SpawnPoolRow,
  modifiers: readonly SpawnModifierRow[],
  context: SpawnContext
): string {
  return JSON.stringify({
    spawnPointId: pointId,
    cycleStartsAt: startsAt,
    profile: [profile.id, profile.version],
    pool: [pool.id, pool.version],
    modifiers: modifiers.map((modifier) => [modifier.id, modifier.version]),
    context: [
      context.habitatId ?? null,
      null,
      null,
      null,
      [...(context.eventIds ?? [])].sort(),
      context.nestId ?? null,
      context.nestSpeciesId ?? null,
      context.nestMigrationStartsAt ?? null
    ]
  })
}

function resolveCycle(
  point: SpawnPointRow,
  profile: SpawnProfileRow,
  currentTime: number
): { startsAt: number; expiresAt: number } | null {
  const intervalMs = profile.spawnIntervalSeconds * 1000
  const durationMs = profile.encounterDurationSeconds * 1000

  if (
    !Number.isFinite(intervalMs) ||
    intervalMs <= 0 ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    durationMs > intervalMs ||
    !Number.isFinite(point.schedule_offset_seconds) ||
    point.schedule_offset_seconds < 0
  ) {
    throw new Error('A configuração de ciclo de spawn é inválida.')
  }

  const offsetMs =
    (point.schedule_offset_seconds % profile.spawnIntervalSeconds) * 1000
  const cycleIndex = Math.floor((currentTime - offsetMs) / intervalMs)
  const startsAt = cycleIndex * intervalMs + offsetMs
  const expiresAt = startsAt + durationMs

  return currentTime >= expiresAt ? null : { startsAt, expiresAt }
}

function resolveNestSpecies(
  nestId: string,
  pool: SpawnPoolRow,
  migrationStartsAt: number
): string | null {
  const seed = JSON.stringify({
    nestId,
    migrationStartsAt,
    pool: [pool.id, pool.version]
  })

  return selectWeightedSpecies(pool.entries, createSeededRandom(seed))
}

function getNestContext(
  point: SpawnPointRow,
  nests: readonly SpawnAreaRow[],
  nestPools: ReadonlyMap<string, SpawnPoolRow>,
  currentTime: number
): SpawnContext {
  const containingNests = nests
    .filter((nest) =>
      geometryContainsPoint(nest.geometry, point.longitude, point.latitude)
    )
    .sort((first, second) => {
      const firstArea =
        (first.max_latitude - first.min_latitude) *
        (first.max_longitude - first.min_longitude)
      const secondArea =
        (second.max_latitude - second.min_latitude) *
        (second.max_longitude - second.min_longitude)

      return firstArea - secondArea || first.id.localeCompare(second.id)
    })
  const nest = containingNests[0]
  const poolId = nest?.properties.migrationPoolId

  if (!nest || typeof poolId !== 'string') return {}

  const migrationStartsAt =
    Math.floor(currentTime / NEST_MIGRATION_INTERVAL_MS) *
    NEST_MIGRATION_INTERVAL_MS
  const pool = nestPools.get(poolId)

  if (!pool) {
    throw new Error(`O pool de migração "${poolId}" não foi encontrado.`)
  }

  const speciesId = resolveNestSpecies(nest.id, pool, migrationStartsAt)

  return speciesId
    ? {
        nestId: nest.id,
        nestSpeciesId: speciesId,
        nestMigrationStartsAt: migrationStartsAt
      }
    : {}
}

function resolveSpecies(
  point: SpawnPointRow,
  profile: SpawnProfileRow,
  pool: SpawnPoolRow,
  modifiers: readonly SpawnModifierRow[],
  context: SpawnContext,
  startsAt: number
): { speciesId: string; applicable: SpawnModifierRow[] } | null {
  const applicable = modifiers
    .filter((modifier) => matchesModifier(modifier, context))
    .sort((first, second) =>
      first.id < second.id ? -1 : first.id > second.id ? 1 : 0
    )
  const orderedEntries = [...pool.entries].sort((first, second) =>
    first.speciesId < second.speciesId
      ? -1
      : first.speciesId > second.speciesId
        ? 1
        : 0
  )
  const entries = applyModifiers(orderedEntries, applicable)
  const random = createSeededRandom(
    createSpawnSeed(point.id, startsAt, profile, pool, applicable, context)
  )

  if (!context.nestSpeciesId) {
    const speciesId = selectWeightedSpecies(entries, random)
    return speciesId ? { speciesId, applicable } : null
  }

  const naturalEntries = entries.filter(
    (entry) => entry.speciesId !== context.nestSpeciesId
  )

  if (!naturalEntries.length) {
    return {
      speciesId: context.nestSpeciesId,
      applicable
    }
  }

  const nestRoll = random()

  if (!Number.isFinite(nestRoll) || nestRoll < 0 || nestRoll >= 1) {
    throw new Error('A fonte aleatória retornou um valor inválido.')
  }

  if (nestRoll < NEST_RESIDENT_SPAWN_CHANCE) {
    return {
      speciesId: context.nestSpeciesId,
      applicable
    }
  }

  const speciesId = selectWeightedSpecies(naturalEntries, random)
  return speciesId ? { speciesId, applicable } : null
}

@Injectable()
export class SpawnsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly players: PlayersService
  ) {}

  async dismiss(userId: string, spawnId: string) {
    const normalizedSpawnId = spawnId.trim()

    if (!normalizedSpawnId) {
      throw new BadRequestException('Spawn inválido.')
    }

    const playerId = await this.players.resolvePlayerId(userId)

    return this.database.transaction(async (client) => {
      const playerResult = await client.query<{
        state: Record<string, unknown>
      }>('SELECT state FROM players WHERE id = $1 FOR UPDATE', [playerId])
      const player = playerResult.rows[0]

      if (!player) {
        throw new NotFoundException('Jogador não encontrado.')
      }

      const sightingResult = await client.query<{ spawn_id: string }>(
        `SELECT spawn_id
         FROM player_spawn_sightings
         WHERE player_id = $1 AND spawn_id = $2
         FOR SHARE`,
        [playerId, normalizedSpawnId]
      )

      if (!sightingResult.rows[0]) {
        throw new NotFoundException(
          'Este spawn não foi apresentado ao jogador.'
        )
      }

      const spawnResult = await client.query<{
        expires_at: Date | string
      }>(
        'SELECT expires_at FROM spawn_instances WHERE id = $1 AND expires_at > NOW() FOR SHARE',
        [normalizedSpawnId]
      )
      const spawn = spawnResult.rows[0]

      if (!spawn) {
        throw new NotFoundException('Este spawn não está mais disponível.')
      }

      const expiresAt = new Date(spawn.expires_at).getTime()
      const currentState = asRecord(player.state)
      const currentSpawnState = asRecord(currentState.spawnState)
      const encounters = asRecord(currentSpawnState.encounters)
      const dismissed = asRecord(currentSpawnState.dismissed)

      if (Number(dismissed[normalizedSpawnId]) === expiresAt) {
        return {
          dismissed: true,
          spawnId: normalizedSpawnId,
          expiresAt,
          state: player.state,
          replayed: true
        }
      }

      delete encounters[normalizedSpawnId]
      dismissed[normalizedSpawnId] = expiresAt
      const nextState = {
        ...currentState,
        spawnState: { ...currentSpawnState, encounters, dismissed }
      }
      const updated = await client.query<{ state: Record<string, unknown> }>(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
        [playerId, JSON.stringify(nextState)]
      )

      return {
        dismissed: true,
        spawnId: normalizedSpawnId,
        expiresAt,
        state: updated.rows[0].state,
        replayed: false
      }
    })
  }

  async findNearby(
    userId: string,
    latitude: number,
    longitude: number,
    radiusMeters: number
  ): Promise<SpawnInstance[]> {
    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters < 1 ||
      radiusMeters > 1000
    ) {
      throw new BadRequestException('Coordenadas ou raio de spawn inválidos.')
    }

    const latitudeDelta = radiusMeters / 111320
    const longitudeDelta = Math.min(
      180,
      radiusMeters /
        (111320 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.01))
    )
    const minLatitude = Math.max(-90, latitude - latitudeDelta)
    const maxLatitude = Math.min(90, latitude + latitudeDelta)
    const minLongitude = Math.max(-180, longitude - longitudeDelta)
    const maxLongitude = Math.min(180, longitude + longitudeDelta)

    const [pointResult, nestResult] = await Promise.all([
      this.database.query<SpawnPointRow>(
        'SELECT id, latitude, longitude, habitat_id, profile_id, schedule_offset_seconds FROM spawn_points WHERE enabled = TRUE AND latitude BETWEEN $1 AND $2 AND longitude BETWEEN $3 AND $4',
        [minLatitude, maxLatitude, minLongitude, maxLongitude]
      ),
      this.database.query<SpawnAreaRow>(
        'SELECT id, geometry, properties, min_latitude, max_latitude, min_longitude, max_longitude FROM spawn_areas WHERE kind = $1 AND min_latitude <= $2 AND max_latitude >= $3 AND min_longitude <= $4 AND max_longitude >= $5',
        ['nest', maxLatitude, minLatitude, maxLongitude, minLongitude]
      )
    ])

    const now = Date.now()
    await this.database.query(
      "DELETE FROM spawn_instances WHERE expires_at <= NOW() - ($1::int * INTERVAL '1 second')",
      [SPAWN_CAPTURE_GRACE_SECONDS]
    )
    const playerId = await this.players.resolvePlayerId(userId)
    const playerStateResult = await this.database.query<{
      state: Record<string, unknown>
    }>('SELECT state FROM players WHERE id = $1', [playerId])
    const playerState = asRecord(playerStateResult.rows[0]?.state)
    const spawnState = asRecord(playerState.spawnState)
    const dismissedSpawns = asRecord(spawnState.dismissed)

    await this.database.query(
      `INSERT INTO player_world_presence (player_id, latitude, longitude, recorded_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (player_id)
       DO UPDATE SET
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         recorded_at = NOW()`,
      [playerId, latitude, longitude]
    )
    const profiles = new Map(
      SPAWN_PROFILES.map((profile) => [profile.id, profile])
    )
    const nestPools = new Map(
      SPAWN_POOLS.filter((pool) => pool.kind === 'nest').map((pool) => [
        pool.id,
        pool
      ])
    )
    const wildPools = new Map(
      SPAWN_POOLS.filter((pool) => pool.kind === 'wild').map((pool) => [
        pool.id,
        pool
      ])
    )
    const modifiers = SPAWN_MODIFIERS
    const nests = nestResult.rows
    const instances: SpawnInstance[] = []

    for (const point of pointResult.rows) {
      if (getDistanceInMeters(point, { latitude, longitude }) > radiusMeters) {
        continue
      }

      const profile = profiles.get(point.profile_id)
      const pool = profile ? wildPools.get(profile.poolId) : undefined

      if (!profile || !pool) continue

      const cycle = resolveCycle(point, profile, now)
      if (!cycle) continue

      const context: SpawnContext = {
        ...(point.habitat_id ? { habitatId: point.habitat_id } : {}),
        ...getNestContext(point, nests, nestPools, cycle.startsAt)
      }
      const result = resolveSpecies(
        point,
        profile,
        pool,
        modifiers,
        context,
        cycle.startsAt
      )

      if (!result) continue

      const modifierVersions = Object.fromEntries(
        result.applicable.map((modifier) => [modifier.id, modifier.version])
      )

      const id = `${encodeURIComponent(point.id)}:${cycle.startsAt}`

      if (Number(dismissedSpawns[id]) > now) continue

      instances.push({
        id,
        spawnPointId: point.id,
        speciesId: result.speciesId,
        latitude: point.latitude,
        longitude: point.longitude,
        spawnedAt: cycle.startsAt,
        expiresAt: cycle.expiresAt,
        source: 'natural' as const,
        profileVersion: profile.version,
        poolVersion: pool.version,
        modifierVersions,
        context,
        encounter: createGameplayEncounterData(
          result.speciesId,
          createSeededRandom(`digimon-encounter:${id}`)
        )
      })
    }

    if (!instances.length) return []

    await this.database.query(
      "INSERT INTO spawn_instances (id, spawn_point_id, species_id, latitude, longitude, spawned_at, expires_at, profile_version, pool_version, modifier_versions, context, encounter_data) SELECT item.id, item.spawn_point_id, item.species_id, item.latitude, item.longitude, to_timestamp(item.spawned_at / 1000.0), to_timestamp(item.expires_at / 1000.0), item.profile_version, item.pool_version, item.modifier_versions, item.context, item.encounter_data FROM jsonb_to_recordset($1::jsonb) AS item(id text, spawn_point_id text, species_id text, latitude double precision, longitude double precision, spawned_at double precision, expires_at double precision, profile_version integer, pool_version integer, modifier_versions jsonb, context jsonb, encounter_data jsonb) ON CONFLICT (id) DO UPDATE SET encounter_data = EXCLUDED.encounter_data WHERE spawn_instances.encounter_data = '{}'::jsonb",
      [
        JSON.stringify(
          instances.map((instance) => ({
            id: instance.id,
            spawn_point_id: instance.spawnPointId,
            species_id: instance.speciesId,
            latitude: instance.latitude,
            longitude: instance.longitude,
            spawned_at: instance.spawnedAt,
            expires_at: instance.expiresAt,
            profile_version: instance.profileVersion,
            pool_version: instance.poolVersion,
            modifier_versions: instance.modifierVersions,
            context: instance.context,
            encounter_data: instance.encounter
          }))
        )
      ]
    )

    const ids = instances.map((instance) => instance.id)
    const savedResult = await this.database.query<SpawnInstanceRow>(
      'SELECT id, spawn_point_id, species_id, latitude, longitude, EXTRACT(EPOCH FROM spawned_at) * 1000 AS spawned_at, EXTRACT(EPOCH FROM expires_at) * 1000 AS expires_at, profile_version, pool_version, modifier_versions, context, encounter_data FROM spawn_instances WHERE id = ANY($1::text[]) AND expires_at > NOW() ORDER BY spawned_at, id',
      [ids]
    )

    if (savedResult.rows.length > 0) {
      await this.database.query(
        `INSERT INTO player_spawn_sightings (player_id, spawn_id, seen_at)
         SELECT $1, item.spawn_id, NOW()
         FROM jsonb_to_recordset($2::jsonb) AS item(spawn_id text)
         ON CONFLICT (player_id, spawn_id)
         DO UPDATE SET seen_at = NOW()`,
        [
          playerId,
          JSON.stringify(savedResult.rows.map((row) => ({ spawn_id: row.id })))
        ]
      )
    }

    return savedResult.rows.map((row) => ({
      id: row.id,
      spawnPointId: row.spawn_point_id,
      speciesId: row.species_id,
      latitude: row.latitude,
      longitude: row.longitude,
      spawnedAt: Number(row.spawned_at),
      expiresAt: Number(row.expires_at),
      source: 'natural',
      profileVersion: row.profile_version,
      poolVersion: row.pool_version,
      modifierVersions: row.modifier_versions,
      context: row.context,
      encounter: row.encounter_data
    }))
  }
}

type SpawnInstanceRow = {
  [key: string]: unknown
  id: string
  spawn_point_id: string
  species_id: string
  latitude: number
  longitude: number
  spawned_at: number
  expires_at: number
  profile_version: number
  pool_version: number
  modifier_versions: Record<string, number>
  context: SpawnContext
  encounter_data: GameplayEncounterData
}
