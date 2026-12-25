'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import type { NavigationConfig, NavItem, BadgeCounts } from '@/app/types/navigation'
import type { UserContext } from '@/app/types/roles'
import { ChevronDown } from 'lucide-react'
import * as Icons from 'lucide-react'
import { groupNavigationByJourney, COMMAND_CENTER_NAV_ID } from '@/app/config/navigation-config'
// WAVE 159 (159I, OC-27): the rail names the product by its ONE configurable name (the neutral default), never "VIP Agents".
import { DEFAULT_PRODUCT_BRAND, brandTileInitials } from '@/lib/platform/product-brand'

interface SidebarProps {
  navigation: NavigationConfig
  userContext: UserContext
  /** Live badge counts resolved from the DB — show badge only when count > 0 */
  badgeCounts?: Partial<BadgeCounts>
  tenantName?: string | null // the session tenant's name (badge route: brokerages.name of the caller's own brokerage) — QZ/FC
  tenantLogoUrl?: string | null // the same row's logo_url, https or same-origin only (badge route) — round QZ screen loop
}

// TOMBSTONE (wave 159 round QZ, FQ6 integration): brandTileInitials lived here, module-private. It moved to its survivor
// lib/platform/product-brand.ts (export brandTileInitials) so the Academy command strip draws the same letters from one rule.

const pathOf = (href: string) => href.split('?')[0].replace(/\/+$/, '') || '/'

/** On a page that refuses this seat (app/components/shared/role-gate-notice.tsx marks it data-role-gate) the CURRENT Command
 *  Center item steps aside — the rule globals.css applies to the header's scope chip, primary and Decisions (lanes FC, FR-A).
 *  While the badge route has not answered, the menu keeps the Command Center item on its own page (navigation-config.ts
 *  withoutRefusedCommandCenter, wave 159 round QZ pass 9, lane WS); on a denial there it must not read as a highlighted door. */
const HIDDEN_ON_A_DENIAL = '[body:has([data-role-gate])_&]:hidden'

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
 * PURE — the sub-menu items the rail leaves out because the page on screen already links to the same destination (wave 159
 * round QZ, lane SH — SH9: on Communications the rail's open group listed Inbox, AI Outreach and Comm Intelligence right beside
 * the page's own buttons to them). One destination is listed once per screen; none becomes unreachable, because the page's
 * own link is right there and the item returns on every other page. Never a top-level item, never a group, never the current
 * page's PATH (round QZ pass 8, lane VA: a query-only sibling, ?tab=blog, hid the studio's own item), never a group's last child.
 * @proofSeam scripts/wave159-sh-guard.ts drives it on fixture menus; production caller: Sidebar (this file).
 */
/** Returns the PATHS of the sub-menu items left out (an item is keyed by where it goes, not by its id: two groups may reuse an id). */
export function sidebarItemsShownOnPage(items: readonly NavItem[], pageHrefs: ReadonlySet<string>, activeHref: string | null): Set<string> {
  const hidden = new Set<string>(), activePath = activeHref ? pathOf(activeHref) : null
  if (pageHrefs.size === 0) return hidden
  const visit = (list: readonly NavItem[] | undefined) => {
    for (const item of list ?? []) {
      const kids = (item.children ?? []).filter((c) => !c.divider)
      if (kids.length > 0) {
        const onPage = kids.filter((c) => !!c.href && !c.children?.length && c.href !== activeHref && pathOf(c.href) !== activePath && pageHrefs.has(pathOf(c.href)))
        if (onPage.length < kids.length) onPage.forEach((c) => hidden.add(pathOf(c.href!)))
        visit(kids)
      }
    }
  }
  visit(items)
  return hidden
}

/** The same-origin paths the page itself links to, in links a person can see (an anchor with a box on screen) — read from
 *  #main-content as the page renders, so a page's own buttons are known without the page telling the shell anything. The
 *  shell's office notice reads it too (app-shell.tsx OfficeScopeNotice: one "Offices and access" link per screen). */
export function usePageLinkPaths(pathname: string | null): ReadonlySet<string> {
  const [paths, setPaths] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    const main = typeof document === 'undefined' ? null : document.getElementById('main-content')
    if (!main) return
    let frame = 0
    const read = () => {
      frame = 0
      const next = new Set<string>()
      main.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
        if (a.getClientRects().length === 0) return
        try { const u = new URL(a.href, window.location.href); if (u.origin === window.location.origin) next.add(pathOf(u.pathname)) } catch { /* not a URL */ }
      })
      setPaths((prev) => (prev.size === next.size && [...next].every((p) => prev.has(p)) ? prev : next))
    }
    read()
    const observer = new MutationObserver(() => { if (!frame) frame = window.requestAnimationFrame(read) })
    observer.observe(main, { childList: true, subtree: true })
    return () => { observer.disconnect(); if (frame) window.cancelAnimationFrame(frame) }
  }, [pathname])
  return paths
}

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
  // A sub-menu destination the page on screen already links to is listed once — by the page (SH9).
  const shownOnPage = sidebarItemsShownOnPage(items, usePageLinkPaths(pathname), activeHref)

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
    if (depth > 0 && !!item.href && shownOnPage.has(pathOf(item.href))) return null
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
      <li key={item.id} className={cn(depth > 0 && 'pl-3', isActive && item.id === COMMAND_CENTER_NAV_ID && HIDDEN_ON_A_DENIAL)}>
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
              {/* The person and the product each keep a line of their own: on the 16rem rail "Dana Whitfield · Real Estate OS"
                  broke the product's name across two lines ("Real Estate / OS"). The product's name never breaks (wave 159
                  round QZ, lane SH — SH2). */}
              {name && <p className="truncate text-xs text-sidebar-muted-foreground" title={name}>{name}</p>}
              <p data-product-name="" className="whitespace-nowrap text-xs text-sidebar-muted-foreground">{DEFAULT_PRODUCT_BRAND.name}</p>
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
