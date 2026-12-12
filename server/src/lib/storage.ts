import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.ts'

export interface StorageAdapter {
  put(key: string, data: Buffer, contentType: string): Promise<string>
  get(key: string): Promise<Buffer>
  remove(key: string): Promise<void>
}

export class LocalStorageAdapter implements StorageAdapter {
  private resolve(key: string): string {
    const root = path.resolve(config.uploadDir)
    const resolved = path.resolve(root, key)
    if (!resolved.startsWith(root + path.sep)) throw new Error('Invalid storage key')
    return resolved
  }

  async put(key: string, data: Buffer): Promise<string> {
    const filename = this.resolve(key)
    await mkdir(path.dirname(filename), { recursive: true })
    await writeFile(filename, data, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error })
    return `/uploads/${key}`
  }

  async get(key: string): Promise<Buffer> { return readFile(this.resolve(key)) }
  async remove(key: string): Promise<void> {
    await unlink(this.resolve(key)).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error })
  }
}

export const storage: StorageAdapter = new LocalStorageAdapter()
