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
  ['fox-tail', 'Fox Tail', 'charged', 'N¶»§q«^