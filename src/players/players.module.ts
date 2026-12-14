import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { RealtimeModule } from '../realtime/realtime.module.js'
import { PlayerAccessPointActionsService } from './player-access-point-actions.service.js'
import { PlayerCaptureActionsService } from './player-capture-actions.service.js'
import { PlayerDigimonActionsService } from './player-digimon-actions.service.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerFriendsService } from './player-friends.service.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'
import { PlayerItemsService } from './player-items.service.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersController } from './players.controller.js'
import { PlayersService } from './players.service.js'

@Module({
  imports: [AuthModule, RealtimeModule],
  controllers: [PlayersController],
  providers: [
    PlayersService,
    GameplayActionsService,
    PlayerCaptureActionsService,
    PlayerAccessPointActionsService,
    PlayerDigimonActionsService,
    PlayerFriendsService,
    PlayerGameplayRepository,
    PlayerItemsService,
    PlayerTokenGuard
  ],
  exports: [PlayersService, PlayerTokenGuard]
})
export class PlayersModule {}
