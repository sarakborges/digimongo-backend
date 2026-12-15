import { Module } from '@nestjs/common'
import { RealtimeModule } from '../realtime/realtime.module.js'
import { PlayerCoreModule } from './player-core.module.js'
import { PlayerAccessPointActionsService } from './player-access-point-actions.service.js'
import { PlayerCaptureActionsService } from './player-capture-actions.service.js'
import { PlayerDigimonActionsService } from './player-digimon-actions.service.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerFriendsService } from './player-friends.service.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'
import { PlayerItemsService } from './player-items.service.js'
import { PlayersController } from './players.controller.js'

@Module({
  imports: [PlayerCoreModule, RealtimeModule],
  controllers: [PlayersController],
  providers: [
    GameplayActionsService,
    PlayerCaptureActionsService,
    PlayerAccessPointActionsService,
    PlayerDigimonActionsService,
    PlayerFriendsService,
    PlayerGameplayRepository,
    PlayerItemsService
  ],
  exports: [PlayerCoreModule]
})
export class PlayersModule {}
