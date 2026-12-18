import 'dotenv/config'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Pool } from 'pg'
import {
  buildInsertQuery,
  toDatabaseRecord
} from './access-point-record.helper.mjs'

const REGION = { id: 'porto-alegre', name: 'Porto Alegre', relationId: 242397 }
const USER_AGENT =
  'Digimongo-Access-Point-Sync/2.0 (+https://github.com/sarakborges/digimongo-backend)'
const BOUNDARY_URL =
  'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&polygon_geojson=1&limit=10&countrycodes=br&q=Porto%20Alegre%2C%20Rio%20Grande%20do%20Sul%2C%20Brasil'
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
]
const CACHE_DIR = resolve('.cache/pois-import/overpass')
const TILE_SIZE = 0.07
const OVERLAP = 0.001
const MAX_TILE_DEPTH = 3
const MIN_TILE_SIZE = 0.009
const REQUEST_TIMEOUT_MS = 70_000
const POI_NEARBY_DISTANCE_METERS = 20
const CATEGORY_KEYS = [
  'amenity',
  'tourism',
  'historic',
  'leisure',
  'man_made',
  'public_transport',
  'natural',
  'sport',
  'railway',
  'shop',
  'healthcare',
  'office',
  'craft',
  'emergency',
  'education',
  'club',
  'government',
  'military',
  'waterway',
  'aeroway'
]
const delay = (milliseconds) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds))

function parseArguments() {
  const options = {
    dryRun: false,
    refresh: false,
    replace: false,
    skipImages: false,
    batchSize: 250
  }

  for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index]

    if (argument === '--dry-run') options.dryRun = true
    else if (argument === '--refresh') options.refresh = true
    else if (argument === '--replace') options.replace = true
    else if (argument === '--skip-images') options.skipImages = true
    else if (argument === '--batch-size') {
      options.batchSize = Number(process.argv[++index])
    } else if (argument.startsWith('--batch-size=')) {
      options.batchSize = Number(argument.slice(13))
    } else if (argument === '--help' || argument === '-h') {
      options.help = true
    } else {
      throw new Error(`Argumento desconhecido: ${argument}`)
    }
  }

  if (
    !Number.isInteger(options.batchSize) ||
    options.batchSize < 1 ||
    options.batchSize > 1000
  ) {
    throw new Error('--batch-size precisa ser um inteiro entre 1 e 1000.')
  }

  return options
}

async function requestJson(url, options, label) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController()
    const timeout = setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS
    )
    let error
    let retryAfter = 0

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      })
      const body = await response.text()

      if (!response.ok) {
        error = new Error(
          `${label}: HTTP ${response.status} — ${body.slice(0, 300).replace(/\s+/g, ' ')}`
        )
        error.status = response.status
        retryAfter = Number(response.headers.get('retry-after'))
      } else {
        let data

        try {
          data = JSON.parse(body)
        } catch {
          error = new Error(
            `${label}: a API retornou uma resposta que não é JSON.`
          )
          error.status = 502
        }

        if (!error && data.remark) {
          error = new Error(`${label}: ${data.remark}`)
          error.status = /timed out|run out of memory|memory/i.test(data.remark)
            ? 504
            : 500
        }

        if (!error) return data
      }
    } catch (caught) {
      if (controller.signal.aborted) {
        error = new Error(`${label}: tempo limite de resposta excedido.`)
        error.status = 504
      } else if (!error) {
        error = new Error(`${label}: falha de conexão — ${caught.message}`)
      }
    } finally {
      clearTimeout(timeout)
    }

    const retryable =
      error.status === undefined ||
      error.status === 429 ||
      [500, 502, 503, 504].includes(error.status)

    if (!retryable || attempt === 3) throw error

    const wait =
      error.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : error.status === 429
          ? Math.min(15000 * attempt, 60000)
          : Math.min(2000 * 2 ** (attempt - 1), 10000)

    process.stderr.write(
      `${label}: ${error.message}; nova tentativa em ${Math.ceil(wait / 1000)}s (${attempt}/3).\n`
    )
    await delay(wait)
  }

  throw new Error(`${label}: número máximo de tentativas excedido.`)
}

function boundsOf(geometry) {
  const bounds = {
    west: Number.POSITIVE_INFINITY,
    south: Number.POSITIVE_INFINITY,
    east: Number.NEGATIVE_INFINITY,
    north: Number.NEGATIVE_INFINITY
  }

  const visit = (value) => {
    if (
      Array.isArray(value) &&
      value.length >= 2 &&
      typeof value[0] === 'number' &&
      typeof value[1] === 'number'
    ) {
      bounds.west = Math.min(bounds.west, value[0])
      bounds.east = Math.max(bounds.east, value[0])
      bounds.south = Math.min(bounds.south, value[1])
      bounds.north = Math.max(bounds.north, value[1])
    } else if (Array.isArray(value)) {
      value.forEach(visit)
    }
  }

  visit(geometry.coordinates)

  if (!Number.isFinite(bounds.west)) {
    throw new Error('O limite municipal não possui coordenadas válidas.')
  }

  return bounds
}

async function loadBoundary() {
  process.stdout.write('Obtendo o limite municipal de Porto Alegre...\n')
  const results = await requestJson(
    BOUNDARY_URL,
    {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT }
    },
    'Limite municipal'
  )
  const match = results.find(
    (item) =>
      item.osm_type === 'relation' &&
      item.osm_id === REGION.relationId &&
      ['Polygon', 'MultiPolygon'].includes(item.geojson?.type)
  )

  if (!match) {
    throw new Error(
      `A relação OSM ${REGION.relationId} de Porto Alegre não foi encontrada.`
    )
  }

  await delay(1100)
  return match.geojson
}

function pointInRing(point, ring) {
  const [longitude, latitude] = point
  let inside = false

  for (
    let index = 0, previous = ring.length - 1;
    index < ring.length;
    previous = index++
  ) {
    const first = ring[index]
    const second = ring[previous]

    if (
      (first[1] > latitude) !== (second[1] > latitude) &&
      longitude <
        ((second[0] - first[0]) * (latitude - first[1])) /
          (second[1] - first[1]) +
          first[0]
    ) {
      inside = !inside
    }
  }

  return inside
}

function pointInsideBoundary(point, geometry) {
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates

  return polygons.some(
    (rings) =>
      rings[0] &&
      pointInRing(point, rings[0]) &&
      !rings.slice(1).some((hole) => pointInRing(point, hole))
  )
}

function makeTiles(bounds) {
  const tiles = []
  let row = 0

  for (
    let south = bounds.south;
    south < bounds.north;
    south += TILE_SIZE, row += 1
  ) {
    let column = 0

    for (
      let west = bounds.west;
      west < bounds.east;
      west += TILE_SIZE, column += 1
    ) {
      tiles.push({
        id: `r${row}-c${column}`,
        depth: 0,
        south: Math.max(bounds.south, south - OVERLAP),
        west: Math.max(bounds.west, west - OVERLAP),
        north: Math.min(bounds.north, south + TILE_SIZE + OVERLAP),
        east: Math.min(bounds.east, west + TILE_SIZE + OVERLAP)
      })
    }
  }

  return tiles
}

function splitTile(tile) {
  const middleLatitude = (tile.south + tile.north) / 2
  const middleLongitude = (tile.west + tile.east) / 2
  const depth = tile.depth + 1

  return [
    {
      id: `${tile.id}-sw`,
      south: tile.south,
      west: tile.west,
      north: middleLatitude,
      east: middleLongitude,
      depth
    },
    {
      id: `${tile.id}-se`,
      south: tile.south,
      west: middleLongitude,
      north: middleLatitude,
      east: tile.east,
      depth
    },
    {
      id: `${tile.id}-nw`,
      south: middleLatitude,
      west: tile.west,
      north: tile.north,
      east: middleLongitude,
      depth
    },
    {
      id: `${tile.id}-ne`,
      south: middleLatitude,
      west: middleLongitude,
      north: tile.north,
      east: tile.east,
      depth
    }
  ]
}

function overpassQuery(tile) {
  const box = `${tile.south},${tile.west},${tile.north},${tile.east}`
  const selectors = CATEGORY_KEYS.map(
    (key) => `nwr["${key}"]["name"](${box});`
  )

  return `[out:json][timeout:60];(\n${selectors.join('\n')}\n);out center qt;`
}

function isCapacityError(error) {
  return (
    [500, 502, 503, 504].includes(error.status) ||
    /timed out|run out of memory|gateway timeout/i.test(error.message)
  )
}

async function saveCache(path, data) {
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(data)}\n`)
  await rename(temporaryPath, path)
}

async function fetchTile(tile, refresh) {
  const query = overpassQuery(tile)
  const body = new URLSearchParams({ data: query }).toString()
  let lastError
  let capacityError

  for (const url of OVERPASS_URLS) {
    try {
      const data = await requestJson(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Accept: 'application/json',
            'User-Agent': USER_AGENT
          },
          body
        },
        `Área ${tile.id}`
      )

      if (!Array.isArray(data.elements)) {
        throw new Error(`Área ${tile.id}: resposta sem lista de elementos.`)
      }

      return data
    } catch (error) {
      lastError = error
      if (isCapacityError(error)) capacityError = error
      process.stderr.write(
        `Área ${tile.id}: ${url} falhou — ${error.message}\n`
      )

      if (
        error.status !== undefined &&
        [400, 401, 403, 404, 405, 413, 414, 422].includes(error.status)
      ) {
        break
      }
    }
  }

  const canSplit =
    capacityError &&
    tile.depth < MAX_TILE_DEPTH &&
    Math.max(tile.east - tile.west, tile.north - tile.south) > MIN_TILE_SIZE

  if (!canSplit) {
    throw (
      capacityError ||
      lastError ||
      new Error(`Não foi possível consultar a área ${tile.id}.`)
    )
  }

  process.stdout.write(
    `Área ${tile.id}: consulta pesada; subdividindo em quatro partes.\n`
  )

  const elements = new Map()

  for (const child of splitTile(tile)) {
    const result = await downloadTile(child, refresh)

    for (const element of result.elements) {
      elements.set(`${element.type}/${element.id}`, element)
    }

    await delay(1100)
  }

  return { elements: [...elements.values()] }
}

async function downloadTile(tile, refresh) {
  const cachePath = join(CACHE_DIR, `${tile.id}.json`)

  if (!refresh) {
    try {
      return JSON.parse(await readFile(cachePath, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  const data = await fetchTile(tile, refresh)
  await saveCache(cachePath, data)
  return data
}

async function loadElements(boundary, refresh) {
  const bounds = boundsOf(boundary)
  const tiles = makeTiles(bounds)
  const elements = new Map()

  await mkdir(CACHE_DIR, { recursive: true })
  process.stdout.write(
    `Consultando ${REGION.name}: ${tiles.length} áreas iniciais do limite municipal.\n`
  )

  for (const [index, tile] of tiles.entries()) {
    process.stdout.write(`[Área ${index + 1}/${tiles.length}] ${tile.id}\n`)
    const result = await downloadTile(tile, refresh)

    for (const element of result.elements) {
      elements.set(`${element.type}/${element.id}`, element)
    }

    await delay(1100)
  }

  return [...elements.values()]
}

function toFeature(element, boundary) {
  const tags = element.tags ?? {}
  const name = tags.name?.trim()
  const center =
    element.type === 'node'
      ? [element.lon, element.lat]
      : element.center
        ? [element.center.lon, element.center.lat]
        : null

  if (
    !name ||
    !Array.isArray(center) ||
    !Number.isFinite(center[0]) ||
    !Number.isFinite(center[1]) ||
    !pointInsideBoundary(center, boundary)
  ) {
    return null
  }

  const categories = CATEGORY_KEYS.filter((key) => tags[key] !== undefined).map(
    (key) => ({ key, value: String(tags[key]) })
  )
  if (categories.length === 0) return null

  const osmType = element.type
  const osmId = Number(element.id)
  if (
    !['node', 'way', 'relation'].includes(osmType) ||
    !Number.isSafeInteger(osmId) ||
    osmId <= 0
  ) {
    return null
  }

  const [primaryCategory] = categories
  const id = `${osmType}/${osmId}`

  return {
    type: 'Feature',
    id,
    properties: {
      id,
      osmId,
      osmType,
      name,
      category: primaryCategory.key,
      categoryValue: primaryCategory.value,
      categories,
      available: true,
      osmUrl: `https://www.openstreetmap.org/${osmType}/${osmId}`,
      originalCoordinates: center,
      tags
    },
    geometry: { type: 'Point', coordinates: center }
  }
}

function separateNearbyPoints(features) {
  const points = features.map((feature) => {
    const coordinates = feature.properties.originalCoordinates
    const [longitude, latitude] = coordinates
    const longitudeScale = 111320 * Math.cos((latitude * Math.PI) / 180)

    return {
      feature,
      coordinates,
      x: longitude * longitudeScale,
      y: latitude * 111320
    }
  })
  const parents = points.map((_, index) => index)

  function find(index) {
    if (parents[index] !== index) parents[index] = find(parents[index])
    return parents[index]
  }

  function union(first, second) {
    const firstRoot = find(first)
    const secondRoot = find(second)
    if (firstRoot !== secondRoot) parents[secondRoot] = firstRoot
  }

  const grid = new Map()

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]
    const cellX = Math.floor(point.x / POI_NEARBY_DISTANCE_METERS)
    const cellY = Math.floor(point.y / POI_NEARBY_DISTANCE_METERS)

    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const nearby =
          grid.get(`${cellX + offsetX}:${cellY + offsetY}`) ?? []

        for (const nearbyIndex of nearby) {
          const candidate = points[nearbyIndex]
          if (
            Math.hypot(point.x - candidate.x, point.y - candidate.y) <=
            POI_NEARBY_DISTANCE_METERS
          ) {
            union(nearbyIndex, index)
          }
        }
      }
    }

    const key = `${cellX}:${cellY}`
    const cellPoints = grid.get(key) ?? []
    cellPoints.push(index)
    grid.set(key, cellPoints)
  }

  const clusters = new Map()

  for (let index = 0; index < points.length; index += 1) {
    const root = find(index)
    const cluster = clusters.get(root) ?? []
    cluster.push(index)
    clusters.set(root, cluster)
  }

  const adjustedCoordinates = new Map()

  for (const cluster of clusters.values()) {
    if (cluster.length < 2) continue

    const ordered = cluster.sort((first, second) =>
      points[first].feature.properties.id.localeCompare(
        points[second].feature.properties.id
      )
    )
    const centerX =
      ordered.reduce((sum, index) => sum + points[index].x, 0) / ordered.length
    const centerY =
      ordered.reduce((sum, index) => sum + points[index].y, 0) / ordered.length
    const centerLatitude = centerY / 111320
    const longitudeScale = 111320 * Math.cos((centerLatitude * Math.PI) / 180)
    const radius =
      POI_NEARBY_DISTANCE_METERS / (2 * Math.sin(Math.PI / ordered.length))

    ordered.forEach((pointIndex, position) => {
      const angle = (position / ordered.length) * Math.PI * 2 - Math.PI / 2
      const longitude = (centerX + Math.cos(angle) * radius) / longitudeScale
      const latitude = (centerY + Math.sin(angle) * radius) / 111320
      adjustedCoordinates.set(pointIndex, [longitude, latitude])
    })
  }

  return points.map((point, index) => {
    const coordinates = adjustedCoordinates.get(index) ?? point.coordinates

    return {
      ...point.feature,
      geometry: { ...point.feature.geometry, coordinates }
    }
  })
}

async function importRecords(records, options) {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL não foi configurada no arquivo .env.')
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 10000,
    ssl:
      process.env.DATABASE_SSL === 'true'
        ? { rejectUnauthorized: false }
        : undefined
  })
  let client

  try {
    client = await pool.connect()
    await client.query('BEGIN')

    if (options.replace) {
      await client.query('DELETE FROM access_points')
    }

    let batch = []
    let imported = 0

    for (const record of records) {
      batch.push(record)
      imported += 1

      if (batch.length >= options.batchSize) {
        await client.query(buildInsertQuery(batch), batch.flat())
        batch = []
        process.stdout.write(
          `Gravados: ${imported.toLocaleString('pt-BR')} / ${records.length.toLocaleString('pt-BR')}\n`
        )
      }
    }

    if (batch.length > 0) {
      await client.query(buildInsertQuery(batch), batch.flat())
    }

    if (imported > 0 || options.replace) {
      const result = await client.query(
        `UPDATE database_metadata
         SET version = version + 1, updated_at = NOW()
         WHERE key = 'access_points'
         RETURNING version::text`
      )
      const version = result.rows[0]?.version

      if (!version) {
        throw new Error('Não foi possível atualizar a versão global.')
      }

      await client.query('COMMIT')
      process.stdout.write(
        `Importação publicada. Registros: ${imported.toLocaleString('pt-BR')}; versão global: ${version}.\n`
      )
    } else {
      await client.query('COMMIT')
      process.stdout.write('Nenhum registro válido para importar.\n')
    }

    return imported
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client?.release()
    await pool.end()
  }
}

async function importImages(options) {
  if (options.skipImages) return

  const hasStorageCredentials =
    process.env.SUPABASE_URL &&
    (process.env.SUPABASE_STORAGE_SECRET_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY)

  if (!hasStorageCredentials) {
    process.stdout.write(
      'Imagens não importadas: configure as credenciais do Supabase Storage no .env.\n'
    )
    return
  }

  process.stdout.write('Importando imagens licenciadas dos Access Points...\n')
  const result = spawnSync(
    process.execPath,
    ['scripts/import-access-point-images.mjs'],
    { stdio: 'inherit' }
  )
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(
      `A importação de imagens falhou (código ${result.status ?? 'desconhecido'}).`
    )
  }
}

async function main() {
  const options = parseArguments()

  if (options.help) {
    process.stdout.write(
      'Uso: npm run db:sync:access-points -- [--dry-run] [--refresh] [--replace] [--skip-images] [--batch-size 250]\n'
    )
    return
  }

  process.stdout.write(
    `Sincronizando Access Points de ${REGION.name} diretamente do OpenStreetMap.\n`
  )

  const boundary = await loadBoundary()
  const elements = await loadElements(boundary, options.refresh)
  const features = elements
    .map((element) => toFeature(element, boundary))
    .filter(Boolean)
  const uniqueFeatures = new Map(
    features.map((feature) => [feature.properties.id, feature])
  )
  const separatedFeatures = separateNearbyPoints(
    [...uniqueFeatures.values()].sort((first, second) =>
      first.properties.name.localeCompare(second.properties.name, 'pt-BR')
    )
  )
  const records = separatedFeatures
    .map((feature) => toDatabaseRecord(feature))
    .filter(Boolean)

  process.stdout.write(
    `OpenStreetMap: ${elements.length.toLocaleString('pt-BR')} objetos consultados; ${records.length.toLocaleString('pt-BR')} Access Points válidos no município; ${(elements.length - records.length).toLocaleString('pt-BR')} ignorados.\n`
  )

  if (records.length === 0) {
    throw new Error(
      'Nenhum Access Point válido foi encontrado em Porto Alegre.'
    )
  }

  if (options.dryRun) {
    process.stdout.write(
      `Dry-run: nenhuma alteração no PostgreSQL. ${records.length.toLocaleString('pt-BR')} registros seriam importados.\n`
    )
    return
  }

  if (options.replace) {
    process.stdout.write(
      'Modo replace: os Access Points existentes serão removidos na mesma transação antes da importação municipal.\n'
    )
  }

  await importRecords(records, options)
  await importImages(options)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
