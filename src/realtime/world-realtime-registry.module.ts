import { Module } from '@nestjs/common'

import { WorldRealtimeRegistry } from './world-realtime-registry.service.js'

@Module({
  providers: [WorldRealtimeRegistry],
  exports: [WorldRealtimeRegistry]
})
export class WorldRealtimeRegistryModule {}
