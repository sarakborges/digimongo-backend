import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards
} from '@nestjs/common'
import {
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiSecurity,
  ApiTags
} from '@nestjs/swagger'
import { AdminApiKeyGuard } from '../admin/admin-api-key.guard.js'
import { AdminAccessPointsService } from './admin-access-points.service.js'
import { CreateAccessPointDto } from './dto/create-access-point.dto.js'
import { UpdateAccessPointDto } from './dto/update-access-point.dto.js'

@ApiTags('admin/access-points')
@ApiSecurity('admin-api-key')
@UseGuards(AdminApiKeyGuard)
@Controller('admin/access-points')
export class AdminAccessPointsController {
  constructor(private readonly accessPoints: AdminAccessPointsService) {}

  @Get()
  @ApiOperation({ summary: 'Lista Access Points para administração' })
  @ApiQuery({ name: 'query', required: false })
  @ApiQuery({ name: 'cellId', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  list(
    @Query('query') query?: string,
    @Query('cellId') cellId?: string,
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('limit', new ParseIntPipe({ optional: true })) limit = 50
  ) {
    return this.accessPoints.list(query, cellId, page, limit)
  }

  @Get(':id')
  @ApiParam({ name: 'id', example: 'node/123456789' })
  @ApiOperation({ summary: 'Consulta um Access Point pelo ID' })
  findById(@Param('id') id: string) {
    return this.accessPoints.findById(id)
  }

  @Post()
  @ApiOperation({ summary: 'Cadastra um Access Point manualmente' })
  create(@Body() input: CreateAccessPointDto) {
    return this.accessPoints.create(input)
  }

  @Patch(':id')
  @ApiParam({ name: 'id', example: 'node/123456789' })
  @ApiOperation({ summary: 'Altera os dados de um Access Point' })
  update(@Param('id') id: string, @Body() input: UpdateAccessPointDto) {
    return this.accessPoints.update(id, input)
  }

  @Delete(':id')
  @ApiParam({ name: 'id', example: 'node/123456789' })
  @ApiOperation({ summary: 'Remove um Access Point' })
  remove(@Param('id') id: string) {
    return this.accessPoints.remove(id)
  }
}
