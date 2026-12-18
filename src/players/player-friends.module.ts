import { Module } from '@nestjs/common'

import { DatabaseModule } from '../database/database.module.js'
import { WorldRealtimeRegistryModule } from '../realtime/world-realtime-registry.module.js'
import { PlayerCoreModule } from './player-core.module.js'
import { PlayerFriendsService } from './player-friends.service.js'

@Module({
  imports: [DatabaseModule, PlayerCoreModule, WorldRealtimeRegistryModule],
  providers: [PlayerFriendsService],
  exports: [PlayerFriendsService]
})
export class PlayerFriendsModule {}
