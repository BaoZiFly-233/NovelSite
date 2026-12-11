import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

/**
 * 朗读（Web Speech API）。浏览器原生能力，不需要后端。
 * 从指定段落开始朗读到本章结束。
 */
export function useTts(paragraphs: string[], rate: number) {
  const [speaking, setSpeaking] = useState(false)
  const [startIndex, setStartIndex] = useState(0)
  const supported = useSyncExternalStore(
    () => () => {},
    () => typeof window !== 'undefined' && 'speechSynthesis' in window,
    () => false,
  )

  const stop = useCallback(() => {
    if (!supported) return
    window.speechSynthesis.cancel()
    setSpeaking(false)
  }, [supported])

  const speakFrom = useCallback(
    (index: number) => {
      if (!supported) return
      window.speechSynthesis.cancel()
      const text = paragraphs.slice(index).join('\n')
      if (!text.trim()) return
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'zh-CN'
      u.rate = rate
      u.onend = () => setSpeaking(false)
      u.onerror = () => setSpeaking(false)
      window.speechSynthesis.speak(u)
      setSpeaking(true)
      setStartIndex(index)
    },
    [supported, paragraphs, rate],
  )

  useEffect(() => {
    return () => {
      if (supported) window.speechSynthesis.cancel()
    }
  }, [supported, paragraphs])

  return { supported, speaking, startIndex, speakFrom, stop }
}
