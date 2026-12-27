import { Injectable, Logger } from '@nestjs/common'

import { WorldRealtimeRegistry } from '../realtime/world-realtime-registry.service.js'
import { PlayerItemsService } from './player-items.service.js'
import { PlayersService } from './players.service.js'

@Injectable()
export class PlayerRealtimeStateService {
  private readonly logger = new Logger(PlayerRealtimeStateService.name)

  constructor(
    private readonly players: PlayersService,
    private readonly items: PlayerItemsService,
    private readonly realtime: WorldRealtimeRegistry
  ) {}

  async publish(userId: string): Promise<void> {
    try {
      const [state, inventory] = await Promise.all([
        this.players.getState(userId),
        this.items.getInventory(userId)
      ])

      this.realtime.sendToUser(userId, {
        type: 'player.state.updated',
        state: state.state,
        inventory
      })
    } catch (error) {
      this.logger.error(
        'Could not publish the updated player state.',
        error instanceof Error ? error.stack : undefined
      )
    }
  }
}
