import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const DEFAULT_CATALOG_REF = '23227f750395ee7989bdc84fd5cd6d16c9a336fc'
const RAW_CONTENT_BASE_URL = 'https://raw.githubusercontent.com/'
const catalogRef = process.env.DIGIMONGO_CATALOGS_REF ?? DEFAULT_CATALOG_REF
const catalogRoot = [
  'sarakborges/digimongo',
  catalogRef,
  'src/GameData/Catalogs'
].join('/')
const outputDirectory = resolve('src/catalogs/shared')

async function fetchJson(path) {
  const url = new URL(`${catalogRoot}/${path}`, RAW_CONTENT_BASE_URL)
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(
      `Failed to fetch catalog "${path}": ${response.status} ` +
        response.statusText
    )
  }

  return response.json()
}

const manifest = await fetchJson('catalog-manifest.json')

if (
  !manifest ||
  !Array.isArray(manifest.digimons) ||
  manifest.digimons.some(
    (id) => typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)
  ) ||
  new Set(manifest.digimons).size !== manifest.digimons.length ||
  typeof manifest.fields !== 'string' ||
  typeof manifest.digitamas !== 'string'
) {
  throw new Error('The shared catalog manifest contains invalid entries.')
}

const [attacks, items, itemCategories, fields, digitamas, digimons] =
  await Promise.all([
    fetchJson(manifest.attacks),
    fetchJson(manifest.items),
    fetchJson(manifest.itemCategories),
    fetchJson(manifest.fields),
    fetchJson(manifest.digitamas),
    Promise.all(
      manifest.digimons.map(async (id) => {
        const species = await fetchJson(`digimons/${id}.json`)

        if (!species || species.id !== id) {
          throw new Error(
            `The shared Digimon catalog entry "${id}" has a mismatched ID.`
          )
        }

        return species
      })
    )
  ])

const fieldNames = Array.isArray(fields)
  ? new Set(fields.map((field) => field?.name))
  : new Set()

if (
  !attacks ||
  typeof attacks !== 'object' ||
  Array.isArray(attacks) ||
  !Array.isArray(items) ||
  !Array.isArray(itemCategories) ||
  !Array.isArray(fields) ||
  fields.length !== 9 ||
  fields.some(
    (field) =>
      !field ||
      typeof field.id !== 'string' ||
      !/^[a-z0-9]+$/.test(field.id) ||
      typeof field.name !== 'string' ||
      typeof field.code !== 'string' ||
      typeof field.image !== 'string'
  ) ||
  new Set(fields.map((field) => field.id)).size !== fields.length ||
  new Set(fields.map((field) => field.name)).size !== fields.length ||
  !Array.isArray(digitamas) ||
  digitamas.length !== fields.length ||
  digitamas.some(
    (digitama) =>
      !digitama ||
      typeof digitama.id !== 'string' ||
      typeof digitama.name !== 'string' ||
      typeof digitama.fieldId !== 'string' ||
      !fields.some((field) => field.id === digitama.fieldId)
  ) ||
  new Set(digitamas.map((digitama) => digitama.id)).size !==
    digitamas.length ||
  new Set(digitamas.map((digitama) => digitama.fieldId)).size !==
    fields.length ||
  digimons.some(
    (species) =>
      !Array.isArray(species.fields) ||
      species.fields.length === 0 ||
      species.fields.some((field) => !fieldNames.has(field))
  )
) {
  throw new Error(
    'The shared game catalogs contain invalid attacks, items, Fields, ' +
      'Digitamas, or species Field references.'
  )
}

await mkdir(outputDirectory, { recursive: true })

const files = {
  'catalog-manifest.json': manifest,
  'attacks.json': attacks,
  'items.json': items,
  'item-categories.json': itemCategories,
  'fields.json': fields,
  'digitamas.json': digitamas,
  'digimons.json': digimons
}

await Promise.all(
  Object.entries(files).map(([filename, data]) =>
    writeFile(
      resolve(outputDirectory, filename),
      `${JSON.stringify(data, null, 2)}\n`,
      'utf8'
    )
  )
)

console.log(
  `Synced shared catalogs from ${catalogRef}: ` +
    `${digimons.length} Digimon, ${Object.keys(attacks).length} attacks, ` +
    `${items.length} items, ${fields.length} Fields, ` +
    `${digitamas.length} Digitamas, ` +
    `${itemCategories.length} item categories.`
)
