/** 后端内部使用的实体 / 会话类型 */
export type Role = 'reader' | 'author' | 'admin'

// Retired roles in older databases have no privileges beyond reading.
export function accountRole(value: unknown): Role {
  return value === 'author' || value === 'admin' ? value : 'reader'
}

export interface AuthUser {
  id: string
  name: string
  handle: string
  email: string | null
  role: Role
  hue: number
  avatarUrl: string | null
  bio: string
  badges: string[]
  followers: number
  following: number
  location: string | null
  joinedAt: string
  exp: number
  status: string
}

export interface SessionInfo {
  id: string
  userId: string
  expiresAt: string
  createdAt: string
  lastUsedAt: string
}

export interface BookRow {
  id: string
  title: string
  author: string
  author_id: string
  category: string
  status: string
  word_count: number
  chapters_count: number
  format: import('../../shared/contracts/reader.ts').WorkFormat
  page_count: number
  views: number
  rating: number
  rating_count: number
  votes: number
  likes: number
  followers: number
  synopsis: string
  hue: number
  updated_at: string
  created_at: string
  featured: string | null
  hot: number
  trend: number
  tagline: string | null
  cover_url: string | null
  hero: string | null
  place: string | null
  item: string | null
  visibility: string
}

export interface ChapterRow {
  id: string
  book_id: string
  chapter_index: number
  page_count: number
  title: string
  volume: string
  word_count: number
  published_at: string
  updated_at: string
  is_demo: number
  status: string
  views: number
  hot: string | null
}

export interface CommentRow {
  id: string
  target_type: string
  target_id: string
  author_id: string
  content: string
  created_at: string
  updated_at: string
  likes: number
  reply_to_id: string | null
  reply_to_user_id: string | null
  book_id: string | null
  chapter_id: string | null
  para_index: number | null
  status: string
  deleted_at: string | null
}

export interface DbUserRow {
  id: string
  name: string
  handle: string
  email: string | null
  password_hash: string | null
  password_salt: string | null
  hue: number
  avatar_url: string | null
  bio: string
  role: string
  badges: string
  followers_count: number
  following_count: number
  location: string | null
  joined_at: string
  exp: number
  status: string
  created_at: string
  updated_at: string
}
