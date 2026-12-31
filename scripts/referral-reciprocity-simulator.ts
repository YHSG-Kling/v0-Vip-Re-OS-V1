#!/usr/bin/env tsx
/**
 * scripts/referral-reciprocity-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Proves REFERRAL THANKS (lib/referrals/referral-reciprocity-runner.ts + the cron's runner,
 * lib/referrals/referral-reciprocity-runner.ts).
 *
 * LANE FX-C (wave 159 — legal item, RESPA §8) REWROTE THIS PROOF ONTO THE NEW RULE. TOMBSTONE: it used to prove the
 * "reciprocity tracker" — inbound referrals measured against our OUTBOUND business (vendor_bookings through an exact-NAME
 * auto-link) with a nudge to send business back on a one-sided partner. A referral is never tied to business sent back: the
 * outbound count, the one-sided / balanced / untracked verdicts and the auto-link are gone. The rule now is inbound only — a
 * partner who has referred clients earns a thank-you nudge to the agent who keeps them, carrying REFERRAL_THANKS_RESPA_LINE;
 * a same-named vendor is a SUGGESTION staff confirm, never a write. The driven in-memory proof of the runner is
 * scripts/wave159-sp-guard.ts section Q.
 *
 * Layer 1 (pure): the thank-you verdict and its copy — no outbound input, the RESPA line on every flagged message, no
 *   reciprocity framing (with a positive control that the finder catches the retired copy).
 * Layer 2 (live, gated on credentials): seed a vendor and an UNLINKED partner with the same name that has referred 5 →
 *   thank_referrer; the partner's vendor_id is NOT written (the suggestion is never a link); re-run idempotent. Seeds removed
 *   and the removal counted.
 *
 * Run: npx tsx scripts/referral-reciprocity-simulator.ts   (npm run test:referral-reciprocity)
 */
import {
  classifyReciprocity,
  buildReciprocityReport,
  normalizeName,
  MIN_RECEIVED,
  REFERRAL_THANKS_RESPA_LINE,
  type PartnerReciprocityInput,
} from "../lib/referrals/referral-reciprocity-runner"

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
function report() {
  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) { console.log(" ✗ Failures:"); for (const f of failures) console.log(`   - ${f}`); process.exit(1) }
  console.log(" ✅ Referral thanks verified — inbound only, the RESPA line on every nudge, never a link without staff.")
  console.log(" REFERRAL_RECIPROCITY_PASS")
  process.exit(0)
}

const P = (over: Partial<PartnerReciprocityInput>): PartnerReciprocityInput => ({
  partnerId: "p", partnerName: "Acme Lending", partnerType: "mortgage_broker", received: 0, ...over,
})
/** The retired framing: send business back / reciprocate / a balance of business. */
const RECIPROCITY_FRAMING = /reciproc|send (them )?business back|you've sent|two-way|imbalance|one-sided/i

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" Referral thanks simulator (RESPA §8 — a referral is never tied to business sent back)")
  console.log("══════════════════════════════════════════════════")

  console.log("\n[Layer 1 · the thank-you verdict]")
  const thanked = classifyReciprocity(P({ received: 5 }))
  check(`a partner who referred ≥${MIN_RECEIVED} → thank_referrer + flagged`, thanked.status === "thank_referrer" && thanked.flagged)
  check("thin history → insufficient, not flagged", (() => { const r = classifyReciprocity(P({ received: MIN_RECEIVED - 1 })); return r.status === "insufficient" && !r.flagged })())
  check("the flagged message carries the RESPA line verbatim", thanked.message.includes(REFERRAL_THANKS_RESPA_LINE))
  check("the RESPA line names the rule: never business, a referral or anything of value in return",
    /never business, a referral or anything of value in return/.test(REFERRAL_THANKS_RESPA_LINE) && /RESPA/.test(REFERRAL_THANKS_RESPA_LINE))
  check("no reciprocity framing in the message (the RESPA line itself aside)", !RECIPROCITY_FRAMING.test(thanked.message.replace(REFERRAL_THANKS_RESPA_LINE, "")), thanked.message)
  check("POSITIVE CONTROL: the framing finder catches the retired copy", RECIPROCITY_FRAMING.test("Reciprocate a top referrer — you've sent them 0 bookings"))
  // An input that still carries an outbound count is IGNORED: the verdict is the same with or without it.
  const withSent = classifyReciprocity({ ...P({ received: 5 }), sent: 0 } as never)
  check("an outbound count, if a caller still passed one, changes nothing (inbound only)", withSent.status === thanked.status && withSent.message === thanked.message)
  check("the verdict object reports no outbound measure (no sent / imbalance field)", !("sent" in thanked) && !("imbalance" in thanked))

  const rep = buildReciprocityReport([
    P({ partnerId: "a", received: 6 }),
    P({ partnerId: "b", received: 3 }),
    P({ partnerId: "c", received: 1 }),
  ])
  check("the report flags every partner who has referred enough (a, b) and not the thin one (c)", rep.flagged.length === 2 && !rep.flagged.some((f) => f.partnerId === "c"))
  check("flagged sorted by referrals received (biggest first)", rep.flagged[0].partnerId === "a")
  check("the report keeps no 'untracked outbound' list (nothing is measured outbound)", !("untracked" in rep))
  check("name normalization (used only to SUGGEST a link, never to write one)", normalizeName("Acme Lending, LLC ") === "acme lending llc")

  console.log("\n[Layer 2 · live: thank_referrer; a same-named vendor is never linked by the runner]")
  const hasCreds =
    !!process.env.SUPABASE_SERVICE_ROLE_KEY &&
    !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)
  if (!hasCreds) {
    console.log("  ⏭  Skipped — SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set (pure layer ran).")
    return report()
  }
  const { createServiceClient } = await import("../lib/supabase/service")
  const { runReferralReciprocity, PARTNER_VENDOR_LINK_SUGGESTION_TYPE } = await import("../lib/referrals/referral-reciprocity-runner")
  const svc = createServiceClient()
  const { data: brokerage } = await svc.from("brokerages").select("id").limit(1).maybeSingle()
  if (!brokerage) { console.log("  ⏭  Skipped — need a real brokerage."); return report() }
  const brokerageId = (brokerage as any).id
  const { data: agent } = await svc.from("agents").select("id").eq("brokerage_id", brokerageId).eq("is_active", true).limit(1).maybeSingle()
  const uuid = () => (globalThis.crypto ?? require("node:crypto").webcrypto).randomUUID()

  const vendorId = uuid()
  const partnerId = uuid()
  const sharedName = `ZZ Inspector ${uuid().slice(0, 8)}`
  try {
    // vendors.category ('inspector') and referral_partners.partner_type ('home_inspector') are different vocabularies for the
    // same trade (lib/compliance/vendor-respa.ts normalises across both).
    const { error: vErr } = await svc.from("vendors").insert({ id: vendorId, brokerage_id: brokerageId, name: sharedName, category: "inspector" })
    check("seed: vendor inserted", !vErr, vErr?.message)
    // UNLINKED partner with the SAME name, referred 5 — the old runner would have linked it by name and called it one-sided.
    const { error: pErr } = await svc.from("referral_partners").insert({
      id: partnerId, brokerage_id: brokerageId, agent_id: (agent as any)?.id ?? null, partner_name: sharedName, partner_type: "home_inspector",
      total_referrals_received: 5, active: true,
    })
    check("seed: partner inserted", !pErr, pErr?.message)

    const r = await runReferralReciprocity({ brokerageId }, svc)
    const mine = r.report.find((p) => p.partnerId === partnerId)
    check("the partner who referred 5 → thank_referrer (flagged)", mine?.status === "thank_referrer" && mine?.flagged === true, JSON.stringify(mine))
    const { data: after, error: aErr } = await svc.from("referral_partners").select("vendor_id").eq("id", partnerId).maybeSingle()
    check("the same-named vendor was NOT linked by the runner (referral_partners.vendor_id still null)", !aErr && (after as any)?.vendor_id === null, aErr?.message ?? JSON.stringify(after))
    if ((agent as any)?.id) {
      const { data: sugg } = await svc.from("notifications").select("id, body").eq("entity_id", partnerId).eq("type", PARTNER_VENDOR_LINK_SUGGESTION_TYPE)
      check("…it was SUGGESTED to the keeping agent instead (one bell, 'Nothing was linked automatically')", (sugg ?? []).length === 1 && /Nothing was linked automatically/.test(String((sugg as any[])[0]?.body)))
    } else console.log("  ⏭  No active agent in the seed brokerage — the suggestion bell needs a keeping agent; not asserted.")
    const { data: nudge } = await svc.from("notifications").select("body").eq("entity_id", partnerId).eq("type", "referral_reciprocity")
    if ((agent as any)?.id) check("the thank-you nudge carries the RESPA line", (nudge ?? []).some((n: any) => String(n.body).includes(REFERRAL_THANKS_RESPA_LINE)))

    const r2 = await runReferralReciprocity({ brokerageId }, svc)
    check("re-run within the window nudges nothing again and suggests nothing again (idempotent)", r2.escalated === 0 && r2.linkSuggested === 0, JSON.stringify({ escalated: r2.escalated, linkSuggested: r2.linkSuggested }))
  } finally {
    await svc.from("manager_signals").delete().eq("entity_id", partnerId).select("id").then(() => {}, () => {})
    await svc.from("notifications").delete().eq("entity_id", partnerId).in("type", ["referral_reciprocity", "partner_vendor_link_suggested"]).select("id").then(() => {}, () => {})
    const { data: goneP } = await svc.from("referral_partners").delete().eq("id", partnerId).select("id")
    const { data: goneV } = await svc.from("vendors").delete().eq("id", vendorId).select("id")
    const { count } = await svc.from("referral_partners").select("id", { count: "exact", head: true }).eq("id", partnerId)
    check("cleanup: the seeded partner and vendor were removed (each delete counted 1; 0 partner rows remain)", (goneP ?? []).length === 1 && (goneV ?? []).length === 1 && (count ?? 0) === 0)
  }
  report()
}

main().catch((e) => { console.error(e); process.exit(1) })
