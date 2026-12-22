import { S2CellId, S2LatLng } from 'nodes2ts'
import type { AccessPointRow } from './access-point-row.type.js'

const ACCESS_POINT_S2_LEVEL = 17
const DUNGEON_S2_LEVEL = 14
const DISTRIBUTION_VERSION = 2
const DUNGEON_COVERAGE_RADIUS_METERS = 200
const GRID_CELL_SIZE_METERS = 100
const GRID_SEARCH_RANGE = 3
const EARTH_RADIUS_METERS = 6371008.8
const RADIANS = Math.PI / 180

type DungeonCandidate = {
  id: string
  name: string
  category: string
  categoryValue: string
  imageUrl: string | null
  longitude: number
  latitude: number
  poiCellId: string
  dungeonCellId: string
}

type ProjectedPoint = {
  x: number
  y: number
}

type CandidateCoverage = {
  poiIndex: number
  distanceMeters: number
}

function hash32(value: string): number {
  let hash = 2166136261

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

function compareIds(first: string, second: string): number {
  if (first < second) return -1
  if (first > second) return 1
  return 0
}

function getDistanceInMeters(
  first: DungeonCandidate,
  second: DungeonCandidate
): number {
  const latitudeDelta = (second.latitude - first.latitude) * RADIANS
  const longitudeDelta = (second.longitude - first.longitude) * RADIANS
  const firstLatitude = first.latitude * RADIANS
  const secondLatitude = second.latitude * RADIANS
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) *
      Math.cos(secondLatitude) *
      Math.sin(longitudeDelta / 2) ** 2

  return (
    2 *
    EARTH_RADIUS_METERS *
    Math.asin(Math.min(1, Math.sqrt(haversine)))
  )
}

function getBucketKey(x: number, y: number): string {
  return (
    Math.floor(x / GRID_CELL_SIZE_METERS) +
    ':' +
    Math.floor(y / GRID_CELL_SIZE_METERS)
  )
}

function getCandidateCoverage(pois: readonly DungeonCandidate[]) {
  const centerLatitude =
    pois.reduce((total, poi) => total + poi.latitude, 0) / pois.length
  const longitudeScale = Math.cos(centerLatitude * RADIANS)
  const projected: ProjectedPoint[] = pois.map((poi) => ({
    x:
      EARTH_RADIUS_METERS *
      poi.longitude *
      RADIANS *
      longitudeScale,
    y: EARTH_RADIUS_METERS * poi.latitude * RADIANS
  }))
  const buckets = new Map<string, number[]>()

  projected.forEach((point, index) => {
    const key = getBucketKey(point.x, point.y)
    const bucket = buckets.get(key) ?? []
    bucket.push(index)
    buckets.set(key, bucket)
  })

  const coverageByCandidate: CandidateCoverage[][] = Array.from(
    { length: pois.length },
    () => []
  )
  const candidatesByPoi: number[][] = Array.from(
    { length: pois.length },
    () => []
  )
  const maxProjectedDistance = DUNGEON_COVERAGE_RADIUS_METERS + 1

  projected.forEach((point, candidateIndex) => {
    const bucketX = Math.floor(point.x / GRID_CELL_SIZE_METERS)
    const bucketY = Math.floor(point.y / GRID_CELL_SIZE_METERS)

    for (
      let offsetX = -GRID_SEARCH_RANGE;
      offsetX <= GRID_SEARCH_RANGE;
      offsetX += 1
    ) {
      for (
        let offsetY = -GRID_SEARCH_RANGE;
        offsetY <= GRID_SEARCH_RANGE;
        offsetY += 1
      ) {
        const nearby =
          buckets.get(
            bucketX + offsetX + ':' + (bucketY + offsetY)
          ) ?? []

        for (const poiIndex of nearby) {
          const nearbyPoint = projected[poiIndex]
          const deltaX = nearbyPoint.x - point.x
          const deltaY = nearbyPoint.y - point.y

          if (
            deltaX * deltaX + deltaY * deltaY >
            maxProjectedDistance ** 2
          ) {
            continue
          }

          const distanceMeters = getDistanceInMeters(
            pois[candidateIndex],
            pois[poiIndex]
          )

          if (distanceMeters > DUNGEON_COVERAGE_RADIUS_METERS) {
            continue
          }

          coverageByCandidate[candidateIndex].push({
            poiIndex,
            distanceMeters
          })
          candidatesByPoi[poiIndex].push(candidateIndex)
        }
      }
    }
  })

  return { coverageByCandidate, candidatesByPoi }
}

function selectDungeonPoisInCell(
  pois: readonly DungeonCandidate[]
): DungeonCandidate[] {
  if (pois.length === 0) {
    return []
  }

  const orderedPois = [...pois].sort((first, second) =>
    compareIds(first.id, second.id)
  )
  const { coverageByCandidate, candidatesByPoi } =
    getCandidateCoverage(orderedPois)
  const remainingCoverageCounts = coverageByCandidate.map(
    (coverage) => coverage.length
  )
  const uncovered = new Uint8Array(orderedPois.length)
  uncovered.fill(1)
  const selected = new Uint8Array(orderedPois.length)
  const hashes = orderedPois.map((poi) =>
    hash32('dungeon-200m:' + poi.id)
  )
  const dungeons: DungeonCandidate[] = []
  let uncoveredCount = orderedPois.length

  while (uncoveredCount > 0) {
    let bestIndex = -1
    let bestCount = -1
    let bestHash = Number.POSITIVE_INFINITY

    for (let index = 0; index < orderedPois.length; index += 1) {
      if (selected[index]) {
        continue
      }

      const score = remainingCoverageCounts[index]
      const betterTie =
        score === bestCount &&
        (hashes[index] < bestHash ||
          (hashes[index] === bestHash &&
            (bestIndex < 0 ||
              compareIds(
                orderedPois[index].id,
                orderedPois[bestIndex].id
              ) < 0)))

      if (score > bestCount || betterTie) {
        bestIndex = index
        bestCount = score
        bestHash = hashes[index]
      }
    }

    if (bestIndex < 0 || bestCount <= 0) {
      throw new Error(
        'Dungeon coverage failed: an Access Point has no eligible anchor.'
      )
    }

    selected[bestIndex] = 1
    dungeons.push(orderedPois[bestIndex])

    for (const { poiIndex } of coverageByCandidate[bestIndex]) {
      if (!uncovered[poiIndex]) {
        continue
      }

      uncovered[poiIndex] = 0
      uncoveredCount -= 1

      for (const candidateIndex of candidatesByPoi[poiIndex]) {
        remainingCoverageCounts[candidateIndex] -= 1
      }
    }
  }

  return dungeons
}

function selectDungeonPois(
  pois: readonly DungeonCandidate[]
): DungeonCandidate[] {
  const poisByDungeonCell = new Map<string, DungeonCandidate[]>()

  for (const poi of pois) {
    const cellPois = poisByDungeonCell.get(poi.dungeonCellId) ?? []
    cellPois.push(poi)
    poisByDungeonCell.set(poi.dungeonCellId, cellPois)
  }

  const dungeons = [...poisByDungeonCell.entries()]
    .sort(([first], [second]) => compareIds(first, second))
    .flatMap(([, cellPois]) => selectDungeonPoisInCell(cellPois))

  return dungeons.sort(
    (first, second) =>
      compareIds(first.dungeonCellId, second.dungeonCellId) ||
      compareIds(first.id, second.id)
  )
}

function toDungeonCandidate(row: AccessPointRow): DungeonCandidate {
  const leafCell = S2CellId.fromPoint(
    S2LatLng.fromDegrees(
      row.original_latitude,
      row.original_longitude
    ).toPoint()
  )

  return {
    id: row.id,
    name: row.name,
    category: row.category,
    categoryValue: row.category_value,
    imageUrl: row.image_url,
    longitude: row.original_longitude,
    latitude: row.original_latitude,
    poiCellId: leafCell.parentL(ACCESS_POINT_S2_LEVEL).toToken(),
    dungeonCellId: leafCell.parentL(DUNGEON_S2_LEVEL).toToken()
  }
}

export function createDungeonFeatureCollection(
  rows: readonly AccessPointRow[]
) {
  const features = selectDungeonPois(rows.map(toDungeonCandidate)).map(
    (poi) => {
      const dungeonId = 'dungeon:' + poi.id

      return {
        type: 'Feature' as const,
        id: dungeonId,
        properties: {
          dungeonId,
          poiId: poi.id,
          poiName: poi.name,
          poiCategory: poi.category,
          poiCategoryValue: poi.categoryValue,
          poiCellId: poi.poiCellId,
          dungeonCellId: poi.dungeonCellId,
          distributionVersion: DISTRIBUTION_VERSION,
          ...(poi.imageUrl ? { imageUrl: poi.imageUrl } : {})
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [poi.longitude, poi.latitude]
        }
      }
    }
  )

  return {
    type: 'FeatureCollection' as const,
    name: 'Digimon GO dungeons',
    source: 'Digimon GO POI distribution',
    license: 'ODbL',
    attribution: '© OpenStreetMap contributors',
    features
  }
}
