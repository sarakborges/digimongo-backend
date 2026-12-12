import { Transform, Type } from 'class-transformer'
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  ValidateNested
} from 'class-validator'

export class DigimonCollectionSortDto {
  @IsIn(['recent', 'name', 'cp'])
  method!: string
}

export class PlayerProfilePreferencesDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 24)
  @Matches(/\\S/)
  name?: string

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @IsIn(['poi', 'dungeon'], { each: true })
  seenPages?: string[]

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DigimonCollectionSortDto)
  digimonCollectionSort?: DigimonCollectionSortDto
}

export class PlayerStateDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PlayerProfilePreferencesDto)
  profile?: PlayerProfilePreferencesDto
}
