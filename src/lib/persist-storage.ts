import { createJSONStorage } from 'zustand/middleware'

/**
 * SSR 安全的 persist 存储。
 * 服务端没有 localStorage 时退回进程内 Map，保证 store 初始化不报错；
 * 客户端仍使用 localStorage。配合 skipHydration，避免首屏 hydration 不一致。
 */
const memory = new Map<string, string>()

function memoryStorage(): Storage {
  return {
    get length() {
      return memory.size
    },
    clear: () => memory.clear(),
    getItem: (key) => memory.get(key) ?? null,
    key: (index) => [...memory.keys()][index] ?? null,
    removeItem: (key) => {
      memory.delete(key)
    },
    setItem: (key, value) => {
      memory.set(key, value)
    },
  }
}

function safeStorage(): Storage {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return memoryStorage()
}

/** 所有 zustand persist store 共用；客户端由 HydrateStores 统一 rehydrate。 */
export const persistStorage = createJSONStorage(safeStorage)
