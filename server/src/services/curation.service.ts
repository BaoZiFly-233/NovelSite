import type { CategorySetting, Curation, ListPick, StandardEdition, TagSetting } from '../../../shared/contracts/curation.ts'
import { all, get, getMeta, run, setMeta, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { cache } from '../lib/cache.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { requireDuty } from './staff.service.ts'

const revisionKey = 'catalog.revision'
const revision = () => Number(getMeta(revisionKey) ?? 0)
const invalid = (message: string) => new HttpError(400, message, 'INVALID_CURATION')

export function categorySettings(): CategorySetting[] {
  const rows = all<{ id: string; parent: string | null; position: number; enabled: number; count: number }>(`WITH counts AS (
    SELECT category AS id, COUNT(*) AS n FROM books WHERE visibility='public' GROUP BY category)
    SELECT c.id,c.parent_id AS parent,c.position,c.enabled,COALESCE(counts.n,0) AS count FROM categories c LEFT JOIN counts ON counts.id=c.id
    UNION ALL SELECT id,NULL,100,1,n FROM counts WHERE id NOT IN (SELECT id FROM categories) ORDER BY position,id`)
  const children = new Map<string, CategorySetting[]>()
  const parents: CategorySetting[] = []
  for (const row of rows) {
    const item = { ...row, parent: row.parent ?? undefined, enabled: !!row.enabled }
    if (!row.parent) parents.push(item)
    else {
      const items = children.get(row.parent) ?? []
      items.push(item)
      children.set(row.parent, items)
    }
  }
  return parents.flatMap(parent => {
    const items = children.get(parent.id) ?? []
    return [{ ...parent, count: items.reduce((total, item) => total + item.count, parent.count) }, ...items]
  })
}

export function acceptsCategory(value: unknown) {
  return typeof value === 'string' && !!get(`SELECT 1 WHERE EXISTS(SELECT 1 FROM categories c LEFT JOIN categories p ON p.id=c.parent_id
    WHERE c.id=? AND c.enabled=1 AND COALESCE(p.enabled,1)=1 AND NOT EXISTS(SELECT 1 FROM categories WHERE parent_id=c.id))
    OR (NOT EXISTS(SELECT 1 FROM categories WHERE id=?) AND EXISTS(SELECT 1 FROM books WHERE category=? AND visibility='public'))`, value,value,value)
}

export function tagCounts(limit = 120): TagSetting[] {
  const rows = all<{ tag: string; count: number; groupName: string; aliases: string }>(`SELECT t.tag,COUNT(*) AS count,COALESCE(g.group_name,'') AS groupName,
    (SELECT json_group_array(alias ORDER BY alias) FROM tag_aliases WHERE tag=t.tag) AS aliases
    FROM catalog_tags t JOIN books b ON b.id=t.book_id LEFT JOIN tag_groups g ON g.tag=t.tag
    WHERE b.visibility='public' AND t.tag!='' GROUP BY t.tag ORDER BY count DESC,t.tag LIMIT ?`, limit)
  return rows.map(row => ({ ...row, aliases: JSON.parse(row.aliases) as string[] }))
}

export function editions(): StandardEdition[] {
  return all('SELECT version,content,published_at AS publishedAt FROM standard_editions ORDER BY id DESC LIMIT 50')
}

export function featuredLists(): ListPick[] {
  return all(`SELECT l.id,l.title,f.reason,f.position FROM featured_lists f JOIN booklists l ON l.id=f.list_id
    WHERE l.status='visible' AND EXISTS(SELECT 1 FROM booklist_items i JOIN books b ON i.book_id=b.id
      WHERE i.list_id=l.id AND b.visibility='public') ORDER BY f.position,l.id LIMIT 6`)
}

export function curation(actor: AuthUser): Curation {
  requireDuty(actor, 'operations')
  const tags = tagCounts(500)
  const known = new Set(tags.map(item => item.tag))
  for (const row of all<{ tag: string; groupName: string; aliases: string }>(`SELECT tag,group_name AS groupName,
    (SELECT json_group_array(alias) FROM tag_aliases WHERE tag=g.tag) AS aliases FROM tag_groups g ORDER BY tag`)) {
    if (!known.has(row.tag)) tags.push({ tag: row.tag, groupName: row.groupName, count: 0, aliases: JSON.parse(row.aliases) })
  }
  const selections = all<ListPick>(`SELECT l.id,l.title,f.reason,f.position FROM featured_lists f JOIN booklists l ON l.id=f.list_id ORDER BY f.position,l.id`)
  return { revision: revision(), categories: categorySettings(), tags, editions: editions(), selections }
}

function name(value: unknown, length = 20) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > length || /[\p{Cc}\p{Cf}]/u.test(value)) throw invalid('请核对名称和长度')
  return value.trim()
}

function position(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 9999) throw invalid('排序必须为 0 至 9999 的整数')
  return value
}

function category(input: Record<string, unknown>) {
  const id = name(input.id)
  const parent = input.parent === '' || input.parent == null ? null : name(input.parent)
  if (id === '全部' || parent === id || typeof input.enabled !== 'boolean') throw invalid('请核对分类名称和状态')
  if (parent && (!get('SELECT 1 FROM categories WHERE id=? AND parent_id IS NULL', parent) || get('SELECT 1 FROM categories WHERE parent_id=?', id))) {
    throw invalid('只支持两级分类，请先保存主分类或迁移子分类')
  }
  run(`INSERT INTO categories(id,parent_id,position,enabled) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    parent_id=excluded.parent_id,position=excluded.position,enabled=excluded.enabled`, id,parent,position(input.position),Number(input.enabled))
  return id
}

function tag(input: Record<string, unknown>) {
  const id = name(input.tag)
  const group = input.groupName ? name(input.groupName) : ''
  if (get('SELECT 1 FROM tag_aliases WHERE alias=?', id)) throw invalid('主标签不能是其他标签的别名')
  if (!Array.isArray(input.aliases) || input.aliases.length > 40) throw invalid('每个标签最多 40 个别名')
  const aliases = new Set(input.aliases.map(value => name(value)))
  run('DELETE FROM tag_aliases WHERE tag=?', id)
  for (const alias of aliases) {
    if (alias === id || alias.startsWith('提示·') !== id.startsWith('提示·') || get('SELECT 1 FROM tag_aliases WHERE alias=? OR tag=?', alias, alias)) {
      throw invalid('别名不能重复归属或跨越内容提示分组')
    }
    run('INSERT INTO tag_aliases(alias,tag) VALUES(?,?)', alias, id)
  }
  run('INSERT INTO tag_groups(tag,group_name) VALUES(?,?) ON CONFLICT(tag) DO UPDATE SET group_name=excluded.group_name', id,group)
  return id
}

export function updateCuration(actor: AuthUser, input: Record<string, unknown>, ip: string) {
  requireDuty(actor, 'operations')
  const result = transaction(() => {
    const previous = revision()
    if (previous !== input.revision) throw new HttpError(409, '运营配置已变化，请刷新后重试', 'CURATION_CHANGED')
    let id: string
    if (input.kind === 'category') id = category(input)
    else if (input.kind === 'tag') id = tag(input)
    else if (input.kind === 'standard') {
      id = name(input.version)
      if (typeof input.content !== 'string' || !input.content.trim() || input.content.length > 10000) throw invalid('请填写 1 至 10000 字公约正文')
      if (get('SELECT 1 FROM standard_editions WHERE version=?', id)) throw invalid('该公约版本已发布，请使用新版本号')
      run('INSERT INTO standard_editions(version,content,published_at,publisher_id) VALUES(?,?,?,?)', id,input.content.trim(),nowIso(),actor.id)
    } else if (input.kind === 'list') {
      id = name(input.id, 100)
      if (input.remove === true) run('DELETE FROM featured_lists WHERE list_id=?', id)
      else {
        if (!get(`SELECT 1 FROM booklists l JOIN booklist_items i ON i.list_id=l.id JOIN books b ON b.id=i.book_id
          WHERE l.id=? AND l.status='visible' AND b.visibility='public'`, id)) throw invalid('仅能精选包含公开作品的可见书单')
        if (get('SELECT 1 FROM featured_lists WHERE list_id!=? LIMIT 1 OFFSET 5', id)) throw invalid('最多展示六个精选书单，请先移除一项')
        run(`INSERT INTO featured_lists(list_id,position,reason) VALUES(?,?,?) ON CONFLICT(list_id)
          DO UPDATE SET position=excluded.position,reason=excluded.reason`, id,position(input.position),name(input.reason, 160))
      }
    } else throw invalid('未知的运营操作')
    setMeta(revisionKey, String(previous + 1))
    audit({ actorId: actor.id, action: 'admin.curation.' + input.kind, targetType: input.kind, targetId: id, detail: { revision: previous + 1 }, ip })
    return curation(actor)
  })
  for (const prefix of ['home:', 'book:', 'categories:', 'rankings:', 'seo:', 'chapter:', 'site:']) cache.invalidate(prefix, 'curation')
  return result
}
