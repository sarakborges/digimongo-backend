import { Module } from '@nestjs/common'
import { PlayersModule } from '../players/players.module.js'
import { AdminApiKeyGuard } from '../admin/admin-api-key.guard.js'
import { AccessPointsController } from './access-points.controller.js'
import { AccessPointsService } from './access-points.service.js'
import { AdminAccessPointsController } from './admin-access-points.controller.js'
import { AdminAccessPointsService } from './admin-access-points.service.js'

@Module({
  imports: [PlayersModule],
  controllers: [AccessPointsController, AdminAccessPointsController],
  providers: [AccessPointsService, AdminAccessPointsService, AdminApiKeyGuard]
})
export class AccessPointsModule {}
