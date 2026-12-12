import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { GameplayActionsService } from './gameplay-actions.service.js'
import { PlayersController } from './players.controller.js'
import { PlayersService } from './players.service.js'

@Module({
  imports: [AuthModule],
  controllers: [PlayersController],
  providers: [PlayersService, GameplayActionsService, PlayerTokenGuard],
  exports: [PlayersService, PlayerTokenGuard]
})
export class PlayersModule {}
