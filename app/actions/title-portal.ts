"use server"

import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
import { requireTitleVendorActor, PortalAuthError } from "@/lib/kernel/portal-auth"
import { readDealAgentCard } from "@/lib/portal/deal-agent-card"
import { TITLE_VISIBLE_MILESTONES, openTitleIssues, parseTitleIssues, type TitleStatus } from "@/lib/title-portal/constants"
import { TRANSACTION_STATUSES_TERMINAL } from "@/lib/transactions/transaction-status"

// ─── GET TITLE USER DASHBOARD ────────────────────────────────────────────────
export async function getTitleDashboard() {
  // Auth gate — the SESSION's title vendor seat (lib/kernel/portal-auth.ts requireTitleVendorActor: a vendor whose
  // category is title, in a brokerage). No caller-supplied id: without a gate any caller could enumerate any title
  // company's full deal pipeline (purchase prices, close dates, buyer + agent contact info, earnest money status).
  const actor = await requireTitleVendorActor(null)

  const supabase = await createClient()

  // TOMBSTONE (wave 155, lane 155T3): the profile was read from title_company_users (0 rows, no writer). Its survivor
  // is the title VENDOR row the gate resolved (lib/kernel/portal-auth.ts requireTitleVendorActor): company name and
  // phone from vendors, the email from the signed-in person. `id` is the vendors.id.
  const titleUser = { id: actor.vendorId, user_id: actor.userId, company_name: actor.companyName, email: actor.email, phone: actor.companyPhone }

  // The seat's OWN deals: the transactions its title vendor is assigned to in its tenant (vendor_assignments) — the
  // same rule the gate holds for one deal. (This used to match transaction_title_escrow.title_company_email.)
  const { titleVendorTransactionIds } = await import("@/lib/kernel/lender-linkage")
  const own = await titleVendorTransactionIds(supabase, actor.vendorId, actor.brokerageId)
  if (!own.ok) throw new Error(`Could not load the title pipeline: ${own.error}`)

  // Get all transactions assigned to this title company
  //
  // TWO defects in the old embed, either one fatal to the WHOLE query:
  //  1. `agents` has NO first_name / last_name / email / phone — those live on
  //     `users` via agents_user_id_fkey (the only agents→users FK, so an OBJECT).
  //  2. `agents(...)` was UNHINTED, and `transactions` has THREE FKs to agents
  //     (agent_id, buyer_agent_id, seller_agent_id), so PostgREST could not pick
  //     one. It is now pinned to agent_id, the listing/deal agent.
  // The result was that the title company's entire deal pipeline rendered empty.
  // GATE FIRST, THEN THE SERVICE CLIENT (CLAUDE.md §4; wave 155, integrator — LIVE-VERIFIED 2026-11-20): the two SELECT
  // policies on transaction_title_escrow admit the deal's agents and broker / admin / tc seats, never a vendor seat, so on
  // the session client this read was successfully EMPTY for the very seat the gate admits. Pinned to the seat's own
  // assigned deals and its tenant below.
  const { data: titleEscrowRecords, error: recordsError } = await createServiceClient()
    .from("transaction_title_escrow")
    .select(`
      id,
      transaction_id,
      title_company:title_company_name,
      escrow_number,
      title_status,
      earnest_money_status,
      earnest_money_amount,
      title_issues,
      created_at,
      updated_at,
      transactions(
        id,
        property_address,
        status,
        close_date,
        closing_date:close_date,
        contract_date,
        purchase_price,
        buyer_contact_id,
        agent_id,
        agents:agent_id(
          id, phone_mobile, phone_office,
          users:user_id(first_name, last_name, email, phone)
        )
      )
    `)
    .in("transaction_id", own.ids.length > 0 ? own.ids : ["00000000-0000-0000-0000-000000000000"])
    .eq("brokerage_id", actor.brokerageId)
    .order("created_at", { ascending: false })

  // supabase-js RESOLVES a failed query, so `const { data }` alone reported a
  // rejected select as "this title company has no deals".
  if (recordsError) {
    throw new Error(`Could not load the title pipeline: ${recordsError.message}`)
  }

  // Flattened to the same agent shape the title detail page renders, so a row
  // carries agent identity in one predictable form across both surfaces.
  // title_issues through THE one title-issue parser (lib/title-portal/constants.ts — wave 159 round QZ, lane YA, OI-P10-2): the
  // column is TEXT (the deal page's editor writes free text, app/actions/transactions.ts), and this list counted it as an array
  // — "Payoff letter outstanding" read as 25 issues and an empty "[]" as 2. Each row now carries its OPEN issues as items.
  const records = (titleEscrowRecords ?? []).map((r: any) => {
    const issues = { title_issues: openTitleIssues(parseTitleIssues(r.title_issues)) }
    const tx = Array.isArray(r.transactions) ? r.transactions[0] : r.transactions
    if (!tx) return { ...r, ...issues }
    const a = tx.agents as Record<string, any> | null
    const u = (a?.users ?? null) as Record<string, any> | null
    return {
      ...r,
      ...issues,
      transactions: {
        ...tx,
        agents: a
          ? {
              id: a.id,
              first_name: u?.first_name ?? null,
              last_name: u?.last_name ?? null,
              email: u?.email ?? null,
              phone: a.phone_mobile ?? a.phone_office ?? u?.phone ?? null,
            }
          : null,
      },
    }
  })

  // Calculate dashboard stats
  // THE ONE VOCABULARY (§6): transactions.status has no "cancelled" — the hand-typed pair ["closed","cancelled"] counted
  // lost / funded / archived deals as active. Surfaced by check-vocabulary once this file stopped reading the dead
  // title_company_users table first (lane 155T3) and the comparison was attributed to `transactions`.
  const activeCount = records.filter((r) => {
    const tx = Array.isArray(r.transactions) ? r.transactions[0] : r.transactions
    return !(TRANSACTION_STATUSES_TERMINAL as readonly string[]).includes(tx?.status || "")
  }).length
  const pendingEarnestMoney = records.filter((r) => r.earnest_money_status === "pending").length
  const titleIssuesCount = records.filter((r) => (r.title_issues?.length || 0) > 0).length
  const readyToClose = records.filter(
    (r) => r.title_status === "closing_ready" || r.title_status === "clear"
  ).length

  // Get closing this week
  const today = new Date()
  const weekFromNow = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000)
  const closingThisWeek = records.filter((r) => {
    const tx = Array.isArray(r.transactions) ? r.transactions[0] : r.transactions
    const closeDate = tx?.close_date || tx?.closing_date
    if (!closeDate) return false
    const date = new Date(closeDate)
    return date >= today && date <= weekFromNow
  }).length

  return {
    titleUser,
    transactions: records,
    stats: {
      activeCount,
      pendingEarnestMoney,
      titleIssuesCount,
      readyToClose,
      closingThisWeek,
    },
  }
}

// ─── GET TITLE TRANSACTION DETAIL ────────────────────────────────────────────
export async function getTitleTransactionDetail(transactionId: string) {
  // Auth gate — the SESSION's title vendor seat, ASSIGNED to this transaction in its own tenant
  // (requireTitleVendorActor). TOMBSTONE (lane 155T3): the title_company_users profile read and the escrow-email
  // "assignment" check lived here; both are now the gate's (lib/kernel/portal-auth.ts requireTitleVendorActor).
  const actor = await requireTitleVendorActor(transactionId)

  const supabase = await createClient()

  // The deal's title / escrow record — read AFTER the gate admitted the deal, pinned to the actor's tenant. It may
  // not exist yet (the page renders "pending"); a refused read is not "no record".
  // Service client after the gate, for the reason stated in getTitleDashboard: no policy lets a vendor seat read this table.
  const { data: titleEscrow, error: escrowError } = await createServiceClient()
    .from("transaction_title_escrow")
    .select("*")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", actor.brokerageId)
    .maybeSingle()
  if (escrowError) throw new Error(`Could not read the title record: ${escrowError.message}`)

  // Fetch transaction with related data
  const { data: transaction, error: txnError } = await supabase
    .from("transactions")
    .select(`
      id,
      property_address,
      status,
      close_date,
      closing_date:close_date,
      contract_date,
      purchase_price,
      buyer_contact_id,
      seller_contact_id,
      agent_id,
      contacts:buyer_contact_id(id, first_name, last_name, email, phone)
    `)
    .eq("id", transactionId)
    .eq("brokerage_id", actor.brokerageId)
    .single()

  if (txnError || !transaction) {
    throw new Error("Transaction not found")
  }

  // TOMBSTONE (wave 159 round QZ, the m1585 review P1): the `agents:agent_id(…)` embed left the signed-in select above — once
  // m1585 takes the vendor seat's agents read away it answered null with no error and the card vanished. SURVIVOR:
  // lib/portal/deal-agent-card.ts readDealAgentCard, through the service client after requireTitleVendorActor.
  const agentCard = await readDealAgentCard(createServiceClient(), actor.brokerageId, (transaction as { agent_id?: string | null }).agent_id)

  // Fetch milestones (filtered to title-visible ones)
  const { data: milestones } = await supabase
    .from("transaction_milestones")
    .select("id, milestone_name, milestone_type, target_date, completed_date:completed_at, status")
    .eq("transaction_id", transactionId)
    .in("milestone_name", [...TITLE_VISIBLE_MILESTONES])
    .order("target_date", { ascending: true, nullsFirst: false })

  // Fetch documents uploaded by title
  const { data: documents } = await supabase
    .from("transaction_documents")
    .select("id, document_type:doc_type, file_name:doc_label, file_url:storage_url, created_at, uploaded_by")
    .eq("transaction_id", transactionId)
    .in("doc_type", [
      "title_commitment",
      "settlement_statement",
      "final_closing_disclosure",
      "wire_instructions",
      // Wave 142 (142C): the brokerage's approved + signed Commission Disbursement Authorization,
      // delivered INTO this portal (app/actions/cda-portal.ts sendCdaToTitleAction, method 'portal').
      "cda",
    ])
    .order("created_at", { ascending: false })

  // Fetch closing prep checklist
  const { data: closingPrep } = await supabase
    .from("transaction_closing_prep")
    .select("*")
    .eq("transaction_id", transactionId)
    .single()

  // Calculate days until close
  let daysUntilClose: number | null = null
  const closeDate = transaction.close_date
  if (closeDate) {
    const date = new Date(closeDate)
    const today = new Date()
    daysUntilClose = Math.ceil((date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  }

  // The shape the page already renders (app/portal/title/[transactionId]/page.tsx reads
  // transaction.agents.first_name / last_name / email / phone); readDealAgentCard flattens it.
  const transactionWithAgent = { ...(transaction as any), agents: agentCard }

  return {
    transaction: transactionWithAgent,
    titleCompany: { name: actor.companyName, email: actor.email },
    titleEscrow,
    milestones: milestones || [],
    documents: (documents || []).map((d: any) => ({ ...d, file_url: documentOpenHref(d.file_url) })), // wave 154 (154M): file_url aliases a stored docref:// reference
    closingPrep,
    daysUntilClose,
  }
}

// ─── UPLOAD TITLE DOCUMENT ───────────────────────────────────────────────────
export async function uploadTitleDocument(data: {
  transactionId: string
  documentType: "title_commitment" | "settlement_statement" | "final_closing_disclosure" | "wire_instructions"
  fileName: string
  fileUrl: string
}) {
  // Auth gate — wire_instructions especially are CRITICAL (wire fraud
  // vector). Previously any caller could upload a wire-instructions
  // document to any transaction in any tenant. The gate admits only the
  // SESSION's title vendor seat ASSIGNED to THIS transaction inside its own
  // tenant (vendor_assignments.brokerage_id = vendors.brokerage_id), so the
  // deal is proven in scope before any read or write below. (The escrow-email
  // match that stood here is the gate's now — lane 155T3.)
  const actor = await requireTitleVendorActor(data.transactionId)

  const supabase = await createClient()

  // Insert document with warning metadata for wire instructions
  const metadata = data.documentType === "wire_instructions"
    ? { sensitive: true, warning: "Wire instructions - verify before sharing" }
    : undefined

  const { data: document, error } = await supabase
    .from("transaction_documents")
    .insert({
      transaction_id: data.transactionId,
      brokerage_id: actor.brokerageId,
      doc_type: data.documentType,
      doc_label: data.fileName,
      storage_url: data.fileUrl,
      uploaded_by: actor.userId,
      uploaded_by_type: "title",
      metadata,
    })
    .select()
    .single()

  if (error) throw error

  // WAVE 157 (157J — conflict (d)): a NEWER statement after the CDA was approved holds every payout on the deal until a finance admin
  // or compliance re-confirms the CDA against it (lib/commission/cda-correction.ts). Tenant + deal come from the document row; the
  // service client runs only after the title vendor gate above. Read, never swallowed silently.
  if (data.documentType === "settlement_statement" || data.documentType === "final_closing_disclosure") {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { holdCdaForStatementDocument } = await import("@/lib/commission/cda-correction")
      const held = await holdCdaForStatementDocument(createServiceClient() as never, { documentId: (document as { id: string }).id, source: "title_portal_upload", actedBy: actor.userId })
      if (!held.ok) console.error(`[title-portal] the CDA re-verification hold for ${data.transactionId} did not run: ${held.error}`)
    } catch (e) { console.error("[title-portal] CDA re-verification hook threw:", e instanceof Error ? e.message : String(e)) }
  }

  // ── THE TITLE COMPANY SUPPLIES THE PRELIMINARY / FINAL STATEMENT (wave 142, lane 142C) ──
  // Owner: "the TITLE COMPANY supplies it … upload through the authorized title portal → notify
  // agent + TC immediately → attach to the transaction (document version + closing event)". The CDA
  // chain's beginning (app/actions/cda-portal.ts notifyAgentOfPreliminaryCdAction: the versioned
  // attach, the agent + TC bells, the task, the CD_RECEIVED fan-out) was reachable only from the
  // brokerage's own CDA screen; a statement uploaded HERE landed as a document nobody was told about.
  // Bridged in the SAME request, its result READ; a refusal is escalated to the brokerage's admins at
  // once (service client, after the gate) instead of waiting for someone to notice.
  let cdaBridge: { kind: "preliminary" | "final"; ok: boolean; cdaId?: string | null; version?: number; error?: string } | null = null
  if (data.documentType === "settlement_statement" || data.documentType === "final_closing_disclosure") {
    const kind: "preliminary" | "final" = data.documentType === "settlement_statement" ? "preliminary" : "final"
    try {
      if (kind === "preliminary") {
        const { notifyAgentOfPreliminaryCdAction } = await import("@/app/actions/cda-portal")
        const r = await notifyAgentOfPreliminaryCdAction({ transactionId: data.transactionId, documentId: document.id })
        cdaBridge = r.success ? { kind, ok: true, cdaId: r.cdaId, version: r.version } : { kind, ok: false, error: r.error }
      } else {
        cdaBridge = await attachFinalStatementFromTitle({ transactionId: data.transactionId, documentId: document.id, brokerageId: actor.brokerageId })
      }
    } catch (e) {
      cdaBridge = { kind, ok: false, error: e instanceof Error ? e.message : String(e) }
    }
    if (!cdaBridge.ok) {
      console.error(`[title-portal] ${kind} statement uploaded but NOT attached to the CDA chain for transaction ${data.transactionId}:`, cdaBridge.error)
      try {
        const { createServiceClient } = await import("@/lib/supabase/service")
        const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
        await notifyBrokerageAdmins(createServiceClient() as never, actor.brokerageId, {
          type: "title_statement_unattached",
          title: `A ${kind === "preliminary" ? "preliminary settlement statement" : "final closing disclosure"} from title needs attention`,
          body: `Title uploaded "${data.fileName}" but it could not be attached to the closing's CDA chain (${cdaBridge.error ?? "unknown"}). Open the transaction and attach it so the agent and TC can review it.`,
          entityType: "transaction",
          entityId: data.transactionId,
          priority: "high",
        })
      } catch (e) {
        console.error("[title-portal] admin escalation for an unattached statement failed:", e instanceof Error ? e.message : String(e))
      }
    }
  }

  // Revalidate inside function to avoid module-level server dependency
  const { revalidatePath } = await import("next/cache")
  revalidatePath(`/portal/title/${data.transactionId}`)
  return { ...(document as Record<string, unknown>), cda_bridge: cdaBridge }
}

/**
 * The FINAL closing disclosure from title: attached to the CDA (uploadFinalCdAction — the one writer of
 * final_cd_* and the 'cd_uploaded' finalization lock) when the brokerage runs a CDA; for a no-CDA
 * brokerage the finalization lock still fires on the transaction. Agent + TC are told at once either way.
 */
async function attachFinalStatementFromTitle(
  args: { transactionId: string; documentId: string; brokerageId: string },
): Promise<{ kind: "final"; ok: boolean; cdaId?: string | null; error?: string }> {
  // GATE FIRST, THEN THE SERVICE CLIENT (CLAUDE.md §4; wave 155, integrator — LIVE-VERIFIED 2026-11-20 against pg_policies).
  // The only caller is uploadTitleDocument, after requireTitleVendorActor(transactionId) proved the title vendor's seat is
  // assigned to THIS deal in THIS tenant. This helper used the caller's SESSION client, and a vendor seat is refused by policy
  // on every row it needs: closing_disclosure_agreement SELECT admits financial readers only, so the "is there a CDA?" read came
  // back successfully EMPTY and a CDA deal took the no-CDA branch; transactions UPDATE admits agents, so the finalization lock
  // matched nothing; notifications INSERT admits tenant staff, so the agent and the TC were never told. Each read and write
  // below is pinned to the proven deal and tenant. The CDA row itself is still stamped ONLY by uploadFinalCdAction (the one
  // writer of final_cd_*): on a CDA deal a title seat's attach is refused there and the caller escalates to the brokerage's
  // admins — the visible, human path — instead of this helper becoming a second writer.
  const supabase = createServiceClient()
  const { data: cda, error: cdaErr } = await supabase
    .from("closing_disclosure_agreement")
    .select("id")
    .eq("transaction_id", args.transactionId)
    .eq("brokerage_id", args.brokerageId)
    .maybeSingle()
  if (cdaErr) return { kind: "final", ok: false, error: `cda_read_refused:${cdaErr.message}` }
  if (cda?.id) {
    const { uploadFinalCdAction } = await import("@/app/actions/cda-portal")
    const r = await uploadFinalCdAction({ cdaId: cda.id as string, documentId: args.documentId })
    if (!r.success) return { kind: "final", ok: false, cdaId: cda.id as string, error: r.error }
  } else {
    try {
      const { finalizeTransactionCommission } = await import("@/lib/commission/finalization")
      await finalizeTransactionCommission(supabase, args.transactionId, "cd_uploaded")
    } catch { /* the finalization lock is best-effort; the document is on the transaction either way */ }
    // WAVE 152 (lane 152H for 152G): a no-CDA deal's final statement must also be READ — onto the documents rail through the ONE
    // documents writer (lib/documents/upload-document.ts uploadDocument fires the universal scanner), keyed by the source row so a
    // retry files it once. (A CDA deal's final takes uploadFinalCdAction, which does this in app/actions/cda-portal.ts.)
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { data: src, error: srcErr } = await svc.from("transaction_documents").select("id, transaction_id, doc_type, doc_label, storage_url").eq("id", args.documentId).eq("brokerage_id", args.brokerageId).maybeSingle()
      if (srcErr) console.error(`[title-portal] final statement ${args.documentId} unreadable for the documents rail: ${srcErr.message}`)
      const row = src as { id: string; transaction_id: string | null; doc_type: string | null; doc_label: string | null; storage_url: string | null } | null
      if (row?.storage_url) {
        const { data: prior, error: priorErr } = await svc.from("documents").select("id").eq("brokerage_id", args.brokerageId).eq("metadata->>transaction_document_id", row.id).limit(1)
        if (priorErr) console.error(`[title-portal] documents rail unreadable: ${priorErr.message}`)
        else if (!(prior ?? []).length) {
          const { uploadDocument } = await import("@/lib/documents/upload-document")
          const filed = await uploadDocument({ brokerageId: args.brokerageId, storageUrl: row.storage_url, fileName: row.doc_label ?? undefined, documentType: row.doc_type ?? "final_closing_disclosure", transactionId: row.transaction_id ?? args.transactionId, metadata: { transaction_document_id: row.id, rail_doc_type: row.doc_type, upload_source: "title_statement_bridge" } })
          if (!filed.success) console.error(`[title-portal] final statement not put on the documents rail (the close holds on it): ${filed.error}`)
        }
      }
    } catch (e) { console.error("[title-portal] documents-rail bridge threw (the close holds on the unread statement):", e instanceof Error ? e.message : String(e)) }
  }
  const { data: txn, error: txnErr } = await supabase
    .from("transactions")
    .select("agent_id, property_address")
    .eq("id", args.transactionId)
    .eq("brokerage_id", args.brokerageId)
    .maybeSingle()
  if (txnErr) console.error(`[title-portal] the deal could not be read for the final_cd_received bell: ${txnErr.message}`)
  const t = txn as { agent_id?: string | null; property_address?: string | null } | null
  const recipients = new Set<string>()
  if (t?.agent_id) {
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const agentUserId = await resolveUserIdForAgentRecord(supabase, t.agent_id)
    if (agentUserId) recipients.add(agentUserId)
  }
  // The deal's coordinator: transactions.coordinator_id FKs transaction_coordinators.id — it is NOT a users.id and was added
  // here as one, so the bell could never reach the coordinator. Crossed through the ONE coordinator crossing
  // (lib/auth/agent-work-oversight.ts resolveDealCoordinatorUserIds — tenant-pinned, ACTIVE rows only, the deal's column and its
  // transaction_assignments rows). A crossing that cannot be read rings nobody on its behalf and says so.
  const { resolveDealCoordinatorUserIds } = await import("@/lib/auth/agent-work-oversight")
  const dealCoordinators = await resolveDealCoordinatorUserIds(supabase, args.brokerageId, [args.transactionId])
  if (!dealCoordinators.ok) console.error(`[title-portal] the deal's coordinator could not be resolved — no coordinator bell for the final statement: ${dealCoordinators.error}`)
  else for (const coordinatorUserId of dealCoordinators.userIdsByDeal.get(args.transactionId) ?? []) recipients.add(coordinatorUserId)
  for (const userId of recipients) {
    const { error: bellErr } = await supabase.from("notifications").insert({
      user_id: userId,
      brokerage_id: args.brokerageId,
      type: "final_cd_received",
      title: "Final closing disclosure received from title",
      body: `Title uploaded the final closing disclosure${t?.property_address ? ` for ${t.property_address}` : ""}. Review it against the executed contract and the commission waterfall.`,
      entity_type: "transaction",
      entity_id: args.transactionId,
      priority: "high",
      channel: "in_app",
    })
    if (bellErr) console.error("[title-portal] final_cd_received bell refused:", bellErr.message)
  }
  return { kind: "final", ok: true, cdaId: (cda?.id as string | undefined) ?? null }
}

// ─── UPDATE TITLE STATUS ─────────────────────────────────────────────────────
export async function updateTitleStatus(data: {
  transactionId: string
  newStatus: TitleStatus
}): Promise<{ success: boolean; error?: string }> {
  let actor
  try {
    actor = await requireTitleVendorActor(data.transactionId)
  } catch (err) {
    if (err instanceof PortalAuthError) return { success: false, error: err.message }
    throw err
  }
  const titleUserEmail = actor.email ?? actor.companyName ?? "title"

  const supabase = await createClient()

  // Update title escrow status — the deal's record in the actor's tenant (the gate proved the assignment). A write that
  // matched NOTHING is not a success (CLAUDE.md §3): `.select()` it and count.
  // Service client after the gate (see getTitleDashboard): on the session client the update matched NOTHING for a vendor
  // seat (no policy admits it), so title could never move its own status and was told the deal "has no record".
  const { data: updatedRows, error } = await createServiceClient()
    .from("transaction_title_escrow")
    .update({
      title_status: data.newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("transaction_id", data.transactionId)
    .eq("brokerage_id", actor.brokerageId)
    .select("transaction_id")

  if (error) return { success: false, error: error.message }
  if ((updatedRows ?? []).length === 0) return { success: false, error: "This deal has no title / escrow record yet, so its title status could not be updated." }

  const brokerageId = actor.brokerageId

  // THE CLIENT'S OPEN QUESTIONS (wave 155, lane 155F2 — owner R10): title answered through ITS OWN seat (requireTitleVendorActor above),
  // so open portal questions on this deal are re-evaluated from the record — "did title come back clean?" closes once and the
  // client is answered once; a replay sends nothing. Gate first, then the service client. Non-blocking.
  try {
    const [{ reevaluateOpenQuestionsForDeal }, { createServiceClient }] = await Promise.all([import("@/lib/portal/question-answer-decision"), import("@/lib/supabase/service")])
    const r = await reevaluateOpenQuestionsForDeal(createServiceClient(), { brokerageId, transactionId: data.transactionId })
    if (r.errors.length > 0) console.error("[updateTitleStatus] open client questions not fully re-evaluated:", r.errors.join("; "))
  } catch (err) {
    console.error("[updateTitleStatus] open client questions not re-evaluated (non-blocking):", err instanceof Error ? err.message : err)
  }

  const eventName =
    data.newStatus === "closing_ready"
      ? KernelEvent.CLOSING_SCHEDULED
      : KernelEvent.JOURNEY_STAGE_UPDATED

  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    await emitTransactionEvent({
      event:       eventName,
      brokerageId,
      entityId:    data.transactionId,
      actorUserId: actor.userId,
      metadata: {
        actor_role:      "title",
        updated_by:      titleUserEmail,
        updated_by_type: "title",
        new_status:      data.newStatus,
        update_type:     "title_status",
      },
    })
  } catch (err) {
    console.error("[updateTitleStatus] fan-out failed (non-blocking)", err)
  }

  // If status is closing_ready or closed, mark the corresponding milestone
  // complete via the canonical helper so its fan-out + deadline mirror fires.
  if (data.newStatus === "closing_ready") {
    try {
      const { completeMilestone } = await import("@/lib/transactions/milestone-service")
      await completeMilestone({
        transactionId: data.transactionId,
        brokerageId,
        milestoneName: "closing_scheduled",
        completedBy:   actor.userId,
      })
    } catch (err) {
      console.error("[updateTitleStatus] closing_scheduled milestone failed", err)
    }
  } else if (data.newStatus === "closed") {
    try {
      const { completeMilestone } = await import("@/lib/transactions/milestone-service")
      await completeMilestone({
        transactionId: data.transactionId,
        brokerageId,
        milestoneName: "closed",
        completedBy:   actor.userId,
      })
    } catch (err) {
      console.error("[updateTitleStatus] closed milestone failed", err)
    }
  }

  // Revalidate inside function to avoid module-level server dependency
  const { revalidatePath } = await import("next/cache")
  revalidatePath(`/portal/title/${data.transactionId}`)
  return { success: true }
}

// ─── UPDATE CLOSING PREP ITEM ────────────────────────────────────────────────
export async function updateClosingPrepItem(data: {
  transactionId: string
  itemKey: string
  status: "pending" | "in_progress" | "completed"
  notes?: string
}): Promise<{ success: boolean; error?: string }> {
  // The gate now names the DEAL (lane 155T3): the old claimed-id gate checked only that the caller owned SOME title
  // profile and never that this transaction was theirs, so any title seat could edit any deal's closing checklist.
  let actor
  try {
    actor = await requireTitleVendorActor(data.transactionId)
  } catch (err) {
    if (err instanceof PortalAuthError) return { success: false, error: err.message }
    throw err
  }

  const supabase = await createClient()

  // Get current closing prep
  const { data: currentPrep } = await supabase
    .from("transaction_closing_prep")
    .select("*")
    .eq("transaction_id", data.transactionId)
    .single()

  // Build updated checklist
  const checklist = currentPrep?.checklist || {}
  checklist[data.itemKey] = {
    status: data.status,
    updated_at: new Date().toISOString(),
    updated_by: actor.email,
    notes: data.notes,
  }

  // Upsert closing prep record
  const { error } = await supabase
    .from("transaction_closing_prep")
    .upsert({
      transaction_id: data.transactionId,
      checklist,
      status: data.status === "completed" ? "ready" : "in_progress",
      updated_at: new Date().toISOString(),
    }, { onConflict: "transaction_id" })

  if (error) return { success: false, error: error.message }

  // Fan-out when an item moves to completed so the agent + buyer + seller +
  // lender portals see the closing-prep progress in real time.
  if (data.status === "completed") {
    try {
      const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
      await emitTransactionEvent({
        event:       KernelEvent.MILESTONE_COMPLETED,
        brokerageId: actor.brokerageId,
        entityId:    data.transactionId,
        actorUserId: actor.userId,
        metadata: {
          actor_role:      "title",
          milestone_name:  `closing_prep_${data.itemKey}`,
          item_key:        data.itemKey,
          updated_by:      actor.email,
          notes:           data.notes ?? null,
          update_type:     "closing_prep_item",
        },
      })
    } catch (err) {
      console.error("[updateClosingPrepItem] fan-out failed (non-blocking)", err)
    }
  }

  const { revalidatePath } = await import("next/cache")
  revalidatePath(`/portal/title/${data.transactionId}`)
  return { success: true }
}

// ─── SEND MESSAGE TO AGENT ───────────────────────────────────────────────────
export async function sendTitleMessageToAgent(data: {
  transactionId: string
  message: string
}) {
  // Auth gate — the SESSION's title vendor seat assigned to THIS deal in its own tenant (requireTitleVendorActor).
  const actor = await requireTitleVendorActor(data.transactionId)

  const supabase = await createClient()
  return ledgered(actor, { action: "transaction.title_message.send", subject: { type: "transaction", id: data.transactionId }, riskClass: "COMMUNICATION" }, async () => {

  // The gate proved the assignment; the deal itself is read pinned to the actor's tenant, and a refusal is read (§3).
  const { data: tx, error: txError } = await supabase
    .from("transactions")
    .select("id, brokerage_id, property_address, agent_id")
    .eq("id", data.transactionId)
    .eq("brokerage_id", actor.brokerageId)
    .maybeSingle()
  if (txError) throw new Error(`Could not read the deal: ${txError.message}`)
  if (!tx || tx.brokerage_id !== actor.brokerageId) {
    throw new Error("Forbidden: transaction not in your brokerage scope")
  }

  // TOMBSTONE (lane 155T3): the company name was read from title_company_users (0 rows, no writer); its survivor is
  // the title vendor row the gate resolved (lib/kernel/portal-auth.ts requireTitleVendorActor → vendors.name).
  const titleUser = { company_name: actor.companyName }

  // WAVE 155 (lane 155S2): THE RECIPIENT IS THE AGENT'S USER SEAT, delivered through the door this file already uses to
  // reach the agent (the final-CD bridge above: notifications, user_id resolved from agents.id by
  // lib/kernel/agent-identity.ts resolveUserIdForAgentRecord).
  //
  // This wrote `contact_id: tx.agent_id` into client_portal_messages. scripts/schema-fk-map.ts:
  //   client_portal_messages: { agent_id → agents, contact_id → contacts, transaction_id → transactions }
  // so an agents.id went into a CONTACTS column (CLAUDE.md §3, disjoint ids → 23503), and the table's own agent_id was
  // never written (NOT NULL, m086) — the insert could never succeed: every title note to the agent was lost. The deal's
  // client contact is not "the right id" either: client_portal_messages is the CLIENT's thread (the buyer / seller portal
  // home reads it by contact_id), so the title company's note to the agent would have been shown to the client. Nothing
  // is written to that table now; no contact id is invented.
  //
  // Service client AFTER the gate (requireTitleVendorActor above, and the deal proven inside the actor's tenant): a title
  // vendor seat's session client is not entitled to read the agents row it needs to address.
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
  const agentUserId = tx.agent_id ? await resolveUserIdForAgentRecord(svc as never, tx.agent_id) : null
  if (!agentUserId) throw new Error("This deal's agent has no user seat to receive the message")

  const body = `[TITLE/ESCROW] ${titleUser?.company_name || "Title Company"} re: ${tx.property_address || "Transaction"}:\n\n${data.message}`
  // The DURABLE record — what the title company told the agent on this deal — on the DEAL'S OWN TIMELINE: an `activities`
  // row carrying transaction_id, which app/transactions/[transactionId]/page.tsx reads and renders (agent_id → agents, the
  // right class for tx.agent_id; no contact — this is not a client thread). The bell below is the delivery; a dismissed bell
  // must not be the only trace of a partner's note on a deal.
  // (Wave 155, integrator: lane 155S2 first filed this in `communications` with agent_id — a column no screen or job reads,
  // so the "durable record" was a write with no reader. The deal timeline is where an agent looks for what happened on a deal.)
  const { error: logError } = await svc.from("activities").insert({
    brokerage_id: actor.brokerageId,
    agent_id: tx.agent_id,
    transaction_id: data.transactionId,
    entity_type: "transaction",
    entity_id: data.transactionId,
    activity_type: "title_message",
    title: `Title / escrow note — ${titleUser?.company_name || "title company"}`,
    description: data.message.slice(0, 2000),
    status: "completed",
    metadata: { type: "title_message", title_vendor_id: actor.vendorId, title_email: actor.email },
  })
  if (logError) throw logError

  const { error } = await svc.from("notifications").insert({
    user_id: agentUserId,
    brokerage_id: actor.brokerageId,
    type: "title_message",
    title: `Message from ${titleUser?.company_name || "the title company"}`,
    body,
    entity_type: "transaction",
    entity_id: data.transactionId,
    priority: "medium",
    channel: "in_app",
  })

  if (error) throw error

  const { revalidatePath } = await import("next/cache")
  revalidatePath(`/portal/title/${data.transactionId}`)
  return { success: true }
  })
}

// ─── BATCH MILESTONE ACTIONS ──────────────────────────────────────────────────
// Backs ExternalBatchActionsPanel on /title/dashboard (title/dashboard/page.tsx
// mounts it on titleBatchItems — title-visible transaction_milestones, one row
// per assigned deal). The panel's three buttons are real title-order lifecycle
// stages, not a bespoke batch primitive: each one calls the SAME
// updateTitleStatus this file already exports and gates (kernel fan-out +
// milestone completion included), once per DISTINCT transaction behind the
// selected items — never a second status writer.
//
// No id is threaded in from the page: the actor is the SESSION's title vendor
// seat, and updateTitleStatus's requireTitleVendorActor(transactionId) re-gates
// every distinct deal behind the selection — a deal the seat is not assigned to
// is refused there, by name, and counted as not done. (TOMBSTONE, lane 155T3:
// this resolved title_company_users rows per transaction — 0 rows, no writer.)
async function batchSetTitleTransactionStatus(
  milestoneIds: string[],
  newStatus: TitleStatus,
): Promise<{ success: boolean; count: number; error?: string }> {
  if (!milestoneIds?.length) return { success: true, count: 0 }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, count: 0, error: "Not authenticated" }

  const { data: rows, error: readError } = await supabase
    .from("transaction_milestones")
    .select("transaction_id")
    .in("id", milestoneIds)
  if (readError) return { success: false, count: 0, error: readError.message }

  const transactionIds = [...new Set((rows ?? []).map((r) => r.transaction_id).filter((x): x is string => !!x))]
  if (transactionIds.length === 0) return { success: true, count: 0 }

  let count = 0
  let lastError: string | undefined
  for (const transactionId of transactionIds) {
    const result = await updateTitleStatus({
      transactionId,
      newStatus,
    })
    if (result.success) count++
    else lastError = result.error
  }

  if (count === 0) {
    return { success: false, count: 0, error: lastError ?? "Not assigned to any of the selected transactions" }
  }
  return { success: true, count, error: count < transactionIds.length ? lastError : undefined }
}

/** "Confirm Orders" — the title company acknowledges the selected orders. */
export async function batchConfirmTitleMilestones(
  milestoneIds: string[],
): Promise<{ success: boolean; count: number; error?: string }> {
  return batchSetTitleTransactionStatus(milestoneIds, "commitment_issued")
}

/** "Send to Settlement" — moves the underlying deal(s) to closing-ready. */
export async function batchSendTitleMilestonesToSettlement(
  milestoneIds: string[],
): Promise<{ success: boolean; count: number; error?: string }> {
  return batchSetTitleTransactionStatus(milestoneIds, "closing_ready")
}

/**
 * "Mark Closed" — ExternalBatchActionsPanel's generic onBatchUpdate, which
 * the panel today only ever calls with the item-status word "completed" (its
 * own pending/ready/completed vocabulary, not TitleStatus). Mapped onto the
 * one TitleStatus value that means the same thing rather than growing a
 * second status vocabulary (§6); any TitleStatus value passed through
 * verbatim otherwise.
 */
export async function batchUpdateTitleMilestoneStatus(
  milestoneIds: string[],
  newStatus: string,
): Promise<{ success: boolean; count: number; error?: string }> {
  const TITLE_STATUSES: readonly string[] = ["title_search", "commitment_issued", "closing_ready", "closed"]
  const mapped: TitleStatus = newStatus === "completed"
    ? "closed"
    : (TITLE_STATUSES.includes(newStatus) ? (newStatus as TitleStatus) : "closed")
  return batchSetTitleTransactionStatus(milestoneIds, mapped)
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
