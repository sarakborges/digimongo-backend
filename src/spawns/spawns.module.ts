import { Module } from '@nestjs/common'
import { SpawnsController } from './spawns.controller.js'
import { SpawnsService } from './spawns.service.js'

@Module({
  controllers: [SpawnsController],
  providers: [SpawnsService]
})
export class SpawnsModule {}
