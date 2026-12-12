import { IsBoolean, IsString, Length } from 'class-validator'

export class CaptureSpawnDto {
  @IsString()
  @Length(1, 300)
  spawnId!: string

  @IsBoolean()
  noErrors!: boolean
}
