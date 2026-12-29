// lib/ai/ai-error.ts
//
// One place to turn a raw AI-provider/gateway error into an honest, user-safe
// message. AI generation routes through the Vercel AI Gateway; when that account
// is out of credits or unfunded, the gateway throws a raw billing error (e.g.
// "-1 … free plan") that must NOT leak verbatim into a user-facing toast. This
// classifies the known infra/billing failures and returns a clear line, while
// passing genuine content errors through untouched.

/** True when the error looks like an AI gateway/provider BILLING or CREDIT failure. */
export function isAiBillingError(err: unknown): boolean {
  const msg = errMessage(err).toLowerCase()
  if (!msg) return false
  return (
    /\bcredit(s)?\b/.test(msg) ||
    msg.includes("billing") ||
    msg.includes("payment") ||
    msg.includes("free plan") ||
    msg.includes("free tier") ||
    msg.includes("do not have access to this model") ||
    msg.includes("upgrade to paid") ||
    msg.includes("insufficient") ||
    msg.includes("quota") ||
    msg.includes("out of funds") ||
    msg.includes("balance") ||
    /\b402\b/.test(msg) // Payment Required
  )
}

/** True when the error is a missing/invalid API key/config (vs a content error). */
export function isAiConfigError(err: unknown): boolean {
  const msg = errMessage(err).toLowerCase()
  if (!msg) return false
  return (
    msg.includes("api key") ||
    msg.includes("api_key") ||
    msg.includes("unauthorized") ||
    msg.includes("not configured") ||
    /\b401\b/.test(msg)
  )
}

/**
 * Map any AI error to an honest, user-facing message. Infra/billing/config
 * failures get a clear, non-leaky line; anything else returns its own message
 * (or a safe fallback) so real content problems still surface.
 */
export function friendlyAiError(err: unknown, fallback = "AI generation failed. Please try again."): string {
  if (isAiBillingError(err)) {
    return "AI is temporarily unavailable — the AI gateway is out of credits. An admin needs to add credits/billing to the AI gateway account."
  }
  if (isAiConfigError(err)) {
    return "AI is not configured — the AI gateway API key is missing or invalid. An admin needs to set it up."
  }
  const msg = errMessage(err)
  return msg || fallback
}

/** The ONE plain line an agent's home shows when AI is off for an infrastructure reason (a missing key or an unfunded gateway)
 *  — wave 159 round QZ, fix lane FQ1: the Weekly Plan and the Gameplan each printed "AI is not configured — the AI gateway API key
 *  is missing or invalid", a platform detail the reader can do nothing about, twice on one page. The actions still return
 *  friendlyAiError's words (their callers and receipts read them); a screen turns them into this line, once. */
// ONE AI-off sentence (CLAUDE.md §6): built by aiOffNotice below, never a second phrasing. The earlier text said "right now",
// which reads as a passing outage; a missing provider is a setup gap.
export const AI_PLANNING_OFF = aiOffNotice("AI planning")

/** Where a tenant admin asks support to turn AI on — the in-app help center and ticketing, open to every seat. */
export const AI_OFF_SUPPORT_HREF = "/dashboard/help"

/**
 * PURE — the ONE line a screen shows when its AI half is off because no AI provider is configured (wave 159 round QZ, lane
 * FR-C). It names the feature, the brokerage, and WHO can turn it on. AI is platform-covered (CLAUDE.md §5): the provider is
 * the platform's, so no tenant settings page turns it on — an agent asks their broker, and a tenant admin asks support (the
 * screen links them to AI_OFF_SUPPORT_HREF). An agent is never pointed at a page they cannot open. Never "no AI provider is
 * configured" (an implementation detail addressed to an agent) and never "right now" or "try again": it is not temporary.
 */
export function aiOffNotice(feature: string, opts: { brokerageName?: string | null; viewerIsTenantAdmin?: boolean; plural?: boolean } = {}): string {
  const where = opts.brokerageName?.trim() || "your brokerage"
  // `plural`: one sentence for two tools ("Market predictions and underpriced-home scans ARE turned off … turn THEM on") —
  // wave 159 round QZ, lane TC: the listings card said it for one tool beside two disabled buttons.
  return `${feature} ${opts.plural ? "are" : "is"} turned off for ${where} — ${opts.viewerIsTenantAdmin ? "ask support" : "ask your broker"} to turn ${opts.plural ? "them" : "it"} on.`
}

/** PURE — AI_PLANNING_OFF when a stated reason is a config or billing failure, else null (a content error is shown as given). */
/** The page-local browser event a card raises when it learns AI planning is off (detail: the plain line), so another card on the
 *  same page stops offering an AI button beside that sentence (wave 159 round QZ, lane FR-A — agent home). */
export const AI_PLANNING_OFF_EVENT = "vip:ai-planning-off"

export function plainAiOffLine(reason: string | null | undefined): string | null {
  if (!reason) return null
  return isAiConfigError(reason) || isAiBillingError(reason) ? AI_PLANNING_OFF : null
}

function errMessage(err: unknown): string {
  if (!err) return ""
  if (typeof err === "string") return err
  if (err instanceof Error) return err.message
  if (typeof err === "object" && "message" in err) return String((err as { message: unknown }).message ?? "")
  return String(err)
}
