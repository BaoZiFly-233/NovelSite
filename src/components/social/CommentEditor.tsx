import Document from '@tiptap/extension-document'
import { Node, type JSONContent } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { assetUrl } from '@/lib/api'
import { stickerSlot, tiebaFaces, type CommentMedia } from '../../../shared/contracts/comment'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useImperativeHandle, type Ref } from 'react'

export interface CommentEditorHandle {
  insert: (url: string) => boolean
  clear: () => void
}

export interface EditorProps {
  ref: Ref<CommentEditorHandle>
  initial: string
  stickers: CommentMedia[]
  placeholder: string
  disabled: boolean
  autoFocus: boolean
  onText: (text: string, media: CommentMedia[]) => void
  onSubmit: () => void
  onFiles: (files: File[]) => void
}

const Face = Node.create({
  name: 'face', inline: true, group: 'inline', atom: true, selectable: false,
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations({ doc, selection }) {
          if (!selection.empty || !(selection instanceof TextSelection)) return null
          const { $from, from } = selection
          const after = $from.nodeBefore?.type.name === 'face'
          if (!after && $from.nodeAfter?.type.name !== 'face') return null
          const start = after ? from - 1 : from
          return DecorationSet.create(doc, [Decoration.node(start, start + 1, {
            'data-face-caret': after ? 'after' : 'before',
          })])
        },
        handleDOMEvents: {
          compositionstart(view) { view.dom.classList.add('is-composing') },
          compositionend(view) { view.dom.classList.remove('is-composing') },
          blur(view) { view.dom.classList.remove('is-composing') },
        },
      },
    })]
  },
  addAttributes: () => ({ url: { default: '' } }),
  renderHTML({ node }) {
    const url = node.attrs.url as string
    return ['span', { class: 'comment-face-anchor' },
      ['img', { class: 'comment-inline-face', src: assetUrl(url), alt: tiebaFaces.get(url) ?? '表情', draggable: 'false' }]]
  },
  renderText: ({ node }) => `[${tiebaFaces.get(node.attrs.url) ?? '表情'}]`,
})

function documentFor(initial: string, stickers: CommentMedia[]) {
  let index = 0
  return { type: 'doc', content: initial.split('\n').map(line => {
    const content: JSONContent[] = []
    line.split(stickerSlot).forEach((part, position) => {
      if (position) content.push({ type: 'face', attrs: { url: stickers[index++]?.url } })
      if (part) content.push({ type: 'text', text: part })
    })
    return { type: 'paragraph', content }
  }) }
}

export default function CommentEditor({ ref, initial, stickers, placeholder, disabled, autoFocus, onText, onSubmit, onFiles }: EditorProps) {
  const editor = useEditor({
    immediatelyRender: false,
    injectCSS: false,
    autofocus: autoFocus ? 'end' : false,
    extensions: [Document, Paragraph, Text, Face, UndoRedo, Placeholder.configure({ placeholder })],
    content: documentFor(initial, stickers),
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': placeholder, class: 'comment-editor' },
      handleKeyDown(view, event) {
        if (view.composing || event.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return false
        onSubmit()
        return true
      },
      handlePaste(_view, event) {
        const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'))
        if (!files.length) return false
        onFiles(files)
        return true
      },
    },
    onUpdate: ({ editor: current }) => {
      const media: CommentMedia[] = []
      const lines: string[] = []
      current.state.doc.forEach(paragraph => {
        let line = ''
        paragraph.forEach(node => {
          if (node.type.name === 'face') {
            media.push({ kind: 'sticker', url: node.attrs.url })
            line += stickerSlot
          } else line += node.textContent.replaceAll(stickerSlot, '')
        })
        lines.push(line)
      })
      onText(lines.join('\n'), media)
    },
  })
  useEffect(() => { editor?.setEditable(!disabled, false) }, [editor, disabled])
  useImperativeHandle(ref, () => ({
    insert: url => editor?.chain().focus().insertContent({ type: 'face', attrs: { url } }).run() ?? false,
    clear: () => { editor?.commands.clearContent(false) },
  }), [editor])
  return <EditorContent editor={editor} />
}
