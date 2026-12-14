import { BadRequestException, Injectable } from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { PlayersService } from '../players/players.service.js'
import { AccessPointRow } from './access-point-row.type.js'
import { toGeoJsonFeature } from './access-point.mapper.js'
import { createDungeonFeatureCollection } from './dungeon-distribution.helper.js'
import {
  getWorldMapCellIds,
  type WorldMapCellIds
} from './world-map-cell.helper.js'

@Injectable()
export class AccessPointsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly players: PlayersService
  ) {}

  async recordPlayerPresence(
    userId: string,
    latitude: number,
    longitude: number
  ) {
    const playerId = await this.players.resolvePlayerId(userId)

    await this.database.query(
      `INSERT INTO player_world_presence (player_id, latitude, longitude, recorded_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (player_id)
       DO UPDATE SET
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         recorded_at = NOW()`,
      [playerId, latitude, longitude]
    )

    return { recordedAt: Date.now() }
  }

  getDatabaseVersion() {
    return this.database.getDatabaseVersion()
  }

  getWorldMapCellIds(latitude: number, longitude: number): WorldMapCellIds {
    return getWorldMapCellIds(latitude, longitude)
  }

  async findWorldMapSnapshot(cells: WorldMapCellIds) {
    const accessPointCellIds = new Set(cells.accessPointCellIds)
    const dungeonPoiCellIds = new Set(cells.dungeonPoiCellIds)
    const allCellIds = [
      ...new Set([...cells.accessPointCellIds, ...cells.dungeonPoiCellIds])
    ]

    const result = await this.database.query<AccessPointRow>(
      'SELECT * FROM access_points WHERE poi_cell_id = ANY($1::text[]) ORDER BY name',
      [allCellIds]
    )
    const accessPointRows = result.rows.filter((row) =>
      accessPointCellIds.has(row.poi_cell_id)
    )
    const dungeonRows = result.rows.filter((row) =>
      dungeonPoiCellIds.has(row.poi_cell_id)
    )

    return {
      accessPoints: {
        type: 'FeatureCollection' as const,
        name: 'Digimongo Access Points',
        source: 'OpenStreetMap',
        license: 'ODbL',
        attribution: '© OpenStreetMap contributors',
        features: accessPointRows.map(toGeoJsonFeature)
      },
      dungeons: createDungeonFeatureCollection(dungeonRows)
    }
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
