import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { TitleCommandStrip } from '@/app/title/components/os/title-command-strip'
import { TitleOperationsPanel, titleFileBuckets, titleFileBucket, titleBanner, TITLE_ORDER_ISSUE_STATUSES } from '@/app/title/components/os/title-operations-panel'
import { ExternalActiveFilesPanel } from '@/app/(external-portal)/components/os/external-active-files-panel'
import { ExternalDocStatusPanel } from '@/app/(external-portal)/components/os/external-doc-status-panel'
import { ExternalBatchActionsPanel } from '@/app/(external-portal)/components/os/external-batch-actions-panel'
import { SurfaceState } from '@/app/components/shared/role-gate-notice'
import { resolveTitleVendorActor } from '@/lib/kernel/portal-auth'
import { titleVendorTransactionIds } from '@/lib/kernel/lender-linkage'


import {
  getTitleTransactionDetail,
  batchConfirmTitleMilestones,
  batchSendTitleMilestonesToSettlement,
  batchUpdateTitleMilestoneStatus,
} from '@/app/actions/title-portal'

export const dynamic = 'force-dynamic'

/** "clear_to_close" → "Clear to close" — a status is read as words, never as its stored key. */
const words = (v: string | null | undefined) => {
  const s = String(v ?? '').replace(/_/g, ' ').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : 'Not recorded'
}

export default async function TitleDashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // THE ONE GATE (CLAUDE.md §4 — a title company is a VENDOR CATEGORY on a vendor seat): lib/kernel/portal-auth.ts
  // resolveTitleVendorActor reads the session's seats, keeps those whose category is title (lender-linkage
  // isTitleVendorCategory — the canonical VENDOR_CATEGORY_TITLE), and READS a refused read. The page used to pick ONE
  // vendor id out of the seat's grants (selectVendorId) and only then ask whether it was a title company, so a person
  // holding a photographer seat and a title seat could be told they were not a title partner.
  const gate = await resolveTitleVendorActor(supabase, null)
  if (!gate.ok) {
    if (gate.reason === 'unauthenticated') redirect('/login')
    const refused = gate.reason === 'refused'
    return (
      <div className="p-4 sm:p-6 space-y-4">
        <h1 className="text-2xl font-bold">Title dashboard</h1>
        {refused ? (
          <SurfaceState kind="unknown" title="Your title company account could not be read just now"
            detail="Nothing is shown rather than an empty dashboard that would look like you have no files. Refresh in a moment."
            next={{ label: 'Open title orders', href: '/title/orders' }} />
        ) : (
          <SurfaceState kind="empty" title="This login is not linked to a title company yet"
            detail="A brokerage links your title company to your login when it invites you from its vendor directory. Accept that invitation to see your files here."
            next={{ label: 'Contact support', href: '/support' }} />
        )}
      </div>
    )
  }
  const actor = gate.actor
  const titleCompanyId = actor.vendorId
  const company = actor.companyName?.trim() || 'Your title company'

  // THE ONE SET every widget below is drawn from: the transactions this title vendor is ASSIGNED to in its own tenant
  // (vendor_assignments — the rule requireTitleVendorActor holds for each file). The tiles used to count an UNSCOPED
  // `transactions` read — every deal row security let a vendor seat see ("16 Total Orders" for a company assigned none).
  const own = await titleVendorTransactionIds(supabase, titleCompanyId, actor.brokerageId)
  let filesError: string | null = own.ok ? null : own.error
  let transactions: any[] = []
  if (own.ok && own.ids.length > 0) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id, property_address, status, close_date, client_name, transaction_type:deal_type')
      .in('id', own.ids)
      .order('close_date', { ascending: true })
      .limit(200)
    if (error) filesError = `transactions read refused: ${error.message}`
    else transactions = data ?? []
  }
  if (filesError) console.error('[title/dashboard] assigned files unreadable:', filesError)

  // Title issues: the title orders ON THESE FILES (title_orders.transaction_id), read with the error. "No issue" is said
  // only when this read succeeded — the banner shows "could not be checked" otherwise.
  const issueFiles = new Set<string>()
  let issuesChecked = true
  if (transactions.length > 0) {
    const { data: orders, error: ordersError } = await supabase
      .from('title_orders')
      .select('transaction_id, status')
      .eq('vendor_id', titleCompanyId)
      .eq('brokerage_id', actor.brokerageId)
      .in('transaction_id', transactions.map((t: any) => t.id))
    if (ordersError) {
      issuesChecked = false
      console.error('[title/dashboard] title orders unreadable:', ordersError.message)
    } else {
      for (const o of (orders ?? []) as Array<{ transaction_id: string | null; status: string | null }>) {
        if (o.transaction_id && TITLE_ORDER_ISSUE_STATUSES.includes(String(o.status ?? ''))) issueFiles.add(o.transaction_id)
      }
    }
  }

  const facts = transactions.map((t: any) => ({ status: t.status as string, hasTitleIssue: issueFiles.has(t.id) }))
  const buckets = titleFileBuckets(facts)
  const openFiles = transactions.filter((t: any) => {
    const b = titleFileBucket({ status: t.status, hasTitleIssue: issueFiles.has(t.id) })
    return b !== 'closed' && b !== 'inactive'
  })
  const now = Date.now()
  const upcoming = openFiles.filter((t: any) => {
    if (!t.close_date) return false
    const diff = (new Date(t.close_date).getTime() - now) / 86_400_000
    return diff >= 0 && diff <= 14
  })
  // The alert names the files it is about (it said "these files" over one file and named none) — the addresses of the
  // files in the SAME bucket the count came from.
  const addressesIn = (bucket: string) => transactions
    .filter((t: any) => titleFileBucket({ status: t.status, hasTitleIssue: issueFiles.has(t.id) }) === bucket)
    .map((t: any) => String(t.property_address || 'Address not recorded yet'))
  const banner = titleBanner(buckets, {
    issuesChecked,
    closingSoon: upcoming.length,
    issueAddresses: addressesIn('issue'),
    pendingAddresses: addressesIn('pending'),
  })

  // The doc-status and batch panels read this title company's documents and title-visible milestones through
  // getTitleTransactionDetail, which re-gates each file through portal-auth requireTitleVendorActor(transactionId).
  const detailWindow = openFiles.slice(0, 10)
  const titleDetails = await Promise.all(
    detailWindow.map(async (t: any) => {
      try {
        return await getTitleTransactionDetail(t.id)
      } catch {
        return null
      }
    })
  )
  const titleDocuments = titleDetails.flatMap((d, i) =>
    ((d?.documents || []) as any[]).map((doc) => ({
      id: doc.id,
      name: doc.file_name || doc.document_type,
      type: doc.document_type,
      status: 'uploaded' as const,
      required: false,
      uploadedAt: doc.created_at,
      fileUrl: doc.file_url || undefined,
      transactionId: detailWindow[i]?.id as string | undefined,
    }))
  )
  // transaction_milestones has no "ready" state, so a milestone is either completed or still pending.
  const titleBatchItems = titleDetails.flatMap((d) =>
    ((d?.milestones || []) as any[]).map((m) => ({
      id: m.id,
      label: m.milestone_name,
      type: 'milestone' as const,
      status: (m.status === 'completed' ? 'completed' : 'pending') as 'completed' | 'pending',
      relatedId: (d?.transaction as any)?.id,
    }))
  )

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">Title dashboard</h1>
            <Badge variant="outline">{company}</Badge>
          </div>
          <p className="text-muted-foreground text-sm">The files you are assigned to, and what each one needs before closing.</p>
        </div>
        <Link href="/title/orders" className="self-start sm:self-auto"><Button size="sm">View orders</Button></Link>
      </div>

      {filesError ? (
        <SurfaceState kind="unknown" title="Your files could not be read just now"
          detail="This is not an empty desk — the files assigned to you did not load. Refresh in a moment."
          next={{ label: 'Open title orders', href: '/title/orders' }} />
      ) : transactions.length === 0 ? (
        <SurfaceState kind="empty" title={`No files are assigned to ${company} yet`}
          detail="When an agent adds your title company to a transaction, the file appears here with its closing date and documents."
          next={{ label: 'Open title orders', href: '/title/orders' }} />
      ) : (
        <>
          <TitleCommandStrip banner={banner} />

          {/* TOMBSTONE (wave 159 round QZ, lane SF): four stat tiles — Files assigned / Open / Pending / Closed — stood beside
              the Operations overview and printed four of its rows again. Survivor: TitleOperationsPanel
              (app/title/components/os/title-operations-panel.tsx), which states "N files assigned to you · N open" and every
              bucket. Its neighbour is now the per-file list the counts are about. */}
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="min-w-0 lg:col-span-1">
              <TitleOperationsPanel buckets={buckets} closingSoon={upcoming.length} />
            </div>
            {/* Active Files lists the OPEN files as rows (address, closing date, status) — it held only the 14-day
                closings before, so "Active Files (0)" sat beside a pending file. */}
            <div className="min-w-0 lg:col-span-2">
              <ExternalActiveFilesPanel partnerType="title" partnerId={titleCompanyId} files={openFiles.map((t: any) => ({
                id: t.id,
                transactionId: t.id,
                propertyAddress: t.property_address || 'Address not recorded yet',
                clientName: t.client_name,
                status: issueFiles.has(t.id) ? 'attention_needed' : t.status,
                closeDate: t.close_date,
                urgency: issueFiles.has(t.id) || t.status === 'pending' ? 'high' : 'medium',
                actionRequired: issueFiles.has(t.id) || t.status === 'pending',
              }))} />
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            {upcoming.length > 0 && (
              <Card className="min-w-0">
                <CardHeader><CardTitle className="text-base">Closings in the next 14 days</CardTitle></CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {upcoming.map((t: any) => (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-2 bg-orange-50 rounded-lg border border-orange-100">
                        <div className="min-w-0">
                          <p className="text-sm font-medium break-words">{t.property_address || 'Address not recorded yet'}</p>
                          {t.client_name && <p className="text-xs text-muted-foreground">{t.client_name}</p>}
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-semibold text-orange-700">{new Date(t.close_date).toLocaleDateString('en-US')}</p>
                          <Badge variant="outline" className="text-xs">{words(t.status)}</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
            <ExternalDocStatusPanel partnerType="title" partnerId={titleCompanyId} documents={titleDocuments} />
          </div>

          <ExternalBatchActionsPanel
            partnerType="title"
            items={titleBatchItems}
            onBatchConfirm={batchConfirmTitleMilestones}
            onBatchSend={batchSendTitleMilestonesToSettlement}
            onBatchUpdate={batchUpdateTitleMilestoneStatus}
          />
        </>
      )}

      {/* Labels wrap inside their buttons; one column below 420 px ("Closing Schedule" started outside its button). Each is
          ONE link drawn as a button (Button asChild) — a <button> inside an <a> is two controls for one action.
          "Client portal" opened /portal/title — the title company's own "Title & Escrow Portal" (getTitleDashboard,
          gated by lib/kernel/portal-auth.ts requireTitleVendorActor), not a client's portal; it is named for what it opens. */}
      <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-3">
        {[
          { label: 'Title orders', href: '/title/orders' },
          { label: 'Order status', href: '/title/status' },
          { label: 'Documents', href: '/title/documents' },
          { label: 'Closing schedule', href: '/title/closing' },
          { label: 'Title & escrow portal', href: '/portal/title' },
          { label: 'Settings', href: '/title/settings' },
        ].map((a) => (
          <Button key={a.href} asChild variant="outline" size="sm" className="w-full h-auto min-h-touch whitespace-normal text-center">
            <Link href={a.href}>{a.label}</Link>
          </Button>
        ))}
      </div>
    </div>
  )
}
