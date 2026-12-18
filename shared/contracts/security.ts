export interface DeviceTrust { id: string; agent: string; expiresAt: number }
export interface SecurityInfo {
  available: boolean
  enabled: boolean
  remaining: number
  trusted: DeviceTrust[]
}
export interface SessionInfo {
  id: string
  current: boolean
  userAgent: string | null
  ip: string | null
  lastUsedAt: string
  expiresAt: string
}
export interface FactorResult extends SecurityInfo {
  setup?: { uri: string; secret: string }
  codes?: string[]
}

export interface ClosureRequest {
  id: string
  works: 'keep' | 'unlist'
  status: 'pending' | 'withdrawn' | 'approved' | 'rejected'
  createdAt: string
  reviewedAt: string | null
  note: string
}
export interface ClosureQueueItem extends ClosureRequest { name: string; handle: string; books: number }
