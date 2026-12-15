const HTTP_STATUS = {
  CONFIG_INVALID: 400,
  INVALID_ACTION: 400,
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  UNSUPPORTED_MEDIA: 415,
  LOCKED: 409,
  PORT_IN_USE: 409,
  SNAPSHOT_NOT_FOUND: 409,
  SNAPSHOT_INVALID: 422,
  SNAPSHOT_EXISTS: 409,
  SERVICE_NOT_RUNNING: 409,
  SERVICE_RUNNING: 409,
  NOT_FOUND: 404,
  SYNC_FAILED: 502,
  SERVICE_FAILED: 500,
  INTERNAL_ERROR: 500,
}

export class HfError extends Error {
  constructor(code, message, options = {}) {
    super(message)
    this.name = 'HfError'
    this.code = code
    this.recovery = options.recovery
    this.exitCode = options.exitCode ?? 2
    this.httpStatus = options.httpStatus ?? HTTP_STATUS[code] ?? 500
    this.details = options.details
  }

  toJSON() {
    const recovery = this.recovery
      ? (typeof this.recovery === 'string' ? { command: this.recovery } : this.recovery)
      : undefined
    return {
      status: 'error',
      code: this.code,
      message: this.message,
      ...(recovery ? { recovery } : {}),
      ...(this.details === undefined ? {} : { details: this.details }),
    }
  }
}

export function toHfError(error) {
  if (error instanceof HfError) return error
  const message = error instanceof Error ? error.message : String(error)
  return new HfError('INTERNAL_ERROR', message, { exitCode: 3 })
}

export const EXIT = { OK: 0, CONFIG: 2, SERVICE: 3, LOCKED: 4 }
