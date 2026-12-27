import { Type } from 'class-transformer'
import { IsString, Length, Matches, ValidateNested } from 'class-validator'
import { PlayerProfileDto } from './player-profile.dto.js'

export class CreatePlayerSessionDto {
  @IsString()
  @Length(32, 128)
  @Matches(/^[A-Za-z0-9_-]+$/)
  token!: string

  @ValidateNested()
  @Type(() => PlayerProfileDto)
  initialState!: PlayerProfileDto
}
