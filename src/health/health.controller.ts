import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { DatabaseService } from '../database/database.service.js'

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  @ApiOperation({ summary: 'Verifica a disponibilidade da API e do banco' })
  async check() {
    await this.database.query('SELECT 1')
    return { status: 'ok', database: 'connected' }
  }
}
