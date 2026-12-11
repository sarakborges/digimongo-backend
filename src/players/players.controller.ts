import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UseGuards
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags
} from '@nestjs/swagger'
import { CreatePlayerSessionDto } from './dto/create-player-session.dto.js'
import { PlayerStateDto } from './dto/player-state.dto.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersService } from './players.service.js'

type PlayerRequest = {
  playerId: string
}

@ApiTags('players')
@Controller('players')
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

  @Post('session')
  @ApiOperation({ summary: 'Cria ou restaura uma sessão anônima de jogador' })
  createSession(@Body() body: CreatePlayerSessionDto) {
    return this.players.createSession(body)
  }

  @Get('state')
  @UseGuards(PlayerTokenGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Carrega os dados persistidos do jogador' })
  getState(@Req() request: PlayerRequest) {
    return this.players.getState(request.playerId)
  }

  @Patch('state')
  @UseGuards(PlayerTokenGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Atualiza uma ou mais seções do estado do jogador' })
  updateState(
    @Req() request: PlayerRequest,
    @Body() patch: PlayerStateDto
  ) {
    return this.players.updateState(request.playerId, patch)
  }
}
