const API_URL = (process.env.API_URL ?? process.env.PUBLIC_API_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '')

export async function apiGet<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const json = (await res.json()) as { data?: T }
    return json.data ?? null
  } catch {
    return null
  }
}
