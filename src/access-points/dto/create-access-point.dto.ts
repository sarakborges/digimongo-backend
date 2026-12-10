import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested
} from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class AccessPointCategoryDto {
  @ApiProperty({ example: 'amenity' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  key!: string

  @ApiProperty({ example: 'school' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  value!: string
}

export class CreateAccessPointDto {
  @ApiProperty({ example: 'node/123456789' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  id!: string

  @ApiProperty({ example: 'Praça da Alfândega' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string

  @ApiProperty({ example: 'amenity' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  category!: string

  @ApiProperty({ example: 'fountain' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  categoryValue!: string

  @ApiProperty({ example: -30.0318 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(-90)
  @Max(90)
  latitude!: number

  @ApiProperty({ example: -51.2301 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(-180)
  @Max(180)
  longitude!: number

  @ApiPropertyOptional({ example: -30.0318 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(-90)
  @Max(90)
  originalLatitude?: number

  @ApiPropertyOptional({ example: -51.2301 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(-180)
  @Max(180)
  originalLongitude?: number

  @ApiPropertyOptional({ example: 123456789 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  osmId?: number | null

  @ApiPropertyOptional({ enum: ['node', 'way', 'relation'] })
  @IsOptional()
  @IsIn(['node', 'way', 'relation'])
  osmType?: string | null

  @ApiPropertyOptional({
    example: 'https://www.openstreetmap.org/node/123456789'
  })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  osmUrl?: string | null

  @ApiPropertyOptional({
    example: 'https://commons.wikimedia.org/example.jpg'
  })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  imageUrl?: string | null

  @ApiPropertyOptional({ type: [AccessPointCategoryDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AccessPointCategoryDto)
  categories?: AccessPointCategoryDto[]

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  available?: boolean

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' }
  })
  @IsOptional()
  @IsObject()
  tags?: Record<string, string>
}
