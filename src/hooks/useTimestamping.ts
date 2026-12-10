import { useEffect, useState } from 'react'
import { timestampingAvailable } from '@/lib/tsa/client'

/**
 * Whether new captures can get an independent RFC 3161 timestamp: true only when the server reports a configured time
 * authority. The demo makes no network requests, so it is always false there. `undefined` while unknown.
 */
export function useTimestampingAvailable(isDemo: boolean): boolean | undefined {
  const [available, setAvailable] = useState<boolean | undefined>(isDemo ? false : undefined)
  useEffect(() => {
    if (isDemo) return
    let active = true
    timestampingAvailable().then(
      (v) => active && setAvailable(v),
      () => active && setAvailable(false),
    )
    return () => {
      active = false
    }
  }, [isDemo])
  return available
}