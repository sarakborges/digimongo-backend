import 'dotenv/config'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import { S2CellId, S2LatLng } from 'nodes2ts'
import { readGeoJsonFeatures } from './geojson-feature-reader.mjs'

const S2_LEVEL = 17
const ROW_WIDTH = 16

function parseArguments() {
  const options = {
    input: null,
    batchSize: 250,
    dryRun: false,
    replace: false
  }

  for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index]

    if (argument === '--input') {
      options.input = process.argv[++index]
    } else if (argument.startsWith('--input=')) {
      options.input = argument.slice(8)
    } else if (argument === '--batch-size') {
      options.batchSize = Number(process.argv[++index])
    } else if (argument.startsWith('--batch-size=')) {
      options.batchSize = Number(argument.slice(13))
    } else if (argument === '--dry-run') {
      options.dryRun = true
    } else if (argument === '--replace') {
      options.replace = true
    } else {
      throw new Error(`Argumento desconhecido: ${argument}`)
    }
  }

  if (!options.input) {
    throw new Error(
      'Informe o arquivo GeoJSON com --input caminho/para/pois.geojson.'
    )
  }

  if (
    !Number.isInteger(options.batchSize) ||
    options.batchSize < 1 ||
    options.batchSize > 1000
  ) {
    throw new Error('--batch-size precisa ser um inteiro entre 1 e 1000.')
  }

  options.input = resolve(options.input)
  return options
}

function toDatabaseRecord(feature) {
  const properties = feature?.properties ?? {}
  const coordinates = feature?.geometry?.coordinates

  if (
    !Array.isArray(coordinates) ||
    coordinates[0] === null ||
    coordinates[1] === null
  ) {
    return null
  }

  const longitude = Number(coordinates[0])
  const latitude = Number(coordinates[1])
  const originalCoordinates = properties.originalCoordinates
  const sourceCoordinates =
    Array.isArray(originalCoordinates) && originalCoordinates.length >= 2
      ? originalCoordinates
      : coordinates
  const originalLongitude = Number(sourceCoordinates[0])
  const originalLatitude = Number(sourceCoordinates[1])

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(originalLatitude) ||
    !Number.isFinite(originalLongitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    Math.abs(originalLatitude) > 90 ||
    Math.abs(originalLongitude) > 180
  ) {
    return null
  }

  const sourceCategories = Array.isArray(properties.categories)
    ? properties.categories
    : []
  const categories = sourceCategories
    .filter(
      (category) =>
        typeof category?.key === 'string' && typeof category?.value === 'string'
    )
    .map(({ key, value }) => ({ key, value }))
  const category = properties.category ?? categories[0]?.key ?? ''
  const categoryValue = properties.categoryValue ?? categories[0]?.value ?? ''

  if (
    typeof (properties.id ?? feature.id) !== 'string' ||
    !(properties.id ?? feature.id).trim() ||
    typeof properties.name !== 'string' ||
    !properties.name.trim() ||
    typeof category !== 'string' ||
    !category ||
    typeof categoryValue !== 'string' ||
    !categoryValue
  ) {
    return null
  }

  if (categories.length === 0) {
    categories.push({ key: category, value: categoryValue })
  }

  const rawOsmId = Number(properties.osmId)
  const osmId =
    Number.isSafeInteger(rawOsmId) && rawOsmId > 0 ? String(rawOsmId) : null
  const osmType = ['node', 'way', 'relation'].includes(properties.osmType)
    ? properties.osmType
    : null
  const id = (properties.id ?? feature.id).trim()
  const cell = S2CellId.fromPoint(
    S2LatLng.fromDegrees(originalLatitude, originalLongitude).toPoint()
  )
  const tags =
    properties.tags &&
    typeof properties.tags === 'object' &&
    !Array.isArray(properties.tags)
      ? properties.tags
      : {}

  return [
    id,
    osmId,
    osmType,
    properties.name.trim(),
    category,
    categoryValue,
    JSON.stringify(categories),
    typeof properties.available === 'boolean' ? properties.available : true,
    properties.osmUrl ??
      (osmType && osmId
        ? `https://www.openstreetmap.org/${osmType}/${osmId}`
        : null),
    properties.imageUrl ?? null,
    latitude,
    longitude,
    originalLatitude,
    originalLongitude,
    cell.parentL(S2_LEVEL).toToken(),
    JSON.stringify(tags)
  ]
}

function buildInsertQuery(batch) {
  const placeholders = batch.map((_, rowIndex) => {
    const offset = rowIndex * ROW_WIDTH
    const values = Array.from({ length: ROW_WIDTH }, (_, columnIndex) => {
      const parameter = `$${offset + columnIndex + 1}`

      return [6, 15].includes(columnIndex) ? `${parameter}::jsonb` : parameter
    })

    return `(${values.join(', ')})`
  })

  return `
    INSERT INTO access_points (
      id, osm_id, osm_type, name, category, category_value, categories,
      available, osm_url, image_url, latitude, longitude, original_latitude,
      original_longitude, poi_cell_id, tags
    )
    VALUES ${placeholders.join(', ')}
    ON CONFLICT (id) DO UPDATE SET
      osm_id = EXCLUDED.osm_id,
      osm_type = EXCLUDED.osm_type,
      name = EXCLUDED.name,
      category = EXCLUDED.category,
      category_value = EXCLUDED.category_value,
      categories = EXCLUDED.categories,
      available = EXCLUDED.available,
      osm_url = EXCLUDED.osm_url,
      image_url = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags
          THEN EXCLUDED.image_url
        ELSE COALESCE(EXCLUDED.image_url, access_points.image_url)
      END,
      image_source = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_source
      END,
      image_license = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_license
      END,
      image_license_url = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_license_url
      END,
      image_attribution = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_attribution
      END,
      image_page_url = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_page_url
      END,
      image_storage_path = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_storage_path
      END,
      image_import_status = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN
          CASE
            WHEN EXCLUDED.tags ? 'wikimedia_commons'
              OR EXCLUDED.tags->>'image' ~* '^(file|image):'
              OR EXCLUDED.tags->>'image' ~* '^https?://commons\\.wikimedia\\.org/'
              THEN 'pending'
            ELSE 'skipped'
          END
        ELSE access_points.image_import_status
      END,
      image_error = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_error
      END,
      image_checked_at = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_checked_at
      END,
      latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude,
      original_latitude = EXCLUDED.original_latitude,
      original_longitude = EXCLUDED.original_longitude,
      poi_cell_id = EXCLUDED.poi_cell_id,
      tags = EXCLUDED.tags,
      updated_at = NOW()
  `
}

async function main() {
  const options = parseArguments()
  let pool
  let client
  let processed = 0
  let imported = 0
  let skipped = 0
  let databaseVersion = null
  let batch = []

  try {
    if (!options.dryRun) {
      if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL não foi configurada no arquivo .env.')
      }

      pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 1,
        connectionTimeoutMillis: 10000,
        ssl:
          process.env.DATABASE_SSL === 'true'
            ? { rejectUnauthorized: false }
            : undefined
      })
      client = await pool.connect()
      await client.query('BEGIN')

      if (options.replace) {
        await client.query('DELETE FROM access_points')
      }
    }

    for await (const feature of readGeoJsonFeatures(options.input)) {
      processed += 1
      const record = toDatabaseRecord(feature)

      if (!record) {
        skipped += 1
      } else {
        imported += 1

        if (!options.dryRun) {
          batch.push(record)

          if (batch.length >= options.batchSize) {
            await client.query(buildInsertQuery(batch), batch.flat())
            batch = []
          }
        }
      }

      if (processed % 10000 === 0) {
        process.stdout.write(
          `Lidos: ${processed.toLocaleString('pt-BR')} — válidos: ${imported.toLocaleString('pt-BR')} — ignorados: ${skipped.toLocaleString('pt-BR')}\n`
        )
      }
    }

    if (!options.dryRun && batch.length > 0) {
      await client.query(buildInsertQuery(batch), batch.flat())
    }

    if (!options.dryRun && (imported > 0 || options.replace)) {
      const result = await client.query(
        `UPDATE database_metadata
         SET version = version + 1, updated_at = NOW()
         WHERE key = 'access_points'
         RETURNING version::text`
      )
      databaseVersion = result.rows[0]?.version

      if (!databaseVersion) {
        throw new Error('Não foi possível atualizar a versão global.')
      }
    }

    if (!options.dryRun) {
      await client.query('COMMIT')
    }

    process.stdout.write(
      `Leitura concluída. Total: ${processed.toLocaleString('pt-BR')}; válidos: ${imported.toLocaleString('pt-BR')}; ignorados: ${skipped.toLocaleString('pt-BR')}.\n`
    )

    if (options.dryRun) {
      process.stdout.write('Dry-run: nenhuma alteração foi feita no banco.\n')
    } else if (databaseVersion) {
      process.stdout.write(
        `Importação publicada. Versão global: ${databaseVersion}.\n`
      )
    } else {
      process.stdout.write(
        'Nenhum registro alterado; a versão global foi mantida.\n'
      )
    }
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => undefined)
    }
    throw error
  } finally {
    client?.release()
    await pool?.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
