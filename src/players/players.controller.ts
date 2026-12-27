import {
  Body,
  Controller,
  Get,
  Header,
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
import { AccessPointsService } from '../access-points/access-points.service.js'
import { SpawnsService } from '../spawns/spawns.service.js'
import { CaptureSpawnDto } from './dto/capture-spawn.dto.js'
import { CollectAccessPointDto } from './dto/collect-access-point.dto.js'
import { CreateFriendRequestDto } from './dto/create-friend-request.dto.js'
import { PlayerBootstrapDto } from './dto/player-bootstrap.dto.js'
import {
  DigimonActionDto,
  EvolveDigimonDto,
  RenameDigimonDto
} from './dto/player-actions.dto.js'
import { PlayerStateDto } from './dto/player-state.dto.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerFriendsService } from './player-friends.service.js'
import { PlayerFriendGiftsService } from './player-friend-gifts.service.js'
import { PlayerItemsService } from './player-items.service.js'
import { PlayerRealtimeStateService } from './player-realtime-state.service.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersService } from './players.service.js'

type PlayerRequest = { userId: string }

const SPAWN_PRELOAD_RADIUS_METERS = 1000

@ApiTags('players')
@Controller('players')
@UseGuards(PlayerTokenGuard)
@ApiBearerAuth()
export class PlayersController {
  constructor(
    private readonly players: PlayersService,
    private readonly gameplay: GameplayActionsService,
    private readonly friends: PlayerFriendsService,
    private readonly friendGifts: PlayerFriendGiftsService,
    private readonly items: PlayerItemsService,
    private readonly accessPoints: AccessPointsService,
    private readonly spawns: SpawnsService,
    private readonly playerRealtimeState: PlayerRealtimeStateService
  ) {}

  @Post('bootstrap')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Carrega em uma única resposta os dados iniciais do jogador e do mundo'
  })
  async bootstrap(
    @Req() request: PlayerRequest,
    @Body() body: PlayerBootstrapDto
  ) {
    const cells = this.accessPoints.getWorldMapCellIds(
      body.latitude,
      body.longitude
    )

    const [state, inventoryResult, friendsResult, world, spawns] =
      await Promise.all([
        this.players.getState(request.userId),
        this.items.getInventory(request.userId).then(
          (inventory) => ({ inventory, failed: false }),
          (error) => {
            console.error(
              'Could not load player inventory during bootstrap.',
              error
            )
            return { inventory: { items: [] }, failed: true }
          }
        ),
        this.friends.getFriends(request.userId).then(
          (friends) => ({ friends, failed: false }),
          (error) => {
            console.error(
              'Could not load player friends during bootstrap.',
              error
            )
            return { friends: null, failed: true }
          }
        ),
        this.accessPoints.findWorldMapSnapshot(cells),
        this.spawns.findNearby(
          request.userId,
          body.latitude,
          body.longitude,
          SPAWN_PRELOAD_RADIUS_METERS
        )
      ])

    return {
      ...state,
      inventory: inventoryResult.inventory,
      inventoryStatus: inventoryResult.failed ? 'error' : 'ready',
      friends: friendsResult.friends,
      world: {
        ...world,
        spawns
      }
    }
  }

  @Get('state')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Carrega o estado do jogador e os dados sociais da sessão'
  })
  async getState(@Req() request: PlayerRequest) {
    const [state, friends] = await Promise.all([
      this.players.getState(request.userId),
      this.friends.getFriends(request.userId)
    ])

    return { ...state, friends }
  }

  @Patch('state')
  @ApiOperation({
    summary: 'Atualiza apenas as preferências editáveis do jogador'
  })
  async updateState(
    @Req() request: PlayerRequest,
    @Body() patch: PlayerStateDto
  ) {
    const result = await this.players.updateState(request.userId, patch)

    if (patch.profile?.name !== undefined) {
      await this.friends.notifyFriendsProfileUpdated(request.userId)
    }

    await this.playerRealtimeState.publish(request.userId)
    return result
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

  @Get('friends/:friendId/profile')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Carrega os dados públicos de um amigo' })
  getFriendProfile(
    @Req() request: PlayerRequest,
    @Param('friendId', new ParseUUIDPipe()) friendId: string
  ) {
    return this.friendGifts.getFriendProfile(request.userId, friendId)
  }

  @Post('friends/:friendId/gifts')
  @ApiOperation({ summary: 'Envia um gift pendente para um amigo' })
  async sendFriendGift(
    @Req() request: PlayerRequest,
    @Param('friendId', new ParseUUIDPipe()) friendId: string
  ) {
    const result = await this.friendGifts.sendGift(request.userId, friendId)
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

  @Post('friends/:friendId/gifts/open')
  @ApiOperation({ summary: 'Abre um gift recebido e concede suas recompensas' })
  async openFriendGift(
    @Req() request: PlayerRequest,
    @Param('friendId', new ParseUUIDPipe()) friendId: string
  ) {
    const result = await this.friendGifts.openGift(request.userId, friendId)
    await this.friends.notifyFriendsProfileUpdated(request.userId)
    await this.playerRealtimeState.publish(request.userId)
    return result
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
  async captureSpawn(
    @Req() request: PlayerRequest,
    @Body() body: CaptureSpawnDto
  ) {
    const result = await this.gameplay.captureSpawn(
      request.userId,
      body.spawnId,
      body.noErrors
    )
    await this.friends.notifyFriendsProfileUpdated(request.userId)
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

  @Post('access-points/interactions')
  @ApiOperation({ summary: 'Coleta a recompensa de um Access Point' })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async collectAccessPoint(
    @Req() request: PlayerRequest,
    @Body() body: CollectAccessPointDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    const result = await this.gameplay.collectAccessPoint(
      request.userId,
      body.accessPointId,
      idempotencyKey
    )
    await this.friends.notifyFriendsProfileUpdated(request.userId)
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

  @Post('digimons/decompose')
  @ApiOperation({ summary: 'Decompõe um Digimon e concede seu Species Code' })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async decomposeDigimon(
    @Req() request: PlayerRequest,
    @Body() body: DigimonActionDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    const result = await this.gameplay.decomposeDigimon(
      request.userId,
      body.digimonId,
      idempotencyKey
    )
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

  @Post('digimons/power-up')
  @ApiOperation({
    summary: 'Aplica Power Up com custos calculados no servidor'
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async powerUpDigimon(
    @Req() request: PlayerRequest,
    @Body() body: DigimonActionDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    const result = await this.gameplay.powerUpDigimon(
      request.userId,
      body.digimonId,
      idempotencyKey
    )
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

  @Post('digimons/evolve')
  @ApiOperation({
    summary:
      'Evolui um Digimon consumindo uma composição de recursos validada no servidor'
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async evolveDigimon(
    @Req() request: PlayerRequest,
    @Body() body: EvolveDigimonDto,
    @Headers('idempotency-key') idempotencyKey: string
  ) {
    const result = await this.gameplay.evolveDigimon(
      request.userId,
      body.digimonId,
      body.patternId,
      body.composition,
      idempotencyKey
    )
    await this.playerRealtimeState.publish(request.userId)
    return result
  }

  @Post('digimons/nickname')
  @ApiOperation({ summary: 'Atualiza somente o apelido de um Digimon' })
  async renameDigimon(
    @Req() request: PlayerRequest,
    @Body() body: RenameDigimonDto
  ) {
    const result = await this.gameplay.renameDigimon(
      request.userId,
      body.digimonId,
      body.nickname
    )
    await this.playerRealtimeState.publish(request.userId)
    return result
  }
}
