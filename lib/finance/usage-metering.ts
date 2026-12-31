// lib/finance/usage-metering.ts
// ─────────────────────────────────────────────────────────────────────────────
// USAGE METERING ROLLUP (burn-down round 4). The Billing Admin usage dashboard
// reads meter_readings (per-meter current period + 6-month trend) and
// cost_allocation (per-agent / per-team cost split) — both writer-less, so the
// meter cards and trend chart rendered empty forever while the RAW sources
// (usage_events, usage_logs, ai_tool_usage) were being written all along.
// This folds the raw streams into the two derived tables per brokerage per
// month. No unique indexes exist on either table (live-verified) — pass-10
// rule: never a blind onConflict (meters rewritten in place, allocations delete-then-insert).

import "server-only"

import { currentUsagePeriod } from "@/lib/usage/period"

type Svc = { from: (table: string) => any }

export interface UsageMeteringResult { brokerages: number; meterRows: number; allocationRows: number; /** tenants left untouched because a read was refused or truncated (+1 if the tenant list itself was) */ skipped: number }

export async function runUsageMeteringRollup(svc: Svc, now: Date = new Date()): Promise<UsageMeteringResult> {
  const out: UsageMeteringResult = { brokerages: 0, meterRows: 0, allocationRows: 0, skipped: 0 }
  const periodLabel = now.toISOString().slice(0, 7) // YYYY-MM (the page's read key)
  // ONE period vocabulary with the overage and the invoice (lib/usage/period.ts): UTC month, end exclusive.
  const { periodStartIso: periodStart, periodEndIso: periodEnd } = currentUsagePeriod(now)

  const { data: brokerages, error: brokeragesErr } = await svc.from("brokerages").select("id").limit(2000)
  if (brokeragesErr) {
    console.error(`[usage-metering] brokerages read refused — nothing metered: ${brokeragesErr.message}`)
    out.skipped++
  }
  const { loadFinancialWriterHalt } = await import("@/lib/kernel/os-health")
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const { readAITokenLedger } = await import("@/lib/billing/ai-overage")
  for (const b of ((brokerages ?? []) as Array<{ id: string }>)) {
    try {
      // WAVE 108C — THE FINANCIAL-WRITER KILL SWITCH. A tenant whose meters the OS health supervisor
      // found doubled / drifting is HALTED until Finance releases it (tenant policy
      // financial_writer_halts). Fails closed: an unreadable halt state skips the tenant, loudly.
      const halt = await loadFinancialWriterHalt(svc, b.id, "usage_metering")
      if (halt.halted) {
        console.warn(`[usage-metering] ${b.id} skipped — usage_metering halted: ${halt.reason ?? "no reason recorded"}`)
        continue
      }
      // ── RAW STREAMS (the written sources) ────────────────────────────────
      // Every stream is paged to the end (wave 160 F2d): PostgREST cuts a single read at its max-rows (1,000) without saying so.
      // Ordered by id so page boundaries are stable.
      const [events, logs, ai] = await Promise.all([
        readRosterPages<{ metric: string; quantity: number | null; cost_cents: number | null; agent_id: string | null; team_id: string | null }>((from, to) =>
          svc.from("usage_events").select("metric, quantity, cost_cents, agent_id, team_id")
            .eq("brokerage_id", b.id).gte("created_at", periodStart).lt("created_at", periodEnd).order("id").range(from, to)),
        readRosterPages<{ usage_type: string; units_used: number | null; cost_cents: number | null; agent_id: string | null }>((from, to) =>
          svc.from("usage_logs").select("usage_type, units_used, cost_cents, agent_id")
            .eq("brokerage_id", b.id).gte("recorded_at", periodStart).lt("recorded_at", periodEnd).order("id").range(from, to)),
        readAITokenLedger(svc, b.id, periodStart, periodEnd),
      ])
      // ALL THREE OR NOTHING: a refused or unfinished stream makes a partial total, and the delete below would replace the
      // good meters with it. Checked BEFORE any delete; the next run recomputes from the raw streams.
      if (!events.ok || !logs.ok || !ai.ok) {
        const why = [events, logs, ai].map((r) => (r.ok ? null : r.error)).filter(Boolean).join("; ")
        console.error(`[usage-metering] ${b.id} left as it was — a usage stream could not be read in full: ${why}`)
        out.skipped++
        continue
      }
      const ev = events.rows, lg = logs.rows, at = ai.rows
      if (ev.length === 0 && lg.length === 0 && at.length === 0) continue // honest empty
      out.brokerages++

      // ── METER READINGS: one row per meter_type per period ────────────────
      const meters = new Map<string, { units: number; cost: number }>()
      const addMeter = (type: string, units: number, cost: number) => {
        const m = meters.get(type) ?? { units: 0, cost: 0 }
        m.units += units; m.cost += cost
        meters.set(type, m)
      }
      for (const e of ev) addMeter(e.metric || "other", Number(e.quantity) || 0, Number(e.cost_cents) || 0)
      for (const l of lg) addMeter(l.usage_type || "other", Number(l.units_used) || 0, Number(l.cost_cents) || 0)
      for (const a of at) addMeter("ai_tokens", Number(a.tokens_used) || 0, Number(a.cost_cents) || 0)

      // REWRITTEN IN PLACE (F7, wave 160): delete-then-insert left a reader mid-rebuild with NO meter (read as zero usage).
      // Each meter's row is updated where it stands, a new meter type is inserted, and only then are leftover rows removed —
      // so a reader sees the old figure or the new one, never none and never two. No unique index exists for an upsert.
      // Any refusal stops this tenant before anything is removed; the next run recomputes from the raw streams.
      const { data: standing, error: standingErr } = await svc.from("meter_readings").select("id, meter_type").eq("brokerage_id", b.id).gte("period_start", periodStart)
      if (standingErr) {
        console.error(`[usage-metering] meter_readings read refused for ${b.id} — readings NOT rewritten this run: ${standingErr.message}`)
        continue
      }
      const byType = new Map<string, string>()
      const leftover: string[] = []
      for (const r of (standing ?? []) as Array<{ id: string; meter_type: string }>) {
        if (byType.has(r.meter_type) || !meters.has(r.meter_type)) leftover.push(r.id)
        else byType.set(r.meter_type, r.id)
      }
      let refused: string | null = null
      for (const [meter_type, m] of meters) {
        const row = { brokerage_id: b.id, meter_type, period_start: periodStart, period_end: periodEnd, total_units: m.units, total_cost_cents: m.cost, computed_at: now.toISOString() }
        const id = byType.get(meter_type)
        const { error } = id
          ? await svc.from("meter_readings").update(row).eq("id", id).eq("brokerage_id", b.id)
          : await svc.from("meter_readings").insert(row)
        if (error) refused = error.message
        else out.meterRows++
      }
      if (refused) console.error(`[usage-metering] meter_readings write refused for ${b.id}: ${refused}`)
      else if (leftover.length > 0) {
        const { error } = await svc.from("meter_readings").delete().eq("brokerage_id", b.id).in("id", leftover)
        if (error) console.error(`[usage-metering] stale meter_readings not removed for ${b.id}: ${error.message}`)
      }

      // ── COST ALLOCATION: (agent|team, cost_type) → allocated cents ───────
      // Agent and team are SEPARATE allocation rows (books never cross-roll).
      const alloc = new Map<string, { agent_id: string | null; team_id: string | null; cost_type: string; cents: number }>()
      const addAlloc = (agentId: string | null, teamId: string | null, costType: string, cents: number) => {
        if (cents <= 0 || (!agentId && !teamId)) return
        const key = `${agentId ?? ""}|${teamId ?? ""}|${costType}`
        const a = alloc.get(key) ?? { agent_id: agentId, team_id: teamId, cost_type: costType, cents: 0 }
        a.cents += cents
        alloc.set(key, a)
      }
      for (const e of ev) {
        addAlloc(e.agent_id, null, e.metric || "other", Number(e.cost_cents) || 0)
        if (e.team_id) addAlloc(null, e.team_id, e.metric || "other", Number(e.cost_cents) || 0)
      }
      for (const l of lg) addAlloc(l.agent_id, null, l.usage_type || "other", Number(l.cost_cents) || 0)
      for (const a of at) {
        addAlloc(a.agent_id, null, "ai", Number(a.cost_cents) || 0)
        if (a.team_id) addAlloc(null, a.team_id, "ai", Number(a.cost_cents) || 0)
      }

      // Same delete-then-insert hazard as the meters: refused clear → no re-insert.
      const { error: allocClearErr } = await svc.from("cost_allocation").delete().eq("brokerage_id", b.id).eq("period_label", periodLabel)
      if (allocClearErr) {
        console.error(`[usage-metering] cost_allocation clear refused for ${b.id} — allocation NOT rewritten this run: ${allocClearErr.message}`)
        continue
      }
      const allocRows = [...alloc.values()].map((a) => ({
        brokerage_id: b.id,
        agent_id: a.agent_id,
        team_id: a.team_id,
        cost_type: a.cost_type,
        period_label: periodLabel,
        allocated_cost_cents: a.cents,
        computed_at: now.toISOString(),
      }))
      if (allocRows.length > 0) {
        const { error } = await svc.from("cost_allocation").insert(allocRows)
        if (!error) out.allocationRows += allocRows.length
        else console.error(`[usage-metering] cost_allocation insert refused for ${b.id}: ${error.message}`)
      }
    } catch { /* per-brokerage isolation */ }
  }
  return out
}
