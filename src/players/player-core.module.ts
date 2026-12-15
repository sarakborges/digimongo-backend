import { Module } from '@nestjs/common'
import { PlayersService } from './players.service.js'

@Module({
  providers: [PlayersService],
  exports: [PlayersService]
})
export class PlayerCoreModule {}
