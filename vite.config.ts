/// <reference types="vitest/config" />
import { execSync } from 'node:child_process'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Short commit of the build: CI's GITHUB_SHA, else the local checkout, else "dev". */
/**
 * Semantic version shown in Settings. The deploy workflow passes APP_VERSION (the next vX.Y.Z,
 * see scripts/next-version.mjs). Local builds show the latest tag plus "-dev".
 */
function appVersion(): string {
  if (process.env.APP_VERSION) return process.env.APP_VERSION
  try {
    const tag = execSync('git describe --tags --abbrev=0 --match "v[0-9]*"', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
    return tag ? `${tag}-dev` : 'dev'
  } catch {
    return 'dev'
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: '/gym-app/',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered from src/app/pwa.ts so it can also check for updates on resume.
      injectRegister: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        // With injectRegister: false the plugin no longer turns these on for autoUpdate, so set
        // them here. Without them a new version waits until every copy of the app is closed,
        // which on iOS can be days. `npm run check:sw` verifies the built service worker.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Gym',
        short_name: 'Gym',
        scope: '/gym-app/',
        start_url: '/gym-app/',
        display: 'standalone',
        background_color: '#16181c',
        theme_color: '#16181c',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
