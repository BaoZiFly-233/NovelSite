import { apiUrl, getApiToken, setApiToken } from './api'

interface Task {
  file: File
  signal: AbortSignal
  progress: (percent: number) => void
  resolve: (url: string) => void
  reject: (error: Error) => void
  xhr?: XMLHttpRequest
  abort?: () => void
  done?: boolean
}

/** 轻量上传器：multipart、双并发、进度、取消、超时与 401 处理，替代大型 Uppy 依赖。 */
export function commentUploads(session: string) {
  const queue: Task[] = []
  const active = new Set<Task>()
  let destroyed = false

  const finish = (task: Task, error?: Error, url?: string) => {
    if (task.done) return
    task.done = true
    active.delete(task)
    if (task.abort) task.signal.removeEventListener('abort', task.abort)
    if (error) task.reject(error)
    else task.resolve(url!)
    pump()
  }

  const start = (task: Task) => {
    active.add(task)
    const xhr = new XMLHttpRequest()
    task.xhr = xhr
    const abort = () => {
      xhr.abort()
      finish(task, task.signal.reason instanceof Error ? task.signal.reason : new Error('上传已取消'))
    }
    task.abort = abort
    task.signal.addEventListener('abort', abort, { once: true })
    if (task.signal.aborted) { abort(); return }
    xhr.open('POST', apiUrl('/api/v1/uploads'))
    xhr.withCredentials = true
    xhr.timeout = 60_000
    xhr.setRequestHeader('x-session-mode', 'cookie')
    xhr.setRequestHeader('x-session-id', session)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) task.progress(Math.min(99, Math.round(event.loaded * 100 / event.total)))
    }
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let message = '上传失败'
        let code: string | undefined
        try {
          const payload = JSON.parse(xhr.responseText) as { error?: { code?: string; message?: string } }
          if (payload.error?.message) message = payload.error.message
          code = payload.error?.code
        } catch { /* 保留默认错误 */ }
        if ((xhr.status === 401 || code === 'SESSION_CHANGED') && getApiToken() === session) setApiToken(null)
        finish(task, new Error(message))
        return
      }
      let url: string | undefined
      try {
        url = (JSON.parse(xhr.responseText) as { data?: { url?: string } }).data?.url
      } catch { /* 下方统一校验 */ }
      if (typeof url === 'string' && url && session === getApiToken()) finish(task, undefined, url)
      else finish(task, new Error(session !== getApiToken() ? '登录账号已更改' : '上传结果无效，请重试'))
    }
    xhr.onerror = () => finish(task, new Error('上传失败，请检查网络后重试'))
    xhr.ontimeout = () => finish(task, new Error('上传超时，请稍后重试'))
    xhr.onabort = () => finish(task, new Error('上传已取消'))
    const form = new FormData()
    form.append('file', task.file, `${crypto.randomUUID()}-${task.file.name}`)
    xhr.send(form)
  }

  function pump() {
    while (!destroyed && active.size < 2 && queue.length) {
      const task = queue.shift()!
      if (task.signal.aborted) {
        task.reject(task.signal.reason instanceof Error ? task.signal.reason : new Error('上传已取消'))
        continue
      }
      start(task)
    }
  }

  return {
    upload(file: File, signal: AbortSignal, progress: (percent: number) => void) {
      signal.throwIfAborted()
      return new Promise<string>((resolve, reject) => {
        const task: Task = { file, signal, progress, resolve, reject }
        queue.push(task)
        pump()
      })
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      for (const task of [...active]) task.abort?.()
      for (const task of queue) {
        if (task.done) continue
        task.done = true
        task.reject(new Error('上传已取消'))
      }
      active.clear()
      queue.length = 0
    },
  }
}
