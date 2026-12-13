import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerTokenGuard } from './player-token.guard.js'

@Module({
  imports: [AuthModule],
  providers: [PlayerTokenGuard],
  exports: [PlayerTokenGuard]
})
export class PlayerAuthModule {}
