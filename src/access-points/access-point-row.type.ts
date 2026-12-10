export type AccessPointCategory = {
  key: string
  value: string
}

export type AccessPointRow = {
  id: string
  osm_id: string | null
  osm_type: string | null
  name: string
  category: string
  category_value: string
  categories: AccessPointCategory[]
  available: boolean
  osm_url: string | null
  image_url: string | null
  latitude: number
  longitude: number
  original_latitude: number
  original_longitude: number
  poi_cell_id: string
  tags: Record<string, string>
  created_at: Date
  updated_at: Date
}

export type AccessPointValues = {
  id: string
  osmId: string | null
  osmType: string | null
  name: string
  category: string
  categoryValue: string
  categories: AccessPointCategory[]
  available: boolean
  osmUrl: string | null
  imageUrl: string | null
  latitude: number
  longitude: number
  originalLatitude: number
  originalLongitude: number
  cellId: string
  tags: Record<string, string>
}
