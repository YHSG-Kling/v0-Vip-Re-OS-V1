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
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import type { BadgeCounts, NavigationConfig, NavItem } from '@/app/types/navigation'
import type { UserContext } from '@/app/types/roles'
import { GlobalSearch } from './global-search'
import { UserMenu } from './user-menu'
import { NotificationBell } from '@/app/components/notifications/notification-bell' // TOMBSTONE (wave 156): the three-line re-export shim app/components/layout/notification-bell.tsx is DELETED — this was its only importer; survivor: app/components/notifications/notification-bell.tsx (the bell, popover and read tracking)
import { Menu, Inbox, Sparkles, FileText, Search, CircleHelp, CheckSquare, ChevronRight, MoreHorizontal } from 'lucide-react'
import { useShell, shellTip } from './shell-context'
import { FloatingVoiceFAB } from './floating-voice-fab'
import { navScopeChip, shellPageContext, type NavScope } from '@/app/config/navigation-config'

interface HeaderProps {
  navigation: NavigationConfig
  userContext: UserContext
  /** Live counts from /api/dashboard/badge-counts; undefined until it answers. */
  badgeCounts?: Partial<BadgeCounts>
  /** The RECORDED office scope the badge route resolved; undefined while unknown (the chip then says so). */
  scope?: NavScope | null
  /** The one office or team that scope covers, by name, when the badge route read it from the SESSION's own hierarchy. */
  scopeName?: string | null
  /** The session tenant's name (brokerages.name, read by the badge route from the caller's own users.brokerage_id). */
  tenantName?: string | null
  /** The shell mounts the voice assistant for this seat: the header carries its mic at lg and up (the dock, below lg). */
  voiceLauncher?: boolean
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

// Every icon button names itself on hover and on keyboard focus (shellTip, wave 159 round QZ pass 9, lane WS); the name it draws
// is its `data-tip`, the words of its accessible name.
const ICON_BUTTON = `h-10 w-10 text-foreground hover:bg-muted ${shellTip()}`

export function Header({ navigation, userContext, badgeCounts, scope, scopeName, tenantName, voiceLauncher = false }: HeaderProps) {
  const { toggleInbox, toggleAiAssistant, toggleMobileSidebar, openCommandPalette } = useShell()
  const pathname = usePathname() ?? '/'
  const roles = userContext?.roles as readonly string[] | undefined
  const transactions = findTransactionsNavItem(navigation?.sidebarItems)
  const page = shellPageContext(pathname, navigation?.sidebarItems ?? [], roles, badgeCounts?.pending_approvals ?? null)
  // No chip until the badge route has ANSWERED (wave 159 round QZ, lane FR-A — the review: the same agent's newsletters page read
  // an amber "Access not confirmed" at 390 and "Your own work" at 1440, the owner's Command Center read it at every width, while
  // their data was on screen: the shot was taken while the route was still resolving). Still resolving is not "unconfirmed":
  // the chip says nothing until the scope is known, and the menu stays fail-closed meanwhile (app-shell.tsx scopeNavigation).
  // A route that answered with a refused scope still reads "Access not confirmed" (navScopeChip, unchanged).
  const chip = badgeCounts ? navScopeChip(scope ?? null, roles, { scope: scopeName }) : null
  // The page's name (wave 159 round QZ, lane SH — SH1): its own menu's words, else its name in the one route → label source
  // (navigation-config.ts pageTitleFor, through shellPageContext) — a refused page reads its own name, not "Workspace".
  const current = page.title ?? page.crumbs[page.crumbs.length - 1]?.label
  // BELOW 640px the help button is "More" (wave 159 round QZ pass 9, lane WS — the review at 360/390: Decisions and Inbox were
  // nowhere in the bar). At 360 the row holds the menu, search, help, assistant, mic, bell and account buttons with ~16px to
  // spare, so two more 40px buttons cannot fit; their entries go into the panel the help button already opens, first, and from
  // 640px they are buttons of their own again (the panel then holds the help alone). Nothing is dropped at any width.
  const more = useRef<HTMLDetailsElement>(null)
  const closeMore = () => { if (more.current) more.current.open = false }
  // A panel left open does not follow the person to the next page (the header outlives every navigation).
  useEffect(() => { if (more.current) more.current.open = false }, [pathname])
  const waiting = page.decisions?.count ?? null

  return (
    <header className="border-b border-border bg-card">
      {/* relative: below 640px the More panel spans this row (see the help button below). */}
      <div className="relative flex min-h-16 flex-wrap items-center gap-2 px-4 py-2 md:flex-nowrap lg:min-h-19 lg:gap-3 lg:px-6">
        <Button variant="ghost" size="icon" className={`${ICON_BUTTON} ${shellTip('start')} lg:hidden`} onClick={toggleMobileSidebar} aria-label="Open navigation" data-tip="Open navigation">
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>

        {/* Where you are, and how much of the business you are looking at. From 1280px the title row keeps at least 8rem (wave
            159 round QZ, lane QU0 — the round-Z review: "Training & C…", "Marketing S…", no title at all at 1280): the search
            box narrows below 1536px and the labelled Transactions shortcut waits for 1536px (it is in the menu at every width).
            Below 1280px the row has no floor — a floor there pushed the account menu past the screen's edge at 390 and 1024
            (measured, lane QU0 renders) — and the title takes what the narrower search leaves it; below 1280px the decisions
            link shows its icon and count (its name stays for screen readers) and the primary action waits for 1280px (the
            Command Center is in the menu at every width). The row clips, so the scope chip never paints over the search.
            BELOW 768px the title takes a ROW of its own, under the menu, search and account buttons (wave 159 round QZ, lane FC
            — the reviewer read "AI Com…", "Trainin…", "Dashb…" at 360 and 390: six 40px buttons left the title ~50px), and it
            carries the brokerage's name above it, since the rail that names the brokerage is a drawer below 1024px. */}
        <div className="order-last min-w-0 basis-full md:order-none md:flex-1 xl:min-w-[8rem]">
          {tenantName && (
            <p data-tenant-name="" className="truncate text-xs text-muted-foreground lg:hidden">{tenantName}</p>
          )}
          {/* The trail names the ANCESTORS; the current page is the title right below it, so the trail no longer draws it a
              second time (it stays in the list for screen readers, aria-current). Wave 159 round QZ (lane FC — reviewer B, at
              1440: "Marketing content & channe… › Marketing & Conte… › Marketing Stud…", every segment cut while the current
              page was said twice). When the trail still does not fit, the section label gives way first (shrink-[4]) and the
              link one level up — the one a person clicks — keeps its words longest. */}
          {page.crumbs.length > 1 && (
            <nav aria-label="Breadcrumb" className="hidden sm:block">
              <ol className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                {page.crumbs.slice(0, -1).map((c, i, ancestors) => (
                  <li key={`${c.label}-${i}`} className={`flex min-w-0 items-center gap-1 ${i < ancestors.length - 1 ? 'shrink-[4]' : ''}`}>
                    {c.href ? (
                      <Link href={c.href} title={c.label} className="truncate rounded underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {c.label}
                      </Link>
                    ) : (
                      <span title={c.label} className="truncate">{c.label}</span>
                    )}
                    {i < ancestors.length - 1 && <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  </li>
                ))}
                <li aria-current="page" className="sr-only">{current}</li>
              </ol>
            </nav>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 overflow-hidden">
            <p title={current ?? 'Workspace'} className="min-w-0 line-clamp-2 break-words text-sm font-semibold leading-tight text-foreground sm:text-base">{current ?? 'Workspace'}</p>
            {/* The chip shows at every width now that the title has a row of its own below 768px. When the title and the chip
                do not fit side by side (768px: "AI Command C…" beside "Whole broke…"), the chip WRAPS under the title and its
                words wrap inside it — never an ellipsis (wave 159 round QZ, lane SH — SH3). Its sentence is the tooltip and
                the screen-reader text. Hidden on a denial (globals.css, [data-role-gate]). */}
            {chip && (
              <p
                data-scope-chip={chip.state}
                title={`${chip.label} — ${chip.detail}`}
                className={
                  chip.state === 'known'
                    ? 'inline-flex min-w-0 max-w-full items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground'
                    : 'inline-flex min-w-0 max-w-full items-center rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-medium text-warning'
                }
              >
                <span className="sr-only">Viewing: </span>
                <span className="break-words">{chip.label}</span>
                <span className="sr-only">. {chip.detail}</span>
              </p>
            )}
          </div>
        </div>

        {/* Command and search: records on wide screens, the ⌘K palette (pages and actions) everywhere. Below 900px the box is
            the search ICON, which opens the same palette (wave 159 round QZ, lane SC1 — the review, owner at 768: "Below about
            900 px, collapse the header search to an icon"): at 768 the box took 176px of a row the page title needed. */}
        <div className="hidden w-44 shrink min-[56.25rem]:block xl:w-56 2xl:w-72">
          <GlobalSearch />
        </div>
        <Button variant="ghost" size="icon" className={`${ICON_BUTTON} ml-auto min-[56.25rem]:hidden`} onClick={openCommandPalette} aria-label="Search and jump to a page" data-tip="Search and jump to a page">
          <Search className="h-5 w-5" aria-hidden="true" />
        </Button>

        <div className="flex shrink-0 items-center gap-1">
          {page.decisions && (
            <Link
              href={page.decisions.href}
              data-header-decisions
              data-tip={page.decisions.label}
              className={`hidden min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex ${shellTip()} xl:after:content-none`}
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
          {/* Contextual help: what this area is for, in one sentence, and the way to a person. Below 640px it is "More" and
              carries Decisions and Inbox first (see `more` above). Below 640px the panel spans the bar (inset-x-4 of the header
              row) — right-aligned to this button it ran off the left edge at 390, "This page" cut by 25px (the pass-9
              capture's clip report). Escape closes it and returns focus to its button. */}
          <details
            ref={more}
            className="group/help sm:relative"
            onKeyDown={(e) => { if (e.key === 'Escape' && more.current?.open) { closeMore(); more.current.querySelector('summary')?.focus() } }}
          >
            <summary
              data-tip="More"
              data-tip-sm="Help for this page"
              className={`grid h-10 w-10 cursor-pointer list-none place-items-center rounded-xl text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden ${shellTip()} sm:after:content-[attr(data-tip-sm)] group-open/help:after:hidden!`}
            >
              <MoreHorizontal className="h-5 w-5 sm:hidden" aria-hidden="true" />
              <CircleHelp className="hidden h-5 w-5 sm:block" aria-hidden="true" />
              {/* Its name says what the panel holds; the Decisions part (and the count) carries data-header-decisions, so on a
                  denial it steps aside with the panel's Decisions entry and the bar's own (globals.css, lane FR-A). */}
              <span className="sr-only sm:hidden">
                More:{' '}
                {page.decisions && <span data-header-decisions="">decisions{waiting ? ` (${waiting > 99 ? '99+' : waiting} waiting)` : ''}, </span>}
                inbox and help
              </span>
              <span className="sr-only hidden sm:inline">Help for this page</span>
              {waiting !== null && waiting > 0 && (
                <span aria-hidden="true" data-header-decisions="" className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.625rem] font-semibold tabular-nums leading-none text-destructive-foreground dark:text-background sm:hidden">
                  {waiting > 99 ? '99+' : waiting}
                </span>
              )}
            </summary>
            <div className="absolute inset-x-4 top-14 z-50 rounded-panel border border-border bg-popover p-4 text-sm text-popover-foreground shadow-panel sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72">
              <ul className="mb-3 space-y-1 border-b border-border pb-3 sm:hidden">
                {/* data-header-decisions: hidden on a denial, as the bar's own Decisions link is (globals.css, lane FR-A). */}
                {page.decisions && (
                  <li data-header-decisions>
                    <Link href={page.decisions.href} onClick={closeMore} className="flex min-h-touch items-center gap-2 rounded-xl px-2 font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <CheckSquare className="h-4 w-4" aria-hidden="true" />
                      {page.decisions.label}
                      {waiting === null ? (
                        <span className="sr-only">, count loading</span>
                      ) : waiting > 0 ? (
                        <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold tabular-nums text-destructive-foreground dark:text-background">
                          {waiting > 99 ? '99+' : waiting}
                          <span className="sr-only"> waiting on you</span>
                        </span>
                      ) : (
                        <span className="ml-auto text-xs text-muted-foreground">None waiting</span>
                      )}
                    </Link>
                  </li>
                )}
                <li>
                  <button type="button" onClick={() => { closeMore(); toggleInbox() }} className="flex min-h-touch w-full items-center gap-2 rounded-xl px-2 text-left font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Inbox className="h-4 w-4" aria-hidden="true" />
                    Inbox
                    <span className="ml-auto text-xs text-muted-foreground">press U</span>
                  </button>
                </li>
              </ul>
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
          <Button variant="ghost" size="icon" className={ICON_BUTTON} onClick={toggleAiAssistant} aria-label="Open AI assistant" data-tip="Open AI assistant">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </Button>
          {voiceLauncher && <FloatingVoiceFAB />}
          <Button variant="ghost" size="icon" className={`${ICON_BUTTON} hidden sm:inline-flex`} onClick={toggleInbox} aria-label="Open inbox" aria-keyshortcuts="U" data-tip="Open inbox · press U">
            <Inbox className="h-5 w-5" aria-hidden="true" />
          </Button>
          <NotificationBell />
          <UserMenu userContext={userContext} />
        </div>
      </div>
    </header>
  )
}
