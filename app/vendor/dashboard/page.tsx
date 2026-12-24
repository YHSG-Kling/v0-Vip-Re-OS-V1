import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { readRoleGrants, selectVendorGrant } from '@/lib/auth/role-grants'
import { getAllVendorBookings } from '@/app/actions/vendor-marketplace'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Briefcase, Star, Reply, CheckCircle2 } from 'lucide-react'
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

  // Vendor's own display name for the h1 — the role-grant read above only carries vendor_id, never the vendors row.
  const { data: vendorRow } = vendorGrant?.vendor_id
    ? await supabase.from('vendors').select('name').eq('id', vendorGrant.vendor_id).maybeSingle()
    : { data: null }

  let bookings: any[] = []
  try {
    const result = await getAllVendorBookings()
    bookings = result || []
  } catch { bookings = [] }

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
  const vendorBrief = generatedBrief.metrics.length > 0 ? { ...generatedBrief, metrics: vendorJobBriefMetrics(jobCounts) } : generatedBrief

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* The page's name first, then today's focus — the h1 sat under a tall focus card. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{vendorRow?.name ? `${vendorRow.name} — vendor dashboard` : "Vendor dashboard"}</h1>
          <p className="text-muted-foreground text-sm">Manage your jobs, portfolio, and earnings</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/vendor/invoices">
            <Button size="sm" variant="outline">Invoices</Button>
          </Link>
          <Link href="/vendor/reviews">
            <Button size="sm" variant="outline">Reviews</Button>
          </Link>
          <Link href="/vendor/jobs">
            <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white">View Jobs</Button>
          </Link>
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

      {/* OS Panel + Stats Grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="min-w-0 lg:col-span-1">
          <JobPerformancePanel vendorId={vendorId} bookings={bookings} />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <div className="grid grid-cols-2 gap-4">
            {[
              { label: 'Open jobs', value: jobCounts.open, icon: Briefcase, color: 'text-blue-600' },
              { label: 'Waiting on your reply', value: jobCounts.awaitingReply, icon: Reply, color: 'text-yellow-700' },
              { label: 'Completed', value: jobCounts.completed, icon: CheckCircle2, color: 'text-green-700' },
              { label: 'All jobs', value: jobCounts.total, icon: Star, color: 'text-purple-600' },
            ].map((stat) => (
              <Card key={stat.label} className="min-w-0">
                <CardContent className="p-4 flex items-center gap-3">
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

      {/* External Partner OS Panels */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* The open jobs, each with its address and date — booked (waiting on the vendor's reply) or confirmed. */}
        <ExternalActiveFilesPanel partnerType="vendor" partnerId={vendorId} files={openBookings.map((b: any) => {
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
          }
        })} />
        <ExternalNextActionsPanel
          partnerType="vendor"
          partnerId={vendorId}
          actions={vendorNextActions}
        />
      </div>

      <ExternalBillingEarningsPanel
        partnerType="vendor"
        partnerId={vendorId}
        earnings={vendorEarnings}
        totals={vendorTotals}
      />
    </div>
  )
}
