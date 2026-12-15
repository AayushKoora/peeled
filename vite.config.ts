/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // Keep all of PixiJS in one chunk. Pixi loads its renderer with dynamic imports; inside
        // one chunk those need no extra fetch, so a run starts even if the network dropped.
        advancedChunks: {
          groups: [
            { name: 'preload', test: /preload-helper/, priority: 2 }, // Vite's helper stays out of the pixi chunk
            { name: 'pixi', test: /node_modules[\\/]pixi\.js/, priority: 1 },
          ],
        },
      },
    },
  },
  test: { include: ['src/**/*.test.ts', 'netlify/**/*.test.ts'] },
})
