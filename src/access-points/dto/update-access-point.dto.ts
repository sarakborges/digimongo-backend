import { OmitType, PartialType } from '@nestjs/swagger'
import { CreateAccessPointDto } from './create-access-point.dto'

export class UpdateAccessPointDto extends PartialType(
  OmitType(CreateAccessPointDto, ['id'] as const)
) {}
