import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { MarketIntelligencePanel } from "@/app/components/dashboard/listings/market-intelligence-panel"
import { CmaHistorySheet } from "@/app/components/dashboard/listings/cma-history-sheet"
import { ListingsNewButton } from "@/app/dashboard/listings/listings-new-button"
import { resolveUserTeam } from "@/lib/kernel/resolve-user-team"
import { ListingStatusSelect } from "@/app/components/dashboard/listings/listing-status-select"
import { MassCMAButton } from "@/app/components/dashboard/listings/mass-cma-button"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
// ONE deal vocabulary (CLAUDE.md §6) — the same three the transactions board reads: which statuses are a deal under
// contract (lib/transactions/transaction-status.ts), the label each status is shown with (lib/kernel/status-override.ts),
// and the closing day a deal is expected on (lib/transactions/closing-dates.ts).
import { isInEscrow } from "@/lib/transactions/transaction-status"
import { statusLabel } from "@/lib/kernel/status-override"
import { resolveClosingDates } from "@/lib/transactions/closing-dates"
import { DEAL_CONTINGENCY_COLUMNS, underContractLabel, type DealContingencyFacts } from "@/lib/transactions/contingency-deadlines"
// The ONE definition of who is on a deal (every side) — the rule the Transactions door scopes an agent's deals by — and the
// ONE closing countdown (overdue included) every board prints (wave 159 round QZ, lane SC).
import { agentsOnDeal } from "@/lib/transactions/role-guard"
import { closingCountdown } from "@/lib/kernel/closing-war-room"
// The ONE AI-off line (names who can turn it on) and the tenant-admin roster that decides whether this viewer asks their broker
// or asks support (wave 159 round QZ, lane FR-C).
import { aiOffNotice, AI_OFF_SUPPORT_HREF } from "@/lib/ai/ai-error"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import {
  Home,
  DollarSign,
  Clock,
  TrendingUp,
  Eye,
  Share2,
  BarChart3,
  MapPin,
  Sparkles,
  ArrowRight,
  Plus,
  AlertTriangle,
} from "lucide-react"

export const dynamic = "force-dynamic"

/** Days since the listing entered its current stage — NULL when no stage date is on file (unknown, never 0). */
function daysOnMarket(stageUpdatedAt: string | null | undefined): number | null {
  if (!stageUpdatedAt) return null
  const t = new Date(stageUpdatedAt).getTime()
  return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86_400_000)) : null
}

/** The page header — one name for the screen: "My Listings", the same words as the nav item, top bar and breadcrumb. */
function ListingsHeader({ brokerageName }: { brokerageName: string | null }) {
  return (
    <div className="min-w-0">
      {/* The brokerage's name sits beside the title on its baseline (as My Contacts does), not floating alone at the right. */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-2xl font-bold text-foreground">My Listings</h1>
        {brokerageName && <span className="text-sm font-medium text-muted-foreground">{brokerageName}</span>}
      </div>
      <p className="text-muted-foreground">Your property inventory and how it is performing</p>
    </div>
  )
}

/**
 * WAVE 159 · ROUND QZ · LANE FH — THE FAILED READ IS SAID, NEVER DRAWN AS AN EMPTY BOARD.
 * A refused read used to fall through to `listings ?? []`: four zero tiles, "0 total" and "No listings found. Create your
 * first listing" — the empty tenant, pixel for pixel, while the agent's inventory sat untouched on file. That told an agent
 * to re-create inventory during an outage. On a refused read the page now renders ONLY this card (CLAUDE.md §3, §4 fail closed).
 */
function ListingsLoadFailure({ brokerageName }: { brokerageName: string | null }) {
  return (
    <div className="px-4 sm:px-6 py-6 space-y-6">
      <ListingsHeader brokerageName={brokerageName} />
      <SurfaceState
        kind="error"
        title="We couldn't load your listings just now."
        detail="Nothing has been changed — your listings are still on file. Try again in a moment, or tell your broker if it keeps happening."
        next={{ label: "Try again", href: "/dashboard/listings" }}
      />
    </div>
  )
}

/** A YYYY-MM-DD day shown as itself (no timezone shift) — the transactions board's own format. */
function formatDay(d: string): string {
  const t = new Date(`${d}T12:00:00Z`)
  return Number.isFinite(t.getTime()) ? t.toLocaleDateString("en-US", { timeZone: "UTC" }) : d
}

/** An offer still open on a listing that is UNDER CONTRACT is a backup offer — the accepted one became the deal (lane TC). */
function backupOfferLabel(n: number): string {
  return `Review ${n} backup offer${n === 1 ? "" : "s"}`
}

/** The deal a listing is under contract on — the facts the row shows in place of the listing's own status. */
type ListingDeal = { id: string; status: string; price: number | null; closingDay: string | null; closingExpected: boolean; contingencies: DealContingencyFacts }

/**
 * WAVE 159 · ROUND QZ · LANE FQ4 — THE LISTING SAYS WHAT ITS DEAL SAYS.
 * `listings.status` moves only through the listing's own lifecycle machine (lib/kernel/lifecycle.ts statusForStage) and on
 * close (lib/kernel/transactions.ts sets "sold"). An accepted offer moves the TRANSACTION to under contract
 * (lib/transactions/offer-bridge.ts, entityType "transaction") and leaves the listing row where it was — so the same house
 * read "Active · $450,500" here and "Under Contract · $446,000 · closing 12/28" on Transactions. The real model allows that
 * divergence, so the board derives the row from the deal: a listing with a deal IN ESCROW shows the deal's status label,
 * contract price and closing day, counts under Pending/Contract, and leaves Active Listings, Total Volume and the days-on-
 * market average. The listing row itself is not rewritten here (a page render is not a lifecycle transition).
 */
/*
 * WAVE 159 · ROUND QZ · LANE SC — ONE SOURCE WITH TRANSACTIONS. This board is the viewer's OWN listings, and a deal drives a
 * row only when the viewer is ON that deal (agentsOnDeal — agent_id, buyer_agent_id or seller_agent_id): the same rule the
 * Transactions door (app/actions/transactions.ts getTransactions, `agents: ["agent_id", "buyer_agent_id", "seller_agent_id"]`)
 * and the live row policy `agent_read_own_transactions` apply to an agent's deals. The read below used to take every deal on
 * the listing that row security let through, so a colleague's deal on Jordan's listing read "Under Contract · $384,000 ·
 * Open the deal" here while Jordan's Transactions screen — rightly — did not list it: two screens, one fact, two answers.
 */
function dealsByListing(rows: Array<Record<string, any>>, viewerAgentId: string): Record<string, ListingDeal> {
  const out: Record<string, ListingDeal> = {}
  for (const t of rows) {
    const status = String(t.status ?? "").toLowerCase()
    if (!t.listing_id || !isInEscrow(status) || out[t.listing_id]) continue
    if (!agentsOnDeal(t).includes(viewerAgentId)) continue
    const c = resolveClosingDates(t)
    const day = c.anticipated?.date ?? c.contractual?.date ?? null
    const price = t.purchase_price == null ? null : Number(t.purchase_price)
    out[t.listing_id] = { id: String(t.id), status, price: price != null && Number.isFinite(price) ? price : null, closingDay: day, closingExpected: !!c.anticipated && day === c.anticipated.date, contingencies: t }
  }
  return out
}

/** The listing's own cover when no photo is on file: a house mark over its street number on the brand color, with the
 *  brokerage's logo in the corner when one is on file. The street name is NOT repeated here (wave 159 round QZ, lane FR-C): the
 *  full address is the row's heading right beside it, and a 48 px tile could only print it cut ("Marsh Hawk…"). A listing with
 *  no street number falls back to the house mark alone — the heading beside it still names it. */
function ListingCover({ address, logoUrl }: { address: string | null; logoUrl: string | null }) {
  const a = String(address ?? "").split(",")[0].trim()
  const m = /^(\d+[A-Za-z]?)\s+(.*)$/.exec(a)
  const number = m ? m[1] : null
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center gap-0.5 bg-primary px-1 text-center text-primary-foreground" data-listing-cover>
      <Home className="h-3.5 w-3.5 opacity-80 sm:h-4 sm:w-4" aria-hidden="true" />
      {number && <span className="text-sm font-bold leading-none sm:text-base">{number}</span>}
      {logoUrl && <img src={logoUrl} alt="" className="absolute bottom-0.5 right-0.5 h-2.5 w-auto max-w-[60%] object-contain opacity-80" />}
    </div>
  )
}

/** A dollar amount as the tiles print it ($830K, $1.2M). */
function compactUsd(n: number): string {
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `$${(n / 1_000).toFixed(0)}K` : `$${n.toLocaleString()}`
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bgColor: string }> = {
  active: { label: "Active", color: "text-green-700", bgColor: "bg-green-100" },
  pending: { label: "Pending", color: "text-amber-700", bgColor: "bg-amber-100" },
  under_contract: { label: "Under Contract", color: "text-blue-700", bgColor: "bg-blue-100" },
  sold: { label: "Sold", color: "text-purple-700", bgColor: "bg-purple-100" },
  expired: { label: "Expired", color: "text-red-700", bgColor: "bg-red-100" },
  withdrawn: { label: "Withdrawn", color: "text-gray-700", bgColor: "bg-gray-100" },
  coming_soon: { label: "Coming Soon", color: "text-purple-700", bgColor: "bg-purple-100" },
}

export default async function ListingsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login")
  }

  // Load agent record + user profile. BOTH errors are read (CLAUDE.md §3): a refused agents read used to land on
  // "Finishing your account setup" — a failure drawn as an onboarding state.
  const [{ data: agentRecord, error: agentError }, { data: userProfile, error: profileError }] = await Promise.all([
    supabase.from("agents").select("id").eq("user_id", user.id).maybeSingle(),
    supabase.from("users").select("first_name, last_name, brokerage_id, user_type").eq("id", user.id).maybeSingle(),
  ])
  if (agentError || profileError) return <ListingsLoadFailure brokerageName={null} />

  // Build query — if no agent record found, fall back to user.id for brokers/admins
  // NOT `?? user.id` (m348) — listings.agent_id FKs agents, so the users id
  // matched nothing and the page showed an empty inventory as if that were real.
  const agentId = agentRecord?.id ?? ""
  if (!agentId) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Finishing your account setup — refresh in a moment to view your listings.
      </div>
    )
  }
  const brokerageId = userProfile?.brokerage_id ?? ""
  // The brokerage's name beside the H1 (identity — the transactions page already shows it). The tenant is the session's
  // own users row. A refused or empty read omits the label; it is a name, never a number.
  const { data: brokerageRow, error: brokerageError } = brokerageId
    ? await supabase.from("brokerages").select("name, logo_url").eq("id", brokerageId).maybeSingle()
    : { data: null, error: null }
  const brokerageName = !brokerageError ? ((brokerageRow as { name?: string | null } | null)?.name ?? null) : null
  const brokerageLogoUrl = !brokerageError ? ((brokerageRow as { logo_url?: string | null } | null)?.logo_url ?? null) : null
  // ONE ANSWER for "which team is this agent on" (lib/kernel/resolve-user-team.ts)
  // — threaded to FormWizard.teamId (via ListingsNewButton), which scopes
  // e-sign template/provider resolution to the agent's team.
  const { teamId } = await resolveUserTeam(supabase, user.id, agentId)

  // Fetch listings with correct schema columns. The ERROR is read: a refused read renders the failure card, never
  // the empty board (wave 159 round QZ, lane FH).
  const { data: listings, error: listingsError } = await supabase
    .from("listings")
    .select("id, address, city, state, list_price, status, lifecycle_stage, bedrooms, bathrooms, sqft, created_at, stage_updated_at, showing_count, primary_photo_url")
    .eq("agent_id", agentId)
    // ARCHIVE FILTER. This is the agent's listings BOARD — the working surface a
    // broker means when they ask for a listing to be removed. A listing is
    // RETAINED, never deleted (owner's ruling: "listing shouldn't be deleted
    // because of rules of needing to keep real estate records"), and
    // `listings.deleted_at` carries that state; see lib/kernel/listing-archive.ts
    // for why that column and not `status`. Without this predicate the archive is
    // a no-op here and the archived listing keeps counting toward the active
    // volume and DOM stats computed below. Pinned by
    // scripts/listing-archive-simulator.ts section 3.
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(50)

  if (listingsError) return <ListingsLoadFailure brokerageName={brokerageName} />
  const board = listings ?? []

  // Fetch pending offer counts per listing (for the offer link). The ERROR is read: a refused offers read is a PARTIAL
  // failure — the listings still render, and the board says offer counts are unavailable rather than drawing no offers.
  const listingIds = board.map(l => l.id)
  const { data: offerCounts, error: offersError } = listingIds.length > 0
    ? await supabase
        .from("offers")
        .select("listing_id")
        .in("listing_id", listingIds)
        .in("status", ["submitted", "pending", "received"])
    : { data: [], error: null }
  const offersUnavailable = !!offersError

  const offerCountByListing: Record<string, number> = {}
  for (const offer of offersUnavailable ? [] : (offerCounts ?? [])) {
    offerCountByListing[offer.listing_id] = (offerCountByListing[offer.listing_id] ?? 0) + 1
  }

  // The deals on these listings (wave 159 round QZ, lane FQ4 — see dealsByListing). The ERROR is read: a refused read is a
  // PARTIAL failure — the listings render with their own status, and the board says contract status is unavailable.
  const { data: dealRows, error: dealsError } = listingIds.length > 0
    ? await supabase
        .from("transactions")
        .select(`id, listing_id, agent_id, buyer_agent_id, seller_agent_id, status, purchase_price, estimated_close_date, close_date, actual_close_date, contract_closing_date, contract_closing_terms, contract_closing_source, ${DEAL_CONTINGENCY_COLUMNS}`)
        .in("listing_id", listingIds)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
    : { data: [], error: null }
  const dealsUnavailable = !!dealsError
  const dealByListing = dealsUnavailable ? {} : dealsByListing((dealRows ?? []) as Array<Record<string, any>>, agentId)
  const today = new Date()

  // Calculate stats. A listing whose deal is in escrow is under contract whatever its own row still says.
  const activeListings = board.filter(l => l.status === "active" && !dealByListing[l.id])
  // `under_contract` is a DEAL status, never a listings.status (the live CHECK: scripts/check-vocabularies.ts) — a listing
  // under contract reads "pending" on its own row, or carries a deal in escrow; either counts here, once.
  const pendingListings = board.filter(l => l.status === "pending" || !!dealByListing[l.id])
  const comingSoonListings = board.filter(
    l => l.lifecycle_stage === "COMING_SOON_PREP" || l.lifecycle_stage === "COMING_SOON_ACTIVE"
  )
  const totalVolume = activeListings.reduce((sum, l) => sum + (l.list_price || 0), 0)
  // Under-contract volume — the deal's contract price where one is on file, else the list price (wave 159 round QZ, lane FR-C):
  // Total Volume read a bare "—" above two contracts worth $830,000. It is the active list volume PLUS what is under contract,
  // and the tile says which is which.
  const contractVolume = pendingListings.reduce((sum, l) => sum + (dealByListing[l.id]?.price ?? l.list_price ?? 0), 0)
  const boardVolume = totalVolume + contractVolume
  // Derive DOM from stage_updated_at as a proxy (no days_on_market column). A listing with NO stage date has an UNKNOWN
  // days on market — it is left out of the average, never counted as a real 0; with none known the tile reads "—", as
  // Total Volume already does (wave 159 round QZ, lane FH).
  const knownDoms = activeListings.map(l => daysOnMarket(l.stage_updated_at)).filter((d): d is number => d != null)
  const avgDaysOnMarket: number | null = knownDoms.length > 0
    ? Math.round(knownDoms.reduce((sum, d) => sum + d, 0) / knownDoms.length)
    : null
  const hasListings = board.length > 0
  const aiConfigured = !!process.env.AI_GATEWAY_API_KEY
  // WHO can turn AI on (wave 159 round QZ, lane FR-C, owner ruling): an agent asks their broker and is never pointed at a page
  // they cannot open; a tenant admin asks support. The seat is the session's own users row.
  const viewerIsTenantAdmin = TENANT_ADMIN_USER_TYPES.has(String((userProfile as { user_type?: string | null } | null)?.user_type ?? "").toLowerCase())
  const aiOff = { brokerageName, viewerIsTenantAdmin }

  return (
    <div className="space-y-6">
      {/* Page Header FIRST — the screen's name and the brokerage lead. At 390 the five actions below wrap into rows, and
          they used to do it ABOVE the H1, pushing the title down the screen (wave 159 round QZ, lane FH). */}
      <div className="px-4 sm:px-6 pt-6">
        <ListingsHeader brokerageName={brokerageName} />
      </div>

      {/* Command Strip — wraps cleanly on mobile */}
      <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-3 border-y border-border bg-muted/30">
        <ListingsNewButton brokerageId={brokerageId} agentUserId={user.id} teamId={teamId} />
        <Link href="/dashboard/listings/analytics">
          <Button variant="outline" size="sm" className="gap-2 min-h-touch sm:min-h-0">
            <BarChart3 className="h-4 w-4" />
            Analytics
          </Button>
        </Link>
        <Link href="/dashboard/listings/marketing">
          <Button variant="outline" size="sm" className="gap-2 min-h-touch sm:min-h-0">
            <Share2 className="h-4 w-4" />
            Marketing Hub
          </Button>
        </Link>
        <div className="flex-1 hidden sm:block" />
        {hasListings && aiConfigured ? (
          <>
            <Link href="/dashboard/listings/ai-pricing">
              <Button variant="ghost" size="sm" className="gap-2 text-primary min-h-touch sm:min-h-0">
                <Sparkles className="h-4 w-4" />
                AI Price Analysis
              </Button>
            </Link>
            {agentRecord?.id && <MassCMAButton />}
          </>
        ) : hasListings ? (
          /* Both tools write with an AI model; with no provider configured they could only fail, so the strip says why they
             are not here instead of offering two buttons that end in an error (wave 159 round QZ, lane FQ4). */
          /* The icon stays INLINE, top-aligned at the left of the text however it wraps: a wrapping flex row put the sparkle alone
             on a line above the sentence at 390 (wave 159 round QZ, lane TC). The support link wraps with the sentence. */
          <p className="flex min-w-0 items-start gap-2 self-center text-xs text-muted-foreground" data-ai-off>
            <Sparkles className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              {aiOffNotice("AI price analysis", aiOff)}
              {viewerIsTenantAdmin && (
                <>
                  {" "}
                  <Link href={AI_OFF_SUPPORT_HREF} className="font-medium text-foreground underline underline-offset-2">Ask support</Link>
                </>
              )}
            </span>
          </p>
        ) : (
          /* Nothing to analyze yet. The agent still learns both tools exist, from one visible line that says why they are not
             here — not from two buttons that can never be pressed (a title-only reason never shows on a phone, and the UI wiring
             census counts a control that is disabled in every render as a dead surface). */
          <p className="flex min-w-0 items-start gap-2 self-center text-xs text-muted-foreground">
            <Sparkles className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">AI price analysis and opportunity scans open once you have a listing.</span>
          </p>
        )}
      </div>

      <div className="px-4 sm:px-6 space-y-6">
        {/* Status Radar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="border-l-4 border-l-green-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Active Listings</p>
                  <p className="text-2xl font-bold text-foreground">{activeListings.length}</p>
                </div>
                <Home className="h-8 w-8 text-green-600 opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-amber-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Pending/Contract</p>
                  <p className="text-2xl font-bold text-foreground">{pendingListings.length}</p>
                </div>
                <Clock className="h-8 w-8 text-amber-600 opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-blue-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Total Volume</p>
                  <p className="text-2xl font-bold text-foreground" data-total-volume>{boardVolume > 0 ? compactUsd(boardVolume) : "—"}</p>
                  {/* What the number is made of — "—" never sits alone above priced contracts (lane FR-C). */}
                  {contractVolume > 0 && (
                    <p className="text-xs text-muted-foreground">
                      ${contractVolume.toLocaleString()} under contract{totalVolume > 0 ? ` · $${totalVolume.toLocaleString()} active` : ""}
                    </p>
                  )}
                  {/* A "—" never sits alone: with no listings it says so (wave 159 round QZ, lane SC3). */}
                  {!hasListings && <p className="text-xs text-muted-foreground">No listings yet</p>}
                </div>
                <DollarSign className="h-8 w-8 text-blue-500 opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-purple-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Avg Days on Market</p>
                  {/* Listings on file but none on the market is a fact, said in words — not a dash (lane SC3). */}
                  <p className="text-2xl font-bold text-foreground" data-avg-dom>{avgDaysOnMarket ?? (hasListings && activeListings.length === 0 ? "None active" : "—")}</p>
                  {avgDaysOnMarket != null && knownDoms.length < activeListings.length && (
                    <p className="text-xs text-muted-foreground">
                      from {knownDoms.length} of {activeListings.length} active listings with a start date
                    </p>
                  )}
                  {/* "—" with a reason: active listings with no start date on file are not averaged as 0 (lane FQ4). */}
                  {avgDaysOnMarket == null && activeListings.length > 0 && (
                    <p className="text-xs text-muted-foreground">No start date on file</p>
                  )}
                  {/* "—" with a reason when every listing is past the market (under contract, sold): the average is over ACTIVE
                      listings, and there are none right now (lane FR-C). */}
                  {avgDaysOnMarket == null && activeListings.length === 0 && hasListings && (
                    <p className="text-xs text-muted-foreground">Days on market counts active listings only</p>
                  )}
                  {!hasListings && <p className="text-xs text-muted-foreground">No listings yet</p>}
                </div>
                <TrendingUp className="h-8 w-8 text-purple-500 opacity-50" />
              </div>
            </CardContent>
          </Card>

          {comingSoonListings.length > 0 && (
            <Card className="border-l-4 border-l-violet-500 col-span-2 md:col-span-4">
              <CardContent className="p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-violet-500" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {comingSoonListings.length} listing{comingSoonListings.length !== 1 ? "s" : ""} in Coming Soon mode
                    </p>
                    <p className="text-xs text-muted-foreground">Building buyer anticipation before going active</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Listings Grid */}
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-lg">All Listings</CardTitle>
              <Badge variant="secondary">{board.length} total</Badge>
            </div>
            {offersUnavailable && (
              <p role="status" className="flex items-center gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Offers unavailable right now — a listing may have offers that are not shown here.
              </p>
            )}
            {dealsUnavailable && (
              <p role="status" className="flex items-center gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Contract status unavailable right now — a listing may be under contract without it showing here.
              </p>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {hasListings ? (
              <div>
                {board.map((listing) => {
                    const isComingSoon =
                      listing.lifecycle_stage === "COMING_SOON_PREP" ||
                      listing.lifecycle_stage === "COMING_SOON_ACTIVE"
                    const deal = dealByListing[listing.id] ?? null
                    // A HOME UNDER CONTRACT IS WORDED BY THE ONE RULE (wave 159 round QZ, lane YI — owner ruling 2026-12-26,
                    // lib/transactions/contingency-deadlines.ts underContractLabel): the deal's contingencies say "Active Under
                    // Contract", "Pending" or "Under Contract" — the same words the public page and the seller's portal print. A
                    // `pending` listing whose deal is not the viewer's (or not readable) has no facts here: "Under Contract". A deal
                    // at clear to close keeps the deal's own word — it is past every contingency.
                    const statusConfig = deal
                      ? { ...STATUS_CONFIG.under_contract, label: deal.status === "clear_to_close" ? statusLabel("transaction", deal.status) : underContractLabel(deal.contingencies) }
                      : isComingSoon
                      ? STATUS_CONFIG.coming_soon
                      : listing.status === "pending"
                      ? { ...STATUS_CONFIG.pending, label: underContractLabel(null) }
                      : STATUS_CONFIG[listing.status] || STATUS_CONFIG.active
                    const pendingOffers = offerCountByListing[listing.id] ?? 0
                    const dom = deal ? null : daysOnMarket(listing.stage_updated_at)
                    return (
                      /* MOBILE ADAPTS: below sm the row stacks — address (wrapping, never truncated to nothing), then the
                         facts, then price, then the controls on their own line — so nothing overlaps at 360–390. */
                      <div key={listing.id} className="flex flex-col sm:flex-row sm:items-stretch border-b last:border-b-0 border-border hover:bg-muted/50 transition-colors">
                        <Link
                          href={`/dashboard/listings/${listing.id}/lifecycle`}
                          className="flex-1 p-4 pb-2 sm:pb-4 flex items-start sm:items-center gap-3 sm:gap-4 min-w-0"
                        >
                          <div className="flex-shrink-0 w-12 h-12 sm:w-16 sm:h-16 bg-muted rounded-lg overflow-hidden flex items-center justify-center">
                            {/* The listing's own photo where one is on file; its titled cover (street number and street over
                                the brand color) when none is — never a generic house glyph (wave 159 round QZ, lane FQ4). */}
                            {listing.primary_photo_url ? (
                              <img src={listing.primary_photo_url} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <ListingCover address={listing.address} logoUrl={brokerageLogoUrl} />
                            )}
                          </div>
                          <div className="flex-1 min-w-0 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
                            <div className="min-w-0 sm:flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-medium text-foreground break-words sm:truncate">{listing.address}</h3>
                                <Badge className={`${statusConfig.bgColor} ${statusConfig.color} text-xs flex items-center gap-1`}>
                                  {isComingSoon && (
                                    <span className="relative flex h-2 w-2">
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75" />
                                      <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500" />
                                    </span>
                                  )}
                                  {statusConfig.label}
                                </Badge>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-sm text-muted-foreground">
                                <span className="whitespace-nowrap">
                                  <MapPin className="inline-block h-3 w-3 mr-1 align-[-0.125em]" aria-hidden="true" />
                                  {listing.city}, {listing.state}
                                </span>
                                {listing.bedrooms && <span className="whitespace-nowrap">{listing.bedrooms} bd</span>}
                                {listing.bathrooms && <span className="whitespace-nowrap">{listing.bathrooms} ba</span>}
                                {listing.sqft && <span className="whitespace-nowrap">{listing.sqft.toLocaleString()} sqft</span>}
                              </div>
                            </div>
                            <div className="sm:flex-shrink-0 sm:text-right">
                              {deal ? (
                                <>
                                  <p className="text-lg font-bold text-foreground" data-contract-price>
                                    {deal.price != null ? `$${deal.price.toLocaleString()}` : "Contract price not set"}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {deal.price != null ? "Contract price" : ""}
                                    {deal.price != null && listing.list_price != null ? ` · listed at $${listing.list_price.toLocaleString()}` : ""}
                                    {deal.closingDay && !closingCountdown(deal.closingDay, today)?.overdue ? `${deal.price != null ? " · " : ""}closing ${formatDay(deal.closingDay)}${deal.closingExpected ? " (expected)" : ""}` : ""}
                                  </p>
                                  {/* A closing day that has PASSED on a deal still in escrow is overdue, and says what to do — it read
                                      "closing 12/23/2026 (expected)" on 12/24 as if it were still ahead (wave 159 round QZ, lane SC). */}
                                  {deal.closingDay && closingCountdown(deal.closingDay, today)?.overdue && (
                                    <p className="text-xs font-medium text-red-700" data-closing-overdue>
                                      {`${deal.closingExpected ? "Expected close" : "Closing date"} ${formatDay(deal.closingDay)} has passed — update the date or close the deal`}
                                    </p>
                                  )}
                                </>
                              ) : (
                                <>
                                  <p className="text-lg font-bold text-foreground">
                                    {listing.list_price != null ? `$${listing.list_price.toLocaleString()}` : "Price not set"}
                                  </p>
                                  {/* Under contract by its own row, with no deal the viewer is on: said, so the gap to the
                                      Transactions screen (which lists only the viewer's deals) is explained, not silent. */}
                                  {listing.status === "pending" && !dealsUnavailable && (
                                    <p className="text-xs text-muted-foreground" data-no-own-deal>No deal of yours on Transactions yet</p>
                                  )}
                                </>
                              )}
                              <div className="flex items-center sm:justify-end gap-3 mt-0.5 text-xs text-muted-foreground">
                                {listing.showing_count != null && listing.showing_count > 0 && (
                                  <span className="flex items-center gap-1">
                                    <Eye className="h-3 w-3" />
                                    {listing.showing_count} showings
                                  </span>
                                )}
                                {dom != null && (
                                  <span>{dom} DOM</span>
                                )}
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="hidden sm:block h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="sr-only">Open the listing</span>
                        </Link>
                        <div className="flex flex-wrap items-center gap-1 px-4 pb-3 sm:p-0 sm:pr-3 sm:flex-nowrap">
                          {/* The one obvious next step: an offer on the listing is a link to the seller's decision room,
                              not a passive chip. Outside the row link (a link inside a link is invalid HTML). */}
                          {/* A listing whose deal is IN ESCROW takes its status from the deal (the badge above): a select reading
                              the listing row's own "Active" beside an "Under Contract" badge told one row two statuses (wave 159
                              round QZ, lane FR-C). The deal is where that status moves, so the row links there instead — and it is
                              the row's PRIMARY action (lane TC). An offer still open on a listing under contract is not the accepted
                              one (that one became the deal), so it is a BACKUP offer and says so, as the secondary action: it read
                              "Review 1 offer" as the primary beside a contract price and a closing date. */}
                          {deal ? (
                            <>
                              <Link href={`/dashboard/transactions/${deal.id}`} data-status-follows-deal>
                                <Button size="sm" className="min-h-touch sm:min-h-0">
                                  Open the deal
                                </Button>
                              </Link>
                              {pendingOffers > 0 && (
                                <Link href={`/dashboard/listings/${listing.id}/offers`} data-backup-offers>
                                  <Button variant="outline" size="sm" className="min-h-touch sm:min-h-0">
                                    {backupOfferLabel(pendingOffers)}
                                  </Button>
                                </Link>
                              )}
                            </>
                          ) : (
                            pendingOffers > 0 && (
                              <Link href={`/dashboard/listings/${listing.id}/offers`}>
                                <Button size="sm" className="min-h-touch sm:min-h-0">
                                  Review {pendingOffers} offer{pendingOffers !== 1 ? "s" : ""}
                                </Button>
                              </Link>
                            )
                          )}
                          {!deal && (
                            <ListingStatusSelect
                              listingId={listing.id}
                              currentStatus={listing.status}
                            />
                          )}
                          <CmaHistorySheet
                            listingId={listing.id}
                            agentId={agentId}
                            listingAddress={listing.address}
                            /* The three live performance facts the price-adjustment
                               reader needs. Already on this row and already rendered
                               above — passed rather than re-typed by the agent. */
                            listPrice={listing.list_price}
                            daysOnMarket={dom}
                            showingCount={listing.showing_count}
                          />
                        </div>
                      </div>
                  )
                })}
              </div>
            ) : (
              /* The TRUE empty board — reached only after a read that SUCCEEDED and returned nothing. */
              <div className="p-8 text-center">
                <Home className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
                <p className="text-base font-medium text-foreground mb-1">You have no listings yet.</p>
                <p className="text-sm text-muted-foreground mb-4">
                  Start one for a seller you&apos;re working with — you can prepare it as Coming Soon before it goes live.
                </p>
                <Link href="/dashboard/listings?action=new">
                  <Button>
                    <Plus className="h-4 w-4 mr-2" />
                    New Listing
                  </Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Market Intelligence — city/state from first active listing, falls back to first any listing */}
        {(() => {
          const refListing = activeListings[0] ?? board[0]
          if (!refListing?.city || !refListing?.state) return null
          return (
            <MarketIntelligencePanel
              city={refListing.city}
              state={refListing.state}
              agentId={agentId}
              aiConfigured={aiConfigured}
              aiOffLine={aiOffNotice("Market predictions and underpriced-home scans", { ...aiOff, plural: true })}
            />
          )
        })()}
      </div>

    </div>
  )
}
