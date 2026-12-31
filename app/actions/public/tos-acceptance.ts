"use server"

// ToS ACCEPTANCE TRACKING — a durable record of WHO accepted WHICH terms version
// WHEN (with IP/UA), captured at signup. Current version lives on
// platform_settings.tos_version.
//
// WAVE 159 ROUND Y (lane Y9, DG-04 / owner ruling Q4, 2026-12-09): EVERY ACCEPTANCE IS ITS OWN APPEND-ONLY EVENT. The receipt is
// INSERTED — never upserted on (email, version), never updated, never overwritten — so a person's acceptance of v1 and of v2 are
// two rows with two fingerprints, and accepting again is a new row. While the live database still holds the old unique index on
// (email, tos_version) a repeat of the SAME version and text is refused by it (23505): the earlier receipt stays exactly as it was
// and the repeat is preserved on its evidence row; owner SQL packet m1408 drops that index and makes the table append-only. Each
// event's evidence row carries the rest of DG-04 — tenant, actor, document kind, version, fingerprint, the terms presented, the
// box / click evidence and the source. A published version whose text no longer matches what was accepted under it BLOCKS
// acceptance (observedLegalVersionConflict below; the rule is lib/legal/subscription-agreement.ts legalVersionConflictIn) until a
// new version is published.

import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { headers } from "next/headers"
import { requirePlatformStaff } from "@/lib/auth/platform-guard"

export async function getCurrentTosVersionAction(): Promise<{ ok: true; version: string } | { ok: false; error: string }> {
  try {
    const svc = createServiceClient()
    const { data } = await svc.from("platform_settings").select("tos_version").limit(1).maybeSingle()
    return { ok: true, version: (data as any)?.tos_version ?? "2026-07-01" }
  } catch (e: any) { return { ok: false, error: e?.message ?? "failed" } }
}

/**
 * WAVE 159 (lane 159L resumed) — THE SIGN-UP CLICKWRAP rides on this one acceptance door (no second store). `legal` carries the
 * person's own boxes (one per required group — never marketing, which is a separate optional choice recorded on the prospect
 * row), the version label of every document the page linked, and the plan and renewal sentence the subscription box showed. The
 * server re-derives everything that matters: the documents and their fingerprints from the generated texts, the binding state from
 * the approval records, the renewal sentence from the catalog (the page's words must equal it). Then each document becomes its own
 * receipt row in platform_tos_acceptances ("<key>@<version>#<fingerprint prefix>", fingerprint, time, network address, browser), INSERTED
 * (appendReceipts — never an upsert) so a receipt is never overwritten, and the evidence row names every document, the boxes, the
 * sentence and whether anything was binding (nothing is, until counsel approves the exact words).
 */
type SignupLegalSubmission = {
  acknowledgments: Record<string, unknown>
  documentVersions: Record<string, unknown>
  via: unknown
  offer: { tier: string; activation: string; billingCycle: string; customPricingRequested?: boolean; shownTerms: string }
}

/** PUBLIC: record a ToS acceptance (an append-only event); with `legal`, the sign-up's document receipts as well. */
export async function recordTosAcceptanceAction(input: { email: string; version: string; legal?: SignupLegalSubmission | null }): Promise<{ ok: boolean; error?: string; documents?: number; binding?: boolean }> {
  const email = (input.email ?? "").trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Valid email required" }
  const version = (input.version ?? "").trim()
  if (!version) return { ok: false, error: "version required" }
  // WAVE 155 (lane 155R21) — THE DECISION, before the write: the per-connection cap of the platform's OWN signup funnel
  // (decidePublicDoor; no tenant exists yet, so the opt-in is the platform's and there is no login wall). A refusal is answered
  // honestly and the funnel stops (app/get-started/trial-funnel-form.tsx) — an acceptance is never dropped silently. No ledger
  // receipt: agent_action_ledger.brokerage_id is NOT NULL and a pre-account acceptance has no tenant; the acceptance row
  // (email, version, IP, user agent, accepted_at) is the legal record.
  // WAVE 155 (lane 155R23 — LAW 5, no tenant): and the ACT is evidenced on the platform's own door once the row landed — ONE
  // superadmin_audit_log row (recordPlatformEvidence): no actor user (pre-account), the public surface named, the acceptance
  // row's id and the version. The email stays on the acceptance row only. Still no ledger row and no invented tenant.
  const { decidePublicDoor, publicCallerIp } = await import("@/lib/security/public-rate-limit")
  const door = await decidePublicDoor({
    surface: "platform-tos-acceptance", callerKey: await publicCallerIp(), cap: { limit: 10, windowMs: 10 * 60_000 },
    optIn: async () => ({ brokerageId: null, platform: true, basis: "the platform's own public signup funnel (no tenant)" }),
  })
  if (!door.allowed) return { ok: false, error: "Too many requests from this connection — your acceptance was NOT recorded. Please try again in a few minutes." }
  const svc = createServiceClient()
  // R2C-01 (wave 159, 159F4): an email that already belongs to a person here is accepted only from THAT person's signed-in
  // session — a stranger cannot record a legal acceptance in someone else's name. An unreadable check refuses (fail closed).
  const owner = await existingPersonForEmail(svc, email)
  if (!owner.ok) return { ok: false, error: "We could not check this email just now — your acceptance was NOT recorded. Please try again." }
  let actor: { userId: string; tenantId: string | null } | null = null
  if (owner.exists) {
    const { data: { user: sessionUser } } = await (await createClient()).auth.getUser()
    if (!sessionUser?.email || sessionUser.email.trim().toLowerCase() !== email) {
      return { ok: false, error: "This email already has an account — sign in to accept the terms as yourself. Nothing was recorded." }
    }
    // DG-04: the actor is the signed-in person; the tenant is that person's own row (the email the session proved), never a body.
    actor = { userId: owner.userId ?? sessionUser.id, tenantId: owner.brokerageId }
  }
  // WAVE 156 (lane 156O) — the version the browser names is a CLAIM: it must be the version the platform serves now, and the hash
  // is of the text served for it, computed here (never sent by the browser). An unknown, stale or tampered version is refused.
  const served = await servedTermsHash(svc, version)
  if (!served.ok) return { ok: false, error: served.error }
  // The clickwrap is admitted (or refused, with nothing written) BEFORE any row lands.
  const legal = input.legal ? await admitSignupClickwrap(svc, input.legal) : null
  if (legal && !legal.ok) return { ok: false, error: legal.error }
  // DG-04: an observed fingerprint mismatch under a published version blocks the acceptance — checked BEFORE anything is written.
  const observed = await observedLegalVersionConflict(svc, legal?.ok ? legal.documents : [])
  if (!observed.ok) return { ok: false, error: "The earlier acceptances of these terms could not be checked — your acceptance was NOT recorded. Please try again." }
  if (observed.conflict) return { ok: false, error: observed.message }
  const hdrs = await headers()
  const ip_address = hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip")
  const user_agent = hdrs.get("user-agent")
  const signed = actor ? { actor_user_id: actor.userId } : {}
  let documentRows = 0
  let documents: AppendedReceipts | null = null
  if (legal?.ok) {
    const rows = legal.agreement.legalReceiptRows(legal.state, legal.submission, { email, ip_address, user_agent })
    documents = await appendReceipts(svc, rows.map((r) => ({ ...r, ...signed })))
    if (documents.error) return { ok: false, error: "Your acceptance of the documents could not be fully recorded — please try again." }
    documentRows = rows.length
  }
  const terms = await appendReceipts(svc, [{ email, tos_version: served.version, content_sha256: served.sha256, ip_address, user_agent, ...signed }])
  if (terms.error) return { ok: false, error: terms.error.message }
  const { recordPlatformEvidence } = await import("@/lib/platform/staff-action-gate")
  const recorded = await recordPlatformEvidence({
    // Wave 160 LP2: a signed-in signer is recorded by user id; an anonymous one has none.
    actorUserId: actor?.userId ?? null, actorEmail: "public:platform-tos-acceptance", action: "platform_tos.accepted", targetType: "platform_tos_acceptance",
    targetId: terms.stored[0]?.id ?? null,
    details: {
      ...(actor ? { user_id: actor.userId, brokerage_id: actor.tenantId } : {}),
      tos_version: served.version, content_sha256: served.sha256, hash_on_row: terms.hashStored, door: door.basis, ...(legal?.ok ? { legal_documents: legal.evidence } : {}),
      acceptance_event: acceptanceEvent({
        tenantId: actor?.tenantId ?? null, actorUserId: actor?.userId ?? null, source: "public_signup", version: served.version, sha256: served.sha256,
        clickEvidence: legal?.ok ? { via: legal.evidence.via, boxes: legal.evidence.acknowledgments } : { via: "public_terms_acceptance" },
        documents: legal?.ok ? legal.documents : [], receipts: [terms, ...(documents ? [documents] : [])],
      }),
    },
  })
  if (recorded && (recorded as { ok?: boolean }).ok === false) return { ok: false, error: "Your acceptance was recorded, but its evidence could not be written — please try again." }
  return legal?.ok ? { ok: true, documents: documentRows, binding: legal.allBinding } : { ok: true }
}

/** The receipts one append wrote, the versions the live unique index kept as they were (a repeat of the same version and text),
 *  whether the fingerprint column took the hash, and the refusal that stopped it (if any). */
type AppendedReceipts = { stored: Array<{ id: string; tos_version: string }>; keptPrior: string[]; hashStored: boolean; error: { message: string } | null }
type ReceiptRow = { email: string; tos_version: string; content_sha256: string; ip_address: string | null; user_agent: string | null; /** users.id of the signed-in signer, from the SESSION; absent for an anonymous sign-up. */ actor_user_id?: string }

/** The older terms receipt keyed by its text: "<bare version>#<first twelve characters of the fingerprint>" — written when the bare
 *  version is already on record for this email, so a second TEXT under the same version is its own receipt (DG-04: revisions are
 *  distinguishable) and the first is never rewritten. The document receipts carry the fingerprint in their key already. */
function termsFingerprintKey(version: string, sha256: string): string {
  return `${version}#${sha256.slice(0, 12)}`
}
/** The bare terms version a receipt key names ("2026-07-01#c1f39669c784" → "2026-07-01"); a document receipt is returned as is. */
function termsVersionOfKey(tosVersion: string): string {
  const m = /^([^@#]+)#[0-9a-f]{12}$/.exec(tosVersion)
  return m ? m[1] : tosVersion
}

/**
 * DG-04 — THE ONE RECEIPT WRITER: INSERT, one row per document, never an upsert and never an update. Before m1066 the hash column
 * is absent and PostgREST refuses the WHOLE write (PGRST204 / 42703, CLAUDE.md §3) — then the same row is written without it (the
 * hash rides the evidence row). While the old (email, tos_version) unique index is live, a repeat is refused 23505 and the EARLIER
 * receipt is kept exactly as it was (never overwritten): an older terms row is then written under its text key
 * (termsFingerprintKey), and when that is on record too — the same version AND the same text — the repeat is named in `keptPrior`
 * so its evidence row records it. Any other refusal stops and is returned (read, never swallowed).
 */
async function appendReceipts(svc: any, rows: readonly ReceiptRow[]): Promise<AppendedReceipts> {
  const out: AppendedReceipts = { stored: [], keptPrior: [], hashStored: true, error: null }
  const insertOne = async (row: ReceiptRow) => {
    const absent = (r: { error?: { code?: string; message?: string } | null }, column: string) =>
      !!r.error && (r.error.code === "PGRST204" || r.error.code === "42703") && (r.error.message ?? "").includes(column)
    let send: Record<string, unknown> = { ...row }
    let r = await svc.from("platform_tos_acceptances").insert(send).select("id, tos_version")
    // A column its packet has not added yet (m1066 the hash, m1605 the actor) refuses the WHOLE row: write it without that column.
    for (const column of ["actor_user_id", "content_sha256", "actor_user_id"]) {
      if (!absent(r, column) || !(column in send)) continue
      const { [column]: _absent, ...rest } = send
      send = rest
      if (column === "content_sha256") out.hashStored = false
      r = await svc.from("platform_tos_acceptances").insert(send).select("id, tos_version")
    }
    return r
  }
  for (const row of rows) {
    let r = await insertOne(row)
    if (r.error?.code === "23505" && !/[@#]/.test(row.tos_version)) r = await insertOne({ ...row, tos_version: termsFingerprintKey(row.tos_version, row.content_sha256) })
    if (r.error?.code === "23505") { out.keptPrior.push(row.tos_version); continue }
    if (r.error) { out.error = { message: r.error.message ?? "the acceptance store refused the receipt" }; return out }
    const got = (r.data ?? []) as Array<{ id: string; tos_version: string }>
    if (!got.length) { out.error = { message: "the acceptance store returned no receipt" }; return out }
    out.stored.push(...got)
  }
  return out
}

/**
 * DG-04 — "an observed hash mismatch on an existing version is a deployment error that blocks acceptance until a new version is
 * published". Reads the receipts already on record (anyone's) for each document's exact version label and hands them to the one
 * rule, legalVersionConflictIn (lib/legal/subscription-agreement.ts). A read that cannot be made REFUSES (fail closed): "nobody
 * checked" never reads as "no mismatch". Not exported — in a "use server" file every export is a public endpoint.
 */
async function observedLegalVersionConflict(
  svc: any,
  documents: ReadonlyArray<{ key: string; title: string; versionLabel: string; sha256: string }>,
): Promise<{ ok: true; conflict: false } | { ok: true; conflict: true; message: string } | { ok: false }> {
  if (!documents.length) return { ok: true, conflict: false }
  try {
    const rows: Array<{ tos_version: string; content_sha256: string | null }> = []
    for (const d of documents) {
      const { data, error } = await svc.from("platform_tos_acceptances").select("tos_version, content_sha256").ilike("tos_version", `${d.key}@${d.versionLabel}#%`).limit(200)
      if (error) return { ok: false }
      rows.push(...((data ?? []) as typeof rows))
    }
    const { legalVersionConflictIn, legalVersionConflictMessage } = await import("@/lib/legal/subscription-agreement")
    const what = legalVersionConflictIn(documents, rows)
    return what ? { ok: true, conflict: true, message: legalVersionConflictMessage(what) } : { ok: true, conflict: false }
  } catch {
    return { ok: false }
  }
}

/**
 * DG-04 — THE ACCEPTANCE EVENT as its evidence row records it: tenant (from the session, null before an account exists), the actor
 * (the signed-in person; no invite identity is verified on this door, so none is claimed), each document's kind, version and text
 * fingerprint, the terms presented (title, Document ID and the page that renders that exact version), the box / click evidence,
 * the source, and which receipts this event wrote or found already on record. Network address and browser are on the receipt rows
 * (the consent and acceptance proof the privacy notice discloses), never copied here.
 */
function acceptanceEvent(input: {
  tenantId: string | null; actorUserId: string | null; source: string; version: string; sha256: string; clickEvidence: Record<string, unknown>
  documents: ReadonlyArray<{ key: string; title: string; versionLabel: string; documentId: string; sha256: string }>; receipts: readonly AppendedReceipts[]
}): Record<string, unknown> {
  return {
    append_only: true, tenant_id: input.tenantId, actor_user_id: input.actorUserId, verified_invite_identity: null, source: input.source,
    acceptance_timestamp: new Date().toISOString(),
    documents: [
      { document_kind: "platform_terms_notice", version: input.version, sha256_text_hash: input.sha256, terms_presented: { href: "/legal", version: input.version } },
      ...input.documents.map((d) => ({ document_kind: d.key, version: d.versionLabel, sha256_text_hash: d.sha256, terms_presented: { title: d.title, document_id: d.documentId, href: `/legal?document=${encodeURIComponent(d.key)}&version=${encodeURIComponent(d.versionLabel)}#document` } })),
    ],
    click_evidence: input.clickEvidence,
    receipts_written: input.receipts.flatMap((r) => r.stored.map((s) => s.id)),
    receipts_already_on_record: input.receipts.flatMap((r) => r.keptPrior),
    ip_and_browser: "on each receipt row",
  }
}

/** Seats outside the tenant's staff (R2C-16): their acceptance evidence is never listed to a tenant administrator. */
const EXTERNAL_SEAT_USER_TYPES: ReadonlySet<string> = new Set(["contact", "vendor"])

/** Whether an email already belongs to a person on this platform (users.email, stored lower-case), and that person's tenant. Errors are read. */
async function existingPersonForEmail(svc: any, email: string): Promise<{ ok: true; exists: boolean; brokerageId: string | null; userId: string | null } | { ok: false }> {
  const { data, error } = await svc.from("users").select("id, brokerage_id").eq("email", email).limit(1)
  if (error) return { ok: false }
  const row = Array.isArray(data) ? (data[0] as { brokerage_id?: unknown } | undefined) : undefined
  return { ok: true, exists: !!row, brokerageId: typeof row?.brokerage_id === "string" ? row.brokerage_id : null, userId: typeof (row as { id?: unknown } | undefined)?.id === "string" ? (row as { id: string }).id : null }
}

/** The admitted clickwrap: the verified document state, the person's submission, and the evidence the receipt row carries. */
async function admitSignupClickwrap(svc: any, legal: SignupLegalSubmission): Promise<
  | { ok: true; agreement: typeof import("@/lib/legal/subscription-agreement"); state: Extract<import("@/lib/legal/subscription-agreement").LegalDocumentState, { ok: true }>; submission: import("@/lib/legal/subscription-agreement").ClickwrapSubmission; allBinding: boolean; evidence: Record<string, unknown>; documents: import("@/lib/legal/subscription-agreement").LegalDocumentStatus[] }
  | { ok: false; error: string }
> {
  const agreement = await import("@/lib/legal/subscription-agreement")
  const state = await agreement.loadLegalDocumentState(svc)
  if (!state.ok) return { ok: false, error: `${state.error} Nothing was recorded.` }
  const offer = legal.offer
  const submission = { acknowledgments: legal.acknowledgments, documentVersions: legal.documentVersions, via: legal.via, tier: typeof offer?.tier === "string" ? offer.tier : null }
  const refusal = agreement.clickwrapRefusal(state, submission)
  if (refusal) return { ok: false, error: refusal }
  // The renewal sentence the subscription box showed must be the one the catalog produces now — rebuilt here, never trusted.
  const { loadPublicTiers, subscriptionRenewalTerms, SELF_SERVE_TRIAL_DAYS } = await import("@/lib/platform/public-tiers")
  const tier = (await loadPublicTiers(svc)).find((t) => t.tierName === offer?.tier)
  if (!offer || !tier) return { ok: false, error: "The plan you chose could not be confirmed — reload the page. Nothing was recorded." }
  const renewalTerms = subscriptionRenewalTerms({
    tier: { ...tier, customPriced: tier.customPriced || offer.customPricingRequested === true },
    activation: offer.activation === "paid" ? "paid" : "trial", billingCycle: offer.billingCycle === "annual" ? "annual" : "monthly", trialDays: SELF_SERVE_TRIAL_DAYS,
  })
  if (offer.shownTerms !== renewalTerms) return { ok: false, error: "The price or renewal terms shown have changed — reload the page and review them. Nothing was recorded." }
  const plan = agreement.planSignupClickwrap(state)
  const { createHash } = await import("node:crypto")
  const rows = agreement.legalReceiptRows(state, submission, { email: "", ip_address: null, user_agent: null })
  // Legal r3b (owner, 2026-12-31): each document is accepted as FILLED — its platform fields from the operator's record, its
  // effective date from this acceptance. The evidence keeps the filled text's fingerprint and each value with its source; a BINDING
  // document a record cannot fill is refused here, never accepted with the blank in it. (The receipt row keeps the version's own
  // fingerprint, so the person's later receipts are still matched to the version.)
  const acceptedNow = new Date()
  const fills = new Map(state.documents.map((d) => [d.key, agreement.fillLegalRunTimeFields(d.text, d.key, { ...(state.platformValues ?? {}), ...agreement.subscriberLegalFieldValues({ acceptedAt: acceptedNow }) })]))
  const unfillable = state.documents.filter((d) => d.binding && rows.some((r) => r.tos_version === agreement.legalReceiptVersionKey(d)) && (fills.get(d.key)?.missing.length ?? 1) > 0)
  if (unfillable.length) return { ok: false, error: `${unfillable.map((d) => `${d.title}: ${agreement.legalFieldsMissingSentence(fills.get(d.key)?.missing ?? [])}`).join(" ")}` }
  return {
    ok: true, agreement, state, submission, allBinding: plan.allBinding,
    // The documents this acceptance writes a receipt for (one per document the boxes covered) — what the DG-04 event names.
    documents: state.documents.filter((d) => rows.some((r) => r.tos_version === agreement.legalReceiptVersionKey(d))),
    evidence: {
      via: agreement.PERSON_CLICKWRAP_SUBMISSION, binding_required: state.bindingRequired, all_binding: plan.allBinding,
      acknowledgments: Object.fromEntries(agreement.SIGNUP_ACKNOWLEDGMENT_GROUPS.map((g) => [g, legal.acknowledgments?.[g] === true])),
      documents: plan.groups.flatMap((g) => g.documents.filter((d) => rows.some((r) => r.tos_version === agreement.legalReceiptVersionKey(d))).map((d) => ({ group: g.group, key: d.key, document_id: d.documentId, version: d.versionLabel, sha256: d.sha256, binding: d.binding,
        filled_text_sha256: fills.get(d.key)?.sha256 ?? null, filled_fields: fills.get(d.key)?.fields ?? [], unfilled_fields: (fills.get(d.key)?.missing ?? []).map((m) => m.fieldName) }))),
      offer: { tier: tier.tierName, activation: offer.activation === "paid" ? "paid" : "trial", billing_cycle: offer.billingCycle === "annual" ? "annual" : "monthly", custom_pricing_requested: offer.customPricingRequested === true, renewal_terms: renewalTerms, renewal_terms_sha256: createHash("sha256").update(renewalTerms, "utf8").digest("hex") },
      marketing: "a separate optional choice, recorded on the prospect row — never part of this acceptance",
    },
  }
}

/**
 * WAVE 156 (lane 156O) — THE SHA-256 OF THE TERMS TEXT SERVED FOR A VERSION (directive 156O: version / hash / timestamp).
 * The current version is platform_settings.tos_version (absent row → the same "2026-07-01" default every reader here uses); a
 * REFUSED settings read refuses the acceptance (fail closed). `claimed`, when given, must equal the current version. The text is
 * lib/branding/platform-rights-notice.ts servedTermsDocument — the version plus the /legal notice exactly as /legal renders it
 * (product brand, current UTC year). Nothing here changes which text is published; it records the hash of what is shown.
 */
async function servedTermsHash(svc: any, claimed: string | null): Promise<{ ok: true; version: string; sha256: string } | { ok: false; error: string }> {
  const { data, error } = await svc.from("platform_settings").select("tos_version, product_brand").limit(1).maybeSingle()
  if (error) return { ok: false, error: "The current terms could not be read — your acceptance was NOT recorded. Please try again." }
  const current = String((data as any)?.tos_version ?? "2026-07-01")
  if (claimed !== null && claimed !== current) return { ok: false, error: "These terms are not the current version — reload the page and accept the current terms. Nothing was recorded." }
  const [{ servedTermsDocument }, { resolveProductBrand }] = await Promise.all([import("@/lib/branding/platform-rights-notice"), import("@/lib/platform/product-brand")])
  const text = servedTermsDocument({ tosVersion: current, holder: resolveProductBrand((data as any)?.product_brand)?.name ?? "", year: new Date().getUTCFullYear() })
  if (text === null) return { ok: false, error: "The text of the current terms version could not be resolved — your acceptance was NOT recorded." }
  const { createHash } = await import("node:crypto")
  return { ok: true, version: current, sha256: createHash("sha256").update(text, "utf8").digest("hex") }
}

// TOMBSTONE (wave 159 round Y, lane Y9 — DG-04): upsertTosAcceptance wrote the receipt with an upsert on (email, tos_version) —
// insert-if-absent for the public door, and an OVERWRITE of the person's own earlier receipt (its time, network address, browser
// and fingerprint) from the signed-in banner. Its survivor is appendReceipts above in this file: insert only, the PGRST204 / 42703
// fingerprint fallback kept, an earlier receipt never rewritten. The live unique index it relied on is dropped by owner SQL packet
// supabase/migrations/m1408-legal-acceptance-receipts-are-append-only.sql.

/**
 * READER — the re-prompt gate. Renders as `<TosReacceptanceBanner>` on every
 * dashboard page (app/components/layout/app-shell.tsx, same slot as
 * ImpersonationBanner). platform_tos_acceptances.tos_version /.email were
 * written on every signup and never read anywhere (readerless-write-census)
 * — a version bump on platform_settings.tos_version never reached anyone who
 * had already accepted an older version.
 *
 * TENANT/IDENTITY: the email checked is the SIGNED-IN user's own session
 * email (§4) — never a request body. Non-authenticated callers get
 * needsAcceptance:false so the banner stays silent rather than erroring.
 */
export async function checkCurrentUserTosStatusAction(): Promise<
  { ok: true; needsAcceptance: boolean; currentVersion: string; fingerprint: TosFingerprint; documents?: Array<{ title: string; href: string; versionLabel: string; binding: boolean }>
    /** Legal r4 (P2.4): what THIS person's own click acknowledges (their terms and personal documents). False when the only thing
     *  outstanding is the brokerage's agreement — the banner then shows no accept button, so a click can never loop. */
    personalAcceptance?: boolean
    /** The brokerage's agreement to sign again after a legal-name change. `canSign` only for a seat that may obligate the brokerage
     *  (TENANT_COMMERCE_ADMIN_USER_TYPES); everyone else is told who signs it. */
    agreement?: { title: string; href: string; versionLabel: string; canSign: boolean } | null } | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { ok: true, needsAcceptance: false, currentVersion: "", fingerprint: "none" }

  // WAVE 156 (lane 156O round 3) — THE READER of content_sha256. An acceptance covers what is served only when it names the
  // current version AND its stored hash equals the hash of the text served NOW (servedTermsHash: the version plus the /legal
  // notice as rendered). FAIL DIRECTION, deliberately: anything that cannot be read ASKS AGAIN (needsAcceptance true) — the
  // current terms, the acceptance row — never a pass. A row written before m1066 (hash NULL) keeps the version-only answer and is
  // labeled "not_fingerprinted": never treated as a match, never locked out.
  const svc = createServiceClient()
  const served = await servedTermsHash(svc, null)
  if (!served.ok) return { ok: true, needsAcceptance: true, currentVersion: "", fingerprint: "unreadable" }
  const row = await readTosAcceptance(svc, user.email.trim().toLowerCase(), served.version, served.sha256)
  const fingerprint = tosFingerprint(row, served.sha256)
  // WAVE 159 (lane 159L resumed) — THE DOCUMENT RE-PROMPT. The person's own documents (terms and its policies, the privacy and
  // cookie notices) whose current version label and fingerprint they hold no receipt for are asked again — in production only
  // binding versions, elsewhere the drafts, labeled. Unverifiable documents ask again (fail closed), never pass. The organization's
  // subscription agreement and addendum are re-signed by its signatory on Billing (activateSubscriptionTemplate notifies them).
  const pending = await pendingPersonalDocuments(svc, user.email)
  // Legal r3b (owner, 2026-12-31): a brokerage whose legal name changed since it signed the subscription agreement is asked here to
  // sign it again (on Billing) — the signed copy keeps the name it bound and is never rewritten.
  const renamed = await agreementSignedUnderEarlierName(svc, user.email)
  const legacyNeeds = fingerprint !== "match" && fingerprint !== "not_fingerprinted"
  const personalAcceptance = legacyNeeds || !pending.ok || pending.documents.length > 0
  // Legal r4 (P2.4): only a seat that may obligate the brokerage is offered the agreement's signature (the Billing door refuses
  // anyone else). The seat is the SESSION user's own row; a refused read offers nothing (fail closed).
  let canSign = false
  if (renamed) {
    const { data: seat, error: seatErr } = await svc.from("users").select("user_type").eq("id", user.id).maybeSingle()
    const { isTenantCommerceAdmin } = await import("@/lib/auth/resolve-user-role")
    canSign = !seatErr && !!seat && isTenantCommerceAdmin(seat as { user_type?: string | null })
  }
  return {
    ok: true, needsAcceptance: personalAcceptance || !!renamed, personalAcceptance, currentVersion: served.version, fingerprint,
    documents: pending.ok ? pending.documents : [],
    agreement: renamed ? { title: renamed.title, href: renamed.href, versionLabel: renamed.versionLabel, canSign } : null,
  }
}

/** The active subscription agreement, when this person's brokerage signed it under a legal name its record no longer holds
 *  (lib/legal/subscription-agreement.ts signedLegalNameChanged). The tenant is the one the session's email proves, never a body
 *  field. A read that fails asks nothing of the person here — Billing reads the same record and says what it could not read. */
async function agreementSignedUnderEarlierName(svc: any, email: string): Promise<{ title: string; href: string; versionLabel: string; binding: boolean } | null> {
  const owner = await existingPersonForEmail(svc, email.trim().toLowerCase())
  if (!owner.ok || !owner.brokerageId) return null
  const [{ data: tenant, error: tenantErr }, { data: tpl, error: tplErr }] = await Promise.all([
    svc.from("brokerages").select("name").eq("id", owner.brokerageId).maybeSingle(),
    svc.from("platform_contract_templates").select("id, version_label").eq("contract_type", "subscription_agreement").eq("is_active", true).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ])
  if (tenantErr || tplErr || !tpl) return null
  const { data: sigs, error: sigErr } = await svc.from("tenant_contract_signatures").select("signatory").eq("brokerage_id", owner.brokerageId).eq("template_id", (tpl as { id: string }).id).order("signed_at", { ascending: false }).limit(1)
  if (sigErr || !Array.isArray(sigs) || !sigs.length) return null
  const { signedLegalNameChanged } = await import("@/lib/legal/subscription-agreement")
  const changed = signedLegalNameChanged((sigs[0] as { signatory?: unknown }).signatory, (tenant as { name?: string | null } | null)?.name)
  return changed ? {
    title: `Subscription Agreement — signed as "${changed.signedAs}"; your brokerage's legal name is now "${changed.now}", so it must be signed again on Billing`,
    href: "/dashboard/admin/billing", versionLabel: String((tpl as { version_label?: string | null }).version_label ?? ""), binding: true,
  } : null
}

/** The signed-in person's documents awaiting acknowledgment, with the links the banner shows. */
async function pendingPersonalDocuments(svc: any, email: string): Promise<{ ok: true; documents: Array<{ title: string; href: string; versionLabel: string; binding: boolean; key: string; documentId: string; sha256: string }> } | { ok: false }> {
  const agreement = await import("@/lib/legal/subscription-agreement")
  const state = await agreement.loadLegalDocumentState(svc)
  if (!state.ok) return { ok: false }
  const receipts = await agreement.readLegalReceipts(svc, email, state.documents.filter((d) => d.personal))
  return { ok: true, documents: agreement.documentsNeedingAcknowledgment(state, receipts).map((d) => ({ title: d.title, href: agreement.legalDocumentHref(d), versionLabel: d.versionLabel, binding: d.binding, key: d.key, documentId: d.documentId, sha256: d.sha256 })) }
}

/** How a stored acceptance relates to the text served now. */
type TosFingerprint = "match" | "not_fingerprinted" | "different_text" | "none" | "unreadable"
type TosRowRead = { state: "row"; sha256: string | null } | { state: "none" } | { state: "unreadable" }

/** PURE — the comparison. A stored hash that is not exactly the served one (another text, or a tampered value) is "different_text". */
function tosFingerprint(row: TosRowRead, servedSha256: string): TosFingerprint {
  if (row.state === "unreadable") return "unreadable"
  if (row.state === "none") return "none"
  if (row.sha256 === null) return "not_fingerprinted"
  return row.sha256 === servedSha256 ? "match" : "different_text"
}

/** The person's acceptances of (email, version) — DG-04 keeps EVERY receipt, so there can be several: the bare version, its text
 *  key (termsFingerprintKey) and, once m1408 drops the unique index, repeats. One whose fingerprint is the served one is a match;
 *  only unfingerprinted rows (written before m1066) read "not_fingerprinted"; otherwise the different text is reported. Before
 *  m1066 the hash column is absent (PGRST204 / 42703 refuses the whole read): the rows are re-read without it. Any other refusal is
 *  "unreadable" (fail closed: ask again). */
async function readTosAcceptance(svc: any, email: string, version: string, servedSha256: string): Promise<TosRowRead> {
  const keys = [version, termsFingerprintKey(version, servedSha256)]
  const first = await svc.from("platform_tos_acceptances").select("id, content_sha256").eq("email", email).in("tos_version", keys).limit(100)
  let data = first.data as Array<{ content_sha256?: unknown }> | null, error = first.error
  if (error && (error.code === "PGRST204" || error.code === "42703") && /content_sha256/.test(error.message ?? "")) {
    const again = await svc.from("platform_tos_acceptances").select("id").eq("email", email).in("tos_version", keys).limit(100)
    data = again.data ? (again.data as Array<Record<string, unknown>>).map((r) => ({ ...r, content_sha256: null })) : again.data
    error = again.error
  }
  if (error) return { state: "unreadable" }
  const hashes = (data ?? []).map((r) => (typeof r.content_sha256 === "string" ? r.content_sha256 : null))
  if (!hashes.length) return { state: "none" }
  if (hashes.includes(servedSha256)) return { state: "row", sha256: servedSha256 }
  return { state: "row", sha256: hashes.find((h): h is string => h !== null) ?? null }
}

/** Accept the CURRENT terms version as the signed-in user (session email — §4). */
export async function acceptCurrentTosAsCurrentUserAction(): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { ok: false, error: "Not authenticated" }
  const sessionEmail = user.email.trim().toLowerCase()
  // The receipt names the tenant of the SESSION user; platform staff (no brokerage) have no valid ledger row — their acceptance
  // event is still written to the platform evidence row (below), with no tenant.
  // Wave 159 round Y review (A8): this read used to drop `error`, so a refused seat read became "no tenant" and the acceptance ran
  // without the tenant action ledger and wrote tenant_id null on legal evidence. A refused read, or no seat row at all, now refuses;
  // a null tenant is recorded only when the read SUCCEEDED and the seat genuinely has no brokerage (platform staff).
  const { data: tosUser, error: tosUserErr } = await supabase.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (tosUserErr || !tosUser) return { ok: false, error: "Your account could not be read just now — your acceptance was not recorded. Please try again." }
  const tenantId = typeof tosUser.brokerage_id === "string" && tosUser.brokerage_id ? tosUser.brokerage_id : null
  const run = async (): Promise<{ ok: boolean; error?: string }> => {
    const svc = createServiceClient()
    // WAVE 156 (lane 156O): the current version and the sha256 of its served text, server-side; a refused settings read refuses.
    const served = await servedTermsHash(svc, null)
    if (!served.ok) return { ok: false, error: served.error }
    // WAVE 159 (lane 159L resumed): the person's own click on the banner also acknowledges every document version it listed — one
    // receipt per document, the fingerprint computed here. Unverifiable documents refuse (nothing pretends to pass).
    const pending = await pendingPersonalDocuments(svc, sessionEmail)
    if (!pending.ok) return { ok: false, error: "The current legal documents could not be verified — your acknowledgment was not recorded. Please try again." }
    // DG-04 (wave 159 round Y, Y9): a text that changed under a published version blocks the acceptance before anything is written.
    const observed = await observedLegalVersionConflict(svc, pending.documents)
    if (!observed.ok) return { ok: false, error: "The earlier acceptances of these documents could not be checked — your acknowledgment was not recorded. Please try again." }
    if (observed.conflict) return { ok: false, error: observed.message }
    const { legalReceiptVersionKey } = await import("@/lib/legal/subscription-agreement")
    const hdrs = await headers()
    const ip_address = hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip")
    const user_agent = hdrs.get("user-agent")
    // DG-04: APPEND — a new receipt beside the earlier ones; the person's earlier receipt is never refreshed or rewritten.
    // tosUser above read this id's own users row, so it is a users.id.
    const terms = await appendReceipts(svc, [{ email: sessionEmail, tos_version: served.version, content_sha256: served.sha256, ip_address, user_agent, actor_user_id: user.id }])
    if (terms.error) return { ok: false, error: terms.error.message }
    const documents = pending.documents.length
      ? await appendReceipts(svc, pending.documents.map((d) => ({ email: sessionEmail, tos_version: legalReceiptVersionKey(d), content_sha256: d.sha256, ip_address, user_agent, actor_user_id: user.id })))
      : null
    if (documents?.error) return { ok: false, error: "Your acknowledgment of the updated documents could not be recorded — please try again." }
    const { recordPlatformEvidence } = await import("@/lib/platform/staff-action-gate")
    const recorded = await recordPlatformEvidence({
      actorUserId: user.id, actorEmail: "session:platform-tos-reacceptance", action: "platform_tos.accepted", targetType: "platform_tos_acceptance",
      targetId: terms.stored[0]?.id ?? null,
      details: {
        tos_version: served.version, content_sha256: served.sha256, hash_on_row: terms.hashStored,
        acceptance_event: acceptanceEvent({
          tenantId, actorUserId: user.id, source: "reacceptance_banner", version: served.version, sha256: served.sha256,
          clickEvidence: { via: "the signed-in person's own click on the banner's accept button" },
          documents: pending.documents.map((d) => ({ key: d.key, title: d.title, versionLabel: d.versionLabel, documentId: d.documentId, sha256: d.sha256 })),
          receipts: [terms, ...(documents ? [documents] : [])],
        }),
      },
    })
    if (recorded && (recorded as { ok?: boolean }).ok === false) return { ok: false, error: "Your acceptance was recorded, but its evidence could not be written — please try again." }
    return { ok: true }
  }
  if (!tenantId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction({ brokerageId: tenantId, action: "platform.tos_acceptance.accept", actor: { type: "user", userId: user.id }, subject: { type: "user", id: user.id }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, run)
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This acceptance was not recorded — please try again" }
}

/**
 * READER — the legal acceptance log. platform_tos_acceptances carries no brokerage_id (it records pre-account, platform-wide
 * consent at signup — schema-snapshot.ts confirms no tenant column), so the tenant is never on the row: every scope below is
 * derived from the SESSION, and no argument names a person or a tenant (every export of this file is a public endpoint).
 *
 * WAVE 159 (lane 159L follow-up — who may list legal acceptances):
 *   · "platform" (the default; the ToS Acceptance Log page): PLATFORM staff only (requirePlatformStaff — superadmin/admin/
 *     marketing/support), every row. The read is RECORDED before anything is returned — one superadmin_audit_log row
 *     (recordPlatformEvidence: the staff member, the view, how many rows were shown); a refused record shows nothing (fail closed).
 *   · "mine": the signed-in person's own rows, by the session's own email.
 *   · "tenant": a tenant administrator's own brokerage (requireBrokerageAdmin — the tenant of the session user's own row or
 *     administering grant): the rows of the people on that brokerage's roster, never another brokerage's.
 *   · no session, or a view that is not one of these: nothing.
 * Explicit columns, newest first, capped (a limit outside 1–1000 reads 200).
 *
 * TOMBSTONE (same follow-up): the agreement module was loaded here as `const legal = <condition> ? await import(…) : null`. The
 * coverage ledger (scripts/os-coverage-ledger.ts parseEdges) binds that shape to the WHOLE module, so this read inherited the
 * module's template writes and read as a P0 session write with no receipt. It now binds the two functions it calls by name
 * (loadLegalDocumentState, parseLegalReceiptVersionKey — both read-only); the document state is still loaded only when a receipt
 * row is present.
 */
export async function listTosAcceptancesAction(limit = 200, view: "platform" | "mine" | "tenant" = "platform"): Promise<
  { ok: true; servedSha256: string | null; rows: Array<{ id: string; email: string; tos_version: string; document: string | null; ip_address: string | null; user_agent: string | null; accepted_at: string; content_sha256: string | null; fingerprint: TosFingerprint | "earlier_version" }> }
  | { ok: false; error: string }
> {
  if (view !== "platform" && view !== "mine" && view !== "tenant") return { ok: false, error: "This list does not exist." }
  const cap = typeof limit === "number" && Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 200
  // WHO, from the session FIRST (CLAUDE.md §4 — the gate precedes the service client): platform staff see every row (and are
  // recorded below); anyone else sees only the emails their session reaches.
  let staff: { userId: string; email: string } | null = null
  let sessionUser: { id: string; email: string } | null = null
  if (view === "platform") {
    const guard = await requirePlatformStaff()
    if (!guard.ok) return { ok: false, error: guard.error }
    staff = { userId: guard.userId, email: guard.email }
  } else {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.email) return { ok: false, error: "Not authenticated" }
    sessionUser = { id: user.id, email: user.email }
  }
  const svc = createServiceClient()
  let emails: string[] | null = null
  if (sessionUser) {
    if (view === "mine") emails = [sessionUser.email.trim().toLowerCase()]
    else {
      const { requireBrokerageAdmin } = await import("@/lib/auth/require-brokerage-admin")
      let brokerageId: string
      try { brokerageId = (await requireBrokerageAdmin(svc, sessionUser.id)).brokerageId }
      catch (e) { return { ok: false, error: /^Could not resolve/.test((e as Error)?.message ?? "") ? "Your access could not be checked, so nothing is shown. Please try again." : "Only an administrator of your brokerage can list its acceptances." } }
      // R2C-16 (wave 159, 159F4): the tenant view is the brokerage's own STAFF. A contact's or a vendor's network address and
      // browser are their own (contacts, lenders and vendors are outside the tenant's staff, CLAUDE.md §5) — those seats are
      // left out, and a seat whose type cannot be read is left out too (fail closed).
      const { data: roster, error: rosterErr } = await svc.from("users").select("email, user_type").eq("brokerage_id", brokerageId).limit(1001)
      if (rosterErr) return { ok: false, error: "Your brokerage's people could not be read, so nothing is shown. Please try again." }
      if ((roster ?? []).length > 1000) return { ok: false, error: "Your brokerage has more people than this list can show at once." }
      const staffRows = ((roster ?? []) as Array<{ email?: string | null; user_type?: string | null }>).filter((r) => (r.user_type ? !EXTERNAL_SEAT_USER_TYPES.has(r.user_type) : false))
      emails = [...new Set(staffRows.map((r) => String(r.email ?? "").trim().toLowerCase()).filter(Boolean))]
    }
  }

  // WAVE 156 (lane 156O round 3): the evidence a dispute needs — version, accepted-at and the fingerprint of the accepted text,
  // beside the fingerprint of the text served now. Before m1066 the hash column is absent and the log is read without it.
  const cols = "id, email, tos_version, ip_address, user_agent, accepted_at"
  const page = (sel: string) => {
    const all = svc.from("platform_tos_acceptances").select(sel)
    return (emails ? all.in("email", emails) : all).order("accepted_at", { ascending: false }).limit(cap)
  }
  let { data, error } = await page(`${cols}, content_sha256`)
  if (error && (error.code === "PGRST204" || error.code === "42703") && /content_sha256/.test(error.message ?? "")) ({ data, error } = await page(cols))
  if (error) return { ok: false, error: error.message }
  const served = await servedTermsHash(svc, null)
  // WAVE 159 (lane 159L resumed): a sign-up document receipt (lib/legal/subscription-agreement.ts legalReceiptVersionKey) is
  // classified against THAT document's current version and fingerprint, and shown by its title — never its internal key.
  const raw = (data ?? []) as Array<Record<string, any>>
  const { loadLegalDocumentState, parseLegalReceiptVersionKey } = await import("@/lib/legal/subscription-agreement")
  const docState = raw.some((r) => String(r.tos_version ?? "").includes("@")) ? await loadLegalDocumentState(svc) : null
  const rows = raw.map((r) => {
    const content_sha256 = typeof r.content_sha256 === "string" ? r.content_sha256 : null
    const receipt = parseLegalReceiptVersionKey(String(r.tos_version ?? ""))
    const doc = receipt && docState?.ok ? docState.documents.find((d) => d.key === receipt.key) ?? null : null
    const fingerprint: TosFingerprint | "earlier_version" = receipt
      ? (!docState?.ok ? "unreadable" : !doc || doc.versionLabel !== receipt.versionLabel ? "earlier_version" : tosFingerprint({ state: "row", sha256: content_sha256 }, doc.sha256))
      : !served.ok ? "unreadable"
      : termsVersionOfKey(String(r.tos_version ?? "")) !== served.version ? (content_sha256 ? "earlier_version" : "not_fingerprinted")
      : tosFingerprint({ state: "row", sha256: content_sha256 }, served.sha256)
    const document = receipt ? `${doc?.title ?? "An earlier legal document"} (version ${receipt.versionLabel})` : null
    // DG-04: an older terms receipt keyed by its text ("2026-07-01#…") is shown under its bare version, classified like the others.
    return { id: r.id, email: r.email, tos_version: receipt ? r.tos_version : termsVersionOfKey(String(r.tos_version ?? "")), document, ip_address: r.ip_address ?? null, user_agent: r.user_agent ?? null, accepted_at: r.accepted_at, content_sha256, fingerprint }
  })
  if (staff) {
    // The platform-wide read is evidenced BEFORE it is shown: who read it, which list, how many rows. No row is copied into the
    // record (the acceptances stay on their own table). A refused record refuses the read — "nobody recorded it" never shows.
    const { recordPlatformEvidence } = await import("@/lib/platform/platform-evidence")
    const recorded = await recordPlatformEvidence({
      actorUserId: staff.userId, actorEmail: staff.email, action: "platform_tos.acceptances_listed", targetType: "platform_tos_acceptance", targetId: null,
      details: { view, rows_shown: rows.length, limit: cap },
    })
    if (!recorded.ok) return { ok: false, error: "This read could not be recorded, so nothing is shown. Please try again." }
  }
  return { ok: true, servedSha256: served.ok ? served.sha256 : null, rows }
}
