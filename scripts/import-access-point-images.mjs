import 'dotenv/config'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Pool } from 'pg'

const BUCKET = 'digimongo-access-point-images'
const API_USER_AGENT =
  'Digimongo-Access-Point-Images/1.0 (+https://github.com/sarakborges/digimongo-backend)'
const CACHE_DIR = resolve('.cache/access-point-images')
const CACHE_PATH = resolve(CACHE_DIR, 'commons-geosearch-cache.json')
const REVIEW_PATH = resolve(CACHE_DIR, 'commons-geosearch-review.json')
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
}

const sleep = (milliseconds) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds))

function parseArguments() {
  const options = {
    review: false,
    discover: false,
    approvedFile: null,
    limit: null,
    offset: 0,
    radius: 200,
    refresh: false,
    retrySkipped: false,
    dryRun: false,
    delayMs: 750
  }

  for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index]

    if (argument === '--review') options.review = true
    else if (argument === '--discover') options.discover = true
    else if (argument === '--refresh') options.refresh = true
    else if (argument === '--retry-skipped') options.retrySkipped = true
    else if (argument === '--dry-run') options.dryRun = true
    else if (argument === '--approved-file') {
      options.approvedFile = process.argv[++index]
    } else if (argument.startsWith('--approved-file=')) {
      options.approvedFile = argument.slice(16)
    } else if (argument === '--limit') {
      options.limit = Number(process.argv[++index])
    } else if (argument.startsWith('--limit=')) {
      options.limit = Number(argument.slice(8))
    } else if (argument === '--offset') {
      options.offset = Number(process.argv[++index])
    } else if (argument.startsWith('--offset=')) {
      options.offset = Number(argument.slice(9))
    } else if (argument === '--radius') {
      options.radius = Number(process.argv[++index])
    } else if (argument.startsWith('--radius=')) {
      options.radius = Number(argument.slice(9))
    } else if (argument === '--delay-ms') {
      options.delayMs = Number(process.argv[++index])
    } else if (argument.startsWith('--delay-ms=')) {
      options.delayMs = Number(argument.slice(11))
    } else {
      throw new Error('Argumento desconhecido: ' + argument)
    }
  }

  if (options.review && options.discover) {
    throw new Error('--review e --discover não podem ser usados juntos.')
  }

  if ((options.review || options.discover) && options.approvedFile) {
    throw new Error(
      '--review/--discover e --approved-file não podem ser usados juntos.'
    )
  }

  if (
    (options.limit !== null &&
      (!Number.isInteger(options.limit) || options.limit < 1)) ||
    !Number.isInteger(options.offset) ||
    options.offset < 0 ||
    !Number.isInteger(options.radius) ||
    options.radius < 25 ||
    options.radius > 1000 ||
    !Number.isInteger(options.delayMs) ||
    options.delayMs < 0 ||
    options.delayMs > 30000
  ) {
    throw new Error('Revise --limit, --offset, --radius e --delay-ms.')
  }

  return options
}

function getDatabasePool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL não foi configurada.')
  }

  return new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 10000,
    ssl:
      process.env.DATABASE_SSL === 'true'
        ? { rejectUnauthorized: false }
        : undefined
  })
}

function getStorageConfig() {
  const url = process.env.SUPABASE_URL
  const key =
    process.env.SUPABASE_STORAGE_SECRET_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    throw new Error(
      'Configure SUPABASE_URL e SUPABASE_STORAGE_SECRET_KEY no .env do backend.'
    )
  }

  return { url: url.replace(/\/+$/, ''), key }
}

function cleanHtml(value) {
  return String(value ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getCommonsTitle(value) {
  if (typeof value !== 'string' || !value.trim()) return null

  const candidate = value.split(/[;|]/)[0].trim()
  const fileTag = candidate.match(/^(?:File|Image):\s*(.+)$/i)
  if (fileTag) return 'File:' + fileTag[1].trim()

  try {
    const url = new URL(candidate)
    const hostname = url.hostname.toLowerCase()

    if (hostname === 'upload.wikimedia.org') {
      const segments = url.pathname.split('/').filter(Boolean)
      const commonsIndex = segments.indexOf('commons')
      if (commonsIndex === -1) return null

      const isThumbnail = segments[commonsIndex + 1] === 'thumb'
      const fileSegment = segments.at(-1 - Number(isThumbnail))
      if (!fileSegment) return null

      return 'File:' + decodeURIComponent(fileSegment).replaceAll('_', ' ')
    }

    if (hostname !== 'commons.wikimedia.org') return null

    const wikiMatch = url.pathname.match(/^\/wiki\/(?:File|Image):(.+)$/i)
    const specialMatch = url.pathname.match(
      /^\/(?:wiki\/)?Special:FilePath\/(.+)$/i
    )
    const match = wikiMatch ?? specialMatch
    if (!match) return null

    return 'File:' + decodeURIComponent(match[1]).replaceAll('_', ' ')
  } catch {
    return null
  }
}

function getOsmCommonsTitle(tags) {
  return getCommonsTitle(tags.wikimedia_commons) ?? getCommonsTitle(tags.image)
}

async function fetchWithRetry(url, label) {
  const retryable = new Set([429, 500, 502, 503, 504])

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': API_USER_AGENT
        },
        signal: AbortSignal.timeout(20000)
      })

      if (response.ok) return response

      if (!retryable.has(response.status) || attempt === 4) {
        throw new Error(label + ': HTTP ' + response.status)
      }

      const retryAfter = Number(response.headers.get('retry-after'))
      const waitMs = Math.max(
        Number.isFinite(retryAfter) ? retryAfter * 1000 : 0,
        1000 * 2 ** (attempt - 1)
      )
      await response.body?.cancel()
      await sleep(Math.min(waitMs, 30000))
    } catch (error) {
      if (attempt === 4 || /HTTP 4\d\d/.test(error.message)) throw error
      await sleep(1000 * 2 ** (attempt - 1))
    }
  }

  throw new Error(label + ': número máximo de tentativas excedido.')
}

async function commonsApi(parameters, label) {
  const url = new URL('https://commons.wikimedia.org/w/api.php')
  Object.entries({
    action: 'query',
    format: 'json',
    formatversion: '2',
    ...parameters
  }).forEach(([key, value]) => url.searchParams.set(key, String(value)))

  const response = await fetchWithRetry(url, label)
  const result = await response.json()

  if (result.error) {
    throw new Error(label + ': ' + result.error.info)
  }

  return result
}

function getImageMetadata(page) {
  const image = page?.imageinfo?.[0]
  if (!image) return null

  const metadata = image.extmetadata ?? {}
  const license = cleanHtml(metadata.LicenseShortName?.value)
  const licenseUrl = cleanHtml(metadata.LicenseUrl?.value)
  const artist = cleanHtml(
    metadata.Artist?.value || metadata.Credit?.value || ''
  )
  const description = cleanHtml(
    metadata.ImageDescription?.value || metadata.ObjectName?.value || ''
  )
  const mime = String(image.thumbmime || image.mime || '').toLowerCase()
  const thumbnailUrl = image.thumburl || image.url
  const pageUrl = image.descriptionurl

  if (!MIME_EXTENSIONS[mime] || !thumbnailUrl) {
    return {
      usable: false,
      reason: 'Formato de imagem não suportado: ' + (mime || 'desconhecido'),
      license,
      licenseUrl,
      artist,
      description,
      pageUrl
    }
  }

  let host
  try {
    host = new URL(thumbnailUrl).hostname
  } catch {
    host = ''
  }

  if (!['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(host)) {
    return {
      usable: false,
      reason: 'A URL da miniatura não pertence ao Wikimedia Commons.',
      license,
      licenseUrl,
      artist,
      description,
      pageUrl
    }
  }

  return {
    usable: true,
    license: license || 'Não informada',
    licenseUrl: /^https:\/\//i.test(licenseUrl) ? licenseUrl : null,
    artist: artist || null,
    description,
    pageUrl,
    thumbnailUrl,
    mime,
    extension: MIME_EXTENSIONS[mime]
  }
}

async function fetchFileMetadata(title) {
  const result = await commonsApi(
    {
      prop: 'imageinfo|categories',
      titles: title,
      iiprop: 'url|mime|extmetadata',
      iiurlwidth: 800,
      cllimit: 10
    },
    'Metadados do Wikimedia Commons'
  )

  const page = result.query?.pages?.[0]
  if (!page || page.missing) {
    throw new Error('Arquivo não encontrado no Wikimedia Commons: ' + title)
  }

  const metadata = getImageMetadata(page)
  if (!metadata) {
    throw new Error('O arquivo não possui metadados de imagem: ' + title)
  }

  return { ...metadata, title: page.title }
}

async function downloadImage(metadata) {
  const response = await fetch(metadata.thumbnailUrl, {
    headers: { 'User-Agent': API_USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000)
  })

  if (!response.ok) {
    throw new Error('Download da imagem falhou: HTTP ' + response.status)
  }

  const contentType = (response.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase()

  if (contentType !== metadata.mime) {
    throw new Error(
      'O tipo de conteúdo da imagem não corresponde aos metadados.'
    )
  }

  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) {
    throw new Error('A imagem excede o limite de 2 MB.')
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('A imagem está vazia ou excede o limite de 2 MB.')
  }

  return buffer
}

function storageHeaders(config, contentType) {
  const headers = {
    apikey: config.key,
    'Content-Type': contentType
  }

  // New Supabase secret keys are opaque API keys, not JWTs.
  // The gateway translates them; passing one as Bearer causes Invalid Compact JWS.
  if (!config.key.startsWith('sb_secret_')) {
    headers.Authorization = 'Bearer ' + config.key
  }

  return headers
}

async function ensureBucket(config) {
  const response = await fetch(config.url + '/storage/v1/bucket', {
    method: 'POST',
    headers: {
      ...storageHeaders(config, 'application/json'),
      Accept: 'application/json'
    },
    body: JSON.stringify({
      id: BUCKET,
      name: BUCKET,
      public: true,
      file_size_limit: MAX_IMAGE_BYTES,
      allowed_mime_types: Object.keys(MIME_EXTENSIONS)
    }),
    signal: AbortSignal.timeout(20000)
  })

  if (response.ok) return

  const message = await response.text()
  if (response.status === 409 || /already exists/i.test(message)) {
    const existing = await fetch(config.url + '/storage/v1/bucket/' + BUCKET, {
      headers: storageHeaders(config, 'application/json'),
      signal: AbortSignal.timeout(15000)
    })

    if (!existing.ok) {
      throw new Error('Não foi possível verificar o bucket de imagens.')
    }

    const bucket = await existing.json()
    if (bucket.public !== true) {
      throw new Error(
        `O bucket ${BUCKET} já existe, mas não é público. Ajuste-o no Supabase Storage.`
      )
    }

    return
  }

  throw new Error('Não foi possível criar o bucket: ' + message)
}

function getStoragePath(accessPointId, extension) {
  const safeId = accessPointId.replace(/[^a-zA-Z0-9._-]/g, '-')
  return 'access-points/' + safeId + '.' + extension
}

async function uploadImage(config, path, buffer, contentType) {
  const encodedPath = path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  const response = await fetch(
    config.url + '/storage/v1/object/' + BUCKET + '/' + encodedPath,
    {
      method: 'POST',
      headers: {
        ...storageHeaders(config, contentType),
        'Cache-Control': '31536000',
        'x-upsert': 'true'
      },
      body: buffer,
      signal: AbortSignal.timeout(30000)
    }
  )

  if (!response.ok) {
    throw new Error(
      'Upload ao Supabase Storage falhou: ' + (await response.text())
    )
  }

  return config.url + '/storage/v1/object/public/' + BUCKET + '/' + encodedPath
}

async function updateImageRecord(
  pool,
  record,
  metadata,
  storagePath,
  imageUrl
) {
  await pool.query(
    `UPDATE access_points
     SET image_url = $2,
         image_source = $3,
         image_license = $4,
         image_license_url = $5,
         image_attribution = $6,
         image_page_url = $7,
         image_storage_path = $8,
         image_import_status = 'imported',
         image_error = NULL,
         image_checked_at = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [
      record.id,
      imageUrl,
      record.source,
      metadata.license,
      metadata.licenseUrl,
      metadata.artist,
      metadata.pageUrl,
      storagePath
    ]
  )
}

async function updateImageStatus(
  pool,
  id,
  status,
  message,
  clearImage = false
) {
  await pool.query(
    `UPDATE access_points
     SET image_import_status = $2,
         image_error = $3,
         image_url = CASE WHEN $4 THEN NULL ELSE image_url END,
         image_checked_at = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [id, status, message?.slice(0, 500) ?? null, clearImage]
  )
}

async function incrementDatabaseVersion(pool) {
  await pool.query(
    `UPDATE database_metadata
     SET version = version + 1, updated_at = NOW()
     WHERE key = 'access_points'`
  )
}

async function importOneImage(
  pool,
  config,
  record,
  title,
  options,
  knownMetadata = null
) {
  const metadata = knownMetadata ?? (await fetchFileMetadata(title))

  if (!metadata.usable) {
    if (!options.dryRun) {
      await updateImageStatus(pool, record.id, 'skipped', metadata.reason, true)
    }
    process.stdout.write(
      'Ignorada: ' + record.name + ' — ' + metadata.reason + '\n'
    )
    return false
  }

  if (options.dryRun) {
    process.stdout.write(
      'Validada: ' +
        record.name +
        ' — ' +
        metadata.title +
        ' — ' +
        metadata.license +
        '\n'
    )
    return false
  }

  const buffer = await downloadImage(metadata)
  const storagePath = getStoragePath(record.id, metadata.extension)
  const imageUrl = await uploadImage(config, storagePath, buffer, metadata.mime)
  await updateImageRecord(pool, record, metadata, storagePath, imageUrl)

  process.stdout.write(
    'Importada: ' + record.name + ' — ' + metadata.license + '\n'
  )
  return true
}





function distanceMeters(latitudeA, longitudeA, latitudeB, longitudeB) {
  const radians = (degrees) => (degrees * Math.PI) / 180
  const earthRadius = 6371000
  const latitudeDelta = radians(latitudeB - latitudeA)
  const longitudeDelta = radians(longitudeB - longitudeA)
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(latitudeA)) *
      Math.cos(radians(latitudeB)) *
      Math.sin(longitudeDelta / 2) ** 2

  return 2 * earthRadius * Math.asin(Math.sqrt(haversine))
}

async function loadCache() {
  try {
    const cache = JSON.parse(await readFile(CACHE_PATH, 'utf8'))

    // Rebuild cached file metadata once after changing the import policy.
    if (cache.metadataPolicy !== 2) {
      cache.metadata = {}
      cache.metadataPolicy = 2
    }

    return cache
  } catch {
    return { geosearch: {}, metadata: {}, metadataPolicy: 2 }
  }
}
async function saveCache(cache) {
  await mkdir(dirname(CACHE_PATH), { recursive: true })
  await writeFile(CACHE_PATH, JSON.stringify(cache, null, 2) + '\n')
}

async function fetchNearbyFiles(record, radius, cache, options) {
  const latitudeStep = 0.0022
  const longitudeStep = 0.00255
  const latitudeIndex = Math.floor(Number(record.latitude) / latitudeStep)
  const longitudeIndex = Math.floor(Number(record.longitude) / longitudeStep)
  const centerLatitude = (latitudeIndex + 0.5) * latitudeStep
  const centerLongitude = (longitudeIndex + 0.5) * longitudeStep
  const latitudeOffset = (latitudeStep * 111320) / 2
  const longitudeOffset =
    (longitudeStep *
      111320 *
      Math.cos((Number(record.latitude) * Math.PI) / 180)) /
    2
  const margin = Math.ceil(Math.hypot(latitudeOffset, longitudeOffset) + 5)
  const searchRadius = Math.min(10000, radius + margin)
  const cacheKey =
    'grid:' + latitudeIndex + ':' + longitudeIndex + ':' + radius
  const cached = cache.geosearch[cacheKey]
  const cacheIsFresh =
    cached &&
    Date.now() - Date.parse(cached.fetchedAt) < 30 * 24 * 60 * 60 * 1000

  let items = cached?.items
  const queryExecuted = !cacheIsFresh || options.refresh
  if (queryExecuted) {
    const result = await commonsApi(
      {
        list: 'geosearch',
        gscoord: centerLatitude + '|' + centerLongitude,
        gsradius: searchRadius,
        gsnamespace: 6,
        gslimit: 500
      },
      'Busca geográfica no Wikimedia Commons'
    )

    items = (result.query?.geosearch ?? []).map((item) => ({
      title: item.title,
      latitude: item.lat,
      longitude: item.lon
    }))

    cache.geosearch[cacheKey] = {
      fetchedAt: new Date().toISOString(),
      items,
      truncated: items.length >= 500
    }
    await sleep(options.delayMs)
  }

  const candidates = (items ?? [])
    .map((item) => ({
      ...item,
      geosearchTruncated: Boolean(cache.geosearch[cacheKey]?.truncated),
      distance: distanceMeters(
        Number(record.latitude),
        Number(record.longitude),
        Number(item.latitude),
        Number(item.longitude)
      )
    }))
    .filter(
      (item) =>
        Number.isFinite(item.distance) && item.distance <= radius
    )
    .sort((first, second) => first.distance - second.distance)
  candidates.queryExecuted = queryExecuted
  return candidates
}


async function fetchReviewMetadata(titles, cache, options) {
  const missing = titles.filter(
    (title) =>
      !cache.metadata[title] ||
      (cache.metadata[title].usable && !cache.metadata[title].extension) ||
      options.refresh
  )

  for (let offset = 0; offset < missing.length; offset += 40) {
    const batch = missing.slice(offset, offset + 40)
    const result = await commonsApi(
      {
        prop: 'imageinfo|categories',
        titles: batch.join('|'),
        iiprop: 'url|mime|extmetadata',
        iiurlwidth: 640,
        cllimit: 10
      },
      'Metadados de candidatas do Wikimedia Commons'
    )

    for (const page of result.query?.pages ?? []) {
      const metadata = getImageMetadata(page)
      cache.metadata[page.title] = {
        fetchedAt: new Date().toISOString(),
        title: page.title,
        usable: metadata?.usable ?? false,
        reason: metadata?.reason ?? 'Sem metadados de imagem.',
        license: metadata?.license ?? null,
        licenseUrl: metadata?.licenseUrl ?? null,
        artist: metadata?.artist ?? null,
        description: metadata?.description ?? '',
        pageUrl: metadata?.pageUrl ?? null,
        thumbnailUrl: metadata?.thumbnailUrl ?? null,
        mime: metadata?.mime ?? null,
        extension: metadata?.extension ?? null,
        categories: (page.categories ?? []).map((item) =>
          item.title.replace(/^Category:/i, '')
        )
      }
    }

    await saveCache(cache)
    if (offset + 40 < missing.length) await sleep(options.delayMs)
  }

  return cache.metadata
}

async function generateReview(pool, options) {
  const values = []
  let query = `
    WITH candidates AS (
      SELECT id, name, category, category_value, latitude, longitude, tags,
             ROW_NUMBER() OVER (
               PARTITION BY category ORDER BY md5(id)
             ) AS category_rank
      FROM access_points
      WHERE image_url IS NULL
    )
    SELECT id, name, category, category_value, latitude, longitude, tags
    FROM candidates
    ORDER BY category_rank, category, id`

  if (options.limit !== null) {
    values.push(options.limit)
    query += ' LIMIT $' + values.length
  }
  if (options.offset > 0) {
    values.push(options.offset)
    query += ' OFFSET $' + values.length
  }

  const result = await pool.query(query, values)
  const cache = await loadCache()
  const discovered = []
  let geosearchQueries = 0

  for (let index = 0; index < result.rows.length; index += 1) {
    const record = result.rows[index]
    const candidates = await fetchNearbyFiles(
      record,
      options.radius,
      cache,
      options
    )
    discovered.push({ record, candidates })
    if (candidates.queryExecuted) geosearchQueries += 1

    if (geosearchQueries > 0 && geosearchQueries % 25 === 0) {
      await saveCache(cache)
    }
    if ((index + 1) % 50 === 0) {
      process.stdout.write(
        'Busca Commons: ' +
          (index + 1) +
          '/' +
          result.rows.length +
          ' Access Points.\n'
      )
    }
  }

  await saveCache(cache)

  const titles = [
    ...new Set(
      discovered.flatMap((item) => item.candidates.map((value) => value.title))
    )
  ]
  const metadata = await fetchReviewMetadata(titles, cache, options)
  const items = discovered.map(({ record, candidates }) => ({
    record,
    candidates: candidates
      .map((candidate) => {
        const detail = metadata[candidate.title] ?? {}
        return {
          ...detail,
          title: detail.title ?? candidate.title,
          latitude: candidate.latitude,
          longitude: candidate.longitude,
          distance: candidate.distance,
          geosearchTruncated: candidate.geosearchTruncated
        }
      })
      .sort((first, second) => first.distance - second.distance)
  }))


  const proposals = items.flatMap(({ record, candidates }) => {
    const firstAvailableImage = candidates.find(
      (candidate) =>
        candidate.usable &&
        candidate.thumbnailUrl &&
        candidate.mime &&
        candidate.extension
    )

    return firstAvailableImage
      ? [{ record, candidate: firstAvailableImage }]
      : []
  })
  const selectedById = new Map(
    proposals.map(({ record, candidate }) => [record.id, candidate])
  )
  const automaticIds = new Set(selectedById.keys())

  let importSummary = { imported: 0, skipped: 0, failed: 0 }
  if (options.discover && proposals.length > 0) {
    const automaticRecords = proposals.map(({ record, candidate }) => ({
      ...record,
      commonsTitle: candidate.title,
      commonsMetadata: candidate,
      source: 'commons-geosearch'
    }))
    importSummary = await importRecords(
      pool,
      automaticRecords,
      options,
      'commons-geosearch'
    )
  }




  const reportItems = items.map(({ record, candidates }) => {
    const selected = selectedById.get(record.id)

    return {
      accessPoint: {
        id: record.id,
        name: record.name,
        category: record.category,
        categoryValue: record.category_value,
        coordinates: [record.longitude, record.latitude]
      },
      selectedImage: selected?.title ?? null,
      selectedDistance: selected?.distance ?? null,
      candidates: candidates.slice(0, 8)
    }
  })

  const report = {
    generatedAt: new Date().toISOString(),
    radiusMeters: options.radius,
    offset: options.offset,
    limit: options.limit,
    automaticImport: options.discover
      ? {
          proposed: proposals.length,
          imported: importSummary.imported,
          skipped: importSummary.skipped,
          failed: importSummary.failed,
          dryRun: options.dryRun
        }
      : false,
    note:
      'A busca cobre todos os Access Points sem imagem, salvo quando --limit é informado. Para cada ponto, seleciona a primeira imagem utilizável do Wikimedia Commons por proximidade. Não exige correspondência por nome nem revisão manual; os metadados de licença e autoria são preservados quando disponíveis.',
    items: reportItems
  }

  await mkdir(CACHE_DIR, { recursive: true })
  await writeFile(REVIEW_PATH, JSON.stringify(report, null, 2) + '\n')

  const automatic = proposals.length
  const withoutMatch = items.length - automaticIds.size

  process.stdout.write(
    'Relatório salvo em ' +
      REVIEW_PATH +
      '. Access Points analisados: ' +
      items.length +
      '; imagens selecionadas: ' +
      automatic +
      '; sem imagem encontrada: ' +
      withoutMatch +
      '.\n'
  )


  if (options.discover) {
    process.stdout.write(
      'Importação automática: ' +
        importSummary.imported +
        ' importadas; ' +
        importSummary.skipped +
        ' ignoradas; ' +
        importSummary.failed +
        ' falhas.' +
        (options.dryRun ? ' (simulação)' : '') +
        '\n'
    )
  }
}


async function importTaggedImages(pool, options) {
  const statusValues = options.retrySkipped
    ? ['pending', 'failed', 'skipped']
    : ['pending', 'failed']
  const result = await pool.query(
    `SELECT id, name, tags
     FROM access_points
     WHERE image_import_status = ANY($1::text[])
       AND (
         tags ? 'wikimedia_commons' OR
         tags->>'image' ~* '^(file|image):' OR
         tags->>'image' ~* '^https?://commons\\.wikimedia\\.org/' OR
         tags->>'image' ~* '^https?://upload\\.wikimedia\\.org/wikipedia/commons/'
       )
     ORDER BY name, id`,
    [statusValues]
  )

  await importRecords(pool, result.rows, options, 'openstreetmap')
}

async function importApprovedImages(pool, options) {
  const approvals = JSON.parse(
    await readFile(resolve(options.approvedFile), 'utf8')
  )

  if (!Array.isArray(approvals)) {
    throw new Error('O arquivo de aprovação deve conter uma lista JSON.')
  }

  const records = []
  for (const approval of approvals) {
    if (
      typeof approval?.accessPointId !== 'string' ||
      typeof approval?.commonsTitle !== 'string'
    ) {
      throw new Error('Cada aprovação precisa de accessPointId e commonsTitle.')
    }

    const result = await pool.query(
      'SELECT id, name, tags FROM access_points WHERE id = $1',
      [approval.accessPointId]
    )
    const record = result.rows[0]
    if (!record) {
      throw new Error('Access Point não encontrado: ' + approval.accessPointId)
    }

    records.push({
      ...record,
      commonsTitle: getCommonsTitle(approval.commonsTitle),
      source: 'commons-geosearch'
    })
  }

  if (records.some((record) => !record.commonsTitle)) {
    throw new Error('O arquivo de aprovação contém um título Commons inválido.')
  }

  await importRecords(pool, records, options, 'commons-geosearch')
}

async function importRecords(pool, records, options, source) {
  if (records.length === 0) {
    process.stdout.write('Nenhuma imagem elegível encontrada.\n')
    return { imported: 0, skipped: 0, failed: 0 }
  }

  const config = options.dryRun ? null : getStorageConfig()
  if (config) await ensureBucket(config)

  let imported = 0
  let skipped = 0
  let failed = 0

  for (const record of records) {
    const title = record.commonsTitle ?? getOsmCommonsTitle(record.tags ?? {})

    if (!title) {
      skipped += 1
      if (!options.dryRun) {
        await updateImageStatus(
          pool,
          record.id,
          'skipped',
          'Nenhum arquivo Wikimedia Commons explícito nas tags OSM.'
        )
      }
      continue
    }

    try {
      const succeeded = await importOneImage(
        pool,
        config,
        { ...record, source },
        title,
        options,
        record.commonsMetadata ?? null
      )
      if (succeeded) imported += 1
      else skipped += 1
    } catch (error) {
      failed += 1
      if (!options.dryRun) {
        await updateImageStatus(pool, record.id, 'failed', error.message)
      }
      process.stderr.write(
        'Falha em ' + record.name + ': ' + error.message + '\n'
      )
    }

    await sleep(options.delayMs)
  }

  if (imported > 0 && !options.dryRun) {
    await incrementDatabaseVersion(pool)
  }

  process.stdout.write(
    'Imagens processadas: ' +
      records.length +
      '; importadas: ' +
      imported +
      '; ignoradas: ' +
      skipped +
      '; falhas: ' +
      failed +
      '.\n'
  )

  if (options.dryRun) {
    process.stdout.write('Dry-run: nenhuma imagem foi enviada ou registrada.\n')
  }

  return { imported, skipped, failed }
}


async function main() {
  const options = parseArguments()
  const pool = getDatabasePool()

  try {
    if (options.review || options.discover) {
      await generateReview(pool, options)
      return
    }

    if (options.approvedFile) {
      await importApprovedImages(pool, options)
      return
    }

    await importTaggedImages(pool, options)
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
