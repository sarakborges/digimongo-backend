import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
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
import { CreateFriendRequestDto } from './dto/create-friend-request.dto.js'
import { DigimonActionDto, RenameDigimonDto } from './dto/player-actions.dto.js'
import { PlayerStateDto } from './dto/player-state.dto.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerFriendsService } from './player-friends.service.js'
import { PlayerItemsService } from './player-items.service.js'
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
    private readonly gameplay: GameplayActionsService,
    private readonly friends: PlayerFriendsService,
    private readonly items: PlayerItemsService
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

  @Get('inventory')
  @ApiOperation({ summary: 'Carrega as quantidades de itens do jogador' })
  getInventory(@Req() request: PlayerRequest) {
    return this.items.getInventory(request.userId)
  }

  @Get('friends')
  @ApiOperation({ summary: 'Carrega amigos e solicitações do jogador' })
  getFriends(@Req() request: PlayerRequest) {
    return this.friends.getFriends(request.userId)
  }

  @Post('friends/requests')
  @ApiOperation({ summary: 'Envia uma solicitação por Friend Code' })
  sendFriendRequest(
    @Req() request: PlayerRequest,
    @Body() body: CreateFriendRequestDto
  ) {
    return this.friends.sendRequest(request.userId, body.friendCode)
  }

  @Post('friends/requests/:requestId/accept')
  acceptFriendRequest(
    @Req() request: PlayerRequest,
    @Param('requestId', new ParseUUIDPipe()) requestId: string
  ) {
    return this.friends.acceptRequest(request.userId, requestId)
  }

  @Post('friends/requests/:requestId/reject')
  rejectFriendRequest(
    @Req() request: PlayerRequest,
    @Param('requestId', new ParseUUIDPipe()) requestId: string
  ) {
    return this.friends.rejectRequest(request.userId, requestId)
  }

  @Post('friends/requests/:requestId/cancel')
  cancelFriendRequest(
    @Req() request: PlayerRequest,
    @Param('requestId', new ParseUUIDPipe()) requestId: string
  ) {
    return this.friends.cancelRequest(request.userId, requestId)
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
  renameDigimon(@Req() request: PlayerRequest, @Body() body: RenameDigimonDto) {
    return this.gameplay.renameDigimon(
      request.userId,
      body.digimonId,
      body.nickname
    )
  }
}
