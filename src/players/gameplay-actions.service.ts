import { Injectable } from '@nestjs/common'
import { PlayerAccessPointActionsService } from './player-access-point-actions.service.js'
import { PlayerCaptureActionsService } from './player-capture-actions.service.js'
import { PlayerDigimonActionsService } from './player-digimon-actions.service.js'
import { PlayerDigimonEvolutionService } from './player-digimon-evolution.service.js'

@Injectable()
export class GameplayActionsService {
  constructor(
    private readonly captures: PlayerCaptureActionsService,
    private readonly accessPoints: PlayerAccessPointActionsService,
    private readonly digimons: PlayerDigimonActionsService,
    private readonly evolution: PlayerDigimonEvolutionService
  ) {}

  captureSpawn(userId: string, spawnId: string, noErrors: boolean) {
    return this.captures.captureSpawn(userId, spawnId, noErrors)
  }

  collectAccessPoint(
    userId: string,
    accessPointId: string,
    idempotencyKey: string
  ) {
    return this.accessPoints.collectAccessPoint(
      userId,
      accessPointId,
      idempotencyKey
    )
  }

  decomposeDigimon(userId: string, digimonId: string, idempotencyKey: string) {
    return this.digimons.decomposeDigimon(userId, digimonId, idempotencyKey)
  }

  powerUpDigimon(userId: string, digimonId: string, idempotencyKey: string) {
    return this.digimons.powerUpDigimon(userId, digimonId, idempotencyKey)
  }

  evolveDigimon(
    userId: string,
    digimonId: string,
    patternId: string,
    composition: string,
    idempotencyKey: string
  ) {
    return this.evolution.evolveDigimon(
      userId,
      digimonId,
      patternId,
      composition,
      idempotencyKey
    )
  }

  renameDigimon(userId: string, digimonId: string, nickname: string) {
    return this.digimons.renameDigimon(userId, digimonId, nickname)
  }
}
