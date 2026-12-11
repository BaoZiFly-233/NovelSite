import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { SEED_USERS } from '@/data/users'
import { useContentSnapshot } from '@/lib/content-context'
import { uid } from '@/lib/utils'
import type { User } from '@/types'
import { useLevelService } from './level.service'

/**
 * 用户服务（账号 + 资料）
 * ─ 演示环境没有后端：所有用户都在本地，登录 = 切换 currentUserId
 * ─ 接入真实后端时，把 login / register / updateProfile 换成接口调用即可
 */

export const ROLE_LABEL: Record<User['role'], string> = {
  reader: '读者',
  author: '作者',
  editor: '编辑志愿者',
  volunteer: '志愿者',
}

interface UserState {
  users: Record<string, User>
  currentUserId: string | null
  login: (userId: string) => void
  upsertApiUser: (user: User) => void
  loginByName: (name: string) => boolean
  register: (name: string) => User
  logout: () => void
  updateProfile: (patch: Partial<User>) => void
  adjust: (userId: string, patch: Partial<User>) => void
  reset: () => void
}

function seedMap(): Record<string, User> {
  const map: Record<string, User> = {}
  for (const u of SEED_USERS) map[u.id] = u
  return map
}

export const useUserService = create<UserState>()(
  persist(
    (set, get) => ({
      users: seedMap(),
      currentUserId: 'u_me',

      login: (userId) => {
        if (!get().users[userId]) return
        set({ currentUserId: userId })
      },

      upsertApiUser: (user) =>
        set((s) => ({
          users: { ...s.users, [user.id]: { ...(s.users[user.id] ?? {}), ...user } },
          currentUserId: user.id,
        })),

      loginByName: (name) => {
        const user = Object.values(get().users).find((u) => u.name === name.trim() || u.handle === name.trim())
        if (!user) return false
        set({ currentUserId: user.id })
        return true
      },

      register: (name) => {
        const id = uid('u')
        const hue = Math.floor(Math.random() * 360)
        const user: User = {
          id,
          name: name.trim() || '新书友',
          handle: id,
          hue,
          bio: '',
          role: 'reader',
          badges: ['新书友'],
          followers: 0,
          following: 0,
          joinedAt: new Date().toISOString(),
          exp: 0,
        }
        set((s) => ({ users: { ...s.users, [id]: user }, currentUserId: id }))
        return user
      },

      logout: () => set({ currentUserId: null }),

      updateProfile: (patch) => {
        const id = get().currentUserId
        if (!id) return
        set((s) => {
          const cur = s.users[id]
          if (!cur) return s
          return { users: { ...s.users, [id]: { ...cur, ...patch } } }
        })
      },

      adjust: (userId, patch) =>
        set((s) => {
          const cur = s.users[userId]
          if (!cur) return s
          return { users: { ...s.users, [userId]: { ...cur, ...patch } } }
        }),

      reset: () => set({ users: seedMap(), currentUserId: 'u_me' }),
    }),
    { name: 'zhiyuan-users', storage: persistStorage, skipHydration: true },
  ),
)

/** 读取用户（当前用户的 exp 以等级服务为准） */
export function useUser(id: string | undefined | null): User | undefined {
  const snap = useContentSnapshot()
  const users = useUserService((s) => s.users)
  const currentUserId = useUserService((s) => s.currentUserId)
  const exp = useLevelService((s) => s.exp)
  const user = id ? (snap?.users?.[id] ?? users[id]) : undefined
  return useMemo(() => {
    if (!user) return undefined
    return user.id === currentUserId ? { ...user, exp } : user
  }, [user, currentUserId, exp])
}

export function useCurrentUser(): User | null {
  const id = useUserService((s) => s.currentUserId)
  return useUser(id) ?? null
}

/** 批量读取用户（列表场景） */
export function useUsers(): Record<string, User> {
  const snap = useContentSnapshot()
  const users = useUserService((s) => s.users)
  return useMemo(() => (snap?.users ? { ...users, ...snap.users } : users), [users, snap])
}
