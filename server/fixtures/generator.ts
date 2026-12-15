import type { Book, Chapter } from '../../src/types/index.ts'
import { cnNum, countWords, hashString, mulberry32 } from './helpers.ts'
import { daysAgo } from './helpers.ts'

/**
 * 演示章节生成器。
 * 非主打书（以及主打书未手写的章节）用下面的「三段式」素材池拼出可读的章节，
 * 这样全站任何一本书点进去都能阅读。占位符会被书目的 hero / place / item 替换。
 */
const OPENING = [
  '清晨的第一缕光落在{place}的时候，{hero}已经醒了很久。',
  '昨夜下过雨，青石板上还留着水痕，踩上去有一点凉。',
  '{item}就放在触手可及的地方。{hero}看了它很久，没有伸手。',
  '远处传来钟声，一声，两声，三声。{place}的早晨总是从这三声开始。',
  '有人推门进来，带进一股外面的风。',
  '“你早就知道了，对不对？”那人问。',
  '{hero}没有回答。',
  '沉默有时候比承认更诚实。',
  '{item}在光里泛着一点冷光，像是也在等一个答案。',
  '“这件事，”{hero}终于开口，“说来话长。”',
  '那人坐了下来。窗外的天色一点点亮起来，把两个人的影子拉得很长。',
  '故事是从三年前开始的。',
]

const PAST = [
  '那时候{place}还不叫{place}，{hero}也不认识自己。',
  '一切都始于一个不起眼的傍晚。',
  '有人敲了三下门。',
  '{hero}去开门，门外站着一个陌生人，递过来一样东西——正是{item}。',
  '“替我保管。”陌生人只说了这四个字。',
  '然后他就走了，走得像是从来没有来过。',
  '从那天起，{place}的夜晚就多了一盏不肯熄的灯。',
  '{hero}常常在半夜醒来，听着风穿过屋檐的声音。',
  '有人在暗处看着这一切。',
  '只是那时候，{hero}还不知道。',
  '后来{place}的人渐渐少了。',
  '少了的人去了哪里，没有人问。',
]

const ENDING = [
  '而现在，{hero}知道了。',
  '“所以，”那人问，“你打算怎么办？”',
  '{hero}把{item}握在手里。',
  '“先看看，”他说，“这世上到底有多少人，在等同一个答案。”',
  '那人笑了。',
  '“我就知道你会这么说。”',
  '门外的风停了。',
  '{place}的钟声又响了起来，这一次是四声。',
  '四声之后，天彻底亮了。',
  '{hero}推门走出去。{item}在怀里，隔着衣服，也能感觉到它的重量。',
  '远处有人在喊他的名字。',
  '他没有回头。',
]

const TITLES = [
  '风起',
  '暗流',
  '故人来',
  '夜雨',
  '灯下',
  '旧事',
  '归途',
  '长街',
  '无名信',
  '落子',
  '潮声',
  '纸上',
  '尘埃',
  '远客',
  '落日',
  '空城',
  '一诺',
  '残局',
  '回声',
  '候鸟',
  '深处',
  '门前',
  '渡口',
  '白露',
  '寒山',
  '寄信',
  '拾光',
  '逆风',
  '半夜',
  '窗口',
  '影子',
  '钥匙',
  '钟声',
  '长夜',
  '昨日',
  '明日',
  '边缘',
  '起点',
  '无声处',
  '第二封信',
  '半盏茶',
  '纸上烟',
  '不速之客',
  '雨停之前',
  '灯火可亲',
  '旧友',
  '新雪',
  '一个人的城',
]

function fill(text: string, book: Book): string {
  return text
    .replaceAll('{hero}', book.hero ?? '他')
    .replaceAll('{place}', book.place ?? '这里')
    .replaceAll('{item}', book.item ?? '它')
}

function subset<T>(arr: T[], count: number, rnd: () => number): T[] {
  const idx = arr.map((_, i) => i)
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    const t = idx[i] as number
    idx[i] = idx[j] as number
    idx[j] = t
  }
  const chosen = idx.slice(0, count).sort((a, b) => a - b)
  return chosen.map((i) => arr[i] as T)
}

export function generateChapter(book: Book, index: number): Chapter {
  const rnd = mulberry32(hashString(`${book.id}:${index}`))
  const paragraphs = [
    ...subset(OPENING, 4, rnd),
    ...subset(PAST, 4 + Math.floor(rnd() * 2), rnd),
    ...subset(ENDING, 4, rnd),
  ].map((p) => fill(p, book))

  const title = TITLES[Math.floor(rnd() * TITLES.length)] ?? '无名'

  return {
    id: `${book.id}-c${index + 1}`,
    bookId: book.id,
    index,
    title: `第${cnNum(index + 1)}章 ${title}`,
    paragraphs,
    wordCount: countWords(paragraphs.join('')),
    publishedAt: daysAgo(Math.max(0, Math.round((book.chapters - 1 - index) * 2.5))),
    isDemo: true,
  }
}
