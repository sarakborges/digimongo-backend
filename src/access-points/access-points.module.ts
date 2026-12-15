import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module.js'
import { PlayerCoreModule } from '../players/player-core.module.js'
import { PlayerTokenGuard } from '../players/player-token.guard.js'
import { AdminApiKeyGuard } from '../admin/admin-api-key.guard.js'
import { AccessPointsController } from './access-points.controller.js'
import { AccessPointsService } from './access-points.service.js'
import { AdminAccessPointsController } from './admin-access-points.controller.js'
import { AdminAccessPointsService } from './admin-access-points.service.js'

@Module({
  imports: [AuthModule, PlayerCoreModule],
  controllers: [AccessPointsController, AdminAccessPointsController],
  providers: [
    AccessPointsService,
    AdminAccessPointsService,
    AdminApiKeyGuard,
    PlayerTokenGuard
  ],
  exports: [AccessPointsService]
})
export class AccessPointsModule {}
