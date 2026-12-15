import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { defineConfig } from 'vite'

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

// https://reactrouter.com/
export default defineConfig({
  plugins: [stripWoffFallback(), reactRouter(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id) || /[\\/]node_modules[\\/]@react-router[\\/]/.test(id)) return 'vendor-react'
          if (/[\\/]node_modules[\\/](zustand|sonner)[\\/]/.test(id)) return 'vendor-state'
          return null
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
