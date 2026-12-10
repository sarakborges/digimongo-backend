import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { timingSafeEqual } from 'node:crypto'

@Injectable()
export class AdminApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>('ADMIN_API_KEY')
    const request = context.switchToHttp().getRequest<{
      header: (name: string) => string | undefined
    }>()
    const provided = request.header('x-admin-api-key')

    if (!expected) {
      throw new UnauthorizedException(
        'A chave administrativa não está configurada no servidor.'
      )
    }

    if (!provided) {
      throw new UnauthorizedException('Chave administrativa obrigatória.')
    }

    const expectedBuffer = Buffer.from(expected)
    const providedBuffer = Buffer.from(provided)
    const matches =
      expectedBuffer.length === providedBuffer.length &&
      timingSafeEqual(expectedBuffer, providedBuffer)

    if (!matches) {
      throw new UnauthorizedException('Chave administrativa inválida.')
    }

    return true
  }
}
