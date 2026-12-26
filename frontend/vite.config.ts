import { fileURLToPath } from 'node:url'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Only official builds have the token. Uploads the source maps to Sentry and deletes them, so they are never served
const authToken = process.env.SENTRY_AUTH_TOKEN

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(), tailwindcss(),
    authToken ? sentryVitePlugin({ authToken, telemetry: false, sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.map'] } }) : undefined,
  ],
  build: { sourcemap: authToken ? 'hidden' : false },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
    },
  },
})
