import { normalizePlayerProfileStatistics } from './player-profile-statistics.helper.js'

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : {}
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

type DailyStreak = { lastDate: string; days: number }

function normalizeDailyStreak(value: unknown): DailyStreak {
  const streak = asRecord(value)

  return {
    lastDate: typeof streak.lastDate === 'string' ? streak.lastDate : '',
    days:
      Number.isSafeInteger(streak.days) && Number(streak.days) >= 0
        ? Number(streak.days)
        : 0
  }
}

export function normalizePlayerDailyStreaks(value: unknown) {
  const streaks = asRecord(value)

  return {
    captures: normalizeDailyStreak(streaks.captures),
    accessPoints: normalizeDailyStreak(streaks.accessPoints)
  }
}

function updateDailyStreaks(
  currentValue: unknown,
  activity: 'captures' | 'accessPoints',
  updatedStreak: DailyStreak
) {
  const current = normalizePlayerDailyStreaks(currentValue)

  return {
    ...current,
    [activity]: updatedStreak
  }
}

function getSaoPauloDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]))

  return value.year + '-' + value.month + '-' + value.day
}

function getPreviousDateKey(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number)
  const previous = new Date(Date.UTC(year, month - 1, day) - 86400000)

  return [
    previous.getUTCFullYear(),
    String(previous.getUTCMonth() + 1).padStart(2, '0'),
    String(previous.getUTCDate()).padStart(2, '0')
  ].join('-')
}

export function getDailyActivityProgress(previousValue: unknown, now: Date) {
  const previous = asRecord(previousValue)
  const lastDate =
    typeof previous.lastDate === 'string' ? previous.lastDate : ''
  const days =
    Number.isSafeInteger(previous.days) && Number(previous.days) > 0
      ? Number(previous.days)
      : 0
  const today = getSaoPauloDateKey(now)

  if (lastDate === today) {
    return {
      streak: { lastDate: today, days: Math.max(days, 1) },
      bonusExperience: 0,
      bonusDigitalEnergy: 0
    }
  }

  const nextDays = lastDate === getPreviousDateKey(today) ? (days % 7) + 1 : 1
  const isSeventhDay = nextDays === 7

  return {
    streak: { lastDate: today, days: nextDays },
    bonusExperience: isSeventhDay ? 2500 : 500,
    bonusDigitalEnergy: isSeventhDay ? 25 : 10
  }
}

export function createCaptureProfile(
  currentValue: unknown,
  speciesId: string,
  fields: string[],
  attribute: string,
  patternDropChance: number,
  codeFragments: number,
  now: Date,
  noErrors: boolean
) {
  const current = asRecord(currentValue)
  const statistics = normalizePlayerProfileStatistics(current.statistics)
  const speciesCaught = asStringArray(statistics.speciesCaught)
  const fieldsCaught = asStringArray(statistics.fieldsCaught)
  const attributesCaught = asStringArray(statistics.attributesCaught)
  const fieldCaptureCounts = asRecord(statistics.fieldCaptureCounts)
  const attributeCaptureCounts = asRecord(statistics.attributeCaptureCounts)
  const speciesCodeCounts = asRecord(current.speciesCodes)
  const fieldCodeCounts = asRecord(current.fieldCodes)
  const attributeCodeCounts = asRecord(current.attributeCodes)
  const isFirstSpeciesCapture = !speciesCaught.includes(speciesId)
  const dailyProgress = getDailyActivityProgress(
    asRecord(current.dailyStreaks).captures,
    now
  )
  const firstSpeciesBonus = isFirstSpeciesCapture ? 500 : 0
  const noErrorsBonus = noErrors ? 50 : 0
  const patternDiscovered =
    !asStringArray(current.discoveredPatterns).includes(speciesId) &&
    Math.random() < patternDropChance
  const normalizedFields = [...new Set(fields.filter(Boolean))]
  const nextFieldCaptureCounts = { ...fieldCaptureCounts }
  const nextFieldCodeCounts = { ...fieldCodeCounts }

  normalizedFields.forEach((field) => {
    nextFieldCodeCounts[field] = (Number(nextFieldCodeCounts[field]) || 0) + 1
    nextFieldCaptureCounts[field] =
      (Number(nextFieldCaptureCounts[field]) || 0) + 1
  })

  const nextProfile: JsonRecord = {
    ...current,
    experience:
      (Number(current.experience) || 0) +
      100 +
      firstSpeciesBonus +
      dailyProgress.bonusExperience +
      noErrorsBonus,
    digitalEnergy: (Number(current.digitalEnergy) || 0) + 100,
    speciesCodes: {
      ...speciesCodeCounts,
      [speciesId]: (Number(speciesCodeCounts[speciesId]) || 0) + 1
    },
    fieldCodes: nextFieldCodeCounts,
    attributeCodes: {
      ...attributeCodeCounts,
      [attribute]: (Number(attributeCodeCounts[attribute]) || 0) + 1
    },
    codeFragments: (Number(current.codeFragments) || 0) + codeFragments,
    discoveredPatterns: patternDiscovered
      ? [...asStringArray(current.discoveredPatterns), speciesId]
      : asStringArray(current.discoveredPatterns),
    dailyStreaks: updateDailyStreaks(
      current.dailyStreaks,
      'captures',
      dailyProgress.streak
    ),
    statistics: {
      ...statistics,
      totalDigimonsCaught: (Number(statistics.totalDigimonsCaught) || 0) + 1,
      speciesCaught: [...new Set([...speciesCaught, speciesId])],
      fieldsCaught: [...new Set([...fieldsCaught, ...normalizedFields])],
      attributesCaught: [...new Set([...attributesCaught, attribute])],
      fieldCaptureCounts: nextFieldCaptureCounts,
      attributeCaptureCounts: {
        ...attributeCaptureCounts,
        [attribute]: (Number(attributeCaptureCounts[attribute]) || 0) + 1
      }
    }
  }

  return {
    profile: nextProfile,
    rewards: {
      digitalEnergy: 100,
      speciesCode: 1,
      fieldCodes: normalizedFields.map((field) => ({ field, quantity: 1 })),
      attributeCodes: [{ attribute, quantity: 1 }],
      codeFragments,
      patternDiscovered,
      experience: 100,
      firstSpeciesBonus,
      dailyBonus: dailyProgress.bonusExperience,
      noErrorsBonus
    }
  }
}

export function createAccessPointProfile(
  currentValue: unknown,
  accessPointId: string,
  cooldownUntil: number,
  now: Date
) {
  const current = asRecord(currentValue)
  const dailyProgress = getDailyActivityProgress(
    asRecord(current.dailyStreaks).accessPoints,
    now
  )
  const nextProfile: JsonRecord = {
    ...current,
    experience:
      (Number(current.experience) || 0) + 50 + dailyProgress.bonusExperience,
    digitalEnergy:
      (Number(current.digitalEnergy) || 0) + dailyProgress.bonusDigitalEnergy,
    dailyStreaks: updateDailyStreaks(
      current.dailyStreaks,
      'accessPoints',
      dailyProgress.streak
    ),
    pointOfInterestCooldowns: {
      ...asRecord(current.pointOfInterestCooldowns),
      [accessPointId]: cooldownUntil
    }
  }

  return {
    profile: nextProfile,
    rewards: {
      experience: 50,
      dailyBonus: dailyProgress.bonusExperience,
      digitalEnergy: dailyProgress.bonusDigitalEnergy
    }
  }
}
