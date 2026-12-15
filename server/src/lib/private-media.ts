import { createHash } from 'node:crypto'
import { storage } from './storage.ts'

/** 私有截图（工单 / 贴吧证明）落到内容寻址文件，数据库只保存键，避免 BLOB 膨胀。 */
const missing = new Map<string, number>()
const MISSING_TTL_MS = 60_000
const MISSING_LIMIT = 512

function legacyBuffer(legacy: Uint8Array): Buffer {
  return Buffer.isBuffer(legacy) ? legacy : Buffer.from(legacy.buffer, legacy.byteOffset, legacy.byteLength)
}

function markMissing(key: string): void {
  const now = Date.now()
  if (missing.size >= MISSING_LIMIT) {
    for (const [storedKey, expiresAt] of missing) if (expiresAt <= now) missing.delete(storedKey)
    if (missing.size >= MISSING_LIMIT) missing.delete(missing.keys().next().value!)
  }
  missing.set(key, now + MISSING_TTL_MS)
}

export async function storePrivateImage(buffer: Buffer, prefix: string): Promise<string> {
  const hash = createHash('sha256').update(buffer).digest('hex')
  const key = `private/${prefix}/${hash.slice(0, 2)}/${hash}.webp`
  await storage.put(key, buffer, 'image/webp')
  missing.delete(key)
  return key
}

export async function readPrivateImage(key: string | null | undefined, legacy?: Uint8Array | null): Promise<Buffer | null> {
  if (key) {
    const expiresAt = missing.get(key)
    if (expiresAt === undefined || expiresAt <= Date.now()) {
      if (expiresAt !== undefined) missing.delete(key)
      try {
        const buffer = await storage.get(key)
        missing.delete(key)
        return buffer
      } catch (error) {
        /* 文件缺失时短期缓存负结果，随后只回退一次旧 BLOB 数据 */
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') markMissing(key)
      }
    }
  }
  return legacy ? legacyBuffer(legacy) : null
}
