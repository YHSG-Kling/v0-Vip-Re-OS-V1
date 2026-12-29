import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { readRoleGrants, selectVendorGrant } from '@/lib/auth/role-grants'
import { getAllVendorBookings } from '@/app/actions/vendor-marketplace'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Briefcase, CalendarCheck, Reply, CheckCircle2, MapPin, Image as ImageIcon, Layers, FileText } from 'lucide-react'
import Link from 'next/link'
import { SurfaceState } from '@/app/components/shared/role-gate-notice'
import { JobPerformancePanel } from '@/app/vendor/components/os/job-performance-panel'
import { TodaysFocusCard } from '@/app/components/shell/todays-focus-card'
import { generateUserTypeBrief } from '@/lib/intelligence/user-type-briefs'
import { vendorJobCounts, vendorJobBriefMetrics } from '@/lib/intelligence/user-type-briefs/types'
import { ExternalActiveFilesPanel } from '@/app/(external-portal)/components/os/external-active-files-panel'
import { ExternalNextActionsPanel } from '@/app/(external-portal)/components/os/external-next-actions-panel'
import { ExternalBillingEarningsPanel } from '@/app/(external-portal)/components/os/external-billing-earnings-panel'


import { getVendorJobs } from '@/app/actions/vendor-portal'
import { getVendorEarningsSummary } from '@/app/actions/vendor-payments'
import { listMyVendorPortfolio } from '@/app/actions/vendor-portfolio'
import { listMyVendorPackageChargesAction } from '@/app/actions/vendors/vendor-plan-subscriptions'
import { getMyVendorW9Action } from '@/app/actions/vendor-w9'
import { readOwnVendorBench, ownCoverageStanding, type OwnCoverageStanding } from '@/lib/vendors/vendor-service-area'
import { VENDOR_CATEGORY_LABELS, isVendorCategory } from '@/lib/kernel/vendor-categories'

export const dynamic = 'force-dynamic'

export default async function VendorDashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Get vendor ID for this user (canonical linkage: user_role_assignments.vendor_id).
  //
  // Read every grant and choose. The table is UNIQUE on (user_id, role), not on
  // user_id, so `.maybeSingle()` over the vendor-bearing grants is an ERROR the
  // moment there are two — and supabase-js resolves it, so this page fell through
  // to the `|| user.id` branch and spent the rest of the render asking vendor
  // tables for an id from the USERS space. The brokerage anchor further down now
  // comes off this SAME grant instead of repeating the broken read.
  const grantsResult = await readRoleGrants(supabase, user.id)
  if (!grantsResult.ok) {
    console.error('[vendor/dashboard] role grant read failed:', grantsResult.error)
  }
  const { grant: vendorGrant, ambiguous } = grantsResult.ok
    ? selectVendorGrant(grantsResult.grants)
    : { grant: null, ambiguous: false }
  if (ambiguous) {
    console.error('[vendor/dashboard] user', user.id, 'is linked to more than one vendor')
  }

  // FAIL CLOSED (wave 159 round QZ, lane R5). This was `vendorGrant?.vendor_id || user.id`: a users.id handed to every
  // panel below as a vendors.id — different id spaces, so a seat with no vendor link (or a grant read that was REFUSED)
  // rendered a complete, empty dashboard that read as "a vendor with no work". Now an unreadable link says so, and a
  // missing one says what links it; neither shows a panel.
  if (!grantsResult.ok) {
    return (
      <div className="p-4 sm:p-6 space-y-4">
        <h1 className="text-2xl font-bold">Vendor dashboard</h1>
        <SurfaceState kind="unknown" title="Your vendor account could not be read just now"
          detail="Nothing is shown rather than an empty dashboard that would look like you have no jobs. Refresh in a moment."
          next={{ label: "Open my jobs", href: "/vendor/jobs" }} />
      </div>
    )
  }
  if (!vendorGrant?.vendor_id) {
    return (
      <div className="p-4 sm:p-6 space-y-4">
        <h1 className="text-2xl font-bold">Vendor dashboard</h1>
        <SurfaceState kind="empty" title="This login is not linked to a vendor company yet"
          detail="A brokerage links your company to your login when it invites you from its vendor directory. Accept that invitation to see your jobs here."
          next={{ label: "Contact support", href: "/support" }} />
      </div>
    )
  }
  const vendorId = vendorGrant.vendor_id as string

  // The vendor's own bench row — its name for the h1, its trade, and where it may be booked — through THE ONE read the
  // vendor portal's service-area panel uses too (lib/vendors/vendor-service-area.ts readOwnVendorBench; wave 159 round QZ,
  // lane UE). It was a bare `.select('name')` whose error nobody read.
  const bench = await readOwnVendorBench(supabase, vendorId)
  if (!bench.ok) console.error('[vendor/dashboard] vendor row read failed:', bench.error)
  else if (!bench.coverage.ok) console.error('[vendor/dashboard] service-area read failed:', bench.coverage.error)
  const vendorName = bench.ok ? bench.vendorName : null
  const trade = bench.ok && isVendorCategory(bench.tradeCategory) ? VENDOR_CATEGORY_LABELS[bench.tradeCategory] : null

  // THE VENDOR'S OWN PROFILE (wave 159 round QZ, lane UE — the reviewer: the page asked the photographer to check its service
  // areas without showing them, and showed none of its own facts). Each fact comes through the reader its own page already
  // uses, each gated on the SESSION's vendor grant inside it: the portfolio (listMyVendorPortfolio → /vendor/portfolio), the
  // packages a brokerage charges it for (listMyVendorPackageChargesAction → /vendor/plans) and its W-9 (getMyVendorW9Action
  // → /vendor/documents). A refused read is said, never shown as "none". The brokerage's name is the session tenant's, read
  // as the shell's badge route reads it (a label, not a grant; a refused read falls back to words).
  const brokerageId = (vendorGrant?.brokerage_id as string | null | undefined) ?? null
  const [portfolio, packages, w9, brokerageName] = await Promise.all([
    listMyVendorPortfolio().catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : 'portfolio read failed' })),
    listMyVendorPackageChargesAction().catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : 'package read failed' })),
    getMyVendorW9Action(vendorId).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'W-9 read failed' })),
    brokerageId
      ? Promise.resolve(supabase.from('brokerages').select('name').eq('id', brokerageId).maybeSingle()).then(({ data, error }: { data: any; error: any }) => {
          if (error) { console.error('[vendor/dashboard] brokerage name read refused:', error.message); return null }
          return String(data?.name ?? '').trim() || null
        }, () => null)
      : Promise.resolve(null),
  ])
  const profileFacts = vendorProfileFacts({
    brokerage: brokerageName,
    trade,
    standing: ownCoverageStanding(bench),
    portfolio: portfolio.ok
      ? { ok: true, available: portfolio.available, count: portfolio.items.length }
      : { ok: false },
    packages: packages.ok
      ? { ok: true, active: packages.charges.filter((c) => c.status === 'active').map((c) => c.plan_name), inactive: packages.charges.filter((c) => c.status !== 'active').length }
      : { ok: false },
    w9: 'error' in w9 ? { ok: false } : { ok: true, status: w9.status, signedOn: w9.record?.signatureDate ?? null },
  })

  // failClosed: a bookings read that could not run THROWS, so the page can say so — "No jobs yet" is printed only when
  // the read succeeded and found none (wave 159 round QZ, lane TG; CLAUDE.md §4 "nobody checked" ≠ "checked and fine").
  let bookings: any[] = []
  let bookingsError: string | null = null
  try {
    const result = await getAllVendorBookings(50, { failClosed: true })
    bookings = result || []
  } catch (e) {
    bookings = []
    bookingsError = e instanceof Error ? e.message : 'vendor bookings could not be read'
    console.error('[vendor/dashboard]', bookingsError)
  }

  // THE ONE COUNT of this vendor's jobs (wave 159 round QZ, lane SF): every number on this page — the tiles, the job list
  // and Today's focus — is drawn from these bookings through lib/intelligence/user-type-briefs/types.ts vendorJobCounts.
  // The tiles filtered on 'active' / 'scheduled' / 'pending', statuses vendor_bookings cannot hold (its CHECK is
  // requested / booked / confirmed / completed / cancelled / no_show), so they read 0 for every vendor; Today's focus
  // counted the whole brokerage's vendor_assignments ("7 Open jobs" for a photographer with none).
  const jobCounts = vendorJobCounts(bookings, new Date())
  const todayDay = new Date().toISOString().slice(0, 10)
  const openBookings = bookings.filter((b: any) => b.status === 'booked' || b.status === 'confirmed')

  // The next-actions and earnings panels below were mounted on hardcoded [] while
  // both loaders already existed and are gated on the SAME vendorId resolved above
  // (user_role_assignments.vendor_id).
  let vendorJobs: any[] = []
  try {
    vendorJobs = await getVendorJobs(vendorId)
  } catch {
    // getVendorJobs throws on a query error and returns [] when the auth gate fails.
    vendorJobs = []
  }

  // An open job IS the vendor's next action; 'update_status' is the only action type
  // the panel defines that a job maps onto without inventing a document or milestone.
  const vendorNextActions = vendorJobs
    .filter((j: any) => !['completed', 'cancelled'].includes(j.status))
    .map((j: any) => {
      const assignment = Array.isArray(j.vendor_assignments) ? j.vendor_assignments[0] : j.vendor_assignments
      const txn = Array.isArray(assignment?.transactions) ? assignment.transactions[0] : assignment?.transactions
      const scheduled = assignment?.scheduled_date ?? null
      return {
        id: j.id,
        type: 'update_status' as const,
        title: j.job_title,
        description: txn?.property_address ?? undefined,
        dueDate: scheduled ?? undefined,
        // Derived from the real scheduled date only — on or past the scheduled day
        // is urgent, everything else is medium. No priority column exists.
        priority: (scheduled && new Date(scheduled) <= new Date() ? 'high' : 'medium') as 'high' | 'medium',
      }
    })

  // getVendorEarningsSummary returns this vendor's invoices plus the vendor_earnings
  // roll-ups behind the Earnings panel. It already returns all-zero on an auth miss.
  let earningsSummary: Awaited<ReturnType<typeof getVendorEarningsSummary>> | null = null
  try {
    earningsSummary = await getVendorEarningsSummary(vendorId)
  } catch {
    earningsSummary = null
  }

  // vendor_invoices.status vocabulary is draft/submitted/viewed/paid/overdue/cancelled/
  // disputed; the panel's is pending/approved/paid/processing. Map rather than pass a
  // status it does not render, and drop cancelled invoices instead of showing them as
  // pending money.
  const vendorEarnings = (earningsSummary?.invoices ?? [])
    .filter((i) => i.status !== 'cancelled')
    .map((i) => ({
      id: i.id,
      description: i.invoiceNumber ? `Invoice ${i.invoiceNumber}` : 'Invoice',
      amount: i.total ?? 0,
      status: (i.status === 'paid'
        ? 'paid'
        : i.status === 'submitted' || i.status === 'viewed'
          ? 'processing'
          : 'pending') as 'paid' | 'processing' | 'pending',
      paidDate: i.paidAt ?? undefined,
    }))

  const paidInvoices = (earningsSummary?.invoices ?? []).filter((i) => i.paidAt)
  const paidSince = (since: Date) =>
    paidInvoices
      .filter((i) => new Date(i.paidAt as string) >= since)
      .reduce((sum, i) => sum + (i.total ?? 0), 0)
  const now = new Date()
  const vendorTotals = {
    paid: earningsSummary?.paidOutAmount ?? 0,
    // Everything earned but not yet paid out — vendor_earnings moves pending → available
    // → paid_out, so both pre-payout states are "pending" to the vendor.
    pending: (earningsSummary?.pendingAmount ?? 0) + (earningsSummary?.availableAmount ?? 0),
    // The summary exposes no period breakdown, so MTD/YTD are summed from the paid
    // invoices it does return rather than left at a false zero.
    mtd: paidSince(new Date(now.getFullYear(), now.getMonth(), 1)),
    ytd: paidSince(new Date(now.getFullYear(), 0, 1)),
  }

  // Today's AI brief — open jobs, due-soon deliverables, overdue. The tenant comes
  // off the grant already resolved at the top of this page rather than a second
  // copy of the same broken read, so the brief can never be scoped to a different
  // brokerage than the jobs above it.
  const generatedBrief = await generateUserTypeBrief({
    userType: 'vendor',
    userId: user.id,
    brokerageId: vendorGrant?.brokerage_id ?? null,
  })
  // The focus strip prints the SAME counts as the tiles below — drawn from this page's rows, so a brief cached earlier
  // today can never put a second number for one fact on the screen. A brief that could not read the jobs keeps its
  // empty strip (it says so in its summary).
  // No strip either when this page could not read the bookings (there is no count to print), or when there is no job at all:
  // its three zeros repeated the one "No jobs yet" card below (wave 159 round QZ, lane TG — "0 Open jobs" stood three times).
  const noJobsYet = !bookingsError && jobCounts.total === 0
  const vendorBrief = generatedBrief.metrics.length > 0
    ? { ...generatedBrief, metrics: bookingsError || noJobsYet ? [] : vendorJobBriefMetrics(jobCounts) }
    : generatedBrief
  // The open jobs need a bookings list that was read and holds an OPEN job; the next actions (vendor_jobs) stand on their own and
  // show only when there is one — "Next Actions (0) · All caught up!" was a card of one line ("if there is nothing new, then
  // dont show those sections").
  const showFiles = !bookingsError && openBookings.length > 0
  const showNext = vendorNextActions.length > 0

  // Earnings are shown once there IS an earning; a refused read is said, never shown as $0 (getVendorEarningsSummary
  // returns `error` with all-zero figures when it cannot read).
  const earningsError = earningsSummary === null ? 'Your earnings could not be read just now.' : earningsSummary.error ?? null
  const hasEarning = !earningsError && (vendorEarnings.length > 0 || vendorTotals.paid > 0 || vendorTotals.pending > 0)

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* The page's name first, then today's focus — the h1 sat under a tall focus card. The h1 is the company's own name
          (it read "<name> — vendor dashboard", a system label); the line under it says what the company is and whose
          brokerage this workspace is (wave 159 round QZ, lane UE). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{vendorName ?? "Vendor dashboard"}</h1>
          <p className="text-muted-foreground text-sm">
            {[trade, brokerageName ? `working with ${brokerageName}` : null].filter(Boolean).join(' · ') || 'Your jobs, profile and earnings'}
          </p>
        </div>
        {/* ONE link per control (Button asChild). "View Jobs" is the primary action only when there is a job to view — with
            none it led to an empty list, and the page's one next step is the service-area card below. */}
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline"><Link href="/vendor/invoices">Invoices</Link></Button>
          <Button asChild size="sm" variant="outline"><Link href="/vendor/reviews">Reviews</Link></Button>
          <Button asChild size="sm" variant={jobCounts.total > 0 ? 'default' : 'outline'}><Link href="/vendor/jobs">View Jobs</Link></Button>
        </div>
      </div>
      <TodaysFocusCard brief={vendorBrief} />

      {/* TOMBSTONES (wave 159 round QZ, lane SF — the vendor home navigated to Jobs, Earnings and Invoices from four places):
          · VendorCommandStrip (app/vendor/components/os/vendor-command-strip.tsx) ran three more vendor_bookings reads for
            "new requests / today / active". Survivor: Today's focus above — the vendor brief's "waiting on your reply",
            "scheduled this week" and "past the scheduled date" priorities (lib/intelligence/user-type-briefs/
            tc-compliance-lender-vendor.ts generateVendorBrief), counted by the same vendorJobCounts as the tiles.
          · ExternalPartnerCommandStrip (a second toolbar: name chip, Jobs, Earnings, bell, refresh, settings). Survivors:
            the h1 (the name), the vendor sidebar (app/config/navigation-config.ts vendor nav: Jobs, Earnings, Settings),
            the header bell.
          · The "Active Jobs" card listed the same open bookings as Active Files below. Survivor: ExternalActiveFilesPanel.
          · "Quick Navigation" (My Jobs, Portfolio, Earnings, Client Portal). Survivors: the vendor sidebar for the first three;
            "Client Portal" opened /portal/vendor, whose page is titled "My Jobs" — the vendor's own job list again
            (the sidebar's Jobs), not a client's portal. The route is untouched. */}

      {bookingsError ? (
        <SurfaceState kind="unknown" title="Your jobs could not be read just now"
          detail="This is not an empty job list — your bookings did not load, so no count or rate is shown. Refresh in a moment."
          next={{ label: 'Open my jobs', href: '/vendor/jobs' }} />
      ) : noJobsYet ? (
        // ONE card for a vendor with no job yet (wave 159 round QZ, lane TG). The page printed a performance card at
        // "Completion Rate 0%" and "On-Time Delivery 0%", four zero tiles, "Active Files (0)", "Next Actions (0)" and four
        // $0 earnings boxes — a failing report card for work that had not happened. The next step it names is the one the
        // booking gate makes real (wave 159 round QZ, lane UE — it told EVERY vendor to fix its service areas): a platform
        // company can be booked only inside the service areas it has declared (m551 vendor_bookable_in_state refuses the
        // rest), declared on its own portal (app/portal/vendor/vendor-coverage-panel.tsx, #service-areas) — so for it
        // "Update service areas" stays the primary action. A LOCAL bench row (no platform profile) is not asked for coverage
        // at all — the same function's `v_pid is null` branch — so telling it to declare some sent it to a panel that says
        // there is nowhere to record them. It is told the truth and offered its portfolio, which agents see beside its reviews.
        <Card data-vendor-no-jobs="">
          <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-base font-semibold">No jobs yet — your performance appears after your first job</h2>
                <p className="mt-1 text-sm text-muted-foreground">{profileFacts.noJobsLine}</p>
              </div>
            </div>
            <Button asChild className="min-h-touch shrink-0">
              <Link href={profileFacts.noJobsAction.href}>{profileFacts.noJobsAction.label}</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
          /* Performance beside the counts — both columns the same height at 1440 (h-full; the tiles share the rows). */
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="min-w-0 lg:col-span-1">
              <JobPerformancePanel vendorId={vendorId} bookings={bookings} className="h-full" />
            </div>
            <div className="min-w-0 lg:col-span-2">
              {/* "Open jobs" is Today's focus's first figure, so the tiles split it instead of repeating it: waiting on
                  your reply + confirmed = open. */}
              <div className="grid h-full grid-cols-2 auto-rows-fr gap-4">
                {[
                  { label: 'Waiting on your reply', value: jobCounts.awaitingReply, icon: Reply, color: 'text-yellow-700' },
                  { label: 'Confirmed', value: jobCounts.confirmed, icon: CalendarCheck, color: 'text-blue-600' },
                  { label: 'Completed', value: jobCounts.completed, icon: CheckCircle2, color: 'text-green-700' },
                  { label: 'All jobs', value: jobCounts.total, icon: Briefcase, color: 'text-purple-600' },
                ].map((stat) => (
                  <Card key={stat.label} className="min-w-0 h-full">
                    <CardContent className="flex h-full items-center gap-3 p-4">
                      <stat.icon className={`w-8 h-8 shrink-0 ${stat.color}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-2xl font-bold">{stat.value}</p>
                        <p className="text-xs text-muted-foreground">{stat.label}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </div>
      )}

      {/* External Partner OS Panels — the open jobs and the next actions, shown when there is something in either. With no
          job and no next action they were two cards of "(0)" under the one "No jobs yet" card. */}
      {showFiles || showNext ? (
        <div className={showFiles && showNext ? 'grid lg:grid-cols-2 gap-6' : 'grid gap-6'}>
          {/* The open jobs, each with its address and date — booked (waiting on the vendor's reply) or confirmed. */}
          {showFiles && <ExternalActiveFilesPanel partnerType="vendor" partnerId={vendorId} files={openBookings.map((b: any) => {
            const txn = Array.isArray(b.transactions) ? b.transactions[0] : b.transactions
            const day = b.scheduled_date ? String(b.scheduled_date).slice(0, 10) : null
            return {
              id: b.id,
              transactionId: b.transaction_id ?? b.id,
              propertyAddress: [b.service_type, txn?.property_address].filter(Boolean).join(' · ') || 'Address not on this booking',
              status: b.status === 'booked' ? 'Waiting on your reply' : 'Confirmed',
              closeDate: b.scheduled_date ?? undefined,
              urgency: (day && day < todayDay) || b.status === 'booked' ? 'high' : 'medium',
              actionRequired: b.status === 'booked',
              actionLabel: b.status === 'booked' ? 'Accept or decline' : undefined,
            }
          })} />}
          {showNext && <ExternalNextActionsPanel
            partnerType="vendor"
            partnerId={vendorId}
            actions={vendorNextActions}
          />}
        </div>
      ) : null}

      {/* The vendor's own profile with this brokerage, every state of it, each fact linking to its page (wave 159 round QZ,
          lane UE). Shown with or without jobs: these are standing facts about the company, not news. */}
      <VendorProfileStrip brokerage={brokerageName} facts={profileFacts.facts} />

      {/* Earnings once there is one (wave 159 round QZ, lane TG: four $0 boxes and "No records yet" before any job). */}
      {earningsError ? (
        <SurfaceState kind="unknown" title="Your earnings could not be read just now"
          detail="This is not an empty balance — your earnings did not load, so no amount is shown. Refresh in a moment."
          next={{ label: 'Open earnings', href: '/vendor/earnings' }} />
      ) : hasEarning ? (
        <ExternalBillingEarningsPanel
          partnerType="vendor"
          partnerId={vendorId}
          earnings={vendorEarnings}
          totals={vendorTotals}
        />
      ) : null}
    </div>
  )
}

// ── THE VENDOR'S OWN PROFILE STRIP (wave 159 round QZ, lane UE) ─────────────────────────────────────────────────────────
// Not exported: a page module may export only what Next.js reads from it. What the vendor's coverage MEANS for its bookings
// is not decided here — that is lib/vendors/vendor-service-area.ts ownCoverageStanding, the booking gate's own rule. This
// only words each fact, in the vendor's terms, with the link to the page that holds it. No amount is printed: a package is
// named, never priced, on this strip (its price is on /vendor/plans, the vendor's own bill).

type ProfileFactKey = 'service-areas' | 'portfolio' | 'packages' | 'documents'
interface ProfileFact {
  key: ProfileFactKey
  label: string
  value: string
  detail: string
  href: string
  linkLabel: string
  /** attention = it stands between the vendor and a booking or a clean payout; unknown = it could not be read */
  tone: 'ok' | 'attention' | 'unknown'
}
interface VendorProfileInput {
  brokerage: string | null
  trade: string | null
  standing: OwnCoverageStanding
  portfolio: { ok: true; available: boolean; count: number } | { ok: false }
  packages: { ok: true; active: string[]; inactive: number } | { ok: false }
  w9: { ok: true; status: 'missing' | 'on_file' | 'expired'; signedOn: string | null } | { ok: false }
}

const COVERAGE_HREF = '/portal/vendor#service-areas'
const UNREAD = 'Could not be read just now'
const UNREAD_DETAIL = 'This is a read failure, not a sign that there is none. Refresh in a moment.'
/** listMyVendorPortfolio returns at most this many items, so a full page reads as "60+", never as exactly 60. */
const PORTFOLIO_READ_LIMIT = 60

function vendorProfileFacts(p: VendorProfileInput): {
  facts: ProfileFact[]
  noJobsLine: string
  noJobsAction: { label: string; href: string }
} {
  const b = p.brokerage ?? 'your brokerage'
  const B = p.brokerage ?? 'Your brokerage'
  const licence = p.trade ? `${p.trade.toLowerCase()} license` : 'license'
  const s = p.standing
  const facts: ProfileFact[] = []

  // ── service areas, by the booking gate's rule ──
  const area = { key: 'service-areas' as const, label: 'Service areas', href: COVERAGE_HREF }
  if (s.kind === 'unknown') {
    facts.push({ ...area, value: UNREAD, detail: UNREAD_DETAIL, linkLabel: 'Open service areas', tone: 'unknown' })
  } else if (s.kind === 'local_bench_row') {
    facts.push(
      s.licence === 'missing'
        ? { ...area, value: 'License needed', detail: `${B} added your company to its own vendor list but holds no ${licence} on file for you, so it cannot book you yet. Send it yours.`, linkLabel: 'About service areas', tone: 'attention' }
        : s.licence === 'expired'
          ? { ...area, value: 'License expired', detail: `The ${licence} ${b} holds on file for you has expired, so it cannot book you until it records a renewed one.`, linkLabel: 'About service areas', tone: 'attention' }
          : { ...area, value: `Not needed with ${b}`, detail: s.licence === 'current'
              ? `${B} added your company to its own vendor list and books you on the ${licence} it holds on file for you.`
              : `${B} added your company to its own vendor list, so its agents can book you without one.`, linkLabel: 'About service areas', tone: 'ok' },
    )
  } else if (s.kind === 'none_declared') {
    facts.push({ ...area, value: 'None declared', detail: "Agents can't book you anywhere until you declare at least one.", linkLabel: 'Update service areas', tone: 'attention' })
  } else if (s.kind === 'none_active') {
    facts.push({ ...area, value: 'None active', detail: `${s.inactive} withdrawn or suspended — agents can't book you until one is active.`, linkLabel: 'Update service areas', tone: 'attention' })
  } else {
    const shown = s.areas.slice(0, 3).join(', ') + (s.areas.length > 3 ? ` +${s.areas.length - 3} more` : '')
    const licenceGap = s.licenceRequired && s.unlicensed > 0 ? `${s.unlicensed} without a current license — agents can't book you there. ` : ''
    const inactive = s.inactive > 0 ? ` ${s.inactive} more withdrawn or suspended.` : ''
    facts.push({ ...area, value: shown, detail: `${licenceGap}Agents can book you only inside these areas.${inactive}`, linkLabel: 'Update service areas', tone: licenceGap ? 'attention' : 'ok' })
  }

  // ── portfolio ──
  const folio = { key: 'portfolio' as const, label: 'Portfolio', href: '/vendor/portfolio' }
  if (!p.portfolio.ok) facts.push({ ...folio, value: UNREAD, detail: UNREAD_DETAIL, linkLabel: 'Open portfolio', tone: 'unknown' })
  else if (!p.portfolio.available) facts.push({ ...folio, value: 'Not switched on yet', detail: 'Work samples cannot be stored on this workspace yet.', linkLabel: 'Open portfolio', tone: 'unknown' })
  else if (p.portfolio.count === 0) facts.push({ ...folio, value: 'No work samples yet', detail: `Agents at ${b} see your work beside your reviews.`, href: '/vendor/portfolio/upload', linkLabel: 'Add work', tone: 'ok' })
  else {
    const n = p.portfolio.count
    facts.push({ ...folio, value: `${n}${n >= PORTFOLIO_READ_LIMIT ? '+' : ''} work sample${n === 1 ? '' : 's'}`, detail: `Agents at ${b} see these beside your reviews.`, linkLabel: 'Open portfolio', tone: 'ok' })
  }

  // ── packages (named, never priced here) ──
  const pkg = { key: 'packages' as const, label: 'Packages', href: '/vendor/plans', linkLabel: 'Open packages' }
  if (!p.packages.ok) facts.push({ ...pkg, value: UNREAD, detail: UNREAD_DETAIL, tone: 'unknown' })
  else if (p.packages.active.length === 1) facts.push({ ...pkg, value: p.packages.active[0], detail: `Active — recurring placement in ${b}'s marketplace.`, tone: 'ok' })
  else if (p.packages.active.length > 1) facts.push({ ...pkg, value: `${p.packages.active.length} active packages`, detail: p.packages.active.join(', '), tone: 'ok' })
  else facts.push({ ...pkg, value: 'None', detail: p.packages.inactive > 0
    ? `${p.packages.inactive} paused or canceled; none is active with ${b}.`
    : `${B} has not enrolled you in a placement package.`, tone: 'ok' })

  // ── documents: the W-9, the one document the vendor files itself (the soft gate's own words, lib/vendors/w9-vocab.ts) ──
  const doc = { key: 'documents' as const, label: 'Documents', href: '/vendor/documents' }
  if (!p.w9.ok) facts.push({ ...doc, value: UNREAD, detail: UNREAD_DETAIL, linkLabel: 'Open documents', tone: 'unknown' })
  else if (p.w9.status === 'on_file') {
    const signed = p.w9.signedOn && !Number.isNaN(Date.parse(p.w9.signedOn))
      ? new Date(`${p.w9.signedOn.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
      : null
    facts.push({ ...doc, value: 'W-9 on file', detail: signed ? `Signed ${signed}.` : `Filed with ${b}.`, linkLabel: 'Open documents', tone: 'ok' })
  } else if (p.w9.status === 'expired') facts.push({ ...doc, value: 'W-9 needs an update', detail: 'The one on file no longer matches your legal name. 1099 reporting needs a current one.', linkLabel: 'Update your W-9', tone: 'attention' })
  else facts.push({ ...doc, value: 'W-9 not on file', detail: '1099 reporting needs it. Payments still go through.', linkLabel: 'Upload your W-9', tone: 'attention' })

  // ── what the no-jobs card says, and its one primary action ──
  const after = 'your open jobs, ratings and earnings will show here.'
  const After = 'Your open jobs, ratings and earnings will show here.'
  if (s.kind === 'local_bench_row') {
    const firstWork = p.portfolio.ok && p.portfolio.available && p.portfolio.count === 0
    return {
      facts,
      noJobsLine: s.licence === 'missing' || s.licence === 'expired'
        ? `${B} cannot book you until it holds a current ${licence} for you — send it yours. ${After}`
        : `No service area is needed for ${b}'s agents to book you. Show them your work meanwhile; ${after}`,
      noJobsAction: firstWork ? { label: 'Add work to your portfolio', href: '/vendor/portfolio/upload' } : { label: 'Open your portfolio', href: '/vendor/portfolio' },
    }
  }
  if (s.kind === 'unknown') {
    return { facts, noJobsLine: `Your service areas could not be read just now, so this page cannot say whether they limit your bookings. ${After}`,
      noJobsAction: { label: 'Check your service areas', href: COVERAGE_HREF } }
  }
  return {
    facts,
    noJobsLine: s.kind === 'none_declared'
      ? `Agents can book you only in the service areas you have declared, and you have none yet. Declare where you work so bookings can reach you; ${after}`
      : s.kind === 'none_active'
        ? `Agents can book you only in an active service area, and none of yours is active. Declare one again so bookings can reach you; ${after}`
        : `Agents can book you only in the service areas you have declared. Check yours below so the right bookings reach you; ${after}`,
    noJobsAction: { label: 'Update service areas', href: COVERAGE_HREF },
  }
}

const PROFILE_ICON: Record<ProfileFactKey, typeof MapPin> = { 'service-areas': MapPin, portfolio: ImageIcon, packages: Layers, documents: FileText }

function VendorProfileStrip({ brokerage, facts }: { brokerage: string | null; facts: ProfileFact[] }) {
  return (
    <Card data-vendor-profile="">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{brokerage ? `Your profile with ${brokerage}` : 'Your profile'}</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {facts.map((f) => {
            const Icon = PROFILE_ICON[f.key]
            return (
              <li key={f.key} data-profile-fact={f.key} className="flex min-w-0 flex-col gap-1 rounded-lg border p-4">
                <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {f.label}
                </p>
                <p className={`break-words text-base font-semibold ${f.tone === 'attention' ? 'text-amber-800' : 'text-foreground'}`}>{f.value}</p>
                <p className="text-sm text-muted-foreground">{f.detail}</p>
                <Link href={f.href} className="mt-auto inline-flex min-h-touch items-center self-start text-sm font-medium text-primary underline-offset-4 hover:underline">
                  {f.linkLabel}
                </Link>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
