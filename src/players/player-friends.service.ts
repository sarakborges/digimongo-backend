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
type FriendProfile = {
  id: string
  name: string
  experience: number
  dailyStreaks: {
    captures: { lastDate: string; days: number }
    accessPoints: { lastDate: string; days: number }
  }
  availableGifts: number
  giftStatus: 'none' | 'sent' | 'received' | 'sent-today'
}

type PublicFriendProfile = Pick<
  FriendProfile,
  'id' | 'name' | 'experience' | 'dailyStreaks'
>

type FriendRow = {
  id: string
  friendship_id: string
  name: string
  friend_code: string
  friend_state: Record<string, unknown>
  gift_status: FriendProfile['giftStatus']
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
    profile: FriendProfile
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

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function toDailyStreak(value: unknown) {
  const streak = asRecord(value)
  return {
    lastDate: typeof streak.lastDate === 'string' ? streak.lastDate : '',
    days: Math.max(0, Number(streak.days) || 0)
  }
}

function toPublicFriendProfile(
  id: string,
  name: string,
  state: Record<string, unknown>
): PublicFriendProfile {
  const profile = asRecord(asRecord(state).profile)
  const dailyStreaks = asRecord(profile.dailyStreaks)

  return {
    id,
    name,
    experience: Math.max(0, Number(profile.experience) || 0),
    dailyStreaks: {
      captures: toDailyStreak(dailyStreaks.captures),
      accessPoints: toDailyStreak(dailyStreaks.accessPoints)
    }
  }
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
    const codeResult = await this.database.query<{
      friend_code: string
      state: Record<string, unknown>
    }>('SELECT friend_code, state FROM players WHERE id = $1', [playerId])
    const player = codeResult.rows[0]

    if (!player?.friend_code) {
      throw new NotFoundException('Friend Code não encontrado.')
    }

    const friendCode = player.friend_code
    const viewerProfile = asRecord(asRecord(player.state).profile)
    const availableGifts = Math.min(
      20,
      Math.max(0, Math.floor(Number(viewerProfile.availableGifts) || 0))
    )

    const friendsResult = await this.database.query<FriendRow>(
      `SELECT
         other.id,
         request.id AS friendship_id,
         COALESCE(NULLIF(other.state #>> '{profile,name}', ''), 'Unknown Player') AS name,
         other.friend_code,
         other.state AS friend_state,
         CASE
           WHEN EXISTS (
             SELECT 1 FROM player_friend_gifts gift
             WHERE gift.sender_id = other.id
               AND gift.recipient_id = $1
               AND gift.status = 'pending'
           ) THEN 'received'
           WHEN EXISTS (
             SELECT 1 FROM player_friend_gifts gift
             WHERE gift.sender_id = $1
               AND gift.recipient_id = other.id
               AND gift.status = 'pending'
           ) THEN 'sent'
           WHEN EXISTS (
             SELECT 1 FROM player_friend_gifts gift
             WHERE gift.sender_id = $1
               AND gift.recipient_id = other.id
               AND gift.sent_on = (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE
           ) THEN 'sent-today'
           ELSE 'none'
         END AS gift_status,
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
        pendingGiftSentAt: friend.sent_gift_sent_at?.toISOString() ?? null,
        profile: {
          ...toPublicFriendProfile(friend.id, friend.name, friend.friend_state),
          availableGifts,
          giftStatus: friend.gift_status
        }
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

    await this.notifyByUserId(recipient.auth_user_id, {
      type: 'friends.request.created',
      requesterName: await this.getPlayerName(requesterId)
    })

    return this.getFriendsAndNotifyUser(userId)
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

    return this.getFriendsAndNotifyUser(userId)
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
    return this.getFriendsAndNotifyUser(userId)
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

    return this.getFriendsAndNotifyUser(userId)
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

    return this.getFriendsAndNotifyUser(userId)
  }

  async notifyFriendsStateByPlayerId(playerId: string): Promise<void> {
    await this.notifyByPlayerId(playerId)
  }

  async notifyFriendsProfileUpdated(userId: string): Promise<void> {
    try {
      const playerId = await this.players.resolvePlayerId(userId)
      const [playerResult, friendsResult] = await Promise.all([
        this.database.query<{ state: Record<string, unknown> }>(
          'SELECT state FROM players WHERE id = $1',
          [playerId]
        ),
        this.database.query<{ auth_user_id: string | null }>(
          `SELECT other.auth_user_id
           FROM player_friend_requests friendship
           JOIN players other
             ON other.id = CASE
               WHEN friendship.requester_id = $1 THEN friendship.recipient_id
               ELSE friendship.requester_id
             END
           WHERE friendship.status = 'accepted'
             AND (friendship.requester_id = $1 OR friendship.recipient_id = $1)
             AND other.auth_user_id IS NOT NULL`,
          [playerId]
        )
      ])
      const state = playerResult.rows[0]?.state
      if (!state) return

      const profile = asRecord(asRecord(state).profile)
      const name =
        typeof profile.name === 'string' && profile.name.trim()
          ? profile.name
          : 'Unknown Player'
      const snapshot = toPublicFriendProfile(playerId, name, state)

      friendsResult.rows.forEach(({ auth_user_id }) => {
        this.notify(auth_user_id, {
          type: 'friends.profile.updated',
          friendId: playerId,
          profile: snapshot
        })
      })
    } catch (error) {
      console.error('Could not notify friends about a profile update.', error)
    }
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

  private async getFriendsAndNotifyUser(userId: string) {
    const friends = await this.getFriends(userId)
    this.notify(userId, { type: 'friends.state.updated', friends })
    return friends
  }

  private async notifyByPlayerId(
    playerId: string,
    payload?: Record<string, unknown>
  ) {
    try {
      const result = await this.database.query<{ auth_user_id: string | null }>(
        'SELECT auth_user_id FROM players WHERE id = $1',
        [playerId]
      )
      await this.notifyByUserId(result.rows[0]?.auth_user_id ?? null, payload)
    } catch (error) {
      console.error(
        'Could not notify player about a friends state update.',
        error
      )
    }
  }

  private async notifyByUserId(
    userId: string | null,
    payload?: Record<string, unknown>
  ) {
    if (!userId) return

    try {
      const friends = await this.getFriends(userId)
      this.notify(userId, { type: 'friends.state.updated', friends })
      if (payload) this.notify(userId, payload)
    } catch (error) {
      console.error(
        'Could not publish a friends state update.',
        error
      )
    }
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
