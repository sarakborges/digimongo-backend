import { IsString, Length } from 'class-validator'

export class CollectAccessPointDto {
  @IsString()
  @Length(1, 160)
  accessPointId!: string
}
