type PhotonResponse = {
  features?: {
    properties?: {
      city?: string
    }
  }[]
}

type NominatimResponse = {
  address?: {
    city?: string
    municipality?: string
    town?: string
  }
}

function normalizeCity(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined

  const city = value.trim()
  return city || undefined
}

async function getPhotonCity(
  latitude: number,
  longitude: number
): Promise<string | undefined> {
  const parameters = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    limit: '1',
    layer: 'city'
  })
  const response = await fetch(
    'https://photon.komoot.io/reverse?' + parameters.toString(),
    {
      headers: { 'Accept-Language': 'pt-BR,en' },
      signal: AbortSignal.timeout(2500)
    }
  )

  if (!response.ok) return undefined

  const result = (await response.json()) as PhotonResponse
  return normalizeCity(result.features?.[0]?.properties?.city)
}

async function getNominatimCity(
  latitude: number,
  longitude: number
): Promise<string | undefined> {
  const parameters = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    format: 'jsonv2',
    addressdetails: '1',
    zoom: '10',
    'accept-language': 'pt-BR,en'
  })
  const response = await fetch(
    'https://nominatim.openstreetmap.org/reverse?' + parameters.toString(),
    {
      headers: { 'User-Agent': 'Digimongo/1.0' },
      signal: AbortSignal.timeout(2500)
    }
  )

  if (!response.ok) return undefined

  const result = (await response.json()) as NominatimResponse
  const address = result.address

  return normalizeCity(
    address?.city ?? address?.municipality ?? address?.town
  )
}

export async function reverseGeocodeCity(
  latitude: number,
  longitude: number
): Promise<string | undefined> {
  try {
    const city = await getPhotonCity(latitude, longitude)
    if (city) return city
  } catch {
    // Try the secondary geocoder when Photon is unavailable.
  }

  try {
    return await getNominatimCity(latitude, longitude)
  } catch {
    return undefined
  }
}
