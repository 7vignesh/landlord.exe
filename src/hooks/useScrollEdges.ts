import { useCallback, useRef } from 'react'

/**
 * For a horizontal `.scroll-strip`: marks the element with `data-more-start` / `data-more-end` while content is hidden
 * on that side, so CSS can fade the edge and show that the strip scrolls. Writes attributes directly, no re-render.
 */
export function useScrollEdges<T extends HTMLElement>() {
  const cleanup = useRef<(() => void) | null>(null)
  return useCallback((el: T | null) => {
    cleanup.current?.()
    cleanup.current = null
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      el.toggleAttribute('data-more-start', el.scrollLeft > 2)
      el.toggleAttribute('data-more-end', max - el.scrollLeft > 2)
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    cleanup.current = () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  }, [])
}
