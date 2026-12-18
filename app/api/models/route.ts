import { TOOL_REGISTRATIONS } from '../../../lib/agent/tools'
import { availableModelIds } from '../../../lib/providers'
import { tavilyConfigured } from '../../../lib/tavily'

// Read the keys on each request so adding a key only needs a server restart.
export const dynamic = 'force-dynamic'

/** The env-only gate of resolveActiveTools: no selected model or modes here. */
function mountableCapabilities(env: Record<string, string | undefined>, webSearch: boolean): string[] {
  return TOOL_REGISTRATIONS.filter((entry) => {
    const { requires } = entry
    if (requires?.keyEnv && !env[requires.keyEnv]) return false
    if (requires?.mode === 'web' && !webSearch) return false
    return true
  }).map((entry) => entry.id)
}

export function GET() {
  const webSearch = tavilyConfigured(process.env)
  return Response.json({
    available: availableModelIds(),
    webSearch,
    capabilities: mountableCapabilities(process.env, webSearch),
  })
}
