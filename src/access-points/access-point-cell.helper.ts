import { S2CellId, S2LatLng } from 'nodes2ts'

export const ACCESS_POINT_S2_LEVEL = 17

export function getAccessPointCellId(
  latitude: number,
  longitude: number
): string {
  const cell = S2CellId.fromPoint(
    S2LatLng.fromDegrees(latitude, longitude).toPoint()
  )

  return cell.parentL(ACCESS_POINT_S2_LEVEL).toToken()
}
