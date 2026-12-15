import { ValidationPipe } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import { WsAdapter } from '@nestjs/platform-ws'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { AppModule } from './app.module.js'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  app.useWebSocketAdapter(new WsAdapter(app))
  const config = app.get(ConfigService)
  const allowedOrigins = [
    ...config
      .get<string>(
        'FRONTEND_ORIGIN',
        'http://localhost:5173,https://digimongo.vercel.app'
      )
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    'https://digimongo.vercel.app'
  ]

  app.setGlobalPrefix('api')
  app.enableCors({
    origin: [
      ...allowedOrigins,
      /^https:\/\/digimongo(?:-[a-z0-9-]+)?\.vercel\.app$/,
      /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/
    ],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'x-admin-api-key'
    ],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']
  })
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true
    })
  )

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Digimongo Backend')
    .setDescription('API de gameplay, jogadores e Access Points do Digimongo')
    .setVersion('1.0.0')
    .addApiKey(
      { type: 'apiKey', in: 'header', name: 'x-admin-api-key' },
      'admin-api-key'
    )
    .addBearerAuth()
    .build()

  const document = SwaggerModule.createDocument(app, swaggerConfig)
  SwaggerModule.setup('docs', app, document)
  await app.listen(config.get<number>('PORT', 3000), '0.0.0.0')
}

void bootstrap()
