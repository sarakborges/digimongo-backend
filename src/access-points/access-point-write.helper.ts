import { CreateAccessPointDto } from './dto/create-access-point.dto.js'
import { AccessPointRow, AccessPointValues } from './access-point-row.type.js'
import { getAccessPointCellId } from './access-point-cell.helper.js'

export function buildAccessPointValues(
  input: Partial<CreateAccessPointDto>,
  current?: AccessPointRow
): AccessPointValues {
  const latitude = input.latitude ?? current?.latitude
  const longitude = input.longitude ?? current?.longitude
  const name = input.name ?? current?.name
  const category = input.category ?? current?.category
  const categoryValue = input.categoryValue ?? current?.category_value

  if (
    latitude === undefined ||
    longitude === undefined ||
    !name ||
    !category ||
    !categoryValue
  ) {
    throw new Error('Dados obrigatórios do Access Point estão ausentes.')
  }

  const originalLatitude =
    input.originalLatitude ??
    (input.latitude !== undefined
      ? input.latitude
      : (current?.original_latitude ?? latitude))
  const originalLongitude =
    input.originalLongitude ??
    (input.longitude !== undefined
      ? input.longitude
      : (current?.original_longitude ?? longitude))
  const osmType =
    input.osmType === undefined ? (current?.osm_type ?? null) : input.osmType
  const osmId =
    input.osmId === undefined
      ? (current?.osm_id ?? null)
      : input.osmId === null
        ? null
        : String(input.osmId)
  const osmUrl =
    input.osmUrl === undefined
      ? (current?.osm_url ??
        (osmType && osmId
          ? `https://www.openstreetmap.org/${osmType}/${osmId}`
          : null))
      : (input.osmUrl ?? null)
  const categories =
    input.categories ??
    (input.category !== undefined || input.categoryValue !== undefined
      ? [{ key: category, value: categoryValue }]
      : (current?.categories ?? [{ key: category, value: categoryValue }]))

  return {
    id: input.id ?? current?.id ?? '',
    osmId: osmId === null ? null : String(osmId),
    osmType,
    name,
    category,
    categoryValue,
    categories,
    available: input.available ?? current?.available ?? true,
    osmUrl,
    imageUrl:
      input.imageUrl === undefined
        ? (current?.image_url ?? null)
        : (input.imageUrl ?? null),
    latitude,
    longitude,
    originalLatitude,
    originalLongitude,
    cellId: getAccessPointCellId(originalLatitude, originalLongitude),
    tags: input.tags ?? current?.tags ?? {}
  }
}
