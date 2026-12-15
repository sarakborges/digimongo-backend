import { ValidationPipe } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import { WsAdapter } from '@nestjs/platform-ws'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import type { RequestListener } from 'node:http'

import { AppModule } from '../app.module.js'

let applicationHandlerPromise: Promise<RequestListener> | null = null

function getApplicationHandler(): Promise<RequestListener> {
  if (!applicationHandlerPromise) {
    applicationHandlerPromise = (async () => {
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
        .setDescription(
          'API de gameplay, jogadores e Access Points do Digimongo'
        )
        .setVersion('1.0.0')
        .addApiKey(
          { type: 'apiKey', in: 'header', name: 'x-admin-api-key' },
          'admin-api-key'
        )
        .addBearerAuth()
        .build()

      const document = SwaggerModule.createDocument(app, swaggerConfig)
      SwaggerModule.setup('docs', app, document)

      await app.init()

      return app.getHttpAdapter().getInstance() as RequestListener
    })().catch((error: unknown) => {
      applicationHandlerPromise = null
      throw error
    })
  }

  return applicationHandlerPromise
}

export default async function handler(
  request: Parameters<RequestListener>[0],
  response: Parameters<RequestListener>[1]
) {
  try {
    const applicationHandler = await getApplicationHandler()
    applicationHandler(request, response)
  } catch (error) {
    console.error('Could not initialize the NestJS HTTP API handler.', error)

    if (!response.headersSent) {
      response.statusCode = 500
      response.end('Internal Server Error')
    }
  }
}
