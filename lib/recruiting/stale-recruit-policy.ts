// ─── STALE-RECRUIT POLICY (Recruiting Manager reaper) ────────────────────────
// Pure policy for the Recruiting Manager's "a recruit went cold in
// the pipeline" failure: a recruit in an ACTIVE stage that hasn't moved in a
// stage-weighted window. An extended offer going silent is urgent; a cold prospect
// is not — so the fuse scales with how far along (and how perishable) the stage is.
//
// Pure → unit-testable (scripts/stale-recruit-reaper-simulator.ts; the wave 159 journey / contact / retention rules below:
// scripts/wave159-i-guard.ts). Its one import is 159T's contact-type map, itself pure (a type-only import) — so this stays a leaf.

import { classifyContactType } from "@/lib/contact-types"

// recruits.status CHECK = prospect | contacted | interviewing | offer_extended |
// joined | declined. joined/declined are terminal — never stale.
// Days of no movement before the recruit is flagged, by stage.
export const RECRUIT_STAGE_SLA_DAYS: Record<string, number> = {
  offer_extended: 5,   // an extended offer going silent is the most perishable
  interviewing: 10,
  contacted: 14,
  prospect: 30,        // a cold prospect is low-urgency
}

export type StaleRecruitAction = "keep" | "escalate"

export interface StaleRecruitInput {
  status: string | null | undefined
  /** updated_at — last pipeline movement. */
  updatedAt: string | null | undefined
  /** Caller passes "now" so the policy stays deterministic/testable. */
  now: Date
}

export function slaDaysForStage(status: string | null | undefined): number | null {
  const s = (status ?? "").toLowerCase().trim()
  return s in RECRUIT_STAGE_SLA_DAYS ? RECRUIT_STAGE_SLA_DAYS[s] : null
}

/**
 * WAVE 153 (lane 153I — owner ruling 17, "check that … recruitment works properly"): THE recruits.status vocabulary, ONE
 * spelling (it mirrors the live CHECK, scripts/check-vocabularies.ts recruits.status). app/api/recruiting/advance-stage
 * kept its own copy (VALID_STATUSES) — now it validates against this.
 */
export const RECRUIT_STATUSES = ["prospect", "contacted", "interviewing", "offer_extended", "joined", "declined"] as const

/**
 * May a recruit's stage move from → to? Every tenant runs its own recruiting process, so the active stages move freely in
 * either direction (no universal linear flow is imposed). ONE hard rule: a PROVISIONED recruit (recruits.provisioned —
 * app/api/recruiting/provision-agent made a working, billed seat for them) is an AGENT now, so its stage stays "joined".
 * Moving it back to prospect / declined made the pipeline report a lost candidate while the seat kept billing and the
 * person kept working; ending the relationship is the seat's own offboarding (lib/agents/agent-deactivation.ts), never a
 * recruiting stage. Pure.
 */
export function recruitStageChange(input: { from: string | null | undefined; to: string; provisioned: boolean }): { ok: true } | { ok: false; reason: string } {
  const to = (input.to ?? "").trim()
  if (!(RECRUIT_STATUSES as readonly string[]).includes(to)) return { ok: false, reason: `"${to}" is not a recruiting stage` }
  if (input.provisioned && to !== "joined") {
    return { ok: false, reason: "This person already joined and has a working seat, so their recruiting stage stays Joined. To end their seat, use the agent's offboarding in Team settings." }
  }
  return { ok: true }
}

export function classifyStaleRecruit(input: StaleRecruitInput): StaleRecruitAction {
  const sla = slaDaysForStage(input.status)
  if (sla === null) return "keep" // terminal / unknown stage
  if (!input.updatedAt) return "keep"

  const moved = Date.parse(input.updatedAt)
  if (Number.isNaN(moved)) return "keep"

  const ageDays = (input.now.getTime() - moved) / (24 * 60 * 60 * 1000)
  return ageDays >= sla ? "escalate" : "keep"
}

/**
 * WAVE 156 (lane 156K) — WHO MAY BECOME A RECRUITING PROSPECT. Pure.
 *
 * Three doors file a `recruits` row: the public recruiting page (app/recruiting/[brokerageSlug]/actions.ts), the scraped-signal
 * promotion (lib/recruit-pipeline/recruit-processor.ts) and the business-card scan (which already refuses a colleague). The
 * public page and the promotion filed a NEW prospect for anyone: a person this brokerage SUSPENDED came back as a fresh
 * prospect (and the weekly recruit-outreach sweep then drafted outreach to them); a recruit who DECLINED — the pipeline's one
 * "stop" — came back as a new prospect; a current member was "recruited" into their own brokerage; and the public page filed a
 * second row for someone already in the pipeline. Ending or restoring a seat is the user's own reactivation
 * (app/actions/admin/update-user.ts, seat-gated), never a recruiting stage. A person at ANOTHER brokerage is a legitimate recruit.
 */
export type RecruitIntakeReason = "suspended_member" | "current_member" | "declined_recruit" | "existing_recruit"
export type RecruitIntakeVerdict = { admit: true } | { admit: false; reason: RecruitIntakeReason; recruitId: string | null }

export interface RecruitIntakeFacts {
  brokerageId: string
  /** The users row holding this email, if any (users.email is unique platform-wide). */
  member: { brokerageId: string | null; status: string | null; userType: string | null } | null
  /** This tenant's recruits rows for the same person (by email, or by full name when no email is known). */
  recruits: Array<{ id: string; status: string | null }>
}

/** A portal CONTACT or a VENDOR seat of this tenant is a client / a vendor, not a member — the same line the business-card
 *  scan draws (app/actions/business-card/business-card-actions.ts isExistingTenantMember). */
export const RECRUIT_INTAKE_NON_MEMBER_SEATS: readonly string[] = ["contact", "vendor"]

export function recruitIntakeVerdict(f: RecruitIntakeFacts): RecruitIntakeVerdict {
  if (f.member && f.member.brokerageId === f.brokerageId && !RECRUIT_INTAKE_NON_MEMBER_SEATS.includes(String(f.member.userType ?? "").toLowerCase())) {
    return { admit: false, reason: String(f.member.status ?? "").toLowerCase() === "suspended" ? "suspended_member" : "current_member", recruitId: null }
  }
  const declined = f.recruits.find((r) => r.status === "declined")
  if (declined) return { admit: false, reason: "declined_recruit", recruitId: declined.id }
  if (f.recruits.length > 0) return { admit: false, reason: "existing_recruit", recruitId: f.recruits[0].id }
  return { admit: true }
}

// ─── WAVE 159 (lane 159I) — A RECRUIT BECOMES AN AGENT, NEVER A CONSUMER CONTACT ─────────────────────────────────────────────
// Owner: "recruiting would never be a contact, it would be an agent." Directive 159I: Recruit prospect → applicant → screened
// candidate → invited/approved agent or team seat, with consent and a license check; never entered in the consumer Contact tables
// to reuse a CRM sequence; the word "recruit" never automatically entails a customer sales campaign. All pure (the module's one
// import, 159T's contact-type map, is pure too).

/** The journey, in the words a person reads. One row per recruits.status (the live CHECK) — joined splits on `provisioned`. */
export const RECRUIT_JOURNEY: ReadonlyArray<{ step: number; status: string; label: string; next: string }> = [
  { step: 1, status: "prospect", label: "Recruit prospect", next: "Reach out and ask whether they would consider a move." },
  { step: 2, status: "contacted", label: "Applicant", next: "Hear what they want and invite them to interview." },
  { step: 3, status: "interviewing", label: "Screened candidate", next: "Confirm their real estate License and make a decision." },
  { step: 4, status: "offer_extended", label: "Approved — offer out", next: "Follow up on the offer before it goes cold." },
  { step: 5, status: "joined", label: "Approved agent — seat not created yet", next: "Create their agent or team seat; they accept the invitation to sign in." },
  { step: 6, status: "joined", label: "Agent seat created", next: "Nothing — they are an agent now, managed in Team settings." },
]

/** Where a recruit is on the journey (null for a declined or unknown stage). */
export function recruitJourneyStep(r: { status: string | null | undefined; provisioned?: boolean | null }): { step: number; label: string; next: string } | null {
  const s = String(r.status ?? "").toLowerCase().trim()
  if (s === "joined") {
    const row = RECRUIT_JOURNEY[r.provisioned ? 5 : 4]
    return { step: row.step, label: row.label, next: row.next }
  }
  const row = RECRUIT_JOURNEY.find((j) => j.status === s)
  return row ? { step: row.step, label: row.label, next: row.next } : null
}

/** A US state or territory code — the licensing state a seat must carry. */
const LICENSE_STATE = /^(A[KLRSZ]|C[AOT]|D[CE]|FL|G[AU]|HI|I[ADLN]|K[SY]|LA|M[ADEINOPST]|N[CDEHJMVY]|O[HKR]|P[AR]|RI|S[CD]|T[NX]|UT|V[AIT]|W[AIVY])$/

/**
 * May this recruit be given a working seat now? The last step of the journey: they JOINED (the brokerage approved them), they
 * hold no seat yet, there is an address to send the invitation to (accepting it is their own consent to the seat), and the
 * real estate License state is on file. A missing License state used to be stamped as null on the new agents row. Pure.
 */
export function recruitSeatReadiness(r: { status: string | null | undefined; provisioned?: boolean | null; email?: string | null; licenseState?: string | null }): { ready: true; licenseState: string } | { ready: false; reason: string } {
  if (r.provisioned) return { ready: false, reason: "This person already has a seat." }
  if (String(r.status ?? "").toLowerCase() !== "joined") return { ready: false, reason: "Move this recruit to Joined before creating their seat." }
  if (!String(r.email ?? "").includes("@")) return { ready: false, reason: "Add this recruit's email address first — the seat invitation is sent there and they accept it themselves." }
  const state = String(r.licenseState ?? "").trim().toUpperCase()
  if (!LICENSE_STATE.test(state)) return { ready: false, reason: "Add the state of this recruit's real estate License before creating their seat (for example TX or FL)." }
  return { ready: true, licenseState: state }
}

/**
 * A recruiting door must never write the consumer Contact tables. The ONE contact writer (lib/contact-pipeline/contact-capture.ts
 * captureContact) asks this before it writes: a capture whose source names recruiting, or whose type is an agent / a recruit, is
 * refused with the reason in plain English. The recruit belongs in the recruiting pipeline (`recruits`), and a joined recruit
 * becomes an AGENT through app/api/recruiting/provision-agent. Returns null to admit. Pure.
 * WAVE 159 (159I merge, CLAUDE.md §6): the recruit TYPE spellings are 159T's one vocabulary (lib/contact-types.ts
 * classifyContactType → notAConsumerContact "recruit"), not a second list here; this rule adds only what that map does not name —
 * a recruiting SOURCE, and the type "agent" (a recruit who joined is an agent with a seat, never a contact).
 */
export function recruitContactRefusal(c: { source: string | null | undefined; contactType?: string | null }): string | null {
  const source = String(c.source ?? "").toLowerCase()
  const type = String(c.contactType ?? "").toLowerCase().trim()
  if (source.includes("recruit") || type === "agent" || classifyContactType(type).notAConsumerContact === "recruit") {
    return "A person being recruited is never added to the customer contact list. Add them to the Recruiting pipeline instead — when they join, they become an agent."
  }
  return null
}

/**
 * The word "recruit" never makes a customer sales campaign. A campaign whose type is recruitment would resolve its audience from
 * the consumer contact book (lib/marketing/audience-resolver.ts) — the wrong people and the wrong door. Recruiting has its own
 * public page and pipeline. Returns the refusal in plain English, or null to admit. Pure.
 */
export function recruitCampaignRefusal(campaignType: string | null | undefined): string | null {
  return /recruit/i.test(String(campaignType ?? ""))
    ? "Recruiting is not a customer marketing campaign — its audience would be your client list. Use the Recruiting page and pipeline to reach agents."
    : null
}

/**
 * HOW LONG A RECRUIT'S RECORD IS KEPT (159L cross-lane: RECRUIT_STAGE_SLA_DAYS only escalated; no deletion job existed). The period
 * is the brokerage's to set (brokerage_settings.settings.recruit_retention_months — the recruiting privacy notice's
 * [[RECRUIT_RETENTION_MONTHS]], still OPEN for owner and counsel). No period set → nothing is erased (held, and said so).
 * Never a JOINED or provisioned person — their record is their agent file now. The clock is the last contact, else the last
 * pipeline movement. Pure.
 */
export const RECRUIT_RETENTION_MONTHS_KEY = "recruit_retention_months"

export function recruitRetentionMonths(settings: Record<string, unknown> | null | undefined): number | null {
  const raw = (settings ?? {})[RECRUIT_RETENTION_MONTHS_KEY]
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN
  return Number.isInteger(n) && n >= 1 && n <= 120 ? n : null
}

export type RecruitRetentionVerdict = "keep" | "erase" | "held_no_period"

export function classifyRecruitRetention(r: {
  status: string | null | undefined; provisioned?: boolean | null; lastContactDate?: string | null; updatedAt?: string | null
  retentionMonths: number | null; now: Date
}): RecruitRetentionVerdict {
  if (r.provisioned || String(r.status ?? "").toLowerCase() === "joined") return "keep"
  if (r.retentionMonths === null) return "held_no_period"
  const clock = Date.parse(String(r.lastContactDate ?? "")) || Date.parse(String(r.updatedAt ?? ""))
  if (!Number.isFinite(clock) || !clock) return "keep"
  const cutoff = new Date(r.now.getTime())
  cutoff.setUTCMonth(cutoff.getUTCMonth() - r.retentionMonths)
  return clock <= cutoff.getTime() ? "erase" : "keep"
}
