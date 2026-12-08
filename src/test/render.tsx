import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '@/App'
import { AuthProvider } from '@/hooks/useAuth'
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
