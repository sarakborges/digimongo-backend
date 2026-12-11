import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { PlayerStateDto } from './dto/player-state.dto.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersService } from './players.service.js'

type PlayerRequest = { userId: string }

@ApiTags('players')
@Controller('players')
@UseGuards(PlayerTokenGuard)
@ApiBearerAuth()
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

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
}
