import { randomInt, randomUUID } from 'node:crypto'
import digitamaCatalog from '../catalogs/shared/digitamas.json' with { type: 'json' }

type DigitamaCatalogEntry = {
  id: string
}

const DIGITAMA_CATALOG = digitamaCatalog as DigitamaCatalogEntry[]

export function createPlayerDigitama(foundAt: number) {
  if (!DIGITAMA_CATALOG.length) {
    throw new Error('The shared Digitama catalog is empty.')
  }

  const digitama = DIGITAMA_CATALOG[randomInt(DIGITAMA_CATALOG.length)]

  return {
    id: randomUUID(),
    digitamaId: digitama.id,
    foundAt
  }
}
