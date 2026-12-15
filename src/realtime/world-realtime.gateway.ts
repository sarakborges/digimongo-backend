import { Injectable, Logger } from '@nestjs/common'
import { WebSocketGateway } from '@nestjs/websockets'
import { WebSocket, type RawData } from 'ws'

import { AuthService } from '../auth/auth.service.js'
import { AccessPointsService } from '../access-points/access-points.service.js'
import {
  getDistanceInMeters,
  type Coordinates
} from '../location/distance-in-meters.helper.js'
import { SpawnsService } from '../spawns/spawns.service.js'
import { SPAWN_PRELOAD_RADIUS_METERS } from '../spawns/spawn.constants.js'
import type { WorldMapCellIds } from '../access-points/world-map-cell.helper.js'

const AUTHENTICATION_TIMEOUT_MS = 10000
const PRESENCE_REFRESH_INTERVAL_MS = 15000
const PRESENCE_REFRESH_MIN_INTERVAL_MS = 5000
const PRESENCE_REFRESH_MOVEMENT_METERS = 40
const SPAWN_REFRESH_MIN_INTERVAL_MS = 10000
const SPAWN_REFRESH_MAX_AGE_MS = 60000
const SPAWN_REFRESH_MOVEMENT_METERS = 600

type RealtimeMessage = Record<string, unknown>
type WorldMapSnapshot = Awaited<
  ReturnType<AccessPointsService['findWorldMapSnapshot']>
>
type SpawnSnapshot = Awaited<ReturnType<SpawnsService['findNearby']>>

type ClientSession = {
  userId: string | null
  authenticationTimeout: NodeJS.Timeout | null
  lastPresenceAt: number
  lastPresencePosition: Coordinates | null
  lastSpawnAt: number
  lastSpawnPosition: Coordinates | null
  lastAccessPointCellSignature: string | null
  lastDungeonCellSignature: string | null
  worldMapSnapshot: WorldMapSnapshot | null
  spawnSnapshot: SpawnSnapshot | null
  bootstrapSnapshotLoaded: boolean
  pendingPosition: Coordinates | null
  isProcessingPosition: boolean
}

function isRecord(value: unknown): value is RealtimeMessage {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseCoordinates(value: RealtimeMessage): Coordinates | null {
  const latitude = value.latitude
  const longitude = value.longitude

  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null
  }

  return { latitude, longitude }
}

function messageText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  return data.toString()
}

@Injectable()
@WebSocketGateway({
  path: '/api/realtime',
  maxPayload: 4096,
  perMessageDeflate: false
})
export class WorldRealtimeGateway {
  private readonly logger = new Logger(WorldRealtimeGateway.name)
  private readonly sessions = new WeakMap<WebSocket, ClientSession>()
  private readonly clientsByUserId = new Map<string, Set<WebSocket>>()

  constructor(
    private readonly auth: AuthService,
    private readonly accessPoints: AccessPointsService,
    private readonly spawns: SpawnsService
  ) {}

  handleConnection(client: WebSocket) {
    const session: ClientSession = {
      userId: null,
      authenticationTimeout: setTimeout(() => {
        this.reject(client, 'AUTHENTICATION_REQUIRED')
      }, AUTHENTICATION_TIMEOUT_MS),
      lastPresenceAt: 0,
      lastPresencePosition: null,
      lastSpawnAt: 0,
      lastSpawnPosition: null,
      lastAccessPointCellSignature: null,
      lastDungeonCellSignature: null,
      worldMapSnapshot: null,
      spawnSnapshot: null,
      bootstrapSnapshotLoaded: false,
      pendingPosition: null,
      isProcessingPosition: false
    }

    this.sessions.set(client, session)
    client.on('close', () => this.handleDisconnect(client))
    client.on('message', (data: RawData) => {
      void this.handleMessage(client, data)
    })
  }

  handleDisconnect(client: WebSocket) {
    const session = this.sessions.get(client)

    if (session?.authenticationTimeout) {
      clearTimeout(session.authenticationTimeout)
    }

    if (session?.userId) {
      const clients = this.clientsByUserId.get(session.userId)
      clients?.delete(client)
      if (clients?.size === 0) this.clientsByUserId.delete(session.userId)
    }

    this.sessions.delete(client)
  }

  sendToUser(userId: string, payload: Record<string, unknown>) {
    const clients = this.clientsByUserId.get(userId)
    if (!clients) return

    clients.forEach((client) => this.send(client, payload))
  }

  private async handleMessage(client: WebSocket, data: RawData) {
    const session = this.sessions.get(client)

    if (!session || client.readyState !== WebSocket.OPEN) return

    let payload: unknown

    try {
      payload = JSON.parse(messageText(data))
    } catch {
      this.reject(client, 'INVALID_MESSAGE')
      return
    }

    if (!isRecord(payload) || typeof payload.type !== 'string') {
      this.reject(client, 'INVALID_MESSAGE')
      return
    }

    if (!session.userId) {
      if (
        payload.type !== 'authenticate' ||
        typeof payload.accessToken !== 'string' ||
        !payload.accessToken.trim()
      ) {
        this.reject(client, 'AUTHENTICATION_REQUIRED')
        return
      }

      try {
        const user = await this.auth.getUser(payload.accessToken)

        if (client.readyState !== WebSocket.OPEN) return

        session.userId = user.id
        const clients =
          this.clientsByUserId.get(user.id) ?? new Set<WebSocket>()
        clients.add(client)
        this.clientsByUserId.set(user.id, clients)

        if (session.authenticationTimeout) {
          clearTimeout(session.authenticationTimeout)
          session.authenticationTimeout = null
        }

        this.send(client, { type: 'authenticated' })
      } catch {
        this.reject(client, 'AUTHENTICATION_FAILED')
      }

      return
    }

    if (payload.type === 'ping') {
      this.send(client, { type: 'pong' })
      return
    }

    if (payload.type !== 'position') {
      this.send(client, { type: 'error', code: 'UNSUPPORTED_MESSAGE' })
      return
    }

    const position = parseCoordinates(payload)

    if (!position) {
      this.reject(client, 'INVALID_POSITION')
      return
    }

    if (
      payload.bootstrapSnapshotLoaded === true &&
      !session.bootstrapSnapshotLoaded
    ) {
      const cells = this.accessPoints.getWorldMapCellIds(
        position.latitude,
        position.longitude
      )
      const now = Date.now()

      session.bootstrapSnapshotLoaded = true
      // The HTTP bootstrap only loads map data. Persist presence through the
      // normal position pipeline before Access Point collection requests rely
      // on the database timestamp.
      session.lastPresenceAt = 0
      session.lastPresencePosition = null
      session.lastSpawnAt = now
      session.lastSpawnPosition = position
      session.lastAccessPointCellSignature = cells.accessPointCellIds.join('|')
      session.lastDungeonCellSignature = cells.dungeonCellIds.join('|')
      session.pendingPosition = position

      if (!session.isProcessingPosition) {
        void this.processPendingPositions(client, session)
      }

      return
    }

    session.pendingPosition = position

    if (!session.isProcessingPosition) {
      void this.processPendingPositions(client, session)
    }
  }

  private async processPendingPositions(
    client: WebSocket,
    session: ClientSession
  ) {
    session.isProcessingPosition = true

    try {
      while (
        session.pendingPosition &&
        session.userId &&
        client.readyState === WebSocket.OPEN
      ) {
        const position = session.pendingPosition
        session.pendingPosition = null

        await this.processPosition(client, session, session.userId, position)
      }
    } finally {
      session.isProcessingPosition = false
    }
  }

  private async processPosition(
    client: WebSocket,
    session: ClientSession,
    userId: string,
    position: Coordinates
  ) {
    const now = Date.now()
    const cells: WorldMapCellIds = this.accessPoints.getWorldMapCellIds(
      position.latitude,
      position.longitude
    )
    const accessPointCellSignature = cells.accessPointCellIds.join('|')
    const dungeonCellSignature = cells.dungeonCellIds.join('|')
    const mapCellsChanged =
      session.lastAccessPointCellSignature !== accessPointCellSignature ||
      session.lastDungeonCellSignature !== dungeonCellSignature
    const timeSinceLastSpawnRefresh = now - session.lastSpawnAt
    const distanceFromLastSpawnRefresh = session.lastSpawnPosition
      ? getDistanceInMeters(session.lastSpawnPosition, position)
      : Number.POSITIVE_INFINITY
    const spawnRefreshDue =
      timeSinceLastSpawnRefresh >= SPAWN_REFRESH_MAX_AGE_MS ||
      (timeSinceLastSpawnRefresh >= SPAWN_REFRESH_MIN_INTERVAL_MS &&
        distanceFromLastSpawnRefresh >= SPAWN_REFRESH_MOVEMENT_METERS)
    const shouldRefreshMap = session.bootstrapSnapshotLoaded
      ? mapCellsChanged || spawnRefreshDue
      : session.worldMapSnapshot === null || mapCellsChanged
    const shouldRefreshSpawns = session.bootstrapSnapshotLoaded
      ? mapCellsChanged || spawnRefreshDue
      : session.spawnSnapshot === null || spawnRefreshDue

    const timeSinceLastPresence = now - session.lastPresenceAt
    const distanceFromLastPresence = session.lastPresencePosition
      ? getDistanceInMeters(session.lastPresencePosition, position)
      : Number.POSITIVE_INFINITY
    const shouldRefreshPresence =
      session.lastPresenceAt === 0 ||
      timeSinceLastPresence >= PRESENCE_REFRESH_INTERVAL_MS ||
      (timeSinceLastPresence >= PRESENCE_REFRESH_MIN_INTERVAL_MS &&
        distanceFromLastPresence >= PRESENCE_REFRESH_MOVEMENT_METERS)

    try {
      const [worldMapSnapshot, spawnSnapshot, presence] = await Promise.all([
        shouldRefreshMap
          ? this.accessPoints.findWorldMapSnapshot(cells)
          : Promise.resolve(null),
        shouldRefreshSpawns
          ? this.spawns.findNearby(
              userId,
              position.latitude,
              position.longitude,
              SPAWN_PRELOAD_RADIUS_METERS
            )
          : Promise.resolve(null),
        shouldRefreshPresence
          ? this.accessPoints.recordPlayerPresence(
              userId,
              position.latitude,
              position.longitude
            )
          : Promise.resolve(null)
      ])

      if (worldMapSnapshot) {
        session.worldMapSnapshot = worldMapSnapshot
        session.lastAccessPointCellSignature = accessPointCellSignature
        session.lastDungeonCellSignature = dungeonCellSignature
      }

      if (spawnSnapshot) {
        session.spawnSnapshot = spawnSnapshot
        session.lastSpawnAt = now
        session.lastSpawnPosition = position
      }

      if (presence) {
        session.lastPresenceAt = presence.recordedAt
        session.lastPresencePosition = position
      }

      // Do not expose new encounters until the matching player position
      // is persisted.
      if (
        (worldMapSnapshot || spawnSnapshot) &&
        session.worldMapSnapshot &&
        session.spawnSnapshot
      ) {
        this.send(client, {
          type: 'world.snapshot',
          ...session.worldMapSnapshot,
          spawns: session.spawnSnapshot
        })
      }
    } catch (error) {
      this.logger.error(
        'Could not synchronize the authenticated player world session.',
        error instanceof Error ? error.stack : undefined
      )
      this.send(client, { type: 'error', code: 'WORLD_SYNC_FAILED' })
    }
  }

  private send(client: WebSocket, payload: Record<string, unknown>) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload))
    }
  }

  private reject(client: WebSocket, code: string) {
    this.send(client, { type: 'error', code })

    if (client.readyState === WebSocket.OPEN) {
      client.close(1008, code)
    }
  }
}
