cd /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/ads; cat > /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/guardx.py <<'PYEOF'
M='lib/ads/ad-manager.ts'
s=open(M).read()
s=s.replace('export interface AdWatchDeps { checkUrl?: (url: string) => Promise<{ ok: true } | { ok: false; reason: string }> }\n','')
s=s.replace('async function adPageState(svc: AdSvc, brokerageId: string, c: WatchRow, deps: AdWatchDeps)','async function adPageState(svc: AdSvc, brokerageId: string, c: WatchRow)')
s=s.replace('const r = await (deps.checkUrl ?? checkLandingUrl)(url)','const r = await checkLandingUrl(url)')
s=s.replace('now: Date = new Date(), deps: AdWatchDeps = {}): Promise<{ checked','now: Date = new Date()): Promise<{ checked')
s=s.replace('adPageState(svc, brokerageId, c, deps)','adPageState(svc, brokerageId, c)').replace('adPageState(svc, brokerageId, c, {})','adPageState(svc, brokerageId, c)')
open(M,'w').write(s)
K='lib/kernel/manager-registry.ts'
s=open(K).read().replace('proof scripts/wave160-ads-loop-guard.ts, test:wave160-ads-loop','proof test:wave160-f5 section x');open(K,'w').write(s)

F='scripts/wave160-f5-guard.ts'
s=open(F).read()
x=r'''// ── x: after launch, watch and stop (owner 2026-12-30, AUTONOMY-LOOP-RULES) ──
async function x() {
  console.log("\n[x] after launch: paused when it goes wrong, resumed only on a press, every proposal expires (SIMULATED)")
  const M = await load("lib/ads/ad-manager.ts")
  const A = await load("lib/managers/autonomy-gate.ts")
  const { ingestAdPerformance } = await load("lib/ads/ad-performance-ingest.ts")
  const realFetch = globalThis.fetch
  let pageStatus = 200
  globalThis.fetch = (async () => new Response("", { status: pageStatus })) as never
  const terms = [{ t: "houses for rent destin", clicks: 4, cost: 9, conv: 0 }, { t: "homes near destin harbor", clicks: 6, cost: 12, conv: 2 }, { t: "christian neighborhood homes", clicks: 2, cost: 3, conv: 0 }]
  const gateway = async (c: Call) => c.path.endsWith("searchStream") && c.body.query.includes("search_term_view")
    ? { ok: true, status: 200, data: [{ results: terms.map((r) => ({ searchTermView: { searchTerm: r.t }, metrics: { clicks: r.clicks, costMicros: r.cost * 1e6, conversions: r.conv } })) }] }
    : c.path.endsWith("searchStream") && c.body.query.includes("FROM ad_group WHERE") ? { ok: true, status: 200, data: [{ results: [{ adGroup: { resourceName: "customers/1234567890/adGroups/3" } }] }] } : googleGateway(c)
  const H = 3_600_000, later = (h: number) => new Date(Date.now() + h * H)
  const live = async () => {
    const svc = adWorld("google", { objective: "leads" })
    svc.tables.users.push(...PEOPLE.map((p) => ({ ...p })))
    for (const t of ["notifications", "feature_access_overrides", "managed_agents", "listings", "platform_credentials", "teams", "agents"]) svc.tables[t] ??= []
    G.__F5.gateway = gateway; A.__clearAutonomyCache()
    await quiet(door); await runPublisher(svc)
    await quiet(() => ingestAdPerformance("brk1", svc))
    G.__F5.calls = []
    return svc
  }
  const tick = (svc: MemClient, at = later(0)) => quiet<any>(() => M.watchLiveAdCampaigns(svc, "brk1", at))
  const ingest = (svc: MemClient) => quiet(() => ingestAdPerformance("brk1", svc))
  const told = (svc: MemClient, re: RegExp) => svc.tables.notifications.filter((n) => re.test(n.title))
  const acts = (svc: MemClient, f: (r: Row) => boolean = () => true) => svc.tables.ad_manager_actions.filter((r) => r.status === "proposed" && f(r))
  const resume = (svc: MemClient) => acts(svc, (r) => r.action_input?.kind === "resume")
  const ledger = (svc: MemClient, action: string) => svc.tables.agent_action_ledger.filter((r) => JSON.stringify(r).includes(`"${action}"`))
  const press = (id: string, who: string) => { as(who); return quiet<any>(() => M.executeAdManagerAction(id, who)) }
  const pauses = () => calls().filter((c) => c.body?.mutateOperations?.[0]?.campaignOperation?.update?.status === "PAUSED").length
  const spent = (svc: MemClient, spend: number) => svc.tables.ad_performance.push({ id: `p${spend}`, brokerage_id: "brk1", ad_campaign_id: "c1", spend, leads: 0, captured_at: later(0.01).toISOString() })
  try {
    // the journey: launch → disapproval → paused → told → fixed → resume proposal → approved → live
    let svc = await live()
    check("journey: launched and live", camp(svc).status === "live" && !!camp(svc).targeting_config.launched_at, camp(svc))
    let r = await tick(svc)
    check("positive control: a healthy ad is left running", r.paused === 0 && camp(svc).status === "live" && pauses() === 0 && told(svc, /paused|could not/i).length === 0, { r, n: svc.tables.notifications })
    google.approval = "DISAPPROVED"; await ingest(svc); G.__F5.calls = []
    r = await tick(svc)
    check("disapproved → paused at Google and read back", r.paused === 1 && camp(svc).status === "paused" && pauses() === 1 && !!camp(svc).targeting_config.provider_pause_confirmed_at && camp(svc).targeting_config.auto_pause?.kind === "disapproved", { r, c: camp(svc) })
    check("the payer is told why, with a ledger row", told(svc, /We paused your ad/).length > 0 && told(svc, /We paused your ad/).every((n) => /disapproved/.test(n.body)) && ledger(svc, "ads.campaign.auto_pause").length > 0, svc.tables.notifications)
    r = await tick(svc)
    check("adverse: still disapproved on the next tick → no second pause, no resume offered", pauses() === 1 && resume(svc).length === 0 && told(svc, /We paused your ad/).length === new Set(told(svc, /We paused your ad/).map((n) => n.user_id)).size, resume(svc))
    google.approval = "APPROVED"; await tick(svc); await tick(svc)
    check("fixed → ONE resume proposal after two ticks, nothing resumed by itself", resume(svc).length === 1 && camp(svc).status === "paused" && ledger(svc, "ads.proposal.create").length > 0, resume(svc))
    const id = String(resume(svc)[0].id)
    let out = await press(id, "ag-seat")
    check("adverse: the wrong seat cannot resume, and the request stays waiting", out.status === "skipped" && camp(svc).status === "paused" && resume(svc).length === 1, out)
    out = await press(id, "u1")
    check("the releaser's press resumes it: live on Google's readback", out.status === "succeeded" && camp(svc).status === "live" && !camp(svc).targeting_config.auto_pause, { out, c: camp(svc) })

    // overspend
    svc = await live(); spent(svc, 20); r = await tick(svc)
    check("control: spend within the approved $25/day is not paused", r.paused === 0 && camp(svc).status === "live", r)
    svc = await live(); spent(svc, 200); r = await tick(svc)
    check("overspend → paused with the figures", r.paused === 1 && /\$200 in 1 day against \$25\/day/.test(camp(svc).targeting_config.auto_pause?.why ?? ""), camp(svc).targeting_config.auto_pause)
    await tick(svc)
    out = await press(String(resume(svc)[0]?.id), "u1"); r = await tick(svc)
    check("resumed after overspend: what was already spent does not pause it again", out.status === "succeeded" && camp(svc).status === "live" && r.paused === 0, { out, r })

    // dead page
    svc = await live(); pageStatus = 404; r = await tick(svc)
    const same = await tick(svc)
    check("one failed page check does not pause, and a duplicate tick is still one failure", r.paused === 0 && same.paused === 0 && camp(svc).status === "live", { r, same })
    r = await tick(svc, later(7))
    check("the second failure on a later tick pauses it", r.paused === 1 && camp(svc).targeting_config.auto_pause?.kind === "dead_page", camp(svc))
    await tick(svc, later(7))
    check("page still down → no resume offered", resume(svc).length === 0, resume(svc))
    pageStatus = 200; await tick(svc, later(7))
    check("page back → resume offered", resume(svc).length === 1, resume(svc))
    pageStatus = 404; out = await press(String(resume(svc)[0].id), "u1")
    check("adverse: page down again at the press → refused", out.status === "skipped" && camp(svc).status === "paused", out)
    pageStatus = 200
    svc = await live(); svc.tables.ad_campaigns[0].targeting_config.listing_id = "l1"; svc.tables.listings.push({ id: "l1", brokerage_id: "brk1", status: "sold", deleted_at: null })
    await tick(svc); r = await tick(svc, later(7))
    check("a sold listing counts as a dead page", r.paused === 1 && /listing is sold/.test(camp(svc).targeting_config.auto_pause?.why ?? ""), camp(svc).targeting_config.auto_pause)

    // unreadable
    svc = await live(); camp(svc).targeting_config.provider_status = { state: null, read_error: "Google is unavailable", read_at: new Date().toISOString() }
    r = await tick(svc); await tick(svc)
    check("unreadable status → 'could not check', told once a day, never treated as fine", r.unchecked === 1 && r.paused === 0 && told(svc, /could not check/i).length === new Set(told(svc, /could not check/i).map((n) => n.user_id)).size && told(svc, /could not check/i).length > 0, { r, n: svc.tables.notifications })
    svc = await live(); google.pauseIgnored = true; spent(svc, 200); r = await tick(svc)
    check("a pause the platform did not take is said, never called paused", r.paused === 0 && camp(svc).status === "live" && told(svc, /could not pause/i).length > 0, camp(svc))
    google.pauseIgnored = false

    // AI held
    svc = await live(); svc.tables.feature_access_overrides.push({ id: "o1", brokerage_id: "brk1", feature_key: "autonomy", override_type: "disable", user_id: null, team_id: null }); A.__clearAutonomyCache(); spent(svc, 200)
    r = await tick(svc); await tick(svc)
    check("AI held: it observes and tells, executes nothing, one pause proposal", r.paused === 0 && pauses() === 0 && camp(svc).status === "live" && acts(svc, (a) => a.action_type === "pause_ad_campaign").length === 1 && told(svc, /needs to be paused/).length > 0, { r, a: svc.tables.ad_manager_actions })

    // expiry
    svc = await live(); spent(svc, 200); await tick(svc); await tick(svc)
    resume(svc)[0].proposed_at = new Date(Date.now() - 15 * 86_400_000).toISOString()
    const stale = String(resume(svc)[0].id); await tick(svc); await tick(svc)
    out = await press(stale, "u1")
    check("an expired resume request: closed, ledgered, told, not filed again, and cannot be pressed", out.status === "skipped" && resume(svc).length === 0 && ledger(svc, "ads.proposal.expire").length > 0 && told(svc, /request expired/).length > 0 && camp(svc).status === "paused", { out, a: svc.tables.ad_manager_actions })
    svc = await live(); spent(svc, 150)
    await quiet(() => M.proposeAdOptimizations("brk1", svc, later(0.02)))
    const p = acts(svc, (a) => a.action_type === "pause_ad_campaign")[0]
    check("a scale / pause proposal leaves a ledger row", !!p && ledger(svc, "ads.proposal.create").length > 0, svc.tables.ad_manager_actions)
    if (p) p.proposed_at = new Date(Date.now() - 15 * 86_400_000).toISOString()
    await quiet(() => M.proposeAdOptimizations("brk1", svc, later(0.02)))
    check("and expires like a launch request, without being filed again", !!p && p.status === "skipped" && acts(svc, (a) => a.action_type === "pause_ad_campaign").length === 0 && ledger(svc, "ads.proposal.expire").length > 0, svc.tables.ad_manager_actions)

    // search terms
    const plan = { platform: "google", version: 1, approved_version: 1, channel: { keywords: [{ text: "homes for sale destin" }], negatives: ["jobs"], exact: [], address: null, rivals: [] }, copy: {}, targeting: {} }
    const added = () => calls().flatMap((c) => c.body?.mutateOperations ?? [])
    svc = await live(); camp(svc).targeting_config.ad_plan = plan
    await tick(svc); await tick(svc)
    const kw = () => acts(svc, (a) => a.action_input?.kind === "keywords")
    check("search terms: one proposal (rental excluded, converting one added, the fair-housing one left to a person); nothing applied by itself", kw().length === 1 && kw()[0].action_input.add.join() === "homes near destin harbor" && kw()[0].action_input.negatives.join() === "houses for rent destin,christian neighborhood homes" && added().length === 0, { a: kw()[0]?.action_input, n: svc.tables.notifications.map((n) => n.body) })
    out = await press(String(kw()[0]?.id), "ag-seat")
    check("adverse: the wrong seat cannot change keywords", out.status === "skipped" && added().length === 0 && kw().length === 1, out)
    out = await press(String(kw()[0]?.id), "u1")
    check("approved: negatives and the exact keyword are sent to Google", out.status === "succeeded" && added().filter((o) => o.campaignCriterionOperation?.create?.negative).length === 2 && added().some((o) => o.adGroupCriterionOperation?.create?.keyword?.matchType === "EXACT"), { out, a: added() })
    svc = await live(); camp(svc).targeting_config.ad_plan = plan; svc.tables.managed_agents.push({ id: "m1", brokerage_id: "brk1", agent_kind: "ads_manager", archived_at: null, config: { autonomy_tier: "autonomous" } }); A.__clearAutonomyCache()
    await tick(svc)
    check("autonomous tenant: the plain negative is applied; additions and the fair-housing one still wait", added().filter((o) => o.campaignCriterionOperation).length === 1 && !added().some((o) => o.adGroupCriterionOperation) && kw()[0]?.action_input.negatives.join() === "christian neighborhood homes" && kw()[0]?.action_input.add.length === 1, { a: kw()[0]?.action_input, sent: added() })

    // weekly summary
    svc = await live(); spent(svc, 80); const mail: any[] = []
    const week = () => quiet<any>(() => M.sendWeeklyAdSummaries(svc, "brk1", later(0.02), { email: async (m: any) => { mail.push(m); return { success: true } } }))
    for (const u of svc.tables.users) u.email = `${u.id}@example.test`
    const first = await week(); await week()
    check("weekly summary: once per payer per week, with spend against cap, leads and cost per lead", first.sent > 0 && mail.length === first.sent && /\$80 spent .* cap of \$25\/day; 0 leads; no cost per lead yet/.test(mail[0]?.text ?? "") && told(svc, /Your ads this week/).length === first.sent && ledger(svc, "ads.summary.weekly").length > 0, { first, mail })
  } finally { globalThis.fetch = realFetch; G.__F5.gateway = googleGateway; A.__clearAutonomyCache() }
}

const SECTIONS'''
s=s.replace("const SECTIONS",x,1)
s=s.replace("s: s_, t, u, v, w }","s: s_, t, u, v, w, x }")
ctl='''  ["x", "disapproval is never read", "lib/ads/ad-manager.ts", 'else if (ps.state === "disapproved" || ps.review === "disapproved")', "else if (false)"],
  ["x", "overspend is only displayed", "lib/ads/ad-manager.ts", "if (detectBudgetOverrun({ campaignId: c.id, name", "if (false && detectBudgetOverrun({ campaignId: c.id, name"],
  ["x", "one failed check pauses", "lib/ads/ad-manager.ts", "if (fails >= 2) cause", "if (fails >= 1) cause"],
  ["x", "nothing tells the payer", "lib/ads/ad-manager.ts", 'await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "We paused your ad"', 'void (svc, "We paused your ad"'],
  ["x", "no resume is ever offered", "lib/ads/ad-manager.ts", "if (fixed) out.proposed += await", "if (false) out.proposed += await"],
  ["x", "any seat presses", "lib/ads/ad-manager.ts", "if (!authority.mayRelease) return { status: \\"skipped\\", result: { reason: authority.reason ?? `only ${authority.waitsFor} can approve this` } }", ""],
  ["x", "held AI still pauses", "lib/ads/ad-manager.ts", 'if (posture === "approval_required") {', "if (false) {"],
  ["x", "search terms are not read", "lib/ads/ad-manager.ts", "if (!connector?.searchTerms) return 0", "return 0"],
  ["x", "additions apply themselves", "lib/ads/ad-manager.ts", 'await applyAdKeywords(svc, brokerageId, c.id, ask, [])', 'await applyAdKeywords(svc, brokerageId, c.id, ask, add)'],
  ["x", "proposals leave no ledger row", "lib/ads/ad-manager.ts", "await ledgerSessionAction<{ success: boolean }>(", "void ("],
  ["x", "the summary repeats", "lib/ads/ad-manager.ts", "if (priorErr || prior?.length) continue\\n    const lines", "if (priorErr) continue\\n    const lines"],
'''
s=s.replace("const CONTROLS: Array<[string, string, string, string, string]> = [\n","const CONTROLS: Array<[string, string, string, string, string]> = [\n"+ctl,1)
open(F,'w').write(s)
PYEOF
S=/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad; python3 $S/guardx.py && W160F5_ONLY=x NODE_OPTIONS=--max-old-space-size=6144 flock $S/wave159/roundQZ/TSX.lock timeout 500 npx tsx --conditions=react-server scripts/wave160-f5-guard.ts 2>&1 | tail -45