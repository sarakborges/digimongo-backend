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
import {
  DigitamaActionDto,
  DigimonActionDto,
  RenameDigimonDto
} from './dto/player-actions.dto.js'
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
  @ApiOperation({
    summary: 'Atualiza apenas as preferências editáveis do jogador'
  })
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

  @Post('digimons/decompose')
  @ApiOperation({ summary: 'Decompõe um Digimon e concede seu Species Code' })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  decomposeDigimon(
    @Req() request: PlayerRequest,
    @Body() body: DigimonActionDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return this.gameplay.decomposeDigimon(
      request.userId,
      body.digimonId,
      idempotencyKey
    )
  }

  @Post('digimons/power-up')
  @ApiOperation({
    summary: 'Aplica Power Up com custos calculados no servidor'
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  powerUpDigimon(
    @Req() request: PlayerRequest,
    @Body() body: DigimonActionDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return this.gameplay.powerUpDigimon(
      request.userId,
      body.digimonId,
      idempotencyKey
    )
  }

  @Post('digimons/nickname')
  @ApiOperation({ summary: 'Atualiza somente o apelido de um Digimon' })
  renameDigimon(
    @Req() request: PlayerRequest,
    @Body() body: RenameDigimonDto
  ) {
    return this.gameplay.renameDigimon(
      request.userId,
      body.digimonId,
      body.nickname
    )
  }

  @Post('digitamas/remove')
  @ApiOperation({ summary: 'Remove uma Digitama da coleção' })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  removeDigitama(
    @Req() request: PlayerRequest,
    @Body() body: DigitamaActionDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return this.gameplay.removeDigitama(
      request.userId,
      body.digitamaId,
      idempotencyKey
    )
  }

  @Post('digitamas/hatch')
  @ApiOperation({ summary: 'Incuba uma Digitama e registra a estatística' })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  hatchDigitama(
    @Req() request: PlayerRequest,
    @Body() body: DigitamaActionDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    return this.gameplay.hatchDigitama(
      request.userId,
      body.digitamaId,
      idempotencyKey
    )
  }
}
