import { build } from 'vite'
import { resolve } from 'node:path'

await build({
  configFile: false,
  root: import.meta.dirname,
  publicDir: false,
  base: './',
  build: {
    outDir: resolve(import.meta.dirname, '../../build/client/shelf-preview'),
    emptyOutDir: false,
  },
})
