import { Module } from '@nestjs/common'
import { HttpApiModule } from './http-api.module.js'
import { RealtimeModule } from './realtime/realtime.module.js'

@Module({
  imports: [HttpApiModule, RealtimeModule]
})
export class AppModule {}
