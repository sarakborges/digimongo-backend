import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerTokenGuard } from '../players/player-token.guard.js'
import { PlayersModule } from '../players/players.module.js'
import { SpawnsController } from './spawns.controller.js'
import { SpawnsService } from './spawns.service.js'

@Module({
  imports: [PlayersModule, AuthModule],
  controllers: [SpawnsController],
  providers: [SpawnsService, PlayerTokenGuard],
  exports: [SpawnsService]
})
export class SpawnsModule {}
