import { useEffect, useState } from 'react'

const isoNow = () => new Date().toISOString()

/**
 * The current time as an ISO string, refreshed every `intervalMs`. Components that derive
 * time-based state (such as the landlord acknowledgement window) read it here instead of
 * calling `Date` during render, so renders stay pure and the value still moves forward.
 */
export function useNow(intervalMs = 60_000): string {
  const [now, setNow] = useState(isoNow)
  useEffect(() => {
    const id = setInterval(() => setNow(isoNow()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/** The time a document was generated: fixed for the life of the component. */
export function useGeneratedAt(): string {
  const [at] = useState(isoNow)
  return at
}
