import path from 'node:path'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const serverPort = Number(process.env.FOLIO_PORT ?? 4310)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    port: 5173,
    // In dev the Folio server runs separately; in production it serves this build itself.
    proxy: {
      '/api': `http://localhost:${serverPort}`,
      '/media': `http://localhost:${serverPort}`,
      '/thumbs': `http://localhost:${serverPort}`,
    },
  },
})
