import { createContext, useContext, useMemo, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { useContentSnapshot } from '@/lib/content-context'
import type { User } from '@/types'

export const ROLE_LABEL: Record<User['role'], string> = {
  reader: '读者',
  author: '认证作者',
  admin: '管理员',
}

export const InitialUser = createContext<User | null>(null)
const subscribeHydration = () => () => {}

interface UserState {
  users: Record<string, User>
  currentUserId: string | null
  upsertApiUser: (user: User) => void
  logout: () => void
  adjust: (userId: string, patch: Pick<Partial<User>, 'followers' | 'following'>) => void
}

// 身份和权限只接受当前会话的服务端响应，不从公开资料或持久化缓存恢复。
export const useUserService = create<UserState>((set) => ({
  users: {},
  currentUserId: null,
  upsertApiUser: (user) => set({ users: { [user.id]: user }, currentUserId: user.id }),
  logout: () => set({ users: {}, currentUserId: null }),
  adjust: (userId, patch) => set((s) => {
    const cur = s.users[userId]
    return cur ? { users: { ...s.users, [userId]: { ...cur, ...patch } } } : s
  }),
}))

/** 读取用户 */
export function useUser(id: string | undefined | null): User | undefined {
  const snap = useContentSnapshot()
  const users = useUserService((s) => s.users)
  return id ? (snap?.users?.[id] ?? users[id]) : undefined
}

export function useCurrentUser(): User | null {
  const initial = useContext(InitialUser)
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false)
  const current = useUserService((s) => s.currentUserId ? s.users[s.currentUserId] ?? null : null)
  return hydrated ? current : initial
}

/** 批量读取用户（列表场景） */
export function useUsers(): Record<string, User> {
  const snap = useContentSnapshot()
  const users = useUserService((s) => s.users)
  return useMemo(() => (snap?.users ? { ...users, ...snap.users } : users), [users, snap])
}
