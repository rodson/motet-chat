import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: {
    // `motet-ui` is a pnpm `link:` into a separate monorepo with its own
    // node_modules (and its own React). Keep hooks/renderer on the same copy.
    dedupe: ['react', 'react-dom'],
    // lucide-react inside the linked package resolves that repo's React, so
    // dedupe alone is not enough for component tests that render its icons.
    alias: {
      // Match the `@/*` tsconfig paths for component tests.
      '@': fileURLToPath(new URL('.', import.meta.url)),
      // Keep the linked package's icon imports on this repo's React peer.
      'lucide-react': fileURLToPath(new URL('./node_modules/lucide-react', import.meta.url)),
    },
  },
  test: {
    // Component tests opt into jsdom with `// @vitest-environment jsdom`.
    setupFiles: ['./vitest.setup.ts'],
  },
})
