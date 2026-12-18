import { Injectable } from '@nestjs/common'
import { WebSocket } from 'ws'

@Injectable()
export class WorldRealtimeRegistry {
  private readonly clientsByUserId = new Map<string, Set<WebSocket>>()

  addClient(userId: string, client: WebSocket) {
    const clients = this.clientsByUserId.get(userId) ?? new Set<WebSocket>()
    clients.add(client)
    this.clientsByUserId.set(userId, clients)
  }

  removeClient(userId: string, client: WebSocket) {
    const clients = this.clientsByUserId.get(userId)
    clients?.delete(client)
    if (clients?.size === 0) this.clientsByUserId.delete(userId)
  }

  sendToUser(userId: string, payload: Record<string, unknown>) {
    const clients = this.clientsByUserId.get(userId)
    if (!clients) return

    clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify(payload))
      }
    })
  }
}
