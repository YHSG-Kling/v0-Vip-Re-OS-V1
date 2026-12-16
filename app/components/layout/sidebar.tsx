'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import type { NavigationConfig, NavItem, BadgeCounts } from '@/app/types/navigation'
import type { UserContext } from '@/app/types/roles'
import { ChevronDown } from 'lucide-react'
import * as Icons from 'lucide-react'
import { groupNavigationByJourney } from '@/app/config/navigation-config'
// WAVE 159 (159I, OC-27): the rail names the product by its ONE configurable name (the neutral default), never "VIP Agents".
import { DEFAULT_PRODUCT_BRAND } from '@/lib/platform/product-brand'

interface SidebarProps {
  navigation: NavigationConfig
  userContext: UserContext
  /** Live badge counts resolved from the DB — show badge only when count > 0 */
  badgeCounts?: Partial<BadgeCounts>
  tenantName?: string | null // the session tenant's name (badge route: brokerages.name of the caller's own brokerage) — QZ/FC
  tenantLogoUrl?: string | null // the same row's logo_url, https or same-origin only (badge route) — round QZ screen loop
}

/** The brand tile's letters: the tenant's own initials (first letters of its first two words, "Larkhaven Realty Group" → "LR"),
 *  or the product's initial when no tenant name was read — the reviewer saw the product's "R" on every tenant's rail. */
export function brandTileInitials(tenantName: string | null | undefined, productName: string): string {
  const words = String(tenantName ?? '').trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w))
  if (!words.length) return productName.trim().charAt(0).toUpperCase()
  return words.slice(0, 2).map((w) => w.replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase()).join('')
}

const pathOf = (href: string) => href.split('?')[0].replace(/\/+$/, '') || '/'

/** The one menu destination the current page belongs to: the deepest href equal to the path or an ancestor of it. */
function activeHrefFor(pathname: string, items: readonly NavItem[]): string | null {
  const here = pathOf(pathname || '/')
  let best: string | null = null
  const visit = (list: readonly NavItem[] | undefined) => {
    for (const item of list ?? []) {
      if (item.href) {
        const p = pathOf(item.href)
        if ((here === p || (p !== '/' && here.startsWith(p + '/'))) && (!best || p.length > pathOf(best).length)) best = item.href
      }
      visit(item.children)
    }
  }
  visit(items)
  return best
}

const containsHref = (item: NavItem, href: string | null): boolean =>
  !!href && (item.href === href || (item.children ?? []).some((c) => containsHref(c, href)))

/**
 * The workspace menu (wave 159, lane 159K1): the person's ONE navigation (getNavigationForRole → scopeNavigation, decided by
 * AppShell) drawn on the navy rail under the seven journeys, Home first and Your account last. Grouping never adds or
 * removes an item — app/config/navigation-config.ts groupNavigationByJourney is lossless and scripts/wave159-k1-guard.ts
 * holds it so. A customer's or partner's short portal menu stays flat. Every section is a labelled heading, the current
 * page carries aria-current, a group is a real button with aria-expanded, and focus is always visible on the navy.
 */
export function Sidebar({ navigation, userContext, badgeCounts = {}, tenantName = null, tenantLogoUrl = null }: SidebarProps) {
  const pathname = usePathname()
  const items = navigation.sidebarItems
  const activeHref = activeHrefFor(pathname, items)
  // A group holding the current page starts open, so the person can see where they are.
  const [expandedItems, setExpandedItems] = useState<Set<string>>(
    () => new Set(items.filter((i) => i.children?.length && containsHref(i, activeHref)).map((i) => i.id)),
  )
  const sections = groupNavigationByJourney(items, userContext.roles as readonly string[] | undefined)

  const toggleExpanded = (itemId: string) => {
    const next = new Set(expandedItems)
    if (next.has(itemId)) next.delete(itemId)
    else next.add(itemId)
    setExpandedItems(next)
  }

  const getIcon = (iconName?: string) => {
    if (!iconName) return null
    const IconComponent = (Icons as any)[iconName]
    return IconComponent ? <IconComponent className="h-4 w-4 shrink-0" aria-hidden="true" /> : null
  }

  /** The live count for an item, or null when there is nothing to show (only a resolved count above zero renders). */
  const getItemBadgeCount = (item: NavItem): number | null => {
    if (!item.badgeKey) return null
    const count = badgeCounts[item.badgeKey] ?? 0
    return count > 0 ? count : null
  }

  const rowClass = (active: boolean) =>
    cn(
      'flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar',
      active
        ? 'bg-sidebar-primary text-sidebar-primary-foreground'
        : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
    )

  const renderNavItem = (item: NavItem, depth = 0): ReactNode => {
    if (item.divider) return null
    const hasChildren = !!item.children?.length
    const isExpanded = expandedItems.has(item.id)
    const isActive = !!item.href && item.href === activeHref
    const badgeCount = getItemBadgeCount(item)
    const groupId = `nav-group-${item.id}`
    const label = (
      <>
        {getIcon(item.icon)}
        {/* A long label WRAPS (two lines at most) instead of ending in "…" — the round-QZ review read "Learning Module
            Approv…" and "Monthly Intelligence Rep…" on the 16rem rail (wave 159 round QZ, lane FC). */}
        <span className="line-clamp-2 min-w-0 flex-1 break-words">{item.label}</span>
        {badgeCount !== null && (
          <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold tabular-nums text-destructive-foreground dark:text-background">
            {badgeCount > 99 ? '99+' : badgeCount}
            <span className="sr-only"> waiting</span>
          </span>
        )}
      </>
    )

    return (
      <li key={item.id} className={cn(depth > 0 && 'pl-3')}>
        <div className="flex items-center gap-1">
          {item.href ? (
            <Link href={item.href} aria-current={isActive ? 'page' : undefined} className={rowClass(isActive)}>
              {label}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => toggleExpanded(item.id)}
              aria-expanded={isExpanded}
              aria-controls={groupId}
              className={rowClass(false)}
            >
              {label}
              <ChevronDown aria-hidden="true" className={cn('h-4 w-4 shrink-0 transition-transform', isExpanded && 'rotate-180')} />
            </button>
          )}
          {hasChildren && item.href && (
            <button
              type="button"
              onClick={() => toggleExpanded(item.id)}
              aria-expanded={isExpanded}
              aria-controls={groupId}
              aria-label={`${isExpanded ? 'Hide' : 'Show'} ${item.label ?? 'more'} pages`}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <ChevronDown aria-hidden="true" className={cn('h-4 w-4 transition-transform', isExpanded && 'rotate-180')} />
            </button>
          )}
        </div>
        {hasChildren && isExpanded && (
          <ul id={groupId} className="mt-0.5 space-y-0.5 border-l border-sidebar-border pl-1 ml-4">
            {item.children!.map((child) => renderNavItem(child, depth + 1))}
          </ul>
        )}
      </li>
    )
  }

  const name = [userContext.firstName, userContext.lastName].filter(Boolean).join(' ')

  return (
    <nav aria-label="Main" className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground">
      {/* WHOSE WORKSPACE THIS IS (wave 159 round QZ, lane FC — the reviewer found the brokerage's name nowhere): the session
          tenant's name leads, the product's name and the person follow. Until the badge route answers (or when it could not
          read the name) the product's name leads, as before — never a guessed tenant. */}
      <div className="flex items-start gap-3 px-5 pb-4 pt-5">
        {tenantName && tenantLogoUrl ? (
          // The tenant's own logo; decorative beside its name (alt=""). eslint-disable-next-line @next/next/no-img-element
          <img data-brand-tile="logo" src={tenantLogoUrl} alt="" className="h-9 w-9 shrink-0 rounded-xl bg-white object-contain p-0.5" />
        ) : (
          <span aria-hidden="true" data-brand-tile="initials" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-cyan text-sm font-bold tracking-tight text-primary-foreground">
            {brandTileInitials(tenantName, DEFAULT_PRODUCT_BRAND.name)}
          </span>
        )}
        <div className="min-w-0">
          {tenantName ? (
            <>
              <p data-tenant-name="" className="line-clamp-2 break-words text-sm font-semibold text-sidebar-accent-foreground">{tenantName}</p>
              <p className="line-clamp-2 break-words text-xs text-sidebar-muted-foreground">{name ? `${name} · ${DEFAULT_PRODUCT_BRAND.name}` : DEFAULT_PRODUCT_BRAND.name}</p>
            </>
          ) : (
            <>
              <p className="truncate text-sm font-semibold text-sidebar-accent-foreground">{DEFAULT_PRODUCT_BRAND.name}</p>
              {name && <p className="truncate text-xs text-sidebar-muted-foreground">{name}</p>}
            </>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-6">
        {sections ? (
          sections.map((section) => (
            <section key={section.key} aria-labelledby={`nav-section-${section.key}`} data-nav-section={section.key}>
              <h2 id={`nav-section-${section.key}`} className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wider text-sidebar-muted-foreground">
                {section.label}
              </h2>
              <ul className="space-y-0.5">{section.items.map((item) => renderNavItem(item))}</ul>
            </section>
          ))
        ) : (
          <ul className="space-y-0.5">{items.map((item) => renderNavItem(item))}</ul>
        )}
      </div>
    </nav>
  )
}
