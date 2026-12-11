import { Module } from '@nestjs/common'
import { PlayerTokenGuard } from './player-token.guard.js'
import { PlayersController } from './players.controller.js'
import { PlayersService } from './players.service.js'

@Module({
  controllers: [PlayersController],
  providers: [PlayersService, PlayerTokenGuard]
})
export class PlayersModule {}
