'use client'

// WAVE 151 (lane 151B — directive §151B "User types and navigation invariants": "The command-center header/global navigation
// must expose Transactions to appropriately authorized users"). The header carries a Transactions shortcut DERIVED from the
// role's own navigation (app/config/navigation-config.ts NAVIGATION_BY_ROLE → NavigationConfig.sidebarItems): the first item
// whose id is `transactions` or whose href is a transactions surface (/dashboard/transactions, /transaction/deals, a partner
// portal's assigned transactions). No second roster of "who may see deals" is spelled here — a role the navigation does not
// hand a transactions page (contact, vendor) gets no shortcut, and a role it does (agent, broker, team lead, admin, TC,
// compliance officer, the lender / title partner) gets exactly the page it already owns. The database decides the rows
// (transactions RLS: agent_read_own / team_leader_read_team / transactions_brokerage_staff_read / vendor_scoped_read).
//
// WAVE 159 (lane 159K1 — directive 159K: "a shared responsive shell: scope chip, breadcrumbs, command/search, contextual help,
// pending decisions and one primary next action"). Every one of those is derived from the person's OWN menu and the server's
// RECORDED scope (navigation-config.ts shellPageContext / navScopeChip) — the header names no page the role lacks, shows a
// count only once the badge route has resolved it (never a guessed zero), and states an unconfirmed scope as unconfirmed.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import type { BadgeCounts, NavigationConfig, NavItem } from '@/app/types/navigation'
import type { UserContext } from '@/app/types/roles'
import { GlobalSearch } from './global-search'
import { UserMenu } from './user-menu'
import { NotificationBell } from '@/app/components/notifications/notification-bell' // TOMBSTONE (wave 156): the three-line re-export shim app/components/layout/notification-bell.tsx is DELETED — this was its only importer; survivor: app/components/notifications/notification-bell.tsx (the bell, popover and read tracking)
import { Menu, Inbox, Sparkles, FileText, Search, CircleHelp, CheckSquare, ChevronRight } from 'lucide-react'
import { useShell } from './shell-context'
import { navScopeChip, shellPageContext, type NavScope } from '@/app/config/navigation-config'

interface HeaderProps {
  navigation: NavigationConfig
  userContext: UserContext
  /** Live counts from /api/dashboard/badge-counts; undefined until it answers. */
  badgeCounts?: Partial<BadgeCounts>
  /** The RECORDED office scope the badge route resolved; undefined while unknown (the chip then says so). */
  scope?: NavScope | null
}

/** A transactions surface, by href — the three spellings the navigation config carries (the title partner's deals surface is
 *  Title Orders, /title/orders — an order book, not a transactions page, so it is deliberately not one of them). */
const TRANSACTIONS_HREF = /(^|\/)(dashboard\/transactions|transaction\/deals|lender\/transactions)(\/|\?|$)/

/** PURE. The role's Transactions entry, from its own sidebar (children included) — null when the role has none.
 *  Module-local: the header is its one reader; scripts/access-matrix-guard.ts mirrors the href rule and asserts it verbatim. */
function findTransactionsNavItem(items: readonly NavItem[] | undefined): NavItem | null {
  for (const item of items ?? []) {
    if (item.href && (item.id === 'transactions' || TRANSACTIONS_HREF.test(item.href))) return item
    const inChildren = findTransactionsNavItem(item.children)
    if (inChildren) return inChildren
  }
  return null
}

const ICON_BUTTON = 'h-10 w-10 text-foreground hover:bg-muted'

export function Header({ navigation, userContext, badgeCounts, scope }: HeaderProps) {
  const { toggleInbox, toggleAiAssistant, toggleMobileSidebar, openCommandPalette } = useShell()
  const pathname = usePathname() ?? '/'
  const roles = userContext?.roles as readonly string[] | undefined
  const transactions = findTransactionsNavItem(navigation?.sidebarItems)
  const page = shellPageContext(pathname, navigation?.sidebarItems ?? [], roles, badgeCounts?.pending_approvals ?? null)
  const chip = navScopeChip(badgeCounts ? scope ?? null : { kind: 'unknown', narrowed: true }, roles)
  const current = page.crumbs[page.crumbs.length - 1]?.label

  return (
    <header className="border-b border-border bg-card">
      <div className="flex min-h-16 items-center gap-2 px-4 py-2 lg:min-h-19 lg:gap-3 lg:px-6">
        <Button variant="ghost" size="icon" className={`${ICON_BUTTON} lg:hidden`} onClick={toggleMobileSidebar} aria-label="Open navigation">
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>

        {/* Where you are, and how much of the business you are looking at. From 1280px the title row keeps at least 8rem (wave
            159 round QZ, lane QU0 — the round-Z review: "Training & C…", "Marketing S…", no title at all at 1280): the search
            box narrows below 1536px and the labelled Transactions shortcut waits for 1536px (it is in the menu at every width).
            Below 1280px the row has no floor — a floor there pushed the account menu past the screen's edge at 390 and 1024
            (measured, lane QU0 renders) — and the title takes what the narrower search leaves it; below 1280px the decisions
            link shows its icon and count (its name stays for screen readers) and the primary action waits for 1280px (the
            Command Center is in the menu at every width). The row clips, so the scope chip never paints over the search. */}
        <div className="min-w-0 flex-1 xl:min-w-[8rem]">
          {page.crumbs.length > 1 && (
            <nav aria-label="Breadcrumb" className="hidden sm:block">
              <ol className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                {page.crumbs.slice(0, -1).map((c, i) => (
                  <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1">
                    {c.href ? (
                      <Link href={c.href} className="truncate rounded underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {c.label}
                      </Link>
                    ) : (
                      <span className="truncate">{c.label}</span>
                    )}
                    <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </li>
                ))}
                <li aria-current="page" className="truncate font-medium text-foreground">{current}</li>
              </ol>
            </nav>
          )}
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <p className="truncate text-sm font-semibold text-foreground sm:text-base">{current ?? 'Workspace'}</p>
            {chip && (
              <p
                data-scope-chip={chip.state}
                className={
                  chip.state === 'known'
                    ? 'hidden shrink-0 items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground sm:inline-flex'
                    : 'hidden shrink-0 items-center rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning sm:inline-flex'
                }
              >
                <span className="sr-only">Viewing: </span>
                {chip.label}
                <span className="sr-only">. {chip.detail}</span>
              </p>
            )}
          </div>
        </div>

        {/* Command and search: records on wide screens, the ⌘K palette (pages and actions) everywhere. */}
        <div className="hidden w-44 shrink md:block xl:w-56 2xl:w-72">
          <GlobalSearch />
        </div>
        <Button variant="ghost" size="icon" className={`${ICON_BUTTON} md:hidden`} onClick={openCommandPalette} aria-label="Search and jump to a page">
          <Search className="h-5 w-5" aria-hidden="true" />
        </Button>

        <div className="flex shrink-0 items-center gap-1">
          {page.decisions && (
            <Link
              href={page.decisions.href}
              data-header-decisions
              title={page.decisions.label}
              className="hidden min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
            >
              <CheckSquare className="h-4 w-4" aria-hidden="true" />
              {/* The word shows from 1280px; below it the icon and the count stand for it and the name stays for screen
                  readers (wave 159 round QZ, lane QU0 — the room goes to the page title). */}
              <span className="sr-only xl:not-sr-only">{page.decisions.label}</span>
              {page.decisions.count === null ? (
                <span className="sr-only">, count loading</span>
              ) : page.decisions.count > 0 ? (
                <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold tabular-nums text-destructive-foreground dark:text-background">
                  {page.decisions.count > 99 ? '99+' : page.decisions.count}
                  <span className="sr-only"> waiting on you</span>
                </span>
              ) : (
                <span className="sr-only">, none waiting</span>
              )}
            </Link>
          )}
          {transactions?.href && (
            <Link
              href={transactions.href}
              title={`${transactions.label ?? 'Transactions'} · your deals`}
              aria-label={transactions.label ?? 'Transactions'}
              data-header-transactions
              className="hidden min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring 2xl:inline-flex"
            >
              <FileText className="h-4 w-4" aria-hidden />
              <span>{transactions.label ?? 'Transactions'}</span>
            </Link>
          )}
          {page.primary && (
            <Link
              href={page.primary.href}
              data-header-primary
              className="hidden min-h-10 items-center rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:inline-flex"
            >
              {page.primary.label}
            </Link>
          )}
          {/* Contextual help: what this area is for, in one sentence, and the way to a person. */}
          <details className="relative">
            <summary
              aria-label="Help for this page"
              className="grid h-10 w-10 cursor-pointer list-none place-items-center rounded-xl text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
            >
              <CircleHelp className="h-5 w-5" aria-hidden="true" />
            </summary>
            <div className="absolute right-0 z-50 mt-2 w-72 rounded-panel border border-border bg-popover p-4 text-sm text-popover-foreground shadow-panel">
              <p className="font-semibold">{page.section?.label ?? 'This page'}</p>
              <p className="mt-1 text-muted-foreground">
                {page.section?.description ?? 'Use search or the menu to find what you need.'}
              </p>
              <p className="mt-3 text-xs text-muted-foreground">Press ⌘K (Ctrl K) to jump to any page.</p>
              {page.help && (
                <Link href={page.help.href} className="mt-3 inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">
                  {page.help.label}
                </Link>
              )}
            </div>
          </details>
          <Button variant="ghost" size="icon" className={ICON_BUTTON} onClick={toggleAiAssistant} title="AI Copilot · ask anything" aria-label="Open AI assistant">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" className={`${ICON_BUTTON} hidden sm:inline-flex`} onClick={toggleInbox} title="Inbox · press U anywhere" aria-label="Open inbox">
            <Inbox className="h-5 w-5" aria-hidden="true" />
          </Button>
          <NotificationBell />
          <UserMenu userContext={userContext} />
        </div>
      </div>
    </header>
  )
}
