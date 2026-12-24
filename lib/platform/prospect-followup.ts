// lib/platform/prospect-followup.ts
// ─────────────────────────────────────────────────────────────────────────────
// PLATFORM PROSPECT FOLLOW-UP — the platform runs its OWN speed-to-lead.
//
// The growth funnel captured hand-raises (site form, phone reception, unclaimed-
// territory recruiting scrape) but nothing followed up: a 'new' prospect sat on
// the board until a marketing human noticed. The platform preaches speed-to-lead
// to its tenants — it now practices it.
//
// THE LADDER (deduped by followup_count + last_followup_at, l72-s05):
//   INTRO  — status 'new', ≥1h old (a human window to intercept), email on file
//            → the canonical composeProspectOutreach pitch → status 'contacted'
//   NUDGE  — status 'contacted', exactly one touch, ≥3 days quiet
//            → composeProspectNudge (one respectful nudge, then silence)
//   STOP   — trial / converted / lost never touched; suppressed emails skipped
//            (the platform's own suppression list is a legal boundary).
//
// HONESTY RULES: a failed send changes NOTHING (the prospect stays eligible for
// the next run — no fake 'contacted' stamps); every send is audited to
// superadmin_audit_log with actor 'system:prospect_followup'; sends are
// sentinel-friendly (counters reported, nothing silently swallowed).
//
// ── WAVE 146 (lane 146B) — OWNER RULING 7: "Yes platforms prospect funnel should be arbitrated." ──────────────
// The ladder above stays the deterministic ENVELOPE (who is eligible, when, at most one nudge, the suppression list, an
// open human handoff, a requested callback). Inside it, every released touch now goes to the arbiter
// (lib/ai-isa/followup-arbiter.ts arbitrateProspectFollowup) — platform scope, platform sales authority, platform facts
// only (no tenant data, no cross-tenant memory):
//   · a prospect who WROTE BACK after our last touch (details.last_inbound_at — lib/communications/inbound-record.ts) is
//     a person's job: platform staff are told and the ladder stands down (details.human_handoff), never an automated nudge;
//   · otherwise the model chooses SEND NOW, a bounded WAIT, or HAND TO STAFF. A wait is audited and bounded by the
//     policy's maxDeferDays (counted from this sweep's own audit rows — the ladder keeps no other state); an outage keeps
//     the ladder's send. Every decision rides the audit row (details.arbitration).
//
// ── WAVE 159 (lane 159I) — THE PLATFORM MARKETING LOOP, ACTIVE BUT HELD ──────────────────────────────────────────────────────
// 159E2 cross-lane: this ladder used to call the RAW provider sender, outside the one email dispatcher's footer / unsubscribe
// enforcement. Every touch now goes through lib/providers/dispatch.ts dispatchPlatformEmail — the PLATFORM SCOPE of that one
// dispatcher (platform suppression list, the platform opt-out, the platform's footer re-checked, the platform's own sender and
// evidence door; never a tenant id, table or credential). Readiness is resolved ONCE per sweep
// (lib/platform/platform-marketing-loop.ts resolvePlatformSendReadiness): until the opt-in wording, the privacy notice, the postal
// address, the sender, the public deployment and the signing key are all ready, every eligible touch is HELD — before the arbiter
// (no model spend on a send that cannot go), nothing is stamped, and ONE `platform_marketing.sends_held` row says what is missing.
// A prospect who came back is still handed to a person while held: that answer costs nothing and sends nothing.
// The intro's basis is the person's OWN request: a prospect who was found or referred (an unclaimed-territory scrape, a sourced
// post, a third party's referral — platform-marketing-loop.ts platformProspectAskedThemselves) gets no automated email without a
// recorded opt-in; platform staff reach them in person. The one nudge always needs a recorded opt-in on approved wording.
//
// ── RESUME 2026-12-07 (owner OC-21) — THE CHANNEL RULE ──────────────────────────────────────────────────────────────────
// Which channel a touch may use is ONE rule (platform-marketing-loop.ts platformOutreachChannel): email where permitted; with no
// electronic permission, a LETTER to a lawfully sourced business address may be PROPOSED for a first introduction (this sweep runs
// platform-marketing-loop.ts proposePlatformLetters after the intro rung: recorded on the prospect row and in evidence, counted —
// never printed, mailed or paid for); never around an opt-out, never
// to a suppressed person; never an automated text or call (the rule cannot answer either).
//
// ── WAVE 159 (lane 159E2 resume) — OWNER RULING OC-21 + the CAN-SPAM footer ───────────────────────────────────────────────────
// An intro and a nudge selling the software are MARKETING (campaign-purpose.ts COMMERCIAL_EMAIL_SOURCES: platform_prospect_intro
// / _nudge), whoever raised their hand first. At base they went out as a bare paragraph: no unsubscribe, no sender, no postal
// address, no List-Unsubscribe. Each touch is now assembled by the ONE assembler as the PLATFORM's email (assemble-email.ts,
// publisher 'platform': the platform brand kit's legal name and postal address, its own signed opt-out, the advertisement label,
// never a tenant's identity) and does not go while the footer lacks anything (counted as footerRefused, audited, retried next
// run once the brand kit is complete). A person who used that link (details.email_opt_out) is excluded in both rung QUERIES.
// 159I merge: ONE path — the touch is assembled HERE by the one assembler (E2's), then handed, assembled, to dispatchPlatformEmail
// (159I's gate: it re-checks the footer and owns the send and its receipt). The opt-out, the purpose and the footer are E2's; the
// readiness hold, the channel rule and the platform's evidence are 159I's. Neither half has a second copy.
//
// ── WAVE 159 (round QZ, lane QD — owner 2026-12-15: "p20 media artifact choice and prospect-funnel content") ─────────────────────
// The two rungs used to send a FIXED pair — the intro pitch, then the nudge — whoever the prospect was. Inside the unchanged
// envelope each released touch is now PLANNED by THE chooser (lib/video/situation-artifact-choice.ts chooseSituationArtifact, kind
// prospect_followup): the written guide, the pricing page, the approved product video, a consultation offer, a person, or nothing —
// ordered by what the prospect SAID they need (growth-funnel.ts prospectStatedNeeds: their own form answers and note), gated by the
// one channel rule, by what was already sent (read back from this sweep's own receipts), and by whether the asset exists with a
// working link. The plan — the choice, every alternative it weighed and why, and the follow-on after a reply or a delivery failure —
// rides each receipt. With nothing said, it is the old pair exactly. AN EMAIL THE PROVIDER REFUSES PERMANENTLY (a bounce) is no
// longer retried forever: the address is stamped undeliverable (details.email_undeliverable), both rungs exclude it, the channel
// rule reads it as no email, and the alternate decided with the touch is taken — a letter PROPOSED by this same sweep's letter step
// where the rule allows one, otherwise a person on the platform team. A transient failure still changes nothing.

import { composeProspectOutreach, composeProspectNudge, composeProspectArtifactTouch, prospectStatedNeeds } from "@/lib/platform/growth-funnel"
import { isEmailOnSuppressionList } from "@/lib/platform/suppression-list"
import { recordPlatformEvidence } from "@/lib/platform/platform-evidence"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { PLATFORM_SEND_PORT, type PlatformSendReadiness } from "@/lib/platform/platform-marketing-loop"

const INTRO_MIN_AGE_MS = 60 * 60 * 1000        // 1 hour — a human can intercept first
const NUDGE_QUIET_MS = 3 * 24 * 60 * 60 * 1000 // 3 days of silence before the one nudge
const BATCH = 25                                // per-run ceiling per rung

export interface ProspectFollowupSummary {
  introsSent: number
  nudgesSent: number
  suppressedSkipped: number
  sendFailures: number
  /** Wave 146: touches the arbiter held (bounded) / handed to platform staff. */
  arbiterWaits: number
  staffHandoffs: number
  /** Wave 159: eligible touches HELD because platform sending is not ready yet (nothing sent, nothing stamped). */
  heldUntilReady: number
  /** Wave 159: prospects who unsubscribed from the platform's marketing email (the platform's own opt-out). */
  optedOutSkipped: number
  /**
   * Wave 159: touches not sent because no marketing opt-in on approved wording is on file — every nudge needs one, and so does an
   * intro to a person who did not ask about the platform themselves (a scraped or referred prospect; platform staff reach them).
   */
  awaitingOptIn: number
  /** OC-21: letters PROPOSED (not sent, not paid for) for a first introduction where email is not permitted. */
  directMailProposed: number
  /** Wave 159 (159E2): touches NOT sent because the platform's marketing footer was incomplete (e.g. no postal address on file). */
  footerRefused: number
  /** Wave 159 (QD): emails the provider refused PERMANENTLY — the address is stamped undeliverable and the alternate is taken. */
  deliveryAlternates: number
  /** Wave 159 (QD): touches not sent because the artifact plan could not be made (what was sent before could not be read). */
  planHeld: number
  /** Wave 159 (QD): prospects skipped because their address was already recorded undeliverable (the alternate was taken then). */
  undeliverableSkipped: number
}

type ProspectRow = {
  id: string; name: string | null; email: string; company?: string | null; role_interest: string | null; interest_note?: string | null
  source?: string | null; created_at?: string | null; last_followup_at?: string | null; followup_count?: number | null
  details?: Record<string, unknown> | null
}

/** Wave 159 (QD): one prospect's artifact plan — THE chooser's answer and the needs it was ordered by. */
type TouchPlan = { choice: import("@/lib/video/situation-artifact-choice").ArtifactChoice; needs: import("@/lib/video/situation-artifact-choice").ProspectNeed[] }

export interface ProspectFollowupDeps {
  /** The arbiter seam (default: lib/ai-isa/followup-arbiter.ts arbitrateProspectFollowup). */
  arbitrate?: (a: Parameters<typeof import("@/lib/ai-isa/followup-arbiter").arbitrateProspectFollowup>[0]) => ReturnType<typeof import("@/lib/ai-isa/followup-arbiter").arbitrateProspectFollowup>
  /** Platform staff bell (default: lib/notifications/platform-staff.ts notifyPlatformStaff). */
  notifyStaff?: (n: { type: string; title: string; body: string; prospectId: string }) => Promise<number>
  /** Wave 159: a readiness verdict already resolved (default: resolvePlatformSendReadiness, once per sweep). */
  readiness?: PlatformSendReadiness
  /** Wave 159: the PROVIDER seam handed to dispatchPlatformEmail (default: its own messaging sender). Every gate still runs. */
  send?: import("@/lib/providers/dispatch").PlatformDispatchDeps["send"]
  /**
   * 159I (OS-coverage P0): WHO ASKED — handed to every dispatchPlatformEmail below. Required: the sweep refuses to run without it
   * (its one caller, app/api/cron/platform-prospect-followup/route.ts, passes the registered automation after verifyCronAuth).
   */
  initiator?: import("@/lib/providers/dispatch").PlatformSendInitiator
  /**
   * Wave 159 (QD): the APPROVED assets a touch may link (default, read once per sweep: the published pricing page and the demo-request
   * page on the brand's own site, and the newest approved or posted product video in platform_social_drafts). null = none.
   */
  assets?: () => Promise<import("@/lib/video/situation-artifact-choice").ProspectArtifactContext["assets"]>
  now?: Date
}

/** Wave 159 (QD): a provider's word that the ADDRESS cannot be delivered to — permanent, unlike an outage or a refused gate. */
const PERMANENT_DELIVERY_FAILURE = /bounce|undeliverable|invalid (recipient|address|email)|(mailbox|address|user|recipient) (does not exist|not found|unavailable|unknown)|no such user|user unknown|recipient (address )?rejected|hard[- ]?bounce/i
const GATE_REFUSAL_KEYS = /^(platform_|marketing_footer_gate$|content_safety_gate$)/
function isPermanentDeliveryFailure(r: { success: boolean; held?: boolean; providerKey?: string | null; error?: string | null }): boolean {
  return !r.success && !r.held && !GATE_REFUSAL_KEYS.test(String(r.providerKey ?? "")) && PERMANENT_DELIVERY_FAILURE.test(String(r.error ?? ""))
}

// 159I merge — TOMBSTONE: 159E2's per-row `optedOutOfPlatformEmail` stood here. The same stamp (details.email_opt_out) has ONE
// reader, platform-marketing-loop.ts platformOptedOut, which the channel rule below (consentStops) asks per row; both rung QUERIES
// still exclude it first.

const hoursBetween = (later: number, earlier: string | null | undefined): number | null =>
  earlier && !Number.isNaN(Date.parse(earlier)) ? Math.max(0, Math.round((later - Date.parse(earlier)) / 3_600_000)) : null

export async function runProspectFollowupSweep(svc: any, deps: ProspectFollowupDeps = {}): Promise<ProspectFollowupSummary> {
  if (!deps.initiator) throw new Error("Not run: the platform follow-up was started without a verified platform initiator, so no platform email may be sent.")
  const initiator = deps.initiator
  const out: ProspectFollowupSummary = { introsSent: 0, nudgesSent: 0, suppressedSkipped: 0, sendFailures: 0, arbiterWaits: 0, staffHandoffs: 0, heldUntilReady: 0, optedOutSkipped: 0, awaitingOptIn: 0, directMailProposed: 0, footerRefused: 0, deliveryAlternates: 0, planHeld: 0, undeliverableSkipped: 0 }
  const { dispatchPlatformEmail } = await import("@/lib/providers/dispatch")
  const { resolvePlatformSendReadiness, platformOptedOut, platformOutreachChannel, proposePlatformLetters, platformBodyHtml, PLATFORM_SEND_KIND_RULES } = await import("@/lib/platform/platform-marketing-loop")
  const { assembleEmail } = await import("@/lib/kernel/communications/assemble-email")
  const { classifyEmailPrimaryPurpose } = await import("@/lib/providers/campaign-purpose")
  const { loadProductBrand } = await import("@/lib/platform/product-brand")
  const brand = await loadProductBrand(svc)
  // ONE readiness verdict for the whole sweep — the same one every dispatch below is handed.
  const readiness = deps.readiness ?? await resolvePlatformSendReadiness(svc, { brand })
  const nowMs = (deps.now ?? new Date()).getTime()
  const nowIso = new Date(nowMs).toISOString()
  const { DEFAULT_FOLLOWUP_POLICY } = await import("@/lib/ai-isa/followup-policy")
  const policy = DEFAULT_FOLLOWUP_POLICY
  const budget = { remaining: policy.arbiter.maxDecisionsPerRun }
  const arbitrate = deps.arbitrate ?? (async (a) => (await import("@/lib/ai-isa/followup-arbiter")).arbitrateProspectFollowup(a))
  const notifyStaff = deps.notifyStaff ?? (async (n) => {
    const { notifyPlatformStaff } = await import("@/lib/notifications/platform-staff")
    return notifyPlatformStaff(svc, { type: n.type, title: n.title, body: n.body, entityType: "platform_prospect", entityId: n.prospectId, priority: "high" })
  })

  const audit = async (action: string, prospectId: string, details: Record<string, unknown>) => {
    // Sentinel-tracked (the ratchet caught this as a raw silencer): a lost
    // audit row is a data-flow loss the repair digest should see.
    await sentinelWrite(svc, svc.from("superadmin_audit_log").insert({
      actor_user_id: null, actor_email: "system:prospect_followup", action,
      target_type: "platform_prospect", target_id: prospectId, details,
    }), { table: "superadmin_audit_log", flow: "prospect_followup_audit" })
  }

  /**
   * 159E2 (resume — OC-21): ONE touch assembled as the PLATFORM's marketing email by the ONE assembler. null = the footer is
   * incomplete (named in `missing`) or the assembly failed — the touch does not go (fail closed) and is retried next run.
   */
  const platformMarketingEmail = async (to: string, draft: { subject: string; body: string }, kind: "prospect_intro" | "prospect_nudge") => {
    // 159I merge: the source is the kind's (platform-marketing-loop.ts PLATFORM_SEND_KIND_RULES), and the body is ESCAPED
    // (platformBodyHtml) — a composed body never reaches html raw.
    const purpose = classifyEmailPrimaryPurpose({ systemSource: PLATFORM_SEND_KIND_RULES[kind].source })
    const built = await assembleEmail({
      bodyHtml: platformBodyHtml(draft.body), bodyText: draft.body,
      userId: "", brokerageId: "", recipientEmail: to, commercial: purpose.commercial, channelPurpose: purpose.channelPurpose, publisher: "platform",
    }).catch((e: unknown) => { console.error(`[prospect-followup] email assembly failed: ${e instanceof Error ? e.message : String(e)}`); return null })
    if (!built) return { ok: false as const, missing: ["the email footer could not be built"] }
    if (purpose.commercial && built.footer.missing.length > 0) return { ok: false as const, missing: built.footer.missing }
    return { ok: true as const, html: built.html, text: built.text, headers: built.headers, footer: built.footer }
  }

  /** Days the arbiter already held this prospect (its own wait audit rows inside maxDeferDays). Unreadable → no more waiting. */
  const daysDeferred = async (prospectId: string): Promise<number> => {
    const since = new Date(nowMs - policy.arbiter.maxDeferDays * 86_400_000).toISOString()
    const { data, error } = await svc.from("superadmin_audit_log").select("id")
      .eq("target_type", "platform_prospect").eq("target_id", prospectId).eq("action", "platform_prospect.followup_wait").gte("created_at", since)
    if (error) return policy.arbiter.maxDeferDays
    return (data ?? []).length
  }

  /** Did the prospect come back since our last touch? Deterministic and free — no model call. */
  const cameBack = async (p: ProspectRow): Promise<boolean> => {
    const details = (p.details ?? {}) as Record<string, unknown>
    const lastInbound = typeof details.last_inbound_at === "string" ? details.last_inbound_at : null
    const lastTouch = p.last_followup_at ?? p.created_at ?? null
    const wrote = !!lastInbound && (!lastTouch || Date.parse(lastInbound) > Date.parse(lastTouch))
    // Two inbound writers feed "they came back": an emailed reply (details.last_inbound_at — contract C1's platform path,
    // fed by app/api/webhooks/inbound-mail) and a CALL to the platform reception line (platform_reception_calls.prospect_id —
    // written by app/api/voice/twilio/inbound + turn). An unreadable call log is said, and the email fact still decides.
    let called = false
    if (!wrote && lastTouch) {
      const { data: calls, error: callErr } = await svc.from("platform_reception_calls").select("id")
        .eq("prospect_id", p.id).gt("started_at", lastTouch).limit(1)
      if (callErr) console.warn(`[prospect-followup] reception call log unreadable for ${p.id}: ${callErr.message}`)
      else called = (calls ?? []).length > 0
    }
    return wrote || called
  }

  /** A PERSON takes it: platform staff are told, and the ladder stands down while the handoff is open (audited). */
  const handToPerson = async (p: ProspectRow, rung: "intro" | "nudge", replied: boolean, why: string, arbitration: Record<string, unknown>, given?: TouchPlan | null): Promise<void> => {
    const plan = given ?? plans.get(p.id) ?? null
    // Wave 159 (QD): the person is told what the prospect SAID they need (in words, never an id) and the follow-on the plan chose.
    const needs = plan?.needs.length ? ` They said they need: ${plan.needs.map((n) => NEED_WORDS[n]).join(", ")}.` : ""
    const staffNotified = await notifyStaff({
      type: "platform_prospect_handoff",
      title: replied ? "A platform prospect wrote back" : "A platform prospect needs a person",
      body: `${p.name ?? p.email}${p.company ? ` (${p.company})` : ""} — ${why}${needs}`,
      prospectId: p.id,
    })
    const { markProspectHandoff } = await import("@/lib/platform/prospect-capture")
    await markProspectHandoff(svc, { prospectId: p.id, reason: replied ? "prospect replied — a person answers" : "arbiter handed to a person", channel: "arbiter", staffNotified })
    await audit("platform_prospect.followup_handoff", p.id, { rung, staff_notified: staffNotified, replied, arbitration, ...(plan ? { plan: planRecord(plan), follow_on: plan.choice.followOn?.afterReply ?? null } : {}) })
    out.staffHandoffs++
  }

  // ── WAVE 159 (QD): THE ARTIFACT PLAN — one chooser, per prospect, before any model spend ───────────────────────────────────────
  const chooser = await import("@/lib/video/situation-artifact-choice")
  type Assets = import("@/lib/video/situation-artifact-choice").ProspectArtifactContext["assets"]
  type History = import("@/lib/video/situation-artifact-choice").ProspectArtifactContext["history"]
  const site = /^https:\/\//.test(brand.ctaUrl ?? "") ? String(brand.ctaUrl).replace(/\/$/, "") : null
  let assetsMemo: Promise<Assets> | null = null
  const assets = (): Promise<Assets> => (assetsMemo ??= (deps.assets ?? (async (): Promise<Assets> => {
    // The platform's own APPROVED product video: the newest approved or posted video draft with its file attached (platform_social_drafts,
    // written by lib/platform/product-content-autopilot.ts and approved by platform staff). The table holds no thumbnail — the play
    // link is the variant's link. An unreadable read offers no video (said in the plan), never a guessed one.
    const { data, error } = await svc.from("platform_social_drafts").select("id, video_url, status")
      .eq("media_type", "video").in("status", ["approved", "posted"]).not("video_url", "is", null)
      .order("updated_at", { ascending: false }).limit(1)
    if (error) console.warn(`[prospect-followup] the approved product video could not be read — not offered this run: ${error.message}`)
    const row = (!error ? ((data ?? []) as Array<{ id: string; video_url: string | null }>)[0] : undefined) ?? null
    return {
      calculator: site ? { url: `${site}/pricing` } : null,
      consultation: site ? { url: `${site}/demo` } : null,
      video: row?.video_url ? { table: "platform_social_drafts", id: row.id, playUrl: row.video_url, thumbnailUrl: null, format: "video_reel", audience: "platform_prospect", compliance: "approved" } : null,
    }
  }))())

  /**
   * What already went to them, READ BACK from this sweep's own receipts (intro_sent / nudge_sent carry the artifact; a receipt from
   * before this wave is the old pair — the intro was the guide, the nudge the consultation offer — and an alternate names the failed
   * one). null = unreadable: the "never twice" gate cannot run, so a nudge is not planned (fail closed); an intro has nothing before it.
   */
  const touchHistory = async (p: ProspectRow): Promise<History | null> => {
    const { data, error } = await svc.from("superadmin_audit_log").select("action, details")
      .eq("target_type", "platform_prospect").eq("target_id", p.id)
      .in("action", ["platform_prospect.intro_sent", "platform_prospect.nudge_sent", "platform_prospect.followup_alternate"])
    if (error) return null
    const ids = chooser.PROSPECT_ARTIFACT_LABEL as Record<string, string>
    return ((data ?? []) as Array<{ action: string; details: Record<string, unknown> | null }>).map((r) => {
      const named = typeof r.details?.artifact === "string" && r.details.artifact in ids ? (r.details.artifact as History[number]["artifact"]) : null
      if (r.action === "platform_prospect.followup_alternate") return { artifact: (typeof r.details?.failed_artifact === "string" && r.details.failed_artifact in ids ? r.details.failed_artifact : "written_guide") as History[number]["artifact"], outcome: "delivery_failed" as const }
      return { artifact: named ?? (r.action === "platform_prospect.intro_sent" ? "written_guide" : "consultation"), outcome: "sent" as const }
    })
  }

  const plans = new Map<string, TouchPlan>()
  const planTouch = async (p: ProspectRow, rung: "intro" | "nudge"): Promise<TouchPlan | null> => {
    const history = await touchHistory(p)
    if (!history && rung === "nudge") return null
    const kind = rung === "intro" ? "prospect_intro" : "prospect_nudge"
    const details = (p.details ?? {}) as Record<string, unknown>
    // The ONE channel rule, asked twice: now (email is permitted — consentStops passed), and as if this email bounced.
    const now = platformOutreachChannel({ kind, details, source: p.source, hasEmail: true, suppressed: false, brand })
    const ifFails = platformOutreachChannel({ kind, details: { ...details, email_undeliverable: { at: nowIso } }, source: p.source, hasEmail: true, suppressed: false, brand })
    const needs = prospectStatedNeeds(details, p.interest_note)
    const choice = chooser.chooseSituationArtifact({
      kind: "prospect_followup", sourceFacts: [], agentAssigned: false,
      recipient: { type: "prospect", videoOptOut: false, playableVia: ["email"], writtenVia: ["email"] },
      producer: { avatarReady: null, renderReady: false },
      prospect: {
        trigger: rung === "intro" ? "first_touch" : "quiet", statedNeeds: needs,
        permission: { email: now.channel === "email", letter: now.channel === "direct_mail", letterIfEmailFails: ifFails.channel === "direct_mail", reason: now.reason },
        assets: await assets(),
        history: [
          ...(history ?? []),
          // The nudge rung means an intro WENT (followup_count 1). With no receipt of it (written before this wave's receipts named the
          // artifact, or its audit row was lost) it reads as the old ladder's only intro — the guide (a published blind spot).
          ...(rung === "nudge" && !(history ?? []).some((h) => h.outcome === "sent") ? [{ artifact: "written_guide" as const, outcome: "sent" as const }] : []),
          ...(details.direct_mail_proposal ? [{ artifact: "direct_mail_letter" as const, outcome: "sent" as const }] : []),
        ],
      },
    })
    const plan = { choice, needs }
    plans.set(p.id, plan)
    return plan
  }
  const NEED_WORDS: Record<string, string> = { talk_to_person: "to talk to a person", cost: "to know what it costs", see_it_working: "to see it working", how_it_works: "to understand how it works" }
  const planRecord = (t: TouchPlan) => ({
    artifact: t.choice.chosen, why: t.choice.why, stated_needs: t.needs,
    weighed: (t.choice.weighed ?? []).map((w) => ({ artifact: w.id, eligible: w.eligible, why: w.why })),
    variant: t.choice.variant ?? null, follow_on: t.choice.followOn ?? null,
  })

  /**
   * The plan's answer when it is NOT an automated email: a person (handed over, audited) or nothing (audited). true = an email to
   * compose and send. A plan that could not be made holds the touch this run (counted, audited) — retried next run.
   */
  const actOnPlan = async (p: ProspectRow, rung: "intro" | "nudge", plan: TouchPlan | null): Promise<boolean> => {
    if (!plan) { out.planHeld++; await audit("platform_prospect.followup_refused", p.id, { rung, missing: ["what was sent before could not be read, so the next artifact was not chosen"] }); return false }
    const c = plan.choice.chosen
    if (c === "written_guide" || c === "calculator" || c === "educational_video" || c === "consultation") return true
    if (c === "agent_task") { await handToPerson(p, rung, false, plan.choice.why, { source: "deterministic", reason: "the artifact plan chose a person" }, plan); return false }
    await audit("platform_prospect.followup_plan", p.id, { rung, plan: planRecord(plan) })
    return false
  }

  /**
   * A PERMANENT delivery failure: the address is stamped undeliverable (counted — a stamp that lands on no row is said), the alternate
   * decided WITH the touch is recorded, and taken — a person now, or the letter this sweep's letter step proposes through the one rule.
   */
  const takeDeliveryAlternate = async (p: ProspectRow, rung: "intro" | "nudge", plan: TouchPlan, providerSaid: string): Promise<void> => {
    const details = (p.details ?? {}) as Record<string, unknown>
    const stamp = { at: nowIso, rung, artifact: plan.choice.chosen, provider_said: providerSaid.slice(0, 200) }
    const { data: stamped, error: stampErr } = await svc.from("platform_prospects")
      .update({ details: { ...details, email_undeliverable: stamp }, updated_at: nowIso })
      .eq("id", p.id).is("details->>email_undeliverable", null).select("id")
    const landed = !stampErr && ((stamped ?? []) as unknown[]).length === 1
    if (!landed) console.error(`[prospect-followup] undeliverable address NOT recorded for ${p.id}: ${stampErr?.message ?? "matched no row"}`)
    const alternate = plan.choice.followOn?.afterDeliveryFailure ?? { chosen: "agent_task" as const, why: "no alternate was decided — a person takes it" }
    await audit("platform_prospect.followup_alternate", p.id, { rung, failed_artifact: plan.choice.chosen, provider_said: stamp.provider_said, undeliverable_recorded: landed, alternate, plan: planRecord(plan) })
    out.deliveryAlternates++
    if (alternate.chosen === "agent_task") await handToPerson(p, rung, false, `their email could not be delivered — ${alternate.why}`, { source: "deterministic", reason: "permanent delivery failure" }, plan)
  }

  /**
   * WAVE 159: platform sending is not ready, so this eligible touch is HELD — no arbiter call (no model spend on a send that cannot
   * go), no send, no stamp. A prospect who came back is still handed to a person (free; sends nothing).
   */
  const holdUntilReady = async (p: ProspectRow, rung: "intro" | "nudge"): Promise<void> => {
    if (await cameBack(p)) {
      await handToPerson(p, rung, true, "they came back while the platform's marketing email is held — a person answers", { source: "deterministic", reason: "replied while platform sending is held" })
      return
    }
    out.heldUntilReady++
  }

  /** The arbiter's say over ONE released touch. true = send it now; false = held or handed to a person (audited). */
  const arbitrated = async (p: ProspectRow, rung: "intro" | "nudge"): Promise<boolean> => {
    const replied = await cameBack(p)
    const verdict = await arbitrate({
      rung, policy, budget,
      facts: {
        roleInterest: p.role_interest ?? null, source: p.source ?? null,
        hoursSinceCreated: hoursBetween(nowMs, p.created_at), hoursSinceLastFollowup: hoursBetween(nowMs, p.last_followup_at),
        followupCount: Number(p.followup_count ?? 0), repliedSinceLastTouch: replied, daysDeferred: await daysDeferred(p.id),
      },
    })
    const arbitration = verdict.decision
      ? { source: verdict.decision.source, option: verdict.decision.optionId, rationale: verdict.decision.rationale, evidence: verdict.decision.evidence, confidence: verdict.decision.confidence, fallback_reason: verdict.decision.fallbackReason }
      : { source: "deterministic", reason: verdict.skippedReason }
    if (verdict.action === "send_now") return true
    if (verdict.action === "wait") {
      await audit("platform_prospect.followup_wait", p.id, { rung, wait_hours: verdict.waitHours, arbitration })
      out.arbiterWaits++
      return false
    }
    await handToPerson(p, rung, replied, verdict.skippedReason ?? verdict.decision?.rationale ?? "the arbiter handed this prospect to a person", arbitration)
    return false
  }

  /**
   * The platform's own opt-out and (for a kind that needs one) a recorded opt-in — checked BEFORE the arbiter, so no model spend.
   * OC-21: the ONE channel rule decides whether email is permitted (suppression was already read just above, so it is passed as
   * clear). A nudge needs a recorded opt-in; so does ANY automated email to a person who did not ask themselves (found or referred).
   */
  const consentStops = (p: ProspectRow, kind: "prospect_intro" | "prospect_nudge"): boolean => {
    const channel = platformOutreachChannel({ kind, details: p.details, source: p.source, hasEmail: true, suppressed: false, brand })
    if (channel.channel === "email") return false
    const d = (p.details ?? {}) as Record<string, unknown>
    if (platformOptedOut(p.details) || d.do_not_contact === true) out.optedOutSkipped++
    else if (d.email_undeliverable !== undefined && d.email_undeliverable !== null) out.undeliverableSkipped++
    else out.awaitingOptIn++
    return true
  }

  /** The send, through the ONE dispatcher's platform scope (the footer re-checked, platform suppression, receipt evidence). */
  const send = (p: ProspectRow, kind: "prospect_intro" | "prospect_nudge", subject: string, body: string, assembled: { html: string; text: string; headers: Record<string, string>; footer: { publisher: string; missing: string[] } }) =>
    dispatchPlatformEmail({ to: p.email, subject, text: body, kind, prospectId: p.id, systemSource: "platform_prospect_followup", assembled, initiator }, { client: svc, readiness, send: deps.send, platform: PLATFORM_SEND_PORT })

  // ── RUNG 1: INTRO for aged 'new' prospects ─────────────────────────────────
  const introCutoff = new Date(nowMs - INTRO_MIN_AGE_MS).toISOString()
  // Lane 76B — the three AI-agent exits change what "cold" means: a
  // 'demo_scheduled' row (m654) never matches either rung's status filter, and
  // an OPEN human handoff (details.human_handoff, written by
  // lib/platform/prospect-capture.ts::markProspectHandoff) is excluded in the
  // QUERY so a person who asked for a person never gets the automated ladder
  // while staff are working them.
  const { data: fresh } = await svc.from("platform_prospects")
    .select("id, name, email, company, role_interest, interest_note, source, created_at, last_followup_at, followup_count, details")
    .eq("status", "new")
    .not("email", "is", null)
    .is("details->human_handoff", null)
    // Lane 79B — a prospect who asked to be called back when THEY are ready
    // (details.callback, written by prospect-agent-tools.ts::schedule_prospect_
    // callback) is scheduled, never chased: the ladder stands down for them.
    .is("details->callback", null)
    // 159E2 (resume): a prospect who used the platform's unsubscribe link (markProspectEmailOptOut) is never mailed again.
    .is("details->email_opt_out", null)
    // Wave 159 (QD): an address the provider refused permanently is never emailed again (the alternate was taken).
    .is("details->email_undeliverable", null)
    .lt("created_at", introCutoff)
    .eq("followup_count", 0)
    .order("created_at", { ascending: true })
    .limit(BATCH)

  for (const p of (fresh ?? []) as ProspectRow[]) {
    if (await isEmailOnSuppressionList(p.email)) { out.suppressedSkipped++; continue }
    if (consentStops(p, "prospect_intro")) continue
    if (!readiness.ready) { await holdUntilReady(p, "intro"); continue }
    const plan = await planTouch(p, "intro")
    if (!(await actOnPlan(p, "intro", plan))) continue
    if (!(await arbitrated(p, "intro"))) continue
    const chosen = plan!.choice.chosen as "written_guide" | "calculator" | "educational_video" | "consultation"
    const draft = chosen === "written_guide"
      ? composeProspectOutreach({ name: p.name, roleInterest: p.role_interest, company: p.company, brandName: brand.name })
      : composeProspectArtifactTouch({ artifact: chosen, rung: "intro", name: p.name, roleInterest: p.role_interest, company: p.company, brandName: brand.name, link: plan!.choice.variant?.link })
    if (!draft) { out.planHeld++; await audit("platform_prospect.followup_refused", p.id, { rung: "intro", missing: ["the chosen artifact has no working link"], plan: planRecord(plan!) }); continue }
    const mail = await platformMarketingEmail(p.email, draft, "prospect_intro")
    if (!mail.ok) { out.footerRefused++; await audit("platform_prospect.followup_refused", p.id, { rung: "intro", missing: mail.missing }); continue }
    const sent = await send(p, "prospect_intro", draft.subject, draft.body, mail)
    if (!sent.success) {
      if (sent.held) out.heldUntilReady++
      else if (isPermanentDeliveryFailure(sent)) await takeDeliveryAlternate(p, "intro", plan!, String(sent.error ?? ""))
      else out.sendFailures++ // stays 'new' — retried next run, never a fake stamp
      continue
    }
    const { error: contactedStampErr } = await svc.from("platform_prospects")
      .update({ status: "contacted", contacted_at: nowIso, followup_count: 1, last_followup_at: nowIso, updated_at: nowIso })
      .eq("id", p.id)
    if (contactedStampErr) console.error(`[prospect-followup] intro sent but prospect NOT marked contacted (may be re-sent): ${contactedStampErr.message}`)
    await audit("platform_prospect.intro_sent", p.id, { subject: draft.subject, provider: sent.providerKey ?? null, provider_message_id: sent.messageId ?? null, artifact: chosen, plan: planRecord(plan!) })
    out.introsSent++
  }

  // ── OC-21: no electronic permission → a LETTER may be PROPOSED (never sent, printed or paid for here) ─────────────────────
  // The proposer lives beside the ONE channel rule (platform-marketing-loop.ts proposePlatformLetters); this email ladder keeps
  // its two rungs. It runs after the intro rung, on the same human window, and excludes an open handoff and a callback too.
  const letters = await proposePlatformLetters(svc, { brand, now: new Date(nowMs), createdBefore: introCutoff, batch: BATCH })
  out.directMailProposed = letters.proposed

  // ── RUNG 2: ONE nudge after 3 quiet days ───────────────────────────────────
  const nudgeCutoff = new Date(nowMs - NUDGE_QUIET_MS).toISOString()
  const { data: quiet } = await svc.from("platform_prospects")
    .select("id, name, email, company, role_interest, interest_note, source, created_at, last_followup_at, followup_count, details")
    .eq("status", "contacted")
    .eq("followup_count", 1)
    .not("email", "is", null)
    .is("details->human_handoff", null)
    .is("details->callback", null)
    .is("details->email_opt_out", null)
    .is("details->email_undeliverable", null)
    .lt("last_followup_at", nudgeCutoff)
    .order("last_followup_at", { ascending: true })
    .limit(BATCH)

  for (const p of (quiet ?? []) as ProspectRow[]) {
    if (await isEmailOnSuppressionList(p.email)) { out.suppressedSkipped++; continue }
    if (consentStops(p, "prospect_nudge")) continue
    if (!readiness.ready) { await holdUntilReady(p, "nudge"); continue }
    const plan = await planTouch(p, "nudge")
    if (!(await actOnPlan(p, "nudge", plan))) continue
    if (!(await arbitrated(p, "nudge"))) continue
    const chosen = plan!.choice.chosen as "written_guide" | "calculator" | "educational_video" | "consultation"
    // The consultation offer at the nudge is the ONE nudge the ladder always sent ("reply with a time" — no link needed).
    const draft = chosen === "consultation"
      ? composeProspectNudge({ name: p.name, roleInterest: p.role_interest, brandName: brand.name })
      : composeProspectArtifactTouch({ artifact: chosen, rung: "nudge", name: p.name, roleInterest: p.role_interest, company: p.company, brandName: brand.name, link: plan!.choice.variant?.link })
    if (!draft) { out.planHeld++; await audit("platform_prospect.followup_refused", p.id, { rung: "nudge", missing: ["the chosen artifact has no working link"], plan: planRecord(plan!) }); continue }
    const mail = await platformMarketingEmail(p.email, draft, "prospect_nudge")
    if (!mail.ok) { out.footerRefused++; await audit("platform_prospect.followup_refused", p.id, { rung: "nudge", missing: mail.missing }); continue }
    const sent = await send(p, "prospect_nudge", draft.subject, draft.body, mail)
    if (!sent.success) {
      if (sent.held) out.heldUntilReady++
      else if (isPermanentDeliveryFailure(sent)) await takeDeliveryAlternate(p, "nudge", plan!, String(sent.error ?? ""))
      else out.sendFailures++
      continue
    }
    const { error: nudgeStampErr } = await svc.from("platform_prospects")
      .update({ followup_count: 2, last_followup_at: nowIso, updated_at: nowIso })
      .eq("id", p.id)
    if (nudgeStampErr) console.error(`[prospect-followup] nudge sent but NOT recorded (may be re-sent): ${nudgeStampErr.message}`)
    await audit("platform_prospect.nudge_sent", p.id, { subject: draft.subject, provider: sent.providerKey ?? null, provider_message_id: sent.messageId ?? null, artifact: chosen, plan: planRecord(plan!) })
    out.nudgesSent++
  }

  // WAVE 159: ONE row per sweep says how many touches were held and what is missing, in the checklist's own words — the growth
  // board reads it ("held this week"). A held sweep is never silent, and never one row per prospect.
  if (out.heldUntilReady > 0) {
    await recordPlatformEvidence({
      actorUserId: null, actorEmail: "system:prospect_followup", action: "platform_marketing.sends_held", targetType: "platform_marketing", targetId: null,
      details: { held: out.heldUntilReady, summary: readiness.summary, missing: readiness.checks.filter((c) => !c.ok).map((c) => ({ key: c.key, label: c.label, detail: c.detail })) },
    }, { client: svc })
  }

  return out
}
