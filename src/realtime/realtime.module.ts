import { Module } from '@nestjs/common'

import { AccessPointsModule } from '../access-points/access-points.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { SpawnsModule } from '../spawns/spawns.module.js'
import { PlayerFriendsModule } from '../players/player-friends.module.js'
import { WorldRealtimeRegistryModule } from './world-realtime-registry.module.js'
import { WorldRealtimeGateway } from './world-realtime.gateway.js'

@Module({
  imports: [
    AccessPointsModule,
    AuthModule,
    PlayerFriendsModule,
    SpawnsModule,
    WorldRealtimeRegistryModule
  ],
  providers: [WorldRealtimeGateway],
  exports: [WorldRealtimeGateway]
})
export class RealtimeModule {}
