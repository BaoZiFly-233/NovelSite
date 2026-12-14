import Uppy from '@uppy/core'
import XHRUpload from '@uppy/xhr-upload'
import { apiUrl, getApiToken, setApiToken } from './api'

export function commentUploads(session: string) {
  const queue = new Uppy({ autoProceed: true, restrictions: { maxFileSize: 4 * 1024 * 1024, allowedFileTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] } })
  queue.use(XHRUpload, {
    endpoint: apiUrl('/api/v1/uploads'), fieldName: 'file', allowedMetaFields: false, limit: 2,
    withCredentials: true, timeout: 60_000, shouldRetry: () => false,
    headers: { 'x-session-mode': 'cookie', 'x-session-id': session },
    onBeforeRequest() {
      if (session !== getApiToken()) throw new Error('登录账号已更改')
    },
    onAfterResponse(xhr) {
      if (xhr.status === 401 && getApiToken() === session) setApiToken(null)
    },
  })
  const tasks = new Map<string, { progress: (percent: number) => void; resolve: (url: string) => void; reject: (error: Error) => void }>()
  queue.on('upload-progress', (file, progress) => {
    if (file && progress.bytesTotal) tasks.get(file.id)?.progress(Math.min(99, Math.round(progress.bytesUploaded * 100 / progress.bytesTotal)))
  })
  queue.on('upload-success', (file, response) => {
    if (!file) return
    const task = tasks.get(file.id)
    const url = (response.body?.data as { url?: string } | undefined)?.url
    if (typeof url === 'string' && url && session === getApiToken()) task?.resolve(url)
    else task?.reject(new Error('上传结果无效，请重试'))
  })
  queue.on('upload-error', (file, error, response) => {
    const message = (response?.body?.error as { message?: string } | undefined)?.message
    if (file) tasks.get(file.id)?.reject(new Error(message || error.message || '上传失败'))
  })
  return {
    async upload(file: File, signal: AbortSignal, progress: (percent: number) => void) {
      signal.throwIfAborted()
      const id = queue.addFile({ name: `${crypto.randomUUID()}-${file.name}`, data: file, type: file.type })
      const cancel = () => tasks.get(id)?.reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
      try {
        return await new Promise<string>((resolve, reject) => tasks.set(id, { progress, resolve, reject }))
      } finally {
        signal.removeEventListener('abort', cancel)
        tasks.delete(id)
        if (queue.getFile(id)) queue.removeFile(id)
      }
    },
    destroy() { queue.destroy() },
  }
}
