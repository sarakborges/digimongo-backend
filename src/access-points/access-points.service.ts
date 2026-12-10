import { BadRequestException, Injectable } from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { AccessPointRow } from './access-point-row.type.js'
import { toGeoJsonFeature } from './access-point.mapper.js'

@Injectable()
export class AccessPointsService {
  constructor(private readonly database: DatabaseService) {}

  getDatabaseVersion() {
    return this.database.getDatabaseVersion()
  }

  async findByCells(cellIds: string[]) {
    const uniqueCellIds = [...new Set(cellIds.map((cellId) => cellId.trim()))]

    if (
      uniqueCellIds.length === 0 ||
      uniqueCellIds.length > 100 ||
      uniqueCellIds.some((cellId) => !/^[0-9a-f]{1,16}$/i.test(cellId))
    ) {
      throw new BadRequestException(
        'Informe de 1 a 100 identificadores de células S2 válidos.'
      )
    }

    const result = await this.database.query<AccessPointRow>(
      'SELECT * FROM access_points WHERE poi_cell_id = ANY($1::text[]) ORDER BY name',
      [uniqueCellIds]
    )

    return {
      type: 'FeatureCollection',
      name: 'Digimongo Access Points',
      source: 'OpenStreetMap',
      license: 'ODbL',
      attribution: '© OpenStreetMap contributors',
      features: result.rows.map(toGeoJsonFeature)
    }
  }
}
