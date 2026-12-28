import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import ts from 'typescript'

const DEFAULT_CATALOG_REF = '74d3adfe3a8548abcb4f9b128511c86900f1d5ba'
const RAW_CONTENT_BASE_URL = 'https://raw.githubusercontent.com/'
const catalogRef = process.env.DIGIMONGO_CATALOGS_REF ?? DEFAULT_CATALOG_REF
const catalogRoot = [
  'sarakborges/digimongo',
  catalogRef,
  'src/GameData/Catalogs'
].join('/')
const outputDirectory = resolve('src/catalogs/shared')

async function fetchCatalog(path) {
  const url = new URL(`${catalogRoot}/${path}`, RAW_CONTENT_BASE_URL)
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(
      `Failed to fetch catalog "${path}": ${response.status} ` +
        response.statusText
    )
  }

  const source = await response.text()
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022
    },
    reportDiagnostics: true
  })
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  )

  if (errors.length) {
    throw new Error(
      errors
        .map((diagnostic) =>
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\\n')
        )
        .join('\\n')
    )
  }

  const moduleUrl = `data:text/javascript;base64,${Buffer.from(
    transpiled.outputText
  ).toString('base64')}`
  const catalogModule = await import(moduleUrl)

  if (catalogModule.default === undefined) {
    throw new Error(`Catalog "${path}" must have a default export.`)
  }

  return catalogModule.default
}

const manifest = await fetchCatalog('catalog-manifest.ts')

if (
  !manifest ||
  !Array.isArray(manifest.digimons) ||
  manifest.digimons.some(
    (id) => typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)
  ) ||
  new Set(manifest.digimons).size !== manifest.digimons.length ||
  typeof manifest.attacks !== 'string' ||
  typeof manifest.items !== 'string' ||
  typeof manifest.itemCategories !== 'string' ||
  typeof manifest.referenceAttacks !== 'string' ||
  typeof manifest.fields !== 'string' ||
  typeof manifest.digitamas !== 'string' ||
  typeof manifest.patterns !== 'string'
) {
  throw new Error('The shared catalog manifest contains invalid entries.')
}

const [attacks, items, itemCategories, fields, digitamas, patterns, digimons] =
  await Promise.all([
    fetchCatalog(manifest.attacks),
    fetchCatalog(manifest.items),
    fetchCatalog(manifest.itemCategories),
    fetchCatalog(manifest.fields),
    fetchCatalog(manifest.digitamas),
    fetchCatalog(manifest.patterns),
    Promise.all(
      manifest.digimons.map(async (id) => {
        const species = await fetchCatalog(`digimons/${id}.ts`)

        if (!species || species.id !== id) {
          throw new Error(
            `The shared Digimon catalog entry "${id}" has a mismatched ID.`
          )
        }

        return species
      })
    )
  ])

const spawnPools = JSON.parse(
  await readFile(resolve('src/catalogs/spawns/pools.json'), 'utf8')
)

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
const itemIds = new Set(
  Array.isArray(items)
    ? items
        .filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            item.id !== 'gift' &&
            item.enabled !== false
        )
        .map((item) => item.id)
    : []
)
const digimonIds = new Set(digimons.map((species) => species.id))
const speciesById = new Map(digimons.map((species) => [species.id, species]))

function hasSourceSpeciesField(pattern, fieldName) {
  const sourceFields = speciesById.get(pattern.sourceSpeciesId)?.fields ?? []

  return sourceFields.includes(fieldName)
}

function getExpectedFieldCodePercentage(pattern, fieldName) {
  return hasSourceSpeciesField(pattern, fieldName) ? 15 : 5
}

function hasExpectedFieldWeight(pattern, requirement) {
  return (
    fieldNames.has(requirement.resourceId) &&
    requirement.percentage ===
      getExpectedFieldCodePercentage(pattern, requirement.resourceId)
  )
}

function hasExpectedAttributeWeight(pattern, requirement) {
  const sourceAttribute = speciesById.get(pattern.sourceSpeciesId)?.attribute
  const targetAttribute = speciesById.get(pattern.targetSpeciesId)?.attribute
  const percentage = sourceAttribute === targetAttribute ? 10 : 5

  return requirement.percentage === percentage
}

const wildPool = Array.isArray(spawnPools)
  ? spawnPools.find((pool) => pool.id === 'wild-common')
  : undefined
const nestPool = Array.isArray(spawnPools)
  ? spawnPools.find((pool) => pool.id === 'nest-common')
  : undefined

const validWildPool =
  wildPool &&
  wildPool.kind === 'wild' &&
  Array.isArray(wildPool.entries) &&
  wildPool.entries.length > 0 &&
  wildPool.entries.every(
    (entry) =>
      entry &&
      digimonIds.has(entry.speciesId) &&
      Number.isSafeInteger(entry.weight) &&
      entry.weight > 0
  ) &&
  new Set(wildPool.entries.map((entry) => entry.speciesId)).size ===
    wildPool.entries.length

const validNestPool =
  validWildPool &&
  nestPool &&
  nestPool.kind === 'nest' &&
  nestPool.version === 4 &&
  Array.isArray(nestPool.entries) &&
  nestPool.entries.length === wildPool.entries.length &&
  nestPool.entries.every(
    (entry, index) =>
      entry.speciesId === wildPool.entries[index].speciesId &&
      entry.weight === wildPool.entries[index].weight
  )

const validSpeciesFields = digimons.every(
  (species) =>
    Array.isArray(species.fields) &&
    species.fields.every((field) => fieldNames.has(field))
)

const validDigitamas =
  validFields &&
  validWildPool &&
  Array.isArray(digitamas) &&
  digitamas.length === fields.length &&
  digitamas.every((digitama) => {
    const field = digitama
      ? fields.find((item) => item.id === digitama.fieldId)
      : undefined
    const expectedEntries = field
      ? wildPool.entries.filter((entry) =>
          (speciesById.get(entry.speciesId)?.fields ?? []).includes(field.name)
        )
      : []

    return (
      digitama &&
      typeof digitama.id === 'string' &&
      typeof digitama.name === 'string' &&
      fieldIds.has(digitama.fieldId) &&
      Array.isArray(digitama.hatchingChance) &&
      digitama.hatchingChance.length === expectedEntries.length &&
      digitama.hatchingChance.every(
        (entry, index) =>
          entry.speciesId === expectedEntries[index].speciesId &&
          entry.weight === expectedEntries[index].weight
      )
    )
  }) &&
  new Set(digitamas.map((digitama) => digitama.id)).size === digitamas.length &&
  new Set(digitamas.map((digitama) => digitama.fieldId)).size === fields.length

const validPatterns =
  Array.isArray(patterns) &&
  patterns.every(
    (pattern) =>
      pattern &&
      typeof pattern.id === 'string' &&
      /^[a-z0-9-]+$/.test(pattern.id) &&
      typeof pattern.sourceSpeciesId === 'string' &&
      digimonIds.has(pattern.sourceSpeciesId) &&
      speciesById
        .get(pattern.sourceSpeciesId)
        ?.patternIds?.includes(pattern.id) &&
      typeof pattern.targetSpeciesId === 'string' &&
      digimonIds.has(pattern.targetSpeciesId) &&
      Array.isArray(pattern.requirements) &&
      pattern.requirements.length > 0 &&
      pattern.requirements.every(
        (requirement) =>
          requirement &&
          [
            'digitalEnergy',
            'fieldCode',
            'attributeCode',
            'speciesCode',
            'item'
          ].includes(requirement.type) &&
          typeof requirement.resourceId === 'string' &&
          requirement.resourceId.trim().length > 0 &&
          Number.isFinite(requirement.percentage) &&
          requirement.percentage >= 0 &&
          requirement.percentage <= 100 &&
          (requirement.percentage > 0 || requirement.mandatory === true) &&
          Number.isSafeInteger(requirement.amountPerUnit) &&
          requirement.amountPerUnit > 0 &&
          (requirement.type !== 'fieldCode' ||
            hasExpectedFieldWeight(pattern, requirement)) &&
          (requirement.type !== 'attributeCode' ||
            hasExpectedAttributeWeight(pattern, requirement)) &&
          (requirement.type !== 'speciesCode' ||
            digimonIds.has(requirement.resourceId)) &&
          (requirement.type !== 'attributeCode' ||
            ['Data', 'Vaccine', 'Virus', 'No Attribute'].includes(
              requirement.resourceId
            )) &&
          (requirement.type !== 'digitalEnergy' ||
            (requirement.resourceId === 'digitalEnergy' &&
              requirement.mandatory === true &&
              requirement.percentage === 0)) &&
          (requirement.type !== 'item' ||
            (itemIds.has(requirement.resourceId) &&
              requirement.mandatory === true &&
              requirement.percentage === 0)) &&
          (!['fieldCode', 'attributeCode', 'speciesCode'].includes(
            requirement.type
          ) ||
            requirement.mandatory !== true)
      ) &&
      pattern.requirements.filter((item) => item.mandatory).length ===
        1 +
          pattern.requirements.filter((item) => item.type === 'item').length &&
      pattern.requirements.filter((item) => item.type === 'digitalEnergy')
        .length === 1 &&
      pattern.requirements.some(
        (item) =>
          item.type === 'digitalEnergy' &&
          item.resourceId === 'digitalEnergy' &&
          item.mandatory === true &&
          item.percentage === 0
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
const validSpeciesPatterns = digimons.every(
  (species) =>
    Array.isArray(species.patternIds ?? []) &&
    (species.patternIds ?? []).every((patternId) => patternIds.has(patternId))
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
  !validSpeciesPatterns ||
  !validWildPool ||
  !validNestPool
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
