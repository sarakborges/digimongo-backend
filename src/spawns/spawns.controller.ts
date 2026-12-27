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
import { PlayerRealtimeStateService } from '../players/player-realtime-state.service.js'
import { PlayerTokenGuard } from '../players/player-token.guard.js'
import { DismissSpawnDto } from './dto/dismiss-spawn.dto.js'
import { SpawnsService } from './spawns.service.js'

type PlayerRequest = { userId: string }

@ApiTags('spawns')
@Controller('spawns')
@UseGuards(PlayerTokenGuard)
@ApiBearerAuth()
export class SpawnsController {
  constructor(
    private readonly spawns: SpawnsService,
    private readonly playerRealtimeState: PlayerRealtimeStateService
  ) {}

  @Post('dismiss')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Descarta um encontro do jogador até o fim do spawn'
  })
  async dismiss(
    @Req() request: PlayerRequest,
    @Body() body: DismissSpawnDto
  ) {
    const result = await this.spawns.dismiss(request.userId, body.spawnId)
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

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
