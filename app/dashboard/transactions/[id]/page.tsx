import { createClient } from "@/lib/supabase/server"
import { redirect, notFound } from "next/navigation"
import { isBrokerageFinanceAdminGrantRole } from "@/lib/auth/resolve-user-role"
import { TransactionDetailClient } from "./transaction-detail-client"
import { MilestoneDeadlinesButton } from "./milestone-deadlines-button"
import { ClosingWarRoomSection } from "./closing-war-room-section"
import { BuyerMoveSection } from "./buyer-move-section"
import { HazardInsuranceSection } from "./hazard-insurance-section"
import { EsignSyncButton } from "./esign-sync-button"
import { getTransactionHazardInsuranceAction } from "@/app/actions/transaction-hazard-insurance"
import { getTridDisclosureStatusAction } from "@/app/actions/trid-disclosure-receipt"
import { listDealReviewNotesAction } from "@/app/actions/deal-review-notes"
import { TridReceiptSection } from "./trid-receipt-section"
import { DealOwnershipSection } from "./deal-ownership-section"; import { ClosingTeamSection } from "./closing-team-section" // wave 156 (156D) — same line: page lines are cited by number
import { CommissionTermsPanel } from "@/app/dashboard/financials/agent/components/commission-terms-panel"
import { AddendumSection } from "./addendum-section" // wave 157 (157O.1): the proposed-addendum panel on the deal page
import { ClosingGiftPurchaseSection } from "./closing-gift-purchase-section" // wave 157 (157N r2): record the closing-gift purchase on the deal
import { LenderInsuranceCheckpointCard } from "./lender-insurance-checkpoint-card"
import { AiCoordinatorPanel } from "./ai-coordinator-panel"
import { SmartChecklistPanel } from "./smart-checklist-panel"
import { getBuyerMoveCase } from "@/lib/transactions/buyer-move"
import { FEATURES } from "@/lib/constants"
import { TRANSACTION_STAGES, TransactionStage } from "@/lib/transactions/transaction-stages"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { trackTitleIssues } from "@/app/actions/multi-persona"
import { NotificationService } from "@/lib/transactions/notification-service"
import { buildDateChain, computeCriticalPath, fmtChainDate, type ChainSeverity } from "@/lib/kernel/title-closing-watchtower"
import { financingWindow, rankLenderQuotes, type FinancingDates, type LenderQuote, type FinancingTrigger } from "@/lib/kernel/financing-pit-stop"

// TOMBSTONE: app/dashboard/transactions/[id]/financing-pit-stop-section.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/transactions/[id]/financing-pit-stop-section.tsx
//
// FINANCING PIT STOP — server-rendered RATE/lender status on the deal detail page.
// Complementary to the Title & Closing Watchtower section (which renders the DATE
// chain): this works the RATE/lender side. It shows whether the deal is in the
// FINANCING WINDOW (financing milestone approaching, or the buyer's pre-approval going
// stale — REAL stored dates only), the lender race status, and the known lender
// quote(s) ranked by lowest EFFECTIVE COST with a severity badge. Rates are labeled
// ESTIMATES (not commitments). Deals with no financing date AND no pre-approval expiry
// say so honestly — nothing is fabricated. Pure core shared with the 6h cron.

function fmtRate(n: number | null): string {
  if (n == null) return "—"
  return `${n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`
}

const TRIGGER_LABEL: Record<FinancingTrigger, string> = {
  financing_deadline: "Financing milestone approaching",
  preapproval_stale: "Pre-approval going stale",
}

function FinancingPitStopSection({
  financingDeadline,
  preApprovalExpiresAt,
  isCashBuyer,
  lenderQuotes,
  now,
}: {
  financingDeadline: string | null
  preApprovalExpiresAt: string | null
  isCashBuyer: boolean | null
  /** The deal's known lender quote(s) — transaction_lenders rows (real columns). */
  lenderQuotes: LenderQuote[]
  now?: Date
}) {
  const dates: FinancingDates = { financingDeadline, preApprovalExpiresAt, isCashBuyer }

  // No financing date AND no pre-approval expiry → nothing honest to show.
  if (!financingDeadline && !preApprovalExpiresAt) return null

  const w = financingWindow(dates, now ?? new Date())
  const ranked = rankLenderQuotes(lenderQuotes)
  const best = ranked.find((q) => q.rate != null) ?? null

  // Severity: in-window with a primary trigger under pressure → amber; an already-stale
  // pre-approval → red; not yet in the window → neutral.
  const stalePreApproval = w.daysToPreApprovalExpiry != null && w.daysToPreApprovalExpiry < 0
  const badge = !w.inWindow
    ? { label: "Monitoring", className: "bg-muted text-muted-foreground" }
    : stalePreApproval
      ? { label: "Refresh now", className: "bg-red-100 text-red-800 border-red-200" }
      : { label: "In financing window", className: "bg-amber-100 text-amber-800 border-amber-200" }

  return (
    <section className="border-b bg-background px-4 py-3 sm:px-6" data-testid="financing-pit-stop">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Financing Pit Stop</h2>
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badge.className}`}>
          {badge.label}
        </span>
        {w.inWindow && w.triggers.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {w.triggers.map((t) => TRIGGER_LABEL[t]).join(" · ")}
            {w.daysToFinancingDeadline != null && w.daysToFinancingDeadline >= 0 && ` · financing in ${w.daysToFinancingDeadline}d`}
            {w.daysToPreApprovalExpiry != null && (
              w.daysToPreApprovalExpiry < 0
                ? ` · pre-approval stale ${Math.abs(w.daysToPreApprovalExpiry)}d`
                : ` · pre-approval in ${w.daysToPreApprovalExpiry}d`
            )}
          </span>
        )}
      </div>

      <div className="mt-2 text-xs text-muted-foreground">
        {ranked.length > 0 ? (
          <>
            <span className="font-medium text-foreground">Lender quotes ranked by effective cost</span>
            <span className="ml-1">(estimates, not commitments):</span>
          </>
        ) : (
          <span>No lender quotes on file yet — the rate-refresh race surfaces them as lenders respond.</span>
        )}
      </div>

      {ranked.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
          {ranked.map((q, i) => (
            <div key={q.id} className="flex items-center gap-1.5 text-xs">
              <span className="font-medium">{q.lenderName ?? "Lender"}</span>
              <span className="inline-flex items-center rounded-full border px-1.5 py-px text-[10px] bg-muted text-muted-foreground">
                {q.source === "on_file" ? "on file" : "bench"}
              </span>
              <span className="text-muted-foreground">{fmtRate(q.rate)}</span>
              {q.rate != null && Number.isFinite(q.effectiveRate) && (
                <span className="text-muted-foreground">(≈{fmtRate(q.effectiveRate)} eff.)</span>
              )}
              {i === 0 && q.rate != null && (
                <span className="inline-flex items-center rounded-full border px-1.5 py-px text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                  Lowest cost
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {best && (
        <div className="mt-1 text-xs text-muted-foreground">
          Best estimate so far: <span className="font-medium text-foreground">{best.lenderName ?? "a preferred lender"}</span> at {fmtRate(best.rate)} — an estimate, not a final offer.
        </div>
      )}
    </section>
  )
}


// TOMBSTONE: app/dashboard/transactions/[id]/closing-watchtower-section.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/transactions/[id]/closing-watchtower-section.tsx
//
// TITLE & CLOSING WATCHTOWER — server-rendered date-chain status on the deal
// detail page. Renders the standard residential chain (inspection → appraisal →
// loan commitment → clear-to-close → closing) from the deal's REAL
// transaction_milestones rows with per-step severity badges and the recomputed
// binding constraint / slack (lib/kernel/title-closing-watchtower pure core —
// the same math the hourly cron alerts on). Deals with no recorded closing date
// say so honestly; nothing is fabricated.

const SEVERITY_BADGE: Record<ChainSeverity, { label: string; className: string }> = {
  ok:      { label: "On track", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  tight:   { label: "Tight",    className: "bg-amber-100 text-amber-800 border-amber-200" },
  at_risk: { label: "At risk",  className: "bg-red-100 text-red-800 border-red-200" },
}

function ClosingWatchtowerSection({
  milestones,
  now,
}: {
  milestones: Array<{ milestone_name: string; target_date: string | null; status: string | null }>
  now?: Date
}) {
  const chain = buildDateChain(milestones)
  const hasAnyDate = chain.some((s) => s.date)
  if (!hasAnyDate) return null // no date chain recorded — nothing honest to show

  const path = computeCriticalPath(chain, now ?? new Date())

  return (
    <section className="border-b bg-background px-4 py-3 sm:px-6" data-testid="closing-watchtower">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Title &amp; Closing Watchtower</h2>
        {path ? (
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${SEVERITY_BADGE[path.severity].className}`}>
            {SEVERITY_BADGE[path.severity].label}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium bg-muted text-muted-foreground">
            No closing date on file
          </span>
        )}
        {path?.bindingLabel && (
          <span className="text-xs text-muted-foreground">
            Binding constraint: {path.bindingLabel}
            {path.slackDays !== null && ` · ${path.slackDays}d slack`}
            {` · closing ${fmtChainDate(path.closingDate)} (${path.daysToClosing}d out)`}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        {(path ? path.steps : chain.map((s) => ({ ...s, slackDays: null as number | null, severity: null as ChainSeverity | null }))).map((s) => (
          <div key={s.key} className="flex items-center gap-1.5 text-xs">
            <span className="font-medium">{s.label}</span>
            <span className="text-muted-foreground">{fmtChainDate(s.date)}</span>
            {s.completed ? (
              <span className="inline-flex items-center rounded-full border px-1.5 py-px text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">Done</span>
            ) : s.severity ? (
              <span className={`inline-flex items-center rounded-full border px-1.5 py-px text-[10px] ${SEVERITY_BADGE[s.severity].className}`}>
                {SEVERITY_BADGE[s.severity].label}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  )
}


// TOMBSTONE: app/dashboard/transactions/[id]/notification-delivery-section.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/transactions/[id]/notification-delivery-section.tsx
//
// CLIENT NOTIFICATION DELIVERY — reads `notification_log` for this transaction
// (readerless-write-census: delivery_channel/status/response were written on
// every send attempt by lib/transactions/notification-service.ts::logNotification
// and never read anywhere). Server component: fetches its own data, tenant-
// scoped to the caller's brokerage, explicit columns only (§4).
//
// The autonomous half of this same reconciliation is the deal_coordinator cron
// (app/api/cron/notification-delivery-escalation/route.ts), which escalates a
// channel that keeps failing for this deal to the agent; this section is the
// human-visible half — what was sent, on which channel, and whether it landed.

const STATUS_STYLE: Record<string, string> = {
  sent:   "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-red-50 text-red-800 border-red-200",
}

async function NotificationDeliverySection({
  transactionId,
  brokerageId,
}: {
  transactionId: string
  brokerageId: string
}) {
  const rows = await new NotificationService().getDeliveryLogForTransaction(transactionId, brokerageId)
  if (rows.length === 0) return null

  const failedCount = rows.filter((r) => r.status === "failed").length

  return (
    <section className="border-b bg-background px-4 py-3 sm:px-6" data-testid="notification-delivery-log">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Client Notification Delivery</h2>
        {failedCount > 0 && (
          <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium bg-red-50 text-red-800 border-red-200">
            {failedCount} failed
          </span>
        )}
      </div>
      <div className="mt-2 space-y-1">
        {rows.slice(0, 10).map((r) => (
          <div key={r.id} className="flex items-center gap-2 text-xs">
            <span className={`inline-flex items-center rounded-full border px-1.5 py-px text-[10px] ${STATUS_STYLE[r.status] ?? "bg-muted text-muted-foreground"}`}>
              {r.status}
            </span>
            <span className="font-medium">{r.delivery_channel}</span>
            <span className="text-muted-foreground truncate">
              {(r.response as Record<string, any> | null)?.title ?? (r.response as Record<string, any> | null)?.event_type ?? ""}
            </span>
            <span className="text-muted-foreground ml-auto shrink-0">
              {new Date(r.created_at).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}


export const dynamic = "force-dynamic"

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function TransactionDetailPage({ params }: PageProps) {
  const { id } = await params
  const supabase = await createClient()

  // Auth check
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  // Get user profile with brokerage. Canonical: users.user_type (kernel
  // identity layer never reads .role outside the kernel).
  const { data: profile } = await supabase
    .from("users")
    .select("id, user_type, brokerage_id, team_id")
    .eq("id", user.id)
    .maybeSingle()

  if (!profile?.brokerage_id) redirect("/dashboard/onboarding")

  const brokerageId = profile.brokerage_id
  const userType = profile.user_type ?? "agent"

  const { data: brokerageInfo } = await supabase
    .from("brokerages")
    .select("name, logo_url")
    .eq("id", brokerageId)
    .maybeSingle()

  // Fetch transaction with ownership/brokerage check
  // Uses actual Supabase transactions table columns
  const { data: transaction, error: txnError } = await supabase
    .from("transactions")
    .select(`
      id,
      brokerage_id,
      agent_id,
      contact_id,
      property_address,
      property_city,
      property_state,
      property_zip,
      purchase_price,
      status,
      stage,
      contract_date,
      financing_deadline,
      buyer_contact_id,
      loan_amount,
      close_date,
      compliance_passed_at,
      deal_type,
      deal_name,
      client_name,
      listing_id,
      offer_id,
      health_score,
      commission_percentage,
      estimated_commission,
      created_at,
      updated_at
    `)
    .eq("id", id)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (txnError || !transaction) notFound()

  // WAVE 157 (lane 157E, W157-34): an agent who converted to their own account leaves this brokerage's agent row in place
  // (unlinked) under its deals — the deal still names its agent of record from the departure snapshot, never "unassigned".
  // Read on the service client AFTER the tenant-scoped deal read above (the snapshot lives on the conversion offer).
  const agentOfRecord = await (async () => {
    try {
      const { agentOfRecordIdentity } = await import("@/lib/kernel/sponsor-conversion")
      const { createServiceClient } = await import("@/lib/supabase/service")
      return await agentOfRecordIdentity(createServiceClient(), brokerageId, (transaction as { agent_id?: string | null }).agent_id ?? null)
    } catch { return null }
  })()

  // Auth: owning agent OR broker/admin/TC in same brokerage.
  //
  // IDENTITY CLASS — this comparison was `transaction.agent_id === user.id`,
  // which pits two DIFFERENT id spaces against each other and is therefore
  // always false. transactions.agent_id FKs agents(id) (pg_constraint:
  // transactions_agent_id_fkey -> agents.id) and agents.id is never equal to
  // users.id in this database (checked live: every agents row has a distinct
  // user_id). The consequence was total: an ordinary user_type='agent' failed
  // BOTH branches and was redirected away from their own deal — only
  // broker/admin/tc could ever open a transaction. Resolved through the
  // identity helper rather than papered over with `??`.
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const identity = await getAgentContext()
  const isOwningAgent = !!identity.agentId && transaction.agent_id === identity.agentId
  // Lane 89D: `["broker", "admin", "tc"]` bounced the broker OWNER and
  // broker_admin off any deal in their own brokerage, and the compliance
  // officer the owner ruled must "see transactions" (navigation-config.ts,
  // TRANSACTION_ITEMS). The brokerage-wide seats come from the books roster
  // (BROKERAGE_FINANCE_ADMIN_USER_TYPES — deliberately NOT the operational
  // roster: a team lead sees their team's board, not every deal); tc and
  // compliance_officer keep explicit seats, as on the CDA page.
  const hasAdminAccess =
    isBrokerageFinanceAdminGrantRole(userType) || ["tc", "compliance_officer"].includes(userType)
  if (!isOwningAgent && !hasAdminAccess) {
    redirect("/dashboard")
  }

  // Fetch contact + esign provider + linked offer in parallel with main data
  const [{ data: contactRow }, esignChoice, { data: linkedOfferRow }] = await Promise.all([
    supabase
      .from("contacts")
      .select("id, first_name, last_name, email")
      .eq("id", transaction.contact_id)
      .maybeSingle(),
    // The ONE e-sign choice (lane 88C) — the same cascade the send uses (explicit
    // override → Google eSignature default → a connected API provider). This read
    // was "the brokerage's newest API credential", so an agent on Google eSignature
    // (the default) saw "No e-sign provider connected" and could not send at all.
    import("@/lib/integrations/resolve-esign-provider").then((m) =>
      m.resolveESignChoice({ brokerageId, userId: user.id, teamId: (profile.team_id as string | null) ?? null })),
    supabase
      .from("offers")
      .select("id, esign_status, esign_provider, esign_sent_at, esign_completed_at, buyer_signed_at")
      .eq("contact_id", transaction.contact_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const contactEmail = contactRow?.email ?? null
  const contactName = contactRow
    ? ([contactRow.first_name, contactRow.last_name].filter(Boolean).join(" ") || null)
    : null
  const connectedEsignProvider = esignChoice.ok
    ? { platform: esignChoice.providerName, accountName: esignChoice.kind === "google" ? "Google eSignature" : null }
    : null

  // Fetch transaction coordinator, available TCs, lender info, and available lenders
  const [
    { data: txnCoordinatorRow },
    { data: availableTCs },
    { data: txnLenderRow },
    { data: availableLenders },
  ] = await Promise.all([
    supabase
      .from("transactions")
      .select("coordinator_id")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("transaction_coordinators")
      .select("id, display_name, max_active_deals")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .order("display_name"),
    // Placeholder to keep the destructure arity — lender is resolved below.
    supabase.from("transactions").select("id").eq("id", id).maybeSingle(),
    // Candidate lenders = LENDER VENDORS in this brokerage (lenders are vendors).
    supabase
      .from("vendors")
      .select("id, name, category")
      .eq("brokerage_id", brokerageId)
      .ilike("category", "%lender%")
      .order("name"),
  ])
  const currentCoordinatorId = txnCoordinatorRow?.coordinator_id ?? null
  // The lender vendor currently assigned to this transaction (vendor_assignments).
  const { resolveLenderVendorForTransaction } = await import("@/lib/kernel/lender-linkage")
  const currentLenderVendor = await resolveLenderVendorForTransaction(supabase, id)
  const currentLenderUserId = currentLenderVendor?.vendorId ?? null
  const availableLenderUsers = (availableLenders ?? []).map((v: any) => ({
    userId: v.id as string,
    label: (v.name as string) || "Lender",
  }))

  // Signature state for THIS transaction's documents.
  //
  // WAS: a brokerage-wide `contract_signatures` read with NO transaction scope at
  // all, keyed by contract_type "most recent wins". `contract_signatures` carries
  // brokerage_id / agent_id / contract_type and NO transaction_id (verified live),
  // so that map held OTHER open deals' signature rows: the "Signatures Pending"
  // card listed doc types this transaction does not even have, and the per-document
  // e-sign panel bound `existingSignatureId` from a different deal — so "Resend"
  // could resend another transaction's envelope.
  //
  // Both reads now come from app/actions/transaction-document-signatures.ts, which
  // resolves the link the row is missing the only way it can be: `transaction_documents`
  // IS transaction-scoped, so this transaction's own signable doc_types are the
  // bridge and signatures are narrowed to those. RESIDUAL LIMIT, stated not hidden:
  // two open deals in one brokerage that need the SAME doc_type still share these
  // rows — closing that needs a transaction_id column on contract_signatures and a
  // backfill, i.e. a migration, deliberately not invented here.
  const { getTransactionSignatureStatuses, getUnsignedDocumentBlockers } =
    await import("@/app/actions/transaction-document-signatures")
  const [contractSigsRows, unsignedDocBlockers] = await Promise.all([
    getTransactionSignatureStatuses(id),
    getUnsignedDocumentBlockers(id),
  ])

  // Key by contract_type (doc_type) — most recent wins
  const contractSignatures = contractSigsRows.reduce((acc, s) => {
    if (!acc[s.contract_type]) {
      acc[s.contract_type] = {
        id: s.id,
        esign_status: s.esign_status,
        provider_name: s.provider_name,
        sent_at: s.sent_at,
        agent_signed_at: s.agent_signed_at,
        fully_signed_at: s.fully_signed_at,
      }
    }
    return acc
  }, {} as Record<string, { id: string; esign_status: string; provider_name: string | null; sent_at: string | null; agent_signed_at: string | null; fully_signed_at: string | null }>)

  // Fetch all related data in parallel — using actual Supabase tables
  const [
    { data: milestones },
    { data: deadlines },
    { data: participants },
    { data: documents },
    { data: healthScore },
    { data: interventions },
    { data: tasks },
    { data: timeline },
    { data: titleEscrow },
    { data: inspections },
    { data: pendingQuoteApprovals },
    { data: vendorServices },
    { data: repairs },
    { data: lenderInfo },
    { data: complianceLogs },
    { data: commissions },
  ] = await Promise.all([
    // transaction_milestones
    supabase
      .from("transaction_milestones")
      .select("*")
      .eq("transaction_id", id)
      .order("target_date", { ascending: true, nullsFirst: false }),

    // transaction_deadlines
    supabase
      .from("transaction_deadlines")
      .select("*")
      .eq("transaction_id", id)
      .eq("status", "pending")
      .order("deadline_date", { ascending: true })
      .limit(3),

    // transaction_participants
    supabase
      .from("transaction_participants")
      .select("*")
      .eq("transaction_id", id),

    // transaction_documents
    supabase
      .from("transaction_documents")
      .select("*")
      .eq("transaction_id", id),

    // deal_health_scores
    supabase
      .from("deal_health_scores")
      .select("*")
      .eq("transaction_id", id)
      .order("scored_at", { ascending: false })
      .limit(1)
      .maybeSingle(),

    // proactive_interventions — load full rows so the detail page can
    // surface the actual recommendations inline (not just the count).
    supabase
      .from("proactive_interventions")
      .select("id, issue_detected, severity, ai_recommendation, client_impacted, created_at")
      .eq("transaction_id", id)
      .eq("resolved", false)
      .order("created_at", { ascending: false })
      .limit(10),

    // transaction_tasks
    supabase
      .from("transaction_tasks")
      .select("*")
      .eq("transaction_id", id)
      .in("status", ["pending", "in_progress"])
      .order("due_date", { ascending: true })
      .limit(10),

    // transaction_timeline
    supabase
      .from("transaction_timeline")
      .select("*")
      .eq("transaction_id", id)
      .order("created_at", { ascending: false })
      .limit(15),

    // transaction_title_escrow
    supabase
      .from("transaction_title_escrow")
      .select("*")
      .eq("transaction_id", id)
      .maybeSingle(),

    // transaction_inspections
    supabase
      .from("transaction_inspections")
      .select("*")
      .eq("transaction_id", id)
      .order("created_at", { ascending: false }),

    // activities (pending quote approvals)
    supabase
      .from("activities")
      .select("*")
      .eq("transaction_id", id)
      .eq("activity_type", "client_quote_approval_needed")
      .eq("status", "pending"),

    // transaction_vendor_services
    supabase
      .from("transaction_vendor_services")
      .select("*")
      .eq("transaction_id", id),

    // transaction_repair_negotiations (actual Supabase table)
    supabase
      .from("transaction_repair_negotiations")
      .select("*")
      .eq("transaction_id", id),

    // transaction_lenders (actual Supabase table)
    supabase
      .from("transaction_lenders")
      .select("*")
      .eq("transaction_id", id)
      .maybeSingle(),

    // transaction_compliance_log (actual Supabase table)
    supabase
      .from("transaction_compliance_log")
      .select("*")
      .eq("transaction_id", id)
      .order("created_at", { ascending: false }),

    // transaction_commissions (actual Supabase table)
    supabase
      .from("transaction_commissions")
      .select("*")
      .eq("transaction_id", id),
  ])

  // READER (orphan doctrine §1.2) for cost_breakdown_tracking —
  // saveClosingCostEstimateAction (app/actions/transactions/closing-cost-estimate.ts — the deterministic
  // estimate; wave 157 retired the model-authored generateCostBreakdown) writes it. Scoped by transaction_id, which is already proven
  // to belong to this brokerage by the `.eq("brokerage_id", brokerageId)`
  // predicate on the `transaction` fetch above (§4) — cost_breakdown_tracking
  // rows written before the writer stamped brokerage_id have it NULL, so a
  // brokerage_id predicate here would silently hide exactly those rows.
  const { data: closingCosts } = await supabase
    .from("cost_breakdown_tracking")
    .select("id, item_name, cost_category, party, estimated_amount, actual_amount, status")
    .eq("transaction_id", id)
    .order("cost_category", { ascending: true })

  // 7-point score history for the inline trend sparkline. Separate query so
  // the destructure above stays positional. Cheap (<= 7 rows).
  const { data: healthScoreHistory } = await supabase
    .from("deal_health_scores")
    .select("overall_score, risk_level, scored_at")
    .eq("transaction_id", id)
    .order("scored_at", { ascending: false })
    .limit(7)

  // Financing Pit Stop inputs — the buyer's pre-approval expiry (the stale-pre-approval
  // signal) keyed on the deal's buyer contact (buyer_contact_id, else contact_id).
  const financingBuyerContactId = (transaction as any).buyer_contact_id ?? transaction.contact_id ?? null
  const { data: buyerFinProfile } = financingBuyerContactId
    ? await supabase
        .from("buyer_financial_profiles")
        .select("pre_approval_expires_at, is_cash_buyer")
        .eq("contact_id", financingBuyerContactId)
        .maybeSingle()
    : { data: null }

  // Buyer Move Services — the post-contract move-in concierge (Deal Coordinator). The case is
  // auto-created when a buyer-side deal enters CLOSING_PREP; a buyer-side deal already at/after
  // CLOSING_PREP with no case yet can bootstrap one from the panel.
  const buyerMoveCase = await getBuyerMoveCase(supabase as any, { transactionId: id, brokerageId })
  const moveEligibleStage = ["CLOSING_PREP", "CLOSED"].includes((transaction as any).stage)
  const isBuyerSideDeal = (transaction as any).deal_type !== "listing" && !!(transaction as any).buyer_contact_id
  const canBootstrapMove = !buyerMoveCase && moveEligibleStage && isBuyerSideDeal

  // Closing-Day War Room — open orchestration actions (transaction_pending_actions)
  // feed the drive-to-done list alongside the deal's tasks + unmet conditions.
  const { data: warRoomPendingActions } = await supabase
    .from("transaction_pending_actions")
    .select("id, headline, severity, due_date, suggested_recipient, status")
    .eq("transaction_id", id)
    .eq("status", "open")

  // vendor_bookings with joined vendor name — includes contact_id and listing_id
  const { data: vendorBookings } = await supabase
    .from("vendor_bookings")
    .select("id, service_type, status, scheduled_date, notes, contact_id, listing_id, vendors(name)")
    .eq("transaction_id", id)
    .not("status", "in", "(cancelled,no_show)")
    .order("scheduled_date", { ascending: true })

  // Compute participant counts by role
  const participantCountsByRole = (participants ?? []).reduce((acc, p) => {
    acc[p.role] = (acc[p.role] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  // Compute document counts by status
  const documentCountsByStatus = (documents ?? []).reduce((acc, d) => {
    acc[d.status] = (acc[d.status] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  // Get insurance quotes from vendor services
  const insuranceQuotes = (vendorServices ?? []).filter(v => v.service_type === "insurance_quote")

  // HAZARD INSURANCE (m385) — the tracked policy + the marketplace recommendations,
  // resolved together by the action so the panel and the closing-orchestration cron
  // read the same evaluator. Fetched here rather than in the client component so the
  // service-role reads and the vendor resolver never reach the browser bundle.
  const hazardInsuranceView = await getTransactionHazardInsuranceAction(
    id,
    (transaction as any).brokerage_id ?? undefined,
  )
  // WAVE 153 (lane 153C): the Closing Disclosure receipt status and the deal's roles + review notes (each door gates on the session).
  const [tridStatus, dealRolesAndNotes] = await Promise.all([
    getTridDisclosureStatusAction(id),
    listDealReviewNotesAction({ entityType: "transaction", entityId: id }),
  ])

  // TITLE ISSUE TRIAGE — transaction_title_escrow.title_issues is a TEXT column
  // the platform writes as a JSON array of { text, status, severity }. The Title
  // & Escrow card rendered that raw blob inside one destructive badge, so a
  // resolved issue and an open critical one looked identical and the
  // closing-blocking verdict was never computed. trackTitleIssues is the parser
  // that answers it (critical / moderate / canClose) and had no caller.
  const titleIssueSummary = titleEscrow
    ? await trackTitleIssues(id).catch(() => null)
    : null

  // Build stage stepper data
  const stages = Object.values(TRANSACTION_STAGES).filter(s => s !== "LOST") as TransactionStage[]
  const currentStageIndex = stages.indexOf(transaction.stage as TransactionStage)

  // Why a deadline fires at the time it does (milestone-service writes the basis on its calendar mirror).
  const { data: deadlineEvents, error: deadlineEventsError } = await supabase
    .from("calendar_events").select("metadata").eq("entity_type", "transaction").eq("entity_id", id).eq("brokerage_id", brokerageId)
  if (deadlineEventsError) console.error(`[transaction page] deadline time-zone basis unread: ${deadlineEventsError.message}`)
  const basisByType = new Map(((deadlineEvents ?? []) as Array<{ metadata: { deadline_type?: string; time_zone_basis?: string } | null }>)
    .map((e) => [e.metadata?.deadline_type ?? "", e.metadata?.time_zone_basis ?? null]))
  const deadlinesWithBasis = ((deadlines ?? []) as Array<{ deadline_type: string }>).map((d) => ({ ...(d as any), time_zone_basis: basisByType.get(d.deadline_type) ?? null }))

  return (
    <>
      {agentOfRecord?.departed && (
        <div className="px-4 sm:px-6 text-sm text-muted-foreground">
          Agent of record: {agentOfRecord.name ?? "an agent who left for their own account"} — left for their own account
          {agentOfRecord.departedAt ? ` on ${new Date(agentOfRecord.departedAt).toLocaleDateString("en-US", { timeZone: "UTC" })}` : ""}.
          Your brokerage controls this deal and its commission; they have no sign-in access to it.
        </div>
      )}
      {/* Title & Closing Watchtower — server-rendered date-chain status with
          severity badges (pure core shared with the hourly watchtower cron). */}
      <ClosingWatchtowerSection milestones={(milestones ?? []) as any} />
      {/* THE DATES, ON A CALENDAR. createDeadlineEventsFromMilestones turns each
          pending milestone with a target_date into a system-generated deadline
          event. Its docblock said "called when a transaction is created or
          updated" and it was called from nowhere — so the very dates the
          Watchtower above builds its critical path from never reached anyone's
          calendar. */}
      <div className="px-4 sm:px-6">
        <MilestoneDeadlinesButton transactionId={id} />
      </div>
      {/* Closing-Day War Room — the final-mile cockpit; renders only inside the
          closing window (closing_date within N days). Clear-to-close conditions,
          the REUSED critical-path timeline, wire/EMD, and the open-items list. */}
      <ClosingWarRoomSection
        milestones={(milestones ?? []) as any}
        lender={
          lenderInfo
            ? {
                clear_to_close_date: (lenderInfo as any).clear_to_close_date ?? null,
                underwriting_status: (lenderInfo as any).underwriting_status ?? null,
              }
            : null
        }
        titleEscrow={
          titleEscrow
            ? {
                earnest_money_received_date: (titleEscrow as any).earnest_money_received_date ?? null,
                closing_scheduled_date: (titleEscrow as any).closing_scheduled_date ?? null,
              }
            : null
        }
        signatures={contractSigsRows.map((s) => ({ esign_status: s.esign_status }))}
        tasks={(tasks ?? []) as any}
        pendingActions={(warRoomPendingActions ?? []) as any}
        closeDate={(transaction as any).close_date ?? null}
      />
      {/* Financing Pit Stop — the RATE/lender side beside the watchtower's DATE side
          (pure core shared with the 6h financing-pit-stop cron). */}
      <FinancingPitStopSection
        financingDeadline={(transaction as any).financing_deadline ?? null}
        preApprovalExpiresAt={(buyerFinProfile as any)?.pre_approval_expires_at ?? null}
        isCashBuyer={(buyerFinProfile as any)?.is_cash_buyer ?? null}
        lenderQuotes={
          lenderInfo
            ? [{
                id: (lenderInfo as any).id,
                lenderName: (lenderInfo as any).lender_name ?? null,
                rate: (lenderInfo as any).interest_rate != null ? Number((lenderInfo as any).interest_rate) : null,
                loanAmount:
                  (lenderInfo as any).loan_amount != null
                    ? Number((lenderInfo as any).loan_amount)
                    : ((transaction as any).loan_amount != null ? Number((transaction as any).loan_amount) : null),
                source: "on_file" as const,
              }]
            : []
        }
      />
      {/* Hazard / homeowner's insurance — the tracked policy (or its stated absence,
          with the lender's lead-time deadline) plus insurance vendors from the
          brokerage marketplace, each linked to its existing portal spot. */}
      <HazardInsuranceSection
        transactionId={id}
        brokerageId={(transaction as any).brokerage_id}
        view={hazardInsuranceView}
      />
      {/* WAVE 153 (lane 153C): the lender-required insurance checkpoint (around the appraisal deadline by the account's setting),
          the Closing Disclosure receipt (TRID from the lender — coaching when the lender is off the platform), and who leads this
          deal with the compliance review notes / coordinator flags. Each reads its own governed door. */}
      {hazardInsuranceView.ok && <LenderInsuranceCheckpointCard transactionId={id} view={hazardInsuranceView} />}
      <TridReceiptSection transactionId={id} initial={tridStatus} />{/* WAVE 156 (156D): who conducts the closing, whom each lawyer represents, who owns each closing document. */}<ClosingTeamSection transactionId={id} />
      <DealOwnershipSection entityType="transaction" entityId={id} initial={dealRolesAndNotes} />
      {/* WAVE 153 (153B): the deal's commission terms — governed pre-close changes, frozen at close (the server decides who may act). */}
      {/* WAVE 157 (157O.1, D01): proposed addenda on this deal — the assigned coordinator prepares and (once the agent approves the
          exact revision) sends; the agent approves or denies. The server decides who may do what. */}
      <AddendumSection transactionId={id} offerId={(transaction as { offer_id?: string | null }).offer_id ?? null} />
      <ClosingGiftPurchaseSection transactionId={id} />
      <CommissionTermsPanel transactionId={id} label={(transaction as { property_address?: string | null } | null)?.property_address ?? null} />
      {/* Client Notification Delivery — status/response reader for
          notification_log (readerless-write-census). */}
      <NotificationDeliverySection
        transactionId={id}
        brokerageId={(transaction as any).brokerage_id}
      />
      {/* E-sign document sync — manual "pull now" beside the autonomous sweep
          (app/api/cron/esign-doc-sync); the one UI caller of syncEsignDocsAction. */}
      <EsignSyncButton transactionId={id} contactId={transaction.contact_id ?? null} />
      {/* Buyer Move Services — post-contract move-in concierge (utilities, address, movers) with
          guided-DIY vs Utility Connect handoff (handoff execution feature-flagged until creds exist). */}
      <BuyerMoveSection
        transactionId={id}
        brokerageId={brokerageId}
        initialCase={buyerMoveCase}
        canBootstrap={canBootstrapMove}
        utilityConnectEnabled={FEATURES.BUYER_MOVE_UTILITY_CONNECT}
      />
      {/* AI Transaction Coordinator — the surface for the four coordinator
          capabilities that had no caller anywhere: smart tasks, deadline
          prediction, participant communication drafting (recorded, then read
          back), and the post-closing touchpoint plan. Every control reports the
          server's applied count, not an optimistic success. */}
      <AiCoordinatorPanel
        transactionId={id}
        stage={(transaction as any).stage ?? null}
        closeDate={(transaction as any).close_date ?? null}
      />
      {/* Smart Checklist — the surface for smart_checklists / task_items. The
          generator wrote per-deal compliance checklists (owners, priorities,
          deadlines) that no page could show, and the generator itself had no
          caller. Reader + completion writer + generate control, all reporting
          the server's verdict. */}
      <SmartChecklistPanel transactionId={id} stage={(transaction as any).stage ?? null} />
      <TransactionDetailClient
      transaction={transaction}
      brokerageId={brokerageId}
      brokerageName={brokerageInfo?.name ?? undefined}
      brokerageLogoUrl={brokerageInfo?.logo_url ?? undefined}
      userType={userType}
      userId={user.id}
      milestones={milestones ?? []}
      deadlines={deadlinesWithBasis}
      participants={participants ?? []}
      participantCountsByRole={participantCountsByRole}
      documents={documents ?? []}
      documentCountsByStatus={documentCountsByStatus}
      healthScore={healthScore}
      unresolvedInterventions={interventions ?? []}
      healthScoreHistory={healthScoreHistory ?? []}
      tasks={tasks ?? []}
      timeline={timeline ?? []}
      titleEscrow={titleEscrow}
      titleIssueSummary={titleIssueSummary}
      inspections={inspections ?? []}
      pendingQuoteApprovals={pendingQuoteApprovals ?? []}
      vendorServices={vendorServices ?? []}
      insuranceQuotes={insuranceQuotes}
      repairs={repairs ?? []}
      lenderInfo={lenderInfo}
      complianceLogs={complianceLogs ?? []}
      commissions={commissions ?? []}
      closingCosts={closingCosts ?? []}
      stages={stages}
      currentStageIndex={currentStageIndex}
      contactEmail={contactEmail}
      contactName={contactName}
      connectedEsignProvider={connectedEsignProvider}
      linkedOffer={linkedOfferRow ?? null}
      contractSignatures={contractSignatures}
      unsignedDocBlockers={unsignedDocBlockers}
      currentCoordinatorId={currentCoordinatorId}
      availableTCs={availableTCs ?? []}
      currentLenderUserId={currentLenderUserId}
      availableLenderUsers={availableLenderUsers}
      vendorBookings={(vendorBookings ?? []) as any}
      />
    </>
  )
}
