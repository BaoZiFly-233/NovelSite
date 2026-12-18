import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { languageLit } from './scripts/language-lit-build.ts'

/** 现代浏览器均支持 woff2，移除 fontsource CSS 里的 woff 回退以减半字体产物。 */
function stripWoffFallback() {
  return {
    name: 'strip-woff-fallback',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!id.includes('@fontsource') || !id.endsWith('.css')) return null
      if (!code.includes("format('woff')")) return null
      return code.replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g, '')
    },
  }
}

function responsiveBackdrop(): Plugin {
  return {
    name: 'haifeng:backdrop',
    apply: 'build',
    async buildStart() {
      if (this.environment.config.build.ssr) return
      const { default: sharp } = await import('sharp')
      const artwork = sharp(path.resolve(import.meta.dirname, 'public/breeze/coast.webp'))
      for (const width of [800, 1440]) {
        const source = await artwork.clone().resize({ width, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer()
        this.emitFile({ type: 'asset', fileName: `breeze/coast-${width}.webp`, source })
      }
    },
  }
}

// https://reactrouter.com/
export default defineConfig({
  plugins: [responsiveBackdrop(), stripWoffFallback(), languageLit(), reactRouter(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](?:react|react-dom|react-router|scheduler|@react-router)[\\/]/ },
            { name: 'vendor-state', test: /[\\/]node_modules[\\/](?:zustand|sonner)[\\/]/ },
            { name: 'shared-icons', test: /[\\/]lucide-react[\\/]/, minShareCount: 6 },
            { name: 'shared-ui', test: /[\\/]@base-ui[\\/](?:utils|react[\\/](?:esm[\\/])?(?:internals|utils))[\\/]/, minShareCount: 7 },
            { name: 'shared-site', test: /[\\/]src[\\/](?:services|lib|hooks|motion)[\\/].+\.tsx?$/, minShareCount: 6 },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/uploads': 'http://127.0.0.1:8787',
      '/og': 'http://127.0.0.1:8787',
    },
  },
})
