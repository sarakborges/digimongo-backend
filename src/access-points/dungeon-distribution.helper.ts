import { S2CellId, S2LatLng } from 'nodes2ts'
import type { AccessPointRow } from './access-point-row.type.js'

const ACCESS_POINT_S2_LEVEL = 17
const DUNGEON_S2_LEVEL = 14
const DISTRIBUTION_VERSION = 1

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

function hash32(value: string): number {
  let hash = 2166136261

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

function compareByStableHash(
  seed: string,
  first: DungeonCandidate,
  second: DungeonCandidate
) {
  const firstHash = hash32(seed + ':' + first.id)
  const secondHash = hash32(seed + ':' + second.id)

  return firstHash - secondHash || first.id.localeCompare(second.id)
}

function getDungeonCount(poiCount: number): number {
  if (poiCount >= 20) return 3
  if (poiCount >= 6) return 2
  return poiCount >= 2 ? 1 : 0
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

function selectDungeonPois(
  pois: readonly DungeonCandidate[]
): DungeonCandidate[] {
  const representativesByPoiCell = new Map<string, DungeonCandidate>()

  for (const poi of pois) {
    const current = representativesByPoiCell.get(poi.poiCellId)
    const seed = 'poi-representative:' + poi.poiCellId

    if (!current || compareByStableHash(seed, poi, current) < 0) {
      representativesByPoiCell.set(poi.poiCellId, poi)
    }
  }

  const poisByDungeonCell = new Map<string, DungeonCandidate[]>()

  for (const poi of representativesByPoiCell.values()) {
    const cellPois = poisByDungeonCell.get(poi.dungeonCellId) ?? []
    cellPois.push(poi)
    poisByDungeonCell.set(poi.dungeonCellId, cellPois)
  }

  const dungeons: DungeonCandidate[] = []

  for (const [dungeonCellId, cellPois] of poisByDungeonCell) {
    const seed = 'dungeon-anchor:' + dungeonCellId
    dungeons.push(
      ...[...cellPois]
        .sort((first, second) => compareByStableHash(seed, first, second))
        .slice(0, getDungeonCount(cellPois.length))
    )
  }

  return dungeons.sort(
    (first, second) =>
      first.dungeonCellId.localeCompare(second.dungeonCellId) ||
      first.id.localeCompare(second.id)
  )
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
