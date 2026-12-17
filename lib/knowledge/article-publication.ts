// lib/knowledge/article-publication.ts
//
// THE PUBLICATION RULES OF AN AGENT-OR-TEAM-AUTHORED KNOWLEDGE ARTICLE (wave 159, round Y, lane Y4 — addendum §2E).
//
// Survivor, not a new store: an article is a `learning_modules` row (the Knowledge & Growth Router's catalog —
// app/actions/learning-modules.ts). It is drafted by its author, submitted into `pending_review`, decided by the existing
// approval door (app/actions/learning-modules-approvals.ts), and fanned out by the existing publisher to the Academy, the portal
// lesson channel and the `knowledge_articles` table the chat FAQ retrieval reads. This module is only the RULES those doors
// share, kept pure so one definition answers "may this reach that audience" everywhere:
//
//   · REGULATED text (fair housing, commission, disclosure, mortgage-rate, legal and tax claims) is never published by its own
//     author, and only a tenant-wide reviewer seat — never a team lead alone — decides it.
//   · A TEAM's article stays the team's. `knowledge_articles` has no team column, so the article/blog channel would publish a
//     team module tenant-wide: it is refused until the owning broker clears the team (publishes it wider) — never silently.
//   · CROSS-TENANT sharing is opt-in, published, and SANITIZED: a text that carries a private customer detail, a confidential
//     price, a commission figure or someone else's copyright notice is refused whole — the scan never "cleans" a text and
//     ships what is left.
//   · A high performer earns an ORIGINAL-ADAPTATION brief (an angle, an outline of headings, what to keep out) — never the
//     body, never a name, never a figure.
//
// Pure. No I/O, no model, no provider.

import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

/** Channels whose fan-out lands in knowledge_articles — a table with a tenant column and NO team column. */
export const TENANT_WIDE_ARTICLE_CHANNELS: ReadonlySet<string> = new Set(["article", "blog"])

/** Views before a published article is "high performing" enough to suggest an original adaptation. */
export const HIGH_PERFORMER_VIEWS = 25

// ── regulated text ───────────────────────────────────────────────────────────────────────────────────────────────────

const REGULATED_RULES: ReadonlyArray<{ reason: string; re: RegExp }> = [
  { reason: "fair housing (who may or may not live somewhere)", re: /\b(?:families|couples|singles|people|buyers|tenants|neighbou?rs|residents)\s+(?:with|without)\s+(?:kids|children)\b|\b(?:adults?[- ]only|no\s+children|perfect\s+for\s+(?:young|christian|jewish|muslim|white|black)|exclusive\s+neighbou?rhood|safe\s+neighbou?rhood)\b|\bsteer(?:ing)?\b.{0,40}\b(?:neighbou?rhoods?|areas?|schools?)\b/i },
  { reason: "commission or fee terms", re: /\b(?:commission|listing\s+fee|buyer'?s?\s+agent\s+(?:fee|compensation)|referral\s+fee|brokerage\s+fee)\b/i },
  { reason: "contract, disclosure or closing requirements", re: /\b(?:earnest\s+money|seller'?s?\s+disclosure|lead[- ]based\s+paint|RESPA|TRID|closing\s+disclosure|contingenc(?:y|ies)|binding\s+contract)\b/i },
  { reason: "mortgage rate or lending claims", re: /\b(?:APR|interest\s+rate|mortgage\s+rate|pre-?approv(?:ed|al)|loan\s+estimate)\b/i },
  { reason: "legal or tax advice", re: /\b(?:legal\s+advice|tax\s+(?:advice|deduction|benefit)|1031|capital\s+gains|attorney|lawsuit)\b/i },
  { reason: "guarantees about price, timing or results", re: /\b(?:guarantee[ds]?|sure\s+thing|can'?t\s+lose|risk[- ]free|always\s+sells?)\b/i },
]

/** Why this text is regulated content — empty when it is not. Deterministic; a miss is a miss, so the reviewer rule is the
 *  backstop and the author's own flag (a module marked `required`) also counts at the caller. */
export function regulatedReasons(text: string): string[] {
  const t = String(text ?? "")
  return REGULATED_RULES.filter((r) => r.re.test(t)).map((r) => r.reason)
}

// ── cross-tenant sharing ─────────────────────────────────────────────────────────────────────────────────────────────

const SHARE_BLOCKS: ReadonlyArray<{ reason: string; re: RegExp }> = [
  { reason: "an email address", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
  { reason: "a phone number", re: /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/ },
  { reason: "a street address", re: /\b\d{1,6}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd|Court|Ct|Way|Place|Pl|Circle|Cir|Trail|Trl)\b\.?/ },
  { reason: "a dollar figure (confidential pricing)", re: /\$\s?\d[\d,]*(?:\.\d+)?\s?(?:k|K|m|M|million)?\b/ },
  { reason: "a percentage of price or commission", re: /\b\d{1,2}(?:\.\d+)?\s?%\s*(?:commission|of\s+(?:the\s+)?(?:sale|price|purchase))/i },
  { reason: "a net-sheet, payoff or walk-away figure", re: /\b(?:net\s+sheet|net\s+proceeds|payoff|walk[- ]?away\s+price)\b/i },
  { reason: "a copyright notice or quoted third-party text", re: /(?:©|\(c\)\s*\d{4}|copyright\s+\d{4}|all\s+rights\s+reserved|reprinted\s+with\s+permission)/i },
  { reason: "a Social Security or account number", re: /\b\d{3}-\d{2}-\d{4}\b|\baccount\s*(?:#|number|no\.?)\s*\d{4,}/i },
]

export interface ShareScan { ok: boolean; blocked: string[] }

/** Is this text clean enough to leave the tenant? A positive scan blocks it whole (never auto-redacts and ships the rest). */
export function scanForCrossTenantShare(text: string): ShareScan {
  const t = String(text ?? "")
  const blocked = SHARE_BLOCKS.filter((r) => r.re.test(t)).map((r) => r.reason)
  return { ok: blocked.length === 0, blocked }
}

// ── who may decide, and what a team's article may reach ────────────────────────────────────────────────────────────────

/** Seats that may decide REGULATED content: the tenant-wide reviewers — the operational admin class MINUS team_lead (a lead
 *  decides a team's ordinary lesson, not regulated text). Derived from the one roster, never retyped. */
const REGULATED_REVIEWER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead"))

export interface ReviewActor { userId: string; userType: string }

/** A sentence when this actor may NOT decide (approve/publish) this module, else null. */
export function reviewRefusal(m: { regulated: boolean; authoredBy: string | null }, actor: ReviewActor): string | null {
  if (!m.regulated) return null
  if (m.authoredBy && m.authoredBy === actor.userId) {
    return "This lesson touches regulated ground (fair housing, commission, disclosures, rates, legal or tax). Its author cannot publish it — another reviewer has to decide it."
  }
  if (!REGULATED_REVIEWER_TYPES.has(String(actor.userType ?? "").toLowerCase())) {
    return "This lesson touches regulated ground (fair housing, commission, disclosures, rates, legal or tax). A broker, administrator or compliance officer decides it — a team lead alone cannot."
  }
  return null
}

/** A sentence when publishing these channels would send a TEAM's module to the whole brokerage, else null. */
export function teamChannelRefusal(m: { teamId: string | null | undefined }, channels: readonly string[]): string | null {
  if (!m.teamId) return null
  if (!channels.some((c) => TENANT_WIDE_ARTICLE_CHANNELS.has(c))) return null
  return "This lesson belongs to a team. The article and blog channels publish to the whole brokerage, so they are held until the brokerage owner clears the team on this lesson (publishes it wider). The Academy and the team's portal lesson are unaffected."
}

// ── original adaptation ──────────────────────────────────────────────────────────────────────────────────────────────

export interface AdaptationBrief { angle: string; outline: string[]; keepOut: string[] }

/** A brief for an ORIGINAL adaptation of a high-performing article: an angle, the article's headings that carry no private
 *  detail, and what the new author must leave out. Never the body, never a name or figure. Null below the performance bar. */
export function adaptationBrief(m: { title: string; body: string | null; tags?: string[] | null; views: number }): AdaptationBrief | null {
  if (!(m.views >= HIGH_PERFORMER_VIEWS)) return null
  const headings = String(m.body ?? "").split("\n").filter((l) => /^#{1,3}\s+\S/.test(l)).map((l) => l.replace(/^#{1,3}\s+/, "").trim())
  const outline = headings.filter((h) => scanForCrossTenantShare(h).ok).slice(0, 8)
  const topic = scanForCrossTenantShare(m.title).ok ? m.title : "this topic"
  return {
    angle: `Readers responded to "${topic}". Write your own version in your own words, for your own market and your own clients — a fresh angle, fresh examples, a fresh structure.`,
    outline,
    keepOut: [
      "Do not copy sentences or paragraphs from the original.",
      "Leave out every client name, address, price, commission or net figure the original author may have used.",
      "Do not carry over anything marked as the original brokerage's own policy or branding.",
    ],
  }
}

// ── the direct knowledge_articles door (the Knowledge Base screen) ─────────────────────────────────────────────────────

/** A sentence when this seat may NOT put an article straight into the brokerage's public knowledge base, else null. The
 *  Knowledge Base screen writes knowledge_articles directly; an agent or team lead SUBMITS (the Academy review path above)
 *  and a tenant-wide reviewer publishes. Regulated text additionally needs a reviewer other than the author. */
export function directPublishRefusal(m: { regulated: boolean; authoredBy: string | null }, actor: ReviewActor): string | null {
  if (!REGULATED_REVIEWER_TYPES.has(String(actor.userType ?? "").toLowerCase())) {
    return "Articles are published by a broker, administrator or compliance officer. Save this as a draft and submit it for review — it reaches the knowledge base once a reviewer approves it."
  }
  return reviewRefusal(m, actor)
}
