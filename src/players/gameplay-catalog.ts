export type GameplayAttack = {
  id: string
  name: string
  type: 'fast' | 'charged'
  element: string
  damage: number
  cooldown: number
}

export type GameplaySpecies = {
  id: string
  name: string
  fields: string[]
  attribute: string
  attackIds: string[]
  patternDropChance: number
  codeFragmentDrop: { min: number; max: number }
}

type AttackDefinition = [
  id: string,
  name: string,
  type: 'fast' | 'charged',
  element: string,
  damage: number,
  cooldown: number
]

const attackDefinitions: AttackDefinition[] = [
  ['charge', 'Charge', 'fast', 'Null', 5, 1.5],
  ['san-no-awa-fast', 'San no Awa', 'fast', 'Water', 5, 1.8],
  ['san-no-awa-charged', 'San no Awa', 'charged', 'Water', 28, 7.5],
  ['metal-drop', 'Metal Drop', 'charged', 'Steel', 60, 12],
  ['dokutogetoge', 'Dokutogetoge', 'charged', 'Plant', 34, 8],
  ['tackle-fast', 'Tackle', 'fast', 'Null', 5, 1.6],
  ['tackle-charged', 'Tackle', 'charged', 'Null', 30, 7],
  ['hop-attack', 'Hop Attack', 'charged', 'Null', 30, 7.5],
  ['double-bobble', 'Double Bobble', 'charged', 'Water', 32, 7.5],
  ['hot-bite', 'Hot Bite', 'charged', 'Fire', 35, 8],
  ['hop-hip', 'Hop Hip', 'charged', 'Null', 32, 7.5],
  ['awa', 'Awa', 'fast', 'Water', 5, 1.8],
  ['poyoyon-tackle', 'Poyoyon Tackle', 'charged', 'Null', 34, 8],
  ['pinecone', 'Pinecone', 'charged', 'Plant', 34, 8],
  [
    'shinshukusei-no-aru-awa',
    'Shinshukusei no aru Awa',
    'charged',
    'Water',
    34,
    8
  ],
  ['fox-tail', 'Fox Tail', 'charged', 'Null', 34, 8],
  ['sesshouseki', 'Sesshouseki', 'charged', 'Dark', 35, 8.5],
  ['pororo-breeze', 'Pororo Breeze', 'charged', 'Wind', 31, 7.5],
  ['kuuki-no-awa', 'Kuuki no Awa', 'charged', 'Water', 26, 6.5],
  ['shabon-no-awa', 'Shabon no Awa', 'charged', 'Water', 30, 7.5],
  ['shabon-flower', 'Shabon Flower', 'charged', 'Water', 32, 7],
  ['nenchakusei-no-awa', 'Nenchakusei no Awa', 'charged', 'Water', 28, 7.5],
  ['kamitsuki', 'Kamitsuki', 'fast', 'Null', 7, 1.5],
  ['smile-fang', 'Smile Fang', 'charged', 'Null', 32, 7.5],
  ['shock-shout', 'Shock Shout', 'charged', 'Electricity', 32, 8],
  ['paint-splash', 'Paint Splash', 'fast', 'Dark', 6, 1.8],
  ['rolling-black', 'Rolling Black', 'charged', 'Dark', 32, 7.5]
]

const attackEntries: [string, GameplayAttack][] = attackDefinitions.map(
  ([id, name, type, element, damage, cooldown]) => [
    id,
    { id, name, type, element, damage, cooldown }
  ]
)

export const GAMEPLAY_ATTACKS: Record<string, GameplayAttack> =
  Object.fromEntries(attackEntries)

type SpeciesDefinition = [string, string, string, string[]]

const speciesDefinitions: SpeciesDefinition[] = [
  ['budmon', 'Budmon', 'Jungle Troopers', ['san-no-awa-fast', 'dokutogetoge']],
  ['chibimon', 'Chibimon', "Dragon's Roar", ['tackle-fast', 'hop-attack']],
  [
    'chocomon',
    'Chocomon',
    'Nature Spirits',
    ['san-no-awa-fast', 'double-bobble']
  ],
  [
    'dorimon',
    'Dorimon',
    'Nature Spirits',
    ['charge', 'san-no-awa-fast', 'metal-drop']
  ],
  ['gigimon', 'Gigimon', "Dragon's Roar", ['san-no-awa-fast', 'hot-bite']],
  [
    'gummymon',
    'Gummymon',
    'Wind Guardians',
    ['san-no-awa-fast', 'double-bobble']
  ],
  ['hopmon', 'Hopmon', 'Metal Empire', ['tackle-fast', 'hop-hip']],
  [
    'koromon',
    'Koromon',
    'Virus Busters',
    ['awa', 'san-no-awa-charged', 'poyoyon-tackle']
  ],
  ['minomon', 'Minomon', 'Jungle Troopers', ['san-no-awa-fast', 'pinecone']],
  [
    'mochimon',
    'Mochimon',
    'Nature Spirits',
    ['awa', 'shinshukusei-no-aru-awa']
  ],
  ['nyaromon', 'Nyaromon', 'Virus Busters', ['awa', 'fox-tail']],
  ['pokomon', 'Pokomon', 'Nature Spirits', ['tackle-fast', 'sesshouseki']],
  ['poromon', 'Poromon', 'Wind Guardians', ['awa', 'pororo-breeze']],
  [
    'pukamon',
    'Pukamon',
    'Deep Savers',
    ['awa', 'kuuki-no-awa', 'shabon-no-awa']
  ],
  ['pyocomon', 'Pyocomon', 'Wind Guardians', ['awa', 'shabon-flower']],
  [
    'tanemon',
    'Tanemon',
    'Jungle Troopers',
    ['awa', 'nenchakusei-no-awa', 'tackle-charged']
  ],
  [
    'tokomon',
    'Tokomon',
    'Virus Busters',
    ['awa', 'kamitsuki', 'san-no-awa-charged']
  ],
  [
    'tunomon',
    'Tunomon',
    'Nature Spirits',
    ['awa', 'san-no-awa-charged', 'tackle-charged']
  ],
  ['upamon', 'Upamon', 'Deep Savers', ['tackle-fast', 'shock-shout']],
  ['wanyamon', 'Wanyamon', 'Nature Spirits', ['awa', 'smile-fang']],
  ['yarmon', 'Yarmon', 'Nightmare Soldiers', ['paint-splash', 'rolling-black']]
]

const speciesEntries: [string, GameplaySpecies][] = speciesDefinitions.map(
  ([id, name, field, attackIds]) => [
    id,
    {
      id,
      name,
      fields: [field],
      attribute: 'None',
      attackIds,
      patternDropChance: 0.05,
      codeFragmentDrop: { min: 1, max: 2 }
    }
  ]
)

export const GAMEPLAY_SPECIES: Record<string, GameplaySpecies> =
  Object.fromEntries(speciesEntries)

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
    chargedAttack:
      chargedAttacks[Math.floor(random() * chargedAttacks.length)]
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
