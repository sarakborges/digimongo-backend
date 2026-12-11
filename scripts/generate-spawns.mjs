import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const REGION = { id: 'porto-alegre', name: 'Porto Alegre', relationId: 242397 }
const USER_AGENT =
  'DigimonGO-Spawn-Importer/1.0 (+https://github.com/sarakborges/digimongo)'
const BOUNDARY_URL =
  'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&polygon_geojson=1&limit=10&countrycodes=br&q=Porto%20Alegre%2C%20Rio%20Grande%20do%20Sul%2C%20Brasil'
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
]
const TILE_SIZE = 0.07
const OVERLAP = 0.001
const MAX_TILE_DEPTH = 3
const MIN_TILE_SIZE = 0.009
const REQUEST_TIMEOUT_MS = 70_000
const MIN_DISTANCE = 35
const INTERVAL_SECONDS = 1800
const CACHE = resolve('.cache/spawns-import/porto-alegre')
const TILES = join(CACHE, 'tiles')
const STATE = join(CACHE, 'state.json')
const BOUNDARY = join(CACHE, 'boundary.geojson')
const OUTPUT = resolve('.cache/spawns-import/porto-alegre/dataset')
const SPACING = {
  footway: 55,
  pedestrian: 55,
  steps: 65,
  path: 70,
  living_street: 85,
  residential: 105,
  service: 130,
  unclassified: 150,
  tertiary: 180,
  secondary: 240,
  primary: 300
}
const HABITAT_SPACING = {
  park: 0.88,
  green: 0.95,
  wetland: 1.15,
  woodland: 1.2,
  residential: 1,
  commercial: 0.9,
  industrial: 1.2,
  urban: 0.95
}
const delay = (ms) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

function args() {
  const result = { maxTiles: Infinity, refresh: false }
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i]
    if (arg === '--refresh') result.refresh = true
    else if (arg === '--max-tiles') result.maxTiles = Number(process.argv[++i])
    else if (arg.startsWith('--max-tiles='))
      result.maxTiles = Number(arg.slice(12))
    else if (arg === '--help' || arg === '-h') result.help = true
    else throw new Error('Argumento desconhecido: ' + arg)
  }
  if (
    (!Number.isInteger(result.maxTiles) && result.maxTiles !== Infinity) ||
    result.maxTiles <= 0
  ) {
    throw new Error('--max-tiles precisa ser um número inteiro positivo.')
  }
  return result
}

async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function saveJson(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.tmp'
  await writeFile(temp, JSON.stringify(value) + '\n')
  await rename(temp, path)
}

async function requestJson(url, options, label) {
  let lastError

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    let error
    let retryAfter = 0

    process.stderr.write(
      label +
        ': consulta ' +
        attempt +
        '/3; aguardando resposta (limite de ' +
        Math.ceil(REQUEST_TIMEOUT_MS / 1000) +
        's).\n'
    )

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      })
      const body = await response.text()

      if (response.ok) {
        let data

        try {
          data = JSON.parse(body)
        } catch {
          const details = body.slice(0, 500).replace(/\s+/g, ' ')
          const title = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
          const contentType =
            response.headers.get('content-type') ?? 'tipo desconhecido'
          const isRateLimited =
            /429\s+too many requests|too many requests|rate.?limit|concurrency limit/i.test(
              body
            )
          const isCapacityResponse =
            /502\s+bad gateway|503\s+service unavailable|504\s+gateway timeout|proxy error|currently at capacity|all query workers are busy|request queue is full|server is probably too busy|gateway timeout|query timed out|run out of memory/i.test(
              body
            )
          const isQueryError =
            /400\s+bad request|parse error|static error|syntax error/i.test(
              body
            )

          error = new Error(
            label +
              ': HTTP ' +
              response.status +
              ' retornou conteúdo não JSON (' +
              contentType +
              ')' +
              (title ? '; título: ' + title.trim() : '') +
              (details ? ' — ' + details : '')
          )
          error.status = isRateLimited
            ? 429
            : isCapacityResponse
              ? 504
              : isQueryError
                ? 400
                : response.status
          retryAfter = Number(response.headers.get('retry-after'))
        }

        if (!error && data.remark) {
          error = new Error(label + ': ' + data.remark)
          error.status = /timed out|run out of memory|memory/i.test(data.remark)
            ? 504
            : 500
        }

        if (!error) return data
      } else {
        const status = response.status
        const details = body.slice(0, 300).replace(/\s+/g, ' ')
        error = new Error(
          label + ': HTTP ' + status + (details ? ' — ' + details : '')
        )
        error.status = status
        retryAfter = Number(response.headers.get('retry-after'))
      }
    } catch (caught) {
      if (controller.signal.aborted) {
        error = new Error(
          label +
            ': sem resposta após ' +
            Math.ceil(REQUEST_TIMEOUT_MS / 1000) +
            's; tempo limite excedido.'
        )
        error.status = 504
      } else {
        error = new Error(label + ': falha de conexão — ' + caught.message)
      }
    } finally {
      clearTimeout(timeout)
    }

    lastError = error
    const status = error.status
    const retryable =
      status === undefined ||
      status === 200 ||
      status === 429 ||
      [500, 502, 503, 504].includes(status)

    if (!retryable || attempt === 3) throw error

    let wait
    if (status === 429) {
      wait =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(15000 * attempt, 60000)
    } else if ([500, 502, 503, 504].includes(status)) {
      wait = 2000 * attempt
    } else {
      wait = Math.min(2000 * 2 ** (attempt - 1), 10000)
    }

    process.stderr.write(
      label +
        ': ' +
        (status ? 'HTTP ' + status : 'falha de conexão') +
        '; próxima tentativa ' +
        (attempt + 1) +
        '/3 em ' +
        Math.ceil(wait / 1000) +
        's.\n'
    )
    await delay(wait)
  }

  throw (
    lastError || new Error(label + ': número máximo de tentativas excedido.')
  )
}

function boundsOf(geometry) {
  const bounds = {
    west: Infinity,
    south: Infinity,
    east: -Infinity,
    north: -Infinity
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
    } else if (Array.isArray(value)) value.forEach(visit)
  }
  visit(geometry.coordinates)
  if (!Number.isFinite(bounds.west))
    throw new Error('Limite municipal sem coordenadas válidas.')
  return bounds
}

async function loadBoundary(refresh) {
  if (!refresh && (await exists(BOUNDARY)))
    return JSON.parse(await readFile(BOUNDARY, 'utf8'))
  process.stdout.write('Consultando limite municipal de Porto Alegre...\n')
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
      item.geojson?.type === 'MultiPolygon'
  )
  if (!match)
    throw new Error(
      'Relação municipal ' + REGION.relationId + ' não encontrada.'
    )
  const feature = {
    type: 'Feature',
    properties: { id: 'relation/' + REGION.relationId, name: REGION.name },
    geometry: match.geojson
  }
  await saveJson(BOUNDARY, feature)
  await delay(1100)
  return feature
}

function makeTiles(bounds) {
  const result = []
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
      result.push({
        id: 'r' + row + '-c' + column,
        depth: 0,
        south: Math.max(bounds.south, south - OVERLAP),
        west: Math.max(bounds.west, west - OVERLAP),
        north: Math.min(bounds.north, south + TILE_SIZE + OVERLAP),
        east: Math.min(bounds.east, west + TILE_SIZE + OVERLAP)
      })
    }
  }
  return result
}

function overpassQuery(tile) {
  const box = tile.south + ',' + tile.west + ',' + tile.north + ',' + tile.east
  return (
    '[out:json][timeout:60];(' +
    'way["highway"~"^(footway|path|pedestrian|steps|living_street|residential|service|unclassified|tertiary|secondary|primary)$"](' +
    box +
    ');' +
    'way["landuse"~"^(residential|commercial|retail|industrial|forest|grass|meadow|reservoir)$"](' +
    box +
    ');' +
    'way["leisure"~"^(park|garden|recreation_ground|nature_reserve)$"](' +
    box +
    ');' +
    'way["natural"~"^(water|wood|scrub|wetland|grassland|heath|beach)$"](' +
    box +
    ');' +
    'way["waterway"="riverbank"](' +
    box +
    '););out geom qt;'
  )
}

function isCapacityError(error) {
  return (
    [500, 502, 503, 504].includes(error.status) ||
    /timed out|run out of memory|gateway timeout/i.test(error.message)
  )
}

function splitTile(tile) {
  const middleLatitude = (tile.south + tile.north) / 2
  const middleLongitude = (tile.west + tile.east) / 2
  const depth = (tile.depth || 0) + 1

  return [
    {
      id: tile.id + '-sw',
      south: tile.south,
      west: tile.west,
      north: middleLatitude,
      east: middleLongitude,
      depth
    },
    {
      id: tile.id + '-se',
      south: tile.south,
      west: middleLongitude,
      north: middleLatitude,
      east: tile.east,
      depth
    },
    {
      id: tile.id + '-nw',
      south: middleLatitude,
      west: tile.west,
      north: tile.north,
      east: middleLongitude,
      depth
    },
    {
      id: tile.id + '-ne',
      south: middleLatitude,
      west: middleLongitude,
      north: tile.north,
      east: tile.east,
      depth
    }
  ]
}

async function downloadTile(tile) {
  const path = join(TILES, tile.id + '.json')
  if (await exists(path)) return JSON.parse(await readFile(path, 'utf8'))

  const body = new URLSearchParams({ data: overpassQuery(tile) }).toString()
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
        'Tile ' + tile.id
      )

      if (!Array.isArray(data.elements)) {
        throw new Error('Tile ' + tile.id + ': resposta sem elements.')
      }

      await saveJson(path, data)
      return data
    } catch (error) {
      lastError = error
      if (isCapacityError(error)) capacityError = error

      process.stderr.write(
        'Tile ' + tile.id + ': ' + url + ' falhou (' + error.message + ').\n'
      )

      if (
        error.status !== undefined &&
        [400, 401, 403, 404, 405, 413, 414, 422].includes(error.status)
      )
        break
    }
  }

  const tileWidth = tile.east - tile.west
  const tileHeight = tile.north - tile.south
  const canSplit =
    capacityError &&
    (tile.depth || 0) < MAX_TILE_DEPTH &&
    Math.max(tileWidth, tileHeight) > MIN_TILE_SIZE

  if (!canSplit) {
    if (capacityError) {
      throw new Error(
        'Tile ' +
          tile.id +
          ' continua falhando após subdivisão até aproximadamente 1 km. ' +
          'Última resposta: ' +
          capacityError.message
      )
    }

    throw lastError || new Error('Não foi possível baixar ' + tile.id + '.')
  }

  const children = splitTile(tile)
  process.stdout.write(
    'Tile ' +
      tile.id +
      ': Overpass indisponível ou consulta muito pesada; ' +
      'dividindo em 4 áreas menores (nível ' +
      (tile.depth + 1) +
      ').\n'
  )

  const elements = new Map()

  for (const child of children) {
    const data = await downloadTile(child)

    for (const element of data.elements || []) {
      elements.set(element.type + '/' + element.id, element)
    }

    await delay(1100)
  }

  const combined = { elements: [...elements.values()] }
  await saveJson(path, combined)
  return combined
}

function hash32(value) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function inRing(point, ring) {
  const lon = point[0],
    lat = point[1]
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j]
    if (
      a[1] > lat !== b[1] > lat &&
      lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside
  }
  return inside
}

function inside(point, geometry) {
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.some(
    (rings) =>
      rings[0] &&
      inRing(point, rings[0]) &&
      !rings.slice(1).some((hole) => inRing(point, hole))
  )
}

function polygonOfWay(way) {
  const coords = (way.geometry || []).map((point) => [point.lon, point.lat])
  if (coords.length < 4) return null
  const first = coords[0],
    last = coords[coords.length - 1]
  if (
    Math.abs(first[0] - last[0]) > 1e-7 ||
    Math.abs(first[1] - last[1]) > 1e-7
  )
    return null
  return { type: 'Polygon', coordinates: [coords] }
}

function classify(tags) {
  if (
    tags.natural === 'water' ||
    tags.water !== undefined ||
    tags.waterway === 'riverbank' ||
    tags.landuse === 'reservoir'
  )
    return 'water'
  if (tags.natural === 'wetland') return 'wetland'
  if (
    ['park', 'garden', 'recreation_ground', 'nature_reserve'].includes(
      tags.leisure
    )
  )
    return 'park'
  if (tags.natural === 'wood' || tags.landuse === 'forest') return 'woodland'
  if (
    ['scrub', 'grassland', 'heath', 'beach'].includes(tags.natural) ||
    ['grass', 'meadow'].includes(tags.landuse)
  )
    return 'green'
  if (['commercial', 'retail'].includes(tags.landuse)) return 'commercial'
  if (tags.landuse === 'industrial') return 'industrial'
  if (tags.landuse === 'residential') return 'residential'
  return null
}

function buildHabitats(elements) {
  return elements.flatMap((element) => {
    if (element.type !== 'way') return []
    const tags = element.tags || {}
    const habitatId = classify(tags)
    const geometry = polygonOfWay(element)
    if (!habitatId || !geometry) return []
    return [
      {
        type: 'Feature',
        properties: {
          id: 'way/' + element.id,
          name: tags.name || null,
          habitatId,
          sourceType: 'way',
          sourceId: element.id,
          tags
        },
        geometry,
        bounds: boundsOf(geometry),
        priority:
          habitatId === 'water'
            ? 100
            : habitatId === 'park'
              ? 80
              : habitatId === 'wetland'
                ? 75
                : habitatId === 'woodland'
                  ? 70
                  : habitatId === 'green'
                    ? 65
                    : habitatId === 'commercial'
                      ? 60
                      : habitatId === 'industrial'
                        ? 50
                        : 40
      }
    ]
  })
}

function buildNests(habitats) {
  return habitats.flatMap((feature) => {
    const leisure = feature.properties.tags?.leisure

    if (
      !['park', 'garden', 'nature_reserve', 'recreation_ground'].includes(
        leisure
      )
    ) {
      return []
    }

    return [
      {
        type: 'Feature',
        properties: {
          id: feature.properties.id,
          name: feature.properties.name,
          sourceType: feature.properties.sourceType,
          sourceId: feature.properties.sourceId,
          migrationPoolId: 'nest-common'
        },
        geometry: feature.geometry
      }
    ]
  })
}

function habitatIndex(features) {
  const cellSize = 0.02,
    grid = new Map()
  for (const feature of features) {
    const b = feature.bounds
    for (
      let x = Math.floor(b.west / cellSize);
      x <= Math.floor(b.east / cellSize);
      x += 1
    ) {
      for (
        let y = Math.floor(b.south / cellSize);
        y <= Math.floor(b.north / cellSize);
        y += 1
      ) {
        const key = x + ':' + y,
          list = grid.get(key) || []
        list.push(feature)
        grid.set(key, list)
      }
    }
  }
  return { cellSize, grid }
}

function habitatAt(point, index) {
  const key =
    Math.floor(point[0] / index.cellSize) +
    ':' +
    Math.floor(point[1] / index.cellSize)
  const candidates = index.grid.get(key) || []
  let result = null
  for (const feature of candidates) {
    const b = feature.bounds
    if (
      point[0] < b.west ||
      point[0] > b.east ||
      point[1] < b.south ||
      point[1] > b.north
    )
      continue
    if (result && feature.priority <= result.priority) continue
    if (inside(point, feature.geometry)) result = feature
  }
  return result
}

function meters(a, b) {
  const lat = (((a[1] + b[1]) / 2) * Math.PI) / 180
  return Math.hypot(
    (b[0] - a[0]) * 111320 * Math.cos(lat),
    (b[1] - a[1]) * 111320
  )
}

function sampleWay(way, boundary, index) {
  const highway = way.tags?.highway,
    base = SPACING[highway]
  if (!base || !Array.isArray(way.geometry) || way.geometry.length < 2)
    return []
  const coords = way.geometry.map((p) => [p.lon, p.lat])
  const wayId = 'way/' + way.id,
    points = []
  let travelled = 0
  let next = (hash32(wayId) / 4294967296) * base
  let spacing = base
  for (let i = 1; i < coords.length; i += 1) {
    const a = coords[i - 1],
      b = coords[i],
      segment = meters(a, b)
    if (segment <= 0) continue
    while (next <= travelled + segment) {
      const ratio = (next - travelled) / segment
      const point = [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio]
      if (inside(point, boundary)) {
        const area = habitatAt(point, index)
        const habitatId = area?.properties.habitatId || 'urban'
        if (habitatId !== 'water') {
          const along = Math.round(next)
          points.push({
            type: 'Feature',
            properties: {
              id: 'poa:' + wayId + ':' + along,
              profileId: 'wild-default',
              scheduleOffsetSeconds:
                hash32(wayId + ':' + along) % INTERVAL_SECONDS,
              enabled: true,
              habitatId,
              sourceType: 'way',
              sourceId: way.id,
              highway,
              distanceAlongWay: along
            },
            geometry: { type: 'Point', coordinates: point }
          })
        }
        spacing = Math.max(35, base * (HABITAT_SPACING[habitatId] || 1))
      }
      next += spacing
    }
    travelled += segment
  }
  return points
}

function deduplicate(points) {
  const sorted = [...points].sort((a, b) =>
    a.properties.id.localeCompare(b.properties.id)
  )
  const accepted = [],
    grid = new Map()
  for (const point of sorted) {
    const [lon, lat] = point.geometry.coordinates
    const x = lon * 111320 * Math.cos((lat * Math.PI) / 180),
      y = lat * 111320
    const cx = Math.floor(x / MIN_DISTANCE),
      cy = Math.floor(y / MIN_DISTANCE)
    let duplicate = false
    for (let dx = -1; dx <= 1 && !duplicate; dx += 1) {
      for (let dy = -1; dy <= 1 && !duplicate; dy += 1) {
        const near = grid.get(cx + dx + ':' + (cy + dy)) || []
        duplicate = near.some((i) => {
          const [xlon, xlat] = accepted[i].geometry.coordinates
          const nx = xlon * 111320 * Math.cos((lat * Math.PI) / 180),
            ny = xlat * 111320
          return Math.hypot(x - nx, y - ny) < MIN_DISTANCE
        })
      }
    }
    if (duplicate) continue
    const i = accepted.push(point) - 1
    const key = cx + ':' + cy,
      bucket = grid.get(key) || []
    bucket.push(i)
    grid.set(key, bucket)
  }
  return accepted
}

async function readState() {
  if (!(await exists(STATE))) return { completedTiles: [] }
  return JSON.parse(await readFile(STATE, 'utf8'))
}

async function rebuild(boundary, tiles, state) {
  const elements = new Map(),
    completed = new Set(state.completedTiles)
  for (const tile of tiles) {
    if (!completed.has(tile.id)) continue
    const path = join(TILES, tile.id + '.json')
    if (!(await exists(path))) continue
    const data = JSON.parse(await readFile(path, 'utf8'))
    for (const element of data.elements || [])
      elements.set(element.type + '/' + element.id, element)
  }
  const all = [...elements.values()]
  const habitats = buildHabitats(all)
  const nests = buildNests(habitats)
  const index = habitatIndex(habitats)
  const points = deduplicate(
    all.flatMap((element) =>
      element.type === 'way' ? sampleWay(element, boundary.geometry, index) : []
    )
  )
  await mkdir(OUTPUT, { recursive: true })
  const configurationRef = 'c2bd5dcd140c28ddbcb36bb83ab4bbe4abd8f1a2'
  const configurationFiles = [
    'profiles.json',
    'pools.json',
    'modifiers.json',
    'nest-pools.json'
  ]

  for (const fileName of configurationFiles) {
    const sourceUrl =
      'https://raw.githubusercontent.com/sarakborges/digimongo/' +
      configurationRef +
      '/public/data/spawns/' +
      fileName
    const configuration = await requestJson(
      sourceUrl,
      { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } },
      'Configuração ' + fileName
    )
    await saveJson(join(OUTPUT, fileName), configuration)
  }
  await saveJson(join(OUTPUT, 'spawn-points.geojson'), {
    type: 'FeatureCollection',
    name: 'Spawn points de Porto Alegre',
    region: REGION.id,
    source: 'OpenStreetMap',
    sourceDescription:
      'Amostragem determinística de vias e caminhos; POIs não são usados como spawn points.',
    generatedAt: new Date().toISOString(),
    license: 'ODbL',
    attribution: '© OpenStreetMap contributors',
    metadata: {
      municipality: REGION.name,
      osmRelation: REGION.relationId,
      completedTiles: completed.size,
      totalTiles: tiles.length,
      sourceWays: all.filter((e) => e.type === 'way' && e.tags?.highway).length,
      spawnIntervalSeconds: INTERVAL_SECONDS,
      encounterDurationSeconds: 1800,
      highwaySpacingMeters: SPACING,
      minSeparationMeters: MIN_DISTANCE
    },
    features: points
  })
  await saveJson(join(OUTPUT, 'habitats.geojson'), {
    type: 'FeatureCollection',
    name: 'Habitats de Porto Alegre',
    region: REGION.id,
    source: 'OpenStreetMap',
    generatedAt: new Date().toISOString(),
    license: 'ODbL',
    attribution: '© OpenStreetMap contributors',
    features: habitats.map(({ bounds, priority, ...feature }) => feature)
  })
  await saveJson(join(OUTPUT, 'nests.geojson'), {
    type: 'FeatureCollection',
    name: 'Nests de Porto Alegre',
    region: REGION.id,
    source: 'OpenStreetMap',
    generatedAt: new Date().toISOString(),
    license: 'ODbL',
    attribution: '© OpenStreetMap contributors',
    features: nests
  })
  await saveJson(join(OUTPUT, 'manifest.json'), {
    schemaVersion: 1,
    datasetVersion: 7,
    region: REGION.id,
    files: {
      spawnPoints: 'spawn-points.geojson',
      habitats: 'habitats.geojson',
      nests: 'nests.geojson',
      profiles: 'profiles.json',
      pools: 'pools.json',
      modifiers: 'modifiers.json',
      nestPools: 'nest-pools.json'
    }
  })
  process.stdout.write(
    '\nPorto Alegre: ' +
      points.length.toLocaleString('pt-BR') +
      ' spawn points e ' +
      habitats.length.toLocaleString('pt-BR') +
      ' polígonos de habitat e ' +
      nests.length.toLocaleString('pt-BR') +
      ' nests.\n'
  )
  process.stdout.write(
    'Cobertura: ' + completed.size + '/' + tiles.length + ' tiles.\n'
  )
  if (completed.size < tiles.length)
    process.stdout.write(
      'Importação parcial; execute novamente para continuar.\n'
    )
}

async function main() {
  const options = args()
  if (options.help) {
    process.stdout.write(
      'Importa spawn points locais de Porto Alegre usando somente Node.js.\n\nnpm run import:spawns\nnpm run import:spawns -- --max-tiles 3\nnpm run import:spawns -- --refresh\n'
    )
    return
  }
  await mkdir(TILES, { recursive: true })
  if (options.refresh) {
    await rm(TILES, { recursive: true, force: true })
    await rm(STATE, { force: true })
    await rm(BOUNDARY, { force: true })
    await mkdir(TILES, { recursive: true })
  }
  const boundary = await loadBoundary(options.refresh)
  const tiles = makeTiles(boundsOf(boundary.geometry))
  const state = await readState()
  const completed = new Set()
  for (const tile of tiles) {
    if (
      state.completedTiles.includes(tile.id) &&
      (await exists(join(TILES, tile.id + '.json')))
    )
      completed.add(tile.id)
  }
  state.completedTiles = tiles
    .filter((tile) => completed.has(tile.id))
    .map((tile) => tile.id)
  const pending = tiles.filter((tile) => !completed.has(tile.id))
  const batch = pending.slice(0, options.maxTiles)
  process.stdout.write(
    'Porto Alegre: ' +
      tiles.length +
      ' tiles. Concluídos: ' +
      completed.size +
      '. Pendentes: ' +
      pending.length +
      '.\n'
  )
  for (const [i, tile] of batch.entries()) {
    process.stdout.write(
      '[' + (i + 1) + '/' + batch.length + '] Baixando ' + tile.id + '...\n'
    )
    const data = await downloadTile(tile)
    state.completedTiles.push(tile.id)
    await saveJson(STATE, state)
    process.stdout.write(
      'Concluído ' +
        tile.id +
        ': ' +
        (data.elements || []).length.toLocaleString('pt-BR') +
        ' elementos.\n'
    )
    await delay(1100)
  }
  await rebuild(boundary, tiles, state)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
