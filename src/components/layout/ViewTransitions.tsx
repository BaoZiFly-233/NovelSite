import { useEffect } from 'react'
import { useLocation, useNavigation } from 'react-router-dom'

import { clearCoverTransition } from '@/lib/route-motion'

/** Release the source marker on commit, cancellation or unmount. */
export function ViewTransitions() {
  const location = useLocation()
  const { state } = useNavigation()

  useEffect(() => {
    if (state === 'idle') clearCoverTransition()
  }, [location.key, state])

  useEffect(() => clearCoverTransition, [])
  return null
}
