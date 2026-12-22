import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from '@nestjs/common'
import type { PoolClient } from 'pg'

import { DatabaseService } from '../database/database.service.js'
import { PlayersService } from './players.service.js'
import { WorldRealtimeRegistry } from '../realtime/world-realtime-registry.service.js'
import { createPlayerDigitama } from './create-player-digitama.helper.js'

const MAX_PLAYER_DIGITAMAS = 9
const MAX_PLAYER_GIFTS = 20
const GIFT_REWARDS = {
  experience: 100,
  digitalEnergy: 10,
  digitamas: 1
}

type FriendGiftRow = {
  id: string
  rewards: {
    experience: number
    digitalEnergy: number
    digitamas: number
  }
}

type PlayerStateRow = {
  state: Record<string, unknown>
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

@Injectable()
export class PlayerFriendGiftsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly players: PlayersService,
    private readonly realtime: WorldRealtimeRegistry
  ) {}

  async getFriendProfile(userId: string, friendId: string) {
    const viewerId = await this.players.resolvePlayerId(userId)
    this.assertDifferentPlayers(viewerId, friendId)

    const result = await this.database.query<{
      id: string
      name: string
      viewer_state: Record<string, unknown>
      gift_status: 'none' | 'sent' | 'received' | 'sent-today'
      state: Record<string, unknown>
    }>(
      `SELECT
         friend.id,
         friend.state,
         viewer.state AS viewer_state,
         COALESCE(
           NULLIF(friend.state #>> '{profile,name}', ''),
           'Unknown Player'
         ) AS name,
         CASE
           WHEN EXISTS (
             SELECT 1 FROM player_friend_gifts gift
             WHERE gift.sender_id = friend.id
               AND gift.recipient_id = $1
               AND gift.status = 'pending'
           ) THEN 'received'
           WHEN EXISTS (
             SELECT 1 FROM player_friend_gifts gift
             WHERE gift.sender_id = $1
               AND gift.recipient_id = friend.id
               AND gift.status = 'pending'
           ) THEN 'sent'
           WHEN EXISTS (
             SELECT 1 FROM player_friend_gifts gift
             WHERE gift.sender_id = $1
               AND gift.recipient_id = friend.id
               AND gift.sent_on =
                 (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE
           ) THEN 'sent-today'
           ELSE 'none'
         END AS gift_status
       FROM player_friend_requests friendship
       JOIN players friend ON friend.id = $2
       JOIN players viewer ON viewer.id = $1
       WHERE friendship.status = 'accepted'
         AND LEAST(friendship.requester_id, friendship.recipient_id) =
           LEAST($1::uuid, $2::uuid)
         AND GREATEST(friendship.requester_id, friendship.recipient_id) =
           GREATEST($1::uuid, $2::uuid)
       LIMIT 1`,

      [viewerId, friendId]
    )
    const profile = result.rows[0]

    if (!profile) throw new NotFoundException('Amigo não encontrado.')

    const playerProfile = asRecord(asRecord(profile.state).profile)
    const viewerProfile = asRecord(asRecord(profile.viewer_state).profile)
    const dailyStreaks = asRecord(playerProfile.dailyStreaks)
    const captures = asRecord(dailyStreaks.captures)
    const accessPoints = asRecord(dailyStreaks.accessPoints)

    return {
      id: profile.id,
      name: profile.name,
      experience: Math.max(0, Number(playerProfile.experience) || 0),
      dailyStreaks: {
        captures: {
          lastDate:
            typeof captures.lastDate === 'string' ? captures.lastDate : '',
          days: Math.max(0, Number(captures.days) || 0)
        },
        accessPoints: {
          lastDate:
            typeof accessPoints.lastDate === 'string'
              ? accessPoints.lastDate
              : '',
          days: Math.max(0, Number(accessPoints.days) || 0)
        }
      },
      availableGifts: Math.min(
        MAX_PLAYER_GIFTS,
        Math.max(0, Math.floor(Number(viewerProfile.availableGifts) || 0))
      ),
      giftStatus: profile.gift_status
    }
  }

  async sendGift(userId: string, recipientId: string) {
    const senderId = await this.players.resolvePlayerId(userId)
    this.assertDifferentPlayers(senderId, recipientId)

    const result = await this.database.transaction(async (client) => {
      await this.lockPlayers(client, senderId, recipientId)
      await this.assertFriendship(client, senderId, recipientId)
      await this.assertNoPendingGift(client, senderId, recipientId)
      await this.assertDailyLimit(client, senderId, recipientId)

      const senderResult = await client.query<PlayerStateRow>(
        'SELECT state FROM players WHERE id = $1 FOR UPDATE',
        [senderId]
      )
      const senderState = asRecord(senderResult.rows[0]?.state)
      const senderProfile = asRecord(senderState.profile)
      const currentAvailableGifts = Math.min(
        MAX_PLAYER_GIFTS,
        Math.max(0, Math.floor(Number(senderProfile.availableGifts) || 0))
      )

      if (currentAvailableGifts <= 0) {
        throw new BadRequestException('Você não possui gifts para enviar.')
      }

      const remaining = currentAvailableGifts - 1
      const nextSenderState = {
        ...senderState,
        profile: { ...senderProfile, availableGifts: remaining }
      }

      await client.query(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1',
        [senderId, JSON.stringify(nextSenderState)]
      )

      let sentAt = new Date().toISOString()
      try {
        const giftResult = await client.query<{ created_at: Date }>(
          'INSERT INTO player_friend_gifts (sender_id, recipient_id, rewards) VALUES ($1, $2, $3::jsonb) RETURNING created_at',
          [senderId, recipientId, JSON.stringify(GIFT_REWARDS)]
        )
        sentAt = giftResult.rows[0]?.created_at?.toISOString() ?? sentAt
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            'Já existe um gift pendente ou enviado hoje para este amigo.'
          )
        }
        throw error
      }

      return { availableGifts: remaining, sentAt }
    })

    await this.notifyGiftPartner(recipientId)
    return result
  }

  async openGift(userId: string, senderId: string) {
    const recipientId = await this.players.resolvePlayerId(userId)
    this.assertDifferentPlayers(senderId, recipientId)

    const result = await this.database.transaction(async (client) => {
      await this.lockPlayers(client, senderId, recipientId)
      await this.assertFriendship(client, senderId, recipientId)

      const giftResult = await client.query<FriendGiftRow>(
        "SELECT id, rewards FROM player_friend_gifts WHERE sender_id = $1 AND recipient_id = $2 AND status = 'pending' FOR UPDATE",
        [senderId, recipientId]
      )
      const gift = giftResult.rows[0]

      if (!gift) {
        throw new NotFoundException('Não há gift pendente para abrir.')
      }

      const playerResult = await client.query<PlayerStateRow>(
        'SELECT state FROM players WHERE id = $1 FOR UPDATE',
        [recipientId]
      )
      const currentState = asRecord(playerResult.rows[0]?.state)
      const currentProfile = asRecord(currentState.profile)
      const currentDigitamas = Array.isArray(currentState.digitamas)
        ? currentState.digitamas
        : []
      const rewards = {
        experience: Number(gift.rewards.experience) || 0,
        digitalEnergy: Number(gift.rewards.digitalEnergy) || 0,
        digitamas: Number(gift.rewards.digitamas) || 0
      }
      const now = Date.now()
      const digitama =
        currentDigitamas.length < MAX_PLAYER_DIGITAMAS &&
        rewards.digitamas > 0
          ? createPlayerDigitama(now)
          : null
      const digitamaCount = digitama ? 1 : 0
      const nextState = {
        ...currentState,
        profile: {
          ...currentProfile,
          experience:
            (Number(currentProfile.experience) || 0) + rewards.experience,
          digitalEnergy:
            (Number(currentProfile.digitalEnergy) || 0) + rewards.digitalEnergy
        },
        digitamas: digitama
          ? [...currentDigitamas, digitama]
          : currentDigitamas
      }

      await client.query(
        'UPDATE players SET state = $2::jsonb, updated_at = NOW() WHERE id = $1',
        [recipientId, JSON.stringify(nextState)]
      )
      await client.query(
        "UPDATE player_friend_gifts SET status = 'opened', opened_at = NOW() WHERE id = $1",
        [gift.id]
      )

      return {
        state: nextState,
        rewards: {
          experience: rewards.experience,
          digitalEnergy: rewards.digitalEnergy,
          digitamas: digitamaCount
        }
      }
    })

    await this.notifyGiftPartner(senderId)
    return result
  }

  private async notifyGiftPartner(playerId: string) {
    try {
      const result = await this.database.query<{
        auth_user_id: string | null
      }>('SELECT auth_user_id FROM players WHERE id = $1', [playerId])
      const userId = result.rows[0]?.auth_user_id
      if (userId) {
        this.realtime.sendToUser(userId, { type: 'friends.gift.updated' })
      }
    } catch (error) {
      console.error('Could not notify friend about a gift update.', error)
    }
  }

  private assertDifferentPlayers(firstId: string, secondId: string) {
    if (firstId === secondId) {
      throw new BadRequestException(
        'Não é possível enviar gifts para si mesmo.'
      )
    }
  }

  private async lockPlayers(
    client: PoolClient,
    firstId: string,
    secondId: string
  ) {
    await client.query(
      'SELECT id FROM players WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [[firstId, secondId]]
    )
  }

  private async assertFriendship(
    client: PoolClient,
    firstId: string,
    secondId: string
  ) {
    const result = await client.query(
      "SELECT id FROM player_friend_requests WHERE status = 'accepted' AND LEAST(requester_id, recipient_id) = LEAST($1::uuid, $2::uuid) AND GREATEST(requester_id, recipient_id) = GREATEST($1::uuid, $2::uuid) FOR SHARE",
      [firstId, secondId]
    )
    if (!result.rows[0]) {
      throw new NotFoundException('Amizade não encontrada.')
    }
  }

  private async assertNoPendingGift(
    client: PoolClient,
    senderId: string,
    recipientId: string
  ) {
    const result = await client.query(
      "SELECT id FROM player_friend_gifts WHERE status = 'pending' AND sender_id = $1 AND recipient_id = $2 LIMIT 1",
      [senderId, recipientId]
    )
    if (result.rows[0]) {
      throw new ConflictException(
        'Este amigo ainda possui um gift pendente para abrir.'
      )
    }
  }

  private async assertDailyLimit(
    client: PoolClient,
    senderId: string,
    recipientId: string
  ) {
    const result = await client.query(
      "SELECT id FROM player_friend_gifts WHERE sent_on = (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE AND sender_id = $1 AND recipient_id = $2 LIMIT 1",
      [senderId, recipientId]
    )
    if (result.rows[0]) {
      throw new ConflictException(
        'Você já enviou um gift para este amigo hoje.'
      )
    }
  }
}
