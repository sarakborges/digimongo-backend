import { BadRequestException } from '@nestjs/common'

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function getPlayerCollection(state: Record<string, unknown>) {
  return Array.isArray(state.collection) ? state.collection : []
}

export function getSpawnState(state: Record<string, unknown>) {
  const value = asRecord(state.spawnState)

  return {
    ...value,
    encounters: { ...asRecord(value.encounters) },
    dismissed: { ...asRecord(value.dismissed) }
  }
}

export function validateGameplayActionIdempotencyKey(
  idempotencyKey: string
): string {
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(idempotencyKey ?? '')) {
    throw new BadRequestException('Chave de idempotência inválida.')
  }

  return idempotencyKey
}
