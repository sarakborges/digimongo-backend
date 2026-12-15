type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : {}
}

const EMPTY_PLAYER_PROFILE_STATISTICS: JsonRecord = {
  totalDigimonsCaught: 0,
  speciesCaught: [],
  fieldsCaught: [],
  attributesCaught: [],
  fieldCaptureCounts: {},
  attributeCaptureCounts: {},
  digitamasHatched: 0,
  digitamasFound: 0,
  digimonsComposed: 0
}

export function normalizePlayerProfileStatistics(
  value: unknown
): JsonRecord {
  return {
    ...EMPTY_PLAYER_PROFILE_STATISTICS,
    ...asRecord(value)
  }
}
