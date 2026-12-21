import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import { DatabaseService } from '../database/database.service.js'
import { WorldRealtimeRegistry } from '../realtime/world-realtime-registry.service.js'
import { PlayersService } from './players.service.js'

type FriendCodeRow = { id: string; auth_user_id: string | null }
type FriendRow = {
  id: string
  friendship_id: string
  name: string
  friend_code: string
  received_gift_sent_at: Date | null
  sent_gift_sent_at: Date | null
}
type RequestRow = {
  id: string
  name: string
  friend_code: string
  created_at: Date
}
type FriendState = {
  friendCode: string
  friends: {
    id: string
    friendshipId: string
    name: string
    friendCode: string
    pendingGiftReceivedAt: string | null
    pendingGiftSentAt: string | null
  }[]
  sentRequests: FriendRequest[]
  receivedRequests: FriendRequest[]
}
type FriendRequest = {
  id: string
  name: string
  friendCode: string
  createdAt: string
}

@Injectable()
export class PlayerFriendsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly players: PlayersService,
    private readonly realtime: WorldRealtimeRegistry
  ) {}

  async getFriends(userId: string): Promise<FriendState> {
    const playerId = await this.players.resolvePlayerId(userId)
    const codeResult = await this.database.query<{ friend_code: string }>(
      'SELECT friend_code FROM players WHERE id = $1',
      [playerId]
    )
    const friendCode = codeResult.rows[0]?.friend_code

    if (!friendCode) {
      throw new NotFoundException('Friend Code não encontrado.')
    }

    const friendsResult = await this.database.query<FriendRow>(
      `SELECT
         other.id,
         request.id AS friendship_id,
         COALESCE(NULLIF(other.state #>> '{profile,name}', ''), 'Unknown Player') AS name,
         other.friend_code,
         received_gift.sent_at AS received_gift_sent_at,
         sent_gift.sent_at AS sent_gift_sent_at
       FROM player_friend_requests request
       JOIN players other
         ON other.id = CASE
           WHEN request.requester_id = $1 THEN request.recipient_id
           ELSE request.requester_id
         END
       LEFT JOIN LATERAL (
         SELECT gift.created_at AS sent_at
         FROM player_friend_gifts gift
         WHERE gift.sender_id = other.id
           AND gift.recipient_id = $1
           AND gift.status = 'pending'
         ORDER BY gift.created_at DESC
         LIMIT 1
       ) received_gift ON TRUE
       LEFT JOIN LATERAL (
         SELECT gift.created_at AS sent_at
         FROM player_friend_gifts gift
         WHERE gift.sender_id = $1
           AND gift.recipient_id = other.id
           AND gift.status = 'pending'
         ORDER BY gift.created_at DESC
         LIMIT 1
       ) sent_gift ON TRUE
       WHERE request.status = 'accepted'
         AND (request.requester_id = $1 OR request.recipient_id = $1)
       ORDER BY name ASC`,
      [playerId]
    )

    const [sentResult, receivedResult] = await Promise.all([
      this.database.query<RequestRow>(
        `SELECT request.id,
           COALESCE(NULLIF(recipient.state #>> '{profile,name}', ''), 'Unknown Player') AS name,
           recipient.friend_code,
           request.created_at
         FROM player_friend_requests request
         JOIN players recipient ON recipient.id = request.recipient_id
         WHERE request.requester_id = $1 AND request.status = 'pending'
         ORDER BY request.created_at DESC`,
        [playerId]
      ),
      this.database.query<RequestRow>(
        `SELECT request.id,
           COALESCE(NULLIF(requester.state #>> '{profile,name}', ''), 'Unknown Player') AS name,
           requester.friend_code,
           request.created_at
         FROM player_friend_requests request
         JOIN players requester ON requester.id = request.requester_id
         WHERE request.recipient_id = $1 AND request.status = 'pending'
         ORDER BY request.created_at DESC`,
        [playerId]
      )
    ])

    return {
      friendCode,
      friends: friendsResult.rows.map((friend) => ({
        id: friend.id,
        friendshipId: friend.friendship_id,
        name: friend.name,
        friendCode: friend.friend_code,
        pendingGiftReceivedAt:
          friend.received_gift_sent_at?.toISOString() ?? null,
        pendingGiftSentAt: friend.sent_gift_sent_at?.toISOString() ?? null
      })),
      sentRequests: sentResult.rows.map((request) => this.toRequest(request)),
      receivedRequests: receivedResult.rows.map((request) =>
        this.toRequest(request)
      )
    }
  }

  async sendRequest(userId: string, friendCode: string) {
    const normalizedCode = friendCode.replace(/\D/g, '')
    if (!/^\d{12}$/.test(normalizedCode)) {
      throw new BadRequestException('Friend Code inválido.')
    }

    const requesterId = await this.players.resolvePlayerId(userId)
    const recipientResult = await this.database.query<FriendCodeRow>(
      'SELECT id, auth_user_id FROM players WHERE friend_code = $1',
      [normalizedCode]
    )
    const recipient = recipientResult.rows[0]

    if (!recipient) throw new NotFoundException('Jogador não encontrado.')
    if (recipient.id === requesterId) {
      throw new BadRequestException(
        'Você não pode adicionar seu próprio Friend Code.'
      )
    }

    const existing = await this.database.query<{ id: string }>(
      `SELECT id FROM player_friend_requests
       WHERE status IN ('pending', 'accepted')
         AND LEAST(requester_id, recipient_id) = LEAST($1::uuid, $2::uuid)
         AND GREATEST(requester_id, recipient_id) = GREATEST($1::uuid, $2::uuid)
       LIMIT 1`,
      [requesterId, recipient.id]
    )

    if (existing.rows.length > 0) {
      throw new ConflictException('Já existe uma solicitação ativa ou amizade.')
    }

    try {
      await this.database.query(
        `INSERT INTO player_friend_requests (requester_id, recipient_id)
         VALUES ($1, $2)`,
        [requesterId, recipient.id]
      )
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(
          'Já existe uma solicitação ativa ou amizade.'
        )
      }
      throw error
    }

    this.notify(recipient.auth_user_id, {
      type: 'friends.request.created',
      requesterName: await this.getPlayerName(requesterId)
    })

    return this.getFriends(userId)
  }

  async acceptRequest(userId: string, requestId: string) {
    const playerId = await this.players.resolvePlayerId(userId)
    const request = await this.updatePendingRequest(
      requestId,
      'recipient_id',
      playerId,
      'accepted'
    )

    await this.notifyByPlayerId(request.requester_id, {
      type: 'friends.request.accepted'
    })

    return this.getFriends(userId)
  }

  async removeFriend(userId: string, friendshipId: string) {
    const playerId = await this.players.resolvePlayerId(userId)
    const removed = await this.database.transaction(async (client) => {
      const result = await client.query<{
        requester_id: string
        recipient_id: string
      }>(
        "SELECT requester_id, recipient_id FROM player_friend_requests WHERE id = $1 AND status = 'accepted' AND (requester_id = $2 OR recipient_id = $2) FOR UPDATE",
        [friendshipId, playerId]
      )
      const friendship = result.rows[0]

      if (!friendship) {
        throw new NotFoundException('Amizade não encontrada.')
      }

      const otherPlayerId =
        friendship.requester_id === playerId
          ? friendship.recipient_id
          : friendship.requester_id

      await client.query(
        "DELETE FROM player_friend_gifts WHERE status = 'pending' AND LEAST(sender_id, recipient_id) = LEAST($1::uuid, $2::uuid) AND GREATEST(sender_id, recipient_id) = GREATEST($1::uuid, $2::uuid)",
        [playerId, otherPlayerId]
      )
      await client.query('DELETE FROM player_friend_requests WHERE id = $1', [
        friendshipId
      ])

      return otherPlayerId
    })

    await this.notifyByPlayerId(removed, { type: 'friends.removed' })
    return this.getFriends(userId)
  }

  async rejectRequest(userId: string, requestId: string) {
    const playerId = await this.players.resolvePlayerId(userId)
    const request = await this.updatePendingRequest(
      requestId,
      'recipient_id',
      playerId,
      'rejected'
    )

    await this.notifyByPlayerId(request.requester_id, {
      type: 'friends.request.rejected'
    })

    return this.getFriends(userId)
  }

  async cancelRequest(userId: string, requestId: string) {
    const playerId = await this.players.resolvePlayerId(userId)
    const request = await this.updatePendingRequest(
      requestId,
      'requester_id',
      playerId,
      'cancelled'
    )

    await this.notifyByPlayerId(request.recipient_id, {
      type: 'friends.request.cancelled'
    })

    return this.getFriends(userId)
  }

  private async updatePendingRequest(
    requestId: string,
    ownerColumn: 'requester_id' | 'recipient_id',
    playerId: string,
    status: 'accepted' | 'rejected' | 'cancelled'
  ): Promise<{ requester_id: string; recipient_id: string }> {
    const result = await this.database.query<{
      requester_id: string
      recipient_id: string
    }>(
      `UPDATE player_friend_requests
       SET status = $1, updated_at = NOW(),
           accepted_at = CASE WHEN $1 = 'accepted' THEN NOW() ELSE accepted_at END
       WHERE id = $2 AND ${ownerColumn} = $3 AND status = 'pending'
       RETURNING requester_id, recipient_id`,
      [status, requestId, playerId]
    )
    const request = result.rows[0]

    if (!request) {
      throw new NotFoundException(
        'Solicitação não encontrada ou já processada.'
      )
    }

    return request
  }

  private async getPlayerName(playerId: string) {
    const result = await this.database.query<{ name: string }>(
      `SELECT COALESCE(NULLIF(state #>> '{profile,name}', ''), 'Unknown Player') AS name
       FROM players WHERE id = $1`,
      [playerId]
    )
    return result.rows[0]?.name ?? 'Unknown Player'
  }

  private async notifyByPlayerId(
    playerId: string,
    payload: Record<string, unknown>
  ) {
    const result = await this.database.query<{ auth_user_id: string | null }>(
      'SELECT auth_user_id FROM players WHERE id = $1',
      [playerId]
    )
    this.notify(result.rows[0]?.auth_user_id ?? null, payload)
  }

  private notify(userId: string | null, payload: Record<string, unknown>) {
    if (userId) this.realtime.sendToUser(userId, payload)
  }

  private toRequest(request: RequestRow): FriendRequest {
    return {
      id: request.id,
      name: request.name,
      friendCode: request.friend_code,
      createdAt: request.created_at.toISOString()
    }
  }
}
