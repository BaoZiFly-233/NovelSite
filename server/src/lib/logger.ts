import { config } from '../config.ts'

type Level = 'debug' | 'info' | 'warn' | 'error'
const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }
const threshold = order[(process.env.LOG_LEVEL as Level) ?? (config.env === 'production' ? 'warn' : 'debug')] ?? 30

function emit(level: Level, message: string, extra?: Record<string, unknown>): void {
  if (order[level] < threshold) return
  const line = {
    level,
    time: new Date().toISOString(),
    message,
    ...extra,
  }
  const text = config.env === 'production' ? JSON.stringify(line) : `[${line.time}] ${level.toUpperCase()} ${message}${extra ? ` ${JSON.stringify(extra)}` : ''}`
  if (level === 'error') console.error(text)
  else if (level === 'warn') console.warn(text)
  else console.log(text)
}

export const logger = {
  debug: (message: string, extra?: Record<string, unknown>) => emit('debug', message, extra),
  info: (message: string, extra?: Record<string, unknown>) => emit('info', message, extra),
  warn: (message: string, extra?: Record<string, unknown>) => emit('warn', message, extra),
  error: (message: string, extra?: Record<string, unknown>) => emit('error', message, extra),
}
