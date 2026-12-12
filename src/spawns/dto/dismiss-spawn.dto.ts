import { IsString, Length } from 'class-validator'

export class DismissSpawnDto {
  @IsString()
  @Length(1, 300)
  spawnId!: string
}
