import { createServer } from 'node:http'

import type { INestApplicationContext } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { WebSocketServer } from 'ws'

import { AppModule } from '../src/app.module.js'
import { WorldRealtimeGateway } from '../src/realtime/world-realtime.gateway.js'

let applicationContextPromise: Promise<INestApplicationContext> | null = null

function getWorldRealtimeGateway(): Promise<WorldRealtimeGateway> {
  if (!applicationContextPromise) {
    applicationContextPromise = NestFactory.createApplicationContext(
      AppModule,
      { logger: ['error', 'warn'] }
    ).catch((error: unknown) => {
      applicationContextPromise = null
      throw error
    })
  }

  return applicationContextPromise.then((context) =>
    context.get(WorldRealtimeGateway)
  )
}

const server = createServer((_request, response) => {
  response.writeHead(426, {
    Connection: 'close',
    'Content-Type': 'text/plain; charset=utf-8'
  })
  response.end('Upgrade Required')
})

const webSocketServer = new WebSocketServer({
  noServer: true,
  maxPayload: 4096,
  perMessageDeflate: false
})

server.on('upgrade', (request, socket, head) => {
  void getWorldRealtimeGateway()
    .then((gateway) => {
      if (socket.destroyed) return

      webSocketServer.handleUpgrade(request, socket, head, (client) => {
        console.info('World realtime WebSocket connection accepted.')
        client.on('error', (error) => {
          console.error('World realtime WebSocket client error.', error)
        })
        client.once('close', () => gateway.handleDisconnect(client))
        gateway.handleConnection(client)
      })
    })
    .catch((error: unknown) => {
      console.error('Could not initialize the world realtime gateway.', error)

      if (!socket.destroyed) {
        socket.write(
          'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'
        )
        socket.destroy()
      }
    })
})

export default server
