import { S2CellId, S2LatLng } from 'nodes2ts'

const S2_LEVEL = 17
const ROW_WIDTH = 16

export function toDatabaseRecord(feature) {
  const properties = feature?.properties ?? {}
  const coordinates = feature?.geometry?.coordinates

  if (
    !Array.isArray(coordinates) ||
    coordinates[0] === null ||
    coordinates[1] === null
  ) {
    return null
  }

  const longitude = Number(coordinates[0])
  const latitude = Number(coordinates[1])
  const originalCoordinates = properties.originalCoordinates
  const sourceCoordinates =
    Array.isArray(originalCoordinates) && originalCoordinates.length >= 2
      ? originalCoordinates
      : coordinates
  const originalLongitude = Number(sourceCoordinates[0])
  const originalLatitude = Number(sourceCoordinates[1])

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(originalLatitude) ||
    !Number.isFinite(originalLongitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    Math.abs(originalLatitude) > 90 ||
    Math.abs(originalLongitude) > 180
  ) {
    return null
  }

  const sourceCategories = Array.isArray(properties.categories)
    ? properties.categories
    : []
  const categories = sourceCategories
    .filter(
      (category) =>
        typeof category?.key === 'string' && typeof category?.value === 'string'
    )
    .map(({ key, value }) => ({ key, value }))
  const category = properties.category ?? categories[0]?.key ?? ''
  const categoryValue = properties.categoryValue ?? categories[0]?.value ?? ''

  if (
    typeof (properties.id ?? feature.id) !== 'string' ||
    !(properties.id ?? feature.id).trim() ||
    typeof properties.name !== 'string' ||
    !properties.name.trim() ||
    typeof category !== 'string' ||
    !category ||
    typeof categoryValue !== 'string' ||
    !categoryValue
  ) {
    return null
  }

  if (categories.length === 0) {
    categories.push({ key: category, value: categoryValue })
  }

  const rawOsmId = Number(properties.osmId)
  const osmId =
    Number.isSafeInteger(rawOsmId) && rawOsmId > 0 ? String(rawOsmId) : null
  const osmType = ['node', 'way', 'relation'].includes(properties.osmType)
    ? properties.osmType
    : null
  const id = (properties.id ?? feature.id).trim()
  const cell = S2CellId.fromPoint(
    S2LatLng.fromDegrees(originalLatitude, originalLongitude).toPoint()
  )
  const tags =
    properties.tags &&
    typeof properties.tags === 'object' &&
    !Array.isArray(properties.tags)
      ? properties.tags
      : {}

  return [
    id,
    osmId,
    osmType,
    properties.name.trim(),
    category,
    categoryValue,
    JSON.stringify(categories),
    typeof properties.available === 'boolean' ? properties.available : true,
    properties.osmUrl ??
      (osmType && osmId
        ? `https://www.openstreetmap.org/${osmType}/${osmId}`
        : null),
    properties.imageUrl ?? null,
    latitude,
    longitude,
    originalLatitude,
    originalLongitude,
    cell.parentL(S2_LEVEL).toToken(),
    JSON.stringify(tags)
  ]
}

export function buildInsertQuery(batch) {
  const placeholders = batch.map((_, rowIndex) => {
    const offset = rowIndex * ROW_WIDTH
    const values = Array.from({ length: ROW_WIDTH }, (_, columnIndex) => {
      const parameter = `$${offset + columnIndex + 1}`

      return [6, 15].includes(columnIndex) ? `${parameter}::jsonb` : parameter
    })

    return `(${values.join(', ')})`
  })

  return `
    INSERT INTO access_points (
      id, osm_id, osm_type, name, category, category_value, categories,
      available, osm_url, image_url, latitude, longitude, original_latitude,
      original_longitude, poi_cell_id, tags
    )
    VALUES ${placeholders.join(', ')}
    ON CONFLICT (id) DO UPDATE SET
      osm_id = EXCLUDED.osm_id,
      osm_type = EXCLUDED.osm_type,
      name = EXCLUDED.name,
      category = EXCLUDED.category,
      category_value = EXCLUDED.category_value,
      categories = EXCLUDED.categories,
      available = EXCLUDED.available,
      osm_url = EXCLUDED.osm_url,
      image_url = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags
          THEN EXCLUDED.image_url
        ELSE COALESCE(EXCLUDED.image_url, access_points.image_url)
      END,
      image_source = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_source
      END,
      image_license = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_license
      END,
      image_license_url = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_license_url
      END,
      image_attribution = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_attribution
      END,
      image_page_url = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_page_url
      END,
      image_storage_path = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_storage_path
      END,
      image_import_status = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN
          CASE
            WHEN EXCLUDED.tags ? 'wikimedia_commons'
              OR EXCLUDED.tags->>'image' ~* '^(file|image):'
              OR EXCLUDED.tags->>'image' ~* '^https?://commons\\.wikimedia\\.org/'
              THEN 'pending'
            ELSE 'skipped'
          END
        ELSE access_points.image_import_status
      END,
      image_error = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_error
      END,
      image_checked_at = CASE
        WHEN access_points.tags IS DISTINCT FROM EXCLUDED.tags THEN NULL
        ELSE access_points.image_checked_at
      END,
      latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude,
      original_latitude = EXCLUDED.original_latitude,
      original_longitude = EXCLUDED.original_longitude,
      poi_cell_id = EXCLUDED.poi_cell_id,
      tags = EXCLUDED.tags,
      updated_at = NOW()
  `
}
