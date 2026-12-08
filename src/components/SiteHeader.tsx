import { Link } from 'react-router-dom'
import { Building2, LogOut, ShieldCheck } from 'lucide-react'
import { buttonVariants, Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { APP_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'

export function SiteHeader({ className }: { className?: string }) {
  const auth = useAuth()
  return (
    <header className={cn('border-b border-slate-200 bg-white print:hidden', className)}>
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-4">
        <Link to="/" className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="grid size-8 place-items-center rounded-lg bg-emerald-700 text-white">
            <ShieldCheck className="size-4" aria-hidden />
          </span>
          {APP_NAME}
        </Link>
        <nav aria-label="Account" className="flex items-center gap-2">
          {auth.status === 'signed_in' ? (
            <>
              <Link to="/properties" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                <Building2 aria-hidden /> My Properties
              </Link>
              <Button type="button" variant="outline" size="sm" onClick={() => void auth.signOut()}>
                <LogOut aria-hidden /> <span className="hidden sm:inline">Sign out</span>
              </Button>
            </>
          ) : (
            <Link to="/signin" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              Sign In
            </Link>
          )}
        </nav>
      </div>
    </header>
  )
}
