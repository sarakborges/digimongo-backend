import { Transform } from 'class-transformer'
import { IsString, Matches } from 'class-validator'

export class CreateFriendRequestDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\D/g, '') : value
  )
  @IsString()
  @Matches(/^\d{12}$/)
  friendCode!: string
}
