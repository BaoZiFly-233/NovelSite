import './default-cover.css'

export const coverArtwork = '/brand/default-cover.jpg'

export function DefaultCover({ title, author, priority }: { title: string; author: string; priority?: boolean }) {
  const length = Array.from(title).length
  return <span className="breeze-jacket" role="img" aria-label={`${title} 默认封面 · ${author}`}>
    <img src={coverArtwork} alt="" width="768" height="768" draggable={false} loading={priority ? 'eager' : 'lazy'} decoding="async" />
    <span className="jacket-type">
      <strong data-length={length > 18 ? 'extended' : length > 6 ? 'long' : 'short'}>{title}</strong>
      <span>{author}</span>
    </span>
  </span>
}
