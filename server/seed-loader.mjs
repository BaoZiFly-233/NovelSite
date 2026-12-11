/**
 * 让 Node 直接运行前端 src/data 里的种子数据。
 * 前端数据使用 `@/` 别名，这里用 Node 原生 registerHooks 解析到 src/。
 */
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cn') {
      return {
        url: pathToFileURL(path.join(root, 'server', 'src', 'seed', 'cn-stub.ts')).href,
        shortCircuit: true,
      }
    }
    if (specifier.startsWith('@/')) {
      let candidate = path.join(root, 'src', specifier.slice(2))
      if (!path.extname(candidate)) {
        for (const ext of ['.ts', '.tsx', '.js', '.json']) {
          if (existsSync(candidate + ext)) {
            candidate += ext
            break
          }
        }
      }
      return nextResolve(pathToFileURL(candidate).href, context)
    }
    return nextResolve(specifier, context)
  },
})
