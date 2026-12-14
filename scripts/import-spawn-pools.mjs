import 'dotenv/config'
import { Pool } from 'pg'

const DATASET_REPOSITORY = 'sarakborges/digimongo'

function readArgument(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const sourceRef = readArgument('--ref', 'main')
const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error(
    'DATABASE_URL precisa estar configurada para importar os spawn pools.'
  )
}

const sourceUrl =
  'https://raw.githubusercontent.com/' +
  DATASET_REPOSITORY +
  '/' +
  encodeURIComponent(sourceRef) +
  '/public/data/spawns/pools.json'

const response = await fetch(sourceUrl)

if (!response.ok) {
  throw new Error('Falha ao baixar pools.json: HTTP ' + response.status)
}

const pools = await response.json()

if (
  !Array.isArray(pools) ||
  pools.some(
    (pool) =>
      !pool ||
      typeof pool.id !== 'string' ||
      !Number.isInteger(pool.version) ||
      pool.version < 1 ||
      !Array.isArray(pool.entries) ||
      pool.entries.some(
        (entry) =>
          !entry ||
          typeof entry.speciesId !== 'string' ||
          typeof entry.weight !== 'number' ||
          !Number.isFinite(entry.weight) ||
          entry.weight <= 0
      )
  )
) {
  throw new Error('O arquivo pools.json possui uma estrutura invÃ¡lida.')
}

const database = new Pool({
  connectionString,
  max: 1,
  ssl:
    process.env.DATABASE_SSL === 'true'
      ? { rejectUnauthorized: false }
      : unde¶»§q«^