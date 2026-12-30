// lib/voicedrop/held-drop-exceptions.ts
// ─────────────────────────────────────────────────────────────────────────────
// HELD VOICEMAIL CAMPAIGNS, READ BY SOMEONE (wave 160 LP1). A held campaign drop used to be a ledger row nobody read. Each
// held campaign is ONE Exception Center item (self_heal_events, outcome "escalated"), owned by the person releasing it:
// opened once, escalated once to platform staff after HELD_DROP_ESCALATE_HOURS, closed when the hold is lifted or the
// campaign is cancelled. Every step is claimed on the action ledger. Nothing here sends, releases or repairs anything.

import { CAMPAIGN_DROP_HOLD_IN_FORCE } from "@/lib/communication/call-disclosures"
import { recordSelfHeal } from "@/lib/kernel/self-heal-ledger"
import { withActionLedger } from "@/lib/kernel/action-ledger"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

export const HELD_DROP_FLOW = "voice_drop_campaign_held"
export const HELD_DROP_ACTION = "hold_voice_drop_campaign"
export const HELD_DROP_ESCALATE_HOURS = 72
/** A hold nobody releases closes with its reason; it is never released by silence. */
export const HELD_DROP_EXPIRE_DAYS = 30
export const HELD_DROP_WORDS = "Held: federal rules need a toll-free opt-out number on recorded marketing voicemails. The owner approved a shared toll-free opt-out line; campaign drops release once that line is live and the campaign passes the consent rules. Nothing has been sent."

type Svc = any

interface Item { brokerageId: string; presetId: string; releaserUserId: string | null; presetName: string; openedAt: string; openedEventId: string }

/** One loop step on the action ledger: a key already claimed does nothing again (false). */
async function step(svc: Svc, brokerageId: string, presetId: string, name: string, key: string, run: () => Promise<string | null>): Promise<boolean | string> {
  const res = await withActionLedger<{ ran: boolean; error: string | null }>(
    {
      brokerageId, action: `comms.voice_drop.held_${name}`, actor: { type: "system" },
      subject: { type: "voicedrop_preset", id: presetId }, reasonCode: "COMPLIANCE_NOTICE", riskClass: "LOW_RISK_WRITE",
      systemSource: "held_drop_loop", idempotencyKey: `${brokerageId}:held_drop_${name}:${key}`,
    },
    async () => ({ ran: true, error: await run() }),
    {
      settle: (r) => r.error ? { status: "failed", outcome: "refused", error: r.error } : { status: "executed", outcome: name },
      replay: (claim) => ({ ran: false, error: claim.kind === "refused" ? claim.error : null }),
    },
    { client: svc },
  )
  return res.error ?? res.ran
}

async function notify(svc: Svc, row: { userId: string; brokerageId: string; type: string; title: string; body: string; presetId: string }): Promise<string | null> {
  const { error } = await svc.from("notifications").insert({
    user_id: row.userId, brokerage_id: row.brokerageId, type: row.type, title: row.title, body: row.body,
    entity_type: "voicedrop_preset", entity_id: row.presetId, priority: "high", channel: "in_app", is_read: false,
  })
  return error ? error.message : null
}

/** The open items: per campaign, the first "escalated" event since its last closing event. */
async function openItems(svc: Svc, only?: { brokerageId: string; presetId: string }): Promise<{ items: Item[]; error: string | null }> {
  const open = new Map<string, Item>()
  for (let from = 0; ; from += 1000) {
    let q = svc.from("self_heal_events").select("id, brokerage_id, subject, outcome, detail, created_at")
      .eq("domain", "data_flow").eq("action", HELD_DROP_ACTION).order("created_at", { ascending: true }).range(from, from + 999)
    if (only) q = q.eq("brokerage_id", only.brokerageId).eq("subject", only.presetId)
    const { data, error } = await q
    if (error) return { items: [], error: error.message }
    const rows = (data ?? []) as Array<{ id: string; brokerage_id: string; subject: string; outcome: string; detail: Record<string, any> | null; created_at: string }>
    for (const e of rows) {
      const k = `${e.brokerage_id}:${e.subject}`
      if (e.outcome !== "escalated") { open.delete(k); continue }
      if (!open.has(k)) open.set(k, { brokerageId: e.brokerage_id, presetId: e.subject, releaserUserId: e.detail?.releaser_user_id ?? null, presetName: e.detail?.preset_name ?? "campaign", openedAt: e.created_at, openedEventId: e.id })
    }
    if (rows.length < 1000) break
  }
  return { items: [...open.values()], error: null }
}

/** Who owns the item: the releaser when they sit in this brokerage, else its admin (never another tenant's seat). */
async function ownerOf(svc: Svc, brokerageId: string, releaserUserId: string | null): Promise<string | null> {
  const { data, error } = await svc.from("users").select("id, user_type").eq("brokerage_id", brokerageId).limit(500)
  if (error) { console.error(`[held-drop] the brokerage's seats could not be read: ${error.message}`); return null }
  const seats = (data ?? []) as Array<{ id: string; user_type: string | null }>
  if (releaserUserId && seats.some((u) => u.id === releaserUserId)) return releaserUserId
  return seats.find((u) => BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(String(u.user_type)))?.id ?? null
}

/** Called where a campaign drop is held. One open item per campaign; never throws into the send path. The item is claimed on
 *  the action ledger per hold cycle, so a list that cannot be read never opens a second one. */
export async function openHeldDropItem(svc: Svc, p: { brokerageId: string; presetId: string; presetName: string; releaserUserId: string | null }): Promise<void> {
  try {
    const existing = await openItems(svc, p)
    if (!existing.error && existing.items.length) return
    const { data: closed, error: closedError } = await svc.from("agent_action_ledger").select("id").eq("brokerage_id", p.brokerageId).eq("action", "comms.voice_drop.held_closed").eq("subject_id", p.presetId).limit(1000)
    if (closedError) { console.error(`[held-drop] the held campaign ${p.presetId} was not opened, its history could not be read: ${closedError.message}`); return }
    const cycle = `${p.presetId}:${(closed ?? []).length}`
    const claimed = await step(svc, p.brokerageId, p.presetId, "item", cycle, async () => null)
    if (existing.error && claimed !== true) return
    const owner = await ownerOf(svc, p.brokerageId, p.releaserUserId)
    await recordSelfHeal(svc, {
      brokerageId: p.brokerageId, domain: "data_flow", subject: p.presetId, action: HELD_DROP_ACTION, outcome: "escalated",
      detail: { flow: HELD_DROP_FLOW, reason: `"${p.presetName}": ${HELD_DROP_WORDS}`, preset_name: p.presetName, releaser_user_id: owner },
    })
    if (!owner) return
    await step(svc, p.brokerageId, p.presetId, "opened", cycle, () => notify(svc, {
      userId: owner, brokerageId: p.brokerageId, type: "voice_drop_held", presetId: p.presetId,
      title: `Voicemail campaign "${p.presetName}" is held`, body: HELD_DROP_WORDS,
    }))
  } catch (e) {
    console.error(`[held-drop] the held campaign ${p.presetId} was not opened: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** The cron tick: close what is over, escalate what has waited too long — once. */
export async function tickHeldDrops(svc: Svc, opts: { now?: Date; holdInForce?: boolean } = {}): Promise<{ open: number; escalated: number; closed: number; errors: string[] }> {
  const now = opts.now ?? new Date()
  const inForce = opts.holdInForce ?? CAMPAIGN_DROP_HOLD_IN_FORCE
  const out = { open: 0, escalated: 0, closed: 0, errors: [] as string[] }
  const read = await openItems(svc)
  if (read.error) { out.errors.push(`held drops could not be checked: ${read.error}`); return out }
  for (const item of read.items) {
    try {
      const { data: preset, error } = await svc.from("voicedrop_presets").select("id, is_active").eq("id", item.presetId).eq("brokerage_id", item.brokerageId).maybeSingle()
      if (error) out.errors.push(`campaign ${item.presetId} could not be read: ${error.message}`)
      const expired = now.getTime() - Date.parse(item.openedAt) >= HELD_DROP_EXPIRE_DAYS * 86_400_000
      const why = !inForce ? "the hold was lifted" : !error && (!preset || preset.is_active === false) ? "the campaign was cancelled"
        : expired ? `nobody released it in ${HELD_DROP_EXPIRE_DAYS} days` : null
      if (why) {
        const done = await step(svc, item.brokerageId, item.presetId, "closed", item.openedEventId, async () => {
          await recordSelfHeal(svc, { brokerageId: item.brokerageId, domain: "data_flow", subject: item.presetId, action: HELD_DROP_ACTION, outcome: "healed", detail: { flow: HELD_DROP_FLOW, reason: why } })
          if (!item.releaserUserId) return null
          return notify(svc, { userId: item.releaserUserId, brokerageId: item.brokerageId, type: "voice_drop_hold_closed", presetId: item.presetId, title: `Held campaign "${item.presetName}" closed`, body: `Closed because ${why}. Nothing was sent.` })
        })
        if (typeof done === "string") out.errors.push(`closing ${item.presetId}: ${done}`)
        else if (done) out.closed++
        continue
      }
      out.open++
      if (now.getTime() - Date.parse(item.openedAt) < HELD_DROP_ESCALATE_HOURS * 3600_000) continue
      const { data: staff, error: staffErr } = await svc.from("users").select("id").in("platform_role", ["superadmin", "support"]).limit(20)
      if (staffErr || !(staff ?? []).length) { out.errors.push(`platform staff could not be told about held campaign ${item.presetId}: ${staffErr?.message ?? "none found"}`); continue }
      const done = await step(svc, item.brokerageId, item.presetId, "escalated", item.openedEventId, async () => {
        const failures: string[] = []
        for (const u of staff as Array<{ id: string }>) {
          const err = await notify(svc, { userId: u.id, brokerageId: item.brokerageId, type: "voice_drop_hold_escalated", presetId: item.presetId, title: `Voicemail campaign "${item.presetName}" held over ${HELD_DROP_ESCALATE_HOURS} hours`, body: HELD_DROP_WORDS })
          if (err) failures.push(err)
        }
        return failures.join(" | ") || null
      })
      if (typeof done === "string") out.errors.push(`escalating ${item.presetId}: ${done}`)
      else if (done) out.escalated++
    } catch (e) {
      out.errors.push(`held campaign ${item.presetId}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return out
}
