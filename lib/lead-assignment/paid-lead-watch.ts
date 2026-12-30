// lib/lead-assignment/paid-lead-watch.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE IDLE PAID-LEAD LOOP (owner, 2026-12-30: "don't forget to add autonomy features and loops"). A third pass of the existing
// speed-to-lead sweep (lib/ai-isa/speed-to-lead.ts, every 2 minutes) — no second scheduler, queue or notifier.
//
//   routed → no human touch in the tenant's window, counted in working hours
//     · before any move the holder is ASKED (one tap "I'm working it" in the bell) and given one more window as grace
//     · agent-paid : the paying agent is REMINDED, never re-routed (they paid for it); a second miss reminds once more → closed
//     · otherwise  : RE-ROUTED once, inside the payer's pool, by the same rules (contact-assignment resolvePaidReroute);
//                    a second miss ESCALATES — the team lead for team-paid, the brokerage's admins for brokerage-paid
//   parked (no agent) → escalated on a time bound until somebody owns it
//   closed on: a human touch · a reply (holder and supervisor told once) · an opt-out · 7 days (expired, said)
//
// Fails closed: an unreadable read is "could not check" (escalated once a day), never "nothing due". With the AI ISA switched off
// (or unreadable) it observes and notifies and re-routes nobody. Every step is one ledger row, once per stage.
//
// HUMAN TOUCH = an action-ledger row a PERSON made about the contact (the one tap included), an outbound message a person sent,
// a logged call / note / showing / meeting activity, a contact note, or a showing.
// BLIND SPOT, published: a call from the agent's own telephone that nobody logged is invisible, so it reads as no touch.
// ─────────────────────────────────────────────────────────────────────────────

import { withActionLedger } from "@/lib/kernel/action-ledger"
import { assignmentOptOut } from "./rule-matcher"
import { raisePaidException, type AdPayer } from "./paid-source-owner"

type Db = { from: (table: string) => any }

/** Activity types only a person working the contact produces (a client's own requests and the OS's rows are not here). */
const WORKED_ACTIVITY = /^(call(_inbound|_outbound|_initiated|_negative_outcome)?|note|voice_note|showing|text|email|sms|meeting|appointment|listing_appointment|tour|follow_up)$/

/** After this a person is no longer watched: the loop's terminal bound. */
const WATCH_DAYS = 7
const DAY = 86_400_000
/** The open people of one tick are read in pages; past MAX_PAGES the tick says it could not check the rest. */
const PAGE_SIZE = 200
const MAX_PAGES = 50

export interface PaidWatchResult { scanned: number; rerouted: number; escalated: number; reminded: number; closed: number; unchecked: number }

/** `from` = when the current holder took over: touches before it (a broker placing a parked person) are not theirs. */
interface WatchState { stage: number; since: string; from?: string; parked?: boolean; closed?: string; asked?: string }

/** PURE — minutes of `zone` local time inside [startHour, endHour) between two instants, counted no further than `cap`. */
function workingMinutes(fromMs: number, toMs: number, zone: string, window: { startHour: number; endHour: number }, cap: number): number {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" })
  let n = 0
  for (let t = Math.max(fromMs, toMs - WATCH_DAYS * DAY) + 60_000; t <= toMs && n < cap; t += 60_000) {
    const h = Number(hour.format(t))
    if (h >= window.startHour && h < window.endHour) n++
  }
  return n
}

function read<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what} could not be read (${res.error.message})`)
  return res.data
}

interface Contact {
  id: string; agent_id: string | null; team_id: string | null; first_name: string | null; created_at: string; zip_code: string | null
  contact_type: string | null; source: string | null; metadata: Record<string, unknown> | null
  dnc_status?: boolean | null; email_opt_out?: boolean | null; sms_opt_out?: boolean | null; phone_opt_out?: boolean | null; opt_out_channels?: string[] | null
}

export async function runPaidLeadWatch(svc: Db, brokerageId: string, opts: { now?: Date } = {}): Promise<PaidWatchResult> {
  const now = opts.now ?? new Date()
  const out: PaidWatchResult = { scanned: 0, rerouted: 0, escalated: 0, reminded: 0, closed: 0, unchecked: 0 }
  // Every OPEN person, newest first; closed rows are excluded by the query, so they can never crowd a new one out. All pages are
  // read before any row is changed (a closing row would shift the offsets). One day past the watch, so an expiring row is closed.
  const contacts: Contact[] = []
  let truncated = true
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await svc.from("contacts")
      .select("id, agent_id, team_id, first_name, created_at, zip_code, contact_type, source, metadata, dnc_status, email_opt_out, sms_opt_out, phone_opt_out, opt_out_channels")
      .eq("brokerage_id", brokerageId).is("deleted_at", null).not("metadata->>ad_campaign_id", "is", null).is("metadata->paid_watch->>closed", null)
      .gte("created_at", new Date(now.getTime() - (WATCH_DAYS + 1) * DAY).toISOString())
      .order("created_at", { ascending: false }).range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    if (res.error) {
      out.unchecked++
      await couldNotCheck(svc, brokerageId, null, `the paid contacts could not be read (${res.error.message})`, now)
      return out
    }
    contacts.push(...((res.data ?? []) as Contact[]))
    if ((res.data ?? []).length < PAGE_SIZE) { truncated = false; break }
  }
  if (truncated) {
    out.unchecked++
    await couldNotCheck(svc, brokerageId, null, `more than ${MAX_PAGES * PAGE_SIZE} open paid contacts: the oldest were not looked at`, now)
  }
  if (contacts.length === 0) return out

  let zone = "UTC"
  let window = { startHour: 8, endHour: 21 }
  let minutes = 15
  let aiOn = false
  try {
    const b = read("the brokerage", await svc.from("brokerages").select("state").eq("id", brokerageId).maybeSingle()) as { state?: string | null } | null
    const { resolveTenantTimeZone } = await import("@/lib/transactions/cda-closing-policy")
    // The tenant's OWN chosen zone wins, then the brokerage's state (the same order the CDA deadline reaper reads).
    const gs = read("the tenant's time zone", await svc.from("global_settings").select("timezone").eq("brokerage_id", brokerageId).maybeSingle()) as { timezone?: string | null } | null
    zone = resolveTenantTimeZone({ state: b?.state ?? null, explicitZone: gs?.timezone ?? null }).zone
    const { loadFollowupPolicy } = await import("@/lib/ai-isa/followup-policy")
    const g = (await loadFollowupPolicy(svc as never, brokerageId)).policy.guardrails
    window = g.quietHours
    minutes = g.paidLeadResponseMinutes
    const { readAiIsaSwitch } = await import("@/lib/ai-isa/resolve-isa-settings")
    aiOn = (await readAiIsaSwitch({ brokerageId }, svc as never)).on
  } catch (e) {
    out.unchecked++
    await couldNotCheck(svc, brokerageId, null, e instanceof Error ? e.message : String(e), now)
    return out
  }

  for (const c of contacts) {
    out.scanned++
    try {
      await watchOne(svc, brokerageId, c, { now, zone, window, minutes, aiOn }, out)
    } catch (e) {
      out.unchecked++
      await couldNotCheck(svc, brokerageId, c.id, e instanceof Error ? e.message : String(e), now)
    }
  }
  return out
}

async function watchOne(
  svc: Db, brokerageId: string, c: Contact,
  t: { now: Date; zone: string; window: { startHour: number; endHour: number }; minutes: number; aiOn: boolean },
  out: PaidWatchResult,
): Promise<void> {
  const state: WatchState = (c.metadata?.paid_watch as WatchState | undefined) ?? { stage: 0, since: c.created_at, ...(c.agent_id ? {} : { parked: true }) }
  const payer = (c.metadata?.paid_source as AdPayer | undefined) ?? null
  const who = c.first_name?.trim() || "A paid-ad contact"

  const save = async (next: WatchState) => {
    const fresh = read("the contact", await svc.from("contacts").select("metadata").eq("id", c.id).eq("brokerage_id", brokerageId).maybeSingle()) as { metadata?: Record<string, unknown> | null } | null
    const { data: rows, error } = await svc.from("contacts").update({ metadata: { ...(fresh?.metadata ?? {}), paid_watch: next } })
      .eq("id", c.id).eq("brokerage_id", brokerageId).select("id")
    if (error) throw new Error(`the watch state could not be saved (${error.message})`)
    if (!rows?.length) throw new Error("the watch state update matched no row")
  }
  const close = async (reason: string) => {
    await once(svc, brokerageId, c.id, "close", "lead_routing.paid_watch.close", { reason }, async () => {})
    await save({ ...state, closed: reason })
    out.closed++
  }

  if (assignmentOptOut(c as never)) return close("opted_out")

  // Claimed since it was parked: the new holder's clock starts now.
  if (state.parked && c.agent_id) {
    await once(svc, brokerageId, c.id, "claimed", "lead_routing.paid_watch.claimed", { agent_id: c.agent_id }, async () => {})
    Object.assign(state, { parked: false, stage: 0, since: t.now.toISOString(), from: t.now.toISOString() })
    return save(state)
  }

  if (await humanTouched(svc, brokerageId, c.id, state.from ?? c.created_at)) return close("touched")

  const supervisor = () => supervisorOf(svc, brokerageId, payer)
  if (await replied(svc, brokerageId, c.id, c.created_at)) {
    const holder = c.agent_id ? await userOfAgent(svc, brokerageId, c.agent_id) : null
    const supIds = (await supervisor()).ids
    await once(svc, brokerageId, c.id, "replied", "lead_routing.paid_watch.replied", {}, () =>
      tell(svc, brokerageId, [holder, ...supIds], c.id, `${who} replied and nobody has answered`, "They answered a paid ad and wrote back. Nobody is re-routing them mid-conversation — answer them."))
    return close("replied")
  }

  if (t.now.getTime() - Date.parse(c.created_at) >= WATCH_DAYS * DAY) {
    await once(svc, brokerageId, c.id, "expired", "lead_routing.paid_watch.expired", {}, async () =>
      tell(svc, brokerageId, (await supervisor()).ids, c.id, `${who} was never worked`, `Seven days after answering a paid ad, no person has touched them. The watch ends here.`))
    return close("expired")
  }

  // Outside working hours nothing is due; the clock only runs inside them.
  const localHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: t.zone, hour: "numeric", hourCycle: "h23" }).format(t.now))
  if (localHour < t.window.startHour || localHour >= t.window.endHour) return
  const bound = state.parked && state.stage >= 2 ? (t.window.endHour - t.window.startHour) * 60 : t.minutes
  if (workingMinutes(Date.parse(state.since), t.now.getTime(), t.zone, t.window, bound) < bound) return
  const next: WatchState = { ...state, stage: state.stage + 1, since: t.now.toISOString() }

  if (!c.agent_id) {
    const sup = await supervisor()
    const ids = state.stage >= 2 ? [...sup.ids, ...(await platformStaff(svc))] : sup.ids
    await once(svc, brokerageId, c.id, `parked-${next.stage}`, "lead_routing.paid_watch.escalate", { to: sup.kind, parked: true }, () =>
      tell(svc, brokerageId, ids, c.id, `${who} still has no agent`, "They answered a paid ad and nobody holds them. Place them with an agent."))
    out.escalated++
    return save({ ...next, parked: true })
  }

  // The paying agent (or their cover) holds an agent-paid person: remind, never move.
  if (payer?.owner_type === "agent" && (await holderIsPayer(svc, brokerageId, c.agent_id, payer, String(c.metadata?.ad_campaign_id)))) {
    const holder = await userOfAgent(svc, brokerageId, c.agent_id)
    await once(svc, brokerageId, c.id, `remind-${next.stage}`, "lead_routing.paid_watch.remind", { agent_id: c.agent_id }, () =>
      tell(svc, brokerageId, [holder], c.id, `${who} is waiting for you`, `You paid for this ad and they have had no touch for ${t.minutes} working minutes. Reminder ${next.stage} of 2.`))
    out.reminded++
    if (next.stage >= 2) { await save(next); state.stage = next.stage; state.since = next.since; return close("reminded") }
    return save(next)
  }

  if (state.stage === 0 && t.aiOn && !state.asked) {
    // ASK BEFORE ANY MOVE: the holder (the desk when the seat has no sign-in) can say they are working it.
    const holder = await userOfAgent(svc, brokerageId, c.agent_id)
    const ids = holder ? [holder] : (await supervisor()).ids
    await once(svc, brokerageId, c.id, "ask", "lead_routing.paid_watch.ask", { agent_id: c.agent_id, grace_minutes: t.minutes }, () =>
      tell(svc, brokerageId, ids, c.id, `Are you working ${who}?`, `No touch yet on a paid-ad contact. Tap "I'm working it" or contact them within ${t.minutes} working minutes, or they move to another agent.`, "paid_lead_watch_ask"))
    return save({ ...state, asked: t.now.toISOString(), since: t.now.toISOString() })
  }

  if (state.stage === 0 && t.aiOn) {
    const { resolvePaidReroute } = await import("./contact-assignment")
    const to = await resolvePaidReroute({
      brokerageId, client: svc as never, payer, adCampaignId: String(c.metadata?.ad_campaign_id), excludeAgentIds: [c.agent_id],
      source: c.source ?? "paid_ad", propertyZipCode: c.zip_code, contactType: c.contact_type,
    })
    if (to.agentId && to.agentId !== c.agent_id) {
      const toUser = await userOfAgent(svc, brokerageId, to.agentId)
      const fromUser = await userOfAgent(svc, brokerageId, c.agent_id)
      const moved: WatchState = { ...next, asked: undefined }
      await once(svc, brokerageId, c.id, "reroute", "lead_routing.paid_watch.reroute", { from: c.agent_id, to: to.agentId, why: to.reason ?? to.method }, async () => {
        // ONE WRITE: the new holder and the stage land together, so no later failure can let the next tick move them back.
        const fresh = read("the contact", await svc.from("contacts").select("metadata").eq("id", c.id).eq("brokerage_id", brokerageId).maybeSingle()) as { metadata?: Record<string, unknown> | null } | null
        const { data: rows, error } = await svc.from("contacts").update({ agent_id: to.agentId, metadata: { ...(fresh?.metadata ?? {}), paid_watch: moved } })
          .eq("id", c.id).eq("brokerage_id", brokerageId).eq("agent_id", c.agent_id).select("id")
        if (error) throw new Error(`the re-route could not be written (${error.message})`)
        if (!rows?.length) throw new Error("the re-route matched no row (the holder changed meanwhile)")
        // A bell that fails never undoes the move: it is said, and a person is asked to tell them.
        for (const [user, title, body] of [
          [toUser, `${who} is yours now`, `They answered a paid ad and had no touch for ${t.minutes} working minutes. Reach out now.`],
          [fromUser, `${who} moved to another agent`, `No touch for ${t.minutes} working minutes on a paid-ad contact.`],
        ] as const) {
          try { await tell(svc, brokerageId, [user], c.id, title, body) } catch (e) {
            await raisePaidException(svc, brokerageId, `contact:${c.id}`, "paid_needs_person", `the person was re-routed but "${title}" could not be delivered (${e instanceof Error ? e.message : String(e)})`)
          }
        }
      })
      out.rerouted++
      return save(moved)
    }
    // Nobody else in the pool: straight to the supervisor.
    next.stage = 2
  } else if (state.stage === 0) {
    const sup = await supervisor()
    await raisePaidException(svc, brokerageId, `contact:${c.id}`, "paid_needs_person", "a paid-ad contact is idle and the AI is off: nothing was moved, a person has to act")
    await once(svc, brokerageId, c.id, "would-reroute", "lead_routing.paid_watch.escalate", { to: sup.kind, ai_off: true }, () =>
      tell(svc, brokerageId, sup.ids, c.id, `${who} needs a person`, "A paid-ad contact is idle. The AI is off, so nothing was moved — re-assign or nudge the agent."))
    out.escalated++
    return save(next)
  }

  // Second miss (or nobody to move to): the payer's supervisor, once. After that the watch waits for a touch or expires.
  if (state.stage >= 2) return
  const sup = await supervisor()
  await once(svc, brokerageId, c.id, "escalate", "lead_routing.paid_watch.escalate", { to: sup.kind }, () =>
    tell(svc, brokerageId, sup.ids, c.id, `${who} is still untouched`, "A paid-ad contact was not worked twice over. Take it or place it."))
  out.escalated++
  return save({ ...next, stage: 2 })
}

/** One ledger row per contact and stage; a repeat tick replays and does nothing. A refused claim throws (nothing moves). */
async function once(svc: Db, brokerageId: string, contactId: string, stage: string, action: string, detail: Record<string, unknown>, run: () => Promise<void>): Promise<void> {
  const ledgered = await withActionLedger<{ ok: boolean; error?: string }>(
    {
      brokerageId, action, actor: { type: "system", userId: null }, subject: { type: "contact", id: contactId },
      idempotencyKey: `paid-watch:${contactId}:${stage}`, reasonCode: "STAFF_ALERT", reasonDetail: `idle paid lead: ${stage}`,
      riskClass: "LOW_RISK_WRITE", systemSource: "paid_lead_watch", detail,
    },
    async () => { await run(); return { ok: true } },
    {
      settle: () => ({ status: "executed", outcome: stage }),
      replay: (claim) => ({ ok: claim.kind === "replay", error: claim.kind === "refused" ? claim.error : claim.kind }),
    },
    { client: svc as never },
  )
  if (!ledgered.ok) throw new Error(`the ${stage} step was not ledgered (${ledgered.error ?? "refused"}) — nothing advanced`)
}

async function tell(svc: Db, brokerageId: string, userIds: Array<string | null>, contactId: string, title: string, body: string, type = "paid_lead_watch"): Promise<void> {
  const ids = [...new Set(userIds.filter((u): u is string => !!u))]
  if (ids.length === 0) throw new Error(`nobody could be told: ${title}`)
  const { error } = await svc.from("notifications").insert(ids.map((user_id) => ({
    user_id, brokerage_id: brokerageId, contact_id: contactId, type, title: title.slice(0, 200), body: body.slice(0, 480),
    entity_type: "contact", entity_id: contactId, priority: "high", channel: "in_app", is_read: false,
  })))
  if (error) throw new Error(`the notification could not be written (${error.message})`)
}

async function humanTouched(svc: Db, brokerageId: string, contactId: string, since: string): Promise<boolean> {
  const acts = read("the action ledger", await svc.from("agent_action_ledger").select("id")
    .eq("brokerage_id", brokerageId).eq("subject_type", "contact").eq("subject_id", contactId).eq("actor_type", "user").gte("created_at", since).limit(1)) as unknown[] | null
  if (acts?.length) return true
  const sent = read("the messages", await svc.from("messages").select("id")
    .eq("brokerage_id", brokerageId).eq("contact_id", contactId).eq("direction", "outbound").eq("sender_type", "agent").gte("created_at", since).limit(1)) as unknown[] | null
  if (sent?.length) return true
  // A call logged in the CRM writes ONLY `activities` (and names no agent), so the type is what says a person worked them.
  const logged = read("the activities", await svc.from("activities").select("activity_type, agent_user_id")
    .eq("brokerage_id", brokerageId).eq("contact_id", contactId).gte("created_at", since).limit(200)) as Array<{ activity_type: string | null; agent_user_id?: string | null }> | null
  if ((logged ?? []).some((a) => WORKED_ACTIVITY.test(a.activity_type ?? "") || (/^(email_sent|sms_sent)$/.test(a.activity_type ?? "") && !!a.agent_user_id))) return true
  for (const [what, table] of [["the contact notes", "contact_notes"], ["the showings", "showings"]] as const) {
    const rows = read(what, await svc.from(table).select("id").eq("brokerage_id", brokerageId).eq("contact_id", contactId).gte("created_at", since).limit(1)) as unknown[] | null
    if (rows?.length) return true
  }
  return false
}

async function replied(svc: Db, brokerageId: string, contactId: string, since: string): Promise<boolean> {
  const msg = read("the messages", await svc.from("messages").select("id")
    .eq("brokerage_id", brokerageId).eq("contact_id", contactId).eq("direction", "inbound").gte("created_at", since).limit(1)) as unknown[] | null
  if (msg?.length) return true
  const ev = read("the reply events", await svc.from("lifecycle_events").select("id")
    .eq("brokerage_id", brokerageId).eq("entity_id", contactId).eq("event_type", "isa_reply_received").gte("created_at", since).limit(1)) as unknown[] | null
  return !!ev?.length
}

async function userOfAgent(svc: Db, brokerageId: string, agentId: string): Promise<string | null> {
  const a = read("the agent roster", await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()) as { user_id?: string | null } | null
  return a?.user_id ?? null
}

/** Is the holder the paying agent, or the agent covering them? */
async function holderIsPayer(svc: Db, brokerageId: string, agentId: string, payer: AdPayer, campaignId: string): Promise<boolean> {
  const { resolvePayerOwner } = await import("./paid-source-owner")
  const d = await resolvePayerOwner(svc, brokerageId, payer, campaignId)
  if (d.kind === "error") throw new Error(d.error)
  if (d.kind !== "agent") return false
  if (d.agentId === agentId) return true
  const { redirectForCoverage } = await import("@/lib/agents/coverage-mode")
  return (await redirectForCoverage(svc as never, d.agentId)) === agentId
}

/** The payer's supervisor: the paying team's lead; otherwise the brokerage's lead desk seats. */
async function supervisorOf(svc: Db, brokerageId: string, payer: AdPayer | null): Promise<{ kind: string; ids: string[] }> {
  if (payer?.owner_type === "team") {
    const team = read("the paying team", await svc.from("teams").select("team_lead_id").eq("id", payer.owner_id).eq("brokerage_id", brokerageId).maybeSingle()) as { team_lead_id?: string | null } | null
    if (team?.team_lead_id) return { kind: "team_lead", ids: [team.team_lead_id] }
  }
  const { leadDeskRecipientUserIds } = await import("@/lib/auth/lead-visibility")
  return { kind: "broker", ids: await leadDeskRecipientUserIds(svc as never, brokerageId, { limit: 10 }) }
}

async function platformStaff(svc: Db): Promise<string[]> {
  const rows = read("platform staff", await svc.from("users").select("id").not("platform_role", "is", null).limit(10)) as Array<{ id: string }> | null
  return (rows ?? []).map((r) => r.id)
}

/** "Could not check" is escalated once a day per contact (or per tenant), never read as "nothing due". */
async function couldNotCheck(svc: Db, brokerageId: string, contactId: string | null, why: string, now: Date): Promise<void> {
  try {
    // The durable record first: one ledger row a day and one open exception; the bell below is only the nudge.
    const subject = contactId ? { type: "contact", id: contactId } : { type: "brokerage", id: brokerageId }
    const logged = await withActionLedger<{ ok: boolean }>(
      { brokerageId, action: "lead_routing.paid_watch.unchecked", actor: { type: "system", userId: null }, subject,
        idempotencyKey: `paid-watch:unchecked:${subject.id}:${now.toISOString().slice(0, 10)}`, reasonCode: "STAFF_ALERT", reasonDetail: `could not check: ${why}`.slice(0, 300),
        riskClass: "LOW_RISK_WRITE", systemSource: "paid_lead_watch" },
      async () => ({ ok: true }),
      { settle: () => ({ status: "executed", outcome: "could_not_check" }), replay: (claim) => ({ ok: claim.kind !== "refused" }) },
      { client: svc as never },
    )
    if (!logged.ok) console.error(`[paid-lead-watch] could not check, and the ledger row was refused: ${why}`)
    await raisePaidException(svc, brokerageId, `${subject.type}:${subject.id}`, "paid_watch_unchecked", `the idle paid-lead watch could not check: ${why}`)
    const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
    const since = new Date(now.getTime() - DAY).toISOString()
    let q = svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("type", "paid_lead_watch_unchecked").gte("created_at", since)
    if (contactId) q = q.eq("entity_id", contactId)
    const seen = await q.limit(1)
    if (!seen.error && seen.data?.length) return
    const n = await notifyBrokerageAdmins(svc as never, brokerageId, {
      type: "paid_lead_watch_unchecked", title: "A paid lead could not be checked",
      body: `The idle-lead watch could not check this: ${why}. It is not "nothing due".`, entityType: "contact", entityId: contactId ?? brokerageId, priority: "high",
    })
    if (n === 0) console.error(`[paid-lead-watch] could not check AND nobody could be told (brokerage ${brokerageId}): ${why}`)
  } catch (e) {
    console.error(`[paid-lead-watch] could not check (${why}) and the escalation threw: ${e instanceof Error ? e.message : String(e)}`)
  }
}
