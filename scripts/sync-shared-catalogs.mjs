import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const DEFAULT_CATALOG_REF = '9195a33ab1a0e84ae050b25f89f93aabd95031b1'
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
  typeof manifest.digitamas !== 'string' ||
  typeof manifest.patterns !== 'string'
) {
  throw new Error('The shared catalog manifest contains invalid entries.')
}

const [attacks, items, itemCategories, fields, digitamas, patterns, digimons] =
  await Promise.all([
    fetchJson(manifest.attacks),
    fetchJson(manifest.items),
    fetchJson(manifest.itemCategories),
    fetchJson(manifest.fields),
    fetchJson(manifest.digitamas),
    fetchJson(manifest.patterns),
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

const validFields =
  Array.isArray(fields) &&
  fields.length === 9 &&
  fields.every(
    (field) =>
      field &&
      typeof field.id === 'string' &&
      /^[a-z0-9]+$/.test(field.id) &&
      typeof field.name === 'string' &&
      typeof field.code === 'string' &&
      typeof field.image === 'string'
  )

const fieldIds = new Set(validFields ? fields.map((field) => field.id) : [])
const fieldNames = new Set(validFields ? fields.map((field) => field.name) : [])

const validDigitamas =
  validFields &&
  Array.isArray(digitamas) &&
  digitamas.length === fields.length &&
  digitamas.every(
    (digitama) =>
      digitama &&
      typeof digitama.id === 'string' &&
      typeof digitama.name === 'string' &&
      fieldIds.has(digitama.fieldId)
  ) &&
  new Set(digitamas.map((digitama) => digitama.id)).size === digitamas.length &&
  new Set(digitamas.map((digitama) => digitama.fieldId)).size === fields.length

const digimonIds = new Set(digimons.map((species) => species.id))
const validPatterns =
  Array.isArray(patterns) &&
  patterns.every(
    (pattern) =>
      pattern &&
      typeof pattern.id === 'string' &&
      /^[a-z0-9-]+$/.test(pattern.id) &&
      typeof pattern.targetSpeciesId === 'string' &&
      Array.isArray(pattern.requirements) &&
      pattern.requirements.length > 0 &&
      pattern.requirements.every(
        (requirement) =>
          requirement &&
          [
            'digitalEnergy',
            'fieldCode',
            'attributeCode',
            'speciesCode'
          ].includes(requirement.type) &&
          typeof requirement.resourceId === 'string' &&
          requirement.resourceId.trim().length > 0 &&
          Number.isFinite(requirement.percentage) &&
          requirement.percentage > 0 &&
          requirement.percentage <= 100 &&
          Number.isSafeInteger(requirement.amountPerUnit) &&
          requirement.amountPerUnit > 0 &&
          (requirement.type !== 'fieldCode' ||
            fieldNames.has(requirement.resourceId)) &&
          (requirement.type !== 'speciesCode' ||
            digimonIds.has(requirement.resourceId)) &&
          (requirement.type !== 'attributeCode' ||
            ['Data', 'Vaccine', 'Virus', 'No Attribute'].includes(
              requirement.resourceId
            )) &&
          (requirement.type !== 'digitalEnergy' ||
            requirement.resourceId === 'digitalEnergy')
      ) &&
      new Set(
        pattern.requirements.map(
          (requirement) => requirement.type + ':' + requirement.resourceId
        )
      ).size === pattern.requirements.length
  ) &&
  new Set(patterns.map((pattern) => pattern.id)).size === patterns.length

const patternIds = new Set(
  validPatterns ? patterns.map((pattern) => pattern.id) : []
)
const validPatternTargets =
  validPatterns &&
  patterns.every((pattern) => digimonIds.has(pattern.targetSpeciesId))
const validSpeciesPatterns = digimons.every(
  (species) =>
    Array.isArray(species.patternIds ?? []) &&
    (species.patternIds ?? []).every((patternId) => patternIds.has(patternId))
)

const validSpeciesFields = digimons.every(
  (species) =>
    Array.isArray(species.fields) &&
    species.fields.length > 0 &&
    species.fields.every((field) => fieldNames.has(field))
)

if (
  !attacks ||
  typeof attacks !== 'object' ||
  Array.isArray(attacks) ||
  !Array.isArray(items) ||
  !Array.isArray(itemCategories) ||
  !validFields ||
  !validDigitamas ||
  !validSpeciesFields ||
  !validPatterns ||
  !validPatternTargets ||
  !validSpeciesPatterns
) {
  throw new Error('The shared game catalogs contain invalid data.')
}

await mkdir(outputDirectory, { recursive: true })

const files = {
  'catalog-manifest.json': manifest,
  'attacks.json': attacks,
  'items.json': items,
  'item-categories.json': itemCategories,
  'fields.json': fields,
  'digitamas.json': digitamas,
  'patterns.json': patterns,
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

const summary = [
  `Synced shared catalogs from ${catalogRef}:`,
  `${digimons.length} Digimon,`,
  `${Object.keys(attacks).length} attacks,`,
  `${items.length} items,`,
  `${fields.length} Fields,`,
  `${digitamas.length} Digitamas,`,
  `${patterns.length} evolution Patterns,`,
  `${itemCategories.length} item categories.`
].join(' ')

console.log(summary)
