import { NavLink } from 'react-router-dom'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { WorkspaceView } from '@/lib/repo'
import { stepCompletion, stepsFor } from '@/lib/workspaceSteps'

/** The four-step workspace progress bar. Each step is a link; on phones the strip scrolls inside itself. */
export function WorkspaceStepper({ ws }: { ws: WorkspaceView }) {
  const done = stepCompletion(ws)
  const steps = stepsFor(ws.mode)
  return (
    <nav aria-label="Property sections" className="print:hidden">
      <ol className="scroll-strip -mx-4 flex snap-x scroll-px-4 gap-1 overflow-x-auto px-4 py-1 sm:mx-0 sm:scroll-px-0 sm:px-0">
        {steps.map((step, i) => (
          <li key={step.to} className="flex shrink-0 snap-start items-center gap-1">
            <NavLink
              to={step.to}
              className={({ isActive }) =>
                cn(
                  'group relative flex h-11 items-center gap-2 rounded-lg px-2.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 ease-out',
                  isActive ? 'bg-sheet text-ink ring-1 ring-hairline' : 'text-ink-3 hover:bg-muted hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'figure grid size-6 place-items-center rounded-full border text-[11px] font-medium transition-colors duration-150',
                      isActive ? 'border-signal bg-signal text-white' : done[step.to] ? 'border-ink bg-ink text-paper' : 'border-hairline bg-sheet text-ink-3',
                    )}
                    aria-hidden
                  >
                    {done[step.to] && !isActive ? <Check className="size-3.5" /> : String(i + 1).padStart(2, '0')}
                  </span>
                  {step.label}
                  {done[step.to] && <span className="sr-only"> (done)</span>}
                  {isActive && <span className="absolute inset-x-2.5 -bottom-[7px] h-0.5 rounded-full bg-signal" aria-hidden />}
                </>
              )}
            </NavLink>
            {i < steps.length - 1 && <span className="h-px w-4 shrink-0 bg-hairline sm:w-6" aria-hidden />}
          </li>
        ))}
      </ol>
    </nav>
  )
}
