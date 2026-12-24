import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { TrendingUp, Clock, FolderOpen } from 'lucide-react'
import Link from 'next/link'
import { LenderPipelinePanel } from '@/app/lender/components/os/lender-pipeline-panel'
import { TodaysFocusCard } from '@/app/components/shell/todays-focus-card'
import { generateUserTypeBrief } from '@/lib/intelligence/user-type-briefs'
import { withLenderApplicationFocus, type LenderFocusApplication } from '@/lib/intelligence/user-type-briefs/types'
import { ExternalActiveFilesPanel } from '@/app/(external-portal)/components/os/external-active-files-panel'
import { ExternalDocStatusPanel } from '@/app/(external-portal)/components/os/external-doc-status-panel'
import { ExternalCommunicationPanel } from '@/app/(external-portal)/components/os/external-communication-panel'
import { SurfaceState } from '@/app/components/shared/role-gate-notice'
import { resolveExternalPartnerIdentity } from '@/lib/kernel/portal-auth'
import { lenderVendorForUser, vendorAssignedTransactionIds } from '@/lib/kernel/lender-linkage'
import { TRANSACTION_STATUSES_TERMINAL } from '@/lib/transactions/transaction-status'


import { getLenderTransactionDetail, sendLenderMessageToAgent } from '@/app/actions/lender-portal-actions'

export const dynamic = 'force-dynamic'

/** "under_contract" → "Under contract" — a status is read as words on this page, never as its stored key. */
const words = (v: string | null | undefined) => {
  const s = String(v ?? '').replace(/_/g, ' ').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : 'Not recorded'
}

export default async function LenderDashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // GATE FIRST (CLAUDE.md §4 — a lender is a VENDOR CATEGORY on a vendor seat, never a user type). The session's partner
  // identity comes from lib/kernel/portal-auth.ts, which READS a refused grant read instead of reporting "not a lender";
  // the seat itself (company name, tenant) from the one resolver, lib/kernel/lender-linkage.ts lenderVendorForUser. The
  // page used to hand-roll the user_role_assignments read and fall back to `user.id` as the lender id when no seat
  // resolved — a users.id where every panel expects a vendors.id, so a non-lender saw an empty lender dashboard.
  const identity = await resolveExternalPartnerIdentity(supabase)
  if (!identity.ok && identity.reason === 'refused') {
    return (
      <div className="p-4 sm:p-6 space-y-4">
        <h1 className="text-2xl font-bold">Lender dashboard</h1>
        <SurfaceState kind="unknown" title="Your lender account could not be read just now"
          detail="Nothing is shown rather than an empty pipeline that would look like you have no deals. Refresh in a moment."
          next={{ label: 'Open loan pipeline', href: '/lender/pipeline' }} />
      </div>
    )
  }
  const seat = identity.ok && identity.identity.isLenderVendor ? await lenderVendorForUser(supabase, user.id) : null
  if (!seat) {
    return (
      <div className="p-4 sm:p-6 space-y-4">
        <h1 className="text-2xl font-bold">Lender dashboard</h1>
        <SurfaceState kind="empty" title="This login is not linked to a lending company yet"
          detail="A brokerage links your lending company to your login when it invites you from its vendor directory. Accept that invitation to see the deals you finance."
          next={{ label: 'Contact support', href: '/support' }} />
      </div>
    )
  }
  const lenderId = seat.vendorId
  const firm = seat.name?.trim() || 'Your lending company'

  // The brokerage whose deals these are — the seat's OWN tenant (vendors.brokerage_id), never a parameter.
  const { data: brokerageRow, error: brokerageError } = await supabase
    .from('brokerages').select('name').eq('id', seat.brokerageId).maybeSingle()
  if (brokerageError) console.error('[lender/dashboard] brokerage name unreadable:', brokerageError.message)
  const brokerageName = (brokerageRow?.name as string | undefined)?.trim() || null

  // The deals this lender is ASSIGNED to (vendor_assignments), read with its refusal: "no deals are shared with you" is
  // said only when the read succeeded and found none.
  const assigned = await vendorAssignedTransactionIds(supabase, lenderId, seat.brokerageId)
  let dealsError: string | null = assigned.ok ? null : assigned.error
  let transactions: any[] = []
  if (assigned.ok && assigned.ids.length > 0) {
    // No purchase price is selected: the dashboard prints none, and a lender reads deal figures on its closing file.
    const { data, error } = await supabase
      .from('transactions')
      .select('id, property_address, status, client_name, close_date, transaction_type:deal_type')
      .in('id', assigned.ids)
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) dealsError = `transactions read refused: ${error.message}`
    else transactions = data ?? []
  }
  if (dealsError) console.error('[lender/dashboard] assigned deals unreadable:', dealsError)

  const terminal = TRANSACTION_STATUSES_TERMINAL as readonly string[]
  const open = transactions.filter((t: any) => !terminal.includes(String(t.status ?? '')))
  const now = Date.now()
  const closingSoon = open.filter((t: any) => {
    if (!t.close_date) return false
    const days = (new Date(t.close_date).getTime() - now) / 86_400_000
    return days >= 0 && days <= 14
  })

  // ExternalDocStatusPanel was mounted on a hardcoded [] while getLenderTransactionDetail already returned the
  // lender-visible documents for every deal this lender is assigned to. Capped at the first 5 open files because the
  // loader runs several queries per transaction; each one re-gates through portal-auth requireLenderVendorActor.
  const lenderTxWindow = open.slice(0, 5)
  const lenderDetails = await Promise.all(
    lenderTxWindow.map(async (t: any) => {
      try {
        return await getLenderTransactionDetail(t.id)
      } catch {
        // Throws unless the caller is the lender vendor assigned to this transaction — one unassigned deal drops out
        // instead of failing the dashboard.
        return null
      }
    })
  )
  const lenderDocuments = lenderDetails.flatMap((d, i) =>
    ((d?.documents || []) as any[]).map((doc) => ({
      id: doc.id,
      name: doc.file_name || doc.document_type,
      type: doc.document_type,
      status: 'uploaded' as const,
      required: false,
      uploadedAt: doc.created_at,
      fileUrl: doc.file_url || undefined,
      transactionId: lenderTxWindow[i]?.id as string | undefined,
    }))
  )

  // THIS lender's loan applications, read ONCE for the screen (wave 159 round QZ, lane TG) — the select the pipeline panel
  // ran on its own, its error READ (§3). Today's focus and the pipeline panel are both drawn from these rows, so the focus
  // can no longer say "Quiet day — nothing waiting on your decision" over an application nobody has reviewed. The brief
  // below is cached for the day; the applications are read live and laid over it (withLenderApplicationFocus).
  const { data: appRows, error: appsError } = await supabase
    .from('lender_applications')
    .select(
      'id, status, loan_amount, created_at, approved_at, application_url, ' +
        'contact:contact_id(first_name, last_name), ' +
        'transaction:transaction_id(id, deal_name, property_address)'
    )
    .eq('lender_id', lenderId)
    .order('created_at', { ascending: false })
  if (appsError) console.error('[lender/dashboard] lender_applications unreadable:', appsError.message)
  const applications = (appRows ?? []) as any[]
  const one = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null)
  const focusApplications: LenderFocusApplication[] = applications.map((a: any) => {
    const c = one(a.contact)
    const name = [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim()
    return { id: a.id, status: a.status ?? null, borrower: name || null, applicationUrl: a.application_url ?? null }
  })

  const generatedBrief = await generateUserTypeBrief({
    userType: 'lender',
    userId: user.id,
    brokerageId: seat.brokerageId,
  })
  const lenderBrief = withLenderApplicationFocus(
    generatedBrief,
    appsError ? { ok: false, error: appsError.message } : { ok: true, rows: focusApplications },
  )

  const dealsWord = brokerageName ? `${brokerageName} deals` : 'brokerage deals'

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* WHO this is, first: the firm and the brokerage whose deals it sees. The h1 used to sit under a 470 px focus card,
          and the firm's name appeared only as a small chip halfway down. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{firm} — {dealsWord}</h1>
          <p className="text-muted-foreground text-sm">The loans you are on with {brokerageName ?? 'your brokerage partner'}, and what each one needs next.</p>
        </div>
        {/* ONE link drawn as a button — a <button> inside an <a> is two controls for one action. */}
        <Button asChild size="sm" className="self-start sm:self-auto">
          <Link href="/lender/pipeline">View pipeline</Link>
        </Button>
      </div>

      <TodaysFocusCard brief={lenderBrief} />

      {/* TOMBSTONE (wave 159 round QZ, lane TG): LenderCommandStrip (app/lender/components/os/lender-command-strip.tsx) sat
          here and ran its own lender_applications read: "Needs your review 1 — Grace Abernathy" directly under a focus card
          that said nothing was waiting on the lender. Survivors: Today's focus above, which now leads with the review and
          the documents-needed applications from this page's one read (withLenderApplicationFocus — the same
          lenderApplicationStage rule, the same "Review now" and "Open application" links), and the pipeline panel below
          for the in-progress count. The component file is retired (tombstone: app/lender/components/os/index.ts). */}

      {dealsError ? (
        <SurfaceState kind="unknown" title="Your shared deals could not be read just now"
          detail="This is not an empty pipeline — the list of deals shared with you did not load. Refresh in a moment."
          next={{ label: 'Open loan pipeline', href: '/lender/pipeline' }} />
      ) : transactions.length === 0 ? (
        // ONE empty state for the page. The page used to print five separate "nothing" cards (transactions, active
        // files, documents, messages, four zero tiles) and none of them said why.
        <SurfaceState kind="empty" title={`No ${dealsWord} are shared with you yet`}
          detail={`When an agent adds ${firm} to a transaction, it appears here with its closing date and documents.`}
          next={{ label: 'Open loan pipeline', href: '/lender/pipeline' }} />
      ) : (
        <>
          {/* 'Pending Approvals' was a hardcoded 0 — a number nobody measured. It is gone; the pipeline panel counts
              the applications that are actually pending. */}
          <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-4">
            {[
              { label: 'Deals shared with you', value: transactions.length, icon: TrendingUp, color: 'text-blue-600' },
              { label: 'Open files', value: open.length, icon: FolderOpen, color: 'text-green-700' },
              { label: 'Closing in 14 days', value: closingSoon.length, icon: Clock, color: 'text-orange-700' },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardContent className="p-4 flex items-center gap-3">
                  <stat.icon className={`w-8 h-8 ${stat.color}`} aria-hidden="true" />
                  <div>
                    <p className="text-2xl font-bold">{stat.value}</p>
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* The open files beside their documents, then every shared deal beside the message box — two full rows. */}
          <div className="grid lg:grid-cols-2 gap-6">
            <ExternalActiveFilesPanel partnerType="lender" partnerId={lenderId} files={open.map((t: any) => ({
              id: t.id,
              transactionId: t.id,
              propertyAddress: t.property_address || 'Address not recorded yet',
              clientName: t.client_name,
              status: t.status,
              closeDate: t.close_date,
              urgency: 'medium',
              actionRequired: false,
            }))} />
            <ExternalDocStatusPanel partnerType="lender" partnerId={lenderId} documents={lenderDocuments} />
          </div>

          {/* TOMBSTONE (wave 159 round QZ, lane TG): a "Quick actions" card of five buttons — Loan pipeline, Assigned
              transactions, Approvals, Underwriting, Documents — repeated the lender sidebar item for item. Survivor: the
              lender nav in app/config/navigation-config.ts (the same five routes), and "View pipeline" in this page's header. */}
          <div className="grid lg:grid-cols-2 gap-6">
            <Card className="min-w-0">
              <CardHeader><CardTitle className="text-base">Recent transactions</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {transactions.slice(0, 5).map((t: any) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-2 bg-muted/50 rounded-lg">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{t.property_address || 'Address not recorded yet'}</p>
                        <p className="text-xs text-muted-foreground">
                          {[t.client_name, t.transaction_type ? words(t.transaction_type) : null].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <Badge variant="outline">{words(t.status)}</Badge>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            {/* Sending is real: transactionId is the most recent open deal and onSendMessage is a server action
                (sendLenderMessageToAgent) — the same client_portal_messages lane flagLenderIssue uses. Reading a lender's
                own thread back has no reader yet, so messages stays []. */}
            <div className="min-w-0">
              <ExternalCommunicationPanel
                partnerType="lender"
                partnerId={lenderId}
                transactionId={lenderTxWindow[0]?.id as string | undefined}
                messages={[]}
                onSendMessage={sendLenderMessageToAgent}
              />
            </div>
          </div>
        </>
      )}

      {/* The rows Today's focus was drawn from; a refused read lets the panel try its own read and say so if it fails too. */}
      <LenderPipelinePanel lenderId={lenderId} applications={appsError ? undefined : applications} />
    </div>
  )
}
