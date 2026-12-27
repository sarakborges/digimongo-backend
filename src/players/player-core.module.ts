import { Module } from '@nestjs/common'

import { WorldRealtimeRegistryModule } from '../realtime/world-realtime-registry.module.js'
import { PlayerItemsService } from './player-items.service.js'
import { PlayerRealtimeStateService } from './player-realtime-state.service.js'
import { PlayersService } from './players.service.js'

@Module({
  imports: [WorldRealtimeRegistryModule],
  providers: [PlayersService, PlayerItemsService, PlayerRealtimeStateService],
  exports: [PlayersService, PlayerItemsService, PlayerRealtimeStateService]
})
export class PlayerCoreModule {}
