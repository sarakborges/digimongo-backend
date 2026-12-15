import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const DEFAULT_CATALOG_REF = 'aa2039320c97910eed78e5c564e3af37fbf3b482'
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
      `Failed to fetch catalog "${path}": ${response.status} ${response.statusText}`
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
  new Set(manifest.digimons).size !== manifest.digimons.length
) {
  throw new Error('The shared catalog manifest contains invalid Digimon IDs.')
}

const [attacks, items, itemCategories, digimons] = await Promise.all([
  fetchJson(manifest.attacks),
  fetchJson(manifest.items),
  fetchJson(manifest.itemCategories),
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

if (
  !attacks ||
  typeof attacks !== 'object' ||
  Array.isArray(attacks) ||
  !Array.isArray(items) ||
  !Array.isArray(itemCategories)
) {
  throw new Error(
    'The shared catalog contains an invalid attacks or items catalog.'
  )
}

await mkdir(outputDirectory, { recursive: true })

const files = {
  'catalog-manifest.json': manifest,
  'attacks.json': attacks,
  'items.json': items,
  'item-categories.json': itemCategories,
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
  `Synced shared catalogs from ${catalogRef}: ${digimons.length} Digimon, ${Object.keys(attacks).length} attacks, ${items.length} items, ${itemCategories.length} item categories.`
)
