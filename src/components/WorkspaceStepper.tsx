import { NavLink } from 'react-router-dom'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { WorkspaceView } from '@/lib/repo'
import { stepCompletion, stepsFor } from '@/lib/workspaceSteps'

/**
 * Workspace stages. One list in the DOM, laid out two ways:
 *  - phones and tablets: a full-width row of equal tabs (number above a short label), so every stage is visible
 *    and nothing is cut off at 320px;
 *  - desktop (lg): a vertical list in the sidebar with the full labels.
 * Each tab's accessible name is its visible label (WCAG 2.5.3), plus ", done" for screen readers when its work is complete.
 */
export function WorkspaceStepper({ ws }: { ws: WorkspaceView }) {
  const done = stepCompletion(ws)
  const steps = stepsFor(ws.mode)
  return (
    <nav aria-label="Property sections" className="print:hidden">
      <ol
        className="grid gap-1 rounded-2xl border border-hairline bg-sheet p-1 lg:grid-cols-1! lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0"
        // Each tab is at least as wide as its label, so a word like "Deductions" never breaks; spare width is shared.
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(max-content, 1fr))` }}
      >
        {steps.map((step, i) => (
          <li key={step.to} className="min-w-0">
            <NavLink
              to={step.to}
              className={({ isActive }) =>
                cn(
                  'group flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-xs font-semibold transition-colors duration-150',
                  'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  'lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-left lg:text-sm',
                  isActive ? 'bg-ink text-paper lg:bg-sheet lg:text-ink lg:ring-1 lg:ring-hairline' : 'text-ink-3 hover:bg-muted hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'figure grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-medium',
                      isActive ? 'bg-lime text-on-lime' : done[step.to] ? 'bg-ink text-paper' : 'border border-strong text-ink-3',
                    )}
                    aria-hidden
                  >
                    {done[step.to] && !isActive ? <Check className="size-3.5" /> : String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[11px] leading-tight whitespace-nowrap min-[360px]:text-xs lg:hidden">{step.short}</span>
                  <span className="hidden lg:inline">{step.label}</span>
                  {done[step.to] && <span className="sr-only">, done</span>}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ol>
    </nav>
  )
}
