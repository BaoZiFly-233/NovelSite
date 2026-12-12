import { readdir, readFile, stat } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const assets = new URL('../build/client/assets/', import.meta.url)
const files = await readdir(assets)
const limits = { js: { raw: 1_250_000, gzip: 440_000 }, css: { raw: 1_400_000, gzip: 530_000 } }
for (const [extension, limit] of Object.entries(limits)) {
  const sizes = await Promise.all(files.filter((file) => file.endsWith('.' + extension)).map(async (file) => {
    const pathname = new URL(file, assets)
    return { raw: (await stat(pathname)).size, gzip: gzipSync(await readFile(pathname)).length }
  }))
  const totals = sizes.reduce((sum, size) => ({ raw: sum.raw + size.raw, gzip: sum.gzip + size.gzip }), { raw: 0, gzip: 0 })
  assert.ok(sizes.length, `Missing ${extension} build output`)
  console.log(JSON.stringify({ type: extension, files: sizes.length, ...totals, budget: limit }))
  assert.ok(totals.raw <= limit.raw && totals.gzip <= limit.gzip, `${extension} bundle exceeds budget`)
}
