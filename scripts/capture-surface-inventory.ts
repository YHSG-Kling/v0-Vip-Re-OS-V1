#!/usr/bin/env tsx
/**
 * scripts/capture-surface-inventory.ts — WAVE 158 (lane 158J). THE CAPTURE-SURFACE INVENTORY, GENERATED FROM SOURCE.
 *
 * Owner (2026-12-03): "make sure all forms have proper legal terms for tcpa, collection of data, etc." This script FINDS every
 * place the product collects a person's information or records their consent — it is not a hand list — and holds each one to a
 * registry row (CAPTURE_SURFACES, below) that says what is collected and why, where the privacy notice is linked, which consent
 * controls there are and what they are for, the wording version / locale / tenant identity, the way out, the evidence written,
 * retention / deletion, and the DNC / TCPA state. A surface the finder sees and no row covers FAILS
 * (scripts/wave158-j-guard.ts §A). A row whose files are gone is STALE and also fails.
 *
 * HOW A SURFACE IS FOUND (comment-stripped source, scripts/strip-comments.ts — a tombstone is not a call site):
 *   S1 door      — a call of a consent / capture writer: captureConsentedContact, persistContactConsent, recordContactCaptureEvidence,
 *                  recordVoiceConsent, recordDealMobilityClientAuthorization, recordPrivacyNoticeEvidence, submitSellerIntakeAnswers,
 *                  deferSellerIntakeAnswers.
 *   S2 component — <ConsentBoxes (the ONE consent component).
 *   S3 table     — an insert / upsert into a table that holds a person's submitted details or consent (CAPTURE_TABLES).
 *   S4 input     — a .tsx under app/ OUTSIDE the staff areas with an email or telephone input (a public form).
 * DENOMINATOR: every .ts / .tsx file under app/ and lib/ (printed). EXCLUSIONS (printed with their reason): the writers every
 * surface calls (they are infrastructure, each surface is its caller), and the staff areas for S4 only (S1–S3 still scan them).
 *
 * Run: `npx tsx scripts/capture-surface-inventory.ts` (prints the table). `--write` also writes
 * docs/compliance/CAPTURE-SURFACE-INVENTORY.md. `W158J_ROOT` points it at another tree.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs"
import { join, relative, dirname } from "node:path"
import { blankStrings, stripComments } from "./strip-comments"

export const DOOR_CALL = /\b(captureConsentedContact|persistContactConsent|recordContactCaptureEvidence|recordVoiceConsent|recordDealMobilityClientAuthorization|recordPrivacyNoticeEvidence|submitSellerIntakeAnswers|deferSellerIntakeAnswers)\s*\(/
export const COMPONENT = /<ConsentBoxes\b/
export const CAPTURE_TABLES = ["leads", "contact_consent_events", "privacy_acceptances", "newsletter_subscribers", "data_subject_requests", "contract_signatures", "showing_requests", "vendor_applications", "seller_intakes", "agent_voice_consents", "listing_inquiries", "recruit_inquiries", "platform_prospects"] as const
export const TABLE_WRITE = new RegExp(`\\.from\\(\\s*["'\`](${CAPTURE_TABLES.join("|")})["'\`]\\s*\\)\\s*\\.(insert|upsert)\\(`)
export const PUBLIC_INPUT = /type=\{?\s*["'](tel|email)["']/
/** S4 only: staff areas — a staff member typing into the CRM is recorded by the doors it calls (S1/S3), not as a public form. */
export const STAFF_PREFIXES = ["app/dashboard/", "app/admin/", "app/crm/", "app/settings/", "app/mobile/", "app/lifetime-customers/", "app/newsletters/", "app/components/ai-identity/", "app/components/form-wizard/", "app/components/shared/"]
/** The writers every surface calls — infrastructure, never a surface of their own (each surface is its caller). */
export const INFRASTRUCTURE: Readonly<Record<string, string>> = {
  "lib/contact-pipeline/contact-capture.ts": "THE one consented contact creator (C8) — every consented door calls it",
  "lib/kernel/compliance/require-contact-consent.ts": "THE one consent writer and scope reader",
  "lib/kernel/compliance/check-suppression.ts": "the suppression gate and its opt-out writer",
  "lib/privacy/privacy-notice-evidence.ts": "THE one privacy_acceptances writer",
  "lib/did/voice-consent.ts": "THE one voice-consent writer (lane 157G/158G)",
  "app/components/forms/ConsentBoxes.tsx": "THE one consent component",
  "lib/kernel/brokerage-transfer.ts": "the deal-mobility kernel (lane 158A) — its door is app/actions/brokerage-transfer.ts",
}

export interface DetectedSurface { file: string; signals: string[] }

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(p)
  }
  return out
}

/** PURE over text — the signals one file carries (exported so the guard's planted control runs THIS function). */
export function signalsFor(rel: string, source: string): string[] {
  const code = stripComments(source)
  // S1 reads string-blanked source too: a registry sentence that NAMES a door ("captureConsentedContact (lib/…) re-reads…") is
  // not a call of it (CLAUDE.md §2 — measured: lib/kernel/manager-registry.ts was a false S1 until this).
  const codeNoStrings = blankStrings(source)
  const s: string[] = []
  if (DOOR_CALL.test(codeNoStrings)) s.push("S1_door")
  if (COMPONENT.test(code)) s.push("S2_component")
  if (TABLE_WRITE.test(code)) s.push("S3_table")
  if (rel.startsWith("app/") && rel.endsWith(".tsx") && !STAFF_PREFIXES.some((p) => rel.startsWith(p)) && PUBLIC_INPUT.test(code)) s.push("S4_public_input")
  return s
}

export function detectCaptureSurfaces(root: string): { found: DetectedSurface[]; denominator: number; excluded: string[] } {
  const files = [...walk(join(root, "app")), ...walk(join(root, "lib"))]
  const found: DetectedSurface[] = []
  const excluded: string[] = []
  for (const f of files) {
    const rel = relative(root, f).split("\\").join("/")
    const signals = signalsFor(rel, readFileSync(f, "utf8"))
    if (signals.length === 0) continue
    if (INFRASTRUCTURE[rel]) { excluded.push(rel); continue }
    found.push({ file: rel, signals })
  }
  return { found: found.sort((a, b) => a.file.localeCompare(b.file)), denominator: files.length, excluded: excluded.sort() }
}

// ─── THE REGISTRY ──────────────────────────────────────────────────────────────────────────────────────────────────────────
//
// One row per surface. Every REQUIRED field is a plain sentence a reviewer can check against the files. A field the product does
// not have is written as a GAP in `gaps` (never invented). `complete` = no gaps. The manager is the ONE existing manager accountable
// (owner ruling W158-16); data_steward governs the collected personal information on every row.

export type SurfaceCategory =
  | "website" | "landing_page" | "calculator" | "download_qr" | "chat" | "portal" | "seller_intake" | "buyer_search" | "appointment"
  | "newsletter" | "open_house" | "direct_mail_reply" | "checkout_subscription" | "voice_consent" | "esign" | "vendor_onboarding"
  | "privacy_request" | "recruiting" | "ad_and_portal_feed" | "staff_entry" | "account" | "client_authorization"

export interface CaptureSurfaceRow {
  key: string
  label: string
  category: SurfaceCategory
  files: string[]
  collects: string
  purpose: string
  noticeLink: string
  /** Files that MUST carry the notice link (PRIVACY_NOTICE_HREF or its literal) — checked against source, not believed. */
  noticeFiles?: string[]
  consentControls: string
  versionLocaleTenant: string
  optOut: string
  evidence: string
  retention: string
  dncTcpa: string
  manager: "compliance_officer" | "data_steward" | "campaign_orchestrator" | "deal_coordinator" | "listing_concierge" | "shopping_agent" | "ai_isa" | "recruiting_manager" | "finance_manager" | "asset_manager" | "sphere_of_influence"
  gaps: string[]
}

const C15_NOTICE = "ConsentBoxes links /privacy/request#notice (the approved notice, or its PENDING state) — wave 158"
const C15_CONTROLS = "C15: one REQUIRED service-delivery box (contact me about what I asked for) + OPTIONAL marketing box per channel (email · text · call; mail where an address is asked); nothing pre-checked; never bundled with a signature"
const C15_VERSION = (door: string) => `c15:2026-11-01:${door}, en-US, brand = the form owner read SERVER-side (resolveConsentBrand), never the browser's`
const C15_OPT_OUT = "every marketing email: unsubscribe link + List-Unsubscribe; every text: STOP (HELP); privacy tcpa_consent revocation / opt_out_channels 'all' stop every automated promotional text and call (wave 158 decision)"
const C15_EVIDENCE = "contact_consent_events row per ticked box: wording text + hash + version, purposes, channels, source URL, ip / user agent, idempotency key, captured_at; privacy_acceptances notice_shown + tcpa_consent when an approved notice exists"
const RETENTION_DSAR = "deletion / correction on request through the DSAR door (app/privacy/request); no retention period is stated anywhere in the product (owner / counsel — notice_at_collection question)"
const C15_DNC = "texts and calls pass enforceTCPACompliance (DNC fresh scrub, express written consent flag, quiet hours, the wave 158 consent decision); a lead is never texted or called"

export const CAPTURE_SURFACES: readonly CaptureSurfaceRow[] = [
  { key: "qr_landing", label: "QR landing page (download / direct-mail reply)", category: "download_qr",
    files: ["app/qr/[slug]/QRLandingClient.tsx", "app/api/qr/submit/route.ts"],
    collects: "name, email, phone", purpose: "the information the person asked for from a printed piece; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("qr_landing"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "campaign_orchestrator", gaps: [] },
  { key: "lead_magnet", label: "Lead magnet / download forms", category: "download_qr",
    files: ["app/components/lead-magnet-forms/GenericCaptureForm.tsx", "app/components/lead-magnet-forms/HomeValueForm.tsx", "lib/kernel/lead-magnets.ts"],
    collects: "name, email, phone (property address on the home-value magnet)", purpose: "deliver the requested resource; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("lead_magnet"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "campaign_orchestrator", gaps: [] },
  { key: "calculator", label: "Calculators / quizzes", category: "calculator",
    files: ["app/components/calculators/CalculatorArtifact.tsx"],
    collects: "name, email, phone, the calculator inputs", purpose: "send the result the person asked for; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("lead_magnet"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "campaign_orchestrator", gaps: [] },
  { key: "website_forms", label: "Website form builder pages", category: "website",
    files: ["app/forms/[slug]/FormRenderer.tsx"],
    collects: "the fields the tenant configured, at least name and email or phone", purpose: "answer the request the form names; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("web_form"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "campaign_orchestrator", gaps: [] },
  { key: "embed_widget", label: "Embeddable website widget", category: "website",
    files: ["app/embed/[publicId]/embed-widget.tsx", "app/api/embed/capture/route.ts"],
    collects: "name, email, phone, the question", purpose: "answer the question; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("embed_widget"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "campaign_orchestrator", gaps: [] },
  { key: "chat_widget", label: "Website chat widgets", category: "chat",
    files: ["app/widget/[brokerageSlug]/widget-chat-client.tsx", "app/widget/chat/widget-chat-client.tsx", "app/api/widget/capture-lead/route.ts", "app/api/widget/intake/route.ts", "app/api/widget/live-agent-request/route.ts"],
    collects: "name, email, phone, the chat conversation", purpose: "answer the chat / connect a live agent; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("chat_widget"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "ai_isa", gaps: [] },
  { key: "home_value", label: "Home value pages", category: "landing_page",
    files: ["app/home-value/[agentSlug]/home-value-client.tsx", "app/components/home-value/AddressSearchForm.tsx", "app/actions/home-value-lead.ts"],
    collects: "name, email, phone, property address", purpose: "the home value estimate the person asked for; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("home_value"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "listing_concierge", gaps: [] },
  { key: "seller_intake", label: "Seller intake at booking and prep (lane 158E)", category: "seller_intake",
    files: ["app/actions/home-value.ts", "app/components/home-value/ListingAppointmentCard.tsx", "lib/cma/seller-upgrades.ts"],
    collects: "the seller's own statements about the home: upgrades and approximate dates / costs, roof / HVAC / major systems, timing, biggest worry, financing or next-home dependency, access / HOA, video or print preference",
    purpose: "prepare the listing appointment and the CMA narrative (cited as seller-stated); every question is VOLUNTARY — skip, 'I'll send this later' and 'I haven't made any updates' are offered",
    noticeLink: "the booking that opened the intake ran through the home_value / showing C15 door (ConsentBoxes → /privacy/request#notice); the intake screen itself carries no link of its own",
    consentControls: "not a consent: voluntary answers on a tokenized seller link; the contact consent was taken at the booking door (C15 home_value)",
    versionLocaleTenant: "seller_intakes row pinned to the booking's tenant; answers carry provenance (seller vs agent edit, history); en-US",
    optOut: "the seller may defer or skip every question; contact opt-outs as on the booking door", evidence: "seller_intakes (m1241, lane 158E): who answered, when, the door that opened it; agent edits ledgered listing.seller_intake.edit; the seller's own token writes ledgered listing.seller_intake.seller_answer / seller_defer (158E second follow-up); a fresh link ledgered listing.seller_intake.rotate_link",
    retention: RETENTION_DSAR, dncTcpa: "no outbound send happens from the intake itself", manager: "listing_concierge",
    gaps: ["notice at collection: the intake screen does not itself link the privacy notice or say why each answer is asked (the draft notice_at_collection is held)"] },
  { key: "showing_request", label: "Public listing showing requests", category: "appointment",
    files: ["app/components/listing-landing/ShowingRequestForm.tsx", "app/listings/[listingId]/public-showing-form.tsx", "app/actions/listing-landing.ts"],
    collects: "name, email, phone, preferred date / time, notes, representation status", purpose: "confirm the showing the person requested; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("showing_request"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "listing_concierge", gaps: [] },
  { key: "listing_info_request", label: "Public listing 'Request More Information' form", category: "website",
    files: ["app/listings/[listingId]/public-info-form.tsx"],
    collects: "name, email, phone, message", purpose: "answer a question about the listing",
    noticeLink: "links /privacy/request#notice (wave 158)", noticeFiles: ["app/listings/[listingId]/public-info-form.tsx"], consentControls: "NONE — no consent component; the browser inserts into listing_inquiries directly with the public client",
    versionLocaleTenant: "NONE — no wording, no tenant pin (the row carries only listing_id)", optOut: "NONE recorded", evidence: "a listing_inquiries row only (no consent row, no ip / user agent)",
    retention: RETENTION_DSAR, dncTcpa: "no send is made from it; any later outreach would find no consent record (the TCPA gate refuses)", manager: "listing_concierge",
    gaps: ["no consent component (should render ConsentBoxes door 'listing_inquiry' and post to a server door that calls captureConsentedContact)", "writes from the browser with the public client — no server-side tenant pin or evidence"] },
  { key: "outside_agent_showing", label: "Outside (cooperating) agent showing request", category: "appointment",
    files: ["app/listings/[listingId]/outside-agent-showing-form.tsx", "app/actions/outside-agent-showing.ts"],
    collects: "the cooperating agent's name, email, phone, License #, brokerage, client and time", purpose: "schedule a showing for a cooperating agent's client (business contact)",
    noticeLink: "links /privacy/request#notice (wave 158)", noticeFiles: ["app/listings/[listingId]/outside-agent-showing-form.tsx"], consentControls: "not_applicable: a business-to-business scheduling request from a licensed agent; no marketing consent is sought or implied",
    versionLocaleTenant: "server action app/actions/outside-agent-showing.ts pins the listing's tenant", optOut: "no marketing is sent from it", evidence: "the showing request row",
    retention: RETENTION_DSAR, dncTcpa: "no automated promotional contact is made from it", manager: "listing_concierge",
    gaps: [] },
  { key: "agent_profile", label: "Agent public profile contact form", category: "website",
    files: ["app/p/[agentSlug]/profile-lead-capture-form.tsx", "app/actions/agent-public-profile.ts"],
    collects: "name, email, phone, message", purpose: "reply to the message; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("agent_profile"), optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "campaign_orchestrator", gaps: [] },
  { key: "open_house", label: "Open house sign-in, registration and event-day kiosk", category: "open_house",
    files: ["app/open-house/[eventId]/register/registration-form.tsx", "app/open-house/[eventId]/signin/sign-in-kiosk.tsx", "app/dashboard/listings/[id]/open-house/tabs/event-day-tab.tsx", "app/api/open-house/attend/route.ts", "app/actions/seller-open-house.ts"],
    collects: "name, email, phone, answers at the open house", purpose: "follow up on this open house and the homes asked about; optional marketing",
    noticeLink: C15_NOTICE, consentControls: C15_CONTROLS, versionLocaleTenant: C15_VERSION("open_house_kiosk") + " / event_registration", optOut: C15_OPT_OUT, evidence: C15_EVIDENCE, retention: RETENTION_DSAR, dncTcpa: C15_DNC,
    manager: "listing_concierge", gaps: [] },
  { key: "mobile_open_house", label: "Agent mobile open-house panel (staff types a visitor in)", category: "staff_entry",
    files: [], collects: "visitor name, email, phone", purpose: "record a visitor the agent met", noticeLink: "staff entry — the visitor sees no form",
    consentControls: "not_applicable here: the panel calls the open-house automation actions; a visitor's consent is the kiosk's (C15)", versionLocaleTenant: "session tenant", optOut: "as the contact's", evidence: "the open-house visitor row",
    retention: RETENTION_DSAR, dncTcpa: C15_DNC, manager: "listing_concierge", gaps: [] },
  { key: "ad_and_portal_leads", label: "Ad lead forms and portal lead feeds (Facebook / Google lead ads, Zillow-type portals)", category: "ad_and_portal_feed",
    files: ["lib/ads/ad-lead-intake.ts", "lib/lead-pipeline/portal-lead-intake.ts"],
    collects: "what the provider's form collected: name, email, phone, the provider's consent wording when it sends one", purpose: "respond to the inquiry the person sent through the ad or portal",
    noticeLink: "the PROVIDER's form shows its own notice; the platform cannot add a link to it", consentControls: "the provider's consent wording is recorded verbatim through captureConsentedContact when the feed carries it; absent wording records no consent",
    versionLocaleTenant: "the provider's submission id is the idempotency evidence; tenant = the ad account's / feed's owning brokerage", optOut: C15_OPT_OUT, evidence: "contact_consent_events with the provider's wording, or none",
    retention: RETENTION_DSAR, dncTcpa: C15_DNC, manager: "campaign_orchestrator", gaps: [] },
  { key: "showingtime_feed", label: "ShowingTime showing feed", category: "ad_and_portal_feed",
    files: ["lib/showings/showingtime-ingest.ts"],
    collects: "showing agent and time details sent by ShowingTime", purpose: "record showings booked through ShowingTime", noticeLink: "the provider's own (ShowingTime's)",
    consentControls: "not_applicable: a provider feed of business scheduling data; no consumer consent is recorded or implied", versionLocaleTenant: "the feed's tenant mapping",
    optOut: "no marketing is sent from it", evidence: "showing_requests row from the feed", retention: RETENTION_DSAR, dncTcpa: "no automated promotional contact is made from it",
    manager: "listing_concierge", gaps: [] },
  { key: "visitor_email_capture", label: "Consented visitor email capture (first-party telemetry)", category: "website",
    files: ["lib/lead-intelligence/visitor-email-capture.ts"],
    collects: "an email a visitor typed WITH its consent artifact", purpose: "recognise a returning first-party visitor in the tenant that holds them (lane 157I)",
    noticeLink: "inherits the capturing form's C15 link", consentControls: "an email is stored only with its consent row (m706: consent_event_id required)", versionLocaleTenant: "the capture door's tenant; consent row versioned",
    optOut: "website_tracking / 'all' in opt_out_channels and Global Privacy Control stop any new person link", evidence: "behavioral_signals.consent_event_id → contact_consent_events",
    retention: RETENTION_DSAR, dncTcpa: "no send is made from it", manager: "data_steward", gaps: [] },
  { key: "newsletter", label: "Newsletter subscribers", category: "newsletter",
    files: ["lib/content/newsletter-enrollment.ts", "app/actions/ai-newsletter.ts"],
    collects: "subscriber email and name", purpose: "send the tenant's newsletter", noticeLink: "NONE — staff add subscribers; no public subscribe form was found",
    consentControls: "no consent row is written when staff add or import a subscriber", versionLocaleTenant: "session tenant", optOut: "every newsletter carries an unsubscribe link (assembleEmail) and honours it",
    evidence: "newsletter_subscribers row only", retention: RETENTION_DSAR, dncTcpa: "email only", manager: "campaign_orchestrator",
    gaps: ["a staff-added subscriber carries no record of how or when the person agreed to the newsletter (CAN-SPAM permits opt-out; the owner decides whether opt-in evidence is required — draft email_marketing_opt_in is held)"] },
  { key: "voice_clone_consent", label: "Voice-clone owner consent (lanes 157G / 158G)", category: "voice_consent",
    files: ["app/api/elevenlabs/voice-clone/route.ts", "app/actions/twin-studio.ts"],
    collects: "the agent's voice recording and their consent to named uses", purpose: "let the agent's cloned voice speak for the uses they ticked",
    noticeLink: "staff (agent) surface — the consent card shows the wording version and its pending approval",
    consentControls: "the voice owner's own box + the uses they tick; provider challenge (D-ID phrase / ElevenLabs captcha) recorded; never the contact's consent and never the reverse (consentKindSatisfies)",
    versionLocaleTenant: "voice-consent-2026-11-30.pending (lib/did/contract.ts), provider challenge version, tenant from the session", optOut: "withdraw → revokeClonedVoiceEverywhere (rows, cache, provider task)",
    evidence: "agent_voice_consents (m1125 + m1261)", retention: "until withdrawn; withdrawal purges cached narration", dncTcpa: "an AI-voice call to a CONTACT still needs the contact's own artificial-voice consent (TCPA gate, wave 158)",
    manager: "compliance_officer", gaps: [] },
  { key: "deal_mobility_authorization", label: "Client authorization for a deal to move with a departing agent (lane 158A)", category: "client_authorization",
    files: ["app/actions/brokerage-transfer.ts"],
    collects: "a reference to the client's own signed or written authorization", purpose: "record that the client authorized the move (W158-02)",
    noticeLink: "staff surface — the client's authorization is their own document", consentControls: "a person records it from the client's signed or written authorization; a model's output is refused",
    versionLocaleTenant: "evidence_ref + recorded_by + time, on the case of the two brokerages; no wording of the platform's own", optOut: "the case can be held / retained; the authorization is evidence, not a marketing consent",
    evidence: "deal mobility case client_authorization", retention: "kept with the case (brokerage legal retention survives an agent exit)", dncTcpa: "not a communication consent",
    manager: "deal_coordinator", gaps: [] },
  { key: "tcpa_panel", label: "Staff TCPA consent panel", category: "staff_entry",
    files: ["app/actions/tcpa-compliance.ts"],
    collects: "a staff member's record of a contact's consent or opt-out", purpose: "record consent given or withdrawn outside a form (phone call, in person)",
    noticeLink: "staff surface", consentControls: "staff record the person's own words; an opt-out writes a withdrawal that supersedes the grant", versionLocaleTenant: "session tenant; the wording the staff member recorded",
    optOut: "this IS an opt-out door", evidence: "contact_consent_events (supersedes pointer) + contacts.tcpa_*", retention: RETENTION_DSAR, dncTcpa: C15_DNC, manager: "compliance_officer", gaps: [] },
  { key: "self_book", label: "Appointment self-booking", category: "appointment",
    files: ["lib/kernel/self-book.ts"],
    collects: "the booking person's name, email, phone and chosen time", purpose: "book and confirm the appointment",
    noticeLink: "NONE found on the booking path", consentControls: "transactional only: confirmations and reminders for the appointment the person booked (TCPA transactional); no marketing consent is taken or implied",
    versionLocaleTenant: "the booking link's tenant", optOut: "reminder texts honour STOP", evidence: "the booking row", retention: RETENTION_DSAR, dncTcpa: "reminders go as transactional through the TCPA gate (DNC and quiet hours still apply)",
    manager: "deal_coordinator", gaps: ["no privacy notice link on the booking path"] },
  { key: "dsar", label: "Privacy request (DSAR) form", category: "privacy_request",
    files: ["app/privacy/request/dsar-form.tsx", "app/actions/privacy/data-subject-requests.ts"],
    collects: "the requester's email, name, request type and details", purpose: "fulfil a privacy request", noticeLink: "the page itself shows the privacy notice (or its PENDING state) — wave 158",
    consentControls: "not_applicable: a request, not a consent", versionLocaleTenant: "platform page; the request is matched to the tenants that hold the person", optOut: "an opt-out request revokes privacy consents (revokeContactPrivacyConsents)",
    evidence: "data_subject_requests row", retention: "kept as the record of the request", dncTcpa: "not a communication consent", manager: "data_steward", gaps: [] },
  { key: "recruiting", label: "Brokerage recruiting page inquiry", category: "recruiting",
    files: ["app/recruiting/[brokerageSlug]/recruiting-client.tsx"],
    collects: "the agent's name, email, phone, production details and message", purpose: "the brokerage replies about joining",
    noticeLink: "links /privacy/request#notice (wave 158)", noticeFiles: ["app/recruiting/[brokerageSlug]/recruiting-client.tsx"], consentControls: "NONE — no consent box; no marketing consent is recorded", versionLocaleTenant: "the recruiting page's brokerage",
    optOut: "NONE recorded", evidence: "the recruit inquiry row only", retention: RETENTION_DSAR, dncTcpa: "any automated text or call would find no consent record (the TCPA gate refuses)", manager: "recruiting_manager",
    gaps: ["no consent control for follow-up texts / calls to the applicant"] },
  { key: "platform_prospect", label: "Platform demo request and get-started prospect forms", category: "checkout_subscription",
    files: ["app/demo/demo-request-form.tsx", "app/get-started/get-started-form.tsx", "lib/platform/prospect-capture.ts"],
    collects: "the business prospect's name, email, company and message", purpose: "the platform replies about a demo / trial",
    noticeLink: "NONE", consentControls: "NONE — no consent box", versionLocaleTenant: "platform scope (no tenant)", optOut: "NONE recorded", evidence: "platform prospect row only",
    retention: RETENTION_DSAR, dncTcpa: "email follow-up only", manager: "data_steward",
    gaps: ["no privacy notice link", "no marketing consent control"] },
  { key: "brokerage_signup", label: "Brokerage sign-up and subscription checkout", category: "checkout_subscription",
    files: ["app/get-started/trial-funnel-form.tsx"],
    collects: "account holder name, email, company; payment through the payment provider's own page", purpose: "create the subscription account",
    noticeLink: "links /privacy/request#notice beside the terms acceptance (wave 158); the terms acceptance is recorded with its content hash (app/actions/public/tos-acceptance.ts)", noticeFiles: ["app/get-started/trial-funnel-form.tsx"], consentControls: "terms of service acceptance (its own writer, version + hash); no marketing consent is bundled with it",
    versionLocaleTenant: "tos_version + content_sha256; platform scope", optOut: "account emails are transactional", evidence: "platform_tos_acceptances",
    retention: "kept as the contract record", dncTcpa: "not a consumer marketing surface", manager: "finance_manager",
    gaps: [] },
  { key: "account_login", label: "Account and portal sign-in", category: "account",
    files: ["app/login/page.tsx", "app/portal/login/page.tsx"],
    collects: "email (and password / magic link)", purpose: "authenticate an existing account", noticeLink: "the portal sign-in links /privacy/request#notice (wave 158); the staff sign-in does not", noticeFiles: ["app/portal/login/page.tsx"],
    consentControls: "not_applicable: authentication, not collection for a new purpose", versionLocaleTenant: "the account's tenant", optOut: "not applicable", evidence: "the auth provider's records",
    retention: "for the life of the account", dncTcpa: "not applicable", manager: "data_steward",
    gaps: ["the staff sign-in page (app/login/page.tsx) has no privacy notice link"] },
  { key: "portal", label: "Client portal: settings, referrals, shared search", category: "portal",
    files: ["app/components/portal/PortalSettingsPage.tsx", "app/actions/portal-settings.ts","app/portal/[contactId]/referrals/referral-form.tsx", "app/portal/[contactId]/search/ShareWithFamilyCard.tsx", "app/components/portal/CollaborativeSearchDashboard.tsx"],
    collects: "the client's own preferences; a REFERRED person's or a family member's name, email, phone", purpose: "manage the client's preferences; pass a referral; share a search",
    noticeLink: "the referral form links /privacy/request#notice (wave 158); settings and share-with-family do not", noticeFiles: ["app/portal/[contactId]/referrals/referral-form.tsx"], consentControls: "the client's own preferences page holds their channel opt-outs; a referred / invited third party gives NO consent through someone else's form — none is recorded or implied",
    versionLocaleTenant: "the portal seat's tenant", optOut: "the settings page writes the client's channel preferences", evidence: "the preference / referral / invitation rows",
    retention: RETENTION_DSAR, dncTcpa: "a referred person has no consent record, so the TCPA gate refuses automated texts and calls to them", manager: "sphere_of_influence",
    gaps: ["settings and share-with-family carry no privacy notice link", "a referred person is contacted without a notice of how their details were obtained (owner / counsel)"] },
  { key: "privacy_notice_evidence", label: "Privacy notice shown / acknowledged / consented / revoked (m1185 door)", category: "privacy_request",
    files: ["app/actions/privacy/privacy-notice.ts"],
    collects: "which approved notice version a contact saw and what they did with it", purpose: "evidence of the notice at collection and of each privacy consent and its revocation",
    noticeLink: "this door IS the notice record; it refuses unless an approved, active privacy notice exists (PENDING today)",
    consentControls: "notice_shown / acknowledged / consented / revoked per consent kind (tcpa_consent among them); the TCPA gate reads tcpa_consent revocation (wave 158)",
    versionLocaleTenant: "the approved template's version + content hash; tenant from the session / the contact's brokerage", optOut: "evidence_kind 'revoked' — read by the wave 158 promotional-contact decision",
    evidence: "privacy_acceptances (append-only, version pinned)", retention: RETENTION_DSAR, dncTcpa: "a revoked tcpa_consent stops every automated promotional text and call", manager: "data_steward", gaps: [] },
  { key: "esign_packets", label: "E-signature packets (transaction documents, commission and agent agreements)", category: "esign",
    files: ["app/actions/transaction-document-signatures.ts", "app/actions/admin/commission-agreement.ts", "lib/agreements/agent-agreements.ts"],
    collects: "signer names, emails, signatures, through the e-sign provider", purpose: "execute the documents of a deal or an agent's agreement",
    noticeLink: "the e-sign provider's own signing ceremony (DocuSign / Google eSignature) shows its notice; the platform adds no link",
    consentControls: "signing is the provider's ceremony; no marketing consent is bundled with a signature (C15 rule); forms come only from approved / licensed packet sources (formStandingFinding — never an AI-invented clause)",
    versionLocaleTenant: "the packet's form version and source; tenant from the session; ledgered esign.* (LEGAL)", optOut: "not a marketing surface",
    evidence: "contract_signatures + the provider envelope id", retention: "kept with the transaction file (brokerage legal retention)", dncTcpa: "not a communication consent", manager: "deal_coordinator",
    gaps: ["the electronic-records consumer disclosure is left to the provider's ceremony — not verified in this tree"] },
  { key: "internal_pipelines", label: "Internal record writers (lead pipeline, promotion, CRM, staff and AI-ISA showing scheduling)", category: "staff_entry",
    files: ["lib/lead-pipeline/pipeline-processor.ts", "lib/lead-promotion/lead-promoter.ts", "lib/kernel/crm.ts", "app/actions/showings.ts", "lib/ai-isa/convert-buyer-lead-on-intent.ts"],
    collects: "nothing new from the person: rows built from a submission or conversation already captured at a door above", purpose: "route and work what a door captured",
    noticeLink: "not_applicable — the person saw the notice (or not) at the originating door", consentControls: "not_applicable — consent is the originating door's record; these writers never create or widen one",
    versionLocaleTenant: "the originating row's tenant", optOut: "the contact's recorded opt-outs, read by every send gate", evidence: "the lead / showing row, linked to its source",
    retention: RETENTION_DSAR, dncTcpa: C15_DNC, manager: "data_steward", gaps: [] },
  { key: "platform_prospect_sourcing", label: "Platform prospect sourcing and referrals (agents / brokerages the platform sells to)", category: "recruiting",
    files: ["lib/platform/prospect-sourcer.ts", "lib/recruit-pipeline/recruit-processor.ts", "app/actions/superadmin/subscriber-referrals.ts"],
    collects: "public handles / names / emails of business prospects with their source URL; referred prospects' details", purpose: "platform staff reach business prospects (nothing auto-sends)",
    noticeLink: "NONE — the sourced person sees no notice", consentControls: "not a consent surface: nothing auto-sends; staff engage in the public thread",
    versionLocaleTenant: "platform scope; the source URL is kept", optOut: "NONE recorded for a sourced prospect", evidence: "platform_prospects row with source",
    retention: RETENTION_DSAR, dncTcpa: "no automated text or call is made; any would find no consent record", manager: "data_steward",
    gaps: ["a sourced or referred business prospect is never told how their details were obtained, and has no recorded way out (owner / counsel: notice-at-collection for indirectly collected data)"] },
  { key: "showing_feedback", label: "Showing feedback form (tokenized)", category: "appointment",
    files: ["app/showings/feedback/[token]/feedback-form.tsx"],
    collects: "the showing agent's feedback and email", purpose: "pass showing feedback to the listing agent and seller", noticeLink: "NONE",
    consentControls: "not_applicable: business feedback from a showing agent", versionLocaleTenant: "the token's showing and tenant", optOut: "no marketing is sent from it",
    evidence: "the feedback row", retention: RETENTION_DSAR, dncTcpa: "not applicable", manager: "listing_concierge",
    gaps: ["no privacy notice link"] },
]

export interface InventoryResult {
  found: DetectedSurface[]
  denominator: number
  excluded: string[]
  unregistered: DetectedSurface[]
  staleFiles: Array<{ key: string; file: string }>
  /** A row that CLAIMS a notice link or the C15 component its files do not carry. */
  unverified: Array<{ key: string; claim: string }>
  rows: Array<CaptureSurfaceRow & { complete: boolean; missing: string[] }>
}

export const NOTICE_LINK_IN_SOURCE = /PRIVACY_NOTICE_HREF|["'`]\/privacy\/request#notice["'`]/

const REQUIRED: Array<keyof CaptureSurfaceRow> = ["collects", "purpose", "noticeLink", "consentControls", "versionLocaleTenant", "optOut", "evidence", "retention", "dncTcpa"]

/** PURE over the found list — the row each file belongs to, and what each row is missing. */
export function judgeInventory(root: string, found: DetectedSurface[], rows: readonly CaptureSurfaceRow[] = CAPTURE_SURFACES): Pick<InventoryResult, "unregistered" | "staleFiles" | "unverified" | "rows"> {
  const covered = new Set(rows.flatMap((r) => r.files))
  const unregistered = found.filter((f) => !covered.has(f.file))
  const staleFiles = rows.flatMap((r) => [...r.files, ...(r.noticeFiles ?? [])].filter((f) => !existsSync(join(root, f))).map((file) => ({ key: r.key, file })))
  const read = (f: string) => (existsSync(join(root, f)) ? stripComments(readFileSync(join(root, f), "utf8")) : "")
  const unverified: Array<{ key: string; claim: string }> = []
  for (const r of rows) {
    for (const f of r.noticeFiles ?? []) if (!NOTICE_LINK_IN_SOURCE.test(read(f))) unverified.push({ key: r.key, claim: `notice link in ${f}` })
    // A C15 row's notice IS ConsentBoxes' link: at least one of its files must render the one component, and the component must link.
    if (r.noticeLink === C15_NOTICE) {
      if (!r.files.some((f) => COMPONENT.test(read(f)))) unverified.push({ key: r.key, claim: "renders <ConsentBoxes" })
      if (!NOTICE_LINK_IN_SOURCE.test(read("app/components/forms/ConsentBoxes.tsx"))) unverified.push({ key: r.key, claim: "ConsentBoxes links the notice" })
    }
  }
  const judged = rows.map((r) => {
    const missing = REQUIRED.filter((k) => !String(r[k] ?? "").trim() || /^NONE\b/.test(String(r[k])))
    return { ...r, missing: missing.map(String), complete: missing.length === 0 && r.gaps.length === 0 }
  })
  return { unregistered, staleFiles, unverified, rows: judged }
}

export function runInventory(root: string): InventoryResult {
  const d = detectCaptureSurfaces(root)
  return { ...d, ...judgeInventory(root, d.found) }
}

function markdown(r: InventoryResult): string {
  const complete = r.rows.filter((x) => x.complete)
  const lines = [
    "# Capture-surface inventory (generated)",
    "",
    "Generated by `npx tsx scripts/capture-surface-inventory.ts --write` (wave 158, lane 158J). Do not hand-edit: change the registry in the script and regenerate.",
    "",
    `- Files scanned (denominator): **${r.denominator}** (.ts / .tsx under app/ and lib/)`,
    `- Files carrying a capture signal: **${r.found.length}**, grouped into **${r.rows.length}** registered surfaces`,
    `- Surfaces with every required element and no gap: **${complete.length} / ${r.rows.length}**`,
    `- Unregistered capture files: **${r.unregistered.length}**; stale registry files: **${r.staleFiles.length}**; claims the source does not carry: **${r.unverified.length}**`,
    "- Verified against source, not believed: every `noticeFiles` entry carries the notice link, and every C15 row renders `<ConsentBoxes` (which links the notice). The other fields are sentences a reviewer checks.",
    `- Excluded (infrastructure writers every surface calls): ${r.excluded.map((e) => `\`${e}\``).join(", ") || "none"}`,
    "- S4 (public input) skips the staff areas: " + STAFF_PREFIXES.map((p) => `\`${p}\``).join(", "),
    "- Blind spots: a capture that writes through a table not in CAPTURE_TABLES and calls none of the doors, renders no consent component and has no email / tel input (e.g. a plain text field asking for a phone number) is not found; an `<input>` typed through a variable is not found.",
    "",
    "| Surface | Category | Manager | Complete | Gaps |",
    "|---|---|---|---|---|",
    ...r.rows.map((x) => `| ${x.label} (\`${x.key}\`) | ${x.category} | ${x.manager} | ${x.complete ? "yes" : "NO"} | ${[...x.missing.map((m) => `missing ${m}`), ...x.gaps].join("; ").replace(/\|/g, "/") || "—"} |`),
    "",
    "## Rows",
    "",
    ...r.rows.flatMap((x) => [
      `### ${x.label} (\`${x.key}\`)`,
      "",
      `- Files: ${x.files.map((f) => `\`${f}\``).join(", ") || "(none of its own)"}`,
      `- Collects: ${x.collects}`,
      `- Why: ${x.purpose}`,
      `- Privacy notice: ${x.noticeLink}`,
      `- Consent controls: ${x.consentControls}`,
      `- Version / locale / tenant: ${x.versionLocaleTenant}`,
      `- Opt-out: ${x.optOut}`,
      `- Evidence written: ${x.evidence}`,
      `- Retention / deletion: ${x.retention}`,
      `- DNC / TCPA: ${x.dncTcpa}`,
      `- Accountable manager: ${x.manager} (data_steward governs the collected personal information)`,
      `- Gaps: ${x.gaps.join("; ") || "none"}`,
      "",
    ]),
  ]
  return lines.join("\n")
}

if (process.argv[1] && /capture-surface-inventory\.ts$/.test(process.argv[1])) {
  const root = process.env.W158J_ROOT || process.cwd()
  const r = runInventory(root)
  console.log(`denominator ${r.denominator} files · ${r.found.length} capture files · ${r.rows.length} surfaces · ${r.rows.filter((x) => x.complete).length} complete`)
  console.log(`excluded: ${r.excluded.join(", ")}`)
  for (const u of r.unregistered) console.log(`UNREGISTERED ${u.file} [${u.signals.join(",")}]`)
  for (const s of r.staleFiles) console.log(`STALE ${s.key}: ${s.file}`)
  for (const u of r.unverified) console.log(`UNVERIFIED ${u.key}: ${u.claim}`)
  for (const x of r.rows) console.log(`${x.complete ? "COMPLETE  " : "INCOMPLETE"} ${x.key}${x.complete ? "" : ` — ${[...x.missing.map((m) => `missing ${m}`), ...x.gaps].join("; ")}`}`)
  if (process.argv.includes("--write")) {
    const out = join(root, "docs/compliance/CAPTURE-SURFACE-INVENTORY.md")
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, markdown(r) + "\n")
    console.log(`wrote ${relative(root, out)}`)
  }
}
