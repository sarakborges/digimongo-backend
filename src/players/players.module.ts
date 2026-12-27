import { Module } from '@nestjs/common'
import { AccessPointsModule } from '../access-points/access-points.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerFriendsModule } from './player-friends.module.js'
import { SpawnsModule } from '../spawns/spawns.module.js'
import { PlayerCoreModule } from './player-core.module.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayerAccessPointActionsService } from './player-access-point-actions.service.js'
import { PlayerCaptureActionsService } from './player-capture-actions.service.js'
import { PlayerDigimonActionsService } from './player-digimon-actions.service.js'
import { PlayerDigimonEvolutionService } from './player-digimon-evolution.service.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'
import { PlayerItemsService } from './player-items.service.js'
import { PlayersController } from './players.controller.js'
import { PlayerRealtimeStateService } from './player-realtime-state.service.js'
import { WorldRealtimeRegistryModule } from '../realtime/world-realtime-registry.module.js'

@Module({
  imports: [
    AccessPointsModule,
    AuthModule,
    PlayerCoreModule,
    PlayerFriendsModule,
    SpawnsModule,
    WorldRealtimeRegistryModule
  ],
  controllers: [PlayersController],
  providers: [
    GameplayActionsService,
    PlayerCaptureActionsService,
    PlayerAccessPointActionsService,
    PlayerDigimonActionsService,
    PlayerDigimonEvolutionService,
    PlayerGameplayRepository,
    PlayerItemsService,
    PlayerRealtimeStateService,
    PlayerTokenGuard
  ],
  exports: [PlayerCoreModule]
})
export class PlayersModule {}
