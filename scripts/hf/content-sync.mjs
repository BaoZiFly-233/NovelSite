import { createHash, randomUUID } from 'node:crypto'
import { SNAPSHOT_ORIGIN } from './constants.mjs'

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function publicWork(database, id) {
  const book = database.prepare(`SELECT id, title, author, author_id, category, status, word_count, chapters_count,
    format, page_count, synopsis, cover_url, visibility FROM books WHERE id = ?`).get(id)
  if (!book) return null
  const tags = database.prepare('SELECT tag FROM book_tags WHERE book_id = ? ORDER BY tag').all(id)
  const guide = database.prepare(`SELECT book_id, route, source, heroine_count, pace, relations, checked
    FROM reading_guides WHERE book_id = ?`).get(id)
  const cast = database.prepare(`SELECT id, book_id, name, traits, chapter_id FROM guide_characters WHERE book_id = ? ORDER BY id`).all(id)
  const paragraphs = database.prepare('SELECT content FROM paragraphs WHERE chapter_id = ? ORDER BY para_index')
  const chapters = database.prepare(`SELECT c.id, c.book_id, c.chapter_index, c.title, c.volume, c.page_count, c.word_count,
    c.status, c.is_demo, a.pictures FROM chapters c LEFT JOIN chapter_art a ON c.id = a.chapter_id
    WHERE c.book_id = ? ORDER BY c.chapter_index`).all(id).map(({ pictures, ...row }) => {
    const lines = paragraphs.all(row.id).map(line => line.content)
    return { row, pictures, digest: digest([row, pictures, lines]) }
  })
  return { book, tags, guide, cast, chapters, digest: digest([book, tags, guide, cast, chapters.map(chapter => chapter.digest)]) }
}

function conflictReason(source, target, incoming, local, previous, author, existing) {
  const { book, chapters, cast } = incoming
  if (!author || author.handle !== 'hf_' + book.author_id.slice(0, 12) || author.name !== book.author ||
    chapters.some(chapter => chapter.row.status !== 'published')) return 'invalid_source'
  if (existing) {
    if (existing.handle !== author.handle || !existing.external || (!local && !previous.author)) return 'author_conflict'
    if (previous.author && previous.author !== digest([existing.name, existing.bio])) return 'author_modified'
    if (!previous.author && (existing.name !== author.name || existing.bio !== author.bio)) return 'author_conflict'
  } else if (previous.author || target.prepare('SELECT 1 FROM users WHERE handle = ? COLLATE NOCASE OR name = ? COLLATE NOCASE').get(author.handle, author.handle)) {
    return 'author_conflict'
  }
  if (!local && previous.book) return 'removed_locally'
  if (local) {
    if (local.book.author_id !== book.author_id) return 'owner_changed'
    if (local.digest !== (previous.book ?? incoming.digest)) return previous.book ? 'local_changes' : 'unmapped_book'
    const current = new Set(chapters.map(chapter => chapter.row.id))
    if (local.chapters.some(chapter => !current.has(chapter.row.id))) return 'chapters_missing'
    const characters = new Set(cast.map(character => character.id))
    if ((local.guide && !incoming.guide) || local.cast.some(character => !characters.has(character.id))) return 'guide_missing'
    if (previous.book && previous.book !== incoming.digest) {
      const lastUpdated = database => database.prepare('SELECT updated_at FROM books WHERE id = ?').get(book.id).updated_at
      if (lastUpdated(source) < lastUpdated(target)) return 'older_source'
    }
  }
  const otherChapter = target.prepare('SELECT 1 FROM chapters WHERE id = ? AND book_id <> ?')
  if (chapters.some(chapter => otherChapter.get(chapter.row.id, book.id))) return 'chapter_conflict'
  const otherCharacter = target.prepare('SELECT 1 FROM guide_characters WHERE id = ? AND book_id <> ?')
  if (cast.some(character => otherCharacter.get(character.id, book.id))) return 'character_conflict'
}

function writeRow(database, table, key, row) {
  const columns = Object.keys(row)
  const setters = columns.filter(column => column !== key).map(column => `${column} = excluded.${column}`)
  database.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})
    ON CONFLICT(${key}) DO UPDATE SET ${setters.join(',')}`).run(...Object.values(row))
}

function storeWork(source, target, incoming, local, author, existing, relocate) {
  const { book, tags, guide, cast, chapters } = incoming
  const now = new Date().toISOString()
  const mapping = target.prepare(`INSERT INTO content_sources(origin,kind,source_id,local_id,digest,synced_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(origin,kind,source_id) DO UPDATE SET digest=excluded.digest,synced_at=excluded.synced_at
    WHERE content_sources.digest <> excluded.digest`)
  const track = (kind, id, hash) => mapping.run(SNAPSHOT_ORIGIN, kind, id, id, hash, now)
  if (!existing) {
    target.prepare(`INSERT INTO users(id,name,handle,bio,role,joined_at,created_at,updated_at)
      VALUES(?,?,?,?,'author',?,?,?)`).run(author.id, author.name, author.handle, author.bio, author.joined_at, author.joined_at, now)
  } else if (existing.name !== author.name || existing.bio !== author.bio) {
    target.prepare('UPDATE users SET name=?,bio=?,updated_at=? WHERE id=?').run(author.name, author.bio, now, author.id)
  }
  track('author', author.id, digest([author.name, author.bio]))
  if (local?.digest !== incoming.digest) {
    const dates = source.prepare('SELECT created_at, updated_at FROM books WHERE id = ?').get(book.id)
    if (local) dates.created_at = target.prepare('SELECT created_at FROM books WHERE id = ?').get(book.id).created_at
    writeRow(target, 'books', 'id', { ...book, ...dates })
    if (JSON.stringify(tags) !== JSON.stringify(local?.tags)) {
      target.prepare('DELETE FROM book_tags WHERE book_id=?').run(book.id)
      const tagInsert = target.prepare('INSERT INTO book_tags(book_id,tag) VALUES(?,?)')
      for (const { tag } of tags) tagInsert.run(book.id, tag)
    }
    const previous = new Map(local?.chapters.map(chapter => [chapter.row.id, chapter]))
    const changes = chapters.filter(chapter => previous.get(chapter.row.id)?.digest !== chapter.digest)
    const reserveIndex = target.prepare('UPDATE chapters SET chapter_index=-chapter_index-1 WHERE id=?')
    for (const { row } of changes) if (previous.has(row.id)) reserveIndex.run(row.id)
    const lines = database => database.prepare('SELECT content FROM paragraphs WHERE chapter_id=? ORDER BY para_index')
    const incomingLines = lines(source)
    const localLines = lines(target)
    const insertLine = target.prepare('INSERT INTO paragraphs(chapter_id,para_index,content) VALUES(?,?,?)')
    for (const { row, pictures } of changes) {
      const old = previous.get(row.id)
      const after = incomingLines.all(row.id).map(line => line.content)
      const times = source.prepare('SELECT published_at, updated_at FROM chapters WHERE id=?').get(row.id)
      if (old) {
        const prior = target.prepare('SELECT published_at, updated_at FROM chapters WHERE id=?').get(row.id)
        times.published_at = prior.published_at
        if (times.updated_at <= prior.updated_at) times.updated_at = new Date(Math.max(Date.now(), Date.parse(prior.updated_at) + 1)).toISOString()
        const before = localLines.all(row.id).map(line => line.content)
        target.prepare('INSERT INTO chapter_versions(id,chapter_id,title,content,updated_at,illustrations) VALUES(?,?,?,?,?,?)')
          .run(randomUUID(), row.id, old.row.title, before.join('\n'), prior.updated_at, old.pictures ?? '[]')
        relocate(row.id, before, after)
        target.prepare('DELETE FROM paragraphs WHERE chapter_id=?').run(row.id)
      }
      writeRow(target, 'chapters', 'id', { ...row, ...times })
      after.forEach((content, index) => insertLine.run(row.id, index, content))
      if (pictures) writeRow(target, 'chapter_art', 'chapter_id', { chapter_id: row.id, pictures })
      else if (old?.pictures) target.prepare('DELETE FROM chapter_art WHERE chapter_id=?').run(row.id)
    }
    if (guide) writeRow(target, 'reading_guides', 'book_id', guide)
    for (const character of cast) writeRow(target, 'guide_characters', 'id', character)
  }
  for (const chapter of chapters) track('chapter', chapter.row.id, chapter.digest)
  track('book', book.id, incoming.digest)
}

export function syncContent(source, target, { apply, relocate, includeMedia }) {
  const report = { inserted: 0, adopted: 0, updated: 0, unchanged: 0, conflicts: [] }
  const hasMappings = target.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='content_sources'").get()
  const tracked = hasMappings ? target.prepare('SELECT digest FROM content_sources WHERE origin=? AND kind=? AND source_id=?') : null
  const seen = new Set()
  const plannedAuthors = new Map()
  for (const { id } of source.prepare('SELECT id FROM books ORDER BY id').all()) {
    seen.add(id)
    const incoming = publicWork(source, id)
    const local = publicWork(target, id)
    const authorId = incoming.book.author_id
    const author = source.prepare("SELECT id,name,bio,handle,joined_at FROM users WHERE id=? AND role='author' AND status='active'").get(authorId)
    const planned = plannedAuthors.get(authorId)
    const existing = planned ?? target.prepare(`SELECT name,handle,bio,(password_hash IS NULL AND password_salt IS NULL AND email IS NULL
      AND status='active' AND role='author') AS external FROM users WHERE id=?`).get(authorId)
    const previous = { book: tracked?.get(SNAPSHOT_ORIGIN, 'book', id)?.digest, author: planned ? digest([planned.name, planned.bio]) : tracked?.get(SNAPSHOT_ORIGIN, 'author', authorId)?.digest }
    const reason = conflictReason(source, target, incoming, local, previous, author, existing)
    if (reason) {
      report.conflicts.push({ id, reason })
      continue
    }
    if (incoming.book.cover_url) includeMedia(incoming.book.cover_url, true)
    for (const chapter of incoming.chapters) {
      if (chapter.pictures) for (const picture of JSON.parse(chapter.pictures)) includeMedia(picture.url, false)
    }
    const action = !local ? 'inserted' : !previous.book ? 'adopted' : local.digest !== incoming.digest ||
      existing.name !== author.name || existing.bio !== author.bio ? 'updated' : 'unchanged'
    report[action]++
    plannedAuthors.set(authorId, { ...author, external: true })
    if (apply && action !== 'unchanged') storeWork(source, target, incoming, local, author, existing, relocate)
  }
  if (hasMappings) {
    for (const { source_id: id } of target.prepare("SELECT source_id FROM content_sources WHERE origin=? AND kind='book'").all(SNAPSHOT_ORIGIN)) {
      if (!seen.has(id)) report.conflicts.push({ id, reason: 'missing_from_source' })
    }
  }
  return report
}
