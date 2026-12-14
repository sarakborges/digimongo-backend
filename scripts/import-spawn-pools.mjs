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
  throw new Error('O arquivo pools.json possui uma estrutura inválida.')
}

const database = new Pool({
  connectionString,
  max: 1,
  ssl:
    process.env.DATABASE_SSL === 'true'
      ? { rejectUnauthorized: false }
      : undefined
})

async function importPools() {
  const client = await database.connect()

  try {
    await client.query('BEGIN')

    for (const definition of pools) {
      const kind = definition.id.startsWith('nest-') ? 'nest' : 'wild'

      await client.query(
        'INSERT INTO public.spawn_pools (id, kind, version, entries) ' +
          'VALUES ($1, $2, $3, $4::jsonb) ' +
          'ON CONFLICT (id) DO UPDATE ' +
          'SET kind = EXCLUDED.kind, ' +
          'version = EXCLUDED.version, ' +
          'entries = EXCLUDED.entries ' +
          'WHERE public.spawn_pools.version < EXCLUDED.version',
        [
          definition.id,
          kind,
          definition.version,
          JSON.stringify(definition.entries)
        ]
      )
    }

    await client.query('COMMIT')
    process.stdout.write(
      'Pools processados: ' + pools.length + '; revisão: ' + sourceRef + '\n'
    )
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

try {
  await importPools()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await database.end()
}
