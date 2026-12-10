import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg'

export type QueryParameter =
  string | number | boolean | null | string[] | Record<string, unknown>

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL')

    if (!connectionString) {
      throw new Error('DATABASE_URL não foi configurada.')
    }

    this.pool = new Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl:
        config.get<string>('DATABASE_SSL') === 'true'
          ? { rejectUnauthorized: false }
          : undefined
    })
  }

  async query<Row extends QueryResultRow = QueryResultRow>(
    statement: string,
    values: QueryParameter[] = []
  ): Promise<QueryResult<Row>> {
    try {
      return await this.pool.query<Row>(statement, values)
    } catch (error) {
      const databaseError = error as Error & { code?: string }
      console.error('[DatabaseService.query]', {
        name: databaseError.name,
        code: databaseError.code,
        message: databaseError.message
      })
      throw error
    }
  }

  async transaction<Result>(
    operation: (client: PoolClient) => Promise<Result>
  ): Promise<Result> {
    const client = await this.pool.connect()

    try {
      await client.query('BEGIN')
      const result = await operation(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async getDatabaseVersion(): Promise<number> {
    const result = await this.query<{ version: string }>(
      'SELECT version::text FROM database_metadata WHERE key = $1',
      ['access_points']
    )
    const version = result.rows[0]?.version

    if (!version) {
      throw new ServiceUnavailableException(
        'A versão do banco de Access Points não foi inicializada.'
      )
    }

    return Number(version)
  }

  async incrementDatabaseVersion(client: PoolClient): Promise<number> {
    const result = await client.query<{ version: string }>(
      'UPDATE database_metadata SET version = version + 1, updated_at = NOW() WHERE key = $1 RETURNING version::text',
      ['access_points']
    )
    const version = result.rows[0]?.version

    if (!version) {
      throw new ServiceUnavailableException(
        'Não foi possível incrementar a versão do banco.'
      )
    }

    return Number(version)
  }

  async onModuleDestroy() {
    await this.pool.end()
  }
}
