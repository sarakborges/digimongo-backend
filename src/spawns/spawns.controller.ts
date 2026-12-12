import { Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger'
import { PlayerTokenGuard } from '../players/player-token.guard.js'
import { SpawnsService } from './spawns.service.js'

type PlayerRequest = { userId: string }

@ApiTags('spawns')
@Controller('spawns')
@UseGuards(PlayerTokenGuard)
@ApiBearerAuth()
export class SpawnsController {
  constructor(private readonly spawns: SpawnsService) {}

  @Get('nearby')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Retorna encontros ativos próximos da posição' })
  @ApiQuery({ name: 'latitude', required: true, type: Number })
  @ApiQuery({ name: 'longitude', required: true, type: Number })
  @ApiQuery({ name: 'radiusMeters', required: true, type: Number })
  findNearby(
    @Req() request: PlayerRequest,
    @Query('latitude') latitude: string,
    @Query('longitude') longitude: string,
    @Query('radiusMeters') radiusMeters: string
  ) {
    return this.spawns.findNearby(
      request.userId,
      Number(latitude),
      Number(longitude),
      Number(radiusMeters)
    )
  }
}
