import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AccessPointsModule } from './access-points/access-points.module.js'
import { AuthModule } from './auth/auth.module.js'
import { DatabaseModule } from './database/database.module.js'
import { HealthController } from './health/health.controller.js'
import { PlayersModule } from './players/players.module.js'
import { SpawnsModule } from './spawns/spawns.module.js'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AuthModule,
    AccessPointsModule,
    PlayersModule,
    SpawnsModule
  ],
  controllers: [HealthController]
})
export class HttpApiModule {}
