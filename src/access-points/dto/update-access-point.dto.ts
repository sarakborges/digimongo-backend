import { OmitType, PartialType } from '@nestjs/swagger'
import { CreateAccessPointDto } from './create-access-point.dto.js'

export class UpdateAccessPointDto extends PartialType(
  OmitType(CreateAccessPointDto, ['id'] as const)
) {}
