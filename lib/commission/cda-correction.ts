// lib/commission/cda-correction.ts — THE CDA CORRECTION PATH (wave 145, lane 145C; owner ruling 8, 2026-10-27).
//
// Owner, verbatim: "There can be executed addendums after the transaction has been created which can change a term/price etc."
// → new executed addendum · effective date · modified terms · affected financial obligations · revised authoritative contract
// terms · broker/TC notification · compliance re-review · settlement reconciliation · CDA CORRECTION.
//
// SURVIVOR (CLAUDE.md §1): the CDA workflow of app/actions/cda-portal.ts — closing_disclosure_agreement (status, revision_number,
// changes_requested_*, agent sign-off) + its audit log closing_disclosure_agreement_revisions (every state change of a money
// instruction). Its only send-back door, requestCdaChangesAction, works from 'submitted' only and is a compliance officer's
// review act; nothing could re-open an APPROVED (broker-signed, possibly delivered to title) CDA when the contract it
// authorises changed — the CDA kept instructing title to disburse on superseded terms. This is that path, on the same rows and
// the same vocabulary (status 'changes_requested', revision action 'changes_requested' — the live CHECKs, no new member):
//   · submitted | approved      → re-opened: changes_requested, agent sign-off cleared, revision +1, the reason names the
//                                  executed change; an approved CDA already sent to title is flagged "re-send the corrected CDA —
//                                  the earlier instruction is superseded" (sent_to_title_* is kept as the record of what went);
//   · pending | drafting | changes_requested | awaiting_preliminary_cd → nothing to re-open: the agent is told the draft must
//                                  reflect the change;
//   · closed (closed_at set)    → NOT re-opened: money may have moved; a finance admin corrects through the ledger correction
//                                  path (lib/kernel/financial.ts correctCommissionDistribution), told by name;
//   · cancelled | rejected      → nothing.
// The signed CDA PDF and every earlier revision row are never edited. Ledgered (LAW 5); notifications to the agent and the
// brokerage's admins.

type Db = { from: (t: string) => any }

export const CDA_REOPENABLE_STATUSES = ["submitted", "approved"] as const
const CDA_DRAFT_STATUSES = new Set(["pending", "drafting", "changes_requested", "awaiting_preliminary_cd"])

export type CdaCorrectionOutcome = "reopened" | "draft_notified" | "closed_needs_ledger_correction" | "no_cda" | "nothing_to_correct"

export interface CdaCorrectionResult {
  outcome: CdaCorrectionOutcome
  cdaId: string | null
  /** The CDA had already been delivered to the closing agent — the corrected one must be re-sent. */
  resendToTitle: boolean
  detail: string
}

/**
 * Re-open the deal's CDA for correction after an executed change (or a human's correction request). `actedBy` is the users.id
 * the revision row records (the person who recorded the executed change, or requested the correction). Tenant-pinned; every
 * read's error is read; the status move is compare-and-swap on the status it was read in and COUNTED.
 */
export async function reopenCdaForCorrection(
  db: Db,
  input: { brokerageId: string; transactionId: string; reason: string; actedBy: string; source: "contract_addendum" | "manual" },
): Promise<{ ok: true; result: CdaCorrectionResult } | { ok: false; error: string }> {
  if (!input.brokerageId) return { ok: false, error: "no_tenant" }
  const reason = String(input.reason ?? "").trim()
  if (reason.length < 5) return { ok: false, error: "reason_required: say what changed and where the executed evidence is" }
  const { data, error } = await db
    .from("closing_disclosure_agreement")
    .select("id, status, revision_number, agent_id, sent_to_title_at, closed_at, transaction_id")
    .eq("brokerage_id", input.brokerageId)
    .eq("transaction_id", input.transactionId)
    .order("updated_at", { ascending: false })
    .limit(1)
  if (error) return { ok: false, error: `cda_read_refused: ${error.message}` }
  const cda = ((data ?? [])[0] ?? null) as { id: string; status: string; revision_number: number | null; agent_id: string | null; sent_to_title_at: string | null; closed_at: string | null } | null
  if (!cda) return { ok: true, result: { outcome: "no_cda", cdaId: null, resendToTitle: false, detail: "no CDA exists for this transaction yet — the CDA will be drafted on the governing terms" } }

  const notify = async (title: string, body: string) => {
    try {
      if (cda.agent_id) {
        const { data: ag } = await db.from("agents").select("user_id").eq("id", cda.agent_id).eq("brokerage_id", input.brokerageId).maybeSingle()
        const uid = (ag as { user_id?: string | null } | null)?.user_id
        if (uid) {
          const { error: nErr } = await db.from("notifications").insert({ user_id: uid, brokerage_id: input.brokerageId, type: "cda_correction_required", title: title.slice(0, 200), body: body.slice(0, 480), entity_type: "transaction", entity_id: input.transactionId, priority: "high", channel: "in_app", is_read: false })
          if (nErr) console.error("[cda-correction] agent notice not written:", nErr.message)
        }
      }
      const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
      await notifyBrokerageAdmins(db as never, input.brokerageId, { type: "cda_correction_required", title, body, entityType: "transaction", entityId: input.transactionId, priority: "high" })
    } catch (e) {
      console.error("[cda-correction] notice failed:", e instanceof Error ? e.message : String(e))
    }
  }

  if (cda.closed_at) {
    const detail = `the CDA file is closed (${cda.closed_at.slice(0, 10)}) — it is not re-opened; a finance admin corrects the posted commission through the ledger correction path. ${reason}`
    await notify("Executed change after the CDA closed — ledger correction needed", detail)
    return { ok: true, result: { outcome: "closed_needs_ledger_correction", cdaId: cda.id, resendToTitle: false, detail } }
  }
  if (CDA_DRAFT_STATUSES.has(cda.status)) {
    const detail = `the CDA is still a draft (${cda.status}) — it must reflect the change before it is submitted. ${reason}`
    await notify("Update the CDA draft for an executed change", detail)
    return { ok: true, result: { outcome: "draft_notified", cdaId: cda.id, resendToTitle: false, detail } }
  }
  if (!(CDA_REOPENABLE_STATUSES as readonly string[]).includes(cda.status)) {
    return { ok: true, result: { outcome: "nothing_to_correct", cdaId: cda.id, resendToTitle: false, detail: `the CDA is ${cda.status} — nothing to correct` } }
  }

  const resendToTitle = !!cda.sent_to_title_at
  const now = new Date().toISOString()
  const nextRevision = (cda.revision_number ?? 1) + 1
  const notes = `${input.source === "contract_addendum" ? "Executed contract change" : "Correction requested"}: ${reason}${resendToTitle ? " — the CDA already delivered to the closing agent is superseded; the corrected CDA must be re-sent." : ""}`
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  let moved = false
  const res = await withActionLedger<{ ok: boolean; error?: string }>(
    {
      brokerageId: input.brokerageId,
      action: "finance.cda.correction_reopened",
      actor: { type: "user", userId: input.actedBy, agentId: null },
      subject: { type: "closing_disclosure_agreement", id: cda.id, ref: input.transactionId },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: notes.slice(0, 500),
      riskClass: "FINANCIAL",
      systemSource: "cda_correction",
      detail: { cda_id: cda.id, from_status: cda.status, revision_from: cda.revision_number, revision_to: nextRevision, resend_to_title: resendToTitle, source: input.source },
    },
    async () => {
      const { data: upd, error: uErr } = await db
        .from("closing_disclosure_agreement")
        .update({
          status: "changes_requested", changes_requested_at: now, changes_requested_by: input.actedBy, changes_requested_notes: notes.slice(0, 2000),
          agent_signed_off_at: null, agent_signed_off_by: null, revision_number: nextRevision, updated_at: now,
        })
        .eq("id", cda.id)
        .eq("brokerage_id", input.brokerageId)
        .eq("status", cda.status)
        .select("id")
      if (uErr) return { ok: false, error: `cda_reopen_refused: ${uErr.message}` }
      if (((upd ?? []) as unknown[]).length !== 1) return { ok: false, error: "cda_changed: the CDA moved under you — re-read it" }
      moved = true
      const { error: rErr } = await db.from("closing_disclosure_agreement_revisions").insert({
        cda_id: cda.id, revision_number: cda.revision_number ?? 1, status_at_snapshot: "changes_requested", action: "changes_requested",
        notes: input.source === "contract_addendum" ? "re-opened for an executed contract change" : "re-opened for correction", changes_requested_notes: notes.slice(0, 2000), acted_by: input.actedBy,
      })
      if (rErr) console.error("[cda-correction] revision audit row NOT written:", rErr.message)
      return { ok: true }
    },
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: "recorded" } : { status: "failed", outcome: "refused", error: r.error ?? null }),
      replay: (claim) => ({ ok: false, error: `already ${claim.kind === "in_flight" ? "in flight" : "recorded"}` }),
    },
    { client: db as never },
  )
  if (!res.ok || !moved) return { ok: false, error: res.error ?? "cda_not_reopened" }
  await notify(resendToTitle ? "Corrected CDA required — re-send to the closing agent" : "CDA re-opened for correction", notes)
  return { ok: true, result: { outcome: "reopened", cdaId: cda.id, resendToTitle, detail: notes } }
}

// ─── WAVE 157 (lane 157J — conflict (d)): A NEWER SETTLEMENT STATEMENT AFTER THE CDA WAS APPROVED ──────────────────────────────
// The directive: a closing attorney / title updates the settlement document after a payout is queued → the payout is RE-CHECKED
// against the changed document before any money state moves. Never an automatic rewrite of money. The statement the CDA was approved
// against is the one on its own row (final_cd_document_id, else preliminary_cd_document_id); every upload is a NEW document row, so a
// different document id IS a new version. When one arrives for an APPROVED, not-closed CDA, the CDA is MARKED as needing
// re-verification (closing_disclosure_agreement.field_values.statement_reverification — no new column), which the payout release gate
// (lib/kernel/financial.ts payoutReleaseGate, behind every payout door and the settlement ledger's brokerage legs) reads as a HOLD;
// ONE task on the deal goes to the people who can re-confirm (finance admins / compliance), and they are told. Re-confirmation against
// the new document (reconfirmCdaAgainstStatement) clears the marker once. Idempotent per CDA + document (a replayed upload / webhook
// holds once); the tenant and the deal come from the document row's own columns, never from a caller.

/** The settlement-statement family (one artifact, several spellings — read as ONE family, CLAUDE.md §6).
 *  WAVE 158 (158F, W157 §9 #16) TOMBSTONE: a local list of four spellings stood here (it lacked `final_settlement_statement`).
 *  SURVIVOR: lib/transactions/cda-closing-policy.ts CLOSING_STATEMENT_DOC_TYPES, the one vocabulary, read lazily in
 *  holdCdaForChangedStatement (this module keeps no static imports). */
export const CDA_REVERIFICATION_TASK_CATEGORY = "cda_statement_reverification"

export type StatementHoldOutcome = "held" | "already_held" | "not_a_statement" | "no_approved_cda" | "same_document" | "cda_closed"

async function holdCdaForChangedStatement(
  db: Db,
  input: { brokerageId: string; transactionId: string; documentId: string; docType: string | null; source: string; actedBy: string | null },
): Promise<{ ok: true; outcome: StatementHoldOutcome; cdaId: string | null; taskId?: string | null } | { ok: false; error: string }> {
  if (!input.brokerageId || !input.transactionId || !input.documentId) return { ok: false, error: "statement_hold_unaddressed: tenant, deal and document are required" }
  const { CLOSING_STATEMENT_DOC_TYPES } = await import("@/lib/transactions/cda-closing-policy")
  if (!(CLOSING_STATEMENT_DOC_TYPES as readonly string[]).includes(String(input.docType ?? ""))) return { ok: true, outcome: "not_a_statement", cdaId: null }
  const { data, error } = await db.from("closing_disclosure_agreement")
    .select("id, status, closed_at, field_values, final_cd_document_id, preliminary_cd_document_id, revision_number")
    .eq("brokerage_id", input.brokerageId).eq("transaction_id", input.transactionId).order("updated_at", { ascending: false }).limit(1)
  if (error) return { ok: false, error: `cda_read_refused: ${error.message}` }
  const cda = ((data ?? [])[0] ?? null) as { id: string; status: string; closed_at: string | null; field_values: Record<string, unknown> | null; final_cd_document_id: string | null; preliminary_cd_document_id: string | null; revision_number: number | null } | null
  if (!cda || cda.status !== "approved") return { ok: true, outcome: "no_approved_cda", cdaId: cda?.id ?? null }
  if (cda.closed_at) return { ok: true, outcome: "cda_closed", cdaId: cda.id }
  const approvedAgainst = cda.final_cd_document_id ?? cda.preliminary_cd_document_id ?? null
  if (approvedAgainst && approvedAgainst === input.documentId) return { ok: true, outcome: "same_document", cdaId: cda.id }
  const fv = (cda.field_values && typeof cda.field_values === "object" ? cda.field_values : {}) as Record<string, unknown>
  const open = fv.statement_reverification as { required?: boolean; document_id?: string } | undefined
  if (open?.required === true && open.document_id === input.documentId) return { ok: true, outcome: "already_held", cdaId: cda.id }
  const now = new Date().toISOString()
  const marker = { required: true, document_id: input.documentId, doc_type: input.docType, approved_against_document_id: approvedAgainst, revision_number: cda.revision_number ?? 1, recorded_at: now, source: input.source.slice(0, 80), recorded_by: input.actedBy }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  let taskId: string | null = null
  const res = await withActionLedger<{ ok: boolean; error?: string }>(
    {
      brokerageId: input.brokerageId, action: "finance.cda.statement_reverification_required",
      actor: { type: "manager", managerKey: "finance_manager" }, subject: { type: "closing_disclosure_agreement", id: cda.id, ref: input.transactionId },
      reasonCode: "TRANSACTION_MILESTONE", reasonDetail: `a newer settlement statement (${input.docType}, document ${input.documentId}) arrived after the CDA was approved against ${approvedAgainst ?? "no recorded statement"} — payout held until re-confirmed`.slice(0, 500),
      riskClass: "FINANCIAL", systemSource: "cda_statement_change", idempotencyKey: `cda.statement_reverify:${cda.id}:${input.documentId}`,
      dependencies: [{ type: "closing_disclosure_agreement", id: cda.id, version: cda.revision_number ?? 1 }, { type: "settlement_statement", id: input.documentId, version: null }],
      detail: { cda_id: cda.id, document_id: input.documentId, doc_type: input.docType, approved_against_document_id: approvedAgainst, source: input.source },
    },
    async () => {
      const { data: upd, error: uErr } = await db.from("closing_disclosure_agreement").update({ field_values: { ...fv, statement_reverification: marker }, updated_at: now })
        .eq("id", cda.id).eq("brokerage_id", input.brokerageId).eq("status", "approved").select("id")
      if (uErr) return { ok: false, error: `cda_hold_refused: ${uErr.message}` }
      if (((upd ?? []) as unknown[]).length !== 1) return { ok: false, error: "cda_changed: the CDA moved under the hold — re-read it" }
      // ONE open task on the deal for the people who can re-confirm.
      const { data: have, error: hErr } = await db.from("transaction_tasks").select("id").eq("brokerage_id", input.brokerageId).eq("transaction_id", input.transactionId)
        .eq("category", CDA_REVERIFICATION_TASK_CATEGORY).in("status", ["pending", "in_progress"]).limit(1)
      if (hErr) return { ok: false, error: `task_read_refused: ${hErr.message}` }
      taskId = ((have ?? []) as Array<{ id: string }>)[0]?.id ?? null
      if (!taskId) {
        const { data: ins, error: tErr } = await db.from("transaction_tasks").insert({
          transaction_id: input.transactionId, brokerage_id: input.brokerageId, category: CDA_REVERIFICATION_TASK_CATEGORY, status: "pending", priority: "high", ai_generated: false,
          title: "Re-confirm the CDA against the new settlement statement",
          description: `A newer settlement statement arrived after the CDA was approved. Every payout on this deal is held until a finance admin or compliance compares the CDA with the new statement (document ${input.documentId}) and re-confirms it — or corrects it. Nothing was paid on the old numbers.`,
        }).select("id")
        if (tErr) return { ok: false, error: `task_not_written: ${tErr.message}` }
        taskId = ((ins ?? []) as Array<{ id: string }>)[0]?.id ?? null
      }
      return { ok: true }
    },
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: "payout_held_for_reverification" } : { status: "failed", outcome: "refused", error: r.error ?? null }),
      replay: (c) => (c.kind === "replay" ? { ok: true } : { ok: false, error: c.kind === "refused" ? `the hold could not be recorded (${c.error})` : `hold_${c.kind}` }),
    },
    { client: db as never },
  )
  if (!res.ok) return { ok: false, error: res.error ?? "cda_hold_refused" }
  try {
    const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
    await notifyBrokerageAdmins(db as never, input.brokerageId, { type: "cda_statement_reverification", title: "A new settlement statement holds this deal's payout", body: "A newer settlement statement arrived after the CDA was approved. Re-confirm the CDA against it (or correct the CDA) — payouts on this deal are held until you do.", entityType: "transaction", entityId: input.transactionId, priority: "high" })
  } catch (e) { console.error("[cda-correction] re-verification notice failed:", (e as Error)?.message ?? String(e)) }
  return { ok: true, outcome: "held", cdaId: cda.id, taskId }
}

/**
 * THE DOCUMENT HOOK: every door that files a settlement document on a deal (the title portal upload, the CDA desk's final-statement
 * attach) calls this with the document ROW's id. The tenant, the deal and the document type are read from that row — never from the
 * caller — so another tenant's upload can only ever reach that tenant's own CDA, and an unrelated document type holds nothing.
 */
export async function holdCdaForStatementDocument(
  db: Db,
  input: {
    documentId: string; source: string; actedBy: string | null
    /** WAVE 159 (lane 159A0b, §7.1 item 2 — cross-tenant payout hold). A door that takes the document id from a REQUEST names
     *  the session tenant (and the deal its desk admitted) here, and the document is read only inside them. Without it, the CDA
     *  desk's final-statement attach (app/actions/cda-portal.ts uploadFinalCdAction) passed a body `documentId` that this read
     *  by id alone — an admitted desk on its own deal could name ANOTHER tenant's settlement document and hold that tenant's
     *  payouts (and file a re-verification task and notice into its books). A document outside the scope holds nothing. */
    scope?: { brokerageId: string; transactionId?: string | null }
  },
): Promise<{ ok: true; outcome: StatementHoldOutcome | "no_document"; cdaId: string | null } | { ok: false; error: string }> {
  if (input.scope && !input.scope.brokerageId) return { ok: false, error: "no_session_tenant" }
  let q = db.from("transaction_documents").select("id, brokerage_id, transaction_id, doc_type").eq("id", input.documentId)
  if (input.scope) {
    q = q.eq("brokerage_id", input.scope.brokerageId)
    if (input.scope.transactionId) q = q.eq("transaction_id", input.scope.transactionId)
  }
  const { data, error } = await q.maybeSingle()
  if (error) return { ok: false, error: `document_read_refused: ${error.message}` }
  const d = data as { id: string; brokerage_id: string | null; transaction_id: string | null; doc_type: string | null } | null
  if (!d?.brokerage_id || !d.transaction_id) return { ok: true, outcome: "no_document", cdaId: null }
  return holdCdaForChangedStatement(db, { brokerageId: d.brokerage_id, transactionId: d.transaction_id, documentId: d.id, docType: d.doc_type, source: input.source, actedBy: input.actedBy })
}

/**
 * A finance admin or compliance RE-CONFIRMS the CDA against the new statement: the marker clears once (the payout gate releases), the
 * task completes, the decision is ledgered. The actor's authority is read from their seat in THIS tenant (never from a body).
 */
export async function reconfirmCdaAgainstStatement(
  db: Db,
  input: { brokerageId: string; transactionId: string; documentId: string; actorUserId: string; note?: string | null },
): Promise<{ ok: true; released: boolean } | { ok: false; error: string }> {
  const { data: seat, error: sErr } = await db.from("users").select("user_type").eq("id", input.actorUserId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (sErr) return { ok: false, error: `seat_read_refused: ${sErr.message}` }
  const ut = String((seat as { user_type?: string | null } | null)?.user_type ?? "")
  const { BROKERAGE_FINANCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (!seat || !(BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(ut) || ut === "compliance_officer")) return { ok: false, error: "forbidden: only the brokerage's finance admins or compliance re-confirm a CDA against a new statement" }
  const { data, error } = await db.from("closing_disclosure_agreement").select("id, status, field_values").eq("brokerage_id", input.brokerageId).eq("transaction_id", input.transactionId).order("updated_at", { ascending: false }).limit(1)
  if (error) return { ok: false, error: `cda_read_refused: ${error.message}` }
  const cda = ((data ?? [])[0] ?? null) as { id: string; status: string; field_values: Record<string, unknown> | null } | null
  if (!cda) return { ok: false, error: "not_found: no CDA on this deal in your workspace" }
  const fv = (cda.field_values && typeof cda.field_values === "object" ? cda.field_values : {}) as Record<string, unknown>
  const open = fv.statement_reverification as { required?: boolean; document_id?: string } | undefined
  if (!open?.required) return { ok: true, released: false }
  if (open.document_id !== input.documentId) return { ok: false, error: "stale_document: a newer statement is the one to re-confirm against — open the latest" }
  const now = new Date().toISOString()
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const res = await withActionLedger<{ ok: boolean; error?: string }>(
    {
      brokerageId: input.brokerageId, action: "finance.cda.statement_reconfirmed", actor: { type: "user", userId: input.actorUserId },
      subject: { type: "closing_disclosure_agreement", id: cda.id, ref: input.transactionId }, reasonCode: "HUMAN_REQUESTED", riskClass: "FINANCIAL",
      reasonDetail: `CDA re-confirmed against settlement statement ${input.documentId}${input.note ? `: ${input.note}` : ""}`.slice(0, 500),
      systemSource: "cda_statement_change", idempotencyKey: `cda.statement_reconfirm:${cda.id}:${input.documentId}`,
      detail: { cda_id: cda.id, document_id: input.documentId, role: ut },
    },
    async () => {
      const { data: upd, error: uErr } = await db.from("closing_disclosure_agreement").update({ field_values: { ...fv, statement_reverification: { ...open, required: false, confirmed_by: input.actorUserId, confirmed_at: now } }, updated_at: now })
        .eq("id", cda.id).eq("brokerage_id", input.brokerageId).select("id")
      if (uErr) return { ok: false, error: `reconfirm_refused: ${uErr.message}` }
      if (((upd ?? []) as unknown[]).length !== 1) return { ok: false, error: "cda_changed: re-read it" }
      const { error: tErr } = await db.from("transaction_tasks").update({ status: "completed", completed_at: now }).eq("brokerage_id", input.brokerageId).eq("transaction_id", input.transactionId)
        .eq("category", CDA_REVERIFICATION_TASK_CATEGORY).in("status", ["pending", "in_progress"]).select("id")
      if (tErr) console.error("[cda-correction] re-verification task not closed:", tErr.message)
      return { ok: true }
    },
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: "cda_reconfirmed" } : { status: "failed", outcome: "refused", error: r.error ?? null }),
      replay: (c) => (c.kind === "replay" ? { ok: true } : { ok: false, error: `reconfirm_${c.kind}` }),
    },
    { client: db as never },
  )
  return res.ok ? { ok: true, released: true } : { ok: false, error: res.error ?? "reconfirm_refused" }
}
