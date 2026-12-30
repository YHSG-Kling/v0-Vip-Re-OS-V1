cd /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/ads; cat > /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/loop.py <<'PYEOF'
import re
def sub(f, old, new, count=1):
    s=open(f).read()
    assert s.count(old)==count, (f, old[:80], s.count(old))
    open(f,'w').write(s.replace(old,new))
M='lib/ads/ad-manager.ts'
# every proposal expires, and leaves a ledger row when made and when closed
sub(M, '''  const supabase = client ?? createServiceClient()

  const { data: campaigns } = await supabase
    .from("ad_campaigns")
    .select("id, campaign_name, daily_budget, status")''', '''  const supabase = client ?? createServiceClient()
  await settleAdLaunchRequests(supabase, brokerageId, undefined, now)

  const { data: campaigns } = await supabase
    .from("ad_campaigns")
    .select("id, campaign_name, daily_budget, status")''')
sub(M, '''      .in("status", ["proposed", "approved", "executing"])
      .maybeSingle()
    if (existing) continue
    const input''', '''      .in("status", ["proposed", "approved", "executing"])
      .maybeSingle()
    if (existing) continue
    // one that expired unanswered is not filed again for another period (nothing repeats every sweep)
    const { data: lapsed, error: lapsedErr } = await supabase.from("ad_manager_actions").select("action_input")
      .eq("brokerage_id", brokerageId).eq("action_type", actionType).contains("action_input", { campaign_id: d.campaignId }).eq("status", "skipped").limit(50)
    if (lapsedErr || (lapsed ?? []).some((r) => now.getTime() - Date.parse((r as { action_input?: { expired_at?: string } }).action_input?.expired_at ?? "") < AD_REQUEST_EXPIRY_DAYS * 86_400_000)) continue
    const input''')
sub(M, '''      rationale: d.reason, status: "proposed",
    })
    if (!error) proposed++''', '''      rationale: d.reason, status: "proposed", proposed_at: now.toISOString(),
    })
    if (!error) { proposed++; await adLoopLedger(supabase, brokerageId, "ads.proposal.create", d.campaignId, { type: actionType, why: d.reason }) }''')
# expiry for every ad proposal
sub(M, '''  let q = svc.from("ad_manager_actions").select("id, action_input, proposed_at, rationale").eq("brokerage_id", brokerageId).eq("action_type", "launch_ad_campaign").eq("status", "proposed")''', '''  let q = svc.from("ad_manager_actions").select("id, action_type, action_input, proposed_at").eq("brokerage_id", brokerageId).eq("status", "proposed")''')
sub(M, '''for (const r of (data ?? []) as Array<{ id: string; action_input: Record<string, unknown> | null; proposed_at: string | null }>) {''', '''for (const r of (data ?? []) as Array<{ id: string; action_type: string; action_input: Record<string, unknown> | null; proposed_at: string | null }>) {''')
sub(M, '''    if (cErr || !c) continue
    if (r.proposed_at && now.getTime() - Date.parse(r.proposed_at) > AD_REQUEST_EXPIRY_DAYS * 86_400_000) {''', '''    if (cErr || !c) continue
    const age = r.proposed_at ? now.getTime() - Date.parse(r.proposed_at) : 0
    if (age > AD_REQUEST_EXPIRY_DAYS * 86_400_000) {''')
sub(M, '''      const asker = (input.requested_by as string | undefined) ?? c.agent_user_id
      if (!upErr && asker)''', '''      const asker = (input.requested_by as string | undefined) ?? (input.release_user_id as string | undefined) ?? c.agent_user_id
      if (!upErr) await adLoopLedger(svc, brokerageId, "ads.proposal.expire", c.id, { type: r.action_type, kind: input.kind ?? null, action_id: r.id })
      if (!upErr && asker)''')
sub(M, '''    const to = await soleReleaser(svc, brokerageId, c)
    if (!to.ok || (to.userId''', '''    // unanswered for three days: the broker is told once (the next accountable seat)
    if (age > AD_ESCALATE_AFTER_MS && !input.escalated_at) {
      const { error: stampErr } = await svc.from("ad_manager_actions").update({ action_input: { ...input, escalated_at: now.toISOString() } }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", "proposed")
      if (!stampErr) { await escalateAd(svc, brokerageId, c.id, "An ad decision is still waiting", `"${c.campaign_name ?? "A campaign"}" has had a decision waiting for three days. It closes by itself after ${AD_REQUEST_EXPIRY_DAYS} days.`); input.escalated_at = now.toISOString() }
    }
    if (r.action_type !== "launch_ad_campaign") continue
    const to = await soleReleaser(svc, brokerageId, c)
    if (!to.ok || (to.userId''')
# claim-before-authority for the loop's own proposals
sub(M, '''  const input = (queued as { action_input?: { release_user_id?: string; waits_for?: string } | null } | null)?.action_input''', '''  const input = (queued as { action_input?: { release_user_id?: string; waits_for?: string; kind?: string; campaign_id?: string } | null } | null)?.action_input''')
sub(M, '''  const { data: claimed, error: actionClaimErr } = await svc.from("ad_manager_actions")''', '''  // A resume or a keyword change from the wrong seat is left waiting, not used up.
  if (input?.kind && q?.brokerage_id) {
    const { data: c, error } = await svc.from("ad_campaigns").select("platform, agent_user_id, team_id, targeting_config").eq("id", input.campaign_id ?? "").eq("brokerage_id", q.brokerage_id).maybeSingle()
    if (error || !c) return { status: "skipped", result: { reason: "the campaign could not be read" } }
    const authority = await adSpendAuthority(svc, q.brokerage_id, approverUserId, c)
    if (!authority.mayRelease) return { status: "skipped", result: { reason: authority.reason ?? `only ${authority.waitsFor} can approve this` } }
  }
  const { data: claimed, error: actionClaimErr } = await svc.from("ad_manager_actions")''')
# executors
sub(M, '''      // TRY AGAIN ON A CAMPAIGN THAT EXISTS''', '''      if (input.kind === "resume") return resumeAdCampaign(svc, brokerageId, campaignId, approverUserId, authority)
      // TRY AGAIN ON A CAMPAIGN THAT EXISTS''')
sub(M, '''    case "scale_ad_creative": {
      const requested''', '''    case "scale_ad_creative": {
      if (input.kind === "keywords") {
        if (!approverUserId) return { status: "skipped", result: { reason: "new keywords need a person's approval" } }
        return applyAdKeywords(svc, brokerageId, campaignId, (input.negatives as string[] | undefined) ?? [], (input.add as string[] | undefined) ?? [])
      }
      const requested''')
# launch stamps the start of spend
sub(M, '''launch_attempt: crypto.randomUUID(), ''', '''launch_attempt: crypto.randomUUID(), launched_at: new Date().toISOString(), ''')
s=open(M).read()
s+=r'''
// ── AFTER LAUNCH: WATCH AND STOP (wave 160 ads r6b — owner 2026-12-30; AUTONOMY-LOOP-RULES 1-10) ──────────────────────────────
// Tick: app/api/cron/ad-performance-sync (6-hourly). Stopping spend needs no person; anything that spends again is a proposal the
// releaser presses. AI held (platform / tenant halt, or ads_manager 'approval_required') → it observes, proposes and tells.

const AD_ESCALATE_AFTER_MS = 72 * 3_600_000
const AD_TICK_MS = 6 * 3_600_000
/** A campaign paused this many times is not offered Resume again. */
const AD_MAX_AUTO_PAUSES = 3

type AdSvc = ReturnType<typeof createServiceClient>
type WatchRow = { id: string; platform: string; status: string; campaign_name: string | null; daily_budget: number | null; lifetime_budget?: number | null; start_date?: string | null; agent_user_id: string | null; team_id: string | null; targeting_config: Record<string, any> | null }
export interface AdWatchDeps { checkUrl?: (url: string) => Promise<{ ok: true } | { ok: false; reason: string }> }

async function adLoopLedger(svc: AdSvc, brokerageId: string, action: string, campaignId: string, detail: Record<string, unknown>, key?: string): Promise<void> {
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  await ledgerSessionAction<{ success: boolean }>({ brokerageId, action, actor: { type: "system" }, subject: { type: "ad_campaign", id: campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "CAMPAIGN_STEP", systemSource: "ads_manager", detail, ...(key ? { idempotencyKey: key } : {}) }, async () => ({ success: true }), { client: svc as never })
}

async function escalateAd(svc: AdSvc, brokerageId: string, campaignId: string, title: string, body: string): Promise<void> {
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  const to = await resolveOrgRecipients(svc as never, brokerageId, { roles: ["broker", "broker_owner", "broker_admin", "admin"], soloFallback: true })
  if (to.length) await tellInApp(svc, brokerageId, to, campaignId, "ad_spend_approval_reminder", title, body)
}

/** Who pays and who releases: the one payer for their own or their team's account, else the brokerage's approvers. */
async function adLoopPeople(svc: AdSvc, brokerageId: string, c: WatchRow): Promise<{ releaser: string | null; waitsFor: "the agent" | "your team lead" | null; userIds: string[] }> {
  const to = await soleReleaser(svc, brokerageId, c)
  if (to.ok && to.userId) return { releaser: to.userId, waitsFor: to.waitsFor, userIds: [to.userId] }
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  return { releaser: null, waitsFor: null, userIds: await resolveOrgRecipients(svc as never, brokerageId, { roles: ["broker", "broker_owner", "broker_admin", "admin"], soloFallback: true }) }
}

/** Merge into the campaign's targeting_config as it is now. False = nothing was saved. */
async function patchAdConfig(svc: AdSvc, brokerageId: string, campaignId: string, patch: (tc: Record<string, any>) => Record<string, unknown>): Promise<boolean> {
  const { data, error } = await svc.from("ad_campaigns").select("targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !data) return false
  const tc = ((data as { targeting_config?: Record<string, any> | null }).targeting_config ?? {}) as Record<string, any>
  const { data: saved, error: e } = await svc.from("ad_campaigns").update({ targeting_config: { ...tc, ...patch(tc) } }).eq("id", campaignId).eq("brokerage_id", brokerageId).select("id")
  return !e && !!saved?.length
}

/** Tell once per campaign, per subject, per day. */
async function tellOnceADay(svc: AdSvc, brokerageId: string, c: WatchRow, userIds: string[], subject: string, now: Date, title: string, body: string): Promise<void> {
  const day = now.toISOString().slice(0, 10)
  if (c.targeting_config?.watch?.told?.[subject] === day || !userIds.length) return
  if (!(await patchAdConfig(svc, brokerageId, c.id, (tc) => ({ watch: { ...(tc.watch ?? {}), told: { ...(tc.watch?.told ?? {}), [subject]: day } } })))) return
  await tellInApp(svc, brokerageId, userIds, c.id, "ad_spend_approval_reminder", title, body)
}

/** Only public http(s) hosts are fetched: a tenant types the address. */
async function checkLandingUrl(url: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  let at = url
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(at)
    if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.(local|internal)$/i.test(u.hostname)) return { ok: false, reason: "the page address is not a public web address" }
    const res = await fetch(u, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8000) })
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { at = new URL(res.headers.get("location") as string, u).toString(); continue }
    return res.ok ? { ok: true } : { ok: false, reason: `the page answered ${res.status}` }
  }
  return { ok: false, reason: "the page redirects too many times" }
}

/** Is the ad's page up and its listing still on the market? 'unknown' = it could not be checked, which is never 'fine'. */
async function adPageState(svc: AdSvc, brokerageId: string, c: WatchRow, deps: AdWatchDeps): Promise<{ state: "ok" | "unknown" | "dead"; why: string }> {
  const listingId = c.targeting_config?.listing_id as string | undefined
  if (listingId) {
    const { data, error } = await svc.from("listings").select("status, deleted_at").eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { state: "unknown", why: "the listing could not be read" }
    const l = data as { status?: string; deleted_at?: string | null } | null
    if (!l || l.deleted_at || !["coming_soon", "active"].includes(String(l.status))) return { state: "dead", why: `the listing is ${l?.deleted_at || !l ? "gone" : String(l.status).replace(/_/g, " ")}` }
  }
  const { data: cr, error: crErr } = await svc.from("ad_creative_variations").select("destination_url").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).eq("approval_status", "approved").limit(1)
  if (crErr) return { state: "unknown", why: "the ad could not be read" }
  const url = (cr?.[0] as { destination_url?: string | null } | undefined)?.destination_url
  if (!url) return { state: "ok", why: "" }
  try {
    const r = await (deps.checkUrl ?? checkLandingUrl)(url)
    return r.ok ? { state: "ok", why: "" } : { state: "dead", why: r.reason }
  } catch (e) {
    return { state: "dead", why: `the page did not answer (${(e as Error).message})` }
  }
}

async function adProviderStatusNow(svc: AdSvc, brokerageId: string, c: WatchRow): Promise<{ ok: true; review: string | null } | { ok: false; reason: string }> {
  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const { adCredentialPlatform, adOwnerOfCampaign } = await import("./connection-status")
  const connector = getConnector(c.platform), external = c.targeting_config?.external_campaign_id
  if (!connector?.fetchStatus || !external) return { ok: false, reason: "no status readback" }
  const cred = await loadConnectorCredential(brokerageId, adCredentialPlatform(c.platform), svc, { ...adOwnerOfCampaign(c), pin: (c.targeting_config?.launch_account ?? null) as never })
  if (!cred) return { ok: false, reason: "the ad account is not connected" }
  const st = await connector.fetchStatus({ campaignExternalId: String(external), cred }).catch((e) => ({ ok: false as const, reason: (e as Error).message }))
  return st.ok ? { ok: true, review: st.review ?? (st.state === "disapproved" ? "disapproved" : null) } : st
}

/** ONE TICK for a brokerage's sent Meta / Google campaigns: disapproved, over the approved spend, or a dead page twice → paused. */
export async function watchLiveAdCampaigns(svc: AdSvc, brokerageId: string, now: Date = new Date(), deps: AdWatchDeps = {}): Promise<{ checked: number; paused: number; proposed: number; unchecked: number }> {
  const out = { checked: 0, paused: 0, proposed: 0, unchecked: 0 }
  await settleAdLaunchRequests(svc, brokerageId, undefined, now)
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, lifetime_budget, start_date, agent_user_id, team_id, targeting_config")
    .eq("brokerage_id", brokerageId).in("status", ["live", "launching", "paused"]).limit(500)
  if (error) { console.error("[ad-watch] campaigns could not be read:", error.message); return { ...out, unchecked: 1 } }
  const { resolveManagerAutonomy } = await import("@/lib/managers/autonomy-gate")
  const posture = await resolveManagerAutonomy(brokerageId, "ads_manager", svc as never)
  const bucket = Math.floor(now.getTime() / AD_TICK_MS)

  for (const c of (data ?? []) as WatchRow[]) {
    const tc = c.targeting_config ?? {}
    if (!["facebook", "instagram", "google"].includes(c.platform) || !tc.external_campaign_id) continue
    const name = `"${c.campaign_name ?? "A campaign"}"`
    const people = await adLoopPeople(svc, brokerageId, c)

    // PAUSED BY US: offer Resume once the cause is cleared; say so again to the broker when it stays stuck.
    if (c.status === "paused" && tc.auto_pause) {
      const fixed = tc.auto_pause.kind === "dead_page" ? (await adPageState(svc, brokerageId, c, deps)).state === "ok"
        : tc.auto_pause.kind === "disapproved" ? await adProviderStatusNow(svc, brokerageId, c).then((s) => s.ok && s.review !== "disapproved") : true
      if (fixed) out.proposed += await proposeAdResume(svc, brokerageId, c, people, now)
      else if (now.getTime() - Date.parse(tc.auto_pause.at) > AD_ESCALATE_AFTER_MS && !tc.auto_pause.escalated && await patchAdConfig(svc, brokerageId, c.id, (t) => ({ auto_pause: { ...t.auto_pause, escalated: true } }))) {
        await escalateAd(svc, brokerageId, c.id, "A paused ad is still not fixed", `${name} has been paused for three days: ${tc.auto_pause.why}.`)
      }
      continue
    }
    const awaiting = c.status === "paused" && tc.provider_activation === "awaiting"
    if (c.status === "paused" && !awaiting) continue
    out.checked++

    let cause: { kind: "disapproved" | "overspend" | "dead_page"; why: string } | null = null
    const ps = tc.provider_status as { state?: string | null; review?: string | null; read_error?: string; read_at?: string } | undefined
    const unreadable: string[] = []
    if (!ps?.read_at || ps.read_error || now.getTime() - Date.parse(ps.read_at) > 2 * AD_TICK_MS) unreadable.push("the ad platform's status")
    else if (ps.state === "disapproved" || ps.review === "disapproved") cause = { kind: "disapproved", why: "the ad platform disapproved the ad" }

    if (!cause && !awaiting) {
      const { data: perf, error: perfErr } = await svc.from("ad_performance").select("id, ad_campaign_id, spend, captured_at").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).order("captured_at", { ascending: false }).limit(20)
      const { newestAdReadingPerCampaign, AD_READING_STALE_AFTER_MS } = await import("@/lib/kernel/ads")
      const newest = perfErr ? null : newestAdReadingPerCampaign((perf ?? []) as Array<{ id: string; ad_campaign_id: string; captured_at: string | null; spend: number | null }>, { now, staleAfterMs: AD_READING_STALE_AFTER_MS })
      const reading = newest?.byCampaign.get(c.id)
      if (!newest || newest.stale.has(c.id)) unreadable.push("spend")
      else if (reading) {
        // spend since the last approval to run (launch, or a resume that accepted what was already spent), against the daily cap for those days
        const base = tc.watch?.spend_base as { spend: number; at: string } | undefined
        const since = Date.parse(base?.at ?? tc.launched_at ?? c.start_date ?? "")
        const days = Number.isFinite(since) ? Math.min(SPEND_WINDOW_DAYS, Math.max(1, Math.ceil((now.getTime() - since) / 86_400_000))) : SPEND_WINDOW_DAYS
        const spend = Math.max(0, Number(reading.spend ?? 0) - (base?.spend ?? 0))
        const total = Number(c.lifetime_budget ?? 0)
        if (detectBudgetOverrun({ campaignId: c.id, name: c.campaign_name, dailyBudget: Number(c.daily_budget ?? 0), spend }, days)) cause = { kind: "overspend", why: `it spent $${spend.toFixed(0)} in ${days} day${days === 1 ? "" : "s"} against $${Number(c.daily_budget).toFixed(0)}/day approved` }
        else if (total > 0 && Number(reading.spend ?? 0) > total) cause = { kind: "overspend", why: `it spent $${Number(reading.spend).toFixed(0)} of a $${total.toFixed(0)} total budget` }
      }
    }
    if (!cause) {
      const page = await adPageState(svc, brokerageId, c, deps)
      if (page.state === "unknown") unreadable.push(page.why)
      else if (page.state === "ok") { if (tc.watch?.page_fails) await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), page_fails: 0, page_bucket: null } })) }
      else {
        // one failure does not count; the second must be a later tick
        const fails = tc.watch?.page_bucket === bucket ? Number(tc.watch.page_fails) : Number(tc.watch?.page_fails ?? 0) + 1
        await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), page_fails: fails, page_bucket: bucket } }))
        if (fails >= 2) cause = { kind: "dead_page", why: page.why }
      }
    }
    if (unreadable.length) {
      out.unchecked++
      const n = tc.watch?.unread_bucket === bucket ? Number(tc.watch.unread) : Number(tc.watch?.unread ?? 0) + 1
      await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), unread: n, unread_bucket: bucket } }))
      await tellOnceADay(svc, brokerageId, c, people.userIds, "unchecked", now, "We could not check your ad", `${name}: ${unreadable.join(" and ")} could not be read, so we cannot say it is fine. Check it in the ad platform.`)
      if (n === 4) await escalateAd(svc, brokerageId, c.id, "An ad has not been checkable for a day", `${name}: ${unreadable.join(" and ")} could not be read for four checks in a row.`)
    } else if (tc.watch?.unread) await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), unread: 0 } }))

    if (cause) {
      if (posture === "approval_required") {
        const { data: open, error: openErr } = await svc.from("ad_manager_actions").select("id").eq("brokerage_id", brokerageId).eq("action_type", "pause_ad_campaign").contains("action_input", { campaign_id: c.id }).eq("status", "proposed").limit(1)
        if (openErr || open?.length) continue
        const { error: insErr } = await svc.from("ad_manager_actions").insert({ brokerage_id: brokerageId, action_type: "pause_ad_campaign", action_input: { campaign_id: c.id, cause: cause.kind }, rationale: `Pause ${name}: ${cause.why}. Automatic actions are held, so it is still running.`, status: "proposed", proposed_at: now.toISOString() })
        if (insErr) { console.error("[ad-watch] pause proposal not filed:", insErr.message); continue }
        out.proposed++
        await adLoopLedger(svc, brokerageId, "ads.proposal.create", c.id, { type: "pause_ad_campaign", cause: cause.kind, why: cause.why })
        await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "Your ad needs to be paused", `${name}: ${cause.why}. Automatic actions are off, so nothing was changed. Approve the pause.`)
        continue
      }
      const paused = await pauseAdCampaignAtProvider(brokerageId, c.id, svc)
      await adLoopLedger(svc, brokerageId, "ads.campaign.auto_pause", c.id, { cause: cause.kind, why: cause.why, outcome: paused.status, result: paused.result }, `ads.auto_pause:${c.id}:${bucket}`)
      if (paused.status !== "succeeded") {
        await tellOnceADay(svc, brokerageId, c, people.userIds, "pause_failed", now, "We could not pause your ad", `${name} may still be spending: ${cause.why}. Pause it in the ad platform now.`)
        await escalateAd(svc, brokerageId, c.id, "An ad could not be paused", `${name} may still be spending: ${cause.why}.`)
        continue
      }
      out.paused++
      await patchAdConfig(svc, brokerageId, c.id, (t) => ({ auto_pause: { kind: cause!.kind, why: cause!.why, at: now.toISOString() }, auto_pause_count: Number(t.auto_pause_count ?? 0) + 1, watch: { ...(t.watch ?? {}), page_fails: 0 } }))
      await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "We paused your ad", `${name} was paused because ${cause.why}. Nothing more is being spent. Once it is fixed we will ask you to resume it.`)
      continue
    }
    if (c.platform === "google" && c.status === "live" && !unreadable.length) out.proposed += await reviewAdSearchTerms(svc, brokerageId, c, people, posture, now)
  }
  return out
}

async function proposeAdResume(svc: AdSvc, brokerageId: string, c: WatchRow, people: Awaited<ReturnType<typeof adLoopPeople>>, now: Date): Promise<number> {
  if (Number(c.targeting_config?.auto_pause_count ?? 0) >= AD_MAX_AUTO_PAUSES) return 0
  const since = c.targeting_config?.auto_pause?.at as string
  const { data: prior, error } = await svc.from("ad_manager_actions").select("status, action_input").eq("brokerage_id", brokerageId).eq("action_type", "launch_ad_campaign").contains("action_input", { campaign_id: c.id, kind: "resume" }).limit(50)
  // one resume request per pause (an expired one is not filed again; a new pause asks again)
  if (error || (prior ?? []).some((r) => (r as { action_input?: { paused_at?: string } }).action_input?.paused_at === since)) return 0
  const { error: insErr } = await svc.from("ad_manager_actions").insert({
    brokerage_id: brokerageId, action_type: "launch_ad_campaign",
    action_input: { campaign_id: c.id, kind: "resume", cause: c.targeting_config?.auto_pause?.kind, paused_at: since, waits_for: people.waitsFor ?? "your broker", ...(people.releaser ? { release_user_id: people.releaser } : {}) },
    rationale: `Resume "${c.campaign_name ?? "a campaign"}" at $${Number(c.daily_budget ?? 0).toFixed(0)}/day. It was paused because ${c.targeting_config?.auto_pause?.why}. Approving starts the spend again.`, status: "proposed", proposed_at: now.toISOString(),
  })
  if (insErr) { console.error("[ad-watch] resume proposal not filed:", insErr.message); return 0 }
  await adLoopLedger(svc, brokerageId, "ads.proposal.create", c.id, { type: "resume", paused_at: since })
  await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "Your paused ad can be resumed", `"${c.campaign_name ?? "A campaign"}" is ready. It starts spending again only when you press Resume.`)
  return 1
}

/** THE RELEASER'S PRESS: the cause is checked again, then the publisher's own switch-on runs with all its spend checks. */
async function resumeAdCampaign(svc: AdSvc, brokerageId: string, campaignId: string, approverUserId: string, authority: AdSpendAuthority): Promise<AdActionResult> {
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, agent_user_id, team_id, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const c = data as WatchRow | null
  if (error || !c) return { status: "failed", result: { error: "the campaign could not be read" } }
  const tc = c.targeting_config ?? {}
  if (c.status !== "paused" || !tc.auto_pause) return { status: "skipped", result: { reason: "this campaign is not waiting to be resumed" } }
  if (tc.auto_pause.kind === "dead_page") {
    const page = await adPageState(svc, brokerageId, c, {})
    if (page.state !== "ok") return { status: "skipped", result: { reason: `not resumed: ${page.why}` } }
  }
  if (tc.auto_pause.kind === "disapproved") {
    const st = await adProviderStatusNow(svc, brokerageId, c)
    if (!st.ok || st.review === "disapproved") return { status: "skipped", result: { reason: st.ok ? "not resumed: the ad is still disapproved" : `not resumed: the ad's status could not be read (${st.reason})` } }
  }
  const { data: perf, error: perfErr } = await svc.from("ad_performance").select("spend, captured_at").eq("ad_campaign_id", campaignId).eq("brokerage_id", brokerageId).order("captured_at", { ascending: false }).limit(1)
  if (perfErr) return { status: "failed", result: { error: "spend could not be read, so it was not resumed" } }
  const spent = Number((perf?.[0] as { spend?: number } | undefined)?.spend ?? 0)
  const { data: due, error: dueErr } = await svc.from("ad_campaigns")
    .update({ targeting_config: { ...tc, auto_pause: null, watch: { spend_base: { spend: spent, at: new Date().toISOString() } }, provider_status: null, provider_pause_confirmed_at: null, provider_activation: "awaiting", activation_step: "due", launch_approved_by: approverUserId, launch_account: authority.account, payer: authority.payer } })
    .eq("id", campaignId).eq("brokerage_id", brokerageId).eq("status", "paused").select("id")
  if (dueErr || !due?.length) return { status: "failed", result: { error: dueErr?.message ?? "campaign not found" } }
  const { publishLaunchingCampaigns } = await import("@/lib/ads/launch-assembler")
  const run = await publishLaunchingCampaigns(brokerageId, svc, null, campaignId)
  await adLoopLedger(svc, brokerageId, "ads.campaign.resume", campaignId, { approved_by: approverUserId, published: run.published, failed: run.failed })
  return run.published === 1 && run.failed === 0
    ? { status: "succeeded", result: { campaign_id: campaignId, status: "switched_on" } }
    : { status: "failed", result: { error: "It could not be switched on. The reason is on the campaign." } }
}

const AD_UNWANTED_INTENT = /\b(rent|rental|rentals|lease|leasing|jobs?|careers?|salary|hiring|license|exam|course|school of real estate)\b/i

/** SEARCH TERMS, once a day: wasted or wrong-intent searches become negatives, converting ones become keywords. */
async function reviewAdSearchTerms(svc: AdSvc, brokerageId: string, c: WatchRow, people: Awaited<ReturnType<typeof adLoopPeople>>, posture: string | null, now: Date): Promise<number> {
  const day = now.toISOString().slice(0, 10)
  const tc = c.targeting_config ?? {}
  if (tc.watch?.terms_day === day || !tc.ad_plan) return 0
  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const { adOwnerOfCampaign } = await import("./connection-status")
  const connector = getConnector(c.platform)
  if (!connector?.searchTerms) return 0
  const cred = await loadConnectorCredential(brokerageId, "google", svc, { ...adOwnerOfCampaign(c), pin: (tc.launch_account ?? null) as never })
  const read = cred ? await connector.searchTerms({ campaignExternalId: String(tc.external_campaign_id), cred }).catch((e) => ({ ok: false as const, reason: (e as Error).message })) : { ok: false as const, reason: "the ad account is not connected" }
  if (!read.ok) { await tellOnceADay(svc, brokerageId, c, people.userIds, "terms", now, "We could not read your search terms", `"${c.campaign_name ?? "A campaign"}": ${read.reason}. Nothing was changed.`); return 0 }
  const { screenAdSearchTerms } = await import("./ad-plan")
  const screened = await screenAdSearchTerms(svc as never, brokerageId, c.id, read.rows.map((r) => r.term))
  if (!screened.ok) return 0
  const seen = new Set<string>([...(tc.watch?.terms_seen ?? []), ...screened.negatives])
  const negatives: string[] = [], risky: string[] = [], add: string[] = []
  for (const row of read.rows) {
    const term = row.term.toLowerCase().trim()
    if (!term || seen.has(term)) continue
    const why = screened.refusals[row.term] ?? null
    if (why?.startsWith("Fair housing")) risky.push(term)
    else if (AD_UNWANTED_INTENT.test(term) || (row.conversions === 0 && row.clicks >= 10 && row.costUsd >= 20)) negatives.push(term)
    else if (row.conversions >= 1 && !why && !screened.keywords.includes(term)) add.push(term)
  }
  await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), terms_day: day, terms_seen: [...seen, ...negatives, ...risky, ...add].slice(-200) } }))
  // A negative only removes spend, so a tenant that set the Ads Manager to 'autonomous' has plain ones applied. A search that
  // names who someone is (fair housing) is never excluded by the machine: a person decides.
  let ask = negatives.slice(0, 20)
  if (ask.length && posture === "autonomous") {
    const done = await applyAdKeywords(svc, brokerageId, c.id, ask, [])
    if (done.status === "succeeded") { await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "We stopped paying for some searches", `"${c.campaign_name ?? "A campaign"}" no longer shows for: ${ask.join(", ")}.`); ask = [] }
  }
  const skip = [...ask, ...risky.slice(0, 20)], more = add.slice(0, 20)
  if (!skip.length && !more.length) return 0
  const { data: open, error: openErr } = await svc.from("ad_manager_actions").select("id").eq("brokerage_id", brokerageId).eq("action_type", "scale_ad_creative").contains("action_input", { campaign_id: c.id, kind: "keywords" }).eq("status", "proposed").limit(1)
  if (openErr || open?.length) return 0
  const rationale = [more.length ? `Bid on searches that brought leads: ${more.join(", ")}.` : "", skip.length ? `Stop showing for: ${skip.join(", ")}.` : "", risky.length ? "Some of these name who a person is; excluding them is your decision under fair housing." : ""].filter(Boolean).join(" ")
  const { error: insErr } = await svc.from("ad_manager_actions").insert({ brokerage_id: brokerageId, action_type: "scale_ad_creative", action_input: { campaign_id: c.id, kind: "keywords", negatives: skip, add: more, waits_for: people.waitsFor ?? "your broker", ...(people.releaser ? { release_user_id: people.releaser } : {}) }, rationale, status: "proposed", proposed_at: now.toISOString() })
  if (insErr) { console.error("[ad-watch] keyword proposal not filed:", insErr.message); return 0 }
  await adLoopLedger(svc, brokerageId, "ads.proposal.create", c.id, { type: "keywords", negatives: skip.length, add: more.length })
  await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "Keyword changes are waiting for you", `"${c.campaign_name ?? "A campaign"}": ${rationale}`)
  return 1
}

async function applyAdKeywords(svc: AdSvc, brokerageId: string, campaignId: string, negatives: string[], add: string[]): Promise<AdActionResult> {
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, agent_user_id, team_id, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const c = data as WatchRow | null
  if (error || !c?.targeting_config?.external_campaign_id) return { status: "failed", result: { error: "the campaign could not be read" } }
  if (add.length) {
    const { screenAdSearchTerms } = await import("./ad-plan")
    const screened = await screenAdSearchTerms(svc as never, brokerageId, campaignId, add)
    if (!screened.ok) return { status: "failed", result: { error: screened.error } }
    const bad = add.find((t) => screened.refusals[t])
    if (bad) return { status: "skipped", result: { reason: screened.refusals[bad] as string } }
  }
  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const { adOwnerOfCampaign } = await import("./connection-status")
  const connector = getConnector(c.platform)
  const cred = connector?.changeKeywords ? await loadConnectorCredential(brokerageId, "google", svc, { ...adOwnerOfCampaign(c), pin: (c.targeting_config.launch_account ?? null) as never }) : null
  if (!connector?.changeKeywords || !cred) return { status: "failed", result: { error: "the ad account is not connected" } }
  const done = await connector.changeKeywords({ campaignExternalId: String(c.targeting_config.external_campaign_id), cred, negatives, add }).catch((e) => ({ ok: false as const, reason: (e as Error).message }))
  await adLoopLedger(svc, brokerageId, "ads.campaign.keywords", campaignId, { negatives, add, ok: done.ok })
  if (!done.ok) return { status: "failed", result: { error: done.reason } }
  await patchAdConfig(svc, brokerageId, campaignId, (t) => ({ keyword_changes: [...(t.keyword_changes ?? []), { at: new Date().toISOString(), negatives, add }].slice(-20) }))
  return { status: "succeeded", result: { campaign_id: campaignId, negatives, added: add } }
}

/** THE PAYER'S WEEK, once per payer per ISO week: spend against cap, leads, cost per lead, what was changed or is waiting. */
export async function sendWeeklyAdSummaries(
  svc: AdSvc, brokerageId: string, now: Date = new Date(),
  deps: { email?: (a: { brokerageId: string; to: string; subject: string; text: string }) => Promise<{ success: boolean; error?: string }> } = {},
): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 }
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, agent_user_id, team_id, targeting_config").eq("brokerage_id", brokerageId).in("status", ["live", "launching", "paused"]).limit(500)
  if (error) return { ...out, failed: 1 }
  const sentCampaigns = ((data ?? []) as WatchRow[]).filter((c) => c.targeting_config?.external_campaign_id)
  if (!sentCampaigns.length) return out
  const byPayer = new Map<string, WatchRow[]>()
  for (const c of sentCampaigns) for (const u of (await adLoopPeople(svc, brokerageId, c)).userIds) byPayer.set(u, [...(byPayer.get(u) ?? []), c])
  const { isoWeekOf } = await import("@/lib/format/dates")
  const subject = `Your ads this week (${isoWeekOf(now)})`
  for (const [userId, campaigns] of byPayer) {
    const { data: prior, error: priorErr } = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("user_id", userId).eq("type", "ad_weekly_summary").eq("title", subject).limit(1)
    if (priorErr || prior?.length) continue
    const lines: string[] = []
    for (const c of campaigns) {
      const { data: perf, error: perfErr } = await svc.from("ad_performance").select("spend, leads, captured_at").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).order("captured_at", { ascending: false }).limit(1)
      const p = perf?.[0] as { spend?: number; leads?: number } | undefined
      const { data: acts, error: actErr } = await svc.from("ad_manager_actions").select("status, rationale, proposed_at").eq("brokerage_id", brokerageId).contains("action_input", { campaign_id: c.id }).limit(50)
      const waiting = (acts ?? []).filter((a) => (a as { status: string }).status === "proposed").map((a) => (a as { rationale: string }).rationale)
      const changed = [
        ...(c.targeting_config?.auto_pause ? [`Paused by us: ${c.targeting_config.auto_pause.why}.`] : []),
        ...((c.targeting_config?.keyword_changes ?? []) as Array<{ at: string; negatives: string[]; add: string[] }>).filter((k) => now.getTime() - Date.parse(k.at) < 7 * 86_400_000).map((k) => `Keywords changed: ${[...k.add.map((t) => `added ${t}`), ...k.negatives.map((t) => `stopped ${t}`)].join(", ")}.`),
      ]
      const money = perfErr || !p ? "spend and leads could not be read" : `$${Number(p.spend ?? 0).toFixed(0)} spent in the last 30 days against a cap of $${Number(c.daily_budget ?? 0).toFixed(0)}/day; ${Number(p.leads ?? 0)} lead${Number(p.leads ?? 0) === 1 ? "" : "s"}; ${Number(p.leads ?? 0) > 0 ? `$${(Number(p.spend ?? 0) / Number(p.leads)).toFixed(0)} per lead` : "no cost per lead yet"}`
      lines.push(`${c.campaign_name ?? "A campaign"}: ${money}.${changed.length ? ` ${changed.join(" ")}` : ""}${actErr ? " Waiting decisions could not be read." : waiting.length ? ` Waiting for you: ${waiting.join(" ")}` : ""}`)
    }
    const text = lines.join("\n")
    const failed = await tellInApp(svc, brokerageId, [userId], campaigns[0].id, "ad_weekly_summary", subject, text)
    if (failed) { out.failed++; continue }
    const { data: user, error: userErr } = await svc.from("users").select("email").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
    const to = (user as { email?: string | null } | null)?.email
    const email = deps.email ?? (async (a) => (await import("@/lib/providers/dispatch")).dispatchEmail({ brokerageId: a.brokerageId, to: a.to, subject: a.subject, text: a.text, html: a.text.split("\n").map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join(""), channelPurpose: "transactional", systemSource: "ads_weekly_summary" }))
    const mailed = userErr || !to ? { success: false, error: "no email address" } : await email({ brokerageId, to, subject, text }).catch((e) => ({ success: false, error: (e as Error).message }))
    await adLoopLedger(svc, brokerageId, "ads.summary.weekly", campaigns[0].id, { user_id: userId, campaigns: campaigns.length, emailed: mailed.success, error: mailed.success ? null : mailed.error })
    out.sent++
    if (!mailed.success) out.failed++
  }
  return out
}
'''
open(M,'w').write(s)

P='lib/ads/ad-plan.ts'
s=open(P).read()
s=s.replace('/** PROPOSE (and Refresh).', '''/** THE PLAN'S OWN CHECKS ON SEARCHES PEOPLE TYPED (search-terms report): fair housing, other companies, unrecorded features. */
export async function screenAdSearchTerms(db: Db, brokerageId: string, campaignId: string, terms: string[]): Promise<{ ok: true; refusals: Record<string, string | null>; keywords: string[]; negatives: string[] } | { ok: false; error: string }> {
  const read = await readCampaign(db, brokerageId, campaignId)
  if (!read.ok) return read
  const plan = storedPlan(read.campaign)
  if (!plan) return { ok: false, error: "There is no approved keyword plan." }
  const loaded = await loadAdPlanFacts(db, { brokerageId, userId: read.campaign.agent_user_id ?? "" } as AdPlanActor, read.campaign)
  if (!loaded.ok) return loaded
  const { screenGoogleSearchTerm, googlePlanTerms } = await import("./connectors/ad-payload")
  return { ok: true, refusals: Object.fromEntries(terms.map((t) => [t, screenGoogleSearchTerm(plan, loaded.facts, t)])), ...googlePlanTerms(plan) }
}

/** PROPOSE (and Refresh).''',1)
open(P,'w').write(s)

Q='lib/ads/connectors/ad-payload.ts'
sub(Q, '''/** Why an ad line may not run, or null.''', '''/** A search a person typed, held to what the plan is held to (the search-terms loop). */
export function screenGoogleSearchTerm(plan: { channel: unknown }, f: AdPlanFacts, term: string): string | null {
  const c = plan.channel as GoogleSearchChannel
  const why = googleKeywordRefusal(term, { negatives: c.negatives, address: c.address, facts: c.exact })
  if (why) return why
  const absent = unrecordedFeature(term, f)
  if (absent) return `The listing records do not show "${absent}".`
  const other = (c.rivals ?? []).find((n) => n.trim() && has(term, n))
  return other ? `We never bid on another company's name (${other}).` : null
}
export const googlePlanTerms = (plan: { channel: unknown }) => {
  const c = plan.channel as GoogleSearchChannel
  return { keywords: c.keywords.map((k) => k.text), negatives: c.negatives }
}

/** Why an ad line may not run, or null.''')

T='lib/ads/connectors/types.ts'
sub(T, '''  pauseCampaign?(args: ProviderStatusQuery): Promise<{ ok: true } | { ok: false; reason: string }>''', '''  pauseCampaign?(args: ProviderStatusQuery): Promise<{ ok: true } | { ok: false; reason: string }>
  /** Optional (wave 160 r6b): what people actually typed, last 30 days. A read. */
  searchTerms?(args: ProviderStatusQuery): Promise<{ ok: true; rows: Array<{ term: string; clicks: number; costUsd: number; conversions: number }> } | { ok: false; reason: string }>
  /** Optional (wave 160 r6b): add campaign negatives and exact keywords. Removes and pauses nothing. */
  changeKeywords?(args: ProviderStatusQuery & { negatives: string[]; add: string[] }): Promise<{ ok: true } | { ok: false; reason: string }>''')

G='lib/ads/connectors/google.ts'
sub(G, '''      const review = on.length ? approval(on[0]).toLowerCase() || null : null''', '''      // the review is reported for a paused ad too, so a fixed disapproval can be seen (the watch loop)
      const review = approval(on[0] ?? rows[0]).toLowerCase() || null''')
sub(G, '''  // WAVE 160 (lane F5): switch on what publishCampaign created PAUSED''', '''  // Search terms report (https://developers.google.com/google-ads/api/fields/latest/search_term_view). SIMULATED only so far.
  async searchTerms(args: ProviderStatusQuery) {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false as const, reason: "google credential not connected" }
    if (!/^\\d+$/.test(args.campaignExternalId)) return { ok: false as const, reason: "not a Google campaign id" }
    const res = await adsPost(cred, `/customers/${String(cred.accountId).replace(/-/g, "")}/googleAds:searchStream`, { query: `SELECT search_term_view.search_term, metrics.clicks, metrics.cost_micros, metrics.conversions FROM search_term_view WHERE campaign.id = ${args.campaignExternalId} AND segments.date DURING LAST_30_DAYS` })
    const json: any = await res.json().catch(() => null)
    if (!res.ok || !json) return { ok: false as const, reason: json?.error?.message ?? `search terms read failed (${res.status})` }
    const rows: any[] = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])
    return { ok: true as const, rows: rows.map((r) => ({ term: String(r?.searchTermView?.searchTerm ?? ""), clicks: Number(r?.metrics?.clicks ?? 0), costUsd: Number(r?.metrics?.costMicros ?? 0) / 1_000_000, conversions: Number(r?.metrics?.conversions ?? 0) })).filter((r) => r.term) }
  },

  async changeKeywords(args: ProviderStatusQuery & { negatives: string[]; add: string[] }) {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false as const, reason: "google credential not connected" }
    if (!/^\\d+$/.test(args.campaignExternalId)) return { ok: false as const, reason: "not a Google campaign id" }
    const customer = `/customers/${String(cred.accountId).replace(/-/g, "")}`
    let adGroup: string | undefined
    if (args.add.length) {
      const read = await adsPost(cred, `${customer}/googleAds:searchStream`, { query: `SELECT ad_group.resource_name FROM ad_group WHERE campaign.id = ${args.campaignExternalId}` })
      const json: any = await read.json().catch(() => null)
      adGroup = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])[0]?.adGroup?.resourceName
      if (!read.ok || !adGroup) return { ok: false as const, reason: "Google returned no ad group, so nothing was changed" }
    }
    const res = await adsPost(cred, `${customer}/googleAds:mutate`, { mutateOperations: [
      ...args.negatives.map((text) => ({ campaignCriterionOperation: { create: { campaign: `${customer.slice(1)}/campaigns/${args.campaignExternalId}`, negative: true, keyword: { text, matchType: "PHRASE" } } } })),
      ...args.add.map((text) => ({ adGroupCriterionOperation: { create: { adGroup, status: "ENABLED", keyword: { text, matchType: "EXACT" } } } })),
    ] })
    const out: any = await res.json().catch(() => null)
    return res.ok ? { ok: true as const } : { ok: false as const, reason: out?.error?.message ?? `keyword change failed (${res.status})` }
  },

  // WAVE 160 (lane F5): switch on what publishCampaign created PAUSED''')

R='app/api/cron/ad-performance-sync/route.ts'
sub(R, '''      historyRecorded += res.historyRecorded; fatigued += res.fatigued
    }''', '''      historyRecorded += res.historyRecorded; fatigued += res.fatigued
      // watch-and-stop after launch, then the payer's weekly summary (wave 160 r6b); one tenant's failure never stops the next
      try {
        const w = await watchLiveAdCampaigns(svc, bid)
        paused += w.paused; unchecked += w.unchecked
        summaries += (await sendWeeklyAdSummaries(svc, bid)).sent
      } catch (e) { console.error("[ad-performance-sync] watch failed for", bid, (e as Error).message); unchecked++ }
    }''')
sub(R, '''    let campaigns = 0,''', '''    let paused = 0, unchecked = 0, summaries = 0
    let campaigns = 0,''')
sub(R, '''history_recorded: historyRecorded, fatigued })''', '''history_recorded: historyRecorded, fatigued, paused, unchecked, summaries })''')
sub(R, '''import { ingestAdPerformance } from "@/lib/ads/ad-performance-ingest"''', '''import { ingestAdPerformance } from "@/lib/ads/ad-performance-ingest"
import { watchLiveAdCampaigns, sendWeeklyAdSummaries } from "@/lib/ads/ad-manager"''')

K='lib/kernel/manager-registry.ts'
s=open(K).read()
i=s.index('  ad_connector: { manager: "ads_manager"')
j=s.index('" },', i)
s=s[:j]+" WAVE 160 r6b — AFTER-LAUNCH LOOP (status: built, SIMULATED only; proof scripts/wave160-ads-loop-guard.ts, test:wave160-ads-loop): the 6-hourly ad-performance-sync tick runs lib/ads/ad-manager.ts watchLiveAdCampaigns (auto-pause on disapproval, spend over the approved cap, or a dead page twice; resume only on the releaser's press; unreadable reads escalate), the Google search-terms proposals and sendWeeklyAdSummaries. Open: no live Google/Meta run; Meta has no search-terms read; a paused Meta ad's disapproval cannot be re-read."+s[j:]
open(K,'w').write(s)

C='app/dashboard/admin/command-center/command-center-client.tsx'
sub(C, '''<Badge className="bg-rose-100 text-rose-800">{label[actionType] ?? actionType}</Badge>''', '''<Badge className="bg-rose-100 text-rose-800">{input.kind === "resume" ? "Resume paused ad" : input.kind === "keywords" ? "Change keywords" : label[actionType] ?? actionType}</Badge>''')

A='app/dashboard/campaigns/ads/ads-campaign-actions.ts'
s=open(A).read()
s+='''
/** What the watch loop is waiting on a person for, on one campaign of the session's brokerage. */
export async function adLoopItemsAction(campaignId: string): Promise<{ pausedWhy: string | null; open: Array<{ id: string; kind: "resume" | "keywords"; text: string }>; error?: string }> {
  const none = { pausedWhy: null, open: [] }
  const who = await adLoopSeat()
  if (!who) return { ...none, error: "Not signed in" }
  const { data: c, error } = await who.svc.from("ad_campaigns").select("targeting_config").eq("id", campaignId).eq("brokerage_id", who.brokerageId).maybeSingle()
  const { data: rows, error: rowsErr } = await who.svc.from("ad_manager_actions").select("id, action_input, rationale").eq("brokerage_id", who.brokerageId).contains("action_input", { campaign_id: campaignId }).eq("status", "proposed").limit(20)
  if (error || rowsErr) return { ...none, error: "Could not check what is waiting on this ad." }
  return {
    pausedWhy: (c as { targeting_config?: { auto_pause?: { why?: string } | null } } | null)?.targeting_config?.auto_pause?.why ?? null,
    open: ((rows ?? []) as Array<{ id: string; action_input?: { kind?: string } | null; rationale: string }>).flatMap((r) => r.action_input?.kind === "resume" || r.action_input?.kind === "keywords" ? [{ id: r.id, kind: r.action_input.kind, text: r.rationale }] : []),
  }
}

/** The releaser's one press. Who may is decided inside executeAdManagerAction from the ad account that pays. */
export async function approveAdLoopItemAction(actionId: string): Promise<{ success: boolean; error?: string }> {
  const who = await adLoopSeat()
  if (!who) return { success: false, error: "Not signed in" }
  const { data, error } = await who.svc.from("ad_manager_actions").select("action_input").eq("id", actionId).eq("brokerage_id", who.brokerageId).maybeSingle()
  const kind = (data as { action_input?: { kind?: string } } | null)?.action_input?.kind
  if (error || (kind !== "resume" && kind !== "keywords")) return { success: false, error: "That request is not waiting any more." }
  const { executeAdManagerAction } = await import("@/lib/ads/ad-manager")
  const out = await executeAdManagerAction(actionId, who.userId)
  const r = out.result as { reason?: string; error?: string }
  return out.status === "succeeded" ? { success: true } : { success: false, error: r.reason ?? r.error ?? "It was not done." }
}
'''
open(A,'w').write(s)
PYEOF
python3 /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/loop.py && sed -n 1,75p app/dashboard/campaigns/ads/ads-campaign-actions.ts; grep -n "chooseAdPayerAction" -B4 -A12 app/dashboard/campaigns/ads/ads-campaign-actions.ts | head -30