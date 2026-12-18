import 'dotenv/config'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import { readGeoJsonFeatures } from './geojson-feature-reader.mjs'
import {
  buildInsertQuery,
  toDatabaseRecord
} from './access-point-record.helper.mjs'

function parseArguments() {
  const options = {
    input: null,
    batchSize: 250,
    dryRun: false,
    replace: false
  }

  for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index]

    if (argument === '--input') {
      options.input = process.argv[++index]
    } else if (argument.startsWith('--input=')) {
      options.input = argument.slice(8)
    } else if (argument === '--batch-size') {
      options.batchSize = Number(process.argv[++index])
    } else if (argument.startsWith('--batch-size=')) {
      options.batchSize = Number(argument.slice(13))
    } else if (argument === '--dry-run') {
      options.dryRun = true
    } else if (argument === '--replace') {
      options.replace = true
    } else {
      throw new Error(`Argumento desconhecido: ${argument}`)
    }
  }

  if (!options.input) {
    throw new Error(
      'Informe o arquivo GeoJSON com --input caminho/para/pois.geojson.'
    )
  }

  if (
    !Number.isInteger(options.batchSize) ||
    options.batchSize < 1 ||
    options.batchSize > 1000
  ) {
    throw new Error('--batch-size precisa ser um inteiro entre 1 e 1000.')
  }

  options.input = resolve(options.input)
  return options
}

async function main() {
  const options = parseArguments()
  let pool
  let client
  let processed = 0
  let imported = 0
  let skipped = 0
  let databaseVersion = null
  let batch = []

  try {
    if (!options.dryRun) {
      if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL não foi configurada no arquivo .env.')
      }

      pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 1,
        connectionTimeoutMillis: 10000,
        ssl:
          process.env.DATABASE_SSL === 'true'
            ? { rejectUnauthorized: false }
            : undefined
      })
      client = await pool.connect()
      await client.query('BEGIN')

      if (options.replace) {
        await client.query('DELETE FROM access_points')
      }
    }

    for await (const feature of readGeoJsonFeatures(options.input)) {
      processed += 1
      const record = toDatabaseRecord(feature)

      if (!record) {
        skipped += 1
      } else {
        imported += 1

        if (!options.dryRun) {
          batch.push(record)

          if (batch.length >= options.batchSize) {
            await client.query(buildInsertQuery(batch), batch.flat())
            batch = []
          }
        }
      }

      if (processed % 10000 === 0) {
        process.stdout.write(
          `Lidos: ${processed.toLocaleString('pt-BR')} — válidos: ${imported.toLocaleString('pt-BR')} — ignorados: ${skipped.toLocaleString('pt-BR')}\n`
        )
      }
    }

    if (!options.dryRun && batch.length > 0) {
      await client.query(buildInsertQuery(batch), batch.flat())
    }

    if (!options.dryRun && (imported > 0 || options.replace)) {
      const result = await client.query(
        `UPDATE database_metadata
         SET version = version + 1, updated_at = NOW()
         WHERE key = 'access_points'
         RETURNING version::text`
      )
      databaseVersion = result.rows[0]?.version

      if (!databaseVersion) {
        throw new Error('Não foi possível atualizar a versão global.')
      }
    }

    if (!options.dryRun) {
      await client.query('COMMIT')
    }

    process.stdout.write(
      `Leitura concluída. Total: ${processed.toLocaleString('pt-BR')}; válidos: ${imported.toLocaleString('pt-BR')}; ignorados: ${skipped.toLocaleString('pt-BR')}.\n`
    )

    if (options.dryRun) {
      process.stdout.write('Dry-run: nenhuma alteração foi feita no banco.\n')
    } else if (databaseVersion) {
      process.stdout.write(
        `Importação publicada. Versão global: ${databaseVersion}.\n`
      )
    } else {
      process.stdout.write(
        'Nenhum registro alterado; a versão global foi mantida.\n'
      )
    }
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => undefined)
    }
    throw error
  } finally {
    client?.release()
    await pool?.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
