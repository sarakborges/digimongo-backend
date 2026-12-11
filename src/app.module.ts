import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { AccessPointsModule } from './access-points/access-points.module.js'
import { DatabaseModule } from './database/database.module.js'
import { PlayersModule } from './players/players.module.js'
import { SpawnsModule } from './spawns/spawns.module.js'
import { HealthController } from './health/health.controller.js'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AccessPointsModule,
    PlayersModule,
    SpawnsModule
  ],
  controllers: [HealthController]
})
export class AppModule {}
