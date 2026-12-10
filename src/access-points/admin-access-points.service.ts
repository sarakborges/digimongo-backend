import {
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { PoolClient } from 'pg'
import { DatabaseService } from '../database/database.service.js'
import { CreateAccessPointDto } from './dto/create-access-point.dto.js'
import { UpdateAccessPointDto } from './dto/update-access-point.dto.js'
import { AccessPointRow, AccessPointValues } from './access-point-row.type.js'
import { toAdminAccessPoint } from './access-point.mapper.js'
import { buildAccessPointValues } from './access-point-write.helper.js'

@Injectable()
export class AdminAccessPointsService {
  constructor(private readonly database: DatabaseService) {}

  async list(query?: string, cellId?: string, page = 1, limit = 50) {
    const safePage = Math.max(1, Math.floor(page) || 1)
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit) || 50))
    const values = [query?.trim() || null, cellId?.trim() || null]
    const where = `($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR id ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR poi_cell_id = $2)`
    const [items, count, databaseVersion] = await Promise.all([
      this.database.query<AccessPointRow>(
        `SELECT * FROM access_points WHERE ${where} ORDER BY name LIMIT $3 OFFSET $4`,
        [...values, safeLimit, (safePage - 1) * safeLimit]
      ),
      this.database.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM access_points WHERE ${where}`,
        values
      ),
      this.database.getDatabaseVersion()
    ])

    return {
      page: safePage,
      limit: safeLimit,
      total: Number(count.rows[0]?.count ?? 0),
      databaseVersion,
      items: items.rows.map(toAdminAccessPoint)
    }
  }

  async findById(id: string) {
    const result = await this.database.query<AccessPointRow>(
      'SELECT * FROM access_points WHERE id = $1',
      [id]
    )
    const accessPoint = result.rows[0]

    if (!accessPoint) {
      throw new NotFoundException('Access Point não encontrado.')
    }

    return toAdminAccessPoint(accessPoint)
  }

  async create(input: CreateAccessPointDto) {
    const values = buildAccessPointValues(input)

    try {
      return await this.database.transaction(async (client) => {
        const accessPoint = await this.insert(client, values)
        const databaseVersion =
          await this.database.incrementDatabaseVersion(client)

        return { accessPoint: toAdminAccessPoint(accessPoint), databaseVersion }
      })
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new ConflictException('Já existe um Access Point com esse ID.')
      }

      throw error
    }
  }

  async update(id: string, input: UpdateAccessPointDto) {
    return this.database.transaction(async (client) => {
      const result = await client.query<AccessPointRow>(
        'SELECT * FROM access_points WHERE id = $1 FOR UPDATE',
        [id]
      )
      const current = result.rows[0]

      if (!current) {
        throw new NotFoundException('Access Point não encontrado.')
      }

      const values = buildAccessPointValues(input, current)
      const accessPoint = await this.updateRecord(client, values)
      const databaseVersion =
        await this.database.incrementDatabaseVersion(client)

      return { accessPoint: toAdminAccessPoint(accessPoint), databaseVersion }
    })
  }

  async remove(id: string) {
    return this.database.transaction(async (client) => {
      const result = await client.query(
        'DELETE FROM access_points WHERE id = $1 RETURNING id',
        [id]
      )

      if (!result.rowCount) {
        throw new NotFoundException('Access Point não encontrado.')
      }

      const databaseVersion =
        await this.database.incrementDatabaseVersion(client)

      return { id, databaseVersion }
    })
  }

  private async insert(client: PoolClient, values: AccessPointValues) {
    const result = await client.query<AccessPointRow>(
      `INSERT INTO access_points (
        id, osm_id, osm_type, name, category, category_value, categories,
        available, osm_url, image_url, latitude, longitude, original_latitude,
        original_longitude, poi_cell_id, tags
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb
      ) RETURNING *`,
      this.getValues(values)
    )

    return result.rows[0]
  }

  private async updateRecord(client: PoolClient, values: AccessPointValues) {
    const result = await client.query<AccessPointRow>(
      `UPDATE access_points SET
        osm_id = $2, osm_type = $3, name = $4, category = $5,
        category_value = $6, categories = $7::jsonb, available = $8,
        osm_url = $9, image_url = $10, latitude = $11, longitude = $12,
        original_latitude = $13, original_longitude = $14, poi_cell_id = $15,
        tags = $16::jsonb, updated_at = NOW()
      WHERE id = $1 RETURNING *`,
      this.getValues(values)
    )

    return result.rows[0]
  }

  private getValues(values: AccessPointValues) {
    return [
      values.id,
      values.osmId,
      values.osmType,
      values.name,
      values.category,
      values.categoryValue,
      JSON.stringify(values.categories),
      values.available,
      values.osmUrl,
      values.imageUrl,
      values.latitude,
      values.longitude,
      values.originalLatitude,
      values.originalLongitude,
      values.cellId,
      JSON.stringify(values.tags)
    ]
  }
}
