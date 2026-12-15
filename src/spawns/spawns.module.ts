import { Module } from '@nestjs/common'
import { PlayerCoreModule } from '../players/player-core.module.js'
import { SpawnsController } from './spawns.controller.js'
import { SpawnsService } from './spawns.service.js'

@Module({
  imports: [PlayerCoreModule],
  controllers: [SpawnsController],
  providers: [SpawnsService],
  exports: [SpawnsService]
})
export class SpawnsModule {}
