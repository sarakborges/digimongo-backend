import { IsString, Length, MaxLength } from 'class-validator'

export class DigimonActionDto {
  @IsString()
  @Length(1, 300)
  digimonId!: string
}

export class EvolveDigimonDto extends DigimonActionDto {
  @IsString()
  @Length(1, 120)
  patternId!: string

  @IsString()
  @Length(2, 4096)
  composition!: string
}

export class RenameDigimonDto extends DigimonActionDto {
  @IsString()
  @MaxLength(24)
  nickname!: string
}
