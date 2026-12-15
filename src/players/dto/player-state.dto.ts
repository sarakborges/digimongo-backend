import { Transform, Type } from 'class-transformer'
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsObject,
  IsString,
  Length,
  ValidateIf,
  ValidateNested
} from 'class-validator'

export class DigimonCollectionSortDto {
  @IsIn(['recent', 'name', 'cp'])
  method!: string

  @IsIn(['ascending', 'descending'])
  direction!: string
}

export class PlayerProfilePreferencesDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 24)
  name?: string

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @IsIn(
    ['poi', 'dungeon', 'encyclopedia', 'research', 'quests'],
    { each: true }
  )
  seenPages?: string[]

  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => DigimonCollectionSortDto)
  digimonCollectionSort?: DigimonCollectionSortDto
}

export class PlayerStateDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => PlayerProfilePreferencesDto)
  profile?: PlayerProfilePreferencesDto
}
