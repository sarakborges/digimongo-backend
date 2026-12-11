import 'dotenv/config'
import { writeGeoJSONSeq } from '@tilemaker-rs/node'
import { spawnSync } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const INDEX_URL = 'https://download.geofabrik.de/index-v1-nogeom.json'
const CACHE_DIR = resolve('.cache/pois-import')
const DOWNLOAD_DIR = join(CACHE_DIR, 'downloads')
const REGION_DIR = join(CACHE_DIR, 'regions')
const INDEX_PATH = join(CACHE_DIR, 'index-v1-nogeom.json')
const STATE_PATH = join(CACHE_DIR, 'state.json')
const OUTPUT_PATH = resolve('.cache/pois-import/pois.geojson')
const USER_AGENT =
  'Digimongo-Access-Point-Sync/1.0 (+https://github.com/sarakborges/digimongo-backend)'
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
const PRIORITY_REGION_IDS = ['sul']
const sleep = (milliseconds) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds))

function parseArguments() {
  const options = {
    maxRegions: Number.POSITIVE_INFINITY,
    region: null,
    refreshIndex: false,
    listRegions: false,
    reimportRegion: null,
    dryRun: false,
    noImport: false,
    skipImages: false
  }

  for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index]

    if (argument === '--refresh-index') options.refreshIndex = true
    else if (argument === '--dry-run') options.dryRun = true
    else if (argument === '--no-import') options.noImport = true
    else if (argument === '--skip-images') options.skipImages = true
    else if (argument === '--list-regions') options.listRegions = true
    else if (argument === '--region') {
      options.region = process.argv[++index]
      if (!options.region || options.region.startsWith('--')) {
        throw new Error('--region precisa receber um ID de região.')
      }
    } else if (argument === '--reimport-region') {
      options.reimportRegion = process.argv[++index]
      if (!options.reimportRegion) {
        throw new Error('--reimport-region precisa receber um ID de região.')
      }
      options.region = options.reimportRegion
    } else if (argument.startsWith('--reimport-region=')) {
      options.reimportRegion = argument.slice(18)
      if (!options.reimportRegion) {
        throw new Error('--reimport-region precisa receber um ID de região.')
      }
      options.region = options.reimportRegion
    } else if (argument.startsWith('--region=')) {
      options.region = argument.slice(9)
      if (!options.region) {
        throw new Error('--region precisa receber um ID de região.')
      }
    } else if (argument === '--max-regions') {
      options.maxRegions = Number(process.argv[++index])
    } else if (argument.startsWith('--max-regions=')) {
      options.maxRegions = Number(argument.slice(14))
    } else {
      throw new Error(`Argumento desconhecido: ${argument}`)
    }
  }

  if (
    (!Number.isInteger(options.maxRegions) &&
      options.maxRegions !== Number.POSITIVE_INFINITY) ||
    options.maxRegions <= 0
  ) {
    throw new Error('--max-regions precisa ser um número inteiro positivo.')
  }

  if (
    !options.listRegions &&
    !options.region &&
    options.maxRegions === Number.POSITIVE_INFINITY
  ) {
    throw new Error(
      'Informe --region <id> ou limite a execução com --max-regions <n>. Use --list-regions para consultar as regiões disponíveis.'
    )
  }

  return options
}

async function pathExists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function fetchWithRetry(url, options, label) {
  const retryableStatuses = [429, 500, 502, 503, 504]

  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const response = await fetch(url, options)
      if (response.ok || response.status === 206) return response

      if (!retryableStatuses.includes(response.status) || attempt === 6) {
        throw new Error(`${label}: HTTP ${response.status}`)
      }

      const retryAfter = Number(response.headers.get('retry-after'))
      const waitMs = Math.max(
        Number.isFinite(retryAfter) ? retryAfter * 1000 : 0,
        Math.min(5000 * 2 ** (attempt - 1), 60000)
      )
      await response.body?.cancel()
      process.stderr.write(
        `${label}: HTTP ${response.status}; nova tentativa em ${Math.ceil(waitMs / 1000)}s (${attempt}/6).\n`
      )
      await sleep(waitMs)
    } catch (error) {
      if (attempt === 6 || /HTTP 4\d\d/.test(error.message)) throw error
      const waitMs = Math.min(5000 * 2 ** (attempt - 1), 60000)
      process.stderr.write(
        `${label}: erro de rede; nova tentativa em ${Math.ceil(waitMs / 1000)}s (${attempt}/6).\n`
      )
      await sleep(waitMs)
    }
  }

  throw new Error(`${label}: número máximo de tentativas excedido.`)
}

async function loadIndex(refresh) {
  await mkdir(CACHE_DIR, { recursive: true })
  if (!refresh && (await pathExists(INDEX_PATH))) {
    return JSON.parse(await readFile(INDEX_PATH, 'utf8'))
  }

  process.stdout.write('Atualizando catálogo mundial de regiões Geofabrik...\n')
  const response = await fetchWithRetry(
    INDEX_URL,
    { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } },
    'Índice Geofabrik'
  )

  const index = await response.json()
  await writeFile(INDEX_PATH, `${JSON.stringify(index)}\n`)
  return index
}

function getRegions(index) {
  const features = index.features ?? []
  const parentIds = new Set(
    features.map((feature) => feature.properties?.parent).filter(Boolean)
  )

  return features
    .filter((feature) => {
      const properties = feature.properties ?? {}
      return (
        properties.id && properties.urls?.pbf && !parentIds.has(properties.id)
      )
    })
    .map((feature) => ({
      id: feature.properties.id,
      name: feature.properties.name ?? feature.properties.id,
      parent: feature.properties.parent ?? null,
      url: feature.properties.urls.pbf
    }))
    .sort((first, second) => {
      const firstPriority = PRIORITY_REGION_IDS.indexOf(first.id)
      const secondPriority = PRIORITY_REGION_IDS.indexOf(second.id)

      if (firstPriority !== secondPriority) {
        if (firstPriority === -1) return 1
        if (secondPriority === -1) return -1
        return firstPriority - secondPriority
      }

      return first.id.localeCompare(second.id)
    })
}

function selectRegions(regions, indexFeatures, requestedRegion) {
  if (!requestedRegion) return regions

  const allRegions = indexFeatures.map((feature) => ({
    id: feature.properties?.id,
    parent: feature.properties?.parent
  }))
  const known = allRegions.find((region) => region.id === requestedRegion)
  if (!known) {
    throw new Error(
      `Região "${requestedRegion}" não existe no índice Geofabrik.`
    )
  }

  const descendants = new Set([known.id])
  let changed = true
  while (changed) {
    changed = false
    for (const region of allRegions) {
      if (
        region.parent &&
        descendants.has(region.parent) &&
        !descendants.has(region.id)
      ) {
        descendants.add(region.id)
        changed = true
      }
    }
  }

  const selected = regions.filter((region) => descendants.has(region.id))
  if (selected.length === 0) {
    throw new Error(
      `A região "${requestedRegion}" não possui extratos PBF disponíveis.`
    )
  }
  return selected
}

async function loadState() {
  if (!(await pathExists(STATE_PATH))) {
    return { version: 1, completedRegions: [], updatedAt: null }
  }
  return JSON.parse(await readFile(STATE_PATH, 'utf8'))
}

async function saveState(state) {
  state.updatedAt = new Date().toISOString()
  const temporaryPath = `${STATE_PATH}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`)
  await rename(temporaryPath, STATE_PATH)
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'tamanho desconhecido'

  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unitIndex = 0

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }

  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

async function downloadFile(url, destination) {
  const partialPath = `${destination}.part`
  await mkdir(dirname(destination), { recursive: true })

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const currentSize = (await pathExists(partialPath))
      ? (await stat(partialPath)).size
      : 0
    const headers = { 'User-Agent': USER_AGENT }
    if (currentSize > 0) headers.Range = `bytes=${currentSize}-`

    const response = await fetchWithRetry(
      url,
      { headers, redirect: 'follow' },
      `Download de ${url}`
    )
    const append = currentSize > 0 && response.status === 206

    if (!append && currentSize > 0) {
      await rm(partialPath, { force: true })
    }

    const startOffset = append ? currentSize : 0
    const contentLengthHeader = response.headers.get('content-length')
    const contentLength =
      contentLengthHeader === null ? null : Number(contentLengthHeader)
    const contentRange = response.headers.get('content-range')
    const rangeTotal = contentRange?.match(/[/](\d+)$/)?.[1]
    const totalBytes = rangeTotal
      ? Number(rangeTotal)
      : Number.isFinite(contentLength) && contentLength >= 0
        ? startOffset + contentLength
        : null
    let downloadedBytes = 0
    let lastChunkAt = Date.now()
    let lastLogAt = 0
    const startedAt = Date.now()
    const source = Readable.fromWeb(response.body)
    let inactivityTriggered = false
    const progress = new Transform({
      transform(chunk, encoding, callback) {
        downloadedBytes += chunk.length
        lastChunkAt = Date.now()
        callback(null, chunk)
      }
    })
    const progressTimer = setInterval(() => {
      const now = Date.now()
      const elapsedSeconds = Math.max((now - startedAt) / 1000, 1)
      const currentBytes = startOffset + downloadedBytes

      if (!inactivityTriggered && now - lastChunkAt >= 60000) {
        inactivityTriggered = true
        process.stderr.write(
          `\nDownload sem novos dados há 60 segundos. Vou tentar retomar do ponto salvo.\n`
        )
        source.destroy(new Error('Download sem atividade por 60 segundos.'))
        return
      }

      if (now - lastLogAt < 5000) return
      lastLogAt = now

      const totalLabel = totalBytes
        ? ` / ${formatBytes(totalBytes)} (${Math.min(
            (currentBytes / totalBytes) * 100,
            100
          ).toFixed(1)}%)`
        : ''
      const speed = formatBytes(downloadedBytes / elapsedSeconds)

      process.stdout.write(
        `\rBaixando ${basename(destination)}: ${formatBytes(
          currentBytes
        )}${totalLabel} — ${speed}/s`
      )
    }, 1000)

    try {
      await pipeline(
        source,
        progress,
        createWriteStream(partialPath, { flags: append ? 'a' : 'w' })
      )
      process.stdout.write('\n')
      await rename(partialPath, destination)
      return
    } catch (error) {
      process.stderr.write('\n')
      if (attempt === 3) {
        throw new Error(
          `Falha ao baixar ${url} após 3 tentativas. Parcial preservado em ${partialPath}. Motivo: ${error.message}`
        )
      }

      const savedSize = (await pathExists(partialPath))
        ? (await stat(partialPath)).size
        : 0
      process.stderr.write(
        `Download interrompido (${error.message}). Retomando em 3s a partir de ${formatBytes(
          savedSize
        )} (tentativa ${attempt + 1}/3).\n`
      )
      await sleep(3000)
    } finally {
      clearInterval(progressTimer)
    }
  }
}

function geometryCenter(geometry) {
  if (!geometry?.coordinates) return null
  if (geometry.type === 'Point') return geometry.coordinates

  let minLongitude = Number.POSITIVE_INFINITY
  let maxLongitude = Number.NEGATIVE_INFINITY
  let minLatitude = Number.POSITIVE_INFINITY
  let maxLatitude = Number.NEGATIVE_INFINITY
  let found = false

  const collect = (value) => {
    if (
      Array.isArray(value) &&
      value.length >= 2 &&
      Number.isFinite(value[0]) &&
      Number.isFinite(value[1])
    ) {
      minLongitude = Math.min(minLongitude, value[0])
      maxLongitude = Math.max(maxLongitude, value[0])
      minLatitude = Math.min(minLatitude, value[1])
      maxLatitude = Math.max(maxLatitude, value[1])
      found = true
      return
    }
    if (Array.isArray(value)) value.forEach(collect)
  }

  collect(geometry.coordinates)
  return found
    ? [(minLongitude + maxLongitude) / 2, (minLatitude + maxLatitude) / 2]
    : null
}

function getCommonsImageUrl(value) {
  const fileMatch = value.match(/(?:^|\/)(?:File|Image):([^?#]+)/i)

  if (!fileMatch) {
    return null
  }

  let filename = fileMatch[1]

  try {
    filename = decodeURIComponent(filename)
  } catch {
    // Keep the original file title when the source is not URL-encoded.
  }

  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}?width=640`
}

function getPhotoUrl(tags) {
  const commonsTag =
    typeof tags.wikimedia_commons === 'string'
      ? tags.wikimedia_commons.split(';')[0].trim()
      : ''
  const commonsImageUrl = getCommonsImageUrl(commonsTag)

  if (commonsImageUrl) {
    return commonsImageUrl
  }

  const imageTag = typeof tags.image === 'string' ? tags.image.trim() : ''

  if (/^(?:File|Image):/i.test(imageTag)) {
    return getCommonsImageUrl(imageTag)
  }

  if (/^https?:\/\//i.test(imageTag)) {
    try {
      const imageUrl = new URL(imageTag)

      if (imageUrl.hostname === 'commons.wikimedia.org') {
        return getCommonsImageUrl(imageUrl.pathname) ?? imageTag
      }
    } catch {
      return null
    }

    return imageTag
  }

  return null
}

function getOriginalCoordinates(feature) {
  const original = feature.properties?.originalCoordinates
  const coordinates =
    Array.isArray(original) && original.length >= 2
      ? original
      : feature.geometry?.coordinates

  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    !Number.isFinite(Number(coordinates[0])) ||
    !Number.isFinite(Number(coordinates[1]))
  ) {
    return null
  }

  return [Number(coordinates[0]), Number(coordinates[1])]
}

const POI_NEARBY_DISTANCE_METERS = 20

function separateNearbyPoints(features) {
  const points = features.map((feature) => {
    const coordinates = getOriginalCoordinates(feature)

    if (!coordinates) {
      return { feature, coordinates: null, x: 0, y: 0 }
    }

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
    if (parents[index] !== index) {
      parents[index] = find(parents[index])
    }

    return parents[index]
  }

  function union(first, second) {
    const firstRoot = find(first)
    const secondRoot = find(second)

    if (firstRoot !== secondRoot) {
      parents[secondRoot] = firstRoot
    }
  }

  const grid = new Map()
  const cellSize = POI_NEARBY_DISTANCE_METERS

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index]

    if (!point.coordinates) {
      continue
    }

    const cellX = Math.floor(point.x / cellSize)
    const cellY = Math.floor(point.y / cellSize)

    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const nearby = grid.get(`${cellX + offsetX}:${cellY + offsetY}`) ?? []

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

    const cellKey = `${cellX}:${cellY}`
    const cellPoints = grid.get(cellKey) ?? []
    cellPoints.push(index)
    grid.set(cellKey, cellPoints)
  }

  const clusters = new Map()

  for (let index = 0; index < points.length; index += 1) {
    if (!points[index].coordinates) {
      continue
    }

    const root = find(index)
    const cluster = clusters.get(root) ?? []
    cluster.push(index)
    clusters.set(root, cluster)
  }

  const adjustedCoordinates = new Map()

  for (const cluster of clusters.values()) {
    if (cluster.length < 2) {
      continue
    }

    const ordered = cluster.sort((first, second) =>
      String(points[first].feature.properties?.id).localeCompare(
        String(points[second].feature.properties?.id)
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
    if (!point.coordinates) {
      return point.feature
    }

    const coordinates = adjustedCoordinates.get(index) ?? point.coordinates

    return {
      ...point.feature,
      properties: {
        ...point.feature.properties,
        originalCoordinates: point.coordinates
      },
      geometry: {
        ...point.feature.geometry,
        coordinates
      }
    }
  })
}

function toFeature(feature) {
  const tags = feature.properties ?? {}
  const name = tags.name?.trim()
  const coordinates = geometryCenter(feature.geometry)
  if (!name || !coordinates) return null

  const categories = CATEGORY_KEYS.filter((key) => tags[key] !== undefined).map(
    (key) => ({ key, value: tags[key] })
  )
  if (categories.length === 0) return null

  const osmType = tags['@type']
  const osmId = Number(tags['@id'])
  if (
    !['node', 'way', 'relation'].includes(osmType) ||
    !Number.isSafeInteger(osmId)
  ) {
    return null
  }
  const id = `${osmType}/${osmId}`
  const [primaryCategory] = categories
  const imageUrl = getPhotoUrl(tags)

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
      originalCoordinates: coordinates,
      ...(imageUrl ? { imageUrl } : {}),
      tags
    },
    geometry: { type: 'Point', coordinates }
  }
}

async function extractRegion(region) {
  const safeId = region.id.replaceAll('/', '__')
  const pbfPath = join(DOWNLOAD_DIR, `${safeId}.osm.pbf`)
  const exportPath = join(DOWNLOAD_DIR, `${safeId}.geojsonseq`)
  const regionPath = join(REGION_DIR, `${safeId}.geojson`)

  await mkdir(DOWNLOAD_DIR, { recursive: true })
  await mkdir(REGION_DIR, { recursive: true })
  if (!(await pathExists(pbfPath))) {
    process.stdout.write(`Baixando ${region.name}...\n`)
    await downloadFile(region.url, pbfPath)
  }

  await rm(exportPath, { force: true })
  process.stdout.write(`Extraindo POIs de ${region.name}...\n`)
  await writeGeoJSONSeq(pbfPath, {
    filters: CATEGORY_KEYS.map((key) => `nwr/${key}`),
    output: exportPath,
    recordSeparator: false
  })

  const features = new Map()
  const input = createInterface({
    input: createReadStream(exportPath),
    crlfDelay: Infinity
  })
  for await (const line of input) {
    const record = line.replace(/^\u001e/, '').trim()
    if (!record) continue
    const parsed = toFeature(JSON.parse(record))
    if (parsed) features.set(parsed.properties.id, parsed)
  }

  const collection = {
    type: 'FeatureCollection',
    name: region.name,
    source: 'OpenStreetMap',
    regionId: region.id,
    features: [...features.values()]
  }
  await writeFile(regionPath, `${JSON.stringify(collection)}\n`)
  await Promise.all(
    [pbfPath, exportPath].map((path) => rm(path, { force: true }))
  )
  return { count: features.size }
}

async function rebuildOutput(regions, state) {
  const features = new Map()
  if (await pathExists(OUTPUT_PATH)) {
    const existing = JSON.parse(await readFile(OUTPUT_PATH, 'utf8'))
    for (const feature of existing.features ?? []) {
      const id = feature.properties?.id ?? feature.id
      if (id) features.set(id, feature)
    }
  }

  for (const region of regions) {
    if (!state.completedRegions.includes(region.id)) continue
    const safeId = region.id.replaceAll('/', '__')
    const regionPath = join(REGION_DIR, `${safeId}.geojson`)
    if (!(await pathExists(regionPath))) continue
    const collection = JSON.parse(await readFile(regionPath, 'utf8'))
    for (const feature of collection.features ?? []) {
      const id = feature.properties?.id ?? feature.id
      if (id) features.set(id, feature)
    }
  }

  const collection = {
    type: 'FeatureCollection',
    name: 'Digimongo worldwide POIs',
    source: 'OpenStreetMap',
    generatedAt: new Date().toISOString(),
    metadata: {
      coverage: 'Geofabrik leaf extracts worldwide',
      completedRegions: state.completedRegions.length,
      totalRegions: regions.length,
      license: 'ODbL',
      attribution: '© OpenStreetMap contributors'
    },
    features: separateNearbyPoints(
      [...features.values()].sort((first, second) =>
        first.properties.name.localeCompare(second.properties.name)
      )
    )
  }

  await mkdir(dirname(OUTPUT_PATH), { recursive: true })
  const temporaryPath = `${OUTPUT_PATH}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(collection)}\n`)
  await rename(temporaryPath, OUTPUT_PATH)
  process.stdout.write(
    `GeoJSON atualizado: ${collection.features.length.toLocaleString('pt-BR')} POIs.\n`
  )
}

async function main() {
  const options = parseArguments()
  const index = await loadIndex(options.refreshIndex)
  const allRegions = getRegions(index)
  const regions = selectRegions(
    allRegions,
    index.features ?? [],
    options.region
  )

  if (options.listRegions) {
    process.stdout.write(
      `${regions.map((region) => `${region.id} — ${region.name}`).join('\n')}\n`
    )
    return
  }

  const state = await loadState()

  if (options.reimportRegion) {
    const targetRegion = regions.find(
      (region) => region.id === options.reimportRegion
    )

    if (!targetRegion) {
      throw new Error(
        `A região "${options.reimportRegion}" não é um extrato final válido para reimportação.`
      )
    }

    state.completedRegions = state.completedRegions.filter(
      (regionId) => regionId !== targetRegion.id
    )
  }

  const priorityRegion = regions.find((region) =>
    PRIORITY_REGION_IDS.includes(region.id)
  )
  const priorityAlreadyCompleted =
    priorityRegion && state.completedRegions.includes(priorityRegion.id)
  const pending = regions.filter(
    (region) => !state.completedRegions.includes(region.id)
  )
  const batch = pending.slice(0, options.maxRegions)

  process.stdout.write(
    `Regiões disponíveis: ${regions.length}. Concluídas: ${regions.length - pending.length}. Pendentes: ${pending.length}.\n`
  )

  if (options.reimportRegion) {
    process.stdout.write(`Reimportação forçada: ${options.reimportRegion}.\n`)
  } else if (priorityAlreadyCompleted) {
    process.stdout.write(
      `A região prioritária ${priorityRegion.name} (${priorityRegion.id}) já consta como concluída. Para reimportar: npm run db:sync:access-points -- --reimport-region ${priorityRegion.id}\n`
    )
  }

  if (batch.length > 0) {
    process.stdout.write(`Próxima região: ${batch[0].name} (${batch[0].id}).\n`)
  }

  for (const [indexInBatch, region] of batch.entries()) {
    process.stdout.write(
      `[Lote ${indexInBatch + 1}/${batch.length}] ${region.name} (${region.id})\n`
    )
    const result = await extractRegion(region)
    state.completedRegions.push(region.id)
    await saveState(state)
    process.stdout.write(
      `Concluída: ${region.name} — ${result.count.toLocaleString('pt-BR')} POIs.\n`
    )
    await sleep(1500)
  }

  if (batch.length === 0) {
    process.stdout.write('Todas as regiões selecionadas já foram importadas.\n')
  }

  await rebuildOutput(regions, state)

  if (options.noImport) {
    process.stdout.write(
      'GeoJSON gerado sem importar no PostgreSQL (--no-import).\n'
    )
    return
  }

  if (!options.dryRun && !process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL não foi configurada. Configure o .env do backend antes de importar.'
    )
  }

  process.stdout.write(
    options.dryRun
      ? 'Validando dados sem alterar o PostgreSQL...\n'
      : 'Importando Access Points no PostgreSQL...\n'
  )
  const importArguments = [
    'scripts/import-access-points.mjs',
    '--input',
    OUTPUT_PATH
  ]
  if (options.dryRun) importArguments.push('--dry-run')

  const importResult = spawnSync(process.execPath, importArguments, {
    stdio: 'inherit'
  })
  if (importResult.error) throw importResult.error
  if (importResult.status !== 0) {
    throw new Error(
      `A importação no PostgreSQL falhou (código ${importResult.status ?? 'desconhecido'}).`
    )
  }

  if (!options.dryRun && !options.skipImages) {
    const hasStorageCredentials =
      process.env.SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)

    if (!hasStorageCredentials) {
      process.stdout.write(
        'Imagens não importadas: configure SUPABASE_URL e SUPABASE_SECRET_KEY no .env.\n'
      )
    } else {
      process.stdout.write(
        'Importando imagens licenciadas dos Access Points...\n'
      )
      const imageResult = spawnSync(
        process.execPath,
        ['scripts/import-access-point-images.mjs'],
        { stdio: 'inherit' }
      )
      if (imageResult.error) throw imageResult.error
      if (imageResult.status !== 0) {
        throw new Error(
          `A importação de imagens falhou (código ${imageResult.status ?? 'desconhecido'}).`
        )
      }
    }
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
