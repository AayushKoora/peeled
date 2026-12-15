/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { readFileSync } from 'node:fs'

// §6.1: production builds talk to the prod Supabase project; everything else to dev.
// Only public values reach the bundle (URL, publishable key, Turnstile site key). Never VITE_*.
const prefix = process.env.CONTEXT === 'production' ? 'PROD' : 'DEV'
const pub = (k: string) => process.env[`${prefix}_${k}`] ?? ''
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const config = {
  env: process.env[`${prefix}_SUPABASE_URL`] ? prefix.toLowerCase() : 'none',
  supabaseUrl: pub('SUPABASE_URL'),
  supabaseKey: pub('SUPABASE_PUBLISHABLE_KEY'),
  turnstileSiteKey: pub('TURNSTILE_SITE_KEY'),
  version: `${pkg.version}+${(process.env.COMMIT_REF ?? 'local').slice(0, 7)}`,
}
if (config.supabaseKey && !config.supabaseKey.startsWith('sb_publishable_')) {
  throw new Error(`${prefix}_SUPABASE_PUBLISHABLE_KEY must be an sb_publishable_ key`)
}

/** Writes dist/_headers with the §13 CSP, allowing both Supabase projects. */
function securityHeaders(): Plugin {
  return {
    name: 'peeled-security-headers',
    apply: 'build',
    generateBundle() {
      const supa = ['PROD', 'DEV'].map((p) => process.env[`${p}_SUPABASE_URL`]).filter(Boolean).join(' ')
      const csp = [
        "default-src 'self'",
        "script-src 'self' https://challenges.cloudflare.com",
        'frame-src https://challenges.cloudflare.com',
        `connect-src 'self' ${supa}`.trim(),
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join('; ')
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: [
          '/*',
          `  Content-Security-Policy: ${csp}`,
          '  X-Content-Type-Options: nosniff',
          '  Referrer-Policy: strict-origin-when-cross-origin',
          '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
          '/assets/*',
          '  Cache-Control: public, max-age=31536000, immutable',
          '',
        ].join('\n'),
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), securityHeaders()],
  define: { __PEELED_CONFIG__: JSON.stringify(config) },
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
