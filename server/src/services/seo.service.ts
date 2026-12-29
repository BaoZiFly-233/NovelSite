import { all, count, get } from '../db/client.ts'
import { cache } from '../lib/cache.ts'
import { config } from '../config.ts'
import { escapeHtml, escapeXml, excerpt } from '../lib/utils.ts'
import type { BookRow, ChapterRow } from '../types.ts'
import { siteIdentity as SITE } from '../../../shared/contracts/site.ts'

/**
 * SEO 输出层。
 * - 给爬虫的完整 HTML（动态渲染）
 * - sitemap / robots / RSS / JSON Feed
 * - Open Graph 与 schema.org JSON-LD
 * - 动态 OG SVG（书籍）
 */

const STATIC_PAGES: Record<string, { title: string; desc: string; changefreq: string; priority: string }> = {
  '/': { title: `${SITE.name} · ${SITE.tagline}`, desc: SITE.desc, changefreq: 'daily', priority: '1.0' },
  '/browse': { title: `作品展览 · ${SITE.name}`, desc: '浏览全部原创作品：分类、状态、字数、标签筛选，找到下一本想读的书。', changefreq: 'daily', priority: '0.9' },
  '/ranking': { title: `排行榜 · ${SITE.name}`, desc: '人气、上升、新书、完本与推荐票榜单，看看据点在读什么。', changefreq: 'daily', priority: '0.8' },
  '/community': { title: `主题书单 · ${SITE.name}`, desc: '书友整理的原创小说主题书单。', changefreq: 'daily', priority: '0.8' },
}

export interface SeoMeta {
  path: string
  status: number
  title: string
  description: string
  canonical: string
  robots: string
  ogType: string
  image: string
  keywords: string[]
  jsonLd: Record<string, unknown>[]
  updatedAt?: string
}

export interface SeoPage {
  meta: SeoMeta
  body: string
}

function abs(path: string): string {
  return `${config.siteUrl}${path.startsWith('/') ? path : `/${path}`}`
}

function apiAbs(path: string): string {
  return `${config.apiUrl}${path.startsWith('/') ? path : `/${path}`}`
}

function norm(input: string): string {
  let path = input.split('?')[0]?.split('#')[0] ?? '/'
  path = path.startsWith('/') ? path : `/${path}`
  path = path.replace(/\/+$/, '') || '/'
  return path
}

function baseMeta(overrides: Partial<SeoMeta> & { path: string }): SeoMeta {
  const { path: rawPath, ...rest } = overrides
  const path = norm(rawPath)
  return {
    path,
    status: 200,
    title: SITE.name,
    description: SITE.desc,
    canonical: abs(path),
    robots: 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
    ogType: 'website',
    image: apiAbs('/og/site.png'),
    keywords: ['原创小说', '有男不玩', 'ML', '仙侠', '科幻', '悬疑', '书评', '段评'],
    jsonLd: [],
    ...rest,
  }
}

function breadcrumb(items: Array<{ name: string; path: string }>): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: abs(item.path),
    })),
  }
}

function bookJsonLd(book: BookRow): Record<string, unknown> {
  const author = get<{ name: string; id: string }>('SELECT name, id FROM users WHERE id = ?', book.author_id)
  const tags = all<{ tag: string }>('SELECT tag FROM book_tags WHERE book_id = ?', book.id).map((t) => t.tag)
  return {
    '@context': 'https://schema.org',
    '@type': 'Book',
    '@id': abs(`/book/${book.id}`),
    name: book.title,
    alternateName: book.tagline ?? undefined,
    description: book.synopsis,
    inLanguage: 'zh-CN',
    url: abs(`/book/${book.id}`),
    image: apiAbs(`/og/book/${book.id}.png`),
    genre: [book.category, ...tags],
    keywords: tags.join(','),
    author: author
      ? { '@type': 'Person', '@id': abs(`/u/${author.id}`), name: author.name, url: abs(`/u/${author.id}`) }
      : { '@type': 'Person', name: book.author },
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: Number(book.rating),
      ratingCount: Number(book.rating_count),
      bestRating: 10,
      worstRating: 0,
    },
    interactionStatistic: [
      { '@type': 'InteractionCounter', interactionType: 'https://schema.org/ReadAction', userInteractionCount: Number(book.views) },
      { '@type': 'InteractionCounter', interactionType: 'https://schema.org/LikeAction', userInteractionCount: Number(book.likes) },
    ],
    datePublished: book.created_at,
    dateModified: book.updated_at,
  }
}

function chapterJsonLd(chapter: ChapterRow, book: BookRow): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Chapter',
    '@id': abs(`/read/${book.id}/${chapter.id}`),
    name: chapter.title,
    headline: chapter.title,
    description: excerpt(paragraphText(chapter.id) || book.synopsis, 160),
    url: abs(`/read/${book.id}/${chapter.id}`),
    inLanguage: 'zh-CN',
    isPartOf: { '@type': 'Book', '@id': abs(`/book/${book.id}`), name: book.title },
    author: { '@type': 'Person', name: book.author, url: abs(`/u/${book.author_id}`) },
    datePublished: chapter.published_at,
    dateModified: chapter.updated_at,
    wordCount: Number(chapter.word_count),
    position: Number(chapter.chapter_index) + 1,
  }
}

function paragraphText(chapterId: string): string {
  return all<{ content: string }>('SELECT content FROM paragraphs WHERE chapter_id = ? ORDER BY para_index', chapterId)
    .map((p) => p.content)
    .join('\n')
}

function bookMeta(book: BookRow): SeoMeta {
  const tags = all<{ tag: string }>('SELECT tag FROM book_tags WHERE book_id = ?', book.id).map((t) => t.tag)
  const path = `/book/${book.id}`
  return baseMeta({
    path,
    title: `${book.title} - ${book.author} · ${SITE.name}`,
    description: excerpt(book.synopsis, 150),
    canonical: abs(path),
    ogType: 'book',
    image: book.cover_url
      ? book.cover_url.startsWith('http')
        ? book.cover_url
        : apiAbs(book.cover_url)
      : apiAbs(`/og/book/${book.id}.png`),
    keywords: [book.title, book.author, book.category, ...tags, '原创小说'],
    updatedAt: book.updated_at,
    jsonLd: [
      bookJsonLd(book),
      breadcrumb([
        { name: SITE.short, path: '/' },
        { name: '作品展览', path: '/browse' },
        { name: book.title, path },
      ]),
    ],
  })
}

function chapterMeta(chapter: ChapterRow, book: BookRow): SeoMeta {
  const path = `/read/${book.id}/${chapter.id}`
  return baseMeta({
    path,
    title: `${chapter.title} - ${book.title} · ${SITE.name}`,
    description: excerpt(paragraphText(chapter.id) || book.synopsis, 150),
    canonical: abs(path),
    ogType: 'article',
    image: book.cover_url
      ? book.cover_url.startsWith('http')
        ? book.cover_url
        : apiAbs(book.cover_url)
      : apiAbs(`/og/book/${book.id}.png`),
    keywords: [book.title, book.author, chapter.title, book.category, '在线阅读'],
    updatedAt: chapter.updated_at,
    jsonLd: [
      chapterJsonLd(chapter, book),
      breadcrumb([
        { name: SITE.short, path: '/' },
        { name: '作品展览', path: '/browse' },
        { name: book.title, path: `/book/${book.id}` },
        { name: chapter.title, path },
      ]),
    ],
  })
}

function authorMeta(user: { id: string; name: string; role: string; bio: string; exp: number }): SeoMeta {
  const path = `/u/${user.id}`
  const indexable = user.role === 'author' || user.role === 'admin'
  return baseMeta({
    path,
    title: `${user.name} · ${SITE.name}`,
    description: excerpt(user.bio || `${user.name} 在 ${SITE.name} 的主页。`, 150),
    robots: indexable
      ? 'index,follow,max-image-preview:large'
      : 'noindex,follow',
    ogType: 'profile',
    keywords: [user.name, user.role, '作者主页'],
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Person',
        '@id': abs(path),
        name: user.name,
        description: user.bio,
        url: abs(path),
        interactionStatistic: {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/FollowAction',
          userInteractionCount: Number(get<{ n: number }>('SELECT COUNT(*) AS n FROM follows WHERE following_id = ?', user.id)?.n ?? 0),
        },
      },
      breadcrumb([
        { name: SITE.short, path: '/' },
        { name: user.name, path },
      ]),
    ],
  })
}

export function getSeoPage(inputPath: string): SeoPage {
  const path = norm(inputPath)
  const key = `seo:${path}`
  const cached = cache.get<SeoPage>(key)
  if (cached) return cached
  const page = buildSeoPage(path)
  if (page.meta.status === 200) cache.set(key, page, 60_000)
  return page
}

function buildSeoPage(path: string): SeoPage {
  // 静态页
  if (STATIC_PAGES[path]) {
    const page = STATIC_PAGES[path]!
    const meta = baseMeta({
      path,
      title: page.title,
      description: page.desc,
      keywords: ['原创小说', SITE.short, '有男不玩', 'ML'],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: SITE.name,
          alternateName: SITE.short,
          url: abs('/'),
          description: SITE.desc,
          inLanguage: 'zh-CN',
          potentialAction: {
            '@type': 'SearchAction',
            target: `${abs('/search')}?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
        breadcrumb([{ name: SITE.short, path: '/' }, ...(path === '/' ? [] : [{ name: page.title, path }])]),
      ],
    })
    return { meta, body: renderStaticBody(path) }
  }

  // 书籍
  const bookMatch = /^\/book\/([^/]+)$/.exec(path)
  if (bookMatch) {
    const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility = 'public'", bookMatch[1])
    if (!book) return notFound(path)
    return { meta: bookMeta(book), body: renderBookBody(book) }
  }

  // 阅读页
  const readMatch = /^\/read\/([^/]+)\/([^/]+)$/.exec(path)
  if (readMatch) {
    const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility = 'public'", readMatch[1])
    if (!book) return notFound(path)
    const chapter = get<ChapterRow>("SELECT * FROM chapters WHERE id = ? AND book_id = ? AND status = 'published'", readMatch[2], book.id)
    if (!chapter) return notFound(path)
    return { meta: chapterMeta(chapter, book), body: renderChapterBody(book, chapter) }
  }

  // 用户 / 作者
  const userMatch = /^\/u\/([^/]+)$/.exec(path)
  if (userMatch) {
    const user = get<{ id: string; name: string; role: string; bio: string; exp: number; status: string }>(
      'SELECT id, name, role, bio, exp, status FROM users WHERE id = ?',
      userMatch[1],
    )
    if (!user || user.status === 'deleted') return notFound(path)
    return { meta: authorMeta(user), body: renderAuthorBody(user) }
  }

  // 不应被搜索引擎收录的页面
  const privatePaths = ['/shelf', '/history', '/support', '/admin', '/editor', '/notifications', '/creator', '/settings', '/level', '/search']
  if (privatePaths.includes(path)) {
    const meta = baseMeta({
      path,
      title: `我的据点 · ${SITE.name}`,
      description: '个人空间，不参与搜索收录。',
      robots: 'noindex,follow',
    })
    return { meta, body: '<p>这是需要登录的个人页面。</p>' }
  }

  return notFound(path)
}

function notFound(path: string): SeoPage {
  return {
    meta: baseMeta({
      path,
      status: 404,
      title: `页面不存在 · ${SITE.name}`,
      description: '这个页面可能已经被移走，或者从来没有存在过。',
      robots: 'noindex,follow',
    }),
    body: `<h1>页面不存在</h1><p>这个页面可能已经被移走。要不要回 <a href="/">首页</a> 或 <a href="/browse">书库</a> 看看？</p>`,
  }
}

/* ───────────────────────── HTML 片段 ───────────────────────── */

function renderStaticBody(path: string): string {
  if (path === '/') {
    const books = all<BookRow>(
      "SELECT * FROM books WHERE visibility = 'public' ORDER BY hot DESC LIMIT 12",
    )
    const updates = all<{ id: string; book_id: string; title: string; book_title: string; author: string; published_at: string }>(
      `SELECT c.id, c.book_id, c.title, b.title AS book_title, b.author, c.published_at
       FROM chapters c JOIN books b ON b.id = c.book_id
       WHERE c.status = 'published' AND b.visibility = 'public'
       ORDER BY c.published_at DESC LIMIT 12`,
    )
    return `
      <section class="hero">
        <h1>${escapeHtml(SITE.name)} · ${escapeHtml(SITE.tagline)}</h1>
        <p>${escapeHtml(SITE.desc)}</p>
        <p><a href="/browse">开始逛书库</a> · <a href="/ranking">看排行榜</a></p>
      </section>
      <section><h2>热门作品</h2>${bookList(books)}</section>
      <section><h2>最近更新</h2><ul class="list">${updates
        .map(
          (c) =>
            `<li><a href="/read/${c.book_id}/${c.id}">${escapeHtml(c.title)}</a> · 《${escapeHtml(c.book_title)}》 · ${escapeHtml(c.author)} · <time datetime="${c.published_at}">${c.published_at.slice(0, 10)}</time></li>`,
        )
        .join('')}</ul></section>
    `
  }

  if (path === '/browse') {
    const books = all<BookRow>("SELECT * FROM books WHERE visibility = 'public' ORDER BY hot DESC LIMIT 100")
    const categories = all<{ category: string; n: number }>(
      "SELECT category, COUNT(*) AS n FROM books WHERE visibility = 'public' GROUP BY category ORDER BY n DESC",
    )
    return `<h1>作品展览</h1><p>全部 ${count("SELECT COUNT(*) AS n FROM books WHERE visibility = 'public'")} 部作品，共 ${count("SELECT COUNT(*) AS n FROM chapters WHERE status = 'published'")} 章。</p>
      <nav class="tags">${categories.map((c) => `<a href="/browse?category=${encodeURIComponent(c.category)}">${escapeHtml(c.category)} (${c.n})</a>`).join('')}</nav>
      ${bookList(books)}`
  }

  if (path === '/ranking') {
    const books = all<BookRow>("SELECT * FROM books WHERE visibility = 'public' ORDER BY hot DESC LIMIT 30")
    return `<h1>排行榜</h1><p>按人气、推荐票、收藏与评分综合排序。</p><ol class="list">${books
      .map(
        (b, i) =>
          `<li><span>${i + 1}</span> <a href="/book/${b.id}">${escapeHtml(b.title)}</a> · ${escapeHtml(b.author)} · ${Number(b.rating).toFixed(1)} 分 · ${Number(b.votes).toLocaleString('zh-CN')} 推荐票</li>`,
      )
      .join('')}</ol>`
  }

  if (path === '/community') {
    const lists = all<{ id: string; title: string; description: string }>(
      "SELECT id, title, description FROM booklists WHERE status = 'visible' ORDER BY likes DESC LIMIT 50",
    )
    return `<h1>主题书单</h1><ul class="list">${lists.map((list) =>
      `<li id="list-${escapeHtml(list.id)}"><strong>${escapeHtml(list.title)}</strong> ${escapeHtml(list.description)}</li>`,
    ).join('')}</ul>`
  }

  return ''
}

function bookList(books: BookRow[]): string {
  return `<ul class="books">${books
    .map(
      (b) =>
        `<li><a href="/book/${b.id}"><strong>${escapeHtml(b.title)}</strong></a> <small>${escapeHtml(b.author)} · ${escapeHtml(b.category)} · ${b.status === 'done' ? '已完结' : '连载中'} · ${Number(b.rating).toFixed(1)} 分</small><p>${escapeHtml(excerpt(b.synopsis, 90))}</p></li>`,
    )
    .join('')}</ul>`
}

function renderBookBody(book: BookRow): string {
  const tags = all<{ tag: string }>('SELECT tag FROM book_tags WHERE book_id = ?', book.id).map((t) => t.tag)
  const chapters = all<ChapterRow>(
    "SELECT * FROM chapters WHERE book_id = ? AND status = 'published' ORDER BY chapter_index LIMIT 300",
    book.id,
  )
  const reviews = all<{ id: string; title: string; content: string; rating: number; author_id: string; author_name: string; created_at: string }>(
    `SELECT r.id, r.title, r.content, r.rating, r.author_id, u.name AS author_name, r.created_at
     FROM reviews r JOIN users u ON u.id = r.author_id
     WHERE r.book_id = ? AND r.status = 'visible' ORDER BY r.likes DESC LIMIT 5`,
    book.id,
  )
  const author = get<{ id: string; name: string; bio: string }>('SELECT id, name, bio FROM users WHERE id = ?', book.author_id)
  return `
    <nav class="crumbs"><a href="/">首页</a> / <a href="/browse">作品展览</a> / ${escapeHtml(book.title)}</nav>
    <article>
      <h1>${escapeHtml(book.title)}</h1>
      <p class="meta">作者 <a href="/u/${book.author_id}">${escapeHtml(book.author)}</a> · ${escapeHtml(book.category)} · ${book.status === 'done' ? '已完结' : '连载中'} · ${Number(book.word_count).toFixed(1)} 万字 · ${Number(book.rating).toFixed(1)} 分（${Number(book.rating_count)} 人评价）</p>
      <p class="tags">${tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join(' ')}</p>
      <section class="synopsis"><h2>简介</h2><p>${escapeHtml(book.synopsis).replaceAll('\n', '<br>')}</p></section>
      <section><h2>目录（${chapters.length}）</h2><ol class="chapters">${chapters
        .map((c) => `<li><a href="/read/${book.id}/${c.id}">${escapeHtml(c.title)}</a> <small>${Number(c.word_count)} 字</small></li>`)
        .join('')}</ol></section>
      ${
        reviews.length
          ? `<section><h2>书评</h2>${reviews
              .map(
                (r) =>
                  `<article class="review"><h3>${escapeHtml(r.title)}</h3><p>${escapeHtml(excerpt(r.content, 220))}</p><p class="meta">${escapeHtml(r.author_name)} · ${r.rating} 星 · ${r.created_at.slice(0, 10)}</p></article>`,
              )
              .join('')}</section>`
          : ''
      }
      ${author?.bio ? `<section><h2>关于作者</h2><p><a href="/u/${author.id}">${escapeHtml(author.name)}</a>：${escapeHtml(author.bio)}</p></section>` : ''}
    </article>`
}

function renderChapterBody(book: BookRow, chapter: ChapterRow): string {
  const paragraphs = all<{ content: string }>(
    'SELECT content FROM paragraphs WHERE chapter_id = ? ORDER BY para_index',
    chapter.id,
  )
  const prev = get<ChapterRow>(
    "SELECT * FROM chapters WHERE book_id = ? AND chapter_index < ? AND status = 'published' ORDER BY chapter_index DESC LIMIT 1",
    book.id,
    chapter.chapter_index,
  )
  const next = get<ChapterRow>(
    "SELECT * FROM chapters WHERE book_id = ? AND chapter_index > ? AND status = 'published' ORDER BY chapter_index ASC LIMIT 1",
    book.id,
    chapter.chapter_index,
  )
  return `
    <nav class="crumbs"><a href="/">首页</a> / <a href="/browse">作品展览</a> / <a href="/book/${book.id}">${escapeHtml(book.title)}</a> / ${escapeHtml(chapter.title)}</nav>
    <article>
      <h1>${escapeHtml(chapter.title)}</h1>
      <p class="meta">《<a href="/book/${book.id}">${escapeHtml(book.title)}</a>》 · ${escapeHtml(book.author)} · 第 ${Number(chapter.chapter_index) + 1} 章 · ${Number(chapter.word_count)} 字</p>
      <div class="content">${paragraphs.map((p) => `<p>${escapeHtml(p.content)}</p>`).join('')}</div>
      <nav class="pager">${prev ? `<a rel="prev" href="/read/${book.id}/${prev.id}">← ${escapeHtml(prev.title)}</a>` : '<span></span>'}${next ? `<a rel="next" href="/read/${book.id}/${next.id}">${escapeHtml(next.title)} →</a>` : '<span></span>'}</nav>
      <p><a href="/book/${book.id}">返回目录</a> · <a href="/u/${book.author_id}">作者主页</a></p>
    </article>`
}

function renderAuthorBody(user: { id: string; name: string; role: string; bio: string; exp: number }): string {
  const books = all<BookRow>(
    "SELECT * FROM books WHERE author_id = ? AND visibility = 'public' ORDER BY updated_at DESC LIMIT 50",
    user.id,
  )
  return `
    <nav class="crumbs"><a href="/">首页</a> / ${escapeHtml(user.name)}</nav>
    <h1>${escapeHtml(user.name)}</h1>
    <p class="meta">${escapeHtml(user.role)} · 经验 ${Number(user.exp)}</p>
    ${user.bio ? `<p>${escapeHtml(user.bio)}</p>` : ''}
    <h2>作品（${books.length}）</h2>${bookList(books)}`
}

/* ───────────────────────── 整页 HTML ───────────────────────── */

export function renderSeoHtml(page: SeoPage): string {
  const { meta, body } = page
  const ld = meta.jsonLd.length ? meta.jsonLd.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replaceAll('</', '<\\/')}</script>`).join('\n') : ''
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.title)}</title>
<meta name="description" content="${escapeHtml(meta.description)}">
<meta name="keywords" content="${escapeHtml(meta.keywords.join(','))}">
<meta name="robots" content="${escapeHtml(meta.robots)}">
<meta name="author" content="${SITE.name}">
<link rel="canonical" href="${escapeHtml(meta.canonical)}">
<link rel="alternate" type="application/rss+xml" title="${SITE.name} RSS" href="${apiAbs('/rss.xml')}">
<meta property="og:site_name" content="${SITE.name}">
<meta property="og:locale" content="zh_CN">
<meta property="og:type" content="${escapeHtml(meta.ogType)}">
<meta property="og:title" content="${escapeHtml(meta.title)}">
<meta property="og:description" content="${escapeHtml(meta.description)}">
<meta property="og:url" content="${escapeHtml(meta.canonical)}">
<meta property="og:image" content="${escapeHtml(meta.image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(meta.title)}">
<meta name="twitter:description" content="${escapeHtml(meta.description)}">
<meta name="twitter:image" content="${escapeHtml(meta.image)}">
${ld}
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.75 ui-serif, "Noto Serif SC", Georgia, serif; color: #1c1917; background: #fafaf9; }
  header, main, footer { max-width: 860px; margin: 0 auto; padding: 0 20px; }
  header { padding-top: 24px; padding-bottom: 16px; border-bottom: 1px solid #e7e5e4; }
  header nav a { margin-right: 14px; }
  a { color: #0369a1; text-decoration: none; }
  a:hover { text-decoration: underline; }
  h1 { font-size: 30px; line-height: 1.25; margin: 28px 0 10px; }
  h2 { font-size: 20px; margin: 30px 0 10px; }
  .meta, small { color: #78716c; font-size: 13px; }
  .crumbs { font-size: 13px; color: #78716c; margin-top: 18px; }
  .books { list-style: none; padding: 0; }
  .books li { padding: 12px 0; border-bottom: 1px solid #e7e5e4; }
  .books p { margin: 6px 0 0; color: #44403c; }
  .list { padding-left: 20px; }
  .list li { margin: 6px 0; }
  .chapters { padding-left: 22px; columns: 2; column-gap: 32px; }
  .chapters li { break-inside: avoid; margin: 4px 0; }
  .tags span, .tags a { display: inline-block; margin-right: 10px; padding: 2px 8px; border: 1px solid #d6d3d1; border-radius: 999px; font-size: 13px; }
  .content p { margin: 0 0 1em; text-indent: 2em; }
  .pager { display: flex; justify-content: space-between; gap: 16px; margin: 30px 0; padding-top: 16px; border-top: 1px solid #e7e5e4; }
  .review { padding: 14px 0; border-bottom: 1px dashed #d6d3d1; }
  footer { padding: 32px 20px 48px; color: #78716c; font-size: 13px; }
  @media (prefers-color-scheme: dark) {
    body { color: #e7e5e4; background: #141414; }
    header, .books li, .pager, .review { border-color: #292524; }
    .meta, small, .crumbs, footer { color: #a8a29e; }
    .books p { color: #d6d3d1; }
    .tags span, .tags a { border-color: #44403c; }
    a { color: #7dd3fc; }
  }
</style>
</head>
<body>
<header><nav><a href="/">${SITE.name}</a><a href="/browse">展览</a><a href="/ranking">排行</a><a href="/shelf">书架</a></nav></header>
<main>${body}</main>
<footer>
  <p>${SITE.name} · ${SITE.tagline} · 自 ${SITE.since}</p>
  <p><a href="/sitemap.xml">Sitemap</a> · <a href="/rss.xml">RSS</a> · <a href="/feed.json">JSON Feed</a> · <a href="/api/docs">API</a></p>
</footer>
</body>
</html>`
}

/* ───────────────────────── sitemap / robots / feed ───────────────────────── */

const SITEMAP_PAGE_SIZE = 10_000

function sitemapCounts() {
  const books = count("SELECT COUNT(*) AS n FROM books WHERE visibility = 'public'")
  const chapters = count(`SELECT COUNT(*) AS n FROM chapters c JOIN books b ON b.id = c.book_id
    WHERE c.status = 'published' AND b.visibility = 'public'`)
  const authors = count(`SELECT COUNT(*) AS n FROM (
    SELECT u.id FROM users u JOIN books b ON b.author_id = u.id
    WHERE b.visibility = 'public' AND u.status = 'active' GROUP BY u.id)`)
  const staticCount = Object.keys(STATIC_PAGES).length
  return { total: staticCount + books + chapters + authors, staticCount, books, chapters, authors }
}

function sitemapPart(part: number): string {
  const counts = sitemapCounts()
  const start = (part - 1) * SITEMAP_PAGE_SIZE
  const end = start + SITEMAP_PAGE_SIZE
  const urls: string[] = []
  const add = (path: string, lastmod?: string, changefreq = 'weekly', priority = '0.6') => {
    urls.push(
      `<url><loc>${escapeXml(abs(path))}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ''}<changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`,
    )
  }
  let cursor = 0
  const take = (size: number) => {
    const groupStart = cursor
    cursor += size
    if (end <= groupStart || start >= cursor) return null
    const offset = Math.max(0, start - groupStart)
    const limit = Math.min(size, end - groupStart) - offset
    return { offset, limit }
  }
  const staticPages = Object.entries(STATIC_PAGES)
  const staticSlice = take(staticPages.length)
  if (staticSlice) {
    for (const [path, meta] of staticPages.slice(staticSlice.offset, staticSlice.offset + staticSlice.limit)) {
      add(path, undefined, meta.changefreq, meta.priority)
    }
  }
  const bookSlice = take(counts.books)
  if (bookSlice) {
    for (const book of all<{ id: string; updated_at: string }>(
      "SELECT id, updated_at FROM books WHERE visibility = 'public' ORDER BY rowid LIMIT ? OFFSET ?",
      bookSlice.limit, bookSlice.offset,
    )) add(`/book/${book.id}`, book.updated_at, 'weekly', '0.9')
  }
  const chapterSlice = take(counts.chapters)
  if (chapterSlice) {
    for (const chapter of all<{ id: string; book_id: string; updated_at: string }>(
      `SELECT c.id, c.book_id, c.updated_at FROM chapters c JOIN books b ON b.id = c.book_id
       WHERE c.status = 'published' AND b.visibility = 'public'
       ORDER BY c.rowid LIMIT ? OFFSET ?`,
      chapterSlice.limit, chapterSlice.offset,
    )) add(`/read/${chapter.book_id}/${chapter.id}`, chapter.updated_at, 'monthly', '0.7')
  }
  const authorSlice = take(counts.authors)
  if (authorSlice) {
    for (const author of all<{ id: string; updated_at: string }>(
      `SELECT u.id, MAX(b.updated_at) AS updated_at FROM users u JOIN books b ON b.author_id = u.id
       WHERE b.visibility = 'public' AND u.status = 'active' GROUP BY u.id
       ORDER BY u.rowid LIMIT ? OFFSET ?`,
      authorSlice.limit, authorSlice.offset,
    )) add(`/u/${author.id}`, author.updated_at, 'weekly', '0.5')
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`
}

export function buildSitemap(part?: number): string {
  if (part === undefined) {
    const counts = cache.getOrSet('seo:sitemap:meta', () => sitemapCounts(), 10 * 60_000)
    if (counts.total > SITEMAP_PAGE_SIZE) return sitemapIndex(Math.ceil(counts.total / SITEMAP_PAGE_SIZE))
    return cache.getOrSet('seo:sitemap:1', () => sitemapPart(1), 10 * 60_000)
  }
  if (!Number.isSafeInteger(part) || part < 1) return ''
  const counts = cache.getOrSet('seo:sitemap:meta', () => sitemapCounts(), 10 * 60_000)
  if (part > Math.max(1, Math.ceil(counts.total / SITEMAP_PAGE_SIZE))) return ''
  return cache.getOrSet(`seo:sitemap:${part}`, () => sitemapPart(part), 10 * 60_000)
}

function sitemapIndex(parts: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: parts }, (_, index) => `<sitemap><loc>${escapeXml(abs(`/sitemap-${index + 1}.xml`))}</loc></sitemap>`).join('')}</sitemapindex>`
}

export function buildSitemapIndex(): string {
  return cache.getOrSet('seo:sitemap:index', () => {
    const counts = sitemapCounts()
    return sitemapIndex(Math.max(1, Math.ceil(counts.total / SITEMAP_PAGE_SIZE)))
  }, 10 * 60_000)
}

export function buildRobots(): string {
  return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /seo/\nDisallow: /uploads/\nDisallow: /shelf\nDisallow: /history\nDisallow: /support\nDisallow: /admin\nDisallow: /editor\nDisallow: /notifications\nDisallow: /creator\nDisallow: /settings\nDisallow: /level\nDisallow: /search\n\nSitemap: ${abs('/sitemap.xml')}\n`
}

function recentChapters(limit = 30): Array<{
  id: string
  book_id: string
  title: string
  book_title: string
  author: string
  published_at: string
  content: string
}> {
  return all<{
    id: string
    book_id: string
    title: string
    book_title: string
    author: string
    published_at: string
    content: string
  }>(
    `SELECT c.id, c.book_id, c.title, b.title AS book_title, b.author, c.published_at,
            (SELECT content FROM paragraphs p WHERE p.chapter_id = c.id ORDER BY p.para_index LIMIT 1) AS content
     FROM chapters c JOIN books b ON b.id = c.book_id
     WHERE c.status = 'published' AND b.visibility = 'public'
     ORDER BY c.published_at DESC LIMIT ?`,
    Math.min(100, limit),
  )
}

export function buildRss(): string {
  return cache.getOrSet('seo:rss', () => {
    const items = recentChapters(30)
    const lastBuild = items[0]?.published_at ? new Date(items[0].published_at).toUTCString() : new Date().toUTCString()
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${escapeXml(SITE.name)}</title>
<link>${escapeXml(abs('/'))}</link>
<description>${escapeXml(SITE.desc)}</description>
<language>zh-CN</language>
<lastBuildDate>${lastBuild}</lastBuildDate>
<atom:link href="${escapeXml(apiAbs('/rss.xml'))}" rel="self" type="application/rss+xml"/>
${items
  .map(
    (c) => `<item>
<title>${escapeXml(c.title)} - ${escapeXml(c.book_title)}</title>
<link>${escapeXml(abs(`/read/${c.book_id}/${c.id}`))}</link>
<guid isPermaLink="true">${escapeXml(abs(`/read/${c.book_id}/${c.id}`))}</guid>
<description>${escapeXml(excerpt(c.content ?? '', 220))}</description>
<pubDate>${new Date(c.published_at).toUTCString()}</pubDate>
<author>${escapeXml(c.author)}</author>
</item>`,
  )
  .join('\n')}
</channel>
</rss>`
  }, 10 * 60_000)
}

export function buildJsonFeed(): string {
  return cache.getOrSet('seo:feed', () => {
    const items = recentChapters(30)
    return JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: SITE.name,
      home_page_url: abs('/'),
      feed_url: apiAbs('/feed.json'),
      description: SITE.desc,
      language: 'zh-CN',
      items: items.map((c) => ({
        id: abs(`/read/${c.book_id}/${c.id}`),
        url: abs(`/read/${c.book_id}/${c.id}`),
        title: `${c.title} - ${c.book_title}`,
        content_text: excerpt(c.content ?? '', 400),
        date_published: c.published_at,
        authors: [{ name: c.author }],
      })),
    }, null, 2)
  }, 10 * 60_000)
}

/* ───────────────────────── OG SVG ───────────────────────── */

function wrap(text: string, width = 12): string[] {
  const chars = [...text]
  const lines: string[] = []
  for (let i = 0; i < chars.length; i += width) lines.push(chars.slice(i, i + width).join(''))
  return lines.slice(0, 3)
}

export function ogBookSvg(id: string): string | null {
  const book = get<BookRow>("SELECT * FROM books WHERE id = ? AND visibility = 'public'", id)
  if (!book) return null
  const hue = Number(book.hue)
  const lines = wrap(book.title, 10)
  const tags = all<{ tag: string }>('SELECT tag FROM book_tags WHERE book_id = ? LIMIT 3', id).map((t) => t.tag)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue}, 32%, 16%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 48) % 360}, 38%, 9%)"/>
    </linearGradient>
    <radialGradient id="glow" cx="78%" cy="18%" r="70%">
      <stop offset="0" stop-color="hsl(${hue}, 72%, 62%)" stop-opacity=".58"/>
      <stop offset="1" stop-color="hsl(${hue}, 72%, 62%)" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <circle cx="1010" cy="110" r="220" fill="hsl(${hue}, 62%, 55%)" opacity=".12"/>
  <text x="80" y="96" fill="hsl(${hue}, 62%, 72%)" font-family="'Noto Serif SC', serif" font-size="24" letter-spacing="6">${escapeXml(SITE.name)} · 中文小说</text>
  ${lines
    .map(
      (line, i) =>
        `<text x="80" y="${230 + i * 92}" fill="#fafaf9" font-family="'Noto Serif SC', serif" font-size="78" font-weight="700">${escapeXml(line)}</text>`,
    )
    .join('')}
  <text x="80" y="${202 + lines.length * 92}" fill="#d6d3d1" font-family="'Noto Sans SC', sans-serif" font-size="30">${escapeXml(book.author)} · ${escapeXml(book.category)} · ${book.status === 'done' ? '已完结' : '连载中'}</text>
  <text x="80" y="${246 + lines.length * 92}" fill="hsl(${hue}, 58%, 74%)" font-family="'Noto Sans SC', sans-serif" font-size="24">${escapeXml(tags.map((t) => `#${t}`).join('  '))}</text>
  <text x="80" y="574" fill="#a8a29e" font-family="'Noto Sans SC', sans-serif" font-size="24">${escapeXml(excerpt(book.tagline ?? book.synopsis, 42))}</text>
  <text x="1120" y="574" fill="#fafaf9" text-anchor="end" font-family="'Noto Sans SC', sans-serif" font-size="22">${Number(book.rating).toFixed(1)} 分</text>
</svg>`
}

export function ogSiteSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0c4a6e"/>
      <stop offset="1" stop-color="#082f49"/>
    </linearGradient>
    <radialGradient id="glow" cx="82%" cy="12%" r="70%">
      <stop offset="0" stop-color="#38bdf8" stop-opacity=".45"/>
      <stop offset="1" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <circle cx="1040" cy="120" r="240" fill="#38bdf8" opacity=".1"/>
  <text x="80" y="120" fill="#7dd3fc" font-family="'Noto Sans SC', sans-serif" font-size="24" letter-spacing="8">${escapeXml(SITE.tagline)} · SINCE ${SITE.since}</text>
  <text x="80" y="280" fill="#f0f9ff" font-family="'Noto Serif SC', serif" font-size="88" font-weight="700">${escapeXml(SITE.name)}</text>
  <text x="80" y="370" fill="#bae6fd" font-family="'Noto Serif SC', serif" font-size="40">没有广告，没有付费章节</text>
  <text x="80" y="470" fill="#e0f2fe" font-family="'Noto Sans SC', sans-serif" font-size="26">原创小说 · 段评 · 书单 · 共读 · 用爱发电</text>
  <text x="1120" y="574" fill="#7dd3fc" text-anchor="end" font-family="'Noto Sans SC', sans-serif" font-size="24">ml-jvdi</text>
</svg>`
}
