import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { normalizeLevel, parseLogLine } from './run-state.mjs'

export const logServices = ['api', 'ssr', 'gateway', 'sync', 'control']
const blockSize = 256 * 1024

function readBytes(file, start, length) {
  const bytes = Buffer.allocUnsafe(length)
  const count = readSync(file, bytes, 0, length, start)
  return bytes.subarray(0, count)
}

function readBlock(file, service, cursor, initial) {
  const stat = fstatSync(file, { bigint: true })
  const identity = `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`
  const size = Number(stat.size)
  const reset = cursor.identity !== identity || size < cursor.offset ||
    (cursor.end?.length && !cursor.end.equals(readBytes(file, cursor.offset - cursor.end.length, cursor.end.length)))
  if (reset) {
    cursor.identity = identity
    cursor.offset = initial ? Math.max(0, size - blockSize) : 0
    cursor.fragment = Buffer.alloc(0)
    cursor.skip = cursor.offset > 0 && readBytes(file, cursor.offset - 1, 1)[0] !== 10
    cursor.end = null
  }
  if (size <= cursor.offset) return []
  const data = readBytes(file, cursor.offset, Math.min(size - cursor.offset, blockSize))
  cursor.offset += data.length
  cursor.end = Buffer.from(data.subarray(-48))
  const bytes = cursor.fragment.length ? Buffer.concat([cursor.fragment, data]) : data
  const entries = []
  const timestamp = stat.mtime.toISOString()
  let start = 0
  for (let end = bytes.indexOf(10); end !== -1; end = bytes.indexOf(10, start)) {
    if (!cursor.skip) {
      const entry = parseLogLine(bytes.toString('utf8', start, end), service, timestamp)
      if (entry) entries.push(entry)
    }
    cursor.skip = false
    start = end + 1
  }
  if (bytes.length - start > blockSize) cursor.skip = true
  cursor.fragment = cursor.skip ? Buffer.alloc(0) : Buffer.from(bytes.subarray(start))
  return entries
}

export function createLogReader(store, { service, level, requestId, limit = 100 } = {}) {
  const services = service ? logServices.filter(name => name === service) : logServices
  const severity = level ? normalizeLevel(level) : null
  const cursors = new Map(services.map(name => [name, {}]))
  let initial = true
  return () => {
    const entries = []
    for (const [name, cursor] of cursors) {
      let file
      try {
        file = openSync(store.logPath(name), 'r')
        for (const entry of readBlock(file, name, cursor, initial)) {
          if (severity && entry.level !== severity) continue
          if (requestId && entry.requestId !== requestId && !entry.message.includes(requestId)) continue
          entries.push(entry)
        }
      } catch (error) {
        if (error.code === 'ENOENT') cursor.identity = undefined
        else if (!['EBUSY', 'EACCES', 'EPERM'].includes(error.code)) throw error
      } finally {
        if (file !== undefined) closeSync(file)
      }
    }
    entries.sort((first, second) => first.time.localeCompare(second.time))
    if (!initial) return entries
    initial = false
    return entries.slice(-limit)
  }
}
