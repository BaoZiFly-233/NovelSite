export function splitChapterTitle(title: string) {
  const match = /^(第[〇零一二三四五六七八九十百千万两\d]+[章话回节]|序章|终章|Mission\s+\d+)[\s:：、，·—-]+(.+)$/iu.exec(title)
  return match ? { label: match[1], name: match[2] } : { label: '', name: title }
}
