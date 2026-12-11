import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import { AuthService } from '../auth/auth.service.js'

type PlayerRequest = {
  headers: { authorization?: string }
  userId?: string
}

@Injectable()
export class PlayerTokenGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlayerRequest>()
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]

    if (!token) throw new UnauthorizedException('Autenticação necessária.')

    try {
      const user = await this.auth.getUser(token)
      request.userId = user.id
      return true
    } catch {
      throw new UnauthorizedException('Sessão inválida ou expirada.')
    }
  }
}
