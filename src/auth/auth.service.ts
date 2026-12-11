import {
  BadRequestException,
  Injectable,
  UnauthorizedException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

type AuthSession = {
  access_token: string
  refresh_token: string
  token_type: string
  expires_in: number
  user: { id: string; email?: string }
}

@Injectable()
export class AuthService {
  private readonly supabaseUrl: string
  private readonly apiKey: string

  constructor(config: ConfigService) {
    this.supabaseUrl = config
      .get<string>(
        'AUTH_SUPABASE_URL',
        'https://iehpzhgxnmfdzzibrobg.supabase.co'
      )
      .replace(/\/+$/, '')
    this.apiKey =
      config.get<string>('AUTH_SUPABASE_PUBLISHABLE_KEY') ||
      config.get<string>('AUTH_SUPABASE_SERVICE_ROLE_KEY') ||
      config.get<string>('AUTH_SUPABASE_SECRET_KEY') ||
      ''

    if (!this.apiKey) {
      throw new Error(
        'Configure AUTH_SUPABASE_PUBLISHABLE_KEY ou AUTH_SUPABASE_SERVICE_ROLE_KEY.'
      )
    }
  }

  async register(email: string, password: string) {
    const redirectUrl =
      process.env.AUTH_EMAIL_REDIRECT_URL || 'https://digimongo.vercel.app'
    const result = await this.request(
      `/auth/v1/signup?redirect_to=${encodeURIComponent(redirectUrl)}`,
      { email, password }
    )
    if (!result.ok) throw new BadRequestException(await this.getError(result))
    return result.json()
  }

  async login(email: string, password: string): Promise<AuthSession> {
    const result = await this.request('/auth/v1/token?grant_type=password', {
      email,
      password
    })
    if (!result.ok) {
      throw new UnauthorizedException(await this.getError(result))
    }
    return result.json() as Promise<AuthSession>
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const result = await this.request(
      '/auth/v1/token?grant_type=refresh_token',
      { refresh_token: refreshToken }
    )
    if (!result.ok) {
      throw new UnauthorizedException(await this.getError(result))
    }
    return result.json() as Promise<AuthSession>
  }

  async getUser(accessToken: string): Promise<{ id: string; email?: string }> {
    const response = await fetch(`${this.supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: this.apiKey,
        Authorization: `Bearer ${accessToken}`
      }
    })
    if (!response.ok) {
      throw new UnauthorizedException('Sessão inválida ou expirada.')
    }
    return response.json()
  }

  private request(path: string, body: Record<string, string>) {
    return fetch(`${this.supabaseUrl}${path}`, {
      method: 'POST',
      headers: {
        apikey: this.apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    })
  }

  private async getError(response: Response) {
    const body = await response.json().catch(() => ({}))
    return (
      body.msg ||
      body.message ||
      body.error_description ||
      'Não foi possível autenticar.'
    )
  }
}
