import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import { PlayersService } from './players.service.js'

type PlayerRequest = {
  headers: {
    authorization?: string
  }
  playerId?: string
}

@Injectable()
export class PlayerTokenGuard implements CanActivate {
  constructor(private readonly players: PlayersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlayerRequest>()
    const authorization = request.headers.authorization
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{32,128})$/i)

    if (!match?.[1]) {
      throw new UnauthorizedException('A sessão do jogador é inválida.')
    }

    const playerId = await this.players.findPlayerIdByToken(match[1])

    if (!playerId) {
      throw new UnauthorizedException('A sessão do jogador não foi encontrada.')
    }

    request.playerId = playerId
    return true
  }
}
