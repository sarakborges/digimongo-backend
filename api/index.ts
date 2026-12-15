import type { RequestListener } from 'node:http'
import nestHttpHandler from '../dist/vercel/nest-http.handler.js'

type IncomingRequest = Parameters<RequestListener>[0]
type OutgoingResponse = Parameters<RequestListener>[1]

export default function handler(
  request: IncomingRequest,
  response: OutgoingResponse
) {
  const requestUrl = new URL(request.url ?? '/', 'http://vercel.internal')
  const routePath = requestUrl.searchParams.get('__vercel_route')

  if (!routePath) {
    response.statusCode = 400
    response.end('Missing API route.')
    return
  }

  const segments = routePath.replace(/^\/+/, '').split('/')

  if (
    segments.length === 0 ||
    segments.some(
      (segment) => !segment || segment === '.' || segment === '..'
    )
  ) {
    response.statusCode = 400
    response.end('Invalid API route.')
    return
  }

  const apiPath = segments
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  requestUrl.searchParams.delete('__vercel_route')
  const query = requestUrl.searchParams.toString()

  request.url = \`/api/\${apiPath}\${query ? \`?\${query}\` : ''}\`

  return nestHttpHandler(request, response)
}
