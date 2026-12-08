import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * An object URL for a blob that is set from the event that picked the blob (not from an effect).
 * The previous URL is revoked on every change and the last one on unmount.
 */
export function useObjectUrl(): [string, (blob: Blob | null) => void] {
  const [url, setUrl] = useState('')
  const current = useRef('')

  const set = useCallback((blob: Blob | null) => {
    if (current.current) URL.revokeObjectURL(current.current)
    current.current = blob ? URL.createObjectURL(blob) : ''
    setUrl(current.current)
  }, [])

  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current)
      current.current = ''
    },
    [],
  )

  return [url, set]
}
