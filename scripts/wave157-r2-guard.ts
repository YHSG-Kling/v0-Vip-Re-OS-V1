#!/usr/bin/env tsx
/**
 * scripts/wave157-r2-guard.ts — wave 157, lane 157R.2: owner-decision register closures, part 2 (D08 · D07 · D23 · D09 · D28).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * SIMULATED throughout: the REAL product doors run on the in-memory PostgREST (scripts/in-memory-supabase.ts) — only the
 * service-client constructor, the session client's auth, `server-only`, next/cache, next/headers and the kernel-event emitter are
 * replaced (registerHooks); fetch throws (no provider, no network, no model). award_agent_points[_once] (m484 / m968) are modelled
 * in the client below (the lock is one synchronous step here, as the advisory lock makes it).
 *   A. W157-32 / D08 — a held outbound message stays visible and actionable to its approver inside its window (day 29), and at the
 *      policy age (day 31) it EXPIRES durably (who / when / why), is NEVER sent, stays visible as expired, and offers the repair path
 *      (re-draft against the conversation as it stands now → a new hold → approve → one send) or a recorded dismissal.
 *   B. D07 — privacy-notice evidence: shown ≠ acknowledged ≠ consented ≠ revoked, the version + hash from the approved template,
 *      PENDING OWNER / COUNSEL APPROVAL refuses everything, a revocation the reader honours.
 *   C. D23 — lifecycle awards: a real close earns once, a replay earns nothing, a forged close earns nothing; CONTACT_ASSIGNED is once
 *      per agent per contact (A → B → A → B pays B once); a reversal names its award, is authorized, and happens once.
 *   D. D09 (VERIFY) — recruiting money is OMITTED for a seat that may not read the books (no zero, no locked card / tab / line).
 *   E. D28 (VERIFY) — fraud network: a private case, moderated tactic sharing, appeals, no public allegation, no eligibility scoring.
 * Root override: W157R2_ROOT=<tree> (run from that tree) — the same checks against the pre-wave tree; each owned negative is red there.
 * TIME: every date is derived from this run's clock (now − N days); the window is asserted as its own check (29 inside, 31 past,
 * the boundary at exactly 30) with a control. No calendar-date fixture is judged against the real clock.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { registerHooks } from "node:module"
import { randomUUID, createHash } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = resolve(process.env.W157R2_ROOT ?? process.cwd())
const G = globalThis as any
G.__R2 = { svc: null as unknown, user: null as { id: string } | null }
const STUB: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": "export function createServiceClient(){ const s = globalThis.__R2.svc; if (!s) throw new Error('157R2: no world bound'); return s }; export const createClient = createServiceClient",
  "@/lib/supabase/server": "export async function createClient(){ const s = globalThis.__R2.svc; if (!s) throw new Error('157R2: no world bound'); return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: globalThis.__R2.user ?? null }, error: globalThis.__R2.user ? null : { message: 'no session' } }) }; return t[p] } }) }; export const createServerClient = createClient",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}; export const unstable_cache = (f) => f",
  "next/headers": "export async function headers(){ return new Map([['user-agent','157R2-guard']]) }; export async function cookies(){ return { get: () => undefined, getAll: () => [] } }",
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/kernel/client-welcome": "export const WELCOME_RATIONALE_TAG='client_welcome_v1'; export function resolveWelcomeManagers(){ return [] } export async function ensureClientWelcome(){ return { state: 'skipped' } }",
  "@/lib/portal/portal-invite-core": "export async function createSystemPortalInvite(){ return { ok: true } }",
}
registerHooks({ resolve(spec: string, ctx: any, next: any) { const b = STUB[spec]; return b !== undefined ? { url: `data:text/javascript,${encodeURIComponent(b)}`, shortCircuit: true } : next(spec, ctx) } })
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
G.fetch = async () => { G.__R2.fetches = (G.__R2.fetches ?? 0) + 1; throw new Error("no network in the 157R2 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes inside the doors; fatal to nothing */ })

let pass = 0, fail = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { pass++; console.log(`  ✓ ${name}`) } else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (t: string) => console.log(`\n── ${t}`)
const raw = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8") } catch { return "" } }
const src = (p: string) => stripComments(raw(p))
const quiet = async (fn: () => Promise<any>): Promise<any> => { const o = { e: console.error, w: console.warn, l: console.log }; console.error = console.warn = console.log = () => {}; try { return await fn() } finally { console.error = o.e; console.warn = o.w; console.log = o.l } }
const mod = async (p: string): Promise<any> => { try { return await import(join(ROOT, p)) } catch (e) { return { __missing: String((e as Error)?.message ?? e).slice(0, 200) } } }
const safe = async <T>(fn: () => Promise<T>): Promise<T | { ok: false; error: string; threw: true }> => { try { return await quiet(fn) } catch (e) { return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 300), threw: true } } }

const DAY = 86_400_000
const B = "b1570000-0000-4000-8000-000000000001", B2 = "b1570000-0000-4000-8000-000000000002"
const BROKER = "c1570000-0000-4000-8000-0000000000b1", AGENT_U = "c1570000-0000-4000-8000-0000000000a1", OTHER = "c1570000-0000-4000-8000-0000000000b2"
const AGENT_U2 = "c1570000-0000-4000-8000-0000000000a2"
const X = "e1570000-0000-4000-8000-000000000001"

/** A world: memSupabase + `{count, head}` selects + `{count}` updates + the two award RPCs (m484 / m968 modelled). */
function world(seed: Record<string, Row[]> = {}, opts: { missingColumns?: Record<string, string[]> } = {}) {
  const mem = memSupabase({ agent_action_ledger: [], tenant_policy_versions: [], ...seed }, {
    uuidIds: true, stampCreatedAt: true, missingColumns: opts.missingColumns,
    unique: { agent_action_ledger: [["idempotency_key"]], privacy_acceptances: [["revokes_acceptance_id"]], agent_badges: [["agent_id", "badge_id"]] },
  }) as any
  const award = (a: Row, once: boolean) => {
    const log = (mem.tables.agent_points_log ??= []) as Row[]
    if (once && log.some((r) => r.agent_id === a.p_agent_id && r.reason === a.p_reason && (a.p_reference_id === null || r.reference_id === a.p_reference_id) && (!a.p_since || String(r.created_at) >= String(a.p_since)))) return { data: { already_awarded: true }, error: null }
    const ag = ((mem.tables.agents ?? []) as Row[]).find((x) => x.id === a.p_agent_id)
    if (!ag) return { data: null, error: { message: "agent not found" } }
    ag.gamification_points = (Number(ag.gamification_points) || 0) + Number(a.p_points)
    const row = { id: randomUUID(), agent_id: a.p_agent_id, brokerage_id: ag.brokerage_id, points: a.p_points, reason: a.p_reason, reference_type: a.p_reference_type, reference_id: a.p_reference_id, created_at: new Date().toISOString() }
    log.push(row)
    return { data: { already_awarded: false, brokerage_id: ag.brokerage_id, points_added: a.p_points, new_total: ag.gamification_points, log_id: row.id }, error: null }
  }
  const client = new Proxy(mem, {
    get(t, p) {
      if (p === "rpc") return async (name: string, args: Row) => name === "award_agent_points_once" ? award(args, true) : name === "award_agent_points" ? award(args, false) : { data: null, error: { code: "PGRST202", message: `could not find the function ${name}` } }
      if (p !== "from") return t[p as string]
      return (table: string) => {
        const b = t.from(table)
        let count: { head: boolean } | null = null
        let updCount = false
        const sel = b.select, upd = b.update
        b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count) count = { head: !!o.head }; return sel.call(b, c) }
        b.update = (patch: Row, o?: { count?: string }) => { if (o?.count) updCount = true; return upd.call(b, patch) }
        const then = b.then
        b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => then.call(b, (r: { data: unknown; error: unknown }) => {
          if (updCount) { const w = (mem.writes as Array<{ table: string; matched: number }>).filter((x) => x.table === table).at(-1); return res({ ...r, count: w?.matched ?? 0 }) }
          return res(count ? { ...r, count: Array.isArray(r.data) ? r.data.length : 0, data: count.head ? null : r.data } : r)
        }, rej)
        return b
      }
    },
  })
  G.__R2.svc = client
  G.__R2.fetches = 0
  return { client, mem, rows: () => mem.tables.agent_action_ledger as Row[], t: (n: string) => ((mem.tables[n] ??= []) as Row[]) }
}
const as = (id: string | null) => { G.__R2.user = id ? { id } : null }

// ══ A · W157-32 / D08 ═══════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA(): Promise<void> {
  section("A · W157-32 (D08) — a held message stays visible + actionable inside its window; at the policy age it EXPIRES durably, is never sent, and is repairable")
  const X_ = await mod("lib/kernel/held-send-expiry.ts")
  const D = await mod("lib/providers/dispatch.ts")
  const KC = await mod("lib/kernel/command-center.ts")
  const CC = await mod("app/actions/command-center.ts")
  const now = new Date()
  const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString()

  // The WINDOW itself, with a control: 29 days inside, 31 days past, the boundary at exactly 30.
  const has = typeof X_.heldSendExpiryState === "function"
  check("W157-32 WINDOW (pure, run-relative dates): a hold 29 days old is INSIDE the 30-day default window, 31 days old is PAST it, exactly 30 is past (expired AT held + 30 days)",
    has && X_.HELD_SEND_EXPIRY_DEFAULT_DAYS === 30 && X_.heldSendExpiryState(ago(29), now, 30).expired === false && X_.heldSendExpiryState(ago(31), now, 30).expired === true && X_.heldSendExpiryState(ago(30), now, 30).expired === true,
    has ? undefined : "lib/kernel/held-send-expiry.ts is absent here")
  check("  CONTROL · the restriction: 3 days reads as 7 (clamped), 200 as 90, a non-number as the 30-day default, 45 as the tenant's 45",
    has && X_.resolveHeldSendExpiryDays({ days: 3 }).days === 7 && X_.resolveHeldSendExpiryDays({ days: 200 }).days === 90 && X_.resolveHeldSendExpiryDays({ days: "x" }).source === "default" && X_.resolveHeldSendExpiryDays({ days: 45 }).days === 45 && X_.resolveHeldSendExpiryDays({ days: 45 }).source === "tenant")

  const seed = () => ({
    contacts: [{ id: X, brokerage_id: B, phone: "+15555550157", email: "r2@example.test", tcpa_consent: true, dnc_status: false, state: "FL" }],
    messages: [{ id: "m-1", brokerage_id: B, contact_id: X, direction: "inbound", created_at: ago(120) }],
    users: [{ id: BROKER, brokerage_id: B, user_type: "broker" }, { id: AGENT_U, brokerage_id: B, user_type: "agent" }, { id: OTHER, brokerage_id: B2, user_type: "broker" }],
    brokerage_settings: [], email_suppressions: [], deconflict_suppression_log: [], isa_outreach_log: [],
  })
  const w = world(seed())
  const sends = () => w.rows().filter((r) => r.action === "comms.sms.send").length
  /** A held send (the sink holds a model-origin text), backdated to `days` ago — the hold's own time is the window's start. */
  const hold = async (cycle: string, days: number): Promise<Row> => {
    await quiet(() => D.dispatchSms({ brokerageId: B, to: "+15555550157", message: `Reply ${cycle}`, contactId: X, systemSource: "ai_isa", origin: { trustClass: "model_output", cycle } }))
    const h = w.rows().filter((r) => r.action === "comms.decision.wait" && r.detail?.held_send).at(-1) as Row
    if (h) h.created_at = ago(days)
    return h
  }
  const h29 = await hold("r2-29", 29), h31 = await hold("r2-31", 31), h31b = await hold("r2-31b", 31), h31c = await hold("r2-31c", 31), h120 = await hold("r2-120", 120), h120x = await hold("r2-120x", 120)
  check("the six holds exist (the sink held each model-origin text and kept its envelope)", [h29, h31, h31b, h31c, h120, h120x].every((h) => !!h?.id))
  const list = async (b = B) => (await quiet(() => KC.loadHeldSendActions(w.client, b, 50, new Date()))) as Row[]

  const l1 = await list()
  const i29 = l1.find((a) => a.id === h29?.id), i31 = l1.find((a) => a.id === h31?.id)
  check("W157-32 POSITIVE · day 29: the held message is LISTED to its approver as held (actionable), with its window's end shown",
    i29?.queue === "held_send" && i29?.status === "held" && typeof i29?.actionInput?.expires_at === "string", i29)
  check("W157-32 NEGATIVE (red at base) · day 31: the unreviewed message does NOT silently leave the queue — it is listed as EXPIRED, never as sendable",
    i31?.status === "due_to_expire" && i31?.actionType === "repair_expired_held_send" && /NOT be sent/.test(String(i31?.rationale)), l1.map((a) => [a.id === h31?.id ? "h31" : a.id === h29?.id ? "h29" : "other", a.status]))
  check("W157-32 NEGATIVE (red at base) · an OPEN hold 120 days old that no sweep has closed is still LISTED (due to expire) — the queue is defined by state, not a look-back window",
    l1.some((a) => a.id === h120?.id && a.status === "due_to_expire") && l1.some((a) => a.id === h120x?.id && a.status === "due_to_expire"), l1.map((a) => a.status))
  check("  another tenant's queue lists none of them (tenant-pinned read)", (await list(B2)).length === 0)

  // Actionable on day 29: the approver approves → exactly one send.
  as(BROKER)
  const s0 = sends()
  const ap29 = await safe(() => CC.approveAgentAction({ queue: "held_send", actionId: h29?.id })) as Row
  // The send itself then fails in the simulation (no subscription / provider) — 'one send' is the dispatcher's own send row (as 156M counts).
  check("W157-32 POSITIVE · day 29: the broker approves → exactly ONE send reaches the dispatcher (its send row), released carrying the approval (ALLOW)",
    sends() === s0 + 1 && !/expired|closed|lapsed/.test(String(ap29?.error ?? "")) && w.rows().some((r) => r.action === "comms.sms.propose" && r.detail?.governance?.decision === "ALLOW"), { ap29, sends: sends() - s0 })

  // Day 31 through the same approve door: NEVER sent; the expiry is recorded (who / when / why); the repair path re-queues it.
  const s1 = sends()
  const ap31 = await safe(() => CC.approveAgentAction({ queue: "held_send", actionId: h31?.id, editedBody: "Checking in — is this still a good time to talk?" })) as Row
  const exp31 = w.rows().find((r) => r.idempotency_key === `${B}:held_send_decline:${h31?.id}`)
  const repaired = w.rows().find((r) => r.action === "comms.decision.wait" && r.detail?.repairs === h31?.id)
  check("W157-32 NEGATIVE (red at base) · day 31: approving an expired message SENDS NOTHING", sends() === s1, { ap31, sends: sends() - s1 })
  check("W157-32 · the expiry is DURABLE: one terminal row — who (actor system, the deterministic rule), when (recorded_at), why (the 30-day policy, the age, the trigger), decline_reason expired_unreviewed",
    !!exp31 && exp31.actor_type === "system" && exp31.detail?.decline_reason === "expired_unreviewed" && exp31.detail?.expiry?.policy_days === 30 && exp31.detail?.expiry?.age_days >= 30 && typeof exp31.detail?.expiry?.recorded_at === "string" && /30 days/.test(String(exp31.reason_detail)) && exp31.detail?.governance?.verdict === "expired", exp31)
  check("W157-32 REPAIR · the approve door on an expired message RE-DRAFTS it (the person's edit) into a NEW hold bound to the conversation as it stands now — awaiting its own approval, not sent",
    ap31?.ok === true && ap31?.status === "requeued" && !!repaired && repaired.detail?.held_send?.params?.message === "Checking in — is this still a good time to talk?" && repaired.actor_type === "user" && repaired.actor_user_id === BROKER, { ap31, repaired: repaired?.detail?.held_send })
  const l2 = await list()
  check("  the re-drafted hold is listed as HELD (actionable); the expired original leaves the queue only because a person repaired it (recorded)",
    l2.some((a) => a.id === repaired?.id && a.status === "held") && !l2.some((a) => a.id === h31?.id) && w.rows().some((r) => r.idempotency_key === `${B}:held_send_repair:${h31?.id}`))
  const s2 = sends()
  const apRep = await safe(() => CC.approveAgentAction({ queue: "held_send", actionId: repaired?.id })) as Row
  check("W157-32 POSITIVE · the repaired message, approved, is released ONCE against the current conversation (one more send row; not refused as expired or moved on)",
    sends() === s2 + 1 && !/expired|closed|moved on|lapsed/.test(String(apRep?.error ?? "")), { apRep, sends: sends() - s2 })

  // The library door alone: approveHeldSend on an expired hold refuses AND records the expiry (a person's attempt is the trigger).
  const apLib = await quiet(() => D.approveHeldSend(w.client, { brokerageId: B, holdId: h31c?.id, approverUserId: BROKER, authority: "157R2 direct" })) as Row
  check("W157-32 NEGATIVE · approveHeldSend refuses an expired hold (hold_expired), writes NO approval, and records the expiry (trigger: approval attempt, attempted_by the person)",
    apLib?.ok === false && /hold_expired/.test(String(apLib?.error)) && !w.rows().some((r) => r.idempotency_key === `${B}:held_send_approval:${h31c?.id}`) && w.rows().find((r) => r.idempotency_key === `${B}:held_send_decline:${h31c?.id}`)?.detail?.expiry?.attempted_by === BROKER, apLib)

  const s120 = sends()
  const ap120 = await quiet(() => D.approveHeldSend(w.client, { brokerageId: B, holdId: h120x?.id, approverUserId: BROKER, authority: "157R2 direct" })) as Row
  check("W157-32 NEGATIVE · the 120-day hold nobody swept cannot be approved into a send (refused hold_expired; no approval, no send row)",
    ap120?.ok === false && /hold_expired/.test(String(ap120?.error)) && sends() === s120 && !w.rows().some((r) => r.idempotency_key === `${B}:held_send_approval:${h120x?.id}`), ap120)

  // The sweep (the approval-push cron's call): durable, idempotent, never a send; a hold inside its window is untouched (control).
  const s3 = sends()
  const sw1 = await quiet(() => D.expireAgedHeldSends(w.client, { brokerageId: B, now: new Date(), trigger: "157R2 sweep" })) as Row
  const sw2 = await quiet(() => D.expireAgedHeldSends(w.client, { brokerageId: B, now: new Date(), trigger: "157R2 sweep" })) as Row
  check("W157-32 SWEEP · the expiry sweep closes the open holds past their window (h31b, h120) with one recorded row each, sends nothing, and a second run adds nothing",
    sw1?.expired === 2 && sw1?.remaining === 0 && sw1?.done === true && sw2?.expired === 0 && sends() === s3 && [h31b, h120].every((h) => w.rows().filter((r) => r.idempotency_key === `${B}:held_send_decline:${h?.id}`).length === 1), { sw1, sw2 })
  check("  CONTROL · a hold inside its window is not expired by the sweep", !w.rows().some((r) => r.idempotency_key === `${B}:held_send_decline:${h29?.id}` && r.detail?.decline_reason === "expired_unreviewed"))
  const l3 = await list()
  check("W157-32 · an expired message stays VISIBLE to its approver wherever it falls in time (31 days, and 120 days — past the longest window a tenant may set) until a person acts",
    l3.some((a) => a.id === h31b?.id && a.status === "expired") && l3.some((a) => a.id === h120?.id && a.status === "expired") && l3.some((a) => a.id === h31c?.id && a.status === "expired"), l3.map((a) => [a.id, a.status]))

  // Negatives at the door: an agent seat and another tenant's broker act on nothing.
  as(AGENT_U)
  const byAgent = await safe(() => CC.rejectAgentAction({ queue: "held_send", actionId: h31b?.id })) as Row
  as(OTHER)
  const byOther = await safe(() => CC.approveAgentAction({ queue: "held_send", actionId: h31b?.id })) as Row
  check("NEGATIVE · an agent seat cannot dismiss, and another tenant's broker cannot repair, this tenant's expired message (nothing recorded, nothing sent)",
    byAgent?.ok === false && byOther?.ok === false && !w.rows().some((r) => r.idempotency_key === `${B}:held_send_dismiss:${h31b?.id}` || r.idempotency_key === `${B}:held_send_repair:${h31b?.id}`), { byAgent, byOther })

  // Dismiss: a recorded act, then it leaves the queue.
  as(BROKER)
  const dis = await safe(() => CC.rejectAgentAction({ queue: "held_send", actionId: h31b?.id })) as Row
  const disRow = w.rows().find((r) => r.idempotency_key === `${B}:held_send_dismiss:${h31b?.id}`)
  check("W157-32 DISMISS · the decline door on an expired message records a dismissal (who, the person) and only then does it leave the queue",
    dis?.ok === true && dis?.status === "dismissed" && disRow?.actor_user_id === BROKER && !(await list()).some((a) => a.id === h31b?.id), { dis })
  const again = await safe(() => CC.approveAgentAction({ queue: "held_send", actionId: h31b?.id })) as Row
  check("  a dismissed message cannot be re-drafted afterwards (already resolved), and nothing is sent", again?.ok === false && /already/.test(String(again?.error)), again)

  // The policy: configurable under the restriction, by an approver, versioned.
  as(AGENT_U)
  const setAgent = await safe(() => CC.setHeldSendExpiryDaysAction({ days: 45 })) as Row
  as(BROKER)
  const setLow = await safe(() => CC.setHeldSendExpiryDaysAction({ days: 3 })) as Row
  const set45 = await safe(() => CC.setHeldSendExpiryDaysAction({ days: 45 })) as Row
  check("POLICY · an agent seat cannot set the window; 3 days is refused in words (the restriction); a broker sets 45 days and the policy key is versioned with the session actor",
    setAgent?.ok === false && setLow?.ok === false && /7 to 90/.test(String(setLow?.error)) && set45?.ok === true && w.t("tenant_policy_versions").some((v) => v.policy_key === "held_send_expiry" && v.brokerage_id === B), { setAgent, setLow, set45, versions: w.t("tenant_policy_versions").map((v) => v.policy_key) })
  const pol = await safe(() => CC.getHeldSendExpiryPolicyAction()) as Row
  check("  the window's read shows the current value and its policy VERSION (the settings control displays both)", pol?.ok === true && pol?.days === 45 && typeof pol?.version === "number" && pol.version >= 1, pol)
  const h40 = await hold("r2-40", 40)
  const l4 = await list()
  check("  the tenant's window governs: under 45 days a 40-day-old hold is HELD (actionable), not expired", l4.some((a) => a.id === h40?.id && a.status === "held"), l4.map((a) => [a.id, a.status]))

  // WIRING (stripped source): the cron calls the sweep; the queue read no longer hard-codes 30 days.
  const cron = src("app/api/cron/approval-push/route.ts"), kc = src("lib/kernel/command-center.ts")
  const HARD30 = /loadHeldSendActions[\s\S]{0,400}?30 \* 86_400_000/
  check("WIRING · the approval-push cron runs expireAgedHeldSends; loadHeldSendActions has no hard-coded 30-day cut-off (stripped source)", /expireAgedHeldSends\(/.test(cron) && !HARD30.test(kc))
  check("  POSITIVE CONTROL · the cut-off finder still sees the pre-wave shape", HARD30.test("export async function loadHeldSendActions(x) {\n  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString()"))
  const settings = src("app/dashboard/settings/settings-control-os-client.tsx"), panel = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/dashboard/settings/components/held-message-window-panel.tsx"); if (i < 0) return raw("app/dashboard/settings/components/held-message-window-panel.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/dashboard/settings/settings-control-os-client.tsx"))), ccc = src("app/dashboard/admin/command-center/command-center-client.tsx")
  check("WIRING · the window has a CONTROL: Settings mounts HeldMessageWindowPanel beside the ISA approve-before-send card; the panel reads (with the version) and writes through the gated actions, one number field 7–90",
    /<IsaAutoRespondSettings[\s\S]{0,600}<HeldMessageWindowPanel \/>/.test(settings) && /getHeldSendExpiryPolicyAction\(\)/.test(panel) && /setHeldSendExpiryDaysAction\(\{ days: Number\(days\) \}\)/.test(panel) && /type="number"/.test(panel) && /policy\.version/.test(panel))
  check("WIRING · the Command Center shows the queue's TOTALS and pages the rest (listHeldSendPageAction)", /<HeldSendTotalsLine /.test(ccc) && /listHeldSendPageAction\(\{ offset: shown/.test(ccc))
}

// ══ A2 · W157-32 at scale — no silent cap ═══════════════════════════════════════════════════════════════════════════════════
async function sectionA2(): Promise<void> {
  section("A2 · W157-32 at scale — 501 aged holds: all listed (paged, with the total), expired across two sweep runs with the remainder reported")
  const D = await mod("lib/providers/dispatch.ts")
  const KC = await mod("lib/kernel/command-center.ts")
  const CC = await mod("app/actions/command-center.ts")
  if (typeof KC.loadHeldSendQueue !== "function") { check("W157-32 the state-defined queue exists (lib/kernel/command-center.ts loadHeldSendQueue)", false, "absent at base"); return }
  const now = new Date()
  const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString()
  const w = world({
    contacts: [{ id: X, brokerage_id: B, phone: "+15555550158", tcpa_consent: true, dnc_status: false, state: "FL" }],
    messages: [{ id: "m-0", brokerage_id: B, contact_id: X, direction: "inbound", created_at: ago(200) }],
    users: [{ id: BROKER, brokerage_id: B, user_type: "broker" }], brokerage_settings: [], email_suppressions: [], deconflict_suppression_log: [], isa_outreach_log: [],
  })
  await quiet(() => D.dispatchSms({ brokerageId: B, to: "+15555550158", message: "Scale probe", contactId: X, systemSource: "ai_isa", origin: { trustClass: "model_output", cycle: "scale-0" } }))
  const proto = w.rows().find((r) => r.action === "comms.decision.wait" && r.detail?.held_send) as Row
  // 500 more holds CLONED from the product's own hold row (same envelope; each its own id and key), backdated 40 days.
  if (proto) { proto.created_at = ago(40); for (let i = 1; i <= 500; i++) w.rows().push({ ...JSON.parse(JSON.stringify(proto)), id: randomUUID(), idempotency_key: `${proto.idempotency_key}:clone:${i}`, created_at: ago(40) }) }
  const holds = () => w.rows().filter((r) => r.action === "comms.decision.wait" && r.detail?.held_send)
  const q1 = await quiet(() => KC.loadHeldSendQueue(w.client, B, new Date(), { offset: 0, limit: 50 })) as Row
  const qLast = await quiet(() => KC.loadHeldSendQueue(w.client, B, new Date(), { offset: 500, limit: 50 })) as Row
  check("W157-32 SCALE · all 501 aged holds are LISTED (due to expire): the total is 501, page 1 shows 50, the page at offset 500 shows the last one",
    holds().length === 501 && q1?.ok === true && q1.totals.listed === 501 && q1.totals.dueToExpire === 501 && q1.items.length === 50 && qLast?.items?.length === 1, q1?.totals)
  as(BROKER)
  const pg = await safe(() => CC.listHeldSendPageAction({ offset: 500, limit: 50 })) as Row
  check("  the approver's page door returns that last page with the same totals (session tenant, approver gate)", pg?.ok === true && pg.items.length === 1 && pg.totals.listed === 501, pg?.totals)
  const sends = () => w.rows().filter((r) => r.action === "comms.sms.send").length
  const r1 = await quiet(() => D.expireAgedHeldSends(w.client, { brokerageId: B, now: new Date(), trigger: "157R2 scale run 1" })) as Row
  const r2 = await quiet(() => D.expireAgedHeldSends(w.client, { brokerageId: B, now: new Date(), trigger: "157R2 scale run 2" })) as Row
  check("W157-32 SCALE · run 1 expires 500 and REPORTS 1 remaining (not done); run 2 expires the last one and reports done — nothing sent, one expiry row per hold",
    r1?.expired === 500 && r1?.remaining === 1 && r1?.done === false && r2?.expired === 1 && r2?.remaining === 0 && r2?.done === true && sends() === 0
    && holds().every((h) => w.rows().filter((r) => r.idempotency_key === `${B}:held_send_decline:${h.id}`).length === 1), { r1: r1 && { e: r1.expired, rem: r1.remaining, done: r1.done }, r2: r2 && { e: r2.expired, rem: r2.remaining, done: r2.done } })
  const q2 = await quiet(() => KC.loadHeldSendQueue(w.client, B, new Date(), { offset: 0, limit: 50 })) as Row
  check("  after expiry all 501 stay LISTED as expired (awaiting re-draft or dismissal) — nothing ages out of view", q2?.ok === true && q2.totals.listed === 501 && q2.totals.expired === 501, q2?.totals)
}

// ══ B · D07 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB(): Promise<void> {
  section("B · D07 — privacy notice evidence: shown ≠ acknowledged ≠ consented ≠ revoked; versioned; PENDING text refuses; revocation honoured")
  const A = await mod("app/actions/privacy/privacy-notice.ts")
  const P = await mod("lib/privacy/privacy-notice-evidence.ts")
  const present = typeof A.recordPrivacyNoticeShownAction === "function" && typeof P.privacyConsentState === "function"
  // CENSUS (stripped source): privacy_acceptances has a writer in app/ or lib/ — Wave 156 §12 item 11: it had none.
  const WRITER = /from\(\s*"privacy_acceptances"\s*\)\s*\.(?:insert|upsert)\(/
  const writers = walk(["app", "lib"]).filter((f) => WRITER.test(src(f)))
  check(`D07 NEGATIVE (red at base) · privacy_acceptances has a writer (${writers.join(", ") || "none"})`, writers.length >= 1)
  check("  POSITIVE CONTROL · the writer finder recognises an insert", WRITER.test(`svc.from("privacy_acceptances").insert({ user_id })`) && !WRITER.test(`svc.from("privacy_acceptances").select("id")`))
  if (!present) { check("D07 the evidence doors exist (app/actions/privacy/privacy-notice.ts, lib/privacy/privacy-notice-evidence.ts)", false, "absent at base"); return }

  const TEXT = "FIXTURE NOTICE BODY — test text only, not product wording."
  const SHA = createHash("sha256").update(TEXT, "utf8").digest("hex")
  const TPL = "d1570000-0000-4000-8000-000000000001"
  const seed = (active: boolean) => ({
    users: [{ id: AGENT_U, brokerage_id: B, user_type: "agent" }, { id: AGENT_U2, brokerage_id: B, user_type: "agent" }],
    platform_contract_templates: active ? [{ id: TPL, name: "Privacy notice", contract_type: "privacy_notice", body_text: TEXT, version: 1, version_label: "fixture-1", content_sha256: SHA, approval_status: "approved", is_active: true, updated_at: new Date().toISOString() }] : [],
    privacy_acceptances: [],
  })
  // PENDING: no approved, active version → every kind refuses, nothing written.
  const wp = world(seed(false))
  as(AGENT_U)
  const pShown = await safe(() => A.recordPrivacyNoticeShownAction()) as Row
  const pStatus = await safe(() => A.getPrivacyNoticeStatusAction()) as Row
  // WORDING MOVED (2026-12-30, owner ruling "clear the counsel wording"): WAS /PENDING OWNER \/ COUNSEL APPROVAL/.
  check("D07 PENDING · with no approved, active notice the card says PENDING APPROVAL BY VIPAgents.ai and nothing can be recorded (0 rows)",
    pShown?.ok === false && /PENDING APPROVAL BY VIPAgents\.ai/.test(String(pShown?.error)) && !/COUNSEL/.test(String(pShown?.error)) && pStatus?.ok === true && pStatus?.notice?.state === "pending" && wp.t("privacy_acceptances").length === 0, { pShown, pStatus })

  const w = world(seed(true))
  as(AGENT_U2)
  const ackFirst = await safe(() => A.acknowledgePrivacyNoticeAction()) as Row
  check("D07 NEGATIVE · acknowledging a version that was never shown to this person is refused (acknowledgment is never inferred)", ackFirst?.ok === false && w.t("privacy_acceptances").length === 0, ackFirst)
  as(AGENT_U)
  const shown = await safe(() => A.recordPrivacyNoticeShownAction()) as Row
  const shownRow = w.t("privacy_acceptances").find((r) => r.id === shown?.id)
  check("D07 POSITIVE · SHOWN: one row, kind notice_shown, the version and the sha256 of the APPROVED template's text (server-read, not the browser's), the subject and tenant from the session",
    shown?.ok === true && shownRow?.evidence_kind === "notice_shown" && shownRow?.policy_version === "fixture-1" && shownRow?.content_sha256 === SHA && shownRow?.notice_template_id === TPL && shownRow?.user_id === AGENT_U && shownRow?.brokerage_id === B, shownRow)
  // LANE 157Q — LAW 5: the FIRST showing of a version leaves exactly one receipt (actor, tenant, subject); a re-render and a refused showing leave none.
  const showRx = () => w.rows().filter((r) => r.action === "privacy.notice.show")
  const sx = showRx()
  check("157Q · D07 POSITIVE · the first SHOWING leaves EXACTLY ONE ledger row: actor = the signed-in person, tenant = the session tenant, subject = that person, LEGAL, executed",
    sx.length === 1 && sx[0].actor_user_id === AGENT_U && sx[0].brokerage_id === B && sx[0].subject_type === "user" && sx[0].subject_id === AGENT_U && sx[0].risk_class === "LEGAL" && sx[0].status === "executed", sx)
  const again = await safe(() => A.recordPrivacyNoticeShownAction()) as Row
  check("157Q · D07 NEGATIVE · a RE-RENDER of the same version returns the standing row (already) and adds no evidence row and no ledger row",
    again?.ok === true && again?.already === true && again?.id === shown?.id && showRx().length === 1 && w.t("privacy_acceptances").filter((r) => r.evidence_kind === "notice_shown").length === 1, { again, rx: showRx().length })
  check("157Q · D07 NEGATIVE · the PENDING world's refused showing left NO ledger row (positive control: the row above)", !wp.rows().some((r) => r.action === "privacy.notice.show"), wp.rows())
  const notConsent = await quiet(() => P.privacyConsentState(w.client, { userId: AGENT_U, brokerageId: B }, "tcpa_consent")) as Row
  const ack = await safe(() => A.acknowledgePrivacyNoticeAction()) as Row
  const afterAck = await quiet(() => P.privacyConsentState(w.client, { userId: AGENT_U, brokerageId: B }, "tcpa_consent")) as Row
  check("D07 · ACKNOWLEDGED ≠ CONSENT: the acknowledgment is its own row, and the consent reader still answers `none` after it (and after the notice was shown)",
    ack?.ok === true && w.t("privacy_acceptances").find((r) => r.id === ack?.id)?.evidence_kind === "acknowledged" && notConsent?.state === "none" && afterAck?.state === "none", { ack, afterAck })
  const consentNotice = await safe(() => A.consentToPrivacyPurposeAction({ policyType: "privacy_policy", affirmative: true })) as Row
  const consentPassive = await safe(() => A.consentToPrivacyPurposeAction({ policyType: "tcpa_consent", affirmative: false })) as Row
  check("D07 NEGATIVE · a NOTICE is acknowledged, never consented to; a consent that is not affirmative is refused (nothing written)",
    consentNotice?.ok === false && /acknowledged, not consented/.test(String(consentNotice?.error)) && consentPassive?.ok === false && !w.t("privacy_acceptances").some((r) => r.evidence_kind === "consented"), { consentNotice, consentPassive })
  const consent = await safe(() => A.consentToPrivacyPurposeAction({ policyType: "tcpa_consent", affirmative: true })) as Row
  const st1 = await quiet(() => P.privacyConsentState(w.client, { userId: AGENT_U, brokerageId: B }, "tcpa_consent")) as Row
  check("D07 POSITIVE · CONSENTED: an affirmative, purpose-specific consent under the shown version; the reader answers consented (version fixture-1); a LEGAL receipt",
    consent?.ok === true && st1?.state === "consented" && st1?.version === "fixture-1" && w.rows().some((r) => r.action === "privacy.consent.give" && r.risk_class === "LEGAL"), { consent, st1 })
  // Revocation is always possible — even once the notice is no longer active.
  w.t("platform_contract_templates")[0].is_active = false
  as(AGENT_U2)
  const foreign = await safe(() => A.revokePrivacyConsentAction({ acceptanceId: consent?.id })) as Row
  as(AGENT_U)
  const revokeAck = await safe(() => A.revokePrivacyConsentAction({ acceptanceId: ack?.id })) as Row
  check("D07 NEGATIVE · another person cannot revoke this person's consent; an acknowledgment cannot be 'revoked' (a notice cannot be un-shown)",
    foreign?.ok === false && revokeAck?.ok === false && !w.t("privacy_acceptances").some((r) => r.evidence_kind === "revoked"), { foreign, revokeAck })
  const rev = await safe(() => A.revokePrivacyConsentAction({ acceptanceId: consent?.id })) as Row
  const rev2 = await safe(() => A.revokePrivacyConsentAction({ acceptanceId: consent?.id })) as Row
  const st2 = await quiet(() => P.privacyConsentState(w.client, { userId: AGENT_U, brokerageId: B }, "tcpa_consent")) as Row
  check("D07 POSITIVE · REVOKED (with the notice no longer active): one revocation row naming the consent; a second revoke adds nothing; the READER honours it (revoked, never consented)",
    rev?.ok === true && rev2?.ok === true && rev2?.already === true && w.t("privacy_acceptances").filter((r) => r.evidence_kind === "revoked" && r.revokes_acceptance_id === consent?.id).length === 1 && st2?.state === "revoked", { rev, rev2, st2 })
  // Before m1185: the insert names absent columns → refused WHOLE; the writer says so and writes nothing.
  const wm = world(seed(true), { missingColumns: { privacy_acceptances: ["evidence_kind", "notice_template_id", "revokes_acceptance_id", "recorded_by_user_id"] } })
  const pre = await safe(() => A.recordPrivacyNoticeShownAction()) as Row
  check("D07 · before m1185 is applied the writer refuses in words (not migrated) and writes nothing — evidence is never stored without its kind", pre?.ok === false && /m1185/.test(String(pre?.error)) && wm.t("privacy_acceptances").length === 0, pre)
  // WORDING MOVED (2026-12-30, owner ruling "clear the counsel wording"): WAS /PENDING OWNER \/ COUNSEL APPROVAL/. The label now
  // names whose approval holds the notice; the rule (the module writes no notice wording of its own) is unchanged.
  const pendingLabelNamed = (code: string) => /PENDING APPROVAL BY VIPAgents\.ai/.test(code) && !/COUNSEL/.test(code)
  check("D07 CONTROL · the label finder refuses the retired counsel label and a module that names no label",
    !pendingLabelNamed('export const L = "PENDING OWNER / COUNSEL APPROVAL"') && !pendingLabelNamed("export const L = 1") && pendingLabelNamed('export const L = "PENDING APPROVAL BY VIPAgents.ai"'))
  check("D07 · the legal text is the approved template's: the module writes no notice wording (the only body is the template's) and names the PENDING label",
    pendingLabelNamed(src("lib/privacy/privacy-notice-evidence.ts")) && !/We collect|we collect|your personal information/i.test(src("lib/privacy/privacy-notice-evidence.ts") + stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/settings/general/privacy-notice-card.tsx"); if (i < 0) return raw("app/settings/general/privacy-notice-card.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/settings/general/page.tsx")))))
}

// ══ B2 · D07 for a CONTACT with no login ══════════════════════════════════════════════════════════════════════════════════
async function sectionB2(): Promise<void> {
  section("B2 · D07 for a CONTACT with no login — evidence at the consented capture, from the approved template; nothing when PENDING; revocation through the DSAR opt-out door")
  const CAP = await mod("lib/contact-pipeline/contact-capture.ts")
  const P = await mod("lib/privacy/privacy-notice-evidence.ts")
  const DSR = await mod("app/actions/privacy/data-subject-requests.ts")
  if (typeof P.recordContactCaptureEvidence !== "function") { check("D07 the contact-subject writer exists (lib/privacy/privacy-notice-evidence.ts recordContactCaptureEvidence)", false, "absent at base"); return }
  const TEXT = "FIXTURE NOTICE BODY — test text only, not product wording."
  const SHA = createHash("sha256").update(TEXT, "utf8").digest("hex")
  const TPL = "d1570000-0000-4000-8000-0000000000b2"
  const AGA = "a1570000-0000-4000-8000-0000000000c1", AGB = "a1570000-0000-4000-8000-0000000000c2"
  const QRA = "a1570000-0000-4000-8000-0000000000d1", QRB = "a1570000-0000-4000-8000-0000000000d2"
  const STAFF = "c1570000-0000-4000-8000-0000000000d9", OTHER_CONTACT = "e1570000-0000-4000-8000-0000000000ee", DSR_ID = "f1570000-0000-4000-8000-0000000000aa"
  const tpl = (over: Row = {}) => ({ id: TPL, name: "Privacy notice", contract_type: "privacy_notice", body_text: TEXT, version: 1, version_label: "fixture-1", content_sha256: SHA, approval_status: "approved", is_active: true, updated_at: new Date().toISOString(), ...over })
  const seed = (templates: Row[]) => ({
    brokerages: [{ id: B, name: "Alpha Fixture" }, { id: B2, name: "Beta Fixture" }],
    agents: [{ id: AGA, brokerage_id: B, user_id: "u-a1", is_active: true, status: "active", created_at: new Date(Date.now() - 90 * DAY).toISOString() }, { id: AGB, brokerage_id: B2, user_id: "u-b1", is_active: true, status: "active", created_at: new Date(Date.now() - 90 * DAY).toISOString() }],
    users: [{ id: STAFF, brokerage_id: B, user_type: "compliance_officer" }],
    qr_codes: [{ id: QRA, brokerage_id: B, agent_id: AGA, slug: "a" }, { id: QRB, brokerage_id: B2, agent_id: AGB, slug: "b" }],
    contacts: [{ id: OTHER_CONTACT, brokerage_id: B2, first_name: "Other", email: "other@example.test" }], leads: [],
    contact_consent_events: [], lead_enrichment_queue: [], manager_signals: [], lifecycle_events: [], manager_completions: [], person_identities: [], person_identity_evidence: [],
    lead_score_history: [], assignment_rules: [], transactions: [], activities: [], notifications: [], protected_research_attributes: [],
    platform_contract_templates: templates, privacy_acceptances: [],
    data_subject_requests: [{ id: DSR_ID, brokerage_id: B, subject_email: "pat.public@example.test", identity_verified: true, request_type: "opt_out_sharing", status: "received" }],
    website_visitors: [], behavioral_signals: [], newsletter_subscribers: [], person_evidence: [],
  })
  const params = (over: Row = {}) => ({
    brokerageId: B, ownerAgentId: AGA, source: "qr_scan", first_name: "Pat", last_name: "Public", email: "pat.public@example.test", phone: "+15125550177", preferred_channel: "phone",
    consents: [{ family: "phone", given: true, text: "FIXTURE CONSENT WORDING — test only.", textVersion: "fixture:v1", purposes: ["requested_information"] }],
    intake: { capturedAt: new Date().toISOString(), channel: "qr", sourceUrl: "/qr/a", evidence: { qr_code_id: QRA, ip: "203.0.113.9", user_agent: "157R2" }, formOwner: { table: "qr_codes", id: QRA } },
    ...over,
  })
  // ACTIVE approved notice: one shown + one tcpa consent, for the captured CONTACT, in the capture's verified tenant.
  const w = world(seed([tpl()]))
  const cap = await safe(() => CAP.captureConsentedContact({ ...params(), contact_id: OTHER_CONTACT, contactId: OTHER_CONTACT, brokerage_id: B2 } as never, { client: w.client })) as Row
  const pa = w.t("privacy_acceptances")
  const shown = pa.find((r) => r.evidence_kind === "notice_shown"), cons = pa.find((r) => r.evidence_kind === "consented")
  check("D07 CONTACT POSITIVE · at the consented capture: one notice_shown (the approved template's version + sha256) and one tcpa_consent consent, both for the CONTACT the capture resolved, in its verified tenant, no user",
    cap?.ok === true && !!shown && !!cons && shown.contact_id === cap.contactId && cons.contact_id === cap.contactId && shown.user_id === null && shown.brokerage_id === B && shown.policy_version === "fixture-1" && shown.content_sha256 === SHA && shown.notice_template_id === TPL && cons.policy_type === "tcpa_consent" && pa.length === 2, { cap: cap?.refused ?? cap?.reason, pa })
  check("D07 CONTACT NEGATIVE · a body-supplied contact id or tenant is ignored: no evidence names the other contact or the other tenant", !pa.some((r) => r.contact_id === OTHER_CONTACT || r.brokerage_id === B2), pa.map((r) => [r.contact_id, r.brokerage_id]))
  const st = await quiet(() => P.privacyConsentState(w.client, { contactId: cap?.contactId, brokerageId: B }, "tcpa_consent")) as Row
  check("  the reader answers the contact's consent (consented, version fixture-1)", st?.state === "consented" && st?.version === "fixture-1", st)
  // Cross-tenant form owner: refused, no evidence.
  const wx = world(seed([tpl()]))
  const xcap = await safe(() => CAP.captureConsentedContact(params({ intake: { ...params().intake, formOwner: { table: "qr_codes", id: QRB } } }) as never, { client: wx.client })) as Row
  check("D07 CONTACT NEGATIVE · a capture whose form belongs to ANOTHER tenant is refused and writes no privacy evidence", xcap?.ok === false && xcap?.refused === "cross_tenant_form" && wx.t("privacy_acceptances").length === 0, xcap)
  // PENDING (no approved notice) and a DRAFT-bannered active row: capture not blocked, NOTHING written, existing consent fields as today.
  const wp = world(seed([]))
  const pcap = await safe(() => CAP.captureConsentedContact(params() as never, { client: wp.client })) as Row
  const pContact = wp.t("contacts").find((c) => c.id === pcap?.contactId)
  check("D07 CONTACT PENDING · with no approved notice the capture still lands (not blocked), NO privacy row is written (none claims a notice was shown), and the existing consent fields are as today (tcpa_consent on the contact, a consent event)",
    pcap?.ok === true && wp.t("privacy_acceptances").length === 0 && pContact?.tcpa_consent === true && wp.t("contact_consent_events").length >= 1, { pcap: pcap?.reason, rows: wp.t("privacy_acceptances").length, tcpa: pContact?.tcpa_consent })
  const wd = world(seed([tpl({ body_text: "DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE\n" + TEXT })]))
  const dcap = await safe(() => CAP.captureConsentedContact(params() as never, { client: wd.client })) as Row
  check("D07 CONTACT NEGATIVE · an active row still carrying the draft banner is not an approved notice: capture lands, no 'shown' row", dcap?.ok === true && wd.t("privacy_acceptances").length === 0, dcap?.reason)
  // Revocation through the DSAR opt-out door: one request → website recognition stopped AND the tracking consent revoked on the record.
  const ck = await quiet(() => P.recordPrivacyNoticeEvidence(w.client, { contactId: cap?.contactId, brokerageId: B, recordedByUserId: null }, { kind: "consented", policyType: "cookie_policy", affirmative: true })) as Row
  as(STAFF)
  G.__R2.svc = w.client // the door's service client is the ACTIVE-notice world's (later worlds rebound it)
  const ful = await safe(() => DSR.fulfillOptOutRequestAction(DSR_ID)) as Row
  const rev = w.t("privacy_acceptances").find((r) => r.evidence_kind === "revoked" && r.revokes_acceptance_id === ck?.id)
  const ckState = await quiet(() => P.privacyConsentState(w.client, { contactId: cap?.contactId, brokerageId: B }, "cookie_policy")) as Row
  const tcState = await quiet(() => P.privacyConsentState(w.client, { contactId: cap?.contactId, brokerageId: B }, "tcpa_consent")) as Row
  const c = w.t("contacts").find((x) => x.id === cap?.contactId)
  check("D07 CONTACT REVOCATION · the DSAR opt-out (sharing) closes the request AND revokes the contact's tracking consent on the record (one row naming the consent, recorded by the staff member, the request named); the reader answers revoked; website_tracking is on the contact",
    ck?.ok === true && ful?.ok === true && !!rev && rev.recorded_by_user_id === STAFF && String(rev.acceptance_text).includes(DSR_ID) && ckState?.state === "revoked" && (c?.opt_out_channels ?? []).includes("website_tracking") && w.t("data_subject_requests")[0]?.status === "fulfilled", { ful, rev, ckState })
  check("  CONTROL · the texts / calls consent is NOT a sale / sharing opt-out and still stands (its own STOP channel)", tcState?.state === "consented", tcState)
}

// ══ C · D23 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC(): Promise<void> {
  section("C · D23 — evidence-backed lifecycle awards: deterministic, replay-safe; correction / reversal only by an authorized, recorded act")
  const LA = await mod("lib/gamification/lifecycle-awards.ts")
  const KE = await mod("lib/kernel/events.ts")
  const RA = await mod("app/actions/contact-reassignment.ts")
  const GA = await mod("app/actions/gamification.ts")
  const AG_A = "a1570000-0000-4000-8000-0000000000aa", AG_B = "a1570000-0000-4000-8000-0000000000bb", TX = "f1570000-0000-4000-8000-000000000001", C1 = "e1570000-0000-4000-8000-0000000000c1"
  const seed = () => ({
    users: [{ id: BROKER, brokerage_id: B, user_type: "broker" }, { id: AGENT_U, brokerage_id: B, user_type: "agent" }, { id: AGENT_U2, brokerage_id: B, user_type: "agent" }, { id: OTHER, brokerage_id: B2, user_type: "broker" }],
    agents: [{ id: AG_A, user_id: AGENT_U, brokerage_id: B, is_active: true, gamification_points: 0 }, { id: AG_B, user_id: AGENT_U2, brokerage_id: B, is_active: true, gamification_points: 0 }],
    contacts: [{ id: C1, brokerage_id: B, agent_id: AG_A, first_name: "Casey", last_name: "Client" }],
    transactions: [{ id: TX, brokerage_id: B, agent_id: AG_A, buyer_contact_id: C1, seller_contact_id: null, status: "closed", close_date: new Date().toISOString().slice(0, 10) }],
    agent_points_log: [], gamification_badges: [], agent_badges: [], notifications: [], leads: [], tasks: [], property_alerts: [], referrals: [],
    platform_settings: [], tenant_autonomy_halts: [], user_role_assignments: [], tenant_role_grants: [],
  })
  const w = world(seed())
  const ledgerFor = (agent: string, reason: string) => w.t("agent_points_log").filter((r) => r.agent_id === agent && r.reason === reason)

  // Lifecycle: a real close earns once; a replay earns nothing; a forged / other-tenant close earns nothing.
  const close = (entityId: string, brokerageId = B) => quiet(() => LA.awardLifecycleMilestones(w.client, { event: KE.KernelEvent.TRANSACTION_CLOSED, brokerageId, entityType: "transaction", entityId, metadata: {} })) as Promise<Row>
  const r1 = await close(TX), r2 = await close(TX)
  check("D23 POSITIVE · a CLOSED transaction in the tenant earns its agent LISTING_CLOSED (evidence: the transaction row) exactly once",
    r1?.awarded?.some((a: Row) => a.agentId === AG_A && a.reason === "LISTING_CLOSED") && ledgerFor(AG_A, "LISTING_CLOSED").length === 1, r1)
  check("D23 NEGATIVE · the SAME close replayed earns nothing new (alreadyAwarded, the ledger unchanged)", r2?.awarded?.length === 0 && r2?.alreadyAwarded > 0 && ledgerFor(AG_A, "LISTING_CLOSED").length === 1, r2)
  const forged = await close("f1570000-0000-4000-8000-0000000000ff"), cross = await close(TX, B2)
  check("D23 NEGATIVE · a close naming a transaction that is not in the tenant, or the real one under another tenant, earns nothing", forged?.awarded?.length === 0 && cross?.awarded?.length === 0)

  // CONTACT_ASSIGNED: A → B → A → B pays B once (red at base: the additive award paid B twice).
  const move = (to: string) => safe(() => RA.reassignContactAction({ contactId: C1, toAgentId: to }, { client: w.client, actorUserId: BROKER })) as Promise<Row>
  const m1 = await move(AG_B), m2 = await move(AG_A), m3 = await move(AG_B)
  const bAssigned = ledgerFor(AG_B, "CONTACT_ASSIGNED").length, aAssigned = ledgerFor(AG_A, "CONTACT_ASSIGNED").length
  check("D23 POSITIVE · an authorized reassignment pays the receiving agent CONTACT_ASSIGNED (B on the first move, A when it comes back)", m1?.contactMoved === true && m2?.contactMoved === true && aAssigned === 1 && bAssigned >= 1, { m1: m1?.error, aAssigned, bAssigned })
  check("D23 NEGATIVE (red at base) · moving the SAME client back to B (A → B → A → B) earns B nothing new — once per agent per contact", m3?.contactMoved === true && bAssigned === 1, { bAssigned })
  check("  every stored total equals the ledger sum after the moves", (w.t("agents")).every((a) => (Number(a.gamification_points) || 0) === ledgerSum(w.t("agent_points_log"), a.id)))

  // Reversal: authorized, names its award, exactly its points, once.
  const award = ledgerFor(AG_A, "LISTING_CLOSED")[0]
  const corr = () => randomUUID()
  as(AGENT_U2)
  const byAgent = await safe(() => GA.correctAgentPoints({ agentId: AG_A, points: -Number(award?.points), reason: "the close was entered by mistake", correctionId: corr(), reversesAwardId: award?.id })) as Row
  as(OTHER)
  const byOther = await safe(() => GA.correctAgentPoints({ agentId: AG_A, points: -Number(award?.points), reason: "the close was entered by mistake", correctionId: corr(), reversesAwardId: award?.id })) as Row
  as(BROKER)
  const wrongAmount = await safe(() => GA.correctAgentPoints({ agentId: AG_A, points: -1, reason: "the close was entered by mistake", correctionId: corr(), reversesAwardId: award?.id })) as Row
  const adjBefore = ledgerFor(AG_A, "ADMIN_ADJUSTMENT").length
  check("D23 NEGATIVE · a reversal by an agent seat or another tenant's broker is refused, and a reversal of a different amount than the award is refused — no ledger entry",
    byAgent?.ok === false && byOther?.ok === false && wrongAmount?.ok === false && adjBefore === 0, { byAgent: byAgent?.error, byOther: byOther?.error, wrongAmount: wrongAmount?.error })
  const rev1 = await safe(() => GA.correctAgentPoints({ agentId: AG_A, points: -Number(award?.points), reason: "the close was entered by mistake", correctionId: corr(), reversesAwardId: award?.id })) as Row
  const rev2 = await safe(() => GA.correctAgentPoints({ agentId: AG_A, points: -Number(award?.points), reason: "reversing it again from a second form", correctionId: corr(), reversesAwardId: award?.id })) as Row
  const adj = ledgerFor(AG_A, "ADMIN_ADJUSTMENT")
  const receipt = w.rows().find((r) => r.action === "gamification.points.correct" && r.detail?.reverses_award_id === award?.id)
  check("D23 POSITIVE · the broker reverses the award: one ADMIN_ADJUSTMENT of exactly its negative, a ledger receipt naming the award (who, why)",
    rev1?.ok === true && adj.length === 1 && Number(adj[0]?.points) === -Number(award?.points) && adj[0]?.reference_type === "points_reversal" && receipt?.actor_user_id === BROKER && /entered by mistake/.test(String(receipt?.reason_detail)), { rev1, adj, receipt: !!receipt })
  check("D23 NEGATIVE (red at base) · the same award reversed again from a second form takes nothing more (once per award)", rev2?.ok === true && rev2?.alreadyApplied === true && ledgerFor(AG_A, "ADMIN_ADJUSTMENT").length === 1, { rev2, adj: ledgerFor(AG_A, "ADMIN_ADJUSTMENT").length })
  const reverseAdj = await safe(() => GA.correctAgentPoints({ agentId: AG_A, points: Number(award?.points), reason: "undo the reversal itself", correctionId: corr(), reversesAwardId: adj[0]?.id })) as Row
  check("  NEGATIVE · a correction cannot itself be 'reversed' as if it were an award", reverseAdj?.ok === false, reverseAdj)
  check("  every stored total equals the ledger sum after the reversal", (w.t("agents")).every((a) => (Number(a.gamification_points) || 0) === ledgerSum(w.t("agent_points_log"), a.id)))
  // THE PICKER (round 2): the admin sees the agent's awards, what each was for, and whether it was already reversed.
  as(BROKER)
  const picker = await safe(() => GA.listReversibleAwards({ agentId: AG_A })) as Row
  const pick = picker?.awards?.find((x: Row) => x.id === award?.id)
  as(AGENT_U2)
  const pickerAgent = await safe(() => GA.listReversibleAwards({ agentId: AG_A })) as Row
  check("D23 PICKER · the broker's award picker lists the agent's awards with reason, points and date, marks the reversed one, and lists no correction row; an agent seat is refused",
    picker?.ok === true && pick?.reason === "LISTING_CLOSED" && pick?.reversed === true && !picker.awards.some((x: Row) => x.reason === "ADMIN_ADJUSTMENT") && pickerAgent?.ok === false, { picker: picker?.awards, pickerAgent })
  const mc = src("app/dashboard/motivation/motivation-client.tsx")
  check("D23 FORM · the correction form makes the admin choose 'reversal of an award' or 'manual correction'; only the reversal sends reversesAwardId (exactly the award's negative); the manual call carries none",
    /name="correction-kind"/.test(mc) && /correctAgentPoints\(\{ agentId, points: -award\.points, reason, correctionId, reversesAwardId: award\.id \}\)/.test(mc) && /correctAgentPoints\(\{ agentId, points: Number\(points\), reason, correctionId \}\)/.test(mc) && /useState<"" \| "reversal" \| "manual">\(""\)/.test(mc))
}
const ledgerSum = (log: Row[], agentId: string) => log.filter((r) => r.agent_id === agentId).reduce((s, r) => s + (Number(r.points) || 0), 0)

// ══ D · D09 (VERIFY) ════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD(): Promise<void> {
  section("D · D09 (VERIFY) — recruiting money and rankings are OMITTED for a seat that may not read the books: no zero, no blur, no locked card / tab / line")
  const RC = await mod("lib/recruiting/recruiting-roi-compute.ts")
  const settle = RC.settleRecruitingFigure as ((p: Promise<unknown>) => Promise<Row>) | undefined
  if (typeof settle === "function") {
    const ok0 = await settle(Promise.resolve({ totalInvested: 0 }))
    const np = await settle(Promise.reject(new Error("NOT_PERMITTED: Recruiting spend is the brokerage's books")))
    check("D09 DRIVEN · the one settle: a real 0 stays a number; a NOT_PERMITTED refusal becomes state not_permitted with NO value (nothing a surface could draw as 0)",
      ok0.state === "ok" && ok0.value?.totalInvested === 0 && np.state === "not_permitted" && !("value" in np), { ok0, np })
  } else check("D09 the settle exists (lib/recruiting/recruiting-roi-compute.ts settleRecruitingFigure)", false)
  // RENDER (stripped source): what each surface draws for state not_permitted.
  const bro = src("app/dashboard/brokerage/page.tsx"), strip = src("app/dashboard/brokerage/components/command-center/broker-command-strip.tsx")
  const acq = src("app/dashboard/acquisition/page.tsx"), roi = src("app/dashboard/recruiting-roi/page.tsx")
  const checks: Array<[string, boolean]> = [
    ["brokerage dashboard: the money card renders NOTHING for not_permitted (no 'Recruiting ROI — Not shown' card)", /recruitingMoneyFigure\?\.state === "not_permitted" \? null/.test(bro)],
    ["brokerage command strip: the recruiting line is null for not_permitted and the strip omits a null line", /recruitingROIFigure\.state === "not_permitted" \? null/.test(bro) && /summary\.recruitingROI !== null &&/.test(strip)],
    ["acquisition: the recruiting heading renders only when the figure is not not_permitted; the per-recruit line only for 'unknown'", /recruitSummaryFigure\?\.state !== "not_permitted"/.test(acq) && /recruitByRecruitFigure\.state === "unknown"/.test(acq)],
    ["recruiting ROI page: no 'not shown' card, the four money tabs (incl. the per-recruit ranking) omitted, the books stage filtered out of the funnel", /moneyNotice && access\.money\.state !== "not_permitted"/.test(roi) && /\{moneyOk && <TabsTrigger value="cohorts">/.test(roi) && /stages\.filter\(\(s\) => s\.state !== "not_permitted"\)/.test(roi)],
  ]
  for (const [name, ok] of checks) check(`D09 ${name}`, ok)
  // POSITIVE CONTROL: the pre-wave shapes (a locked card / a 'Not shown' line) are what the checks above would refuse.
  const LOCKED = /CardTitle[^>]*>Recruiting ROI — \{recruitingMoneyFigure \? recruitingFigureWords/
  check("  POSITIVE CONTROL · the omission finders refuse the pre-wave shapes (a locked card with no not_permitted branch; a strip line drawn for every state; a tab list with every money tab)",
    LOCKED.test(`<CardTitle className="x">Recruiting ROI — {recruitingMoneyFigure ? recruitingFigureWords(recruitingMoneyFigure) : "Unknown"}</CardTitle>`)
    && !/recruitingMoneyFigure\?\.state === "not_permitted" \? null/.test(`) : (<Card><CardTitle>Recruiting ROI — {recruitingMoneyFigure ? recruitingFigureWords(recruitingMoneyFigure) : "x"}</CardTitle></Card>)`)
    && !/summary\.recruitingROI !== null &&/.test(`<span>{typeof summary.recruitingROI === "number" ? "a" : \`Recruiting ROI: \${summary.recruitingROI}\`}</span>`)
    && !/\{moneyOk && <TabsTrigger value="cohorts">/.test(`<TabsTrigger value="cohorts">By Recruit</TabsTrigger>`))
}

// ══ E · D28 (VERIFY) ════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE(): Promise<void> {
  section("E · D28 (VERIFY) — fraud incident reports are private; tactic sharing is moderated with appeals; no public allegation; no eligibility scoring")
  const N = await mod("lib/fraud-network/network.ts")
  if (typeof N.submitIncidentCase !== "function") { check("D28 the fraud network exists (lib/fraud-network/network.ts)", false, N.__missing); return }
  const AGU = "c1570000-0000-4000-8000-0000000000f1", XAG = "c1570000-0000-4000-8000-0000000000f2", STAFF = "c1570000-0000-4000-8000-0000000000f3"
  const w = world({
    brokerages: [{ id: B, name: "First Realty Fixture" }, { id: B2, name: "Second Homes Fixture" }],
    users: [{ id: AGU, brokerage_id: B, user_type: "agent" }, { id: XAG, brokerage_id: B2, user_type: "agent" }, { id: STAFF, brokerage_id: null, user_type: "admin", platform_role: "support" }],
    fraud_incident_cases: [], fraud_case_evidence: [], fraud_bulletins: [], fraud_bulletin_sources: [], fraud_bulletin_revisions: [], fraud_correction_requests: [],
    fraud_warning_subscriptions: [], fraud_bulletin_reads: [], fraud_bulletin_derivatives: [], notifications: [], tasks: [], listings: [], teams: [],
  })
  const me = { kind: "tenant", userId: AGU, brokerageId: B, userType: "agent", agentId: null }
  const them = { kind: "tenant", userId: XAG, brokerageId: B2, userType: "agent", agentId: null }
  const staff = { kind: "staff", userId: STAFF, role: "support", canWrite: true }
  const FP = "ab".repeat(32)
  const INCIDENT = { incidentKind: "wire_diversion_lookalike_domain", channel: "email", summary: "Buyer received wire instructions from a look-alike escrow domain claiming new bank details; a call-back on the known number showed it was fake.", eventDate: new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10), lossOccurred: "no", allegedIndicators: [{ kind: "domain", value: "flrst-title.test" }], evidence: [{ kind: "email_headers", fingerprint: FP, label: "headers.eml" }], shareConsent: false }
  const sub = await quiet(() => N.submitIncidentCase(w.client, me, INCIDENT, { askDealDesk: async () => ({ ok: true }) })) as Row
  const caseId = sub?.caseId
  const mine = await quiet(() => N.readCase(w.client, me, caseId)) as Row
  const theirs = await quiet(() => N.readCase(w.client, them, caseId)) as Row
  check("D28 PRIVATE · the reporter files a private case and reads it; ANOTHER tenant's seat cannot read it", sub?.ok === true && mine?.ok === true && theirs?.ok === false, { sub, theirs })
  const draft = await quiet(() => N.draftBulletinFromCase(w.client, staff, caseId)) as Row
  const bId = draft?.bulletinId
  await quiet(() => N.updateBulletinDraft(w.client, staff, bId, { title: "Look-alike escrow domain wire diversion", tactic_summary: "A message from a domain one letter off the real escrow company asks the buyer to wire to new bank details.", named_entity: "Jordan Fixture" }))
  const named = await quiet(() => N.publishBulletin(w.client, staff, bId, { attestNoPersonIdentified: true, legalReviewConfirmed: true, verificationNote: "call-back confirmed" })) as Row
  const tenantPub = await quiet(() => N.publishBulletin(w.client, me, bId, { attestNoPersonIdentified: true, legalReviewConfirmed: true, verificationNote: "x" })) as Row
  check("D28 NO PUBLIC ALLEGATION · an unverified report NAMING a person is refused publication even with every box ticked; a tenant seat cannot publish at all",
    named?.ok === false && tenantPub?.ok === false && w.t("fraud_bulletins").find((b) => b.id === bId)?.status === "draft", { named, tenantPub })
  await quiet(() => N.updateBulletinDraft(w.client, staff, bId, { named_entity: "", claim_class: "verified_operational_pattern", confidence: "high", jurisdiction: "FL", indicators: [{ kind: "lookalike_domain", value: "flrst-title.test" }] }))
  const pub = await quiet(() => N.publishBulletin(w.client, staff, bId, { attestNoPersonIdentified: true, legalReviewConfirmed: false, verificationNote: "Call-back on the independently obtained number confirmed the message was not the title company's." })) as Row
  const xl = await quiet(() => N.listBulletins(w.client, them, {})) as Row
  const payload = JSON.stringify(xl)
  check("D28 MODERATED SHARING · platform safety staff publish the TACTIC (no person); another tenant reads it", pub?.ok === true && xl?.ok === true && xl.bulletins?.some((b: Row) => b.id === bId), { pub, n: xl?.bulletins?.length })
  check("D28 PRIVATE · …with no reporting tenant, reporter, case id or evidence fingerprint in what the other tenant receives", ![B, AGU, caseId, FP, "First Realty Fixture"].some((s) => s && payload.includes(s)), payload.slice(0, 300))
  check("  POSITIVE CONTROL · the leak finder sees an id when one is present", JSON.stringify({ a: caseId }).includes(caseId))
  await quiet(() => N.addModerationNote(w.client, staff, caseId, "decided: used for the published bulletin", "closed_no_action"))
  const appeal = await quiet(() => N.appealCase(w.client, me, caseId, "Please reconsider: the second message came from the same domain.")) as Row
  const appealOther = await quiet(() => N.appealCase(w.client, them, caseId, "not mine")) as Row
  check("D28 APPEALS · the reporter appeals a moderation outcome (the case returns to review with the statement recorded); another tenant cannot appeal it",
    appeal?.ok === true && w.t("fraud_incident_cases").find((c) => c.id === caseId)?.status === "under_review" && !!w.t("fraud_incident_cases").find((c) => c.id === caseId)?.dispute && appealOther?.ok === false, { appeal, appealOther })
  const corr = await quiet(() => N.tenantCorrectionRequest(w.client, them, bId, "The domain in the warning was taken down last week; please update.")) as Row
  check("D28 CORRECTIONS · any tenant can request a correction of a published warning", corr?.ok === true, corr)
  // NO ELIGIBILITY SCORING (stripped source): the network and its importers write no deal / vendor / contact / person row and no
  // scoring or eligibility module imports it.
  const importers = walk(["app", "lib"]).filter((f) => /["']@\/lib\/fraud-network\/network["']/.test(src(f)))
  const SCORING = /(scor|eligib|rank|underwrit|blacklist|denylist)/i
  const WRITES = /\.from\(\s*"(transactions|vendors|vendor_assignments|contacts|users|agents|leads)"\s*\)\s*\.(insert|update|upsert|delete)\(/
  check(`D28 NO ELIGIBILITY SCORING · ${importers.length} importer(s) of the network (${importers.join(", ")}) — none is a scoring / eligibility module`, importers.length > 0 && !importers.some((f) => SCORING.test(f)))
  check("D28 · the network, its actions and the wire sentinel write no deal / vendor / contact / person row (a warning never denies or blocks anything)",
    !["lib/fraud-network/network.ts", "app/actions/fraud-network.ts", "lib/wire-fraud/wire-fraud-runner.ts"].some((f) => WRITES.test(src(f))))
  check("  POSITIVE CONTROL · the finders recognise a scoring importer and a deal write", SCORING.test("lib/vendors/vendor-eligibility.ts") && WRITES.test(`svc.from("vendors").update({ status: "blocked" })`))
}

function walk(dirs: string[]): string[] {
  const out: string[] = []
  const go = (d: string) => {
    const abs = join(ROOT, d)
    if (!existsSync(abs)) return
    for (const n of readdirSync(abs)) {
      if (n === "node_modules" || n.startsWith(".")) continue
      const p = join(d, n)
      if (statSync(join(ROOT, p)).isDirectory()) go(p)
      else if (/\.(ts|tsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p)
    }
  }
  dirs.forEach(go)
  return out
}

async function main(): Promise<void> {
  console.log(`wave157-r2-guard — ROOT=${ROOT}`)
  for (const s of [sectionA, sectionA2, sectionB, sectionB2, sectionC, sectionD, sectionE]) {
    try { await s() } catch (e) { check(`${s.name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 4).join(" | ")) }
  }
  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail > 0) console.log(` failed: ${failures.join(" | ")}`)
  console.log(fail > 0 ? "WAVE157_R2_FAIL" : "WAVE157_R2_PASS")
  console.log("\n BLIND SPOTS: SIMULATED (in-memory PostgREST, fetch throws — 'one send' counts the dispatcher's send rows, the provider call itself fails; award_agent_points[_once] modelled here, not the SQL). " +
    "D08: the expired-hold read keeps the newest 200 recorded expiries per tenant and reads open holds back 91 days — an OPEN hold older than 91 days that no sweep ever closed would not be listed (the cron runs every 2 hours); the sweep reads 500 open holds per tenant per run. " +
    "D07: no outbound / processing gate reads privacy_acceptances yet (the reader exists and is honoured by the card and any caller); the notice text needs an approved privacy_notice template (owner / counsel) and m1185 applied; the superadmin template screen lists it but was not driven for this type. " +
    "D09: the four surfaces are checked in stripped source, not rendered; the loaders' refusals are driven by test:wave156-k. " +
    "D28: the library is driven with actor objects (the session gates in app/actions/fraud-network.ts are driven by wave156-canaries C20/C21, not re-run here).")
  process.exit(fail > 0 ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
