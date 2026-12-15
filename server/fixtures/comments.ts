import type { Chapter, Comment, Danmaku } from '../../src/types/index.ts'
import { hashString, mulberry32 } from './helpers.ts'
import { hoursAgo } from './helpers.ts'

/** 段评素材池（读者口吻） */
export const PARA_COMMENTS = [
  '这段写得好',
  '前方高能',
  '我先笑为敬',
  '作者出来挨打',
  '这里有伏笔！',
  '泪目',
  '啊啊啊我的心跳',
  '这就是我追更的原因',
  '细思极恐',
  '这个比喻绝了',
  '求更新',
  '作者是不是在下一盘大棋',
  '我赌一包辣条',
  '看到这里我停了很久',
  '笑死',
  '太真实了',
  '有画面感',
  '这句可以摘抄',
  '已经截图当壁纸',
  '这一段反复看了三遍',
  '楼上说得对',
  '别刀了别刀了',
  '我的眼泪不值钱',
  '这就是文字的力量吧',
  '作者文笔真好',
  '这一章信息量好大',
  '标记，回头再看',
  '有人和我一样觉得这里奇怪吗',
  '我已经脑补出画面了',
  '救命，太好笑了',
  '这段和前面呼应了',
  '注意这个细节',
  '感觉要出事了',
  '蹲一个解释',
  '这波啊，这波是伏笔',
  '好家伙',
  '不愧是你',
  '直接封神',
  '作者：我埋的伏笔我自己都忘了',
  '读到这里突然安静了',
  '这才是好故事',
  '给作者递笔',
  '我的阅读进度：100%，理解进度：10%',
  '这段我要读三遍',
  '细节控狂喜',
  '好安静的一段',
]

/** 章评素材池 */
export const CHAPTER_COMMENTS = [
  '这一章太顶了',
  '更新了更新了',
  '前排',
  '沙发',
  '第一',
  '作者今天更新得好早',
  '这一章信息量爆炸',
  '我直接一口气读完',
  '求加更',
  '作者不要停',
  '这一章的结尾我给满分',
  '感觉要火',
  '已经推荐给朋友了',
  '这就是我追连载的意义',
  '泪目，致敬',
  '作者是不是偷偷在被窝里写',
  '这一章我可以反复看',
  '蹲下一章',
  '啊这',
  '反转了',
  '我就知道会这样',
  '作者出来挨打（褒义）',
  '看完这一章睡不着了',
  '文笔稳，节奏稳',
  '新人第一次看，被吸引了',
  '这本是我今年看过最好的',
  '有没有人和我一样从第一章追到现在',
  '作者加油',
  '用爱发电，用心写作',
  '这一章的伏笔回收了',
  '好耶',
  '意犹未尽',
  '这一章值得一个推荐票',
  '下一章呢下一章呢',
]

/** 作者回复素材池 */
export const AUTHOR_REPLIES = [
  '谢谢喜欢，下一章更精彩',
  '被你发现了',
  '这里确实埋了伏笔',
  '别急，后面会解释',
  '哈哈哈哈',
  '谢谢支持',
  '放心，刀子管够',
  '你猜',
  '下一章见',
  '收到，这就去写',
]

/** 弹幕素材池 */
export const DANMAKU_LINES = [
  '前方高能',
  '哈哈哈哈',
  '泪目',
  '来了来了',
  '打卡',
  '第一',
  '好家伙',
  '？？？',
  '这里有伏笔',
  '作者出来挨打',
  '太顶了',
  '完结撒花',
  '催更',
  'respect',
  '爷青回',
  '这就是我追更的原因',
  '别刀了',
  '有画面感',
  '截图了',
  '好句',
  '我哭了',
  '注意细节',
  '蹲',
  '神作',
]

const READERS = ['u_r1', 'u_r2', 'u_r3', 'u_r4', 'u_r5', 'u_r6', 'u_r7', 'u_r8', 'u_r9', 'u_r10', 'u_me']

function makeId(chapterId: string, tag: string, n: number): string {
  return `${chapterId}-${tag}-${n}`
}

/** 为一个章节生成确定性的段评 + 章评演示数据 */
export function seedChapterComments(chapter: Chapter, authorId: string): Comment[] {
  const rnd = mulberry32(hashString(`comments:${chapter.id}`))
  const out: Comment[] = []
  // 评论者不包含本书作者本人
  const pool = READERS.filter((id) => id !== authorId)
  const pickReader = () => pool[Math.floor(rnd() * pool.length)] as string

  chapter.paragraphs.forEach((text, i) => {
    const hot = chapter.hot?.[i]
    if (hot) {
      hot.forEach((content, k) => {
        const author = pickReader()
        const id = makeId(chapter.id, `p${i}`, k)
        const createdAt = hoursAgo(4 + rnd() * 200)
        out.push({
          id,
          targetType: 'paragraph',
          targetId: `${chapter.id}:${i}`,
          authorId: author,
          content,
          createdAt,
          likes: Math.floor(20 + rnd() * 480 * (k === 0 ? 1.6 : 1)),
          bookId: chapter.bookId,
          chapterId: chapter.id,
          paraIndex: i,
        })
        // 作者偶尔回复热评
        if (rnd() < 0.3 && k === 0) {
          out.push({
            id: makeId(chapter.id, `p${i}r`, k),
            targetType: 'paragraph',
            targetId: `${chapter.id}:${i}`,
            authorId,
            content: AUTHOR_REPLIES[Math.floor(rnd() * AUTHOR_REPLIES.length)] as string,
            createdAt: hoursAgo(1 + rnd() * 100),
            likes: Math.floor(10 + rnd() * 120),
            replyToId: id,
            replyToUserId: author,
            bookId: chapter.bookId,
            chapterId: chapter.id,
            paraIndex: i,
          })
        }
      })
    }
    // 填充评论：约四成段落有 1-4 条
    const extra = text.length >= 12 && rnd() < 0.42 ? 1 + Math.floor(rnd() * 4) : 0
    for (let k = 0; k < extra; k++) {
      out.push({
        id: makeId(chapter.id, `f${i}`, k),
        targetType: 'paragraph',
        targetId: `${chapter.id}:${i}`,
        authorId: pickReader(),
        content: PARA_COMMENTS[Math.floor(rnd() * PARA_COMMENTS.length)] as string,
        createdAt: hoursAgo(2 + rnd() * 300),
        likes: Math.floor(rnd() * 40),
        bookId: chapter.bookId,
        chapterId: chapter.id,
        paraIndex: i,
      })
    }
  })

  // 章评
  const count = 6 + Math.floor(rnd() * 7)
  for (let k = 0; k < count; k++) {
    const author = pickReader()
    const id = makeId(chapter.id, 'c', k)
    out.push({
      id,
      targetType: 'chapter',
      targetId: chapter.id,
      authorId: author,
      content: CHAPTER_COMMENTS[Math.floor(rnd() * CHAPTER_COMMENTS.length)] as string,
      createdAt: hoursAgo(1 + rnd() * 240),
      likes: Math.floor(rnd() * 160),
      bookId: chapter.bookId,
      chapterId: chapter.id,
    })
    if (rnd() < 0.2) {
      out.push({
        id: makeId(chapter.id, 'cr', k),
        targetType: 'chapter',
        targetId: chapter.id,
        authorId,
        content: AUTHOR_REPLIES[Math.floor(rnd() * AUTHOR_REPLIES.length)] as string,
        createdAt: hoursAgo(rnd() * 120),
        likes: Math.floor(rnd() * 60),
        replyToId: id,
        replyToUserId: author,
        bookId: chapter.bookId,
        chapterId: chapter.id,
      })
    }
  }

  return out
}

/** 为一个章节生成确定性的弹幕演示数据 */
export function seedChapterDanmaku(chapter: Chapter): Danmaku[] {
  const rnd = mulberry32(hashString(`danmaku:${chapter.id}`))
  const count = 14 + Math.floor(rnd() * 10)
  const out: Danmaku[] = []
  for (let k = 0; k < count; k++) {
    out.push({
      id: `${chapter.id}-dm-${k}`,
      chapterId: chapter.id,
      paraIndex: Math.floor(rnd() * chapter.paragraphs.length),
      text: DANMAKU_LINES[Math.floor(rnd() * DANMAKU_LINES.length)] as string,
      authorId: READERS[Math.floor(rnd() * READERS.length)] as string,
      createdAt: hoursAgo(rnd() * 300),
    })
  }
  return out
}
