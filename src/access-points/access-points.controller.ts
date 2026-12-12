import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  UseGuards
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger'
import { AccessPointsService } from './access-points.service.js'
import { PlayerTokenGuard } from '../players/player-token.guard.js'
import { RecordPlayerPresenceDto } from './dto/record-player-presence.dto.js'

type PlayerRequest = { userId: string }

@ApiTags('access-points')
@Controller('access-points')
export class AccessPointsController {
  constructor(private readonly accessPoints: AccessPointsService) {}

  @Post('presence')
  @UseGuards(PlayerTokenGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Atualiza a última posição do jogador autenticado' })
  recordPresence(
    @Req() request: PlayerRequest,
    @Body() body: RecordPlayerPresenceDto
  ) {
    return this.accessPoints.recordPlayerPresence(
      request.userId,
      body.latitude,
      body.longitude
    )
  }

  @Get('version')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Retorna a versão global do banco de Access Points'
  })
  async getVersion() {
    return { databaseVersion: await this.accessPoints.getDatabaseVersion() }
  }

  @Get('cells')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Retorna Access Points das células S2 solicitadas'
  })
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
