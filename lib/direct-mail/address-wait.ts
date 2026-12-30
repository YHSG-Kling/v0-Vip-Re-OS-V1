/**
 * WAVE 160 TZC — the words and times for a mail piece held on its address check (no verdict yet). PURE; client-safe.
 */
export const ADDRESS_WAIT_LABEL = "Waiting on address check"

/** The longest a send is re-tried automatically before a person gets it. */
export const DEFERRED_MAIL_MAX_ATTEMPTS = 5

/** A send that is NOT retried by the recovery pass: the approved-campaign drain and the campaign's Send button keep their
 *  own recipient rows and retry there. */
export const retriesItself = (systemSource: unknown): boolean =>
  String(systemSource ?? "").startsWith("campaign_drain") || systemSource === "direct_mail_campaign"

/** When the recovery pass may next re-send a held single piece: 30 min, doubling. */
export const nextDeferredRetryAt = (lastAt: string | Date, attempts: number): Date =>
  new Date(new Date(lastAt).getTime() + 30 * 60_000 * 2 ** Math.max(0, attempts - 1))

/** The approved-campaign drain's next run (vercel cron "12 8 * * 4": Thursdays 08:12 UTC). */
export function nextDrainRunAt(now: Date): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 12))
  next.setUTCDate(next.getUTCDate() + ((4 - next.getUTCDay() + 7) % 7))
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 7)
  return next
}

/** The campaign card's line. No next time = only a person can move it. */
export function addressWaitLine(wait: { next_retry_at: string | null; why?: string }, status?: string): string {
  if (wait.why) return wait.why
  // Send renders for an 'approved' campaign only; a drain-held row's action is on the record (Verify address / a correction).
  if (!wait.next_retry_at) return `${ADDRESS_WAIT_LABEL} — ${status === "approved" ? "press Send to retry" : "no more automatic tries; verify or correct the address on the record"}`
  return `${ADDRESS_WAIT_LABEL} — next retry ${new Date(wait.next_retry_at).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}`
}
