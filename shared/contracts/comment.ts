export const circleTopics = ['求书', '推书', '人物讨论', '作品讨论', '作者交流', '完结评价'] as const
export const circleSearchLimit = 100

export interface CircleDiscussion {
  id: string
  bookId: string
  title: string
  ownerId: string
  chapterId: string
  chapterTitle: string
  name: string
  topic: string
  content: string
  createdAt: string
}

export interface CommentMedia {
  url: string
  kind: 'image' | 'sticker'
}

export const commentMediaLimit = (type: string) => type === 'paragraph' ? 1 : 3
export const stickerSlot = '\uFFFC'
export const stickerLimit = 12

export function inlineComment(content: string, media: CommentMedia[] = []) {
  const slots = content.split(stickerSlot).length - 1
  return { text: content, stickers: media.slice(0, slots), images: media.slice(slots) }
}

const faces = {
  antic: '滑稽', laugh: '大笑', joy: '笑哭', vomit_water: '喷', sob: '大哭', wink: '眨眼', cry: '流泪', dizzy_face: '晕',
  heart_eyes: '花心', huge_sweat: '狂汗', rage: '怒', satisfied: '满意', sleep: '睡觉', smirk: '阴险', sunglasses: '酷',
  sweat: '汗', vomit: '吐', lovely: '可爱', angry: '生气', annoyed: '不高兴', awkward: '尴尬', cute: '乖', pick_nose: '挖鼻',
  shy: '害羞', yum: '馋', grievance: '委屈', chuckle: '偷笑', crazy: '抓狂', hurt: '受伤', look_down: '鄙视', rolling_eyes: '白眼',
  agree: '认同', sorry: '抱歉', surprised: '惊讶', wow: '哇', doubt: '疑问', thumbsup: '赞', v: '胜利', metal: '摇滚', ok: '好的',
  heart: '爱心', red_scarf: '红领巾', sofa: '沙发', moon: '月亮', pill: '药丸', rainbow: '彩虹', rose: '玫瑰', shit: '便便',
  banana: '香蕉', toilet_paper: '纸巾', cake: '蛋糕', gift: '礼物', candle: '蜡烛', coffee: '咖啡',
}
export const tiebaFaces = new Map(Object.entries(faces).map(([key, label]) => [`/tieba/tieba_${key}.png`, label]))

export const replyPreviewSize = 2
export const replyPageSize = 10

export type DiscussionItem<Item> = Item & { replyCount: number }

export interface DiscussionPage<Item> {
  items: DiscussionItem<Item>[]
  previews: DiscussionItem<Item>[]
  path: DiscussionItem<Item>[]
  total: number
  hasMore: boolean
}
