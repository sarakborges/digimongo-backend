import { AccessPointRow } from './access-point-row.type.js'

export function toAdminAccessPoint(row: AccessPointRow) {
  return {
    id: row.id,
    osmId: row.osm_id ? Number(row.osm_id) : null,
    osmType: row.osm_type,
    name: row.name,
    category: row.category,
    categoryValue: row.category_value,
    categories: row.categories ?? [],
    available: row.available,
    osmUrl: row.osm_url,
    imageUrl: row.image_url,
    latitude: row.latitude,
    longitude: row.longitude,
    originalLatitude: row.original_latitude,
    originalLongitude: row.original_longitude,
    cellId: row.poi_cell_id,
    tags: row.tags ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function toGeoJsonFeature(row: AccessPointRow) {
  return {
    type: 'Feature' as const,
    id: row.id,
    properties: {
      id: row.id,
      osmId: row.osm_id ? Number(row.osm_id) : null,
      osmType: row.osm_type,
      name: row.name,
      category: row.category,
      categoryValue: row.category_value,
      categories: row.categories ?? [],
      available: row.available,
      osmUrl: row.osm_url,
      ...(row.image_url ? { imageUrl: row.image_url } : {}),
      originalCoordinates: [row.original_longitude, row.original_latitude],
      tags: row.tags ?? {}
    },
    geometry: {
      type: 'Point' as const,
      coordinates: [row.longitude, row.latitude]
    }
  }
}
