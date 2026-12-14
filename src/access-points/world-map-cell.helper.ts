import { S2CellId, S2LatLng } from 'nodes2ts'

const ACCESS_POINT_S2_LEVEL = 17
const DUNGEON_S2_LEVEL = 14

export type WorldMapCellIds = {
  accessPointCellIds: string[]
  dungeonCellIds: string[]
  dungeonPoiCellIds: string[]
}

function addCellAndNeighbors(
  cells: Map<string, S2CellId>,
  cell: S2CellId,
  level: number
) {
  cells.set(cell.toToken(), cell)
  cell.getAllNeighbors(level).forEach((neighbor) => {
    cells.set(neighbor.toToken(), neighbor)
  })
}

function getChildCellTokens(
  parent: S2CellId,
  levels: number
): string[] {
  let cells = [parent]

  for (let depth = 0; depth < levels; depth += 1) {
    cells = cells.flatMap((cell) => {
      const children: S2CellId[] = []
      const end = cell.childEnd()

      for (
        let child = cell.childBegin();
        !child.equals(end);
        child = child.next()
      ) {
        children.push(child)
      }

      return children
    })
  }

  return cells.map((cell) => cell.toToken())
}

export function getWorldMapCellIds(
  latitude: number,
  longitude: number
): WorldMapCellIds {
  const leafCell = S2CellId.fromPoint(
    S2LatLng.fromDegrees(latitude, longitude).toPoint()
  )
  const accessPointCenter = leafCell.parentL(ACCESS_POINT_S2_LEVEL)
  const nearbyAccessPointCells = new Map<string, S2CellId>()

  addCellAndNeighbors(
    nearbyAccessPointCells,
    accessPointCenter,
    ACCESS_POINT_S2_LEVEL
  )
  accessPointCenter
    .getAllNeighbors(ACCESS_POINT_S2_LEVEL)
    .forEach((neighbor) =>
      addCellAndNeighbors(
        nearbyAccessPointCells,
        neighbor,
        ACCESS_POINT_S2_LEVEL
      )
    )

  const dungeonCenter = leafCell.parentL(DUNGEON_S2_LEVEL)
  const nearbyDungeonCells = new Map<string, S2CellId>([
    [dungeonCenter.toToken(), dungeonCenter]
  ])
  dungeonCenter
    .getAllNeighbors(DUNGEON_S2_LEVEL)
    .forEach((neighbor) => nearbyDungeonCells.set(neighbor.toToken(), neighbor))

  const dungeonPoiCells = new Set<string>()

  nearbyDungeonCells.forEach((cell) => {
    getChildCellTokens(cell, ACCESS_POINT_S2_LEVEL - DUNGEON_S2_LEVEL).forEach((token) =>
      dungeonPoiCells.add(token)
    )
  })

  return {
    accessPointCellIds: [...nearbyAccessPointCells.keys()].sort(),
    dungeonCellIds: [...nearbyDungeonCells.keys()].sort(),
    dungeonPoiCellIds: [...dungeonPoiCells].sort()
  }
}
