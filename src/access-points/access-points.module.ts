import { Module } from '@nestjs/common'
import { AdminApiKeyGuard } from '../admin/admin-api-key.guard'
import { AccessPointsController } from './access-points.controller'
import { AccessPointsService } from './access-points.service'
import { AdminAccessPointsController } from './admin-access-points.controller'
import { AdminAccessPointsService } from './admin-access-points.service'

@Module({
  controllers: [AccessPointsController, AdminAccessPointsController],
  providers: [
    AccessPointsService,
    AdminAccessPointsService,
    AdminApiKeyGuard
  ]
})
export class AccessPointsModule {}
