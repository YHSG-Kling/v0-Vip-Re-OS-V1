"use server"

// ToS ACCEPTANCE TRACKING — a durable record of WHO accepted WHICH terms version
// WHEN (with IP/UA), captured at signup. Current version lives on
// platform_settings.tos_version; acceptance is idempotent per (email, version).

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
 * receipt row in platform_tos_acceptances ("<key>@<version>#<fingerprint prefix>", fingerprint, time, network address, browser), written as
 * insert-if-absent so a receipt is never overwritten, and the evidence row names every document, the boxes, the sentence and
 * whether anything was binding (nothing is, until counsel approves the exact words).
 */
type SignupLegalSubmission = {
  acknowledgments: Record<string, unknown>
  documentVersions: Record<string, unknown>
  via: unknown
  offer: { tier: string; activation: string; billingCycle: string; customPricingRequested?: boolean; shownTerms: string }
}

/** PUBLIC: record a ToS acceptance (idempotent per email+version); with `legal`, the sign-up's document receipts as well. */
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
  if (owner.exists) {
    const { data: { user: sessionUser } } = await (await createClient()).auth.getUser()
    if (!sessionUser?.email || sessionUser.email.trim().toLowerCase() !== email) {
      return { ok: false, error: "This email already has an account — sign in to accept the terms as yourself. Nothing was recorded." }
    }
  }
  // WAVE 156 (lane 156O) — the version the browser names is a CLAIM: it must be the version the platform serves now, and the hash
  // is of the text served for it, computed here (never sent by the browser). An unknown, stale or tampered version is refused.
  const served = await servedTermsHash(svc, version)
  if (!served.ok) return { ok: false, error: served.error }
  // The clickwrap is admitted (or refused, with nothing written) BEFORE any row lands.
  const legal = input.legal ? await admitSignupClickwrap(svc, input.legal) : null
  if (legal && !legal.ok) return { ok: false, error: legal.error }
  const hdrs = await headers()
  const ip_address = hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip")
  const user_agent = hdrs.get("user-agent")
  let documentRows = 0
  if (legal?.ok) {
    const rows = legal.agreement.legalReceiptRows(legal.state, legal.submission, { email, ip_address, user_agent })
    const { error: docErr } = await svc.from("platform_tos_acceptances").upsert(rows, { onConflict: "email,tos_version", ignoreDuplicates: true })
    if (docErr) return { ok: false, error: "Your acceptance of the documents could not be recorded — nothing was created. Please try again." }
    documentRows = rows.length
  }
  const { data: accepted, error, hashStored } = await upsertTosAcceptance(svc, {
    email, tos_version: served.version, ip_address, user_agent,
  }, served.sha256, "insert_if_absent")
  if (error) return { ok: false, error: error.message }
  const { recordPlatformEvidence } = await import("@/lib/platform/staff-action-gate")
  await recordPlatformEvidence({
    actorUserId: null, actorEmail: "public:platform-tos-acceptance", action: "platform_tos.accepted", targetType: "platform_tos_acceptance",
    targetId: ((accepted ?? []) as Array<{ id: string }>)[0]?.id ?? null,
    details: { tos_version: served.version, content_sha256: served.sha256, hash_on_row: hashStored, door: door.basis, ...(legal?.ok ? { legal_documents: legal.evidence } : {}) },
  })
  return legal?.ok ? { ok: true, documents: documentRows, binding: legal.allBinding } : { ok: true }
}

/** Seats outside the tenant's staff (R2C-16): their acceptance evidence is never listed to a tenant administrator. */
const EXTERNAL_SEAT_USER_TYPES: ReadonlySet<string> = new Set(["contact", "vendor"])

/** Whether an email already belongs to a person on this platform (users.email, stored lower-case). Errors are read. */
async function existingPersonForEmail(svc: any, email: string): Promise<{ ok: true; exists: boolean } | { ok: false }> {
  const { data, error } = await svc.from("users").select("id").eq("email", email).limit(1)
  if (error) return { ok: false }
  return { ok: true, exists: Array.isArray(data) && data.length > 0 }
}

/** The admitted clickwrap: the verified document state, the person's submission, and the evidence the receipt row carries. */
async function admitSignupClickwrap(svc: any, legal: SignupLegalSubmission): Promise<
  | { ok: true; agreement: typeof import("@/lib/legal/subscription-agreement"); state: Extract<import("@/lib/legal/subscription-agreement").LegalDocumentState, { ok: true }>; submission: import("@/lib/legal/subscription-agreement").ClickwrapSubmission; allBinding: boolean; evidence: Record<string, unknown> }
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
  return {
    ok: true, agreement, state, submission, allBinding: plan.allBinding,
    evidence: {
      via: agreement.PERSON_CLICKWRAP_SUBMISSION, binding_required: state.bindingRequired, all_binding: plan.allBinding,
      acknowledgments: Object.fromEntries(agreement.SIGNUP_ACKNOWLEDGMENT_GROUPS.map((g) => [g, legal.acknowledgments?.[g] === true])),
      documents: plan.groups.flatMap((g) => g.documents.filter((d) => rows.some((r) => r.tos_version === agreement.legalReceiptVersionKey(d))).map((d) => ({ group: g.group, key: d.key, document_id: d.documentId, version: d.versionLabel, sha256: d.sha256, binding: d.binding }))),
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

/** The acceptance upsert WITH the hash; before m1066 is applied the column is absent and PostgREST refuses the WHOLE write
 *  (PGRST204 / 42703, CLAUDE.md §3) — then the same row is written without it, so an acceptance is never lost. */
async function upsertTosAcceptance(svc: any, row: Record<string, unknown>, sha256: string, mode: "insert_if_absent" | "own_session" = "own_session"): Promise<{ data: unknown; error: { message: string } | null; hashStored: boolean }> {
  // R2C-01 (wave 159, 159F4): a PUBLIC acceptance is insert-if-absent — an existing receipt (its time, network address, browser
  // and fingerprint) is evidence and is never overwritten by whoever submits that email next. Only the person's own signed-in
  // acceptance (acceptCurrentTosAsCurrentUserAction) refreshes their own row.
  // The conflict target is written AT each upsert (after its .from), not hoisted above it: the upsert-conflict-target guard reads
  // the table from the nearest preceding .from literal, and a hoisted literal sat under the platform_settings read instead.
  const ignoreDuplicates = mode === "insert_if_absent"
  const first = await svc.from("platform_tos_acceptances").upsert({ ...row, content_sha256: sha256 }, { onConflict: "email,tos_version", ignoreDuplicates }).select("id")
  const absent = first.error && (first.error.code === "PGRST204" || first.error.code === "42703") && /content_sha256/.test(first.error.message ?? "")
  if (!absent) return { data: first.data, error: first.error, hashStored: !first.error }
  const again = await svc.from("platform_tos_acceptances").upsert(row, { onConflict: "email,tos_version", ignoreDuplicates }).select("id")
  return { data: again.data, error: again.error, hashStored: false }
}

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
  { ok: true; needsAcceptance: boolean; currentVersion: string; fingerprint: TosFingerprint; documents?: Array<{ title: string; href: string; versionLabel: string; binding: boolean }> } | { ok: false; error: string }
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
  const row = await readTosAcceptance(svc, user.email.trim().toLowerCase(), served.version)
  const fingerprint = tosFingerprint(row, served.sha256)
  // WAVE 159 (lane 159L resumed) — THE DOCUMENT RE-PROMPT. The person's own documents (terms and its policies, the privacy and
  // cookie notices) whose current version label and fingerprint they hold no receipt for are asked again — in production only
  // binding versions, elsewhere the drafts, labeled. Unverifiable documents ask again (fail closed), never pass. The organization's
  // subscription agreement and addendum are re-signed by its signatory on Billing (activateSubscriptionTemplate notifies them).
  const pending = await pendingPersonalDocuments(svc, user.email)
  const legacyNeeds = fingerprint !== "match" && fingerprint !== "not_fingerprinted"
  return { ok: true, needsAcceptance: legacyNeeds || !pending.ok || pending.documents.length > 0, currentVersion: served.version, fingerprint, documents: pending.ok ? pending.documents : [] }
}

/** The signed-in person's documents awaiting acknowledgment, with the links the banner shows. */
async function pendingPersonalDocuments(svc: any, email: string): Promise<{ ok: true; documents: Array<{ title: string; href: string; versionLabel: string; binding: boolean; key: string; sha256: string }> } | { ok: false }> {
  const agreement = await import("@/lib/legal/subscription-agreement")
  const state = await agreement.loadLegalDocumentState(svc)
  if (!state.ok) return { ok: false }
  const receipts = await agreement.readLegalReceipts(svc, email, state.documents.filter((d) => d.personal))
  return { ok: true, documents: agreement.documentsNeedingAcknowledgment(state, receipts).map((d) => ({ title: d.title, href: agreement.legalDocumentHref(d), versionLabel: d.versionLabel, binding: d.binding, key: d.key, sha256: d.sha256 })) }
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

/** The acceptance row for (email, version). Before m1066 the hash column is absent (PGRST204 / 42703 refuses the whole read):
 *  the row is re-read without it and reported unfingerprinted. Any other refusal is "unreadable" (fail closed: ask again). */
async function readTosAcceptance(svc: any, email: string, version: string): Promise<TosRowRead> {
  const first = await svc.from("platform_tos_acceptances").select("id, content_sha256").eq("email", email).eq("tos_version", version).maybeSingle()
  let data = first.data, error = first.error
  if (error && (error.code === "PGRST204" || error.code === "42703") && /content_sha256/.test(error.message ?? "")) {
    const again = await svc.from("platform_tos_acceptances").select("id").eq("email", email).eq("tos_version", version).maybeSingle()
    data = again.data ? { ...again.data, content_sha256: null } : again.data
    error = again.error
  }
  if (error) return { state: "unreadable" }
  if (!data) return { state: "none" }
  const h = (data as { content_sha256?: unknown }).content_sha256
  return { state: "row", sha256: typeof h === "string" ? h : null }
}

/** Accept the CURRENT terms version as the signed-in user (session email — §4). */
export async function acceptCurrentTosAsCurrentUserAction(): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { ok: false, error: "Not authenticated" }
  const sessionEmail = user.email
  const run = async (user = { email: sessionEmail }): Promise<{ ok: boolean; error?: string }> => {

  const svc = createServiceClient()
  // WAVE 156 (lane 156O): the current version and the sha256 of its served text, server-side; a refused settings read refuses.
  const served = await servedTermsHash(svc, null)
  if (!served.ok) return { ok: false, error: served.error }

  const hdrs = await headers()
  const { error } = await upsertTosAcceptance(svc, {
    email: user.email.trim().toLowerCase(),
    tos_version: served.version,
    ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
    user_agent: hdrs.get("user-agent"),
  }, served.sha256)
  if (error) return { ok: false, error: error.message }
  // WAVE 159 (lane 159L resumed): the person's own click on the banner also acknowledges every document version it listed — one
  // receipt per document, insert-if-absent, the fingerprint computed here. Unverifiable documents refuse (nothing pretends to pass).
  const pending = await pendingPersonalDocuments(svc, user.email)
  if (!pending.ok) return { ok: false, error: "The current legal documents could not be verified — your acknowledgment was not recorded. Please try again." }
  if (pending.documents.length) {
    const { legalReceiptVersionKey } = await import("@/lib/legal/subscription-agreement")
    const rows = pending.documents.map((d) => ({ email: user.email.trim().toLowerCase(), tos_version: legalReceiptVersionKey(d), content_sha256: d.sha256, ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"), user_agent: hdrs.get("user-agent") }))
    const { error: docErr } = await svc.from("platform_tos_acceptances").upsert(rows, { onConflict: "email,tos_version", ignoreDuplicates: true })
    if (docErr) return { ok: false, error: "Your acknowledgment of the updated documents could not be recorded — please try again." }
  }
  return { ok: true }
  }
  // The receipt names the tenant of the SESSION user; platform staff (no brokerage) have no valid ledger row and accept unrecorded.
  const { data: tosUser } = await supabase.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (!tosUser?.brokerage_id) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction({ brokerageId: tosUser.brokerage_id as string, action: "platform.tos_acceptance.accept", actor: { type: "user", userId: user.id }, subject: { type: "user", id: user.id }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, run)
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
      : r.tos_version !== served.version ? (content_sha256 ? "earlier_version" : "not_fingerprinted")
      : tosFingerprint({ state: "row", sha256: content_sha256 }, served.sha256)
    const document = receipt ? `${doc?.title ?? "An earlier legal document"} (version ${receipt.versionLabel})` : null
    return { id: r.id, email: r.email, tos_version: r.tos_version, document, ip_address: r.ip_address ?? null, user_agent: r.user_agent ?? null, accepted_at: r.accepted_at, content_sha256, fingerprint }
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
