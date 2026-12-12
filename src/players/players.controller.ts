import {
  Body,
  Controller,
  Get,
  Headers,
  Patch,
  Post,
  Req,
  UseGuards
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags
} from '@nestjs/swagger'
import { CaptureSpawnDto } from './dto/capture-spawn.dto.js'
import { CollectAccessPointDto } from './dto/collect-access-point.dto.js'
import { PlayerStateDto } from './dto/player-state.dto.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersService } from './players.service.js'

type PlayerRequest = { userId: string }

@ApiTags('players')
@Controller('players')
@UseGuards(PlayerTokenGuard)
@ApiBearerAuth()
export class PlayersController {
  constructor(
    private readonly players: PlayersService,
    private readonly gameplay: GameplayActionsService
  ) {}

  @Get('state')
  @ApiOperation({ summary: 'Carrega os dados do jogador autenticado' })
  getState(@Req() request: PlayerRequest) {
    return this.players.getState(request.userId)
  }

  @Patch('state')
  @ApiOperation({ summary: 'Atualiza os dados do jogador autenticado' })
  updateState(@Req() request: PlayerRequest, @Body() patch: PlayerStateDto) {
    return this.players.updateState(request.userId, patch)
  }

  @Post('captures')
  @ApiOperation({
    summary: 'Captura um spawn e calcula as recompensas no servidor'
  })
  captureSpawn(@Req() request: PlayerRequest, @Body() body: CaptureSpawnDto) {
    return this.gameplay.captureSpawn(
      request.userId,
      body.spawnId,
      body.noErrors
    )
  }

  @Post('access-points/interactions')
  @ApiOperation({ summary: 'Coleta a recompensa de um Access Point' })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  collectAccessPoint(
    @Req() request: PlayerRequest,
    @Body() body: CollectAccessPointDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return this.gameplay.collectAccessPoint(
      request.userId,
      body.accessPointId,
      idempotencyKey
    )
  }
}
