import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { db, get, getMeta, run, setMeta, transaction } from '../db/client.ts'
import { hashPassword } from '../lib/auth.ts'
import { daysAgo, dayKey, hoursAgo, nowIso, uid } from '../lib/utils.ts'
import { config } from '../config.ts'

/* 前端种子模块在运行时通过 seed-loader 解析（含 `@/` 别名），这里全部按 any 处理。 */
type Chapter = any
let SEED_BOOKS: any[] = []
let FLAGSHIP_CHAPTERS: any[] = []
let SEED_USERS: any[] = []
let SEED_BOOKLISTS: any[] = []
let SEED_POSTS: any[] = []
let SEED_REVIEWS: any[] = []
let SEED_TOPICS: any[] = []
let HERO_SLIDES: any[] = []
let PROMOS: any[] = []
let PROMO_SLOTS: any[] = []
let CREDITS: any[] = []
let ANNOUNCEMENTS: any[] = []
let seedChapterComments: (chapter: any, authorId: string) => any[] = () => []
let seedChapterDanmaku: (chapter: any) => any[] = () => []
let generateChapter: (book: any, index: number) => any = () => ({})

export const SEED_VERSION = '2026-06-01.1'

const DEMO_PASSWORD = config.demoPassword

const EXTRA_USERS = [
  {
    id: 'u_admin',
    name: '据点管理员',
    handle: 'admin',
    hue: 0,
    bio: '维护据点秩序，也负责给好故事让路。',
    role: 'admin',
    badges: ['管理员', '共建者', '夜班'],
    followers: 2048,
    following: 12,
    location: '据点机房',
    joinedAt: daysAgo(1200),
    exp: 42_000,
  },
]

const SOCIAL_COMMENTS = [
  { id: 'pc1', targetType: 'post', targetId: 'p1', authorId: 'u_r3', content: '我也破防了，那一下铃声写得真好', createdAt: hoursAgo(1.5), likes: 23 },
  { id: 'pc2', targetType: 'post', targetId: 'p1', authorId: 'u_a1', content: '下一章会交代铜铃的来历', createdAt: hoursAgo(1), likes: 89, replyToId: 'pc1', replyToUserId: 'u_r3' },
  { id: 'pc3', targetType: 'post', targetId: 'p2', authorId: 'u_r7', content: '催更催更！', createdAt: hoursAgo(4), likes: 12 },
  { id: 'pc4', targetType: 'post', targetId: 'p4', authorId: 'u_r10', content: '已投稿！第一次写完整的故事', createdAt: hoursAgo(9), likes: 45 },
  { id: 'pc5', targetType: 'post', targetId: 'p4', authorId: 'u_e1', content: '已收到，编辑志愿者会认真读每一篇', createdAt: hoursAgo(8), likes: 67, replyToId: 'pc4', replyToUserId: 'u_r10' },
  { id: 'pc6', targetType: 'post', targetId: 'p7', authorId: 'u_r1', content: '这句我截图了', createdAt: hoursAgo(20), likes: 18 },
  { id: 'pc7', targetType: 'post', targetId: 'p9', authorId: 'u_r6', content: '《巷口糖水铺》！甜，不刀', createdAt: hoursAgo(36), likes: 31 },
  { id: 'pc8', targetType: 'post', targetId: 'p9', authorId: 'u_r3', content: '《他来自梅雨季》也很温柔', createdAt: hoursAgo(35), likes: 22, replyToId: 'pc7', replyToUserId: 'u_r6' },
  { id: 'pc9', targetType: 'post', targetId: 'p11', authorId: 'u_a7', content: '写下去。第一个读者是我。', createdAt: hoursAgo(50), likes: 96 },
  { id: 'pc10', targetType: 'post', targetId: 'p5', authorId: 'u_a2', content: '建。', createdAt: hoursAgo(14), likes: 312 },
  { id: 'pc11', targetType: 'post', targetId: 'p6', authorId: 'u_r8', content: '自荐《山居十日》', createdAt: hoursAgo(18), likes: 15 },
  { id: 'pc12', targetType: 'post', targetId: 'p3', authorId: 'u_r4', content: '已经加入书架了', createdAt: hoursAgo(7), likes: 9 },
  { id: 'rc1', targetType: 'review', targetId: 'rv1', authorId: 'u_r1', content: '说到我心坎里了', createdAt: hoursAgo(30), likes: 14 },
  { id: 'rc2', targetType: 'review', targetId: 'rv2', authorId: 'u_a2', content: '谢谢，写这四个字的时候我也哭了', createdAt: hoursAgo(26), likes: 152 },
  { id: 'rc3', targetType: 'review', targetId: 'rv5', authorId: 'u_r6', content: '哈哈哈团建那章笑死', createdAt: hoursAgo(40), likes: 21 },
]

const EXTRA_NOTIFICATIONS = [
  { id: 'n1', type: 'system', title: '春季征文「山海之间」开始征稿', content: '不限题材，不设奖金。入选作品将获得首页推荐位与编辑专访。', actorId: 'u_e1', link: '/creator', createdAt: hoursAgo(1), read: false },
  { id: 'n2', type: 'level', title: '你距离 LV3 只差 8 点经验', content: '完成今日任务即可升级，解锁「彩色评论与表情 / 划线笔记 / 每日推荐票 +1」。', link: '/level', createdAt: hoursAgo(2), read: false },
  { id: 'n3', type: 'comment', title: '青崖散人 回复了你的段评', content: '「被你发现了」——来自《青崖白鹿》第一章。', actorId: 'u_a1', link: '/book/b1', bookId: 'b1', createdAt: hoursAgo(3), read: false },
  { id: 'n4', type: 'like', title: '凌晨四点的猫 赞了你的段评', content: '「先顾着别人，再顾着自己」——这句我记了十年。', actorId: 'u_r1', link: '/book/b1', bookId: 'b1', createdAt: hoursAgo(4), read: false },
  { id: 'n5', type: 'update', title: '《青崖白鹿》更新了最新章节', content: '最新章节已发布，快去阅读吧', actorId: 'u_a1', link: '/book/b1', bookId: 'b1', createdAt: hoursAgo(5), read: false },
  { id: 'n6', type: 'follow', title: '檐下雨 关注了你', content: '点击查看 Ta 的主页', actorId: 'u_r3', link: '/u/u_r3', createdAt: hoursAgo(8), read: false },
  { id: 'n7', type: 'mention', title: '慢读患者 在书单里提到了你', content: '「适合下雨天读的八本书」新增了《青崖白鹿》。', actorId: 'u_r8', link: '/community?tab=lists', createdAt: hoursAgo(20), read: true },
  { id: 'n8', type: 'like', title: '吃书的小怪兽 赞了你的动态', content: '你的动态「凌晨四点读完第四章」获得 12 个赞。', actorId: 'u_r2', link: '/community', createdAt: hoursAgo(27), read: true },
  { id: 'n9', type: 'update', title: '《深空回信》更新了最新章节', content: '最新章节已发布，快去阅读吧', actorId: 'u_a2', link: '/book/b2', bookId: 'b2', createdAt: hoursAgo(31), read: true },
  { id: 'n10', type: 'comment', title: '不更就寄刀片 评论了你的动态', content: '「文明催更，从我做起。」', actorId: 'u_r7', link: '/community', createdAt: hoursAgo(40), read: true },
  { id: 'n11', type: 'follow', title: '选书人·闻笛 关注了你', content: '点击查看 Ta 的主页', actorId: 'u_e3', link: '/u/u_e3', createdAt: hoursAgo(52), read: true },
  { id: 'n12', type: 'system', title: '欢迎来到据点', content: '这是一个非盈利的民间小说站。没有广告，没有付费章节。', actorId: 'u_e1', link: '/standards', createdAt: hoursAgo(120), read: true },
]

const TABLES = [
  'audit_logs',
  'search_logs',
  'reports',
  'promo_requests',
  'announcements',
  'drafts',
  'credits',
  'promo_slots',
  'promos',
  'topics',
  'daily_exp',
  'growth_tasks',
  'checkins',
  'exp_logs',
  'reading_logs',
  'chapter_rating_votes',
  'chapter_ratings',
  'danmaku',
  'notes',
  'bookmarks',
  'history_items',
  'reading_progress',
  'shelf_items',
  'notification_prefs',
  'notifications',
  'follows',
  'booklist_saves',
  'booklist_likes',
  'booklist_items',
  'booklists',
  'review_likes',
  'reviews',
  'post_likes',
  'post_topics',
  'posts',
  'comment_likes',
  'comments',
  'paragraphs',
  'chapters',
  'book_tags',
  'book_likes',
  'books',
  'votes',
  'book_urges',
  'sessions',
  'user_settings',
  'users',
]

function isSeeded(): boolean {
  return !!getMeta('seed_version') && Number(get<{ n: number }>('SELECT COUNT(*) AS n FROM books')?.n ?? 0) > 0
}

function resetData(): void {
  db.exec('PRAGMA foreign_keys = OFF')
  transaction(() => {
    for (const table of TABLES) {
      try {
        run(`DELETE FROM ${table}`)
      } catch (err) {
        console.warn(`reset ${table} failed`, err)
      }
    }
    try {
      run("DELETE FROM sqlite_sequence")
    } catch {
      /* 没有 AUTOINCREMENT 表 */
    }
  })
  db.exec('PRAGMA foreign_keys = ON')
}

const dataDir = path.resolve(import.meta.dirname, '../../fixtures')
const sharedDir = path.resolve(import.meta.dirname, '../../../shared/data')

async function loadFrontendSeed(): Promise<void> {
  const load = (relative: string) => import(pathToFileURL(path.join(dataDir, relative)).href)
  const [books, chapters, comments, community, generator, users, announcements, promo] = await Promise.all([
    load('books.ts'),
    load('chapters.ts'),
    load('comments.ts'),
    load('community.ts'),
    load('generator.ts'),
    load('users.ts'),
    load('announcements.ts'),
    import(pathToFileURL(path.join(sharedDir, 'promo.ts')).href),
  ])
  SEED_BOOKS = books.SEED_BOOKS
  FLAGSHIP_CHAPTERS = chapters.FLAGSHIP_CHAPTERS
  seedChapterComments = comments.seedChapterComments
  seedChapterDanmaku = comments.seedChapterDanmaku
  SEED_BOOKLISTS = community.SEED_BOOKLISTS
  SEED_POSTS = community.SEED_POSTS
  SEED_REVIEWS = community.SEED_REVIEWS
  SEED_TOPICS = community.SEED_TOPICS
  generateChapter = generator.generateChapter
  SEED_USERS = users.SEED_USERS
  HERO_SLIDES = promo.HERO_SLIDES
  PROMOS = promo.PROMOS
  PROMO_SLOTS = promo.PROMO_SLOTS
  CREDITS = promo.CREDITS
  ANNOUNCEMENTS = announcements.ANNOUNCEMENTS
}

function insertUser(user: (typeof SEED_USERS)[number] | (typeof EXTRA_USERS)[number]): void {
  const { hash, salt } = hashPassword(DEMO_PASSWORD)
  run(
    `INSERT INTO users(id, name, handle, email, password_hash, password_salt, hue, bio, role, badges,
      followers_count, following_count, location, joined_at, exp, status, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    user.id,
    user.name,
    user.handle,
    `${user.handle}@example.invalid`,
    hash,
    salt,
    user.hue,
    user.bio,
    user.role,
    JSON.stringify(user.badges),
    user.followers,
    user.following,
    user.location ?? null,
    user.joinedAt,
    user.exp,
    user.joinedAt,
    nowIso(),
  )
}

function insertBook(book: (typeof SEED_BOOKS)[number]): void {
  run(
    `INSERT INTO books(id, title, author, author_id, category, status, word_count, chapters_count, views,
      rating, rating_count, votes, likes, followers, synopsis, hue, updated_at, created_at, featured, hot,
      trend, tagline, cover_url, hero, place, item, visibility)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'public')`,
    book.id,
    book.title,
    book.author,
    book.authorId,
    book.category,
    book.status,
    book.wordCount,
    book.chapters,
    book.views,
    book.rating,
    book.ratingCount,
    book.votes,
    book.likes,
    book.followers,
    book.synopsis,
    book.hue,
    book.updatedAt,
    book.createdAt,
    book.featured ?? null,
    book.hot,
    book.trend,
    book.tagline ?? null,
    book.coverUrl ?? null,
    book.hero ?? null,
    book.place ?? null,
    book.item ?? null,
  )
  for (const tag of book.tags) {
    run('INSERT OR IGNORE INTO book_tags(book_id, tag) VALUES(?, ?)', book.id, tag)
  }
}

function insertChapter(chapter: Chapter, commentsEnabled: boolean, danmakuEnabled: boolean): void {
  run(
    `INSERT INTO chapters(id, book_id, chapter_index, title, word_count, published_at, updated_at, is_demo, status, views, hot)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`,
    chapter.id,
    chapter.bookId,
    chapter.index,
    chapter.title,
    chapter.wordCount,
    chapter.publishedAt,
    chapter.publishedAt,
    chapter.isDemo ? 1 : 0,
    Math.max(0, Math.round(chapter.wordCount * 0.8)),
    chapter.hot ? JSON.stringify(chapter.hot) : null,
  )
  chapter.paragraphs.forEach((content: string, i: number) => {
    run('INSERT INTO paragraphs(chapter_id, para_index, content) VALUES(?, ?, ?)', chapter.id, i, content)
  })
  const book = SEED_BOOKS.find((b) => b.id === chapter.bookId)
  if (commentsEnabled) {
    for (const comment of seedChapterComments(chapter, book?.authorId ?? 'u_a1')) {
      run(
        `INSERT OR IGNORE INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at,
          likes, reply_to_id, reply_to_user_id, book_id, chapter_id, para_index, status)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'visible')`,
        comment.id,
        comment.targetType,
        comment.targetId,
        comment.authorId,
        comment.content,
        comment.createdAt,
        comment.createdAt,
        comment.likes,
        comment.replyToId ?? null,
        comment.replyToUserId ?? null,
        comment.bookId ?? null,
        comment.chapterId ?? null,
        comment.paraIndex ?? null,
      )
    }
  }
  if (danmakuEnabled) {
    for (const d of seedChapterDanmaku(chapter)) {
      run(
        'INSERT OR IGNORE INTO danmaku(id, chapter_id, para_index, text, color, author_id, created_at, status) VALUES(?, ?, ?, ?, NULL, ?, ?, ?)',
        d.id,
        d.chapterId,
        d.paraIndex,
        d.text,
        d.authorId,
        d.createdAt,
        'visible',
      )
    }
  }
}

function seedCore(): void {
  console.log(`[seed] 写入 ${SEED_USERS.length + EXTRA_USERS.length} 位用户、${SEED_BOOKS.length} 部作品…`)
  for (const user of [...SEED_USERS, ...EXTRA_USERS]) insertUser(user)

  for (const book of SEED_BOOKS) insertBook(book)

  const flagships = new Map(FLAGSHIP_CHAPTERS.map((c) => [c.id, c]))
  const global = String(process.env.SEED_COMMENT_SCOPE ?? 'all')
  let chapterCount = 0
  for (const book of SEED_BOOKS) {
    for (let i = 0; i < book.chapters; i++) {
      const id = `${book.id}-c${i + 1}`
      const flagship = flagships.get(id)
      const chapter: Chapter = flagship ?? generateChapter(book, i)
      const isFlagship = !!flagship
      const commentsEnabled = global === 'all' || isFlagship || (global === 'first' && i === 0)
      const danmakuEnabled = global === 'all' || isFlagship || (global === 'first' && i < 3)
      insertChapter(chapter, commentsEnabled, danmakuEnabled)
      chapterCount += 1
    }
  }
  console.log(`[seed] 章节 ${chapterCount}，段落与段评已生成`)

  for (const topic of SEED_TOPICS) {
    run(
      'INSERT OR REPLACE INTO topics(id, name, description, posts_count, heat) VALUES(?, ?, ?, ?, ?)',
      topic.id,
      topic.name,
      topic.desc,
      topic.posts,
      topic.heat,
    )
  }

  for (const post of SEED_POSTS) {
    run(
      `INSERT INTO posts(id, author_id, content, book_id, quote, created_at, updated_at, likes, reposts, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'visible')`,
      post.id,
      post.authorId,
      post.content,
      post.bookId ?? null,
      post.quote ? JSON.stringify(post.quote) : null,
      post.createdAt,
      post.createdAt,
      post.likes,
      post.reposts,
    )
    for (const topic of post.topics) {
      run('INSERT OR IGNORE INTO post_topics(post_id, topic) VALUES(?, ?)', post.id, topic)
    }
  }

  for (const review of SEED_REVIEWS) {
    run(
      `INSERT INTO reviews(id, book_id, author_id, title, content, rating, created_at, updated_at, likes, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'visible')`,
      review.id,
      review.bookId,
      review.authorId,
      review.title,
      review.content,
      review.rating,
      review.createdAt,
      review.createdAt,
      review.likes,
    )
  }

  for (const list of SEED_BOOKLISTS) {
    run(
      `INSERT INTO booklists(id, title, description, creator_id, likes, saves, created_at, updated_at, tags, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'visible')`,
      list.id,
      list.title,
      list.description,
      list.creatorId,
      list.likes,
      list.saves,
      list.createdAt,
      list.createdAt,
      JSON.stringify(list.tags),
    )
    list.bookIds.forEach((bookId: string, i: number) => {
      if (SEED_BOOKS.some((b) => b.id === bookId)) {
        run('INSERT OR IGNORE INTO booklist_items(list_id, book_id, position) VALUES(?, ?, ?)', list.id, bookId, i)
      }
    })
  }

  for (const c of SOCIAL_COMMENTS) {
    const bookId =
      c.targetType === 'review'
        ? SEED_REVIEWS.find((r) => r.id === c.targetId)?.bookId ?? null
        : SEED_POSTS.find((p) => p.id === c.targetId)?.bookId ?? null
    run(
      `INSERT OR IGNORE INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at,
        likes, reply_to_id, reply_to_user_id, book_id, chapter_id, para_index, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'visible')`,
      c.id,
      c.targetType,
      c.targetId,
      c.authorId,
      c.content,
      c.createdAt,
      c.createdAt,
      c.likes,
      c.replyToId ?? null,
      c.replyToUserId ?? null,
      bookId,
    )
  }

  // 站内推广位
  HERO_SLIDES.forEach((promo, i) => {
    run(
      `INSERT INTO promos(id, kind, badge, title, subtitle, description, cta, href, icon, book_id, image,
        position, sort_order, active, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'hero', ?, 1, ?)`,
      promo.id,
      promo.kind,
      promo.badge,
      promo.title,
      promo.subtitle,
      promo.desc ?? null,
      promo.cta,
      promo.href,
      promo.icon,
      promo.bookId ?? null,
      promo.image ?? null,
      i,
      nowIso(),
    )
  })
  PROMOS.forEach((promo, i) => {
    run(
      `INSERT INTO promos(id, kind, badge, title, subtitle, description, cta, href, icon, book_id, image,
        position, sort_order, active, created_at) VALUES(?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL, 'sidebar', ?, 1, ?)`,
      promo.id,
      promo.kind,
      promo.badge,
      promo.title,
      promo.subtitle,
      promo.cta,
      promo.href,
      promo.icon,
      promo.bookId ?? null,
      i,
      nowIso(),
    )
  })

  ANNOUNCEMENTS.forEach((a, i) => {
    run(
      'INSERT INTO announcements(id, tag, text, href, active, sort_order, created_at) VALUES(?, ?, ?, ?, 1, ?, ?)',
      a.id,
      a.tag,
      a.text,
      a.href,
      i,
      daysAgo(1),
    )
  })

  PROMO_SLOTS.forEach((slot, i) => {
    run(
      'INSERT INTO promo_slots(id, name, position, duration, quota, description, active, sort_order) VALUES(?, ?, ?, ?, ?, ?, 1, ?)',
      slot.id,
      slot.name,
      slot.position,
      slot.duration,
      slot.quota,
      '站内作品 / 活动 / 共建招募免费申请',
      i,
    )
  })

  CREDITS.forEach((credit, i) => {
    run(
      'INSERT INTO credits(id, name, role, note, sort_order) VALUES(?, ?, ?, ?, ?)',
      `credit-${i + 1}`,
      credit.name,
      credit.role,
      credit.note,
      i,
    )
  })
}

function seedPersonalState(): void {
  const me = 'u_me'
  const followIds = ['u_a1', 'u_a2', 'u_r1', 'u_r8', 'u_e3']
  for (const id of followIds) {
    run('INSERT OR IGNORE INTO follows(follower_id, following_id, created_at) VALUES(?, ?, ?)', me, id, daysAgo(20))
  }
  // 一些作者之间的互相关注，让社区关系更真实
  const pairs: Array<[string, string]> = [
    ['u_a1', 'u_a2'],
    ['u_a2', 'u_a3'],
    ['u_a3', 'u_a1'],
    ['u_r1', 'u_a1'],
    ['u_r2', 'u_a2'],
    ['u_r3', 'u_a1'],
    ['u_r4', 'u_a2'],
    ['u_r5', 'u_a3'],
    ['u_r6', 'u_a5'],
    ['u_r7', 'u_a2'],
    ['u_r8', 'u_a4'],
    ['u_r9', 'u_a9'],
    ['u_r10', 'u_a12'],
    ['u_e1', 'u_a1'],
    ['u_e3', 'u_a2'],
    ['u_a1', me],
    ['u_r3', me],
  ]
  for (const [a, b] of pairs) {
    if (a !== b) run('INSERT OR IGNORE INTO follows(follower_id, following_id, created_at) VALUES(?, ?, ?)', a, b, daysAgo(30))
  }

  const shelf = [
    { bookId: 'b1', days: 30, pinned: 1 },
    { bookId: 'b2', days: 18, pinned: 0 },
    { bookId: 'b3', days: 9, pinned: 0 },
    { bookId: 'b21', days: 5, pinned: 1 },
    { bookId: 'b24', days: 2, pinned: 0 },
  ]
  for (const item of shelf) {
    run(
      'INSERT OR IGNORE INTO shelf_items(user_id, book_id, added_at, pinned) VALUES(?, ?, ?, ?)',
      me,
      item.bookId,
      daysAgo(item.days),
      item.pinned,
    )
  }

  const history = [
    { bookId: 'b1', chapterId: 'b1-c1', index: 0, title: '第一章 山中一日', hours: 2 },
    { bookId: 'b2', chapterId: 'b2-c3', index: 2, title: '第三章 灯塔', hours: 7 },
    { bookId: 'b3', chapterId: 'b3-c1', index: 0, title: '第一章 邮差与雾', hours: 26 },
    { bookId: 'b21', chapterId: 'b21-c4', index: 3, title: '第四章 团建', hours: 50 },
  ]
  for (const h of history) {
    run(
      `INSERT OR REPLACE INTO history_items(user_id, book_id, chapter_id, chapter_index, chapter_title, read_at)
       VALUES(?, ?, ?, ?, ?, ?)`,
      me,
      h.bookId,
      h.chapterId,
      h.index,
      h.title,
      hoursAgo(h.hours),
    )
    run(
      `INSERT OR REPLACE INTO reading_progress(user_id, book_id, chapter_id, chapter_index, percent, updated_at)
       VALUES(?, ?, ?, ?, ?, ?)`,
      me,
      h.bookId,
      h.chapterId,
      h.index,
      35,
      hoursAgo(h.hours),
    )
  }

  run(
    'INSERT INTO bookmarks(id, user_id, book_id, chapter_id, chapter_index, chapter_title, excerpt, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    'bm-seed-1',
    me,
    'b1',
    'b1-c1',
    0,
    '第一章 山中一日',
    '先顾着别人，再顾着自己。',
    daysAgo(3),
  )
  run(
    'INSERT INTO bookmarks(id, user_id, book_id, chapter_id, chapter_index, chapter_title, excerpt, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    'bm-seed-2',
    me,
    'b2',
    'b2-c1',
    0,
    '第一章 归雁',
    '是有人，在三百年后，替它改的。',
    daysAgo(1),
  )

  run(
    `INSERT INTO notes(id, user_id, book_id, chapter_id, chapter_index, chapter_title, para_index, text, thought, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'nt-seed-1',
    me,
    'b1',
    'b1-c1',
    0,
    '第一章 山中一日',
    1,
    '先顾着别人，再顾着自己',
    '师父教的顺序，其实也是做人的顺序。',
    daysAgo(2),
    daysAgo(2),
  )
  run(
    `INSERT INTO notes(id, user_id, book_id, chapter_id, chapter_index, chapter_title, para_index, text, thought, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'nt-seed-2',
    me,
    'b2',
    'b2-c1',
    0,
    '第一章 归雁',
    36,
    '是有人，在三百年后，替它改的。',
    '船名是最长的伏笔。',
    daysAgo(1),
    daysAgo(1),
  )

  const logs: Array<[string, number]> = [
    [dayKey(), 46],
    [dayKey(new Date(Date.now() - 86_400_000)), 82],
    [dayKey(new Date(Date.now() - 2 * 86_400_000)), 35],
    [dayKey(new Date(Date.now() - 3 * 86_400_000)), 120],
    [dayKey(new Date(Date.now() - 4 * 86_400_000)), 64],
    [dayKey(new Date(Date.now() - 5 * 86_400_000)), 0],
    [dayKey(new Date(Date.now() - 6 * 86_400_000)), 95],
  ]
  for (const [day, minutes] of logs) {
    run('INSERT OR REPLACE INTO reading_logs(user_id, day, minutes) VALUES(?, ?, ?)', me, day, minutes)
  }

  // 连续签到 6 天
  for (let i = 6; i >= 1; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    run(
      'INSERT OR IGNORE INTO checkins(user_id, day, reward, streak, created_at) VALUES(?, ?, ?, ?, ?)',
      me,
      dayKey(d),
      5 + Math.min(10, 6 - i),
      7 - i,
      d.toISOString(),
    )
  }

  const expLogs = [
    ['发表段评', 2, hoursAgo(3)],
    ['阅读章节', 1, hoursAgo(5)],
    ['点赞', 1, hoursAgo(9)],
    ['每日签到（连续 6 天）', 10, hoursAgo(26)],
    ['成长任务 · 收藏第一本书', 5, daysAgo(30)],
    ['发布书评', 5, daysAgo(12)],
    ['投推荐票', 2, daysAgo(4)],
    ['阅读章节', 1, daysAgo(3)],
  ] as const
  for (const [reason, amount, at] of expLogs) {
    run(
      'INSERT INTO exp_logs(id, user_id, reason, amount, created_at) VALUES(?, ?, ?, ?, ?)',
      uid('exp'),
      me,
      reason,
      amount,
      at,
    )
  }
  for (const key of ['shelf', 'follow', 'profile', 'list']) {
    run('INSERT OR IGNORE INTO growth_tasks(user_id, task_key, created_at) VALUES(?, ?, ?)', me, key, daysAgo(20))
  }

  // 初始点赞
  run('INSERT OR IGNORE INTO book_likes(book_id, user_id, created_at) VALUES(?, ?, ?)', 'b1', me, daysAgo(10))
  run('INSERT OR IGNORE INTO post_likes(post_id, user_id, created_at) VALUES(?, ?, ?)', 'p4', me, hoursAgo(10))
  run('INSERT OR IGNORE INTO review_likes(review_id, user_id, created_at) VALUES(?, ?, ?)', 'rv2', me, daysAgo(4))
  run('INSERT OR IGNORE INTO booklist_likes(list_id, user_id, created_at) VALUES(?, ?, ?)', 'bl1', me, daysAgo(5))
  run('INSERT OR IGNORE INTO booklist_saves(list_id, user_id, created_at) VALUES(?, ?, ?)', 'bl1', me, daysAgo(5))

  for (const n of EXTRA_NOTIFICATIONS) {
    run(
      `INSERT OR REPLACE INTO notifications(id, user_id, type, title, content, actor_id, link, book_id, created_at, is_read, read_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      n.id,
      me,
      n.type,
      n.title,
      n.content,
      n.actorId ?? null,
      n.link ?? null,
      n.bookId ?? null,
      n.createdAt,
      n.read ? 1 : 0,
      n.read ? n.createdAt : null,
    )
  }

  run(
    `INSERT OR REPLACE INTO notification_prefs(user_id, quiet_start, quiet_end, updated_at)
     VALUES(?, '23:00', '08:00', ?)`,
    me,
    nowIso(),
  )

  run(
    `INSERT OR REPLACE INTO user_settings(user_id, reader_settings, ui_settings, updated_at)
     VALUES(?, ?, ?, ?)`,
    me,
    JSON.stringify({
      fontId: 'kai',
      fontSize: 18,
      lineHeight: 1.9,
      paraSpacing: 0.9,
      pageWidth: 720,
      theme: 'white',
      showParaCount: true,
      danmaku: true,
      danmakuOpacity: 0.5,
      ttsRate: 1,
    }),
    JSON.stringify({ colorTheme: 'sky', theme: 'light' }),
    nowIso(),
  )

  const promoRequests = [
    { id: 'pr-seed-1', kind: 'book', title: '新人作者扶持 · 《山居十日》', slot: 'home-new', range: '6/1 - 6/7', reason: '完本短篇，适合周末阅读，希望让更多读者看到。', contact: 'u_r8@example.invalid', status: 'pending' },
    { id: 'pr-seed-2', kind: 'activity', title: '第 13 期共读《雾岛来信》', slot: 'home-hero', range: '6/8 - 6/10', reason: '悬疑共读，计划每天一章，段评区同步讨论。', contact: 'u_e3@example.invalid', status: 'approved' },
    { id: 'pr-seed-3', kind: 'recruit', title: '招募校对志愿者 2 名', slot: 'marquee', range: '长期', reason: '现有 3 本连载需要校对，每周约 2 小时。', contact: 'u_e1@example.invalid', status: 'pending' },
  ]
  for (const p of promoRequests) {
    run(
      `INSERT OR REPLACE INTO promo_requests(id, user_id, kind, title, slot, date_range, reason, contact, status, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.id,
      me,
      p.kind,
      p.title,
      p.slot,
      p.range,
      p.reason,
      p.contact,
      p.status,
      daysAgo(1),
    )
  }

  run(
    'INSERT INTO reports(id, reporter_id, target_type, target_id, reason, detail, status, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    'rp-seed-1',
    me,
    'post',
    'p11',
    '疑似广告',
    '内容里有站外引流链接，请核查。',
    'pending',
    daysAgo(2),
  )
  run(
    'INSERT INTO reports(id, reporter_id, target_type, target_id, reason, detail, status, handled_by, handled_at, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'rp-seed-2',
    'u_r3',
    'comment',
    'pc3',
    '攻击性言论',
    '经核查为友好催更，不构成违规。',
    'dismissed',
    'u_admin',
    daysAgo(3),
    daysAgo(4),
  )

  run(
    'INSERT INTO audit_logs(id, actor_id, action, target_type, target_id, detail, ip, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    'audit-seed-1',
    'u_admin',
    'admin.promo.approve',
    'promo_request',
    'pr-seed-2',
    JSON.stringify({ note: '共读活动符合站内推广规范' }),
    '127.0.0.1',
    daysAgo(1),
  )
}

export async function seed(force = false): Promise<{ seeded: boolean; version: string }> {
  if (!force && isSeeded()) {
    console.log(`[seed] 数据已存在（${getMeta('seed_version')}），跳过。使用 --force 重新灌入。`)
    return { seeded: false, version: getMeta('seed_version') ?? 'unknown' }
  }
  await loadFrontendSeed()
  if (force) {
    console.log('[seed] --force：清空现有数据…')
    resetData()
  }
  const started = Date.now()
  transaction(() => {
    seedCore()
    seedPersonalState()
    setMeta('seed_version', SEED_VERSION)
    setMeta('seeded_at', nowIso())
  })
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`[seed] 完成，用时 ${seconds}s。演示账号：u_me / ${DEMO_PASSWORD}`)
  return { seeded: true, version: SEED_VERSION }
}

if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/')}` || process.argv[1]?.endsWith('seed.ts')) {
  const force = process.argv.includes('--force')
  await seed(force)
}
