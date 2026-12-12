"use server"

/**
 * Buyer Broker Agreement (BBA) lifecycle — NAR 2024 settlement compliance.
 *
 * Lifecycle:
 *   draft → pending_signature → active → (expired | cancelled | superseded)
 *
 * Actions:
 *   createBBADraftAction:        agent or admin drafts terms
 *   updateBBADraftAction:        edits while still in draft
 *   sendBBAForSignatureAction:   draft → pending_signature (DocuSign/Dotloop integration hook)
 *   clickThroughSignBBAAction:   buyer self-signs via portal (most common modern flow)
 *   recordWetSignatureAction:    uploaded paper signature
 *   cancelBBAAction:             withdraw before signing
 *   listAgentBBAsAction:         agent dashboard view
 *   getBBAForBuyerAction:        contact detail page
 *
 * Every state transition writes to activities for audit (NAR records audit
 * for 7 years per state RE commission rules).
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { resolveESignProviderForActor } from "@/lib/integrations/resolve-esign-provider"
import { decideBuyerAgreementCancelAuthority, recordBuyerAgreementCancelRequest, readOpenBuyerAgreementCancelRequest, closeBuyerAgreementCancelRequests } from "@/lib/buyer-broker/gate"

// SCOPE LADDER (kept inline — admits agent/team_lead): 'superadmin' removed —
// dead as users.user_type (0 live rows); broker_owner added — storable seat
// that owns the brokerage.
const AGENT_ROLES = new Set(["broker","broker_owner","broker_admin","admin","team_lead","agent"])

async function requireAgentInBrokerage(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string; agentId: string | null }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }

  const { data: profile } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!profile?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!AGENT_ROLES.has(profile.user_type ?? "")) return { ok: false, error: "Forbidden" }

  // Resolve agent_id (agents.user_id = users.id) — NOT every user has an agent
  // record (admins, brokers don't). For BBA creation we DO need an agent_id
  // because the buyer is being represented BY an agent, not the brokerage entity.
  const { data: agent } = await supabase
    .from("agents")
    .select("id")
    .eq("user_id", user.id)
    .eq("brokerage_id", profile.brokerage_id)
    .maybeSingle()

  return {
    ok: true,
    userId: user.id,
    brokerageId: profile.brokerage_id,
    userType: profile.user_type,
    agentId: agent?.id ?? null,
  }
}

/** WAVE 159 (lane 159A1 — reach audit §7.2, rows 37–42): THE AGREEMENT'S AGENT, JUDGED BY THE ONE REACH RULE. The seat roster
 *  above admits every agent, team lead and office broker of the tenant, and the doors below then pinned only the tenant: any of
 *  them drafted an agreement in a colleague's name, sent it for signature, recorded it signed and read its commission terms by
 *  id — an office broker another office's, a team lead another team's. The agreement's own agent always passes; anyone else is
 *  asked lib/auth/agent-work-oversight.ts assertOverseesAgentWork with the agreement's agents.id (an id that does not resolve
 *  inside the session tenant refuses every seat). Every read's error is read inside it — a blind read refuses (fail closed). */
async function bbaAgentReach(
  svc: ReturnType<typeof createServiceClient>,
  auth: { userId: string; brokerageId: string; userType: string; agentId: string | null },
  agentId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (agentId && auth.agentId && agentId === auth.agentId) return { ok: true }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOverseesAgentWork(svc, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType }, { agentId }, "buyer's agreement")
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** WAVE 159 (lane 159F2 — R2A-07; owner: "an agent (tied to their user id) needs full rights over their contacts" and none over
 *  another agent's; leads belong to the brokerage). THE BUYER AN AGREEMENT REPRESENTS: a contact the SESSION may WRITE (the ONE
 *  contact reach, lib/auth/agent-work-oversight's sibling lib/auth/contact-access.ts assertCanActOnContact, intent "write" — own,
 *  led team, office scope, an assigned coordinator), never on the compliance officer's review basis (a representation agreement is
 *  a party act), AND whose own agent (contacts.agent_id) IS the agreement's agent — so no seat drafts one agent's agreement on
 *  another agent's client, and a brokerage lead with no agent is refused until it is qualified to an agent. Fail closed; plain
 *  words. Not exported (a "use server" file's exports are public endpoints). */
async function bbaBuyerReach(buyerContactId: string, agreementAgentId: string | null, brokerageId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!buyerContactId) return { ok: false, error: "Choose the buyer this agreement represents." }
  const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
  const c = await assertCanActOnContact(buyerContactId, { intent: "write" })
  if (!c.ok) return { ok: false, error: `You can't prepare a representation agreement for this buyer: ${c.error.replace(/^Forbidden — /, "")}. Their own agent, that agent's team lead or the office's broker can.` }
  if (c.basis === "compliance_review") return { ok: false, error: "A compliance officer reviews representation agreements but does not prepare or send them — the buyer's agent or their broker does." }
  if (c.contact.brokerage_id !== brokerageId) return { ok: false, error: "Buyer belongs to another brokerage" }
  if (!c.contact.agent_id) return { ok: false, error: "This buyer is a brokerage lead with no agent yet — a representation agreement is prepared once the lead is assigned to an agent." }
  if (!agreementAgentId || c.contact.agent_id !== agreementAgentId) return { ok: false, error: "This buyer is another agent's client — a representation agreement is prepared in the name of the buyer's own agent." }
  return { ok: true }
}

/** WAVE 159 resume (lane 159A1 — owner ruling OC-13, canary 23): THE OFFICE AN EXISTING AGREEMENT NAMES. The office recorded on
 *  the row at drafting (m1365 location_id) when the column is applied, else the agent's office now — resolved through the one
 *  resolver (lib/brokerage/compliance-identity.ts resolveResponsibleOfficeBrokerage). A refused read refuses. Not exported. */
async function bbaResponsibleOffice(
  svc: ReturnType<typeof createServiceClient>,
  bba: { id: string; brokerage_id: string; agent_id: string | null },
): Promise<{ ok: true; line: string } | { ok: false; error: string }> {
  const { agreementResponsibleOffice } = await import("@/lib/brokerage/compliance-identity")
  const r = await agreementResponsibleOffice(svc, { table: "buyer_broker_agreements", id: bba.id, brokerageId: bba.brokerage_id, agentId: bba.agent_id })
  return r.ok ? { ok: true, line: r.line } : { ok: false, error: `${r.error} Nothing was changed.` }
}

/** WAVE 155 (lane 155R12): the session receipt helper answers `{ success, error }` only when it REFUSED the claim (the run never
 *  started) — mapped onto this module's `{ ok: false, error }` so every caller still reads one shape. */
function bbaReceipt<T extends { ok: boolean }>(r: T | { success: boolean; error?: string }): T | { ok: false; error: string } {
  return "ok" in r ? r : { ok: false, error: r.error ?? "The action was not recorded, so it did not run." }
}

/** CARRY-IN (lane 155C request 1): an EXECUTED buyer agreement reaches the reactor, which pays the signed-agreement appointment
 *  award (lib/gamification/lifecycle-awards.ts buyerAgreementEvidence re-reads the row). Award only — a failure never blocks the
 *  signature; replay-safe (the award's once-key is the root of the agreement's correction chain). */
async function reactToExecutedBBA(brokerageId: string, agreementId: string): Promise<void> {
  try {
    const [{ processKernelEvent }, { KernelEvent }] = await Promise.all([import("@/lib/kernel/notification-engine"), import("@/lib/kernel/events")])
    await processKernelEvent({ event: KernelEvent.BUYER_BROKER_AGREEMENT_SIGNED, brokerageId, entityType: "buyer_broker_agreement", entityId: agreementId })
  } catch (e) { console.error("[bba] reactor dispatch failed (award only):", e) }
}

// ── CREATE DRAFT ─────────────────────────────────────────────────────────────

export interface CreateBBAInput {
  buyerContactId:        string
  /** When the caller IS the agent, leave undefined and it resolves from auth.
   *  When an admin creates on behalf of an agent, pass it explicitly. */
  agentId?:              string
  agreementType:         "exclusive" | "non_exclusive" | "showing_only" | "open"
  commissionPercentage?: number
  commissionFlatAmount?: number
  commissionPayer:       "seller" | "buyer" | "split" | "either"
  commissionNotes?:      string
  geographicScope?:      string
  propertyTypeScope?:    string[]
  effectiveDate?:        string  // YYYY-MM-DD
  expirationDate?:       string  // YYYY-MM-DD
  notes?:                string
}

export async function createBBADraftAction(input: CreateBBAInput): Promise<
  { ok: true; agreementId: string; responsibleBrokerage: string } | { ok: false; error: string }
> {
  const auth = await requireAgentInBrokerage()
  if (!auth.ok) return auth

  const agentId = input.agentId ?? auth.agentId
  if (!agentId) {
    return { ok: false, error: "An agent_id is required. Caller has no agent record; pass agentId explicitly." }
  }

  if (!input.commissionPercentage && !input.commissionFlatAmount && input.agreementType !== "showing_only") {
    // Allow showing-only BBAs to defer commission terms, but everything else must specify.
    return { ok: false, error: "Commission percentage or flat amount required (NAR 2024 — explicit comp terms mandatory)." }
  }

  const svc = createServiceClient()

  // WAVE 159 (159A1, row 37): drafting in ANOTHER agent's name is that agent's legal paper — the reach rule decides, before any read.
  const reach = await bbaAgentReach(svc, auth, agentId)
  if (!reach.ok) return reach

  // WAVE 159 (lane 159F2 — R2A-07): the BUYER is judged, not only the agreement's agent. This checked that the buyer contact was in
  // the tenant and nothing else, so an agent drafted a representation agreement — with their own commission — on ANOTHER agent's
  // client or on a brokerage lead (leads are the brokerage's, CLAUDE.md §5), then sent it to that buyer for e-signature.
  const buyerReach = await bbaBuyerReach(input.buyerContactId, agentId, auth.brokerageId)
  if (!buyerReach.ok) return buyerReach

  // WAVE 159 resume (lane 159A1 — owner ruling OC-13, canary 23): the agreement names the LOCATION brokerage that supervises
  // this agent — the agent's office — not the parent tenant. Resolved before anything is written; a multi-office tenant whose
  // agent has no office is refused in words (lib/brokerage/compliance-identity.ts resolveResponsibleOfficeBrokerage).
  const { resolveResponsibleOfficeBrokerage, responsibleBrokerageLine, responsibleBrokerageRecord, responsibleBrokerageColumnsAbsent } = await import("@/lib/brokerage/compliance-identity")
  const responsible = await resolveResponsibleOfficeBrokerage(svc, auth.brokerageId, { agentId })
  if (!responsible.ok) return { ok: false, error: responsible.error }
  const office = responsible.office
  const officeLine = responsibleBrokerageLine(office)

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return bbaReceipt(await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "transaction.buyer_agreement.draft", actor: { type: "user", userId: auth.userId, agentId }, subject: { type: "contact", id: input.buyerContactId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { agreement_type: input.agreementType, commission_payer: input.commissionPayer, responsible_brokerage: responsibleBrokerageRecord(office) } }, async (): Promise<{ ok: true; agreementId: string; responsibleBrokerage: string } | { ok: false; error: string }> => {
  // The record carries the office (m1365 location_id + responsible_brokerage). Until the owner applies m1365 the columns are
  // absent and the insert is refused WHOLE (PGRST204 — nothing written): a tenant with fewer than two offices keeps drafting
  // exactly as before (its one office is the tenant); a multi-office tenant is refused — the record cannot yet say which office.
  // THE COLUMNS ARE WRITTEN AT THE CALL SITE (lane 159A1): no `Record<string, unknown>` row spread into the insert — every column is
  // named here, and the two m1365 columns ride ONE conditional literal, named only when the office is recorded.
  // The builder is awaited HERE and its { data, error } handed back whole — the refusal is read at the write, never dropped (swallowed-refusal-census).
  const insertDraft = async (withOffice: boolean) => {
    const { data, error } = await svc.from("buyer_broker_agreements").insert({
      brokerage_id:            auth.brokerageId,
      buyer_contact_id:        input.buyerContactId,
      agent_id:                agentId,
      agreement_type:          input.agreementType,
      commission_percentage:   input.commissionPercentage ?? null,
      commission_flat_amount:  input.commissionFlatAmount ?? null,
      commission_payer:        input.commissionPayer,
      commission_notes:        input.commissionNotes ?? null,
      geographic_scope:        input.geographicScope ?? null,
      property_type_scope:     input.propertyTypeScope ?? ["residential"],
      effective_date:          input.effectiveDate ?? null,
      expiration_date:         input.expirationDate ?? null,
      status:                  "draft",
      created_by:              auth.userId,
      notes:                   input.notes ?? null,
      ...(withOffice ? { location_id: office.locationId, responsible_brokerage: responsibleBrokerageRecord(office) } : {}),
  }).select("id").single()
    return { data, error }
  }
  let { data: inserted, error } = await insertDraft(true)
  if (error && responsibleBrokerageColumnsAbsent(error)) {
    if (office.basis === "agent_office") {
      return { ok: false, error: "This brokerage has more than one office, and the agreement record cannot yet name the office responsible for it — the owner's database update for agreement offices must be applied first. Nothing was drafted." }
    }
    ;({ data: inserted, error } = await insertDraft(false))
  }

  if (error || !inserted) return { ok: false, error: error?.message ?? "Insert failed" }

  revalidatePath(`/crm/contacts/${input.buyerContactId}`)
  return { ok: true, agreementId: inserted.id as string, responsibleBrokerage: officeLine }
  }))
}

// ── CLICK-THROUGH SIGN (most common path for modern self-serve) ──────────────

/**
 * Buyer accepts the BBA via portal click-through. Captures IP + UA for
 * audit trail (state RE commissions accept this as valid e-signature
 * under federal E-SIGN Act + state UETA when proper consent is captured).
 *
 * Transitions: draft | pending_signature → active.
 * Effective_date defaults to today, expiration_date defaults to +90 days
 * if not previously set on the draft.
 */
export async function clickThroughSignBBAAction(params: {
  agreementId: string
  /** Buyer affirmatively checks "I understand and agree" — required for valid e-sign. */
  affirmativeConsent: boolean
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!params.affirmativeConsent) {
    return { ok: false, error: "Affirmative consent required for e-signature validity" }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }

  const svc = createServiceClient()
  const hdrs = await headers()

  // Verify the caller is the buyer for this agreement (contacts.user_id linkage)
  const { data: agreement } = await svc
    .from("buyer_broker_agreements")
    .select("id, brokerage_id, buyer_contact_id, agent_id, status, effective_date, expiration_date")
    .eq("id", params.agreementId)
    .maybeSingle()
  if (!agreement) return { ok: false, error: "Agreement not found" }
  if (agreement.status !== "draft" && agreement.status !== "pending_signature") {
    return { ok: false, error: `Cannot sign — agreement status is ${agreement.status}` }
  }

  const { data: buyer } = await svc
    .from("contacts")
    .select("user_id")
    .eq("id", agreement.buyer_contact_id)
    .maybeSingle()
  if (buyer?.user_id !== user.id) {
    return { ok: false, error: "Only the buyer named on this agreement can sign it" }
  }
  // OC-13 (canary 23): the buyer signs with a named responsible office — an agreement whose office cannot be confirmed is not signed.
  const office = await bbaResponsibleOffice(svc, { id: agreement.id as string, brokerage_id: agreement.brokerage_id as string, agent_id: (agreement.agent_id as string | null) ?? null })
  if (!office.ok) return office
  // The tenant is the agreement's own row, which the session user was just proven to be the named buyer on (never an argument).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return bbaReceipt(await ledgerSessionAction({ brokerageId: agreement.brokerage_id as string, action: "transaction.buyer_agreement.sign", actor: { type: "user", userId: user.id }, subject: { type: "buyer_broker_agreement", id: params.agreementId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { signed_method: "click_through", from_status: agreement.status, responsible_brokerage: office.line } }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {

  const today    = new Date().toISOString().slice(0, 10)
  const ninetyD  = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  const effective  = agreement.effective_date  ?? today
  const expiration = agreement.expiration_date ?? ninetyD

  const { error } = await svc
    .from("buyer_broker_agreements")
    .update({
      status:                    "active",
      signed_at:                 new Date().toISOString(),
      signed_method:             "click_through",
      click_through_ip:          hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
      click_through_user_agent:  hdrs.get("user-agent"),
      effective_date:            effective,
      expiration_date:           expiration,
    })
    .eq("id", params.agreementId)

  if (error) return { ok: false, error: error.message }
  await reactToExecutedBBA(agreement.brokerage_id as string, params.agreementId)

  revalidatePath(`/crm/contacts/${agreement.buyer_contact_id}`)
  revalidatePath("/portal")
  return { ok: true }
  }))
}

// ── DISPATCH TO BROKERAGE'S CONFIGURED E-SIGN PROVIDER ──────────────────────

/**
 * Dispatch a draft BBA to the brokerage's configured e-sign provider
 * (Dotloop / DocuSign / SkySlope / Authentisign per platform_credentials).
 *
 * Creates a transaction in the provider, attaches the BBA form, and sends
 * to the buyer for signature. Updates BBA status → pending_signature with
 * the provider's external transaction id stored in signature_request_id.
 *
 * The brokerage's choice is resolved by resolveESignProviderForBrokerage
 * (cascade: provider_overrides → platform_credentials → system default).
 * Throws if no provider is configured — admin must fix in Settings.
 */
export async function dispatchBBAToSigningProviderAction(
  agreementId: string,
): Promise<
  | { ok: true; provider: string; externalTransactionId: string }
  | { ok: false; error: string }
> {
  const auth = await requireAgentInBrokerage()
  if (!auth.ok) return auth

  const svc = createServiceClient()

  const { data: bba } = await svc
    .from("buyer_broker_agreements")
    .select(`
      id, status, brokerage_id, agent_id, buyer_contact_id,
      agreement_type, commission_percentage, commission_flat_amount,
      commission_payer, effective_date, expiration_date,
      buyer:contacts!inner ( first_name, last_name, email )
    `)
    .eq("id", agreementId)
    .maybeSingle()
  if (!bba) return { ok: false, error: "Agreement not found" }
  if (bba.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden — different brokerage" }
  // WAVE 159 (159A1, row 38): sending a colleague's agreement to their buyer is decided by the reach rule BEFORE any provider call.
  const reach = await bbaAgentReach(svc, auth, (bba.agent_id as string | null) ?? null)
  if (!reach.ok) return reach
  // WAVE 159 (lane 159F2 — R2A-07): the buyer it goes to must be one the caller may write and the agreement agent's own client —
  // judged again here (a draft written before this rule, or whose contact moved agents since, is not sent).
  const buyerReach = await bbaBuyerReach(bba.buyer_contact_id as string, (bba.agent_id as string | null) ?? null, auth.brokerageId)
  if (!buyerReach.ok) return buyerReach
  if (bba.status !== "draft") {
    return { ok: false, error: `Cannot dispatch — status is ${bba.status}` }
  }

  const buyer = Array.isArray(bba.buyer) ? bba.buyer[0] : bba.buyer
  if (!buyer?.email) {
    return { ok: false, error: "Buyer contact has no email — cannot dispatch for signature" }
  }
  // OC-13 (canary 23): the buyer is told which licensed office represents them — before any provider call.
  const office = await bbaResponsibleOffice(svc, { id: bba.id as string, brokerage_id: bba.brokerage_id as string, agent_id: (bba.agent_id as string | null) ?? null })
  if (!office.ok) return office

  // WAVE 159 (lane 159F2 — R2A-07, law 5 "consequential actions leave evidence"): sending a representation agreement to a buyer
  // for e-signature is a consequential, legal act — claimed on the action ledger BEFORE the provider is called (who, which
  // agreement, which buyer, which office) and settled with the provider's answer. A replayed or in-flight claim does not send twice.
  type Dispatched = { ok: true; provider: string; externalTransactionId: string } | { ok: false; error: string }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<Dispatched>(
    {
      brokerageId: auth.brokerageId,
      action: "transaction.buyer_agreement.dispatch_for_signature",
      actor: { type: "user", userId: auth.userId, agentId: auth.agentId },
      subject: { type: "buyer_broker_agreement", id: agreementId },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `buyer representation agreement sent to the buyer for e-signature (${office.line})`,
      idempotencyKey: `buyer_agreement_dispatch:${agreementId}`,
      riskClass: "LEGAL",
      systemSource: "buyer-broker-agreements",
      detail: { buyer_contact_id: bba.buyer_contact_id, agreement_agent_id: bba.agent_id, responsible_brokerage: office.line },
    },
    // The provider half — run ONLY inside the ledger claim, after every gate above.
    async (): Promise<Dispatched> => {
      // Resolve the calling agent's e-sign provider (user → team → brokerage cascade).
      // Each agent can wire their own DocuSign/Dotloop credentials in Settings.
      let resolved: Awaited<ReturnType<typeof resolveESignProviderForActor>>
      try {
        resolved = await resolveESignProviderForActor({
          brokerageId: auth.brokerageId,
          userId:      auth.userId,
        })
      } catch (err: any) {
        return { ok: false, error: err?.message ?? "No e-sign provider configured" }
      }

      // Create a "transaction" / loop in the provider for this BBA
      const txReq = await resolved.provider.createTransaction({
        propertyAddress: "Buyer Representation Agreement",
        transactionType: "purchase",
        contactId:       bba.buyer_contact_id as string,
      })
      if (!txReq.success || !txReq.externalTransactionId) {
        return { ok: false, error: txReq.error ?? "Provider createTransaction failed" }
      }

      // Send the BBA document for signature. The provider returns success on
      // queue; webhook will update signed_at when the buyer actually signs.
      const sendReq = await resolved.provider.sendForSignature({
        externalTransactionId: txReq.externalTransactionId,
        documentId:            agreementId,
        signers: [{
          email: buyer.email as string,
          name:  [buyer.first_name, buyer.last_name].filter(Boolean).join(" ") || "Buyer",
          role:  "buyer",
        }],
        message: `Buyer Broker Agreement with ${office.line} — review and sign to continue your home search. Commission: ${
          bba.commission_percentage != null ? `${bba.commission_percentage}%`
            : bba.commission_flat_amount != null ? `$${Number(bba.commission_flat_amount).toLocaleString()}`
            : "see document"
        }, paid by ${bba.commission_payer}.`,
      })
      if (!sendReq.success) {
        return { ok: false, error: sendReq.error ?? "Provider sendForSignature failed" }
      }

      const signedMethod = resolved.providerName === "docusign" ? "docusign"
                        : resolved.providerName === "dotloop"  ? "dotloop"
                        : "docusign" // Authentisign + SkySlope use DocuSign-style flow

      const { error: bbaPendingErr } = await svc
        .from("buyer_broker_agreements")
        .update({
          status:               "pending_signature",
          signed_method:        signedMethod,
          signature_request_id: txReq.externalTransactionId,
        })
        .eq("id", agreementId)
        .eq("brokerage_id", auth.brokerageId)
      if (bbaPendingErr) console.error(`[buyer-broker-agreements] envelope dispatched but the agreement was not marked pending_signature: ${bbaPendingErr.message}`)

      revalidatePath(`/crm/contacts/${bba.buyer_contact_id}`)
      return {
        ok: true,
        provider: resolved.providerName,
        externalTransactionId: txReq.externalTransactionId,
      }
    },
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: "sent for e-signature", provider: r.provider, providerRef: r.externalTransactionId } : { status: "failed", outcome: "not sent", error: r.error }),
      replay: (claim) => ({ ok: false, error: claim.kind === "replay" ? "This agreement was already sent for signature." : claim.kind === "in_flight" ? "This agreement is being sent right now." : claim.kind === "unknown" ? "An earlier send of this agreement ended in an unknown state — check the provider before sending again." : `The send was not recorded, so it did not run: ${claim.error}` }),
    },
  )
}

// ── AGENT-SIDE RECORD WET / DOCUSIGN SIGNATURE ───────────────────────────────

export async function recordSignedBBAAction(params: {
  agreementId:    string
  signedMethod:   "wet_signature" | "docusign" | "dotloop"
  signedAt?:      string
  signedDocumentUrl?: string
  expirationDate?: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAgentInBrokerage()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const { data: agreement } = await svc
    .from("buyer_broker_agreements")
    .select("id, status, brokerage_id, agent_id, effective_date, expiration_date")
    .eq("id", params.agreementId)
    .maybeSingle()
  if (!agreement) return { ok: false, error: "Agreement not found" }
  if (agreement.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden — different brokerage" }
  // WAVE 159 (159A1, row 39): recording a colleague's agreement EXECUTED is the reach rule's call, decided before the receipt.
  const reach = await bbaAgentReach(svc, auth, (agreement.agent_id as string | null) ?? null)
  if (!reach.ok) return reach
  if (agreement.status === "active") return { ok: false, error: "Already active — supersede instead" }
  if (agreement.status === "cancelled" || agreement.status === "expired") {
    return { ok: false, error: `Cannot sign a ${agreement.status} agreement` }
  }

  const today   = new Date().toISOString().slice(0, 10)
  const ninetyD = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString().slice(0, 10)

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return bbaReceipt(await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "transaction.buyer_agreement.record_signature", actor: { type: "user", userId: auth.userId, agentId: auth.agentId }, subject: { type: "buyer_broker_agreement", id: params.agreementId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { signed_method: params.signedMethod, from_status: agreement.status, signed_document_attached: !!params.signedDocumentUrl } }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  // WAVE 159 (159A1): pinned to the session tenant and to the status read above, and COUNTED (CLAUDE.md §3) — an update that
  // matched nothing (the agreement moved on between the read and the write) resolves like one that worked.
  const { data: signedRows, error } = await svc
    .from("buyer_broker_agreements")
    .update({
      status:               "active",
      signed_at:            params.signedAt ?? new Date().toISOString(),
      signed_method:        params.signedMethod,
      signed_document_url:  params.signedDocumentUrl ?? null,
      effective_date:       agreement.effective_date ?? today,
      expiration_date:      params.expirationDate ?? agreement.expiration_date ?? ninetyD,
    })
    .eq("id", params.agreementId)
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", agreement.status)
    .select("id")
  if (error) return { ok: false, error: error.message }
  if ((signedRows ?? []).length === 0) return { ok: false, error: "The agreement changed before the signature could be recorded — nothing was recorded. Reload it and try again." }
  await reactToExecutedBBA(auth.brokerageId, params.agreementId)
  return { ok: true }
  }))
}

// ── CANCEL / VOID ────────────────────────────────────────────────────────────

export async function cancelBBAAction(params: {
  agreementId: string
  reason:      string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAgentInBrokerage()
  if (!auth.ok) return auth
  if (!params.reason || params.reason.trim().length < 5) {
    return { ok: false, error: "Cancellation reason required (5+ chars)" }
  }
  const svc = createServiceClient()
  // WAVE 157 (lane 157R.1, owner ruling D10): "One agent cannot cancel another agent's buyer agreement; legally authorized
  // agent/parties/oversight only." The seat roster above admits EVERY agent and team lead of the tenant, and the update below
  // pinned only the tenant — so any agent could cancel any colleague's buyer's agreement. Decided BEFORE the ledger claim and
  // the write, from the agreement row itself (tenant-pinned, error read): the agreement's own agent, the brokerage's oversight
  // (broker / broker_owner / broker_admin / admin), or the lead of the TEAM that agent is on (teams.team_lead_id — the fact,
  // never a seat label). A refusal writes nothing and settles no LEGAL receipt.
  const authority = await decideBuyerAgreementCancelAuthority(svc, { agreementId: params.agreementId, brokerageId: auth.brokerageId, userId: auth.userId, userType: auth.userType, agentId: auth.agentId })
  if (!authority.ok) return { ok: false, error: authority.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return bbaReceipt(await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "transaction.buyer_agreement.cancel", actor: { type: "user", userId: auth.userId, agentId: auth.agentId }, subject: { type: "buyer_broker_agreement", id: params.agreementId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  // WAVE 155 (lane 155S3 — CLAUDE.md §3): COUNT what the update changed. A zero-match update resolves like one that worked, so a
  // wrong id, another tenant's agreement or an EXECUTED / expired one reported "cancelled" and the LEGAL receipt settled
  // executed. Zero rows now re-reads the agreement IN THIS TENANT: already `cancelled` is this caller's desired outcome (ok —
  // the first cancellation's reason and actor stand, nothing is overwritten); absent is a failure; any other status is a
  // failure that names it.
  const { data: cancelled, error } = await svc
    .from("buyer_broker_agreements")
    .update({
      status:              "cancelled",
      cancelled_at:        new Date().toISOString(),
      cancelled_by:        auth.userId,
      cancellation_reason: params.reason.trim(),
    })
    .eq("id", params.agreementId)
    .eq("brokerage_id", auth.brokerageId)
    .in("status", ["draft","pending_signature","active"])
    .select("id")
  if (error) return { ok: false, error: error.message }
  if ((cancelled ?? []).length === 0) {
    const { data: current, error: readErr } = await svc
      .from("buyer_broker_agreements")
      .select("status")
      .eq("id", params.agreementId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()
    if (readErr) return { ok: false, error: `Could not confirm the agreement: ${readErr.message}` }
    if (!current) return { ok: false, error: "Agreement not found" }
    const status = (current as { status?: string | null }).status ?? "unknown"
    if (status !== "cancelled") return { ok: false, error: `This agreement cannot be cancelled (status: ${status})` }
  }
  // WAVE 157 (D10 round 2): a buyer's pending cancellation REQUEST is answered by this cancellation — close it on the timeline.
  await closeBuyerAgreementCancelRequests(svc, { brokerageId: auth.brokerageId, agreementId: params.agreementId, outcome: "cancelled" })
  return { ok: true }
  }))
}

// ── THE BUYER ASKS TO CANCEL (a party's REQUEST — wave 157, lane 157R.1, ruling D10 round 2) ────────────────────────────────
// The person and the tenant come from the PORTAL SESSION (requireContactAccess) and must be the contact THEMSELVES — staff of
// the tenant (an agent "acting as" the buyer) is refused. Records the request and notifies the agent + oversight; the agreement
// changes only through cancelBBAAction. See lib/buyer-broker/gate.ts recordBuyerAgreementCancelRequest.

export async function requestBuyerAgreementCancellationAction(params: { contactId: string; agreementId: string; reason: string }): Promise<{ ok: true; existing: boolean } | { ok: false; error: string }> {
  const { requireContactAccess } = await import("@/lib/portal/require-contact-access")
  const access = await requireContactAccess(params.contactId)
  if (!access.ok) return { ok: false, error: access.error === "Access check failed" ? "Your access could not be confirmed. Try again in a moment." : "You can only ask to cancel your own agreement." }
  if (!access.isContactSelf) return { ok: false, error: "Only the buyer named on this agreement can ask to cancel it." }
  const svc = createServiceClient()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: access.brokerageId, action: "transaction.buyer_agreement.cancel_request", actor: { type: "user", userId: access.userId }, subject: { type: "buyer_broker_agreement", id: params.agreementId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { contact_id: params.contactId } }, async () => {
    const out = await recordBuyerAgreementCancelRequest(svc, { brokerageId: access.brokerageId, contactId: params.contactId, requesterUserId: access.userId, agreementId: params.agreementId, reason: params.reason })
    return out.ok ? { ok: true as const, existing: out.existing } : out
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Your request was not recorded, so nothing was sent." }
}

/** The buyer's own pending request on their agreement (so it is never invisible to them). Contact themselves only. */
export async function getMyBuyerAgreementCancellationRequestAction(params: { contactId: string; agreementId: string }): Promise<{ ok: true; request: { requestedAt: string; reason: string } | null } | { ok: false; error: string }> {
  const { requireContactAccess } = await import("@/lib/portal/require-contact-access")
  const access = await requireContactAccess(params.contactId)
  if (!access.ok || !access.isContactSelf) return { ok: false, error: "Not available." }
  const r = await readOpenBuyerAgreementCancelRequest(createServiceClient(), { brokerageId: access.brokerageId, contactId: params.contactId, agreementId: params.agreementId })
  return r.ok ? { ok: true, request: r.request ? { requestedAt: r.request.requestedAt, reason: r.request.reason } : null } : r
}

// ── READ ─────────────────────────────────────────────────────────────────────

export async function listAgentBBAsAction(): Promise<
  | { ok: true; rows: any[] }
  | { ok: false; error: string }
> {
  const auth = await requireAgentInBrokerage()
  if (!auth.ok) return auth
  const svc = createServiceClient()

  let q = svc
    .from("buyer_broker_agreements")
    .select(`
      id, status, agreement_type, commission_percentage, commission_flat_amount,
      commission_payer, effective_date, expiration_date, signed_at, signed_method,
      created_at,
      buyer:contacts!inner ( id, first_name, last_name, email )
    `)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (auth.agentId) q = q.eq("agent_id", auth.agentId)
  else {
    // WAVE 159 (159A1, row 41): a seat with no agents row (an office broker, an admin, a team lead who does not sell) listed the
    // WHOLE tenant's agreements and their commission terms. It now lists the agreements of the agents its reach covers — the
    // list form of the same rule (resolveAgentWorkListScope), applied by its one spelling. A blind read refuses the list.
    const { resolveAgentWorkListScope, applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const ls = await resolveAgentWorkListScope(svc, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType })
    if (!ls.ok) return { ok: false, error: ls.error }
    q = applyAgentWorkListScope(q, ls.scope, { agent: "agent_id" })
  }

  const { data, error } = await q
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: data ?? [] }
}

export async function getBBAForBuyerAction(buyerContactId: string): Promise<
  | { ok: true; agreements: any[] }
  | { ok: false; error: string }
> {
  const auth = await requireAgentInBrokerage()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const { data, error } = await svc
    .from("buyer_broker_agreements")
    .select("*")
    .eq("buyer_contact_id", buyerContactId)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
  if (error) return { ok: false, error: error.message }
  // WAVE 159 (159A1, row 42): every agreement on the buyer — any agent's, with its commission terms — went to any seat of the
  // tenant that named the contact. Only the agreements whose agent the caller reaches are returned (own always; the list form
  // of the one rule for the rest). A blind read refuses.
  const rows = (data ?? []) as Array<{ agent_id?: string | null }>
  if (rows.every((r) => !!auth.agentId && r.agent_id === auth.agentId)) return { ok: true, agreements: rows }
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType })
  if (!ls.ok) return { ok: false, error: ls.error }
  return { ok: true, agreements: rows.filter((r) => (!!auth.agentId && r.agent_id === auth.agentId) || agentWorkInListScope(ls.scope, { brokerageId: auth.brokerageId, agentId: r.agent_id ?? null })) }
}
