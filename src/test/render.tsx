import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '@/App'
import { AuthProvider } from '@/components/AuthProvider'
import { resetDemo } from '@/lib/repo'

/** Renders the whole app at a route, as a visitor with no account (the backend is not configured in tests). */
export function renderApp(path: string) {
  resetDemo()
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
}

export const DEMO = '/property/demo-unit-4b'

/**
 * Warms Vite's module cache for the lazily loaded pages, so the first test that opens a page
 * does not spend Testing Library's wait budget on a cold transform. Call it from beforeAll.
 */
export async function preloadPages() {
  await Promise.all([
    import('@/pages/SignIn'),
    import('@/pages/Properties'),
    import('@/pages/Baseline'),
    import('@/pages/MoveOut'),
    import('@/pages/Audit'),
    import('@/pages/Report'),
    import('@/pages/Share'),
    import('@/pages/Verify'),
    import('@/pages/Evidence'),
    import('@/pages/Start'),
  ])
}