/**
 * THE BILLING PERIOD — one definition, for every usage counter.
 *
 * ── THE DEFECT THIS ENDS (#190) ──────────────────────────────────────────────
 * usage_counters was written and read under TWO period vocabularies:
 *
 *   · lib/usage.ts wrote LOCAL month boundaries with an INCLUSIVE end
 *     (last-day 23:59:59) — and read them back the same way.
 *   · lib/usage/check-cap.ts, log-media-usage.ts, usage-overview,
 *     usage-report-data and the DB view v_brokerage_ai_quota all use UTC
 *     boundaries with an EXCLUSIVE end (next month's 1st, 00:00).
 *
 * The UNIQUE key is (brokerage_id, period_start, period_end, metric), so the
 * period is part of the row's IDENTITY. The AI-quota view joins on the
 * exclusive end; incrementUsage — the ONLY writer of ai_tokens_monthly —
 * stamped the inclusive end. THE JOIN COULD NEVER MATCH, on any timezone:
 * the AI quota read zero tokens forever and the cap never tripped. Measured
 * live: the one existing row carries the inclusive spelling
 * (2026-07-01 00:00 → 2026-07-31 23:59:59); m474 normalises it.
 *
 * ── THE CONVENTION ───────────────────────────────────────────────────────────
 * UTC calendar month, half-open: [1st 00:00:00Z, next 1st 00:00:00Z). This is
 * what the view computes (date_trunc('month', now() AT TIME ZONE 'UTC') and
 * + '1 mon') — the database's spelling is the canon and this module mirrors it.
 * WRITERS stamp both bounds from here. READERS filter on period_start alone:
 * the start identifies the month, and keying reads on the end is how the old
 * rows became unreachable.
 */
export function currentUsagePeriod(now: Date = new Date()): {
  periodStartIso: string
  periodEndIso: string
} {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return { periodStartIso: start.toISOString(), periodEndIso: end.toISOString() }
}

/**
 * THE SAME PERIOD, IN THE OTHER TABLE'S SPELLING — `billing_usage.period_label`,
 * a NOT NULL `YYYY-MM` text column rather than a timestamp pair.
 *
 * ── THE DEFECT THIS ENDS ─────────────────────────────────────────────────────
 * This is NOT the local-vs-UTC mismatch #190 above — stating the difference
 * plainly, because the two are easy to conflate and the remedy differs.
 * `billing_usage` had a WORSE problem: NEITHER SIDE USED THE PERIOD AT ALL.
 *
 *   · the writer (lib/kernel/billing.ts recordUsageEvent) fetched with
 *     `.eq('brokerage_id', …).maybeSingle()` and no period predicate, then
 *     UPDATED whatever row came back. `period_label` was stamped on INSERT only.
 *   · the readers — calculateOverageExposure, resolveFeatureEntitlement and
 *     app/actions/billing.ts getBillingUsage — also filtered on brokerage alone.
 *
 * With exactly one row per tenant that is invisible. The moment a second month
 * exists it is two separate failures at once: the writer accumulates every new
 * month's usage into the FIRST month's row (so a meter that should reset never
 * does, and overage exposure only ever climbs), and `.maybeSingle()` over two
 * rows is a PostgREST error, so the readers stop returning anything.
 *
 * It never bit because nothing had ever written the table (see the tombstone at
 * app/actions/admin/billing.ts). Giving it a writer is exactly what would have
 * made it bite, so the period key is closed in the same change.
 *
 * ── THE CONVENTION ───────────────────────────────────────────────────────────
 * The SAME UTC calendar month as `currentUsagePeriod`, and derived FROM it
 * rather than recomputed, so the two spellings cannot drift apart. Every writer
 * and every reader of `billing_usage` filters on this value.
 */
export function currentBillingPeriodLabel(now: Date = new Date()): string {
  return currentUsagePeriod(now).periodStartIso.slice(0, 7)
}

/** A key a stored context_json (TEXT holding JSON, or an object) carries, or null. The one parser of that column. */
export function contextKey(raw: unknown, key: "idempotency_key" | "request_id" = "idempotency_key"): string | null {
  try {
    const value = ((typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown> | null)?.[key]
    return typeof value === "string" ? value : null
  } catch { return null }
}

// ── THE ONE AI-TOKEN DERIVATION (wave 160, F7) ───────────────────────────────

export interface AITokenLedgerRow { tokens_used: number | null; cost_cents: number | null; agent_id: string | null; team_id: string | null }

/** One tenant's ledger rows for [startIso, endIso), every page or nothing. Read by the overage/invoice above and by the
 *  meter rollup (lib/finance/usage-metering.ts). */
export async function readAITokenLedger(svc: any, brokerageId: string, startIso: string, endIso: string) {
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  // context_json is TEXT live, and text has no ->> operator: the column is read whole and parsed here.
  const read = await readRosterPages<AITokenLedgerRow & { context_json?: unknown }>((from, to) =>
    svc.from("ai_tool_usage").select("tokens_used, cost_cents, agent_id, team_id, context_json")
      .eq("brokerage_id", brokerageId).gte("created_at", startIso).lt("created_at", endIso).order("id").range(from, to))
  if (!read.ok) return read
  // ONE EVENT, ONCE (F7): rows sharing a request_id are one AI call recorded twice. A row with no request_id has no identity
  // to match on and counts as written.
  const seen = new Set<string>()
  return { ...read, rows: read.rows.filter((r) => { const id = contextKey(r.context_json, "request_id"); return !id || (!seen.has(id) && !!seen.add(id)) }) }
}

/** THE used-token number: invoice, meter, usage screen, fair-use cap and platform report all read this. */
export async function readAITokensUsed(svc: any, brokerageId: string, at: Date = new Date()): Promise<{ ok: true; used: number } | { ok: false; error: string }> {
  const { periodStartIso, periodEndIso } = currentUsagePeriod(at)
  const ledger = await readAITokenLedger(svc, brokerageId, periodStartIso, periodEndIso)
  return ledger.ok ? { ok: true, used: sumAITokens(ledger.rows) } : { ok: false, error: ledger.error }
}

export const sumAITokens = (rows: ReadonlyArray<{ tokens_used: number | null }>): number => rows.reduce((n, r) => n + (Number(r.tokens_used) || 0), 0)
