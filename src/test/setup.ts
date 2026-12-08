// Browser APIs that jsdom lacks but Radix UI and the app touch. No effect in the node environment.
if (typeof window !== 'undefined') {
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.ResizeObserver ??= RO as unknown as typeof ResizeObserver
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
  // jsdom has no object URLs. Hand out unique fake ones so images and revocation work in tests.
  let n = 0
  URL.createObjectURL ??= () => `blob:test-${++n}`
  URL.revokeObjectURL ??= () => {}
}