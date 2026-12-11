import { IsArray, IsObject, IsOptional } from 'class-validator'

export class PlayerStateDto {
  @IsOptional()
  @IsObject()
  profile?: Record<string, unknown>

  @IsOptional()
  @IsArray()
  collection?: unknown[]

  @IsOptional()
  @IsArray()
  digitamas?: unknown[]

  @IsOptional()
  @IsObject()
  spawnState?: Record<string, unknown>
}
