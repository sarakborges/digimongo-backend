import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AccessPointsModule } from './access-points/access-points.module'
import { DatabaseModule } from './database/database.module'
import { HealthController } from './health/health.controller'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AccessPointsModule
  ],
  controllers: [HealthController]
})
export class AppModule {}
