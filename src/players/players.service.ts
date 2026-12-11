import { createHash } from 'node:crypto'
import { Injectable, UnauthorizedException } from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { CreatePlayerSessionDto } from './dto/create-player-session.dto.js'
import { PlayerStateDto } from './dto/player-state.dto.js'

type PlayerStateRow = {
  state: Record<string, unknown>
}

type PlayerIdRow = {
  id: string
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

@Injectable()
export class PlayersService {
  constructor(private readonly database: DatabaseService) {}

  async createSession(dto: CreatePlayerSessionDto) {
    await this.database.query(
      'INSERT INTO players (access_token_hash, state) VALUES ($1, $2::jsonb) ON CONFLICT (access_token_hash) DO NOTHING',
      [hashToken(dto.token), JSON.stringify(dto.initialState ?? {})]
    )

    const result = await this.database.query<PlayerStateRow>(
      'SELECT state FROM players WHERE access_token_hash = $1',
      [hashToken(dto.token)]
    )
    const player = result.rows[0]

    if (!player) {
      throw new UnauthorizedException('Não foi possível iniciar a sessão.')
    }

    return { state: player.state }
  }

  async findPlayerIdByToken(token: string): Promise<string | null> {
    const result = await this.database.query<PlayerIdRow>(
      'SELECT id FROM players WHERE access_token_hash = $1',
      [hashToken(token)]
    )

    return result.rows[0]?.id ?? null
  }

  async getState(playerId: string) {
    const result = await this.database.query<PlayerStateRow>(
      'SELECT state FROM players WHERE id = $1',
      [playerId]
    )
    const player = result.rows[0]

    if (!player) {
      throw new UnauthorizedException('A sessão do jogador não foi encontrada.')
    }

    return { state: player.state }
  }

  async updateState(playerId: string, patch: PlayerStateDto) {
    const result = await this.database.query<PlayerStateRow>(
      'UPDATE players SET state = state || $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING state',
      [playerId, JSON.stringify(patch)]
    )
    const player = result.rows[0]

    if (!player) {
      throw new UnauthorizedException('A sessão do jogador não foi encontrada.')
    }

    return { state: player.state }
  }
}
