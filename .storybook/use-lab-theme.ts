import { useLayoutEffect } from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'
import type { ColorTheme } from '@/lib/color-themes'
import { motionStyles } from '@/motion/tokens'

// The demo lives in Storybook's preview iframe. Do not read/write the site's preference stores.
export function useLabTheme(dark: boolean, motion: boolean, color: ColorTheme = 'sky') {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  useLayoutEffect(() => {
    const root = document.documentElement
    const previous = {
      theme: root.dataset.theme,
      motion: root.dataset.motion,
      dark: root.classList.contains('dark'),
    }
    const styles = Object.keys(motionStyles).map(name => [name, root.style.getPropertyValue(name)])
    for (const [name, value] of Object.entries(motionStyles)) root.style.setProperty(name, value)
    return () => {
      if (previous.motion) root.dataset.motion = previous.motion
      else delete root.dataset.motion
      if (previous.theme) root.dataset.theme = previous.theme
      else delete root.dataset.theme
      root.classList.toggle('dark', previous.dark)
      for (const [name, value] of styles) root.style.setProperty(name, value)
    }
  }, [])
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = color
    root.dataset.motion = motion && !reduced ? 'full' : 'off'
    root.classList.toggle('dark', dark)
  }, [color, dark, motion, reduced])
  return reduced
}
