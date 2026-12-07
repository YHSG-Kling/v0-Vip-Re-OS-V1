// lib/platform/growth-funnel.ts
// ─────────────────────────────────────────────────────────────────────────────
// PLATFORM SELF-MARKETING — the platform markets the PRODUCT ITSELF (the AI OS
// transforming real estate) to prospective customers. Distinct from tenant
// marketing (which markets a brokerage's LISTINGS to its clients): here the
// "product" is the OS and the "prospects" are brokerages / teams / agents who
// might sign up. Pure funnel math + the platform's own pitch composer; the DB
// writes live in app/actions/superadmin/platform-growth.ts.
//
// WAVE 159 (lane 159I, owner OC-27): the product has no name yet, so an unnamed brand falls back to the ONE configurable default
// (lib/platform/product-brand.ts DEFAULT_PRODUCT_BRAND.name) — never a second literal here.
import { DEFAULT_PRODUCT_BRAND } from "./product-brand"

// 'demo_scheduled' (lane 76B, m654 — WRITTEN, NOT APPLIED until the integrator
// runs it): a demo is booked on a platform sales rep's calendar. Sits between
// contacted and trial; the cold follow-up sweep (prospect-followup.ts) reads
// only new|contacted and so never touches it.
export const PROSPECT_STATUSES = ["new", "contacted", "demo_scheduled", "trial", "converted", "lost"] as const
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number]

export const PROSPECT_ROLES = ["solo_agent", "team", "brokerage", "multi_location", "unknown"] as const
export type ProspectRole = (typeof PROSPECT_ROLES)[number]

export interface ProspectInput {
  name?: string | null
  email: string
  company?: string | null
  roleInterest?: string | null
  source?: string | null
  interestNote?: string | null
}

export interface NormalizedProspect {
  name: string | null
  email: string
  company: string | null
  roleInterest: string
  source: string
  interestNote: string | null
}

export type ProspectValidation = { ok: true; value: NormalizedProspect } | { ok: false; error: string }

function validEmail(e: string): boolean { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) }

/** PURE: validate + normalize a captured prospect. */
export function validateProspectInput(input: ProspectInput): ProspectValidation {
  const email = (input.email ?? "").trim().toLowerCase()
  if (!validEmail(email)) return { ok: false, error: "A valid email is required" }
  const role = (input.roleInterest ?? "unknown").trim()
  return {
    ok: true,
    value: {
      name: (input.name ?? "").trim() || null,
      email,
      company: (input.company ?? "").trim() || null,
      roleInterest: (PROSPECT_ROLES as readonly string[]).includes(role) ? role : "unknown",
      source: (input.source ?? "organic").trim() || "organic",
      interestNote: (input.interestNote ?? "").trim() || null,
    },
  }
}

export interface GrowthFunnel {
  total: number
  byStatus: Record<ProspectStatus, number>
  /** converted / (total − lost), 0..1 — the product's win rate on real interest. */
  conversionRate: number
  /** trial + converted over total — how many prospects reach hands-on. */
  activationRate: number
}

/** PURE: roll a prospect list up to the self-marketing funnel. */
export function rollupGrowthFunnel(prospects: Array<{ status: string | null }>): GrowthFunnel {
  const byStatus: Record<ProspectStatus, number> = { new: 0, contacted: 0, demo_scheduled: 0, trial: 0, converted: 0, lost: 0 }
  for (const p of prospects) {
    const s = (p.status ?? "new") as ProspectStatus
    if (s in byStatus) byStatus[s]++
  }
  const total = prospects.length
  const qualified = total - byStatus.lost
  const conversionRate = qualified > 0 ? byStatus.converted / qualified : 0
  const activationRate = total > 0 ? (byStatus.trial + byStatus.converted) / total : 0
  return { total, byStatus, conversionRate, activationRate }
}

// ── What happens NEXT to a prospect (lane 76B — the board's honest answer) ──
// Mirrors lib/platform/prospect-followup.ts's ladder + the three AI-agent
// exits (lib/platform/prospect-capture.ts stamps). PURE: reads the row only.

export interface ProspectNextTouchInput {
  status: string | null
  followup_count?: number | null
  last_followup_at?: string | null
  created_at?: string | null
  email?: string | null
  details?: Record<string, unknown> | null
}

export interface ProspectNextTouch {
  /** One line for the board. */
  label: string
  /** ISO when known (demo start, next auto touch), else null. */
  at: string | null
  /** The demo's start when one is booked (pending or confirmed). */
  demoAt: string | null
  demoState: "pending_rep_confirmation" | "confirmed" | null
  handoffOpen: boolean
}

export function describeProspectNextTouch(p: ProspectNextTouchInput): ProspectNextTouch {
  const demo = (p.details?.demo_appointment ?? null) as { start_at?: string; status?: string } | null
  const handoff = (p.details?.human_handoff ?? null) as { status?: string; best_time?: string | null } | null
  const handoffOpen = handoff?.status === "open"
  const demoAt = demo?.start_at ?? null
  const demoState = demo?.status === "confirmed" ? "confirmed" : demo?.status === "pending_rep_confirmation" ? "pending_rep_confirmation" : null

  if (demoAt && demoState) {
    return {
      label: demoState === "confirmed" ? "Demo confirmed — reminders 5d/2d/morning-of" : "Demo booked — awaiting rep confirmation",
      at: demoAt, demoAt, demoState, handoffOpen,
    }
  }
  if (handoffOpen) {
    return { label: `Human follow-up requested${handoff?.best_time ? ` (${handoff.best_time})` : ""} — auto ladder paused`, at: null, demoAt: null, demoState: null, handoffOpen }
  }
  const status = p.status ?? "new"
  if (status === "trial" || status === "converted" || status === "lost") {
    return { label: "No automated touches", at: null, demoAt: null, demoState: null, handoffOpen }
  }
  if (!p.email) return { label: "Phone-only — no automated email; call them", at: null, demoAt: null, demoState: null, handoffOpen }
  if (status === "new" && (p.followup_count ?? 0) === 0) {
    const at = p.created_at ? new Date(new Date(p.created_at).getTime() + 60 * 60 * 1000).toISOString() : null
    return { label: "Intro email (auto, ≥1h after capture)", at, demoAt: null, demoState: null, handoffOpen }
  }
  if (status === "contacted" && p.followup_count === 1) {
    const at = p.last_followup_at ? new Date(new Date(p.last_followup_at).getTime() + 3 * 24 * 60 * 60 * 1000).toISOString() : null
    return { label: "One nudge (auto, 3 quiet days after the intro)", at, demoAt: null, demoState: null, handoffOpen }
  }
  return { label: "Ladder complete — human decides", at: null, demoAt: null, demoState: null, handoffOpen }
}

// ── The platform's OWN pitch (self-marketing copy) ────────────────────────────

const ROLE_HOOK: Record<string, string> = {
  solo_agent: "run your whole book like you have a team behind you",
  team: "give your team one command center instead of ten tools",
  brokerage: "run the brokerage with an accountable AI team, not more software",
  multi_location: "coordinate every office from one command center",
  unknown: "run your real-estate business with an accountable AI team",
}

/**
 * PURE: compose the day-3 NUDGE for a contacted prospect who hasn't moved.
 * Short, respectful, one concrete offer — never a re-send of the intro.
 */
export function composeProspectNudge(p: { name?: string | null; roleInterest?: string | null; brandName?: string | null }): { subject: string; body: string } {
  const productName = (p.brandName ?? "").trim() || DEFAULT_PRODUCT_BRAND.name
  const first = (p.name ?? "").trim().split(" ")[0] || "there"
  const hook = ROLE_HOOK[(p.roleInterest ?? "unknown")] ?? ROLE_HOOK.unknown
  return {
    subject: `Still worth 15 minutes? The AI team demo, whenever you are`,
    body:
      `Hi ${first},\n\n` +
      `Following up once — no pressure. The offer stands: a 15-minute live look at the ${productName} ` +
      `AI team working a real deal end to end, so you can judge for yourself whether it helps you ${hook}.\n\n` +
      `Reply with a time that works, or ignore this and we won't keep nudging.\n\n` +
      "— The " + productName + " team",
  }
}

// ── PROSPECT PROPOSAL (assisted sale) ────────────────────────────────────────
// The proposal DOCUMENT is AI-authored through the charter rail (generateTextRouted
// + the platform's own brand context) in app/actions/superadmin/platform-growth.ts —
// nothing here is sales prose. This module owns only the SHAPE (which sections a
// proposal has + per-section authoring guidance) and the deterministic assembly of
// an authored proposal into clipboard text.

export const PROPOSAL_SECTIONS = [
  { key: "situation",      title: "Your situation",        hint: "2-3 sentences grounding the proposal in THEIR facts (name, company, size/shape, how they found us, anything they told us). No flattery, no invented detail." },
  { key: "recommendation", title: "Recommended plan",      hint: "why the recommended tier fits their shape, citing the EXACT plan name and EXACT prices provided (verbatim — never invent or round prices)." },
  { key: "what_it_does",   title: "What the OS does for you", hint: "what the platform concretely runs for a business of their size, grounded ONLY in the plan inclusions provided." },
  { key: "migration",      title: "Migration & white-glove onboarding", hint: "the honest migration story: guided onboarding plus data import from their current tools — no timelines or guarantees we did not state." },
  { key: "next_steps",     title: "Next steps",            hint: "2-3 concrete steps; MUST include the demo link provided verbatim." },
] as const

export type ProposalSectionKey = (typeof PROPOSAL_SECTIONS)[number]["key"]

export interface ProposalTierSummary {
  tierName: string
  displayName: string
  monthlyCents: number
  annualCents: number
  setupCents: number
}

export interface ProspectProposal {
  generatedAt: string
  demoUrl: string
  tier: ProposalTierSummary
  sections: Record<ProposalSectionKey, string>
}

const centsToDollars = (c: number) => "$" + Math.round(c / 100).toLocaleString("en-US")

/** PURE: one deterministic pricing line from the DB-driven tier row (no prose). */
export function proposalPricingLine(t: ProposalTierSummary): string {
  const parts = [`${t.displayName}: ${t.monthlyCents > 0 ? `${centsToDollars(t.monthlyCents)}/month` : "pricing on request"}`]
  if (t.annualCents > 0) parts.push(`${centsToDollars(t.annualCents)}/year billed annually`)
  if (t.setupCents > 0) parts.push(`${centsToDollars(t.setupCents)} one-time setup`)
  return parts.join(" · ")
}

/** PURE: assemble an authored proposal into copyable plain text (formatting only). */
export function proposalToClipboardText(p: ProspectProposal, productName: string, prospectName?: string | null): string {
  const lines: string[] = [
    `${productName} — proposal${(prospectName ?? "").trim() ? ` for ${(prospectName ?? "").trim()}` : ""}`,
    `Prepared ${new Date(p.generatedAt).toLocaleDateString()}`,
    "",
  ]
  for (const s of PROPOSAL_SECTIONS) {
    lines.push(s.title.toUpperCase(), p.sections[s.key], "")
    if (s.key === "recommendation") lines.push(proposalPricingLine(p.tier), "")
  }
  lines.push(`Book the 15-minute demo: ${p.demoUrl}`)
  return lines.join("\n")
}

/**
 * PURE: compose the platform's own outreach to a prospect — the "AI OS transforming
 * real estate" pitch, tier-aware. Returned as a GATED draft (never auto-sent); a
 * marketing/superadmin operator reviews + sends. Honest, no fabricated claims.
 */
export function composeProspectOutreach(p: { name?: string | null; roleInterest?: string | null; company?: string | null; brandName?: string | null }): { subject: string; body: string } {
  const productName = (p.brandName ?? "").trim() || DEFAULT_PRODUCT_BRAND.name
  const first = (p.name ?? "").trim().split(" ")[0] || "there"
  const hook = ROLE_HOOK[(p.roleInterest ?? "unknown")] ?? ROLE_HOOK.unknown
  const co = (p.company ?? "").trim()
  return {
    subject: `An AI team that runs the whole business — from lead to lifetime client`,
    body:
      `Hi ${first},\n\n` +
      `Most real-estate software gives you another dashboard. ${productName} gives you an AI TEAM ` +
      `of managers that actually do the work together — scraping leads, qualifying, coordinating deals, ` +
      `marketing (video + social + ads), recruiting and retaining agents, managing vendors, and reporting — ` +
      `all overseen from one command center, with a voice admin that takes a command and executes.\n\n` +
      `For ${co || "your business"}, that means you can ${hook} — the AI runs the process end to end and ` +
      `keeps you and your clients on the same page while cutting the busywork.\n\n` +
      `Worth a 15-minute look? I'll show you the AI team handing a real deal between managers, live.\n\n` +
      "— The " + productName + " team",
  }
}
