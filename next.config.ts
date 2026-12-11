const nextConfig = {
  experimental: {
    // `motet-ui` is a pnpm `link:` dependency outside this repo; Turbopack
    // needs its target as an additional root to follow the symlink (the CSS
    // loader resolves dist/styles.css through it).
    turbopackAdditionalRoots: {
      // Cover the whole library repo: its dist/ is reached through the link,
      // and its node_modules/ symlinks point into the monorepo's .pnpm store.
      motetUi: { path: '../motet-ui' },
    },
  },
}

export default nextConfig
