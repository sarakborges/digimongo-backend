import { IsString, Length, MaxLength } from 'class-validator'

export class DigimonActionDto {
  @IsString()
  @Length(1, 300)
  digimonId!: string
}

export class RenameDigimonDto extends DigimonActionDto {
  @IsString()
  @MaxLength(24)
  nickname!: string
}

