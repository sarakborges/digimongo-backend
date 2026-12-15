import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerCoreModule } from '../players/player-core.module.js'
import { PlayerTokenGuard } from '../players/player-token.guard.js'
import { SpawnsController } from './spawns.controller.js'
import { SpawnsService } from './spawns.service.js'

@Module({
  imports: [AuthModule, PlayerCoreModule],
  controllers: [SpawnsController],
  providers: [SpawnsService, PlayerTokenGuard],
  exports: [SpawnsService]
})
export class SpawnsModule {}
