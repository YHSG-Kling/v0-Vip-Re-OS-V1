'use client'

import React, { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import useSWR from 'swr'
import { useAuth } from '@/lib/auth/useAuth'
import { logUserActivity } from '@/app/actions/workflows'
import { Sidebar, usePageLinkPaths } from './sidebar'
import { Header } from './header'
import { getNavigationForRole, resolvePrimaryRole, scopeNavigation, withoutRefusedCommandCenter, OFFICE_ACCESS_HREF, type NavScope } from '@/app/config/navigation-config'
import { classifyProxyPath, isVisitorPagePath } from '@/app/constants/auth'
import { Loader2, X } from 'lucide-react'
import { PageContextAssistant } from '@/app/components/shared/page-context-assistant'
import { ShellProvider, useShell } from './shell-context'
import { UnifiedInboxSlideOut } from './unified-inbox-slideout'
import { ImpersonationBanner } from './impersonation-banner'
// (the floating mic's import stood here — it is the header's now: header.tsx mounts FloatingVoiceFAB; see the overlay block)
import { VoiceAssistantOverlay } from '@/app/components/features/agent-assistant/voice-assistant-overlay'
import type { BadgeCounts } from '@/app/types/navigation'
import type { NavigationConfig } from '@/app/types/navigation'
import type { UserContext } from '@/app/types/roles'
import { useTransition } from "react"
import { ShieldAlert } from "lucide-react"
import { checkCurrentUserTosStatusAction, acceptCurrentTosAsCurrentUserAction } from "@/app/actions/public/tos-acceptance"
import Link from "next/link"
import { cn } from "@/lib/utils"
import type { NavItem } from "@/app/types/navigation"
import * as Icons from "lucide-react"
import { useMemo } from "react"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/app/components/ui/command"
import { visiblePaletteItems } from "@/app/components/command-palette-items"
import type { LucideIcon } from "lucide-react"
import { LayoutGrid, Users, Home, FileText, Video, MessageCircle, TrendingUp, DollarSign, Settings, Sparkles, BookOpen, BarChart3, Share2, GraduationCap, CalendarDays, Shield, UserPlus, Activity, Mic, PenLine, Mail, Phone, Send, FileEdit, Image as ImageIcon, Megaphone, Newspaper, Calendar, Plus, Search, Gift, ClipboardCheck, AlertTriangle, Inbox as InboxIcon, Star, Flame, Target, Headphones, MapPin, Wand2 } from "lucide-react"

// TOMBSTONE: app/components/command-palette.tsx merged here (its one importer); this file is the survivor.
// The entry roster and the role-admission logic live in
// app/components/command-palette-items.ts (pure, guard-driven). Entries are
// filtered per user by the SAME navigation config that builds the sidebar —
// getNavigationForRole — so the palette can never show a role a surface its
// nav withholds. FAIL CLOSED: until the user's roles have loaded, the palette
// lists nothing.

/** lucide name → component, matching the icon-name vocabulary of the roster. */
const ICONS: Record<string, LucideIcon> = {
  LayoutGrid, Users, Home, FileText, Video, MessageCircle,
  TrendingUp, DollarSign, Settings, Sparkles, BookOpen,
  BarChart3, Share2, GraduationCap, CalendarDays, Shield,
  UserPlus, Activity, Mic,
  PenLine, Mail, Phone, Send, FileEdit, ImageIcon,
  Megaphone, Newspaper, Calendar, Plus, Search, Gift,
  ClipboardCheck, AlertTriangle, Inbox: InboxIcon,
  Star, Flame, Target, Headphones, MapPin, Wand2,
}

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const { userContext } = useAuth()

  // NO fallback role here (unlike app-shell's crash guard): a user whose roles
  // have not resolved sees an empty palette, not the agent's (§4 fail closed).
  const roles = userContext?.roles
  const items = useMemo(() => visiblePaletteItems(roles), [roles])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault()
        setOpen(prev => !prev)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  const handleSelect = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  // Preserve insertion order — the role's own Quick Actions lead, then the
  // Nav / Admin / Settings groups, then the action groups (Create / Find /
  // Today / Pipeline / CDA / Content / Send / Operations).
  const groups = Array.from(new Set(items.map(i => i.group)))

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Command Palette" description="Navigate the app or run an action">
      <CommandInput placeholder="Search pages and actions — try 'draft offer', 'hot leads', 'compose newsletter'..." />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>No results found.</CommandEmpty>
        {groups.map((group, gi) => (
          <div key={group}>
            {gi > 0 && <CommandSeparator />}
            <CommandGroup heading={group}>
              {items.filter(i => i.group === group).map(item => {
                const Icon = ICONS[item.icon] ?? Sparkles
                return (
                  <CommandItem
                    // Composite key so identical hrefs across groups don't collide
                    key={`${item.group}::${item.label}::${item.href}`}
                    // The label is the searchable value so "draft offer" matches
                    value={`${item.label} ${item.group}`}
                    onSelect={() => handleSelect(item.href)}
                    className="gap-2"
                  >
                    <Icon className="h-4 w-4 text-muted-foreground" />
                    {item.label}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </div>
        ))}
      </CommandList>
    </CommandDialog>
  )
}


// TOMBSTONE: app/components/layout/mobile-bottom-nav.tsx merged here (its one importer); this file is the survivor.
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


// TOMBSTONE: app/components/layout/tos-reacceptance-banner.tsx merged here (its one importer); this file is the survivor.
// Persistent "terms have changed, please re-accept" banner — the re-prompt gate
// for platform_tos_acceptances (readerless-write-census: tos_version/email were
// written at signup and nothing ever checked them again against a later version
// bump). Same slot/pattern as ImpersonationBanner. Silent for a user who has
// already accepted the current version, or who isn't signed in.
// Wave 159 (lane 159L resumed): it also names each legal document whose version changed since this person's receipt, linked to
// the exact version, with its draft label while counsel has not approved it — and a refused acknowledgment is said, not swallowed.

type ChangedDocument = { title: string; href: string; versionLabel: string; binding: boolean }

export function TosReacceptanceBanner() {
  const [needsAcceptance, setNeedsAcceptance] = useState(false)
  const [currentVersion, setCurrentVersion] = useState('')
  const [documents, setDocuments] = useState<ChangedDocument[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  async function refresh() {
    try {
      const result = await checkCurrentUserTosStatusAction()
      if (result.ok) {
        setNeedsAcceptance(result.needsAcceptance)
        setCurrentVersion(result.currentVersion)
        setDocuments(result.documents ?? [])
      }
    } catch { /* signed out */ }
  }

  useEffect(() => { refresh() }, [])

  if (!needsAcceptance) return null

  const accept = () =>
    startTransition(async () => {
      const r = await acceptCurrentTosAsCurrentUserAction()
      setError(r.ok ? null : r.error ?? 'Your acknowledgment was not recorded — please try again.')
      await refresh()
    })

  return (
    <div className="bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
      <div className="flex items-center gap-3">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        <span className="flex-1">
          Our Terms of Service have been updated{currentVersion ? ` (${currentVersion})` : ''}. Please review and re-accept to continue.
        </span>
        <button
          onClick={accept}
          disabled={pending}
          className="inline-flex items-center gap-1 rounded bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900 disabled:opacity-60"
        >
          {pending ? 'Accepting…' : 'I accept'}
        </button>
      </div>
      {documents.length > 0 && (
        <ul className="mt-1 ml-7 flex flex-wrap gap-x-4 gap-y-1 text-xs" data-legal-reprompt="changed-documents">
          {documents.map((d) => (
            <li key={d.href}>
              <a href={d.href} target="_blank" rel="noreferrer" className="underline">{d.title}</a>
              {' '}— version {d.versionLabel}{d.binding ? '' : ' (draft, not yet approved by licensed counsel)'}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-1 ml-7 text-xs font-semibold">{error}</p>}
    </div>
  )
}


const badgeFetcher = (url: string) => fetch(url).then((r) => r.json())

// Staff roles that may see the internal AI assistant.
// This MUST stay in sync with STAFF_ROLES in lib/kernel/helpers.ts.
// Contacts, vendor-portal-only, and unknown roles must NOT see it.
const STAFF_AI_ROLES = new Set([
  'agent',
  'broker',
  'broker_admin',
  'admin',
  'superadmin',
  'tc',
  'transaction_coordinator',
  'compliance_officer',
  'team_lead',
  'team_member',
  'lender',
  'vendor',
  'title_agent', // canonical role (lib/security/types.ts) — the bare 'title' matched none (wave 146, 146Z)
  'isa',
])

const AUTH_TIMEOUT_MS = 8_000

interface AppShellProps {
  children: React.ReactNode
}

export function AppShell({ children }: AppShellProps) {
  const { user, userContext, isLoading } = useAuth()
  const pathname = usePathname()
  const router = useRouter()

  // Track whether the 8-second auth timeout has fired
  const [authTimedOut, setAuthTimedOut] = useState(false)

  // Fetch live badge counts — only after auth resolves and user has a session.
  // Refreshes on each navigation (revalidateOnFocus) and every 60 seconds.
  // The same feed also carries WHOSE workspace this is (tenant_name, scope_name) and whether the Command Center admits this
  // seat (command_center) — all resolved on the server from the SESSION (app/api/dashboard/badge-counts/route.ts), never a
  // parameter (wave 159 round QZ, lane FC).
  const { data: badgeCounts } = useSWR<Partial<BadgeCounts> & { nav_scope?: NavScope | null; tenant_name?: string | null; tenant_logo_url?: string | null; portal_persona?: 'lender' | 'title' | null; scope_name?: string | null; command_center?: boolean | null }>(
    user ? '/api/dashboard/badge-counts' : null,
    badgeFetcher,
    { refreshInterval: 60_000, revalidateOnFocus: true }
  )

  // Routes that have their own layout - bypass AppShell completely
  const bypassRoutes = ['/auth', '/login', '/signup', '/portal', '/settings', '/open-house', '/qr']
  // A VISITOR'S PAGE is never framed by the staff shell and never sends a signed-out visitor to /login — the ONE public
  // list (app/constants/auth.ts isVisitorPagePath; wave 159 round QZ, gate QZ01: the public tenant website was captured
  // landing on /login at every width, and so did every public page this list above did not happen to name).
  const shouldBypass = bypassRoutes.some(route => pathname.startsWith(route)) || isVisitorPagePath(pathname)
  // /listings/<uuid> is readable signed out (the proxy's own verdict) but is also the staff listing page: a signed-in seat
  // keeps the shell, a signed-out visitor gets the page itself — never a spinner and a push to /login.
  const signedOutReadable = classifyProxyPath(pathname) === 'public'

  // 8-second timeout: if still loading after 8s, surface an actionable error
  // instead of spinning forever.
  useEffect(() => {
    if (!isLoading) {
      setAuthTimedOut(false)
      return
    }
    const timer = setTimeout(() => setAuthTimedOut(true), AUTH_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [isLoading])

  // SESSION-STARTED ACTIVITY LOG (carried note, lane FA wave 47 → wave 48).
  // logUserActivity (app/actions/workflows.ts) has been the RULED survivor of
  // three separate consolidations — services/supabaseService.ts's own
  // logUserActivity (wave 47), logAuditEvent/logAuditEventService (lane E2)
  // and the UserActivity type (lane CB) all carry tombstones naming it as
  // "the one live, properly-scoped home for session-derived user activity" —
  // but the wave-47 tombstone says outright that it "still awaits a real
  // caller." Deleting it now would orphan three tombstones that already point
  // at it as a survivor, so it is WIRED here rather than removed (§1: no
  // duplicate exists, the capability is wanted, three lanes already said so).
  // AppShell is the one mount point every authenticated dashboard route
  // renders through, so it is the natural place for a GENERIC "a session
  // started" audit row — distinct from the ~15 call sites that already write
  // their own DOMAIN-specific audit_log rows inline (an offer accepted, a
  // subscription changed, …), and distinct from the engagement/churn-risk
  // radar's own choice to read auth.users.last_sign_in_at directly for ITS
  // purpose (app/dashboard/superadmin/engagement/page.tsx) — this is a
  // separate consumer (an investigable audit trail), not a duplicate signal.
  // Fires once per browser session per signed-in user (sessionStorage guard,
  // survives navigation across this same shell, resets on a fresh tab/reload
  // or a different user signing in) — never on every route change, and never
  // more than best-effort: logUserActivity itself already swallows its own
  // failures rather than let a logging hiccup break navigation.
  useEffect(() => {
    if (!user?.id) return
    try {
      const key = `activity-logged:session-started:${user.id}`
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
      void logUserActivity(undefined, 'session_started', { path: pathname })
    } catch {
      // sessionStorage can throw in a locked-down browser context (private
      // mode, storage disabled) — activity logging is best-effort, never
      // worth surfacing to the user or retrying.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pathname is read
    // once, at whatever route the session happened to start on; re-running
    // this effect on every navigation would fight the sessionStorage guard
    // above for no benefit.
  }, [user?.id])

  // Handle redirect in useEffect to avoid setState during render
  const needsAuth = !isLoading && !user && !userContext && !shouldBypass && !signedOutReadable && !pathname.startsWith('/login')

  useEffect(() => {
    if (needsAuth) {
      router.push('/login')
    }
  }, [needsAuth, router])
  // The page's own session-read brokerage name (usePageTenantName — the brand's fallback until the badge route answers, lane WK).
  // A hook, so it is called on every render, before any early return; it reads once the shell (and its <main>) is drawn.
  const pageTenantName = usePageTenantName(pathname, !shouldBypass && !isLoading && !!user)

  if (shouldBypass) {
    return <>{children}</>
  }

  // Hide mobile bottom nav on wizard/create flows to prevent interference — and under /mobile, whose own layout draws the
  // section's bottom bar (app/mobile/mobile-bottom-nav.tsx): one bottom bar per screen, never two stacked (wave 159 round QZ,
  // lane SH — SH5: /mobile/contacts showed both at 390).
  const hideBottomNav = pathname.includes('/videos/create') || pathname.includes('/wizard') || pathname === '/mobile' || pathname.startsWith('/mobile/')

  // Show loading state while auth is being determined
  if (isLoading) {
    // Auth has taken too long — show actionable fallback instead of infinite spinner
    if (authTimedOut) {
      return (
        <div className="flex flex-col items-center justify-center h-screen gap-4 bg-background">
          <p className="text-sm text-muted-foreground">Taking longer than expected&hellip;</p>
          <button
            onClick={() => router.push('/login')}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Back to Login
          </button>
        </div>
      )
    }

    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  // If no user session — the useEffect above will redirect to /login.
  // Render a brief spinner while that redirect fires rather than blank screen.
  // A page the proxy serves signed out (signedOutReadable) is not redirected: the visitor gets the page itself.
  if (!user && signedOutReadable) {
    return <>{children}</>
  }
  if (!user) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  // userContext should always be set when user is set (after useAuth fix).
  // Fallback to 'agent' role if it ever arrives null to prevent crash.
  // EVERY role this person holds, not the first one.
  //
  // This used to read `userContext?.roles?.[0]`. The roles array comes from
  // user_role_assignments, which is UNIQUE on (user_id, role) and returns rows
  // in no particular order — so `[0]` was an ARBITRARY pick, and the second seat
  // of a solo tenant (the user carrying transactions, compliance, support, admin
  // and marketing) saw exactly one of those surfaces, chosen by the planner.
  // getNavigationForRole now merges them in a fixed precedence.
  const assignedRoles: UserContext['roles'] =
    userContext?.roles?.length ? userContext.roles : (['agent'] as UserContext['roles'])
  // A lender or title company holds a VENDOR seat (CLAUDE.md §4: a vendor category, never a user type). Its menu is that
  // portal's — never the photographer vendor menu — once the server has read the seat's category (portal_persona, from the
  // SESSION). The navigation key changes, the seat does not: every lender / title page still gates on portal-auth itself.
  const portalPersona = badgeCounts?.portal_persona ?? null
  const heldRoles: UserContext['roles'] = portalPersona
    ? (assignedRoles.map((r) => (r === 'vendor' ? (portalPersona === 'lender' ? 'lender' : 'title_agent') : r)) as UserContext['roles'])
    : assignedRoles
  // ONE navigation definition, narrowed to the RECORDED office scope (wave 158, lane 158K — owner: "owners should be tenant
  // wide and brokers should be per location"). Until the server has answered, the all-office items stay hidden (fail
  // closed); a narrowed roster admin reads WHY (scopeNotice) and where the tenant owner grants all-office access.
  const { navigation: scopedNavigation, notice: scopeNotice } = scopeNavigation(
    getNavigationForRole(heldRoles),
    badgeCounts ? (badgeCounts.nav_scope ?? null) : { kind: 'unknown', narrowed: true, silent: true },
  )
  // The menu never offers the Command Center to a seat the page refuses (the reviewer saw an agent's rail hold it as an
  // active link to a denial): the verdict is the page's own entry rule, asked on the server; until it answers — or when it
  // cannot — the link is hidden (fail closed). Wave 159 round QZ, lane FC. On the Command Center's own page the item stays
  // while the verdict is pending — it marks where the person is, and the page already gated them (lane WS, pass 9).
  // PIN MOVED, RULE KEPT (scripts/wave159-fc-guard.ts B, APPLIES): the same verdict on the same scoped menu, plus the path.
  const navigation = withoutRefusedCommandCenter(scopedNavigation, badgeCounts?.command_center, pathname)
  // THE BROKERAGE'S NAME BEFORE THE BADGE ROUTE ANSWERS (wave 159 round QZ pass 9i, lane WK — the review, owner at 1280 / 1440:
  // the rail read "Real Estate OS / Dana Whitfield" while every other seat's read "Larkhaven Realty Group", and at 360 / 390 the top
  // bar named no brokerage). Cause, in code: the rail's brand, the top bar's tenant line and the scope chip all read ONE source —
  // the client fetch of /api/dashboard/badge-counts above, sent after hydration and the session — and until it answers each draws
  // its fallback (sidebar.tsx: the product's name over the person's). Nothing is owner-specific: the owner's captures were the
  // ones taken while that route was still being answered. A page that already read the brokerage's name on the server, from the
  // session (the Command Center's masthead — page.tsx tenantName from brokerages by the session's brokerage), declares it
  // (data-session-tenant-name); the shell uses it until the route answers. The route's answer wins once it is in; the scope chip
  // still waits for the route (lane FR-A — a scope is never guessed). `pageTenantName` is read above, before the early returns.
  const tenantName = badgeCounts?.tenant_name ?? pageTenantName
  const tenantLogoUrl = badgeCounts?.tenant_logo_url ?? null
  // Where a surface genuinely needs ONE role name, it comes from the shared
  // precedence — never from heldRoles[0], which is unordered.
  const primaryRole = resolvePrimaryRole(heldRoles)

  // Build a safe userContext for components — if null, create a minimal one
  const safeUserContext = userContext ?? {
    id: user.id,
    email: user.email ?? '',
    firstName: '',
    lastName: '',
    roles: heldRoles,
  }

  // Only staff roles may see the Internal AI Assistant
  // ANY staff role qualifies. Testing only the primary role hid the assistant
  // from a multi-role user whose precedence-winning role happened not to be on
  // the staff-AI list, even though another role they hold is.
  const showAIAssistant = heldRoles.some((r) => STAFF_AI_ROLES.has(String(r).toLowerCase()))

  return (
    <ShellProvider>
      {/* WAVE 159 (lane 159K1): the shared shell in the owner's visual reference — navy journey rail, a header carrying the
          breadcrumb, scope chip, search, help, decisions and one primary action, the page on the light canvas. A keyboard user
          skips the rail with the first Tab. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-xl focus:bg-card focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow-panel focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to main content
      </a>
      <div className="flex h-screen bg-canvas">
        {/* Desktop sidebar — hidden below lg breakpoint */}
        <div className="hidden lg:flex w-64 border-r border-sidebar-border bg-sidebar">
          <Sidebar navigation={navigation} userContext={safeUserContext} badgeCounts={badgeCounts} tenantName={tenantName} tenantLogoUrl={tenantLogoUrl} />
        </div>

        <div className="flex-1 flex flex-col overflow-hidden">
          <Header navigation={navigation} userContext={safeUserContext} badgeCounts={badgeCounts} scope={badgeCounts?.nav_scope ?? null} scopeName={badgeCounts?.scope_name ?? null} tenantName={tenantName} voiceLauncher={showAIAssistant} />

          {/* Staff "act as tenant" banner — visible only during an active impersonation. */}
          <ImpersonationBanner />
          {/* ToS re-acceptance gate — visible only when the signed-in user's
              acceptance is behind the current platform_settings.tos_version. */}
          <TosReacceptanceBanner />
          {scopeNotice && <OfficeScopeNotice notice={scopeNotice} pathname={pathname} />}

          <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto pb-20 lg:pb-0 bg-canvas focus:outline-none">
            {/* The footer and the launcher clearance sit INSIDE this wrapper, after the page (wave 159 round QZ, lane QU0). The
                wrapper is exactly main's height (h-full — pages that fill the screen size themselves against it), so a page
                taller than the screen overflows it; siblings AFTER the wrapper were laid out at main's height, i.e. in the
                middle of a long page — the rights notice was drawn across the page's cards (measured, lane QU0 renders) and the
                clearance block added no room at the end. In flow after the page's own box, both follow its real end. */}
            <div className="h-full">
              {children}
              {/* The platform's DISPLAYED rights notice (wave 144 — owner ruling 18; lane 144H Outside-lane 5). */}
              <footer className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <a href="/legal" className="underline underline-offset-2 hover:text-foreground">Copyright and licensing notice</a>
              </footer>
              {/* Launcher clearance: the end of every page scrolls clear of the floating launchers, ONCE, here — pages do not
                  add their own pb-24 (wave 159 round QZ, lane SH — SH4). Below lg it is exactly the dock: the dock's own base
                  (--launcher-base in app/globals.css: the bottom nav's height + a 1rem gap when the nav is drawn, 1.5rem when it
                  is not) + the 3.5rem launcher + a 0.5rem margin — read from the same variable, so the two cannot drift. The
                  rights notice above it scrolls clear too. It used to be a fixed 6rem, which ended the page 1rem UNDER the
                  docked mic, and main's pb-20 adds nothing once a page overflows this h-full wrapper. From lg nothing floats
                  (the assistant and the mic live in the header); the lg:h-20 margin stays. */}
              <div aria-hidden="true" data-launcher-clearance="" className="h-[calc(var(--launcher-base)_+_4rem)] lg:h-20" />
            </div>
          </main>

          {!hideBottomNav && (
            <div className="lg:hidden fixed bottom-0 left-0 right-0 border-t border-border bg-card">
              <MobileBottomNav items={navigation.mobileBottomNav} />
            </div>
          )}
        </div>

        {/* Mobile sidebar drawer — slide-in from left, toggled by hamburger */}
        <MobileSidebarDrawer
          navigation={navigation}
          userContext={safeUserContext}
          badgeCounts={badgeCounts}
          tenantName={tenantName}
          tenantLogoUrl={tenantLogoUrl}
        />

        {/* Internal AI Assistant — staff roles only.
            PageContextAssistant derives { contactId, listingId, transactionId, offerId }
            from the URL so the copilot is always context-aware. */}
        {showAIAssistant && (
          <PageContextAssistant
            role={primaryRole}
            userId={safeUserContext.id}
            launcher="header"
          />
        )}

        {/* Cmd+K Command Palette — entries are role-filtered inside the
            component via visiblePaletteItems (the same getNavigationForRole
            the sidebar uses); it reads roles from useAuth itself and fails
            closed to an empty list until they resolve. */}
        <CommandPalette />

        {/* Universal Shell — unified inbox slide-out (press U or click header inbox button) */}
        <ShellInboxOutlet />

        {/* ONE floating assistant surface (consolidation 2026-07): the typed
            InternalAIAssistant above IS the ask+voice brain (text chat + browser
            STT), launched from its own FAB. The premium ElevenLabs voice is the
            second, access-gated tier below. The redundant text-chat FAB
            (FloatingChatFAB, which merely re-opened the assistant) was removed.
            The visual D-ID avatar deliberately does NOT mount here — the agent
            doesn't want to see/hear their own clone (uncanny valley); customers
            see it in their portal via PortalChatLauncher. */}

        {/* Premium voice tier — the ElevenLabs Conversational AI overlay, access-gated (getVoiceAssistantAccess); shows only
            when voice is enabled. TOMBSTONE (wave 159 round QZ, lane SE): the floating mic mounted here below lg is gone — it sat
            on page cards wherever a page scrolled. Survivor: the header's mic at every width (header.tsx, voiceLauncher). */}
        {showAIAssistant && <VoiceAssistantOverlay />}
      </div>
    </ShellProvider>
  )
}

function ShellInboxOutlet() {
  const { inboxOpen, setInboxOpen } = useShell()
  return <UnifiedInboxSlideOut open={inboxOpen} onOpenChange={setInboxOpen} />
}

/** PURE-ish — the brokerage name a page rendered from the SESSION on the server (`data-session-tenant-name` inside #main-content —
 *  exceptions-first-panel.tsx masthead), read after the page renders and re-read when the page's content changes (the same
 *  observer pattern as sidebar.tsx usePageLinkPaths). Null when the page declares none. Never a request of its own. */
function usePageTenantName(pathname: string | null, shellDrawn: boolean): string | null {
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    const main = !shellDrawn || typeof document === 'undefined' ? null : document.getElementById('main-content')
    if (!main) { setName(null); return }
    let frame = 0
    const read = () => {
      frame = 0
      const v = main.querySelector<HTMLElement>('[data-session-tenant-name]')?.getAttribute('data-session-tenant-name')?.trim() || null
      setName((prev) => (prev === v ? prev : v))
    }
    read()
    const observer = new MutationObserver(() => { if (!frame) frame = window.requestAnimationFrame(read) })
    observer.observe(main, { childList: true, subtree: true })
    return () => { observer.disconnect(); if (frame) window.cancelAnimationFrame(frame) }
  }, [pathname, shellDrawn])
  return name
}

/**
 * The narrowed roster admin's office notice (wave 158, lane 158K): the sentence (navigation-config.ts navScopeNotice) and the
 * door to Settings → Offices. ONE "Offices and access" link per screen (wave 159 round QZ pass 9, lane WS — the review, office
 * broker on the Command Center: the banner's link and the page's own scope block's link, side by side). The page that states
 * the same scope keeps its own door; the banner keeps its sentence and leaves out only its link while a link to the same page
 * is visible in the page itself — the rail's rule for a sub-menu item the page already links to (sidebar.tsx
 * usePageLinkPaths, lane SH — SH9), read the same way. The banner never steps aside on a route's say-so: a page's block does
 * not render for every viewer this notice reaches (a refused seat reads the page's denial; the page reads its own scope, which
 * can differ from the badge route's), so where the page shows no link the banner keeps its own.
 */
function OfficeScopeNotice({ notice, pathname }: { notice: string; pathname: string }) {
  const pageLinksOffices = usePageLinkPaths(pathname).has(OFFICE_ACCESS_HREF)
  return (
    <p role="status" data-testid="office-scope-notice" className="border-b border-border bg-muted px-4 py-2 text-sm text-foreground">
      {notice}
      {!pageLinksOffices && (
        <>
          {' '}
          <a href={OFFICE_ACCESS_HREF} className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">
            Offices and access
          </a>
        </>
      )}
    </p>
  )
}

interface MobileSidebarDrawerProps {
  navigation: NavigationConfig
  userContext: UserContext
  badgeCounts?: Partial<BadgeCounts>
  tenantName?: string | null
  tenantLogoUrl?: string | null
}

function MobileSidebarDrawer({ navigation, userContext, badgeCounts, tenantName, tenantLogoUrl }: MobileSidebarDrawerProps) {
  const { mobileSidebarOpen, setMobileSidebarOpen } = useShell()
  const pathname = usePathname()

  const closeRef = React.useRef<HTMLButtonElement>(null)

  // Close drawer on navigation
  useEffect(() => {
    setMobileSidebarOpen(false)
  }, [pathname, setMobileSidebarOpen])

  // A modal menu: focus moves into it on open and Escape closes it (WCAG 2.1.2 / 2.4.3).
  useEffect(() => {
    if (!mobileSidebarOpen) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileSidebarOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileSidebarOpen, setMobileSidebarOpen])

  if (!mobileSidebarOpen) return null

  return (
    // Backdrop
    <div
      className="fixed inset-0 z-50 lg:hidden"
      onClick={() => setMobileSidebarOpen(false)}
    >
      {/* Dim overlay */}
      <div className="absolute inset-0 bg-foreground/40" aria-hidden="true" />

      {/* Drawer panel — stop click propagation so clicks inside don't close */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className="absolute left-0 top-0 h-full w-72 max-w-[85vw] bg-sidebar shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-end p-2 border-b border-sidebar-border">
          <button
            ref={closeRef}
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            className="grid min-h-touch min-w-touch place-items-center rounded-xl text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring transition-colors"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <Sidebar navigation={navigation} userContext={userContext} badgeCounts={badgeCounts} tenantName={tenantName} tenantLogoUrl={tenantLogoUrl} />
        </div>
      </div>
    </div>
  )
}
