import 'dotenv/config'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Pool } from 'pg'

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error(
    'DATABASE_URL precisa estar configurada para executar migrations.'
  )
}

const pool = new Pool({
  connectionString,
  max: 1,
  ssl:
    process.env.DATABASE_SSL === 'true'
      ? { rejectUnauthorized: false }
      : undefined
})

async function runMigrations() {
  const client = await pool.connect()

  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())'
    )
    const directory = resolve('src/database/migrations')
    const files = (await readdir(directory))
      .filter((file) => file.endsWith('.sql'))
      .sort()

    for (const file of files) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE name = $1',
        [file]
      )

      if (applied.rowCount) continue

      const migration = await readFile(join(directory, file), 'utf8')
      await client.query('BEGIN')

      try {
        await client.query(migration)
        await client.query(
          'INSERT INTO schema_migrations (name) VALUES ($1)',
          [file]
        )
        await client.query('COMMIT')
        process.stdout.write('Aplicada: ' + file + '\n')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    client.release()
  }
}

runMigrations()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => pool.end())
