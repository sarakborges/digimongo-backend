import {
  Controller,
  Get,
  Header,
  Query
} from '@nestjs/common'
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger'
import { SpawnsService } from './spawns.service.js'

@ApiTags('spawns')
@Controller('spawns')
export class SpawnsController {
  constructor(private readonly spawns: SpawnsService) {}

  @Get('nearby')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Retorna encontros ativos próximos da posição' })
  @ApiQuery({ name: 'latitude', required: true, type: Number })
  @ApiQuery({ name: 'longitude', required: true, type: Number })
  @ApiQuery({ name: 'radiusMeters', required: true, type: Number })
  findNearby(
    @Query('latitude') latitude: string,
    @Query('longitude') longitude: string,
    @Query('radiusMeters') radiusMeters: string
  ) {
    return this.spawns.findNearby(
      Number(latitude),
      Number(longitude),
      Number(radiusMeters)
    )
  }
}
