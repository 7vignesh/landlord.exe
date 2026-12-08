import { Link } from 'react-router-dom'
import { Building2, LogOut } from 'lucide-react'
import { BrandMark } from '@/components/BrandMark'
import { ThemeToggle } from '@/components/ThemeToggle'
import { buttonVariants, Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { APP_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'

export function SiteHeader({ className }: { className?: string }) {
  const auth = useAuth()
  return (
    <header className={cn('border-b border-hairline bg-paper/90 backdrop-blur-sm print:hidden', className)}>
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 text-[15px] font-bold tracking-[-0.02em] text-ink">
          <BrandMark />
          {APP_NAME}
        </Link>
        <div className="flex items-center gap-2">
        <ThemeToggle />
        <nav aria-label="Account" className="flex items-center gap-1.5">
          {auth.status === 'signed_in' ? (
            <>
              <Link to="/properties" aria-label="My Properties" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                <Building2 aria-hidden /> <span className="hidden sm:inline">My Properties</span>
              </Link>
              <Button type="button" variant="outline" size="sm" aria-label="Sign out" onClick={() => void auth.signOut()}>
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
      </div>
    </header>
  )
}
