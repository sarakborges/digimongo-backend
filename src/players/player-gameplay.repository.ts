import {
  ConflictException,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import type { PoolClient } from 'pg'

export type GameplayPlayerRow = {
  id: string
  state: Record<string, unknown>
}

@Injectable()
export class PlayerGameplayRepository {
  async lockPlayer(
    userId: string,
    client: PoolClient
  ): Promise<GameplayPlayerRow> {
    await client.query(
      `INSERT INTO players (auth_user_id, state)
       VALUES ($1, '{}'::jsonb)
       ON CONFLICT (auth_user_id) DO NOTHING`,
      [userId]
    )

    const result = await client.query<GameplayPlayerRow>(
      'SELECT id, state FROM players WHERE auth_user_id = $1 FOR UPDATE',
      [userId]
    )
    const player = result.rows[0]

    if (!player) {
      throw new UnauthorizedException('Jogador não encontrado.')
    }

    return player
  }

  async findActionReceipt(
    client: PoolClient,
    playerId: string,
    actionType: string,
    targetId: string,
    idempotencyKey: string,
    state: Record<string, unknown>
  ) {
    const result = await client.query<{
      target_id: string
      result: Record<string, unknown>
    }>(
      `SELECT target_id, result
       FROM player_gameplay_action_receipts
       WHERE player_id = $1 AND action_type = $2 AND idempotency_key = $3`,
      [playerId, actionType, idempotencyKey]
    )
    const receipt = result.rows[0]

    if (!receipt) return null

    if (receipt.target_id !== targetId) {
      throw new ConflictException(
        'A chave de idempotência já foi usada em outra ação.'
      )
    }

    return { ...receipt.result, state, replayed: true }
  }

  async saveActionReceipt(
    client: PoolClient,
    playerId: string,
    actionType: string,
    targetId: string,
    idempotencyKey: string,
    result: Record<string, unknown>
  ) {
    await client.query(
      `INSERT INTO player_gameplay_action_receipts
         (player_id, action_type, idempotency_key, target_id, result)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [playerId, actionType, idempotencyKey, targetId, JSON.stringify(result)]
    )
  }
}
