import { useCallback, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { feedbackPath, screenshotCount, screenshotLimit, screenshotTypes, siteCategories, subjectLimit } from '../../../shared/contracts/support'
import { apiRequest } from '@/lib/api'
import { useMounted } from '@/hooks/use-mounted'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useUIStore } from '@/services/ui.service'

function Screenshot({ file, remove }: { file: File; remove: () => void }) {
  const attach = useCallback((element: HTMLImageElement | null) => {
    if (!element) return
    const preview = URL.createObjectURL(file)
    element.src = preview
    return () => URL.revokeObjectURL(preview)
  }, [file])
  return <div className="relative w-24">
    <img ref={attach} alt={file.name} className="aspect-[4/3] w-full rounded-xl bg-muted object-contain" />
    <button type="button" aria-label={`移除 ${file.name}`} onClick={remove} className="absolute right-0 top-0 grid size-7 place-items-center rounded-full bg-black/70 text-white"><X size={16} /></button>
    <p className="mt-1 truncate text-xs text-muted-foreground">{file.name}</p>
  </div>
}

interface FeedbackFormProps {
  initialCategory: string
  origin: string
  signedIn: boolean
  onSubmitted: (id: string) => void
}

export function FeedbackForm({ initialCategory, origin, signedIn, onSubmitted }: FeedbackFormProps) {
  const chapter = initialCategory === 'chapter'
  const [category, setCategory] = useState(initialCategory)
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [includeDevice, setIncludeDevice] = useState(!chapter)
  const mounted = useMounted()
  const device = mounted && includeDevice ? { browser: navigator.userAgent.slice(0, 512), screen: `${window.screen.width} × ${window.screen.height}` } : null
  const [path, setPath] = useState(origin)
  const showLogin = useUIStore(state => state.setAuthOpen)

  function addFiles(selection: FileList | null) {
    const next = [...files, ...Array.from(selection ?? [])]
    if (next.length > screenshotCount) return toast.error('最多可附上 3 张截图')
    if (next.some(file => !file.size || !screenshotTypes.includes(file.type))) return toast.error('请选择 PNG、JPEG 或 WebP 图片')
    if (next.reduce((total, file) => total + file.size, 0) > screenshotLimit) return toast.error('截图总大小不能超过 3 MiB')
    setFiles(next)
  }

  return <form className="support-card support-form" onSubmit={async event => {
    event.preventDefault()
    if (busy) return
    if (!signedIn) return showLogin(true)
    const form = event.currentTarget
    const data = new FormData(form)
    if (!String(data.get('subject') ?? '').trim() || !String(data.get('content') ?? '').trim()) return toast.error('请填写标题和问题说明')
    data.set('category', category)
    if (chapter) data.set('origin', origin)
    if (includeDevice) {
      const sanitized = feedbackPath(path)
      if (!sanitized) return toast.error('请填写以 / 开头的站内页面路径')
      data.set('origin', sanitized)
      if (device) {
        data.set('browser', device.browser)
        data.set('screen', device.screen)
      }
    }
    for (const file of files) data.append('image', file)
    setBusy(true)
    try {
      const result = await apiRequest<{ id: string }>('support', 'POST', data)
      form.reset()
      setFiles([])
      onSubmitted(result.id)
      toast.success('反馈已提交')
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : '未确认提交，请先查看反馈记录') }
    finally { setBusy(false) }
  }}>
    <div>
      <h2 className="text-xl font-bold">{chapter ? '报告本章问题' : '提交网站问题'}</h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{chapter ? '请注明错字、缺图或排版问题所在的位置。本书作者和管理员可以查看这条反馈。' : '界面、加载、阅读和账号使用遇到问题，都可以在这里告诉我们。'}</p>
    </div>
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <div className="min-w-0">
          <label className="support-label" htmlFor="feedback-kind">问题类型</label>
          {chapter ? <Input id="feedback-kind" value="章节问题" readOnly /> :
            <Select value={category} onValueChange={setCategory} disabled={busy}>
              <SelectTrigger id="feedback-kind" className="w-full"><SelectValue>{siteCategories[category as keyof typeof siteCategories]}</SelectValue></SelectTrigger>
              <SelectContent className="support-categories">{Object.entries(siteCategories).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
            </Select>}
        </div>
        <div className="min-w-0">
          <label className="support-label" htmlFor="feedback-subject">简短标题</label>
          <Input id="feedback-subject" name="subject" required maxLength={subjectLimit} placeholder={chapter ? '例如：本章第三段出现错字' : '例如：手机阅读时下一章按钮没有响应'} />
        </div>
      </div>
      <div>
        <label className="support-label" htmlFor="feedback-content">问题说明</label>
        <Textarea id="feedback-content" name="content" required maxLength={2000} placeholder="当时在哪个页面，做了什么？实际发生了什么？你希望怎样显示？" />
      </div>
      <div>
        <label className="support-label" htmlFor="feedback-images">附上截图（选填）</label>
        <label className="support-upload">
          <input id="feedback-images" type="file" multiple accept={screenshotTypes.join(',')} className="sr-only" aria-describedby="screenshot-help" onChange={event => {
            addFiles(event.currentTarget.files)
            event.currentTarget.value = ''
          }} />
          <ImagePlus size={18} aria-hidden />选择截图<span className="text-xs text-muted-foreground">{files.length ? `已选 ${files.length} / 3 张` : '未选择文件'}</span>
        </label>
        <p id="screenshot-help" className="mt-2 text-xs leading-5 text-muted-foreground">最多 3 张，共 3 MiB。请先遮挡密码、验证码和其他个人信息。</p>
        {files.length > 0 && <div className="mt-3 flex flex-wrap gap-3">{files.map((file, index) => <Screenshot key={`${file.name}-${index}`} file={file} remove={() => setFiles(files.filter((_, position) => position !== index))} />)}</div>}
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="size-4 accent-primary" checked={includeDevice} onChange={event => setIncludeDevice(event.target.checked)} />
        附上页面与设备信息，帮助定位问题
      </label>
      {includeDevice && <div className="support-device">
        <label className="support-label" htmlFor="feedback-path">站内页面路径</label>
        <Input id="feedback-path" value={path} onChange={event => setPath(event.target.value)} onBlur={() => setPath(feedbackPath(path) || path)} maxLength={301} readOnly={chapter} placeholder="/browse" />
        {device && <p className="mt-2 [overflow-wrap:anywhere]">浏览器：{device.browser}<br />屏幕：{device.screen}</p>}
        <p className="mt-1 text-muted-foreground">不附带网址查询参数、Cookie 或阅读正文。{chapter && '章节反馈始终关联本章。'}</p>
      </div>}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" type={signedIn ? 'submit' : 'button'} onClick={signedIn ? undefined : () => showLogin(true)} disabled={busy}>{busy ? '提交中…' : signedIn ? '提交反馈' : '登录后反馈'}</Button>
        <p className="text-xs text-muted-foreground">{chapter ? '本书作者和管理员可查看问题与截图。' : '仅你和管理员可查看问题与截图。'}</p>
      </div>
    </fieldset>
  </form>
}
