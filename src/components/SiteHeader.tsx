import { Link, NavLink } from 'react-router-dom'
import { Building2, FileCheck2, LogOut } from 'lucide-react'
import { Wordmark } from '@/components/BrandMark'
import { ThemeToggle } from '@/components/ThemeToggle'
import { buttonVariants, Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'

/**
 * Global header. Desktop: wordmark, Verify, theme, account. Mobile: the same items as 44px icon buttons with
 * accessible names, so nothing is hidden behind a menu.
 */
export function SiteHeader({ className, wide = false }: { className?: string; wide?: boolean }) {
  const auth = useAuth()
  const navItem = ({ isActive }: { isActive: boolean }) =>
    cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'h-11 min-w-11 px-2.5 sm:h-9 sm:px-3', isActive && 'bg-muted text-ink')
  return (
    <header className={cn('sticky top-0 z-30 border-b border-hairline bg-paper/90 pt-[env(safe-area-inset-top)] backdrop-blur-md print:hidden', className)}>
      <div className={cn('mx-auto flex h-14 w-full items-center justify-between gap-2 px-4 sm:h-16 sm:px-6', wide ? 'max-w-7xl' : 'max-w-6xl')}>
        <Link to="/" className="flex min-h-11 items-center rounded-lg text-[17px] sm:text-[19px]" aria-label="landlord.exe home">
          <Wordmark compact={auth.status === 'signed_in' ? 'sm' : true} />
        </Link>
        <div className="flex items-center gap-1 sm:gap-2">
          <nav aria-label="Main" className="flex items-center gap-0.5 sm:gap-1">
            <NavLink to="/verify" aria-label="Verify a bundle" className={navItem}>
              <FileCheck2 aria-hidden /> <span className="hidden md:inline">Verify</span>
            </NavLink>
            {auth.status === 'signed_in' && (
              <NavLink to="/properties" aria-label="My Properties" className={navItem}>
                <Building2 aria-hidden /> <span className="hidden md:inline">My Properties</span>
              </NavLink>
            )}
          </nav>
          <ThemeToggle />
          {auth.status === 'signed_in' ? (
            <Button type="button" variant="outline" size="sm" className="h-11 min-w-11 px-2.5 sm:h-9 sm:px-3" aria-label="Sign out" onClick={() => void auth.signOut()}>
              <LogOut aria-hidden /> <span className="hidden md:inline">Sign out</span>
            </Button>
          ) : (
            <Link to="/signin" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-11 px-3 sm:h-9')}>
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  )
}
