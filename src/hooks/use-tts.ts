import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export function useTts(paragraphs: string[], rate: number) {
  const [speaking, setSpeaking] = useState(false)
  const [paused, setPaused] = useState(false)
  const [startIndex, setStartIndex] = useState(0)
  const [currentIndex, setCurrentIndex] = useState<number | null>(null)
  const [sleepUntil, setSleepUntil] = useState<number | null>(null)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const generation = useRef(0)
  const sleepDeadline = useRef<number | null>(null)
  const rateRef = useRef(rate)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const supported = useSyncExternalStore(
    () => () => {},
    () => typeof window !== 'undefined' && 'speechSynthesis' in window,
    () => false,
  )

  useEffect(() => { rateRef.current = rate }, [rate])

  const stop = useCallback(() => {
    generation.current += 1
    if (supported) window.speechSynthesis.cancel()
    utteranceRef.current = null
    setSpeaking(false)
    setPaused(false)
    setCurrentIndex(null)
    setSleepUntil(null)
    sleepDeadline.current = null
    setRemainingSeconds(0)
  }, [supported])

  const speakFrom = useCallback((index: number) => {
    if (!supported) return
    generation.current += 1
    const session = generation.current
    window.speechSynthesis.cancel()
    const first = Math.max(0, Math.min(paragraphs.length - 1, index))
    const speak = (paragraphIndex: number) => {
      if (generation.current !== session) return
      if (sleepDeadline.current && Date.now() >= sleepDeadline.current) { stop(); return }
      while (paragraphIndex < paragraphs.length && !paragraphs[paragraphIndex]?.trim()) paragraphIndex += 1
      if (paragraphIndex >= paragraphs.length) { stop(); return }
      const utterance = new SpeechSynthesisUtterance(paragraphs[paragraphIndex])
      utteranceRef.current = utterance
      utterance.lang = 'zh-CN'
      utterance.rate = rateRef.current
      utterance.onstart = () => { if (generation.current === session) setCurrentIndex(paragraphIndex) }
      utterance.onend = () => speak(paragraphIndex + 1)
      utterance.onerror = () => { if (generation.current === session) stop() }
      window.speechSynthesis.speak(utterance)
    }
    setStartIndex(first)
    setCurrentIndex(first)
    setPaused(false)
    setSpeaking(true)
    speak(first)
  }, [supported, paragraphs, stop])

  const togglePause = useCallback(() => {
    if (!supported || !speaking) return
    if (paused) window.speechSynthesis.resume()
    else window.speechSynthesis.pause()
    setPaused(!paused)
  }, [supported, speaking, paused])

  const setSleepTimer = useCallback((minutes: number) => {
    const seconds = Math.max(0, minutes * 60)
    setRemainingSeconds(seconds)
    sleepDeadline.current = seconds ? Date.now() + seconds * 1000 : null
    setSleepUntil(sleepDeadline.current)
  }, [])

  useEffect(() => {
    if (!sleepUntil) return
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((sleepUntil - Date.now()) / 1000))
      setRemainingSeconds(seconds)
      if (!seconds) stop()
    }
    const timer = window.setInterval(tick, 1000)
    const onVisibility = () => { if (!document.hidden) tick() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility) }
  }, [sleepUntil, stop])

  useEffect(() => {
    return () => {
      generation.current += 1
      if (supported) window.speechSynthesis.cancel()
      utteranceRef.current = null
      setSpeaking(false)
      setPaused(false)
      setCurrentIndex(null)
      setSleepUntil(null)
      sleepDeadline.current = null
      setRemainingSeconds(0)
    }
  }, [supported, paragraphs])

  return { supported, speaking, paused, startIndex, currentIndex, speakFrom, stop, togglePause, setSleepTimer, remainingSeconds }
}
