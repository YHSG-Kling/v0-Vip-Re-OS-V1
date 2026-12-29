'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import type { NavItem } from '@/app/types/navigation'
import * as Icons from 'lucide-react'

interface MobileBottomNavProps {
  items: NavItem[]
}

export function MobileBottomNav({ items }: MobileBottomNavProps) {
  const pathname = usePathname()

  const getIcon = (iconName?: string) => {
    if (!iconName) return null
    const IconComponent = (Icons as any)[iconName]
    return IconComponent ? <IconComponent className="w-5 h-5" aria-hidden="true" /> : null
  }

  // Lane 90D (test:rendered-empty-states): no items rendered an 80px white bar
  // over the page content with nothing in it.
  if (items.length === 0) return null

  const activeId = items.find((i) => i.href && pathname === i.href)?.id ?? null
  return (
    // pb-[env(safe-area-inset-bottom)] — keep tap targets above the iOS home
    // indicator when installed as a PWA (root viewport uses viewport-fit=cover).
    // data-mobile-bottom-nav — read by app/globals.css (the launcher dock): below lg the floating launchers sit ABOVE this
    // bar (its height + a gap) instead of on its "More" tab (wave 159 round QZ, lane FC).
    <nav aria-label="Mobile" data-mobile-bottom-nav="" className="flex items-center justify-around gap-1 min-h-20 bg-card px-2 pb-[env(safe-area-inset-bottom)]">
      {items.map((item) => {
        if (!item.href) return null
        // ONE active tab. Two bars (compliance, coordinator) give "Dashboard" and "More" the same href, and matching every
        // tab on its href lit both at once (wave 159 round QZ, integrator, from lane TC's cross-lane note): the first tab
        // whose href is this page is the active one.
        const isActive = item.id === activeId
        return (
          <Link
            key={item.id}
            href={item.href}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'flex min-h-touch flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {getIcon(item.icon)}
            <span className="text-xs font-medium">{item.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}
