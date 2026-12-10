import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AccessPointsModule } from './access-points/access-points.module.js'
import { DatabaseModule } from './database/database.module.js'
import { HealthController } from './health/health.controller.js'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AccessPointsModule
  ],
  controllers: [HealthController]
})
export class AppModule {}
