import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const DEFAULT_CATALOG_REF = '2388126101b37bbf3677d9f4798ec98596fffa28'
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
const digimonIds = new Set(digimons.map((species) => species.id))
const speciesById = new Map(digimons.map((species) => [species.id, species]))

function sharesSpeciesField(pattern, fieldName) {
  const sourceFields = speciesById.get(pattern.sourceSpeciesId)?.fields ?? []
  const targetFields = speciesById.get(pattern.targetSpeciesId)?.fields ?? []

  return sourceFields.includes(fieldName) && targetFields.includes(fieldName)
}

function getExpectedFieldCodePercentage(pattern, fieldName) {
  return sharesSpeciesField(pattern, fieldName) ? 15 : 5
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
  wildPool.entries.length === digimonIds.size &&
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

const patternDiagnostics = patterns
  .map((pattern) => {
    const issues = []
    const source = speciesById.get(pattern?.sourceSpeciesId)
    const target = speciesById.get(pattern?.targetSpeciesId)
    if (
      !pattern ||
      typeof pattern.id !== 'string' ||
      !/^[a-z0-9-]+$/.test(pattern.id)
    )
      issues.push('invalid id')
    if (
      typeof pattern?.sourceSpeciesId !== 'string' ||
      !digimonIds.has(pattern.sourceSpeciesId)
    )
      issues.push('invalid sourceSpeciesId')
    if (!source?.patternIds?.includes(pattern?.id))
      issues.push('source patternIds missing id')
    if (
      typeof pattern?.targetSpeciesId !== 'string' ||
      !digimonIds.has(pattern.targetSpeciesId)
    )
      issues.push('invalid targetSpeciesId')
    if (
      !Array.isArray(pattern?.requirements) ||
      pattern.requirements.length === 0
    )
      issues.push('missing requirements')
    const requirements = Array.isArray(pattern?.requirements)
      ? pattern.requirements
      : []
    for (const requirement of requirements) {
      if (!requirement) {
        issues.push('null requirement')
        continue
      }
      if (
        ![
          'digitalEnergy',
          'fieldCode',
          'attributeCode',
          'speciesCode'
        ].includes(requirement.type)
      )
        issues.push('unknown requirement type')
      if (
        typeof requirement.resourceId !== 'string' ||
        requirement.resourceId.trim().length === 0
      )
        issues.push('invalid resourceId')
      if (
        !Number.isFinite(requirement.percentage) ||
        requirement.percentage < 0 ||
        requirement.percentage > 100 ||
        (requirement.percentage <= 0 && requirement.mandatory !== true)
      )
        issues.push(
          'invalid percentage: ' +
            requirement.type +
            '/' +
            requirement.resourceId +
            '/' +
            requirement.percentage
        )
      if (
        !Number.isSafeInteger(requirement.amountPerUnit) ||
        requirement.amountPerUnit <= 0
      )
        issues.push('invalid amountPerUnit')
      if (
        requirement.type === 'fieldCode' &&
        !hasExpectedFieldWeight(pattern, requirement)
      )
        issues.push(
          'field code weight: ' +
            requirement.resourceId +
            '/' +
            requirement.percentage
        )
      if (
        requirement.type === 'attributeCode' &&
        !hasExpectedAttributeWeight(pattern, requirement)
      )
        issues.push(
          'attribute code weight: ' +
            requirement.resourceId +
            '/' +
            requirement.percentage +
            ' expected ' +
            (source?.attribute === target?.attribute ? 10 : 5)
        )
      if (
        requirement.type === 'speciesCode' &&
        !digimonIds.has(requirement.resourceId)
      )
        issues.push('unknown speciesCode: ' + requirement.resourceId)
      if (
        requirement.type === 'attributeCode' &&
        !['Data', 'Vaccine', 'Virus', 'No Attribute'].includes(
          requirement.resourceId
        )
      )
        issues.push('unknown attributeCode: ' + requirement.resourceId)
      if (
        requirement.type === 'digitalEnergy' &&
        !(
          requirement.resourceId === 'digitalEnergy' &&
          requirement.mandatory === true &&
          requirement.percentage === 0 &&
          requirement.amountPerUnit === 5000
        )
      )
        issues.push('invalid digitalEnergy requirement')
    }
    if (requirements.filter((item) => item?.mandatory).length !== 1)
      issues.push(
        'mandatory count: ' +
          requirements.filter((item) => item?.mandatory).length
      )
    if (
      requirements.filter((item) => item?.type === 'digitalEnergy').length !== 1
    )
      issues.push(
        'digitalEnergy count: ' +
          requirements.filter((item) => item?.type === 'digitalEnergy').length
      )
    if (
      !requirements.some(
        (item) =>
          item?.type === 'digitalEnergy' &&
          item.resourceId === 'digitalEnergy' &&
          item.mandatory === true &&
          item.percentage === 0 &&
          item.amountPerUnit === 5000
      )
    )
      issues.push('missing exact mandatory energy')
    if (
      new Set(requirements.map((item) => item?.type + ':' + item?.resourceId))
        .size !== requirements.length
    )
      issues.push('duplicate requirement')
    return { id: pattern?.id, issues }
  })
  .filter((item) => item.issues.length)
console.log(
  'Invalid pattern diagnostics:',
  JSON.stringify({
    count: patternDiagnostics.length,
    duplicatePatternIds: patterns
      .map((item) => item.id)
      .filter((id, index, all) => all.indexOf(id) !== index),
    patterns: patternDiagnostics.slice(0, 30)
  })
)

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
            'speciesCode'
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
              requirement.percentage === 0 &&
              requirement.amountPerUnit === 5000))
      ) &&
      pattern.requirements.filter((item) => item.mandatory).length === 1 &&
      pattern.requirements.filter((item) => item.type === 'digitalEnergy')
        .length === 1 &&
      pattern.requirements.some(
        (item) =>
          item.type === 'digitalEnergy' &&
          item.resourceId === 'digitalEnergy' &&
          item.mandatory === true &&
          item.percentage === 0 &&
          item.amountPerUnit === 5000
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

console.log('Catalog validation:', {
  validFields,
  validDigitamas,
  validSpeciesFields,
  validPatterns,
  validSpeciesPatterns,
  validWildPool,
  validNestPool
})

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
