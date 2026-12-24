import {
NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { scoreContactNpv } from "@/lib/lifetime-customer-npv/scorer"
import { computeIncomeForecastForAgent } from "@/lib/income-forecast/forecaster"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decideCronRun } from "@/lib/kernel/cron-logging"
import { LIFETIME_ROSTER, contactRosterOrFilter } from "@/lib/contact-types"

export const dynamic = "force-dynamic"

/**
 * Daily Lifetime-NPV + Income-Forecast rollup
 *
 * Order matters:
 *   1. Score every closed/sphere contact's NPV (writes
 *      lifetime_customer_npv_scores rows used by both this cron AND the
 *      sphere panel)
 *   2. For each agent, compute an Income Forecast snapshot — which pulls
 *      the NPV scores we just wrote to derive the sphere-referral
 *      expected value, then adds it to the pipeline weighted forecast.
 *
 * GET = scheduled run (CRON_SECRET).
 * POST = admin-triggered one-brokerage or one-agent rerun.
 */

// TOMBSTONE (CLAUDE.md §1, §6). This was a FOURTH, private copy of the post-close
// contact_type roster and the only one with a DIFFERENT membership — so "the lifetime
// book" meant one population to the NPV forecast and another to the ads, sphere and
// win-back lanes. It also named `past_client`, which m539 retired: that member matched
// zero rows from the moment the migration landed. Survivor:
// lib/contact-types.ts:LIFETIME_CONTACT_TYPES (lifetime_customer — read through LIFETIME_ROSTER).
// COUNT MOVES, twice, and the second one REVERSES part of the first:
//   · at consolidation, this forecast's population lost `past_client` (0 live rows)
//     and gained `client`, bringing it into line with the other three lanes;
//   · at m563 the owner ruled "client isn't a type" and it was removed from the
//     column and from the roster, so the population loses `client` again. Live
//     effect today: NONE — the contact_type census is buyer 2, lifetime_customer 1,
//     seller 1, with zero rows on `client` and zero on `sphere`, so this cron
//     forecasts over the same single row it did before. The narrowing is real in
//     code and will bite only once a tenant has volume.
//   · at m1361 (wave 159, lane CT) 'sphere' left contact_type for contacts.tags, and
//     lane CT kept it on this roster through the tag.
//   · 2026-12-22 (wave 159, lane CV — owner §3: "Sphere is not lifetime history") the
//     COUNT MOVES DOWN, on purpose: THE LIFETIME ROSTER is the TYPE alone now
//     (lib/contact-types.ts LIFETIME_ROSTER), so this forecast — a projected repeat and
//     referral value "for every closed contact", shown on /lifetime-customers — scores
//     proven past clients only and never lists a sphere friend as a lifetime customer.
//     Live effect today: none (0 rows carry the 'sphere' tag on hrvaqgvukzxfskkcrwbt).

export async function GET(request: NextRequest) {
  // Cron auth — see lib/cron-auth.ts
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const ctx = await createCronRunContextAction({
    cron_name: "lifetime-npv-forecast-rollup",
    cron_path: "/app/api/cron/lifetime-npv-forecast-rollup/route.ts",
  })
  if (ctx.data?.held) return NextResponse.json({ success: true, held: true, decision: ctx.data.decision }) // cron decision door (155R1): held before any domain write
  if (!ctx.success || !ctx.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = ctx.data.context_id
  await recordCronStartAction({ context_id: contextId })

  const svc = createServiceClient()
  const summary = {
    brokerages_processed: 0,
    contacts_scored:      0,
    forecast_snapshots:   0,
    errors:               0,
  }

  try {
    const { data: brokerages } = await svc.from("brokerages").select("id").is("deleted_at", null)

    for (const b of (brokerages ?? []) as Array<{ id: string }>) {
      summary.brokerages_processed += 1

      // Step 1 — score every PROVEN lifetime customer in this brokerage (the type; never a sphere tag — lane CV)
      const { data: contacts, error: contactsError } = await svc
        .from("contacts")
        .select("id")
        .eq("brokerage_id", b.id)
        .or(contactRosterOrFilter(LIFETIME_ROSTER))
        .is("deleted_at", null)
      // CLAUDE.md §3 — a refused roster read scores nobody; it is COUNTED as an error, never read as "no lifetime contacts".
      if (contactsError) {
        console.error(`[lifetime-npv-rollup] brokerage ${b.id}: lifetime roster read refused:`, contactsError.message)
        summary.errors += 1
      }

      // One read of each agent's own commission history per brokerage run (the referral value's only basis).
      const historyCache = new Map()
      for (const c of (contacts ?? []) as Array<{ id: string }>) {
        try {
          await scoreContactNpv({ contactId: c.id, brokerageId: b.id, historyCache })
          summary.contacts_scored += 1
        } catch (e) {
          console.error(`[lifetime-npv-rollup] contact ${c.id}:`, e)
          summary.errors += 1
        }
      }

      // Step 2 — income forecast per agent (now that NPV is current)
      const { data: agents } = await svc
        .from("users")
        .select("id")
        .eq("brokerage_id", b.id)
        .eq("user_type", "agent")

      for (const a of (agents ?? []) as Array<{ id: string }>) {
        try {
          await computeIncomeForecastForAgent({ agentId: a.id, brokerageId: b.id })
          summary.forecast_snapshots += 1
        } catch (e) {
          console.error(`[lifetime-npv-rollup] agent forecast ${a.id}:`, e)
          summary.errors += 1
        }
      }
    }

    await recordCronSuccessAction({
      context_id:        contextId,
      records_processed: summary.contacts_scored + summary.forecast_snapshots,
      metadata:          summary,
    })
    return NextResponse.json({ message: "Lifetime NPV + Forecast rollup complete", summary })
  } catch (e) {
    const message = e instanceof Error ? e.message : "Rollup failed"
    await recordCronFailureAction({ context_id: contextId, error: message })
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  // Cron auth — see lib/cron-auth.ts
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth
  try {
    const { brokerage_id, agent_id, contact_id } = await request.json() as {
      brokerage_id: string
      agent_id?:    string
      contact_id?:  string
    }
    if (!brokerage_id) return NextResponse.json({ error: "brokerage_id required" }, { status: 400 })
    const cronDoor = await decideCronRun({ cron_name: "lifetime-npv-forecast-rollup", cron_path: "/app/api/cron/lifetime-npv-forecast-rollup/route.ts", brokerage_id }) // cron decision door (155R1): this tenant's halt too
    if (cronDoor.held) return NextResponse.json({ success: true, held: true, decision: cronDoor.decision })

    if (contact_id) {
      const npv = await scoreContactNpv({ contactId: contact_id, brokerageId: brokerage_id })
      return NextResponse.json({ success: true, npv })
    }
    if (agent_id) {
      const forecast = await computeIncomeForecastForAgent({ agentId: agent_id, brokerageId: brokerage_id })
      return NextResponse.json({ success: true, forecast })
    }
    return NextResponse.json({ error: "agent_id or contact_id required" }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Rerun failed" }, { status: 500 })
  }
}
