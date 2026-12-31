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
import { UserMenu } from './user-menu'
import { NotificationBell } from '@/app/components/notifications/notification-bell' // TOMBSTONE (wave 156): the three-line re-export shim app/components/layout/notification-bell.tsx is DELETED — this was its only importer; survivor: app/components/notifications/notification-bell.tsx (the bell, popover and read tracking)
import { Menu, Inbox, Sparkles, FileText, Search, CircleHelp, CheckSquare, ChevronRight, MoreHorizontal } from 'lucide-react'
import { useShell, shellTip } from './shell-context'
import { navScopeChip, shellPageContext, type NavScope } from '@/app/config/navigation-config'
import { useState } from "react"
import { searchWorkspaceRecords } from "@/app/actions/global-search"
import type { ScopedRecordSearch } from "@/lib/search/scoped-record-search"
import { Mic, MicOff } from "lucide-react"
import { getVoiceAssistantAccess } from "@/app/actions/voice-access"

// TOMBSTONE: app/components/layout/floating-voice-fab.tsx merged here (its one importer); this file is the survivor.
/**
 * <FloatingVoiceFAB> — global mic button on every staff page.
 *
 * Vision: "drives their entire day with voice". Tap from anywhere; the
 * assistant opens in voice mode with the current page's context (contactId /
 * listingId / transactionId derived from the URL) pre-injected so commands
 * like "send Sarah the new listing" work without naming Sarah.
 *
 * Tap behavior (Track B):
 *   - Short tap: opens the ElevenLabs Conversational AI voice overlay
 *     (real-time turn-taking, agent's cloned voice, kernel-validated tools).
 *   - Long press (>500ms): opens the typed-chat AI Copilot panel for noisy
 *     environments where voice isn't practical.
 *
 * Hidden on portal routes (contacts have their own DID widget).
 *
 * WAVE 159 ROUND QZ (lane SE): THE MIC LIVES IN THE HEADER AT EVERY WIDTH. Below lg it floated in the launcher dock (slot 1,
 * above the bottom navigation) and, wherever a page was scrolled, sat on its cards — the round-QZ screen review found it over
 * the right edge of the outside-listing card on Shopping at 390, after earlier rounds had found it over "Owner", "Edit" and the
 * coaching chips. From lg it had already moved into the header beside the assistant's button for that reason; the header has
 * room for it at 360 too, so the same button serves every width. TOMBSTONE: the floating branch (`placement="floating"`, the
 * dock's slot 1, the keyboard-up dimming) is gone — survivor: the header button below, mounted once by header.tsx.
 */

const LONG_PRESS_MS = 500

export function FloatingVoiceFAB() {
  const {
    voiceOverlayOpen, setVoiceOverlayOpen,
    setAiAssistantOpen,
  } = useShell()
  const pathname = usePathname()

  // VOICE ACCESS POLICY (owner): principal/agent-scoped by default, expandable
  // to staff roles by the principal (Settings → Voice Assistant Access), and
  // platform staff always. The mic renders only for allowed users — honest
  // visibility; the /api/agent-assistant/session route re-enforces the same
  // policy server-side.
  const [voiceAllowed, setVoiceAllowed] = useState<boolean | null>(null)
  useEffect(() => {
    let cancelled = false
    getVoiceAssistantAccess()
      .then((r) => { if (!cancelled) setVoiceAllowed(r.allowed) })
      .catch(() => { if (!cancelled) setVoiceAllowed(false) })
    return () => { cancelled = true }
  }, [])
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFiredRef = useRef(false)

  // Hide on portal routes (those have a DID widget instead) + auth pages
  const hidden =
    pathname.startsWith("/portal") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/p/") ||                 // public agent profile
    pathname.startsWith("/home-value") ||         // public home-value page
    pathname.startsWith("/forms") ||              // public forms
    pathname.startsWith("/lm/") ||                // lead magnet landing pages
    pathname.startsWith("/listings/") ||          // public listing pages
    pathname.startsWith("/listing/")

  if (hidden) return null
  if (voiceAllowed !== true) return null

  function startPress() {
    longPressFiredRef.current = false
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true
      // Long press → typed AI Copilot panel
      setAiAssistantOpen(true)
    }, LONG_PRESS_MS)
  }

  function endPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    if (!longPressFiredRef.current) {
      // Short tap → ElevenLabs Conv-AI voice overlay (Track B primary)
      setVoiceOverlayOpen(!voiceOverlayOpen)
    }
  }

  function cancelPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  // The header bar's mic, at every width: tap to talk, long-press to type, an icon button beside the assistant's. A keyboard's
  // Enter / Space fires no pointer events, so its click (detail 0) is the tap. It names itself on hover and on keyboard focus
  // like every icon control in the bar (shellTip; the native title it carried is gone, or a pointer would read the name twice).
  const name = voiceOverlayOpen ? "Voice assistant active" : "Tap to talk; long-press to type"
  return (
    <button
      type="button"
      onPointerDown={startPress}
      onPointerUp={endPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
      onClick={(e) => { if (e.detail === 0) setVoiceOverlayOpen(!voiceOverlayOpen) }}
      aria-label={name}
      aria-pressed={voiceOverlayOpen}
      data-tip={name}
      data-voice-launcher="header"
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${shellTip()} ${
        voiceOverlayOpen ? "bg-red-600 text-white hover:bg-red-700" : "text-foreground hover:bg-muted"}`}
    >
      {voiceOverlayOpen ? <Mic className="h-5 w-5" aria-hidden="true" /> : <MicOff className="h-5 w-5" aria-hidden="true" />}
    </button>
  )
}


// TOMBSTONE: app/components/layout/global-search.tsx merged here (its one importer); this file is the survivor.
// Wave 149Z (lane 149E Outside-lane 1): this box used to be an inert <Input> — "Search contacts, listings, leads…" with no
// handler. Wave 149Z made it the trigger for the ⌘K command palette (pages and actions) and labelled it honestly.
//
// WAVE 150 (lane 150QTV — owner ruling R6, 2026-11-06: "Global search finds contacts, listings AND leads — scoped strictly to what
// the signed-in user may see"): the box now searches RECORDS — contacts, listings and leads — through
// app/actions/global-search.ts searchWorkspaceRecords (session tenant + resolveViewerHierarchy office/team scope + assignment +
// the lead-desk rule; an agent never sees the brokerage's raw lead pool). Pages and actions stay on the ⌘K palette
// (app/components/command-palette.tsx), reached from the last row of the results and by ⌘K itself — still one palette, and one
// record search. Every state says what it is: typing, searching, an error in words, "No … yet" per kind, and the reach.
//
// WAVE 151 (lane 151B — directive §151B: "global search must include scoped Transactions and Contacts without making the
// acquisition Lead queue visible to agents"): TRANSACTIONS join the four kinds, scoped by the same action (the books readers
// and the TC tenant-wide, a team lead their team's deals, an agent their own). Leads stay last and stay the lead desk's —
// an agent sees only a lead assigned to them, never the raw pool; the kinds are rendered from the action's result only.

function openCommandPalette() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true, bubbles: true }))
}

const KINDS = [
  { key: 'contacts', title: 'Contacts', empty: 'No contacts match yet' },
  { key: 'listings', title: 'Listings', empty: 'No listings match yet' },
  { key: 'transactions', title: 'Transactions', empty: 'No transactions match yet' },
  { key: 'leads', title: 'Leads', empty: 'No leads match yet' },
] as const

export function GlobalSearch() {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ScopedRecordSearch | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) { setResult(null); setBusy(false); return }
    const mine = ++seq.current
    setBusy(true)
    const timer = setTimeout(() => {
      searchWorkspaceRecords(term)
        .then((r) => { if (mine === seq.current) setResult(r) })
        .catch(() => { if (mine === seq.current) setResult({ ok: false, error: 'Search is unavailable right now — please try again.' }) })
        .finally(() => { if (mine === seq.current) setBusy(false) })
    }, 250)
    return () => clearTimeout(timer)
  }, [query])

  return (
    <div className="relative w-full" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }}>
      {/* The box is 176px wide from 768px to 1279px, which cut the old placeholder to "Search contacts, listi" (wave 159 round
          QZ review): the placeholder is now short enough to fit, and the label says in full what the box searches. */}
      <label htmlFor="global-record-search" className="sr-only">Search contacts, listings, leads and transactions you can see</label>
      <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-gray-500" aria-hidden />
      <input
        id="global-record-search"
        type="search"
        role="combobox"
        aria-expanded={open && query.trim().length >= 2}
        aria-controls="global-record-search-results"
        aria-autocomplete="list"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
        placeholder="Search records…"
        title="Search contacts, listings, leads and transactions you can see"
        className="h-9 w-full rounded-md border border-gray-200 bg-gray-100 pl-8 pr-2 text-sm text-gray-900 placeholder:text-gray-600 xl:pr-10"
      />
      {/* The ⌘K hint waits for the wider box (from 1280px): at 768 it took the room the placeholder needed and the box read
          "Search record" (wave 159 round QZ, lane FR-A). The palette's own button and the help popover still say ⌘K. */}
      <span className="pointer-events-none absolute right-2 top-2.5 hidden text-xs text-gray-600 xl:inline" aria-hidden>⌘K</span>
      {open && query.trim().length >= 2 && (
        <div id="global-record-search-results" role="listbox" aria-busy={busy}
          className="absolute z-50 mt-1 max-h-96 w-full overflow-y-auto rounded-md border border-gray-200 bg-white p-2 text-sm shadow-lg">
          {busy && !result && <p className="px-2 py-1 text-gray-700">Searching…</p>}
          {result && !result.ok && <p role="alert" className="px-2 py-1 text-red-700">{result.error}</p>}
          {result && result.ok && KINDS.map((k) => (
            <div key={k.key} className="mb-2">
              <p className="px-2 text-xs font-semibold uppercase tracking-wide text-gray-700">{k.title}</p>
              {result[k.key].length === 0
                ? <p className="px-2 py-1 text-gray-700">{k.empty} <span className="text-gray-600">({result.reach[k.key]})</span></p>
                : result[k.key].map((hit) => (
                  <Link key={hit.id} href={hit.href} role="option" aria-selected={false} onClick={() => setOpen(false)}
                    className="block rounded px-2 py-1 text-gray-900 hover:bg-gray-100 focus:bg-gray-100 focus:outline-none">
                    <span className="font-medium">{hit.label}</span>
                    {hit.detail && <span className="ml-2 text-gray-700">{hit.detail}</span>}
                  </Link>
                ))}
            </div>
          ))}
          <button type="button" onClick={() => { setOpen(false); openCommandPalette() }}
            className="mt-1 w-full rounded px-2 py-1 text-left text-gray-800 hover:bg-gray-100">
            Looking for a page or an action? Open the command palette (⌘K)
          </button>
        </div>
      )}
    </div>
  )
}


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
