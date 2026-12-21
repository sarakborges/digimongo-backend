import { Module } from '@nestjs/common'

import { DatabaseModule } from '../database/database.module.js'
import { WorldRealtimeRegistryModule } from '../realtime/world-realtime-registry.module.js'
import { PlayerCoreModule } from './player-core.module.js'
import { PlayerFriendsService } from './player-friends.service.js'
import { PlayerFriendGiftsService } from './player-friend-gifts.service.js'

@Module({
  imports: [DatabaseModule, PlayerCoreModule, WorldRealtimeRegistryModule],
  providers: [PlayerFriendsService, PlayerFriendGiftsService],
  exports: [PlayerFriendsService, PlayerFriendGiftsService]
})
export class PlayerFriendsModule {}
