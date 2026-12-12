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

export const GAMEPLAY_ATTACKS: Record<string, GameplayAttack> = {
  charge: { id: 'charge', name: 'Charge', type: 'fast', element: 'Null', damage: 5, cooldown: 1.5 },
  'san-no-awa-fast': { id: 'san-no-awa-fast', name: 'San no Awa', type: 'fast', element: 'Water', damage: 5, cooldown: 1.8 },
  'san-no-awa-charged': { id: 'san-no-awa-charged', name: 'San no Awa', type: 'charged', element: 'Water', damage: 28, cooldown: 7.5 },
  'metal-drop': { id: 'metal-drop', name: 'Metal Drop', type: 'charged', element: 'Steel', damage: 60, cooldown: 12 },
  dokutogetoge: { id: 'dokutogetoge', name: 'Dokutogetoge', type: 'charged', element: 'Plant', damage: 34, cooldown: 8 },
  'tackle-fast': { id: 'tackle-fast', name: 'Tackle', type: 'fast', element: 'Null', damage: 5, cooldown: 1.6 },
  'tackle-charged': { id: 'tackle-charged', name: 'Tackle', type: 'charged', element: 'Null', damage: 30, cooldown: 7 },
  'hop-attack': { id: 'hop-attack', name: 'Hop Attack', type: 'charged', element: 'Null', damage: 30, cooldown: 7.5 },
  'double-bobble': { id: 'double-bobble', name: 'Double Bobble', type: 'charged', element: 'Water', damage: 32, cooldown: 7.5 },
  'hot-bite': { id: 'hot-bite', name: 'Hot Bite', type: 'charged', element: 'Fire', damage: 35, cooldown: 8 },
  'hop-hip': { id: 'hop-hip', name: 'Hop Hip', type: 'charged', element: 'Null', damage: 32, cooldown: 7.5 },
  awa: { id: 'awa', name: 'Awa', type: 'fast', element: 'Water', damage: 5, cooldown: 1.8 },
  'poyoyon-tackle': { id: 'poyoyon-tackle', name: 'Poyoyon Tackle', type: 'charged', element: 'Null', damage: 34, cooldown: 8 },
  pinecone: { id: 'pinecone', name: 'Pinecone', type: 'charged', element: 'Plant', damage: 34, cooldown: 8 },
  'shinshukusei-no-aru-awa': { id: 'shinshukusei-no-aru-awa', name: 'Shinshukusei no aru Awa', type: 'charged', element: 'Water', damage: 34, cooldown: 8 },
  'fox-tail': { id: 'fox-tail', name: 'Fox Tail', type: 'charged', element: 'Null', damage: 34, cooldown: 8 },
  sesshouseki: { id: 'sesshouseki', name: 'Sesshouseki', type: 'charged', element: 'Dark', damage: 35, cooldown: 8.5 },
  'pororo-breeze': { id: 'pororo-breeze', name: 'Pororo Breeze', type: 'charged', element: 'Wind', damage: 31, cooldown: 7.5 },
  'kuuki-no-awa': { id: 'kuuki-no-awa', name: 'Kuuki no Awa', type: 'charged', element: 'Water', damage: 26, cooldown: 6.5 },
  'shabon-no-awa': { id: 'shabon-no-awa', name: 'Shabon no Awa', type: 'charged', element: 'Water', damage: 30, cooldown: 7.5 },
  'shabon-flower': { id: 'shabon-flower', name: 'Shabon Flower', type: 'charged', element: 'Water', damage: 32, cooldown: 7 },
  'nenchakusei-no-awa': { id: 'nenchakusei-no-awa', name: 'Nenchakusei no Awa', type: 'charged', element: 'Water', damage: 28, cooldown: 7.5 },
  kamitsuki: { id: 'kamitsuki', name: 'Kamitsuki', type: 'fast', element: 'Null', damage: 7, cooldown: 1.5 },
  'smile-fang': { id: 'smile-fang', name: 'Smile Fang', type: 'charged', element: 'Null', damage: 32, cooldown: 7.5 },
  'shock-shout': { id: 'shock-shout', name: 'Shock Shout', type: 'charged', element: 'Electricity', damage: 32, cooldown: 8 },
  'paint-splash': { id: 'paint-splash', name: 'Paint Splash', type: 'fast', element: 'Dark', damage: 6, cooldown: 1.8 },
  'rolling-black': { id: 'rolling-black', name: 'Rolling Black', type: 'charged', element: 'Dark', damage: 32, cooldown: 7.5 }
}

export const GAMEPLAY_SPECIES: Record<string, GameplaySpecies> = {
  budmon: { id: 'budmon', name: 'Budmon', fields: ['Jungle Troopers'], attribute: 'None', attackIds: ['san-no-awa-fast', 'dokutogetoge'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  chibimon: { id: 'chibimon', name: 'Chibimon', fields: ["Dragon's Roar"], attribute: 'None', attackIds: ['tackle-fast', 'hop-attack'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  chocomon: { id: 'chocomon', name: 'Chocomon', fields: ['Nature Spirits'], attribute: 'None', attackIds: ['san-no-awa-fast', 'double-bobble'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  dorimon: { id: 'dorimon', name: 'Dorimon', fields: ['Nature Spirits'], attribute: 'None', attackIds: ['charge', 'san-no-awa-fast', 'metal-drop'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  gigimon: { id: 'gigimon', name: 'Gigimon', fields: ["Dragon's Roar"], attribute: 'None', attackIds: ['san-no-awa-fast', 'hot-bite'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  gummymon: { id: 'gummymon', name: 'Gummymon', fields: ['Wind Guardians'], attribute: 'None', attackIds: ['san-no-awa-fast', 'double-bobble'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  hopmon: { id: 'hopmon', name: 'Hopmon', fields: ['Metal Empire'], attribute: 'None', attackIds: ['tackle-fast', 'hop-hip'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  koromon: { id: 'koromon', name: 'Koromon', fields: ['Virus Busters'], attribute: 'None', attackIds: ['awa', 'san-no-awa-charged', 'poyoyon-tackle'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  minomon: { id: 'minomon', name: 'Minomon', fields: ['Jungle Troopers'], attribute: 'None', attackIds: ['san-no-awa-fast', 'pinecone'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  mochimon: { id: 'mochimon', name: 'Mochimon', fields: ['Nature Spirits'], attribute: 'None', attackIds: ['awa', 'shinshukusei-no-aru-awa'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  nyaromon: { id: 'nyaromon', name: 'Nyaromon', fields: ['Virus Busters'], attribute: 'None', attackIds: ['awa', 'fox-tail'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  pokomon: { id: 'pokomon', name: 'Pokomon', fields: ['Nature Spirits'], attribute: 'None', attackIds: ['tackle-fast', 'sesshouseki'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  poromon: { id: 'poromon', name: 'Poromon', fields: ['Wind Guardians'], attribute: 'None', attackIds: ['awa', 'pororo-breeze'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  pukamon: { id: 'pukamon', name: 'Pukamon', fields: ['Deep Savers'], attribute: 'None', attackIds: ['awa', 'kuuki-no-awa', 'shabon-no-awa'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  pyocomon: { id: 'pyocomon', name: 'Pyocomon', fields: ['Wind Guardians'], attribute: 'None', attackIds: ['awa', 'shabon-flower'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  tanemon: { id: 'tanemon', name: 'Tanemon', fields: ['Jungle Troopers'], attribute: 'None', attackIds: ['awa', 'nenchakusei-no-awa', 'tackle-charged'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  tokomon: { id: 'tokomon', name: 'Tokomon', fields: ['Virus Busters'], attribute: 'None', attackIds: ['awa', 'kamitsuki', 'san-no-awa-charged'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  tunomon: { id: 'tunomon', name: 'Tunomon', fields: ['Nature Spirits'], attribute: 'None', attackIds: ['awa', 'san-no-awa-charged', 'tackle-charged'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  upamon: { id: 'upamon', name: 'Upamon', fields: ['Deep Savers'], attribute: 'None', attackIds: ['tackle-fast', 'shock-shout'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  wanyamon: { id: 'wanyamon', name: 'Wanyamon', fields: ['Nature Spirits'], attribute: 'None', attackIds: ['awa', 'smile-fang'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } },
  yarmon: { id: 'yarmon', name: 'Yarmon', fields: ['Nightmare Soldiers'], attribute: 'None', attackIds: ['paint-splash', 'rolling-black'], patternDropChance: 0.05, codeFragmentDrop: { min: 1, max: 2 } }
}

export function selectGameplayAttacks(attackIds: string[]) {
  const available = attackIds.map((id) => GAMEPLAY_ATTACKS[id]).filter(Boolean)
  const fastAttacks = available.filter((attack) => attack.type === 'fast')
  const chargedAttacks = available.filter((attack) => attack.type === 'charged')
  if (!fastAttacks.length || !chargedAttacks.length) {
    throw new Error('A espécie não possui ataques válidos para captura.')
  }
  return {
    fastAttack: fastAttacks[Math.floor(Math.random() * fastAttacks.length)],
    chargedAttack: chargedAttacks[Math.floor(Math.random() * chargedAttacks.length)]
  }
}
