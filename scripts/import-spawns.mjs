import 'dotenv/config'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Pool } from 'pg'

const DATASET_REPOSITORY = 'sarakborges/digimongo'

function readArgument(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const sourceRef = readArgument(
  '--ref',
  'c2bd5dcd140c28ddbcb36bb83ab4bbe4abd8f1a2'
)
const replaceDataset = process.argv.includes('--replace')
const inputDirectory = readArgument('--input-dir', '')
const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error(
    'DATABASE_URL precisa estar configurada para importar os spawns.'
  )
}

function getSourceUrl(path) {
  return `https://raw.githubusercontent.com/${DATASET_REPOSITORY}/${encodeURIComponent(sourceRef)}/public/data/spawns/${path}`
}

async function fetchJson(path) {
  if (!/^[a-z0-9-]+\.(json|geojson)$/i.test(path)) {
    throw new Error('Nome de arquivo de spawn inválido.')
  }

  if (inputDirectory) {
    return JSON.parse(
      await readFile(join(resolve(inputDirectory), path), 'utf8')
    )
  }

  const response = await fetch(getSourceUrl(path))

  if (!response.ok) {
    throw new Error(`Falha ao baixar ${path}: HTTP ${response.status}`)
  }

  return response.json()
}

function collectCoordinates(value, coordinates = []) {
  if (!Array.isArray(value)) return coordinates

  if (
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number'
  ) {
    coordinates.push([value[0], value[1]])
    return coordinates
  }

  value.forEach((child) => collectCoordinates(child, coordinates))
  return coordinates
}

function getBounds(geometry) {
  const coordinates = collectCoordinates(geometry.coordinates)

  if (!coordinates.length) {
    throw new Error('Uma geometria de spawn area não possui coordenadas.')
  }

  return coordinates.reduce(
    (bounds, [longitude, latitude]) => ({
      minLatitude: Math.min(bounds.minLatitude, latitude),
      maxLatitude: Math.max(bounds.maxLatitude, latitude),
      minLongitude: Math.min(bounds.minLongitude, longitude),
      maxLongitude: Math.max(bounds.maxLongitude, longitude)
    }),
    {
      minLatitude: Number.POSITIVE_INFINITY,
      maxLatitude: Number.NEGATIVE_INFINITY,
      minLongitude: Number.POSITIVE_INFINITY,
      maxLongitude: Number.NEGATIVE_INFINITY
    }
  )
}

async function insertBatches(client, rows, sql, batchSize = 500) {
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize)
    await client.query(sql, [JSON.stringify(batch)])
  }
}

async function importDataset() {
  const pool = new Pool({
    connectionString,
    max: 1,
    ssl:
      process.env.DATABASE_SSL === 'true'
        ? { rejectUnauthorized: false }
        : undefined
  })
  const client = await pool.connect()

  try {
    const manifest = await fetchJson('manifest.json')
    const [
      spawnPointsData,
      habitatsData,
      nestsData,
      profiles,
      wildPools,
      modifiers,
      nestPools
    ] = await Promise.all([
      fetchJson(manifest.files.spawnPoints),
      fetchJson(manifest.files.habitats),
      fetchJson(manifest.files.nests),
      fetchJson(manifest.files.profiles),
      fetchJson(manifest.files.pools),
      fetchJson(manifest.files.modifiers),
      fetchJson(manifest.files.nestPools)
    ])

    const normalizedProfiles = profiles.map((profile) => ({
      id: profile.id,
      version: profile.version,
      pool_id: profile.poolId,
      spawn_interval_seconds: profile.spawnIntervalSeconds,
      encounter_duration_seconds: profile.encounterDurationSeconds
    }))

    const spawnPoints = spawnPointsData.features.map((feature) => {
      const properties = feature.properties
      const [longitude, latitude] = feature.geometry.coordinates

      if (
        !properties.id ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
      ) {
        throw new Error('O dataset contém um spawn point inválido.')
      }

      return {
        id: properties.id,
        latitude,
        longitude,
        habitat_id: properties.habitatId ?? null,
        profile_id: properties.profileId,
        schedule_offset_seconds: properties.scheduleOffsetSeconds,
        enabled: properties.enabled !== false,
        source_properties: {
          sourceType: properties.sourceType,
          sourceId: properties.sourceId,
          highway: properties.highway,
          distanceAlongWay: properties.distanceAlongWay
        }
      }
    })

    const spawnAreas = [
      ...habitatsData.features.map((feature) => ({
        kind: 'habitat',
        feature
      })),
      ...nestsData.features.map((feature) => ({
        kind: 'nest',
        feature
      }))
    ].map(({ kind, feature }) => {
      const bounds = getBounds(feature.geometry)

      return {
        id: feature.properties.id,
        kind,
        geometry: feature.geometry,
        properties: feature.properties,
        min_latitude: bounds.minLatitude,
        max_latitude: bounds.maxLatitude,
        min_longitude: bounds.minLongitude,
        max_longitude: bounds.maxLongitude
      }
    })

    await client.query('BEGIN')

    try {
      if (replaceDataset) {
        await client.query(
          'TRUNCATE spawn_instances, spawn_points, spawn_areas, spawn_profiles, spawn_pools, spawn_modifiers, spawn_dataset_metadata'
        )
      }

      await insertBatches(
        client,
        spawnPoints,
        `INSERT INTO spawn_points (id, latitude, longitude, habitat_id, profile_id, schedule_offset_seconds, enabled, source_properties)
         SELECT item.id, item.latitude, item.longitude, item.habitat_id, item.profile_id, item.schedule_offset_seconds, item.enabled, item.source_properties
         FROM jsonb_to_recordset($1::jsonb) AS item(
           id text, latitude double precision, longitude double precision, habitat_id text,
           profile_id text, schedule_offset_seconds integer, enabled boolean, source_properties jsonb
         )
         ON CONFLICT (id) DO UPDATE SET
           latitude = EXCLUDED.latitude,
           longitude = EXCLUDED.longitude,
           habitat_id = EXCLUDED.habitat_id,
           profile_id = EXCLUDED.profile_id,
           schedule_offset_seconds = EXCLUDED.schedule_offset_seconds,
           enabled = EXCLUDED.enabled,
           source_properties = EXCLUDED.source_properties`
      )

      await insertBatches(
        client,
        spawnAreas,
        `INSERT INTO spawn_areas (id, kind, geometry, properties, min_latitude, max_latitude, min_longitude, max_longitude)
         SELECT item.id, item.kind, item.geometry, item.properties, item.min_latitude, item.max_latitude, item.min_longitude, item.max_longitude
         FROM jsonb_to_recordset($1::jsonb) AS item(
           id text, kind text, geometry jsonb, properties jsonb, min_latitude double precision,
           max_latitude double precision, min_longitude double precision, max_longitude double precision
         )
         ON CONFLICT (kind, id) DO UPDATE SET
           geometry = EXCLUDED.geometry,
           properties = EXCLUDED.properties,
           min_latitude = EXCLUDED.min_latitude,
           max_latitude = EXCLUDED.max_latitude,
           min_longitude = EXCLUDED.min_longitude,
           max_longitude = EXCLUDED.max_longitude`
      )

      await client.query(
        `INSERT INTO spawn_profiles (id, version, pool_id, spawn_interval_seconds, encounter_duration_seconds)
         SELECT item.id, item.version, item.pool_id, item.spawn_interval_seconds, item.encounter_duration_seconds
         FROM jsonb_to_recordset($1::jsonb) AS item(
           id text, version integer, pool_id text, spawn_interval_seconds integer, encounter_duration_seconds integer
         )
         ON CONFLICT (id) DO UPDATE SET
           version = EXCLUDED.version,
           pool_id = EXCLUDED.pool_id,
           spawn_interval_seconds = EXCLUDED.spawn_interval_seconds,
           encounter_duration_seconds = EXCLUDED.encounter_duration_seconds`,
        [JSON.stringify(normalizedProfiles)]
      )

      const allPools = [
        ...wildPools.map((pool) => ({ ...pool, kind: 'wild' })),
        ...nestPools.map((pool) => ({ ...pool, kind: 'nest' }))
      ]

      await client.query(
        `INSERT INTO spawn_pools (id, kind, version, entries)
         SELECT item.id, item.kind, item.version, item.entries
         FROM jsonb_to_recordset($1::jsonb) AS item(
           id text, kind text, version integer, entries jsonb
         )
         ON CONFLICT (id) DO UPDATE SET
           kind = EXCLUDED.kind,
           version = EXCLUDED.version,
           entries = EXCLUDED.entries`,
        [JSON.stringify(allPools)]
      )

      await client.query(
        `INSERT INTO spawn_modifiers (id, version, conditions, species_weight_multipliers, excluded_species_ids)
         SELECT item.id, item.version, item.conditions, item.species_weight_multipliers, item.excluded_species_ids
         FROM jsonb_to_recordset($1::jsonb) AS item(
           id text, version integer, conditions jsonb, species_weight_multipliers jsonb, excluded_species_ids jsonb
         )
         ON CONFLICT (id) DO UPDATE SET
           version = EXCLUDED.version,
           conditions = EXCLUDED.conditions,
           species_weight_multipliers = EXCLUDED.species_weight_multipliers,
           excluded_species_ids = EXCLUDED.excluded_species_ids`,
        [
          JSON.stringify(
            modifiers.map((modifier) => ({
              id: modifier.id,
              version: modifier.version,
              conditions: modifier.conditions ?? {},
              species_weight_multipliers:
                modifier.speciesWeightMultipliers ?? {},
              excluded_species_ids: modifier.excludedSpeciesIds ?? []
            }))
          )
        ]
      )

      await client.query(
        `INSERT INTO spawn_dataset_metadata (id, schema_version, dataset_version, imported_at)
         VALUES (1, $1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET
           schema_version = EXCLUDED.schema_version,
           dataset_version = EXCLUDED.dataset_version,
           imported_at = NOW()`,
        [manifest.schemaVersion, manifest.datasetVersion]
      )

      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }

    process.stdout.write(
      [
        'Importação de spawns concluída.',
        `Pontos: ${spawnPoints.length}`,
        `Áreas: ${spawnAreas.length}`,
        `Perfis: ${profiles.length}`,
        `Pools: ${allPools.length}`,
        `Modificadores: ${modifiers.length}`,
        `Dataset: ${manifest.datasetVersion}`
      ].join('\n') + '\n'
    )
  } finally {
    client.release()
    await pool.end()
  }
}

importDataset().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
