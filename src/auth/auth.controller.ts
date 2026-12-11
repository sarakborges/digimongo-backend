import { Body, Controller, Post } from '@nestjs/common'
import { IsEmail, IsString, MinLength } from 'class-validator'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthService } from './auth.service.js'

class CredentialsDto {
  @IsEmail()
  email!: string

  @IsString()
  @MinLength(8)
  password!: string
}

class RefreshDto {
  @IsString()
  @MinLength(20)
  refreshToken!: string
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Cria uma conta com e-mail e senha' })
  register(@Body() body: CredentialsDto) {
    return this.auth.register(body.email, body.password)
  }

  @Post('login')
  @ApiOperation({ summary: 'Autentica uma conta com e-mail e senha' })
  login(@Body() body: CredentialsDto) {
    return this.auth.login(body.email, body.password)
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Renova a sessão usando o refresh token' })
  refresh(@Body() body: RefreshDto) {
    return this.auth.refresh(body.refreshToken)
  }
}
