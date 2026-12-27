import {
  ConflictException,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { PlayerProfileDto } from './dto/player-profile.dto.js'

type PlayerStateRow = { state: Record<string, unknown> }
type PlayerIdRow = { id: string }

@Injectable()
export class PlayersService {
  constructor(private readonly database: DatabaseService) {}

  async resolvePlayerId(userId: string): Promise<string> {
    const result = await this.database.query<PlayerIdRow>(
      'SELECT id FROM players WHERE auth_user_id = $1',
      [userId]
    )
    const playerId = result.rows[0]?.id

    return playerId ?? this.ensurePlayer(userId)
  }

  private async ensurePlayer(userId: string): Promise<string> {
    const result = await this.database.query<PlayerIdRow>(
      `INSERT INTO players (auth_user_id, state)
       VALUES ($1, '{}'::jsonb)
       ON CONFLICT (auth_user_id) DO UPDATE SET auth_user_id = EXCLUDED.auth_user_id
       RETURNING id`,
      [userId]
    )
    const playerId = result.rows[0]?.id
    if (!playerId) {
      throw new UnauthorizedException('Não foi possível criar o jogador.')
    }
    return playerId
  }

  async getState(userId: string) {
    const playerId = await this.ensurePlayer(userId)
    const result = await this.database.query<PlayerStateRow>(
      'SELECT state FROM players WHERE id = $1',
      [playerId]
    )
    return { state: result.rows[0]?.state ?? {} }
  }

  async updateProfile(userId: string, patch: PlayerProfileDto) {
    const playerId = await this.ensurePlayer(userId)
    const profilePatch = patch.profile ?? {}
    let result
    try {
      result = await this.database.query<PlayerStateRow>(
        `UPDATE players
         SET state = jsonb_set(
           COALESCE(state, '{}'::jsonb),
           '{profile}',
           COALESCE(state->'profile', '{}'::jsonb) ||
           jsonb_build_object(
             'availableGifts',
             COALESCE(state->'profile'->'availableGifts', '0'::jsonb)
           ) ||
           $2::jsonb,
           true
         ),
         updated_at = NOW()
         WHERE id = $1
         RETURNING state`,
        [playerId, JSON.stringify(profilePatch)]
      )
    } catch (error) {
      const databaseError = error as {
        code?: string
        constraint?: string
      }
      if (
        databaseError.code === '23505' &&
        databaseError.constraint === 'players_profile_name_unique'
      ) {
        throw new ConflictException('Esse nome de jogador já está em uso.')
      }
      throw error
    }
    const player = result.rows[0]
    if (!player) {
      throw new UnauthorizedException('Jogador não encontrado.')
    }
    return { state: player.state }
  }
}
