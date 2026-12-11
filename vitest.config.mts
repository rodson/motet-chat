import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // `motet-ui` is a pnpm `link:` into a separate monorepo with its own
    // node_modules (and its own React). Keep hooks/renderer on the same copy.
    dedupe: ['react', 'react-dom'],
  },
})
