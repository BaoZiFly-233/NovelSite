import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { languageLit } from '../scripts/language-lit-build.ts'

export default defineConfig({
  publicDir: false,
  envDir: false,
  server: { watch: { ignored: ['**/storybook-static/**'] } },
  plugins: [languageLit(), tailwindcss()],
  resolve: { alias: { '@': resolve(import.meta.dirname, '../src') } },
})
