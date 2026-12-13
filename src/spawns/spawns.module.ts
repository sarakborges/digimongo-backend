import { Module } from '@nestjs/common'
import { PlayerAuthModule } from '../players/player-auth.module.js'
import { PlayersModule } from '../players/players.module.js'
import { SpawnsController } from './spawns.controller.js'
import { SpawnsService } from './spawns.service.js'

@Module({
  imports: [PlayersModule, PlayerAuthModule],
  controllers: [SpawnsController],
  providers: [SpawnsService]
})
export class SpawnsModule {}
