import { Module } from '@nestjs/common'
import { PlayersModule } from '../players/players.module.js'
import { SpawnsController } from './spawns.controller.js'
import { SpawnsService } from './spawns.service.js'

@Module({
  imports: [PlayersModule],
  controllers: [SpawnsController],
  providers: [SpawnsService]
})
export class SpawnsModule {}
