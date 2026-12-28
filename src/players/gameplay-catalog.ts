import attackCatalog from '../catalogs/shared/attacks.json' with { type: 'json' }
import digimonCatalog from '../catalogs/shared/digimons.json' with { type: 'json' }
import patternCatalog from '../catalogs/shared/patterns.json' with { type: 'json' }

export type GameplayAttack = {
  id: string
  name: string
  type: 'fast' | 'charged'
  element: string
  damage: number
  cooldown: number
}

export type GameplayPatternRequirement = {
  type: 'digitalEnergy' | 'fieldCode' | 'attributeCode' | 'speciesCode' | 'item'
  resourceId: string
  percentage: number
  amountPerUnit: number
  mandatory?: boolean
}

export type GameplayPattern = {
  id: string
  sourceSpeciesId: string
  targetSpeciesId: string
  requirements: GameplayPatternRequirement[]
}

export type GameplaySpecies = {
  id: string
  name: string
  fields: string[]
  attribute: string
  attackIds: string[]
  patternIds?: string[]
  patternDropChance: number
  codeFragmentDrop: { min: number; max: number }
}

const patternEntries = patternCatalog as unknown as GameplayPattern[]

export const GAMEPLAY_PATTERNS: Record<string, GameplayPattern> =
  Object.fromEntries(patternEntries.map((pattern) => [pattern.id, pattern]))

export const GAMEPLAY_ATTACKS = attackCatalog as unknown as Record<
  string,
  GameplayAttack
>

const speciesEntries = digimonCatalog as unknown as GameplaySpecies[]

export const GAMEPLAY_SPECIES: Record<string, GameplaySpecies> =
  Object.fromEntries(
    speciesEntries.map((species) => [
      species.id,
      {
        id: species.id,
        name: species.name,
        fields: species.fields,
        attribute: species.attribute,
        attackIds: species.attackIds,
        patternIds: species.patternIds ?? [],
        patternDropChance: species.patternDropChance,
        codeFragmentDrop: species.codeFragmentDrop
      }
    ])
  )

export type GameplayEncounterData = {
  level: number
  ivs: { attack: number; defense: number; stamina: number }
  fastAttack: GameplayAttack
  chargedAttack: GameplayAttack
}

export function selectGameplayAttacks(
  attackIds: string[],
  random: () => number = Math.random
) {
  const available = attackIds.flatMap((id) => {
    const attack = GAMEPLAY_ATTACKS[id]
    return attack ? [attack] : []
  })
  const fastAttacks = available.filter((attack) => attack.type === 'fast')
  const chargedAttacks = available.filter((attack) => attack.type === 'charged')

  if (!fastAttacks.length || !chargedAttacks.length) {
    throw new Error('A espécie não possui ataques válidos para captura.')
  }

  return {
    fastAttack: fastAttacks[Math.floor(random() * fastAttacks.length)],
    chargedAttack: chargedAttacks[Math.floor(random() * chargedAttacks.length)]
  }
}

export function createGameplayEncounterData(
  speciesId: string,
  random: () => number
): GameplayEncounterData {
  const species = GAMEPLAY_SPECIES[speciesId]

  if (!species) {
    throw new Error('A espécie não possui configuração de gameplay.')
  }

  const randomInteger = (maxExclusive: number) =>
    Math.floor(random() * maxExclusive)

  return {
    level: 1 + randomInteger(59) / 2,
    ivs: {
      attack: randomInteger(16),
      defense: randomInteger(16),
      stamina: randomInteger(16)
    },
    ...selectGameplayAttacks(species.attackIds, random)
  }
}
