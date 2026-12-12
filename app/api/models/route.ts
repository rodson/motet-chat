import { availableModelIds, configuredProviders } from '../../../lib/providers'

// Read the keys on each request so adding a key only needs a server restart.
export const dynamic = 'force-dynamic'

export function GET() {
  return Response.json({
    available: availableModelIds(),
    webSearch: configuredProviders().has('deepseek'),
  })
}
