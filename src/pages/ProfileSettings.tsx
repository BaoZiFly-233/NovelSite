import { useState } from 'react'
import { useRevalidator } from 'react-router'
import { toast } from 'sonner'
import { ImageUpload } from '@/components/common/ImageUpload'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { apiUpdateProfile, getApiToken } from '@/lib/api'
import { useUserService } from '@/services/user.service'
import type { User } from '@/types'
import { nameError } from '../../shared/contracts/account-rules.ts'
import { AccountSecurity } from './AccountSecurity'
import { TiebaVerification } from './TiebaVerification'

type ProfileDraft = Pick<User, 'name' | 'bio' | 'location' | 'avatarUrl'>

export default function ProfileSettings({ me, draft, onChange }: {
  me: User
  draft: ProfileDraft
  onChange: (draft: ProfileDraft) => void
}) {
  const { name, bio = '', location = '', avatarUrl = '' } = draft
  const revalidator = useRevalidator()
  const [saving, setSaving] = useState(false)
  const saveProfile = async () => {
    if (!me || saving) return
    const session = getApiToken()
    const invalid = name !== me.name && nameError(name)
    if (invalid) {
      toast.error(invalid)
      document.getElementById('s-name')?.focus()
      return
    }
    setSaving(true)
    const patch = {
      name: name.trim(),
      bio: bio.trim(),
      location: location.trim(),
      avatarUrl: avatarUrl || null,
    }
    try {
      const updated = await apiUpdateProfile(patch)
      if (session !== getApiToken()) return
      if (updated?.id !== me.id) throw new Error('未收到账号资料更新确认')
      useUserService.getState().upsertApiUser(updated)
      void revalidator.revalidate()
      toast.success('资料已保存')
    } catch (err) {
      if (session !== getApiToken()) return
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      if (session === getApiToken()) setSaving(false)
    }
  }

  return <>
    <div className="grid gap-6 md:grid-cols-[148px_minmax(0,1fr)]">
      <div className="md:border-e md:border-border/60 md:pe-6">
        <ImageUpload value={avatarUrl} onChange={url => onChange({ ...draft, avatarUrl: url })} shape="avatar" label="头像" hint="" disabled={saving} />
      </div>
      <div data-reveal-list="option" className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="s-name">昵称</Label>
          <Input id="s-name" value={name} onChange={event => onChange({ ...draft, name: event.target.value })} autoComplete="nickname" placeholder="2–40 个字符，可重名" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="s-bio">签名</Label>
          <Textarea id="s-bio" value={bio} onChange={event => onChange({ ...draft, bio: event.target.value })} rows={3} maxLength={80} placeholder="一句话介绍自己" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="s-loc">所在地</Label>
          <Input id="s-loc" value={location} onChange={event => onChange({ ...draft, location: event.target.value })} maxLength={16} />
        </div>
        <Button disabled={saving} onClick={saveProfile}>{saving ? '正在保存…' : '保存资料'}</Button>
      </div>
    </div>
    <AccountSecurity key={me.id} user={me} />
    <TiebaVerification key={'tieba-' + me.id} />
  </>
}
