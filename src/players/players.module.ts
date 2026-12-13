import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerAccessPointActionsService } from './player-access-point-actions.service.js'
import { PlayerCaptureActionsService } from './player-capture-actions.service.js'
import { PlayerDigimonActionsService } from './player-digimon-actions.service.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayerGameplayRepository } from './player-gameplay.repository.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersController } from './players.controller.js'
import { PlayersService } from './players.service.js'

@Module({
  imports: [AuthModule],
  controllers: [PlayersController],
  providers: [
    PlayersService,
    GameplayActionsService,
    PlayerCaptureActionsService,
    PlayerAccessPointActionsService,
    PlayerDigimonActionsService,
    PlayerGameplayRepository,
    PlayerTokenGuard
  ],
  exports: [PlayersService, PlayerTokenGuard]
})
export class PlayersModule {}
