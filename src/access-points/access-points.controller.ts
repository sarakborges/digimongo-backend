import { Controller, Get, Query } from '@nestjs/common'
import {
  ApiOperation,
  ApiQuery,
  ApiTags
} from '@nestjs/swagger'
import { AccessPointsService } from './access-points.service'

@ApiTags('access-points')
@Controller('access-points')
export class AccessPointsController {
  constructor(private readonly accessPoints: AccessPointsService) {}

  @Get('version')
  @ApiOperation({ summary: 'Retorna a versão global do banco de Access Points' })
  async getVersion() {
    return { databaseVersion: await this.accessPoints.getDatabaseVersion() }
  }

  @Get('cells')
  @ApiOperation({ summary: 'Retorna Access Points das células S2 solicitadas' })
  @ApiQuery({
    name: 'cellIds',
    required: true,
    description: 'Tokens S2 separados por vírgula'
  })
  getCells(@Query('cellIds') value: string | string[]) {
    const cellIds = Array.isArray(value)
      ? value.flatMap((entry) => entry.split(','))
      : (value ?? '').split(',')

    return this.accessPoints.findByCells(cellIds)
  }
}
