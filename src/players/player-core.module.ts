import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersService } from './players.service.js'

@Module({
  imports: [AuthModule],
  providers: [PlayersService, PlayerTokenGuard],
  exports: [PlayersService, PlayerTokenGuard]
})
export class PlayerCoreModule {}
