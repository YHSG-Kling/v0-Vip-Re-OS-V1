/**
 * scripts/wave160-pilot-b-guard.ts — Pilot B (brand videos) and its autonomy loop, SIMULATED. Fictional identities,
 * in-memory tables, no provider and no model called. Each control puts a defect back and requires its section to go red.
 */
import { readdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { createRequire } from "node:module"
import { execFileSync, spawnSync } from "node:child_process"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { stripComments } from "./strip-comments"

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..")
const ONLY = process.env.W160_PB_ONLY ?? ""
type Row = Record<string, any>

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; process.stdout.write(`  ✓ ${name}\n`) }
  else { failed++; process.stdout.write(`  ✗ ${name}${detail !== undefined ? `\n      ${String(JSON.stringify(detail)).slice(0, 600)}` : ""}\n`) }
}

const read = (r: Row, col: string): any => {
  let v: any = r
  for (const p of col.split(/->>|->/)) v = v == null ? v : v[p]
  return col.includes("->>") && v != null ? String(v) : v
}
function fakeDb(seed: Record<string, Row[]>, userId: string) {
  const tables = seed
  let seq = 0
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = []
    let op = "select", payload: any = null, one = false, wantRows = false, max = 0
    const t = () => (tables[table] ??= [])
    const exec = () => {
      const shape = (rows: Row[]) => ({ data: one ? (rows[0] ? structuredClone(rows[0]) : null) : structuredClone(rows), error: null })
      const matched = () => t().filter((r) => filters.every((f) => f(r)))
      if (op === "select") return shape(max ? matched().slice(0, max) : matched())
      if (op === "insert") {
        const out: Row[] = []
        for (const p of Array.isArray(payload) ? payload : [payload]) {
          if (table === "agent_action_ledger" && p.idempotency_key && t().some((r) => r.idempotency_key === p.idempotency_key)) return { data: null, error: { code: "23505", message: "duplicate key" } }
          const row = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, created_at: new Date(Date.now() + seq).toISOString(), ...structuredClone(p) }
          t().push(row); out.push(row)
        }
        return wantRows ? shape(out) : { data: null, error: null }
      }
      const rows = matched()
      if (op === "update") for (const r of rows) Object.assign(r, structuredClone(payload))
      return wantRows ? shape(rows) : { data: null, error: null }
    }
    const b: any = new Proxy({
      select() { if (op !== "select") wantRows = true; return b },
      insert(p: any) { op = "insert"; payload = p; return b },
      update(p: any) { op = "update"; payload = p; return b },
      eq(c: string, v: any) { filters.push((r) => read(r, c) === v); return b },
      in(c: string, v: any[]) { filters.push((r) => v.includes(read(r, c))); return b },
      contains(c: string, v: Row) { filters.push((r) => Object.entries(v).every(([k, x]) => r[c]?.[k] === x)); return b },
      is(c: string, v: any) { filters.push((r) => (v === null ? read(r, c) == null : read(r, c) === v)); return b },
      limit(n: number) { max = n; return b },
      single() { one = true; return b },
      maybeSingle() { one = true; return b },
      then(res: any, rej: any) { return Promise.resolve().then(exec).then(res, rej) },
    } as any, { get: (o, k) => (k in o ? o[k as string] : () => b) })
    return b
  }
  return { from, tables, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) } }
}

// ── w. the pictures: what the compositions are fed, and their first frame ──────────────
async function w() {
  console.log("\n[w] brand block, MLS strip, phrase captions, poster frame")
  const { brandBlock } = await import("../lib/video/director-content")
  const { MLS_STRIPPED_PROP_PATHS } = await import("../lib/video/render-cut")
  const { buildCaptionPlan } = await import("../lib/video/caption-plan")
  const { cinemaFinishFor, edgeFadeFrames } = await import("../lib/video/cinema-finish")
  const b = brandBlock({ agentName: "Jordan Avery (Sample)", agentPhone: "(555) 010-0148", agentPhotoUrl: "https://x.test/a.jpg", brokerageName: "Sample", primaryColor: "#000", accentColor: "#fff", logoUrl: null })
  check("the end card is fed the agent's name, phone and headshot", b.agentName === "Jordan Avery (Sample)" && b.agentPhone === "(555) 010-0148" && b.agentPhotoUrl === "https://x.test/a.jpg", b)
  check("the MLS cut strips the headshot", MLS_STRIPPED_PROP_PATHS.includes("brand.agentPhotoUrl"))
  const cues = buildCaptionPlan("Just listed at 48 Harbor View Drive in Sampleton.", 300, 30, { maxWordsPerCue: 6, phrases: true }).cues.map((c) => c.text)
  check("captions break before a preposition", cues.includes("in Sampleton."), cues)
  for (const id of ["JustListedReel", "NewsletterDigestVideo"]) check(`${id}: the first frame is not faded from black`, edgeFadeFrames(cinemaFinishFor(id), 30, 600).head === 0)
  check("control composition still fades in", edgeFadeFrames(cinemaFinishFor("ComingSoonReel"), 30, 600).head > 0)
}

// ── v. the listing-promo loop, SIMULATED (fictional tenant, in-memory tables, no provider called) ──────────────
async function v() {
  console.log("\n[v] script approval → render release → reminders → underperformer → next piece")
  const loop = await import("../lib/video/promo-approval-loop")
  const { detectContentWinnersAll } = await import("../lib/marketing/content-winner")
  const { __clearPlatformHaltCache } = await import("../lib/platform/platform-controls")
  __clearPlatformHaltCache()
  const B = "b0000000-0000-4000-8000-000000000001", OFF = "b0000000-0000-4000-8000-000000000002"
  const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()
  const piece = (id: string, brokerage: string, extra: Row = {}) => ({ id, brokerage_id: brokerage, agent_id: "ag1", listing_id: "l1", video_type: "listing_promo", title: id, status: "script_ready", approval_status: "pending_review", created_at: hours(0), video_metadata: { promo_ledger_id: `pv-${id}`, shot_plan: {} }, ...extra })
  const promo = (id: string, brokerage: string) => ({ id: `pv-${id}`, brokerage_id: brokerage, agent_id: "ag1", listing_id: "l1", status: "queued", created_at: hours(0) })
  const db = fakeDb({
    agents: [{ id: "ag1", user_id: "u-agent" }],
    users: [{ id: "u-agent", brokerage_id: B, user_type: "agent" }, { id: "u-other", brokerage_id: B, user_type: "agent" }, { id: "u-broker", brokerage_id: B, user_type: "broker" }],
    listing_promo_videos: [promo("one", B), promo("off", OFF)],
    ai_video_projects: [piece("one", B), piece("off", OFF, { approval_status: "approved", approved_by: "u-agent" })],
    feature_access_overrides: [{ brokerage_id: OFF, feature_key: "autonomy", user_id: null, team_id: null, override_type: "disable" }],
  }, "u-agent")
  const row = (t: string, id: string) => db.tables[t].find((r) => r.id === id)!
  const notes = (type: string) => (db.tables.notifications ?? []).filter((n) => n.type === type).length
  let consumed = 0, metered = 0
  const open = { brand: async () => ({ logoUrl: "https://example.test/logo.svg" }), gate: async () => ({ allowed: true, reason: "" }), meter: async () => { metered++ }, consume: async () => { consumed++; return { allowed: true, consumptionId: "c1" } } }

  const before = await loop.releaseApprovedPromos(db as any, new Date(), open)
  check("an unapproved script releases nothing and spends nothing", before.released === 0 && row("listing_promo_videos", "pv-one").status === "queued" && consumed === 0 && !(db.tables.agent_action_ledger ?? []).length, before)
  Object.assign(row("ai_video_projects", "one"), { approval_status: "approved", approved_by: "u-other" })
  await loop.releaseApprovedPromos(db as any, new Date(), open)
  check("another agent's approval is put back and renders nothing", row("ai_video_projects", "one").approval_status === "pending_review" && row("listing_promo_videos", "pv-one").status === "queued" && consumed === 0)
  check("AI off: an approved script stays queued", row("listing_promo_videos", "pv-off").status === "queued")
  Object.assign(row("ai_video_projects", "one"), { approval_status: "approved", approved_by: "u-agent" })
  // An explicit cap that is used up, and a plan that excludes video, each hold it: said once, one exception item.
  db.tables.brokerage_settings = [{ brokerage_id: B, settings: { autonomy_budgets: { asset_manager: { max_renders_per_campaign: 1 } } } }]
  const full = { ...open, consume: async () => ({ allowed: false, reason: "over the envelope" }) }
  const held = await loop.releaseApprovedPromos(db as any, new Date(), full)
  await loop.releaseApprovedPromos(db as any, new Date(), full)
  const items = () => (db.tables.self_heal_events ?? []).filter((e) => e.action === "video_render_held")
  check("an explicit cap holds the render, says why and who releases it, and files one exception item", held.released === 0 && row("listing_promo_videos", "pv-one").status === "queued" && notes("video_render_held") === 1 && /raise the limit/.test((db.tables.notifications ?? []).find((n) => n.type === "video_render_held")?.body ?? "") && items().length === 1 && items()[0].outcome === "escalated" && metered === 0, { held, items: items() })
  const excluded = await loop.releaseApprovedPromos(db as any, new Date(), { ...open, gate: async () => ({ allowed: false, reason: "This plan does not include video." }) })
  check("a plan without video holds it", excluded.released === 0 && metered === 0 && consumed === 0)
  db.tables.brokerage_settings = []
  const bare = await loop.releaseApprovedPromos(db as any, new Date(), { ...open, brand: async () => ({ logoUrl: null }) })
  check("with no logo on file the render is held with an add-your-logo note and nothing is spent", bare.released === 0 && metered === 0 && consumed === 0 && row("listing_promo_videos", "pv-one").status === "queued" && (db.tables.self_heal_events ?? []).some((e) => e.action === "video_render_held"), bare)
  const down = { ...db, from: (t: string) => t === "listing_promo_videos" ? ({ select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: null, error: { message: "down" } }) }) }) }) }) : db.from(t) }
  const unread = await loop.releaseApprovedPromos(down as any, new Date(), open)
  check("an unreadable queue releases nothing and says so", unread.released === 0 && unread.errors.length === 1 && consumed === 0, unread)
  const first = await loop.releaseApprovedPromos(db as any, new Date(), open)
  const again = await loop.releaseApprovedPromos(db as any, new Date(), open)
  check("with no cap set the approved script renders on the tier, metered once across two ticks", first.released === 1 && again.released === 0 && metered === 1 && consumed === 0 && row("listing_promo_videos", "pv-one").status === "remotion_pending" && row("ai_video_projects", "one").video_metadata.script_approval.by === "u-agent", { first, again, consumed })
  check("the held item closes when it renders", items().some((e) => e.outcome === "healed"))
  check("the approval is on the action ledger", (db.tables.agent_action_ledger ?? []).some((r) => r.action === "video.promo.script_approved"))

  // waiting → remind, escalate once, expire
  db.tables.ai_video_projects.push(piece("two", B))
  db.tables.listing_promo_videos.push(promo("two", B))
  const s0 = await loop.sweepPromoApprovals(db as any, new Date())
  const s0b = await loop.sweepPromoApprovals(db as any, new Date())
  check("the agent is reminded once", s0.reminded === 1 && s0b.reminded === 0 && s0.escalated === 0, { s0, s0b })
  const s1 = await loop.sweepPromoApprovals(db as any, new Date(Date.now() + 30 * 3_600_000))
  const s1b = await loop.sweepPromoApprovals(db as any, new Date(Date.now() + 31 * 3_600_000))
  check("after 24 h the broker is told once", s1.escalated === 1 && s1b.escalated === 0, { s1, s1b })
  const s2 = await loop.sweepPromoApprovals(db as any, new Date(Date.now() + 80 * 3_600_000))
  check("after 72 h the script closes and the agent is told", s2.expired === 1 && row("ai_video_projects", "two").approval_status === "rejected" && row("listing_promo_videos", "pv-two").status === "suppressed" && notes("video_approval_expired") === 1, s2)

  // drafted posts approved and published, measured, under the baseline
  db.tables.listings = [{ id: "l1", brokerage_id: B, zip: "00000", city: "Sampleton", state: "ST" }]
  db.tables.social_posts = [{ id: "sp1", brokerage_id: B, platform: "instagram", post_type: "new_listing", listing_id: "l1", agent_id: "ag1", status: "published", external_post_id: "sim-1", published_at: hours(-48) }]
  db.tables.social_media_analytics = [{ brokerage_id: B, post_id: "sp1", impressions: 500, engagements: 5, measured_at: hours(0) }]
  const baselines = [{ brokerageId: B, platform: "instagram", postType: "new_listing", postsMeasured: 6, engagementRate: 0.08 }] as any
  await detectContentWinnersAll(db as any, new Date(), baselines)
  await detectContentWinnersAll(db as any, new Date(), baselines)
  const next = db.tables.ai_video_projects.filter((r) => r.video_metadata?.next_piece)
  check("one next piece is proposed for the loser across two ticks, citing the measured figures", next.length === 1 && next[0].approval_status === "pending_review" && /500 views at 1\.0% engagement/.test(next[0].title) && /8\.0%/.test(next[0].title), next.map((n) => n.title))
  const commissions: any[] = []
  const deps = { ...open, commission: async (s: any) => { commissions.push(s); return { ok: true } } }
  await loop.releaseApprovedPromos(db as any, new Date(), deps)
  check("an unapproved proposal commissions nothing", commissions.length === 0)
  Object.assign(next[0] ?? {}, { approval_status: "approved", approved_by: "u-agent" })
  await loop.releaseApprovedPromos(db as any, new Date(), deps)
  await loop.releaseApprovedPromos(db as any, new Date(), deps)
  check("the approved proposal is commissioned once, as the market video for the ZIP", commissions.length === 1 && commissions[0].kind === "market_update" && commissions[0].facts.zip === "00000", commissions)

  // source-checked (not executed): the reactor's proposal and the render endpoint's refusal
  const reactor = stripComments(readFileSync(join(ROOT, "lib/video/listing-promo-reactor.ts"), "utf8"))
  check("source: the reactor stages the script for approval and queues no render", /status:\s+"script_ready",\s*approval_status: "pending_review"/.test(reactor) && !/status: "remotion_pending" \}/.test(reactor) && /status:\s+"awaiting_approval"/.test(reactor))
  const route = stripComments(readFileSync(join(ROOT, "app/api/internal/remotion/render-just-listed/route.ts"), "utf8"))
  check("source: the render endpoint refuses a script with no approval", /if \(!scriptApproval\?\.by\) \{/.test(route) && route.indexOf("!scriptApproval?.by") < route.indexOf("await renderVoiceover("))
  check("source: the approval-push cron runs the sweep and the render cron runs the release", /sweepPromoApprovals\(supabase\)/.test(stripComments(readFileSync(join(ROOT, "app/api/cron/approval-push/route.ts"), "utf8"))) && /releaseApprovedPromos\(svc\)/.test(stripComments(readFileSync(join(ROOT, "app/api/cron/listing-promo-render/route.ts"), "utf8"))))
}

// ── n. narration: captions, cuts and length follow the provider's word timings ──────────────
async function n() {
  console.log("\n[n] word timings, stressed-word cuts, narration-length render")
  const cap = await import("../lib/video/caption-plan")
  const { planCompositionDuration } = await import("../lib/video/duration-model")
  // Fictional word timings in the provider's shape (seconds).
  const said: Array<[string, number]> = [["Sampleton", 0.6], ["homes", 1.2], ["median", 3.2], ["price", 3.4], ["was", 4.0], ["twenty-four", 7.76], ["days", 8.4], ["one", 10.4], ["hundred", 10.56], ["homes", 11.5]]
  const characters: string[] = [], starts: number[] = []
  said.forEach(([w, at], i) => { if (i) { characters.push(" "); starts.push(at) } for (const c of w) { characters.push(c); starts.push(at) } })
  const cues = cap.buildCaptionPlan({ characters, character_start_times_seconds: starts, character_end_times_seconds: starts }, 600, 30, { maxWordsPerCue: 6, phrases: true }).cues
  const frames = cues.flatMap((c) => c.words ?? []).map((x) => x.fromFrame)
  check("every caption word lands on its own provider timing", frames.join() === said.map(([, at]) => Math.round(at * 30)).join(), frames)
  const at = (cap as any).stressedWordFrame as undefined | ((c: unknown, k: RegExp, o?: { numberLed?: boolean }) => number | null)
  check("a figure is stressed from its first spoken number", at?.(cues, /^days$/i, { numberLed: true }) === 233 && at?.(cues, /^homes$/i, { numberLed: true }) === 312 && at?.(cues, /^price$/i) === 102)
  const read = cap.buildCaptionPlan("The median price was five hundred twelve thousand dollars. It has two thousand six hundred square feet, today.", 600, 30, { maxWordsPerCue: 6, phrases: true }).cues.map((c) => c.text)
  check("a cue never splits a spoken figure from its unit", read.includes("five hundred twelve thousand dollars.") && read.some((t) => t.includes("two thousand six hundred square feet,")), read)
  const { cinemaFinishFor, edgeFadeFrames } = await import("../lib/video/cinema-finish")
  for (const id of ["JustListedReel", "NewsletterDigestVideo"]) { const spec = cinemaFinishFor(id); check(`${id}: no frame is faded out or dipped to an empty card`, edgeFadeFrames(spec, 30, 600).tail === 0 && spec.dipPeak === 0 && spec.dipPeakUnderVoice === 0) }
  check("control composition still fades out", edgeFadeFrames(cinemaFinishFor("ComingSoonReel"), 30, 600).tail > 0)
  check("the listing tour never shows the cover photo again", /const images = all\.length > 1 \? all\.slice\(1\) : all/.test(stripComments(readFileSync(join(ROOT, "remotion/JustListedReel.tsx"), "utf8"))))
  check("untimed narration names no cut", at?.([{ text: "price", fromFrame: 0, durationFrames: 9 }], /^price$/i) === null)
  for (const id of ["JustListedReel", "NewsletterDigestVideo"]) {
    const d = planCompositionDuration({ compositionId: id, spokenSeconds: 14.37, spokenSecondsSource: "measured" })
    const tail = d.durationInFrames / d.fps - 14.37
    check(`${id}: the render is its narration plus the end card (r10: the voice ends before a 4 s card)`, tail >= 3.5 && tail <= 4.6, { tail })
    const src = stripComments(readFileSync(join(ROOT, `remotion/${id}.tsx`), "utf8"))
    check(`${id}: shots cut on stressed words and type is set in the tenant fonts`, /stressedWordFrame\(/.test(src) && /useTenantFonts\(props\.brand\.fontFamily\)/.test(src) && !/system-ui/.test(src))
  }
}

// ── o. AI off: a switch that cannot be read refuses ──────────────
async function o() {
  console.log("\n[o] the AI switch fails closed")
  const { promoAiHalted } = await import("../lib/video/promo-approval-loop")
  const refusing = (table: string) => {
    const db = fakeDb({ platform_settings: [{ ai_enabled: true, emergency_mode: false }], feature_access_overrides: [] }, "u")
    return { from: (t: string) => { if (t !== table) return db.from(t); const q: any = new Proxy({}, { get: (_o, k) => (k === "then" ? (ok: any) => ok({ data: null, error: { message: "permission denied" } }) : () => q) }); return q } }
  }
  check("positive control: a readable switch that is on lets the work run", (await promoAiHalted(fakeDb({ platform_settings: [{ ai_enabled: true }] }, "u") as any, "bk-on")) === false)
  check("a readable switch that is off halts", (await promoAiHalted(fakeDb({ platform_settings: [{ ai_enabled: false }] }, "u") as any, "bk-off")) === true)
  check("an unreadable platform switch halts", (await promoAiHalted(refusing("platform_settings") as any, "bk-p")) === true)
  check("an unreadable tenant switch halts", (await promoAiHalted(refusing("feature_access_overrides") as any, "bk-t")) === true)
}

// ── m. the video's market figures are the email's ──────────────
async function m() {
  console.log("\n[m] one stored market record feeds the email and the video")
  const planner = await import("../lib/kernel/newsletter/section-planner")
  const asm = await import("../lib/kernel/newsletter/assemble") as any
  const issue = async (median: number) => {
    const day = new Date().toISOString().slice(0, 10)
    const db = fakeDb({ market_data: [{ id: "md-1", brokerage_id: "bk-1", market_area: "Sampleton", city: "Sampleton", state: "ST", data_date: day, median_sale_price: median, avg_days_on_market: 24, active_listings: 136 }] }, "u")
    const g = await planner.gatherSectionCandidates(db as any, { brokerageId: "bk-1", agentId: null, localFacts: [], topics: [], audienceCities: ["Sampleton"] })
    const thesis = planner.chooseIssueThesis({ personas: [], cities: [], goal: null, prior: null, hasVoiceBrief: false, edition: "agent", candidates: g.candidates, held: g.held, now: new Date() } as any)
    const plan = planner.selectNewsletterSections(g.candidates, { thesis, held: g.held })
    const sections = planner.stampSectionProvenance([{ section_type: "intro", title: "Hello", content: "Hello." }, { section_type: "market_update", title: "Market", content: "See the figures." }] as any, plan)
    return { content: JSON.stringify(sections), sections }
  }
  const video = asm.videoMarketFigures as undefined | ((c: unknown) => any)
  for (const median of [512000, 731000]) {
    const { content, sections } = await issue(median)
    const v = video?.(content)
    const html = asm.assembleNewsletterHtml({ context: { campaignId: "c", brokerageId: "bk-1", newsletterId: null, campaignSubject: "S", campaignBodyHtml: "" }, sections, editorial: planner.editorialFromStoredIssue(sections), brand: { tenantId: "bk-1", brandName: "Sample", brokerageName: "Sample" }, storedSections: sections, issueDate: new Date().toISOString().slice(0, 10) }).html as string
    const shown: string[] = (v?.figures ?? []).map((f: any) => f.value)
    check(`median ${median}: every video figure is the string the email prints, for the same area`, shown.includes(`$${median.toLocaleString("en-US")}`) && shown.length === 3 && shown.every((x) => html.includes(`>${x}<`) || html.includes(`<strong>${x}</strong>`)) && v.area === "Sampleton" && html.includes("Sampleton"), { shown, area: v?.area })
  }
  check("an issue that measured nothing gives the video no figures", video?.(JSON.stringify([{ section_type: "intro", content: "x" }])) === null)
  let refused = false
  try { video?.(JSON.stringify([{ section_type: "intro", content: "x", editorial: { format: "editorial_record_v1", module: "lead_feature", issue: { format: "broken" } } }])) } catch { refused = true }
  const { sections } = await issue(512000)
  const stamp = (sections as any[]).find((x) => x.editorial)?.editorial?.format
  try { video?.(JSON.stringify([{ section_type: "intro", content: "x", editorial: { format: stamp, module: "lead_feature", issue: { format: "broken" } } }])) } catch { refused = true }
  check("an issue whose market record cannot be read refuses the video", refused)
  const route = stripComments(readFileSync(join(ROOT, "app/api/internal/remotion/render-newsletter-video/route.ts"), "utf8"))
  check("source: the render route feeds the composition from that record and stops on a refused read", /videoMarketFigures\(camp\.content\)/.test(route) && /if \(campaignError\) throw/.test(route) && /figures: marketFigures/.test(route))
  check("source: an issue with no dated figures renders no market video, and its QR opens the home-value page", /if \(!marketFigures\) throw/.test(route) && /kind:\s+"cma"/.test(route))
  const comp = stripComments(readFileSync(join(ROOT, "remotion/NewsletterDigestVideo.tsx"), "utf8"))
  check("source: the composition prints the producer's string, never a counted or typed number", !/counted\(|Math\.round\(raw/.test(comp) && />\{value\}<\/div>/.test(comp) && /value=\{b\.value\}/.test(comp) && /\{lead\.value\}/.test(comp) && !/shortValue|medianPrice/.test(comp))
}

async function p() {
  process.stdout.write("\n[p] phrase beats, brand font, saved focus, prior period, bed level, QR pages\n")
  const cap = await import("../lib/video/caption-plan")
  const cues = (t: string) => cap.buildCaptionPlan(t, 600, 30, { maxWordsPerCue: 6, phrases: true }).cues.map((c) => c.text)
  const dom = cues("A typical home took twenty-four days on the market.")
  check("the days caption breaks at the beat, not inside 'days on the market'", JSON.stringify(dom) === JSON.stringify(["A typical home took", "twenty-four days on the market."]), dom)
  const listed = cues("There are one hundred thirty-six homes listed right now.")
  check("the listings caption keeps the count with 'listed right now'", JSON.stringify(listed) === JSON.stringify(["There are", "one hundred thirty-six homes listed right now."]), listed)
  const fonts = (await import("../lib/video/cinema-finish")) as any
  const nr = fonts.resolveBrandFonts?.("Newsreader"), unknown = fonts.resolveBrandFonts?.("Comic Sans")
  check("the brand kit's Newsreader sets headlines; body stays Inter", !!nr && /OS Newsreader/.test(nr.display) && /OS Inter/.test(nr.body) && nr.note === null, nr)
  check("an unhosted brand font falls back to Inter and says so", !!unknown && /OS Inter/.test(unknown.display) && /Comic Sans/.test(unknown.note ?? ""), unknown)
  const brand = (await import("../lib/video/reel-brand")) as any
  const framed = brand.listingPhotoFrames?.([{ url: "a", focus: { x: 0.2, y: 0.7 } }, { url: "b" }, { url: "c", focus: { x: 9, y: 0 } }], [])
  check("a saved focus point frames its photo; a missing or impossible one is centred and said", !!framed && framed.photoFocus.a?.x === 0.2 && !framed.photoFocus.b && !framed.photoFocus.c && /2 of 3/.test(framed.note), framed)
  const src = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"))
  check("source: the render route reads listings.photos and stages the focus points", /created_at, photos, mls_number"\)/.test(src("app/api/internal/remotion/render-just-listed/route.ts")) && /photoFocus:\s+args\.facts\.photoFocus/.test(src("app/api/internal/remotion/render-just-listed/route.ts")))
  check("source: with no prior period there is no comparison chip and no placeholder words", !/No prior period/.test(src("remotion/NewsletterDigestVideo.tsx")) && /median_sale_price" && change \?/.test(src("remotion/NewsletterDigestVideo.tsx")))
  const { qrDestinationForKind } = await import("../lib/video/video-qr")
  // The market and listing CTAs. (open_house, lead_intro, explainer and testimonial still point at /rsvp and /book, which have
  // no page; test:video-qr pins those URLs, so they are reported, not changed here.)
  for (const kind of ["just_listed", "cma"] as const) for (const refs of [{ listingId: "L1" }, {}]) {
    const path = new URL(qrDestinationForKind(kind).buildTargetUrl("https://x.test", refs)).pathname
    const page = path.replace(/\/L1$/, "/[listingId]").replace(/^\//, "")
    check(`QR ${kind}${refs.listingId ? " (listing)" : ""} opens a page that exists (${path})`, existsSync(join(ROOT, "app", page, "page.tsx")))
  }
  const refuses = (photos: unknown, o?: unknown) => { try { brand.listingPhotoFrames(photos, [], o); return false } catch (e) { return /AI-generated/.test(String(e)) } }
  check("a non-demo listing with an AI photo source is refused", refuses([{ url: "a", source: "ai_generated_demo" }]) && refuses([{ url: "a" }], { mediaSources: ["ai_generated_demo"] }))
  check("control: a demo render and a real owner upload are accepted", !refuses([{ url: "a", source: "ai_generated_demo" }], { demo: true }) && !refuses([{ url: "a", source: "owner_upload" }]))
  const fit = ((await import("../lib/video/cinema-finish")) as any).photoFit
  check("every photo fills the frame on all three shapes, and an enlargement past 1.6x is reported", !!fit && [[1080, 1920], [1080, 1080], [1920, 1080]].every(([w, h]) => 1248 * fit(1248, 832, w, h).from >= w - 0.5 && 832 * fit(1248, 832, w, h).from >= h - 0.5) && fit(1248, 832, 1080, 1920).soft && !fit(2752, 1536, 1080, 1920).soft)
  check("source: both compositions carry the demo label on every frame", ["remotion/JustListedReel.tsx", "remotion/NewsletterDigestVideo.tsx"].every((f) => /<DemoLabel /.test(src(f))))
  // The bed: two synthesized beds 20 dB apart must both land at the ruled level under the voice (r10: about 12 dB).
  const { mixBackgroundMusic } = await import("../lib/remotion/music-mixer")
  const dir = mkdtempSync(join(tmpdir(), "w160-bed-"))
  const ff = (createRequire(import.meta.url)("ffmpeg-static") as string) || "ffmpeg"
  const make = (name: string, args: string[]) => { execFileSync(ff, ["-y", "-v", "error", ...args, join(dir, name)]); return readFileSync(join(dir, name)) }
  const video = make("v.mp4", ["-f", "lavfi", "-i", "color=c=black:s=64x64:d=6", "-f", "lavfi", "-i", "anoisesrc=d=6:c=pink:a=0.5", "-shortest", "-c:v", "libx264", "-c:a", "aac"])
  for (const level of [0.6, 0.06]) {
    const bed = make(`bed${level}.mp3`, ["-f", "lavfi", "-i", `sine=f=220:d=8`, "-af", `volume=${level * 8}`])
    const r: any = await mixBackgroundMusic({ videoBuffer: video, musicUrl: `data:audio/mpeg;base64,${bed.toString("base64")}`, musicVolumePct: 12, loop: true, videoSeconds: 6, duckToNarration: true, bedUnderVoiceDb: (await import("../lib/video/realism-profile")).MUSIC_BED_UNDER_VOICE_DB, speechSeconds: 5 } as any)
    check(`a swapped bed (level ${level}) is ducked to 11-13 dB under the voice`, r.ok && r.ducked && r.bedUnderVoiceDb >= 11 && r.bedUnderVoiceDb <= 13, { ok: r.ok, ducked: r.ducked, db: r.bedUnderVoiceDb, why: r.error ?? r.skippedReason })
  }
  rmSync(dir, { recursive: true, force: true })
}

async function l() {
  process.stdout.write("\n[l] the logo on every video: team over brokerage, held when none\n")
  const { startFakeRest } = await import("./wave160-pilot-b-fake-rest")
  const B = "00000000-0000-4000-8000-0000000000b1", BARE = "00000000-0000-4000-8000-0000000000b2"
  const rest = await startFakeRest({
    brokerages: [{ id: B, name: "Harborline Realty (Sample)", logo_url: "https://example.test/brokerage.svg" }, { id: BARE, name: "No Logo Realty (Sample)", logo_url: null }],
    teams: [{ id: "t1", brokerage_id: B, name: "Harbor Team (Sample)", logo_url: "https://example.test/team.svg" }],
    agents: [{ id: "a1", user_id: "u-team", brokerage_id: B, team_id: "t1" }, { id: "a2", user_id: "u-solo", brokerage_id: B, team_id: null }],
  })
  const brand = (await import("../lib/video/reel-brand")) as any
  const of = async (brokerage: string, agentUserId: string) => (await brand.resolveReelBrand((await import("../lib/supabase/service")).createServiceClient(), brokerage, { agentUserId })).logoUrl
  check("a team agent's video shows the team logo", (await of(B, "u-team")) === "https://example.test/team.svg")
  check("a brokerage-level video shows the brokerage logo", (await of(B, "u-solo")) === "https://example.test/brokerage.svg")
  check("a tenant with no logo resolves none, and the hold says to add it", (await of(BARE, "u-solo")) === null && /Add your logo/.test(brand.LOGO_HOLD ?? ""))
  rest.close()
  const src = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"))
  const just = src("app/api/internal/remotion/render-just-listed/route.ts"), news = src("app/api/internal/remotion/render-newsletter-video/route.ts")
  check("source: both render routes hold a logo-less video before any voice is made", /if \(!brand\.logoUrl\) \{/.test(just) && just.indexOf("!brand.logoUrl") < just.indexOf("await renderVoiceover(") && /if \(!reelBrand\.logoUrl\) throw/.test(news) && news.indexOf("!reelBrand.logoUrl") < news.indexOf("await prepareReelVoiceover"))
  check("source: cover, intro and both end cards draw the logo", /<LogoPlate /.test(src("remotion/JustListedReel.tsx")) && /<EndCard\b/.test(src("remotion/JustListedReel.tsx")) && /<LogoPlate /.test(src("remotion/NewsletterDigestVideo.tsx")) && /<LogoPlate /.test(src("remotion/components/EndCard.tsx")))
}

type OutroEl = { el: string; top: number; bottom: number; left: number; right: number; opacity: number; ai: boolean; text: string; bg: string | null; words: Array<{ size: number; color: string; qr: boolean }> }

/** The rules of the outro, judged on measured boxes. `beat` is the offer (price, action, code) or the brand card. */
function outroDefects(els: OutroEl[], frame: { width: number; height: number }, beat: "offer" | "card", photoSource: string | null): string[] {
  const out: string[] = []
  const shape = frame.height / frame.width >= 1.7 ? "tall" : frame.width > frame.height ? "wide" : "square"
  const [l, r, t, b] = shape === "tall" ? [0.06, 0.85, 0.14, 0.65] : shape === "wide" ? [0.05, 0.95, 0.05, 0.95] : [0.06, 0.94, 0.06, 0.94]
  const e = 0.003
  for (const x of els) if (x.left < l - e || x.right > r + e || x.top < t - e || x.bottom > b + e) out.push(`zone: ${x.el}`)
  if (els.length > (beat === "offer" ? 3 : 5)) out.push(`count: ${els.length}`)
  for (const [i, x] of els.entries()) for (const y of els.slice(i + 1)) if (x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top) out.push(`overlap: ${x.el} on ${y.el}`)
  const code = els.find((x) => x.el === "qr"), action = els.find((x) => x.el === "cta")
  if (beat === "offer" && code && action && (code.top >= action.bottom || code.left < action.right - e)) out.push("code not beside the action")
  if (beat === "offer") return out
  const size = (name: string) => Math.max(0, ...els.filter((x) => x.el === name).flatMap((x) => x.words.filter((w) => !w.qr).map((w) => w.size)))
  const contactText = Math.max(size("agent"), size("cta"))
  if (!size("brokerage") || size("brokerage") < 0.5 * contactText) out.push("brokerage name: missing or under half the contact text")
  if (new Set(els.flatMap((x) => x.words.filter((w) => !w.qr).map((w) => Math.round(w.size)))).size > 3) out.push("more than three type sizes")
  const lum = (c: string) => { const [R, G, B] = (c.startsWith("#") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * R + 0.7152 * G + 0.0722 * B }
  for (const x of els) for (const w of x.words.filter((w) => !w.qr)) { const [hi, lo] = [lum(w.color), lum(x.bg ?? "#FFFFFF")].sort((p, q) => q - p); if ((hi + 0.05) / (lo + 0.05) < 4.5) out.push(`contrast: ${x.el}`) }
  const band = els.find((x) => x.el === "compliance")
  if (!band || !/Equal Housing Opportunity/.test(band.text)) out.push("no Equal Housing Opportunity")
  else {
    if (Math.min(...band.words.map((w) => w.size)) < 0.022 * frame.height - 0.5) out.push("compliance text under 2.2% of the height")
    if (shape === "wide" && band.top < 0.66) out.push("wide compliance band above the lower third")
    if (/^ai(_|$)/.test(photoSource ?? "") && !band.ai) out.push("AI photos without the disclosure")
  }
  return out
}

/** Every composition at every shape, on the boxes the browser measured. */
function outroCheck(rows: Array<{ id: string; placement: string; width: number; height: number; duration: number; frame: number; elements: OutroEl[] }>) {
  const HOLD = 105, STILL = 45
  for (const id of ["JustListedReel", "NewsletterDigestVideo"]) for (const placement of ["vertical_9x16", "square_1x1", "landscape_16x9"]) {
    const mine = rows.filter((x) => x.id === id && x.placement === placement)
    const at = (frame: (n: number) => number) => mine.find((x) => x.frame === frame(x.duration))
    const offer = at((n) => n - 150), card = at((n) => n - 80), still = at((n) => n - STILL - 1), last = at((n) => n - 1)
    const tag = `${id} ${placement}`
    const found = [offer, card, still, last].every((x) => (x?.elements.length ?? 0) > 0)
    check(`${tag}: the outro was measured`, found, { rows: mine.length })
    if (!found) continue
    check(`${tag}: the offer beat is price, action and code only, inside the zone`, offer!.elements.every((x) => ["price", "cta", "qr"].includes(x.el)) && outroDefects(offer!.elements, offer!, "offer", null).length === 0, outroDefects(offer!.elements, offer!, "offer", null))
    const d = outroDefects(last!.elements, last!, "card", "ai_generated_demo")
    check(`${tag}: the brand end card passes every rule`, d.length === 0 && last!.elements.every((x) => x.opacity > 0.99), d)
    const boxes = (x: { elements: OutroEl[] }) => JSON.stringify(x.elements.map((y) => [y.el, y.top, y.left, y.bottom, y.right, y.opacity]))
    check(`${tag}: nothing moves in the last 1.5 s`, boxes(still!) === boxes(last!))
  }
  check("the end card holds at least 3.5 s", ["JustListedReel", "NewsletterDigestVideo"].every((id) => new RegExp(`${id}: +\\{[^}]*outroFrames: (\\d+)`).test(readFileSync(join(ROOT, "lib/video/duration-model.ts"), "utf8")) && Number(new RegExp(`${id}: +\\{[^}]*outroFrames: (\\d+)`).exec(readFileSync(join(ROOT, "lib/video/duration-model.ts"), "utf8"))![1]) >= HOLD))
  // Controls: each rule fails on a deliberately bad layout.
  const word = (size: number, color = "rgb(255, 255, 255)") => [{ size, color, qr: false }]
  const el = (name: string, size: number, over: Partial<OutroEl> = {}): OutroEl => ({ el: name, top: 0.2, bottom: 0.3, left: 0.1, right: 0.6, opacity: 1, ai: true, text: "Equal Housing Opportunity", bg: "#0B101C", words: word(size), ...over })
  const rows5 = (n: number) => ({ top: 0.15 + n * 0.1, bottom: 0.23 + n * 0.1 })
  const good = [el("logo", 56, { words: [], ...rows5(0) }), el("brokerage", 72, rows5(1)), el("agent", 56, rows5(2)), el("cta", 56, rows5(3)), el("compliance", 43, rows5(4))]
  const tall = { width: 1080, height: 1920 }
  const fails = (els: OutroEl[], rule: RegExp) => outroDefects(els, tall, "card", "ai_generated_demo").some((x) => rule.test(x))
  const swap = (name: string, over: Partial<OutroEl>) => good.map((x) => (x.el === name ? { ...x, ...over } : x))
  check("control: the good layout passes", outroDefects(good, tall, "card", "ai_generated_demo").length === 0, outroDefects(good, tall, "card", "ai_generated_demo"))
  check("control: a box in the right 15% or bottom 35% fails", fails(swap("cta", { right: 0.95 }), /zone/) && fails(swap("compliance", { bottom: 0.9 }), /zone/))
  check("control: a fine-print brokerage name fails", fails(swap("brokerage", { words: word(20) }), /brokerage name/))
  check("control: grey on the dark ground fails contrast", fails(swap("compliance", { words: word(43, "rgb(80, 80, 90)") }), /contrast/))
  check("control: two elements on top of each other fail", fails(swap("cta", rows5(2)), /overlap/))
  check("control: a code wrapped under the action fails", outroDefects([el("cta", 56, rows5(1)), el("qr", 20, rows5(3))], tall, "offer", null).some((x) => /beside/.test(x)))
  check("control: a sixth element fails", fails([...good, el("extra", 56)], /count/))
  check("control: a band without Equal Housing fails", fails(swap("compliance", { text: "Sample" }), /Equal Housing/))
  check("control: AI photos without the disclosure fail", fails(swap("compliance", { ai: false }), /AI photos/))
  check("control: small compliance text fails", fails(swap("compliance", { words: word(24) }), /2\.2%/))
}

/** §s measures real boxes in a browser. Without one it says NOT MEASURED and counts nothing. */
async function s() {
  process.stdout.write("\n[s] 9:16 text boxes inside the Reels / Stories safe zone (top 14%, bottom 35%)\n")
  const { safeInsets } = await import("../lib/video/body-visual-model")
  const zone = safeInsets(1080, 1920)
  check("the 9:16 insets are the published zone", zone.top >= Math.floor(1920 * 0.14) && zone.bottom >= Math.floor(1920 * 0.35), zone)
  const browser = process.env.REMOTION_BROWSER ?? "/opt/pw-browsers/chromium"
  if (!existsSync(browser)) { process.stdout.write("  NOT MEASURED: no browser on this host (set REMOTION_BROWSER); the boxes were not checked\n"); return }
  const run = spawnSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "scripts/wave160-pilot-b-safe-zone.ts")], { env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=4096", REMOTION_BROWSER: browser }, encoding: "utf8", maxBuffer: 1e8 })
  outroCheck((run.stdout ?? "").split("\n").filter((l) => l.startsWith("ELEMENTS ")).map((l) => JSON.parse(l.slice(9))))
  const lines = (run.stdout ?? "").split("\n").filter((l) => l.startsWith("SAFEBOX ")).map((l) => JSON.parse(l.slice(8)) as { id: string; frame: number; boxes: Array<{ text: string; top: number; bottom: number; left: number; right: number; demo: boolean; caption?: boolean }> })
  // The offer beat holds the price, the action, the code, (a demo) its label and the spoken-word captions, which run
  // the whole narration window (test:video-duration-model). Any other words on that frame fail.
  const elements = (run.stdout ?? "").split("\n").filter((l) => l.startsWith("ELEMENTS ")).map((l) => JSON.parse(l.slice(9)) as { id: string; placement: string; frame: number; duration: number; elements: OutroEl[] })
  for (const e of elements.filter((x) => x.frame === x.duration - 150)) {
    const stray = lines.filter((l) => l.id === e.id && l.frame === e.frame && ((l as any).wide ? "landscape_16x9" : (l as any).square ? "square_1x1" : "vertical_9x16") === e.placement)
      .flatMap((l) => l.boxes.filter((b) => !b.demo && !b.caption && b.text !== "LOGO" && !e.elements.some((x) => x.text.includes(b.text))).map((b) => b.text))
    check(`${e.id} ${e.placement}: nothing else is written on the offer beat`, stray.length === 0, stray.slice(0, 4))
  }
  const { DELIVERY_RENDER_OPTIONS } = await import("../lib/video/stitch-graph")
  check("a 45 s render at the delivery cap fits the host's 50 MB", (parseFloat((DELIVERY_RENDER_OPTIONS as any).encodingMaxRate ?? "Infinity") * 45) / 8 + 1.2 < 50, DELIVERY_RENDER_OPTIONS)
  const rows = (f: string) => stripComments(readFileSync(join(ROOT, `app/api/internal/remotion/${f}/route.ts`), "utf8"))
  check("another frame shape gets the whole staged props: the listing row names its stored sidecar and the queue renderer reads it back; the newsletter row carries them", /audit_blobs: blobPath/.test(rows("render-just-listed")) && /audit_blobs[\s\S]{0,200}\.download\(blobPath\)/.test(rows("render-composition")) && /inputProps: \{\s*\.\.\.inputProps,\s*kind: "newsletter_digest"/.test(rows("render-newsletter-video")))
  check("both routes render the caption cues they staged after selecting the composition", ["render-just-listed", "render-newsletter-video"].every((f) => /composition: \{ \.\.\.composition, props: \{ \.\.\.composition\.props, \.\.\.inputProps \} \}/.test(rows(f))))
  const outside = (b: { top: number; bottom: number }) => b.top < 0.14 - 0.002 || b.bottom > 0.65 + 0.002
  check("control: a box in the bottom 35% is called outside", outside({ top: 0.7, bottom: 0.72 }) && !outside({ top: 0.5, bottom: 0.52 }))
  for (const id of ["JustListedReel", "NewsletterDigestVideo"]) {
    const boxes = lines.filter((l) => l.id === id && !(l as any).wide && !(l as any).square).flatMap((l) => l.boxes.map((b) => ({ ...b, frame: l.frame })))
    check(`${id}: the probe found the brokerage name and the text of its frames`, boxes.length > 15 && boxes.some((b) => /Harborline/.test(b.text)), { n: boxes.length, err: (run.stderr ?? "").slice(-400) })
    const first = Math.min(...boxes.map((b) => b.frame)), last = Math.max(...boxes.map((b) => b.frame))
    check(`${id}: the logo is on the cover frame and the end card`, [first, last].every((f) => boxes.some((b) => b.frame === f && b.text === "LOGO")))
    const frames = [...new Set(boxes.map((b) => b.frame))]
    const clash = boxes.filter((d) => d.demo).flatMap((d) => boxes.filter((b) => !b.demo && b.frame === d.frame && b.left < d.right && b.right > d.left && b.top < d.bottom && b.bottom > d.top).map((b) => ({ frame: d.frame, over: b.text })))
    check(`${id}: every measured frame carries the demo label, and nothing sits on it`, frames.length > 5 && frames.every((f) => boxes.some((b) => b.frame === f && b.demo)) && clash.length === 0, clash.slice(0, 4))
    const bad = boxes.filter(outside)
    check(`${id}: no text box enters the top 14% or bottom 35%`, boxes.length > 0 && bad.length === 0, bad.slice(0, 4))
  }
  // Wide frames: the header line must be clear of everything on every measured frame.
  const wideLines = lines.filter((l) => (l as any).wide)
  const over = wideLines.flatMap((l) => l.boxes.filter((d) => d.demo).flatMap((d) => l.boxes.filter((b) => !b.demo && b.left < d.right && b.right > d.left && b.top < d.bottom && b.bottom > d.top).map((b) => ({ frame: l.frame, over: b.text }))))
  check("16:9: nothing sits on the demo header line (the section highlights included)", wideLines.length >= 10 && over.length === 0, over.slice(0, 4))
}

// r9: one narration line per shot, shots cut to those words, and the trim's limiter.
async function sectionR() {
  const src = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"))
  const { listingShotLines, marketShotLines } = await import("../lib/video/script-structure")
  const { shotCutFrames } = await import("../lib/video/caption-plan")
  const names = ["setting from above", "entry", "great room", "kitchen", "primary bedroom", "primary bath"]
  const lines = listingShotLines({ address: "1 A St", city_state: "B, ST", price: "$1", bedrooms: "4", bathrooms: "3", sqft: "2,600" }, "Just listed", names, "DM me to tour.")
  check("listing: one line per shot, in shot order, and no unlisted feature", lines.length === 9 && names.every((n, i) => lines[i + 1].startsWith(`The ${n}.`)) && !/pool/i.test(lines.join(" ")), lines)
  const figs = [{ key: "median_sale_price", value: "$5" }]
  check("market: a change is spoken only when both periods exist", !/year earlier/.test(marketShotLines({ area: "B", figures: figs }).join(" ")) && /up 4\.2% from a year earlier/.test(marketShotLines({ area: "B", figures: [...figs, { key: "price_12m", value: "+4.2%" }] }).join(" ")))
  const cues = lines.map((text, i) => ({ text, fromFrame: i * 70 }))
  const cuts = shotCutFrames(cues, names.slice(1))
  check("each shot cuts on the cue that names it (the kitchen on 'The kitchen')", !!cuts && cuts.every((f, i) => cues.find((c) => c.fromFrame === f)!.text.includes(names[i + 1])), cuts)
  // PB r14: the cut is the NAMING WORD of the alignment, never the cue's start and never a neighbour's.
  const { buildCaptionPlan, PHOTO_WIPE_FRAMES } = await import("../lib/video/caption-plan")
  const characters = [...lines.join(" ")]
  const alignment = { characters, character_start_times_seconds: characters.map((_, i) => i * 0.07), character_end_times_seconds: characters.map((_, i) => i * 0.07 + 0.07) }
  const timed = buildCaptionPlan(alignment, 3000, 30, { maxWordsPerCue: 6, phrases: true }).cues
  const spoken = lines.join(" ")
  const truth = names.slice(1).map((n) => Math.round((spoken.indexOf(`The ${n}.`) + 4) * 0.07 * 30))
  const lands = (got: number[] | null) => !!got && got.length === truth.length && got.every((f, i) => f <= truth[i] && truth[i] - f <= PHOTO_WIPE_FRAMES)
  const onAlignment = shotCutFrames(timed, names.slice(1))?.map((f) => f - PHOTO_WIPE_FRAMES) ?? null
  check("every cut starts at most 3 frames before the word that names its photo, never after it", PHOTO_WIPE_FRAMES <= 3 && lands(onAlignment), { onAlignment, truth })
  const cueStart = (f: number) => timed.findIndex((c, i) => c.fromFrame <= f && (timed[i + 1]?.fromFrame ?? 1e9) > f)
  check("control: cuts shifted by one cue are caught", !lands(onAlignment!.map((f) => timed[cueStart(f) + 1]?.fromFrame ?? f + 90)) && !lands(onAlignment!.map((f) => timed[Math.max(0, cueStart(f) - 1)].fromFrame)))
  const { buildPromoProps } = await import("../lib/video/promo-composition")
  const labelled = buildPromoProps({ choice: { compositionId: "JustListedReel" }, facts: { address: "1 A St", city_state: "B, ST", price: "$1", images: ["a", "b"], photoLabels: { b: "entry" } }, brand: {}, voiceoverUrl: null, qrCodeDataUrl: null, qrCaption: "", hook: "Just listed" } as never)
  check("the reel is told what each photo shows (buildPromoProps carries photoLabels)", (labelled.inputProps as { photoLabels?: Record<string, string> }).photoLabels?.b === "entry", labelled.compositionId)
  check("control: a name the narration never says gives no word cuts", shotCutFrames(cues, ["pool"]) === null)
  check("source: the composition cuts on those frames", /shotCutFrames\(props\.captionsCues/.test(src("remotion/JustListedReel.tsx")))
  check("source: lines spoken over a held cover are lifted above its title", /frame < coverCaptionsUntil \? 30/.test(src("remotion/JustListedReel.tsx")))
  check("source: both writing prompts carry the fair-housing floor", ["render-just-listed", "render-newsletter-video"].every((r) => /\$\{FAIR_HOUSING_WRITING_FLOOR\.join/.test(src(`app/api/internal/remotion/${r}/route.ts`))))
  // The limiter, on real files (the mixer's trim applies exactly this filter).
  const { masterTrimFilter, masterTrimGainDb } = await import("../lib/remotion/music-filter-graph")
  const ffmpeg = (await import("ffmpeg-static")).default as unknown as string
  const { execFileSync, spawnSync } = await import("node:child_process")
  const { mkdtempSync } = await import("node:fs")
  const dir = mkdtempSync("/tmp/w160-lim-")
  const make = (name: string, expr: string) => { execFileSync(ffmpeg, ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=8", "-f", "lavfi", "-i", `aevalsrc=${expr}:d=8:s=48000`, "-shortest", "-c:a", "aac", `${dir}/${name}.mp4`]); return readFileSync(`${dir}/${name}.mp4`) }
  const meter = (b: Buffer) => { writeFileSync(`${dir}/m.mp4`, b); const e = spawnSync(ffmpeg, ["-nostats", "-i", `${dir}/m.mp4`, "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr.toString(); const t = e.slice(e.lastIndexOf("Summary:")); return { i: Number(/I:\s*(-?[\d.]+)/.exec(t)?.[1]), tp: Number(/Peak:\s*(-?[\d.]+)/.exec(t)?.[1]) } }
  const trim = (name: string, b: Buffer) => { const m = meter(b); const x = { integratedLufs: m.i, truePeakDbtp: m.tp }; const t = masterTrimFilter(x, masterTrimGainDb(x)); if (!t.filter) return { ...t, out: b }; execFileSync(ffmpeg, ["-y", "-v", "error", "-i", `${dir}/${name}.mp4`, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", t.filter, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", `${dir}/${name}-out.mp4`]); return { ...t, out: readFileSync(`${dir}/${name}-out.mp4`) } }
  const hot = trim("hot", make("hot", "'0.12*sin(2*PI*440*t)+0.75*sin(2*PI*997*t)*lt(mod(t\\,1)\\,0.001)'"))
  const h = meter(hot.out)
  check("limiter: a peak-capped programme reaches -14 LUFS with true peak at or under -1 dBTP", h.tp <= -1 && Math.abs(h.i + 14) <= 1, { ...h, gain: hot.gainDb, filter: hot.filter })
  const s0 = trim("silent", make("silent", "0"))
  check("limiter: a silent input is left untouched", s0.filter === null && s0.gainDb === 0)
  check("source: the mixer's trim runs that filter", /masterTrimFilter\(measured, /.test(src("lib/remotion/music-mixer.ts")))
}

// The demo path: admitted only for the demo tenant and marked images; labelled; never published.
async function sectionD() {
  const src = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"))
  const brand = await import("../lib/video/reel-brand")
  const { isDemoTenant } = await import("../lib/platform/demo-tenant")
  const ai = (source: string) => [{ url: "https://example.test/a.jpg", source, label: "kitchen", detail: "has a waterfall island" }]
  const refused = (photos: unknown, demo: boolean) => { try { brand.listingPhotoFrames(photos, [], { demo }); return false } catch { return true } }
  check("demo: a non-demo tenant with AI photos is refused", refused(ai("ai_generated_demo"), false))
  check("demo: the demo tenant admits photos marked ai_generated_demo, with their label and fact", !refused(ai("ai_generated_demo"), true) && brand.listingPhotoFrames(ai("ai_generated_demo"), [], { demo: true }).photoDetails["https://example.test/a.jpg"] === "has a waterfall island")
  check("demo: the demo tenant refuses any other AI mark", refused(ai("ai_generated"), true))
  const { startFakeRest } = await import("./wave160-pilot-b-fake-rest")
  const D = "00000000-0000-4000-8000-0000000000d1", R = "00000000-0000-4000-8000-0000000000e1"
  const rest = await startFakeRest({ brokerages: [{ id: D, is_demo: true }, { id: R, is_demo: false }] })
  const svc = (await import("../lib/supabase/service")).createServiceClient()
  check("demo: the flag reads true for the demo tenant and false otherwise", (await isDemoTenant(svc, D)) === true && (await isDemoTenant(svc, R)) === false)
  const { publishToSocialPlatform } = await import("../lib/social/publisher")
  const sent = await publishToSocialPlatform("no-such-platform", { content: "x", mediaUrls: ["https://example.test/demo.mp4"], accessToken: "none", accountId: "none" } as any, { brokerageId: D })
  check("demo: publishing a demo tenant's video is refused with the reason", sent.success === false && sent.error === brand.DEMO_PUBLISH_REFUSAL, sent.error)
  rest.close()
  const just = src("app/api/internal/remotion/render-just-listed/route.ts"), news = src("app/api/internal/remotion/render-newsletter-video/route.ts")
  check("source: both routes label every demo render and take the flag from the tenant row", [just, news].every((t) => /isDemoTenant\(svc/.test(t) && /photoSource[":= ]+"ai_generated_demo"/.test(t)))
  check("source: the scheduler never drafts a demo reel", /demo_tenant_never_published/.test(src("app/api/cron/listing-promo-social-publish/route.ts")))
  const { listingShotLines } = await import("../lib/video/script-structure")
  const fx = JSON.parse(readFileSync(join(ROOT, "scripts/wave160-pilot-b-listing-fixture.json"), "utf8"))
  const lines = listingShotLines(fx.facts, "Just listed", fx.shots, "Book your private tour.")
  const words = lines.join(" ").split(/\s+/).length
  // The product's own lines must pass the product's own render-time gate (the them-first ratio the route enforces).
  const { evaluateThemFirstFocus } = await import("../lib/compliance-rules/rule-evaluators")
  const { marketShotLines } = await import("../lib/video/script-structure")
  const route = src("app/api/internal/remotion/render-just-listed/route.ts")
  const cta = /sold \? "([^"]+)" : "([^"]+)", sold \?/.exec(route)
  const drafts = [...(cta ? [cta[1], cta[2]] : []).map((c) => listingShotLines(fx.facts, "Just listed", fx.shots, c).join(" ")), marketShotLines({ area: "B", figures: [{ key: "median_sale_price", value: "$5" }] } as any).join(" ")]
  check("the authored listing and market lines pass the them-first gate", drafts.length === 3 && drafts.every((d) => evaluateThemFirstFocus(d).overall_score >= 0.6), drafts.map((d) => evaluateThemFirstFocus(d).overall_score))
  check("control: the same facts with no line to the viewer fail it", evaluateThemFirstFocus("The entry has oak. DM me to tour.").overall_score < 0.6)
  check("listing: every shot's line names its room and carries the listing's fact, 60-70 words", fx.shots.every((s: any, i: number) => lines[i + 1] === `The ${s.label} ${s.detail}.`) && words >= 60 && words <= 70, { words, lines })
}

// The spoken-text step and a person's own narration.
async function sectionT() {
  const src = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"))
  const { toSpokenText } = await import("../lib/voice/spoken-values")
  const spoken = toSpokenText("Just listed in Sampleton, ST. 2,600 sq ft, 3 baths. Offered at $849,000. Up 4.2% since 2024. Call (555) 010-0148. DM me to tour.")
  check("spoken: state code dropped, figures and prices said in words, phone and year left alone", spoken === "Just listed in Sampleton. Two thousand six hundred square feet, three baths. Offered at eight hundred forty-nine thousand dollars. Up four point two percent since 2024. Call (555) 010-0148. Message me to tour.", spoken)
  check("source: every synthesis goes through the spoken step", /toSpokenText\(text\)/.test(src("lib/video/reel-voiceover.ts")))
  const v = await import("../lib/video/reel-voiceover")
  const words = spoken.split(" ").map((text, i) => ({ text, start: i, end: i + 0.5 }))
  const script = "Just listed in Sampleton, ST. 2,600 sq ft, 3 baths. Offered at $849,000. Up 4.2% since 2024. Call (555) 010-0148. DM me to tour."
  const store = (files: Record<string, string>, failure?: string) => ({ storage: { from: () => ({ download: async (p: string) => failure ? { data: null, error: { message: failure } } : files[p] ? { data: new Blob([files[p]]), error: null } : { data: null, error: { message: "Object not found" } }, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://example.test/${p}` } }) }) } })
  const manifest = (w: unknown) => ({ [v.suppliedNarrationPath("b1", "t1", "json")]: JSON.stringify({ script, words: w, audio: "b1/narration/t1.mp3" }) })
  const got = await v.loadSuppliedNarration(store(manifest(words)), "b1", "t1")
  check("supplied: the tenant's recording is spoken with its timings", !!got && got.url.endsWith("b1/narration/t1.mp3") && (got.durationSeconds ?? 0) > 1)
  check("supplied: another tenant finds nothing", (await v.loadSuppliedNarration(store(manifest(words)), "b2", "t1")) === null)
  const refuses = async (s: ReturnType<typeof store>) => v.loadSuppliedNarration(s, "b1", "t1").then(() => false, () => true)
  check("supplied: words that say something else are refused", await refuses(store(manifest([{ text: "Hello", start: 0, end: 1 }]))))
  check("supplied: a failed read is refused, not treated as absent", await refuses(store({}, "permission denied")))
  const upload = src("app/actions/twin-studio-upload.ts")
  check("source: the upload takes the tenant from the session, gates the file and checks the target's owner", /uploadNarrationRecording[\s\S]*resolveWriteContextForTenant\(\)[\s\S]*gateBase64Upload\(VOICE_BUCKET[\s\S]*\.eq\("brokerage_id", ctx\.brokerageId\)[\s\S]*isAdminOrBroker/.test(upload))
  check("source: the listing create flow and the newsletter list both mount the one upload control", /<NarrationRecordingUpload target="listing_promo" targetId=\{promoId\}/.test(src("app/dashboard/listings/[id]/media/components/video-panel.tsx")) && /<NarrationRecordingUpload target="newsletter"/.test(src("app/dashboard/marketing/studio/marketing-studio-client.tsx")) && /uploadNarrationRecording\(\{ target, targetId,/.test(src("app/components/video/narration-recording-upload.tsx")))
  check("source: both routes speak it", ["render-just-listed", "render-newsletter-video"].every((r) => /supplied \?\? await/.test(src(`app/api/internal/remotion/${r}/route.ts`))))
}

/** One end card everywhere; the paid cut holds 2 s; nothing sits mid-frame. */
async function x() {
  process.stdout.write("\n[x] one end card, its 2 s ad variant, no mid-frame badge\n")
  const code = (rel: string) => stripComments(readFileSync(join(ROOT, rel), "utf8"))
  const reels = ["AffordabilitySnapshot", "AgentExplainer", "AgentTalkingHead", "CMA", "ComingSoon", "EquityReport", "ExplainerAnim", "JustListed", "JustListedReelHorizontal", "JustListedReelSquare", "JustSoldReelSquare", "MarketUpdate", "NeighborhoodSpotlight", "OpenHouseAnnounce", "Testimonial", "PhotoWalkthrough", "TeammateExplainer", "PartnersMeeting", "MemoryVideo"]
    .map((n) => `remotion/${/Reel/.test(n) ? n : `${n}Reel`}.tsx`).concat("remotion/NewsletterDigestVideo.tsx")
  const own = reels.filter((f) => !/<EndCard\b/.test(code(f)) || /<QrOutroBadge\b/.test(code(f)))
  check(`all ${reels.length} reels close on the one EndCard and type no outro of their own`, own.length === 0, own)
  const mid = ["remotion/JustListedReel.tsx", "remotion/PhotoWalkthroughReel.tsx"].filter((f) => /<EqualHousingMark\b/.test(code(f)))
  check("the tour reels carry no mid-frame Equal Housing badge (the end card's band carries it)", mid.length === 0, mid)
  const { planPlacementSet } = await import("../lib/video/media-variant-contract")
  const { compositionBookends, adTrimFrames } = await import("../lib/video/duration-model")
  const brand = { brokerageName: "Harborline Realty (Sample)", licenseLine: "License SAMPLE-000", showEhoMark: true }
  const plan = (id: string) => planPlacementSet({ compositionId: id, inputProps: { captionScript: "Book your private tour.", hook: "See inside this home" }, brand } as any) as any
  const ad = plan("JustListedReel")
  check("planPlacementSet accepts the listing reel's ad variant: 2 s end card, every job marked adCut", ad.ok && ad.brandOutroSeconds <= 2 && ad.jobs.length === 4 && ad.jobs.every((j: any) => j.inputProps?.adCut === true), ad.refused)
  check("the organic video keeps the 4 s end card", compositionBookends("JustListedReel").outroFrames === 120 && adTrimFrames("JustListedReel", {}) === 0)
  const long = plan("ProductPromoReel")
  check("a composition without the ad variant is still refused", !long.ok && long.jobs.length === 0 && long.refused.some((r: string) => /end card runs 4s/.test(r)), long.refused)
  const { masterTrimGainDb, masterTrimFilter } = await import("../lib/remotion/music-filter-graph")
  const over = { integratedLufs: -14.2, truePeakDbtp: -0.8 }, trim = masterTrimFilter(over, masterTrimGainDb(over))
  check("a master on target whose true peak is over -1 dBTP is turned down under it", trim.gainDb <= -0.3 && over.truePeakDbtp + trim.gainDb <= -1, trim)
  check("a demo listing cut, which is never stitched, gets its music bed at the finish", /musicAfterStitch: hybrid && !demo,/.test(code("app/api/internal/remotion/render-just-listed/route.ts")))
  const { renderedCompositionSeconds } = await import("../lib/video/duration-model")
  const { geometryFor } = await import("../lib/remotion/composition-geometry")
  const geo = { composition_id: "JustListedReel", ...geometryFor("JustListedReel")! }
  check("the finish times an ad cut 2 s shorter, so its music fade lands inside the file", renderedCompositionSeconds(geo, {}) - renderedCompositionSeconds(geo, { adCut: true }) === 2)
  const card = code("remotion/components/EndCard.tsx")
  check("the ad card drops the agent row, the action and the code", /!mlsClean && !ad && \(/.test(card))
}

/** The narrator circle: at the bottom, on its own side, never over words (rendered at 9:16, 1:1 and 16:9). */
async function y() {
  process.stdout.write("\n[y] the narrator circle at the bottom, clear of every word, at all three shapes\n")
  type Box = { left: number; right: number; top: number; bottom: number }
  const overlaps = (a: Box, b: Box) => a.left < b.right - 0.002 && a.right > b.left + 0.002 && a.top < b.bottom - 0.002 && a.bottom > b.top + 0.002
  check("CONTROL: a planted caption over the circle is caught, and one beside it is not", overlaps({ left: 0.06, right: 0.3, top: 0.5, bottom: 0.65 }, { left: 0.2, right: 0.8, top: 0.6, bottom: 0.63 }) && !overlaps({ left: 0.06, right: 0.3, top: 0.5, bottom: 0.65 }, { left: 0.34, right: 0.8, top: 0.6, bottom: 0.63 }))
  const { narratorCorner } = await import("../lib/video/body-visual-model")
  check("9:16 puts the circle bottom-left; square and landscape bottom-right", narratorCorner(1080, 1920) === "bottom-left" && narratorCorner(1080, 1080) === "bottom-right" && narratorCorner(1920, 1080) === "bottom-right")
  const browser = process.env.REMOTION_BROWSER ?? "/opt/pw-browsers/chromium"
  if (!existsSync(browser)) { process.stdout.write("  NOT MEASURED: no browser on this host (set REMOTION_BROWSER)\n"); return }
  const run = spawnSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "scripts/wave160-pilot-b-narrator-proof.ts")], { env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=4096", REMOTION_BROWSER: browser }, encoding: "utf8", maxBuffer: 1e8 })
  const rows = (run.stdout ?? "").split("\n").filter((l) => l.startsWith("PIP ")).map((l) => JSON.parse(l.slice(4)) as { id: string; placement: string; keyed: boolean; width: number; narrator: Box | null; boxes: Array<Box & { text: string }>; behind: number[] | null })
  check("27 renders measured (8 reels, 3 shapes, and the ringed circle on one)", rows.length === 27, (run.stderr ?? "").slice(-300))
  const hits = rows.flatMap((r) => !r.narrator ? [`${r.id} ${r.placement}: no circle`] : r.boxes.filter((b) => b.text !== "LOGO" && b.text !== "J" && !(r.id === "PartnersMeetingReel" && b.text.startsWith("Jordan")) && /* the circle's own name tag */ overlaps(r.narrator!, { ...b, left: b.left / r.width, right: b.right / r.width })).map((b) => `${r.id} ${r.placement}: ${b.text.slice(0, 30)}`))
  check("no caption, chip, figure or disclosure line runs under the circle", rows.length > 0 && hits.length === 0, hits.slice(0, 6))
  const black = rows.filter((r) => r.keyed && (!r.behind || r.behind.every((v) => v < 3))).map((r) => `${r.id} ${r.placement}`)
  check("behind a keyed presenter is the composition, not black (VP9 alpha under gl swangle)", rows.length > 0 && black.length === 0, black)
}

/** Every composition that can show a generated presenter prints the Studio's AI line; real footage prints none. */
async function sectionA() {
  process.stdout.write("\n[a] a generated presenter is always labelled, on all 13 compositions at three shapes\n")
  const { presenterDisclosureOf, STUDIO_AI_PRESENTER_DISCLOSURE, PRESENTER_DISCLOSURE_WHEN_UNSTATED } = await import("../lib/remotion/composition-geometry")
  check("a clip with no presenter staged is said to be AI; a stock face gets the Studio's sentence", presenterDisclosureOf({ avatarVideoUrl: "https://x/a.webm" }) === PRESENTER_DISCLOSURE_WHEN_UNSTATED && presenterDisclosureOf({ presenter: { mode: "ai_stock" } }) === STUDIO_AI_PRESENTER_DISCLOSURE)
  check("control: real footage, no clip and no presenter, needs no line", presenterDisclosureOf({ agentPhotoUrl: "https://x/p.jpg" }) === null && presenterDisclosureOf({ avatarVideoUrl: null }) === null)
  const shows = readdirSync(join(ROOT, "remotion")).filter((f) => f.endsWith(".tsx") && /<AvatarPIP\b|<ListingPresentationSlide\b[^>]*avatarVideoUrl=\{(?!null)/.test(stripComments(readFileSync(join(ROOT, "remotion", f), "utf8")))).map((f) => f.replace(".tsx", ""))
  const listed = /\? "(AgentExplainerReel,[A-Za-z,]+)"/.exec(readFileSync(join(ROOT, "scripts/wave160-pilot-b-narrator-proof.ts"), "utf8"))?.[1].split(",") ?? []
  check(`every composition that mounts a presenter is rendered below (${shows.length})`, shows.length >= 12 && shows.every((c) => listed.includes(c)), shows.filter((c) => !listed.includes(c)))
  const browser = process.env.REMOTION_BROWSER ?? "/opt/pw-browsers/chromium"
  if (!existsSync(browser)) { process.stdout.write("  NOT MEASURED: no browser on this host (set REMOTION_BROWSER)\n"); return }
  const run = spawnSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "scripts/wave160-pilot-b-narrator-proof.ts")], { env: { ...process.env, W160_PB_LABEL: "1", NODE_OPTIONS: "--max-old-space-size=4096", REMOTION_BROWSER: browser }, encoding: "utf8", maxBuffer: 1e8 })
  type Row = { id: string; placement: string; variant: string; width: number; height: number; boxes: Array<{ text: string; top: number; bottom: number; left: number; right: number }> }
  const rows = (run.stdout ?? "").split("\n").filter((l) => l.startsWith("PIP ")).map((l) => JSON.parse(l.slice(4)) as Row)
  check("130 renders measured (13 compositions, 3 shapes, 3 cases, plus 9:16 with no placement named)", rows.length === 130, { got: rows.length, err: (run.stderr ?? "").slice(-300) })
  const line = (r: Row) => r.boxes.find((b) => b.text.startsWith("AI presenter:"))
  const at = (r: Row) => `${r.id} ${r.placement} ${r.variant}`
  const missing = rows.filter((r) => r.variant !== "real" && !line(r)).map(at)
  check("the line is in the frame wherever the presenter is generated", rows.length > 0 && missing.length === 0, missing.slice(0, 8))
  const unsafe = rows.filter((r) => r.variant !== "real" && r.height > r.width).filter((r) => { const b = line(r); return !b || b.top < 0.13 || b.bottom > 0.65 }).map(at)
  check("9:16: the line is inside the platform safe band", rows.length > 0 && unsafe.length === 0, unsafe.slice(0, 8))
  const hit = rows.filter((r) => r.variant !== "real").flatMap((r) => { const b = line(r); return !b ? [] : r.boxes.filter((o) => o !== b && !b.text.includes(o.text) && o.text !== "LOGO" && o.left < b.right - 2 && o.right > b.left + 2 && o.top < b.bottom - 0.002 && o.bottom > b.top + 0.002).map((o) => `${at(r)}: ${o.text.slice(0, 30)}`) })
  check("the line runs into no other text", rows.length > 0 && hit.length === 0, hit.slice(0, 8))
  const extra = rows.filter((r) => r.variant === "real" && line(r)).map(at)
  check("control: a real-footage reel carries no AI line", rows.length > 0 && extra.length === 0, extra.slice(0, 8))
}

const SECTIONS: Record<string, () => Promise<void>> = { a: sectionA, y, x, d: sectionD, t: sectionT, r: sectionR, l, m, n, o, p, s, v, w }
const CONTROLS: Array<[string, string, string, string]> = [
  ["a", "remotion/components/AdPlacementChrome.tsx", "{disclosure && (", "{false && ("],
  ["r", "lib/video/caption-plan.ts", "s.at <= at + 4)!.frame", "s.at <= at - 1)!.frame"],
  ["r", "lib/video/promo-composition.ts", "photoLabels:   i.facts.photoLabels,", ""],
  ["y", "lib/video/body-visual-model.ts", '(height / width >= 1.7 ? "bottom-left" : "bottom-right")', '(height / width >= 1.7 ? "top-left" : "bottom-right")'],
  ["x", "lib/video/duration-model.ts", "return (plan.durationInFrames - adTrimFrames(composition.composition_id, props)) / Math.max(1, plan.fps)", "return plan.durationInFrames / Math.max(1, plan.fps)"],
  ["x", "app/api/internal/remotion/render-just-listed/route.ts", "musicAfterStitch: hybrid && !demo,", "musicAfterStitch: hybrid,"],
  ["x", "lib/remotion/music-filter-graph.ts", "if (measured.truePeakDbtp > m.truePeakDbtp) return", "if (false) return"],
  ["x", "lib/video/media-variant-contract.ts", "compositionBookends(master.compositionId, { adCut: true })", "compositionBookends(master.compositionId)"],
  ["x", "remotion/MarketUpdateReel.tsx", "<EndCard\n", "<QrOutroBadge\n"],
  ["t", "lib/voice/spoken-values.ts", ".replace(/\\bDM me\\b/g, \"message me\")", ""],
  ["d", "lib/social/publisher.ts", "return { success: false, platform, error: DEMO_PUBLISH_REFUSAL }", "void DEMO_PUBLISH_REFUSAL"],
  ["r", "lib/remotion/music-filter-graph.ts", "const gainDb = limited ? wanted : capped", "const gainDb = capped"],
  ["r", "lib/video/caption-plan.ts", "out.push([...starts].reverse().find((s) => s.at <= at + 4)!.frame)", "out.push(0)"],
  ["s", "remotion/NewsletterDigestVideo.tsx", "paddingTop: safe.top + Math.round(height * 0.08), paddingBottom: safe.bottom + Math.round(height * 0.08), justifyContent", "paddingTop: 0, paddingBottom: \"40%\", justifyContent"],
  ["p", "lib/video/reel-brand.ts", "if (!opts.demo && sources.some", "if (opts.demo && sources.some"],
  ["v", "lib/video/promo-approval-loop.ts", "if (!reelBrand.logoUrl) return", "if (reelBrand.logoUrl === undefined) return"],
  ["n", "lib/video/caption-plan.ts", "if (natural) return clausesOf(words).flatMap((c) => splitClause(c, maxWords))", "if (natural) return clausesOf(words).flatMap((c) => [c.slice(0, maxWords), c.slice(maxWords)].filter((x) => x.length))"],
  ["p", "lib/video/cinema-finish.ts", 'if (own === "newsreader") return', 'if (own === "newsreader-off") return'],
  ["n", "lib/video/cinema-finish.ts", "tailFadeSeconds: poster ? 0 : 0.5,", "tailFadeSeconds: 0.5,"],
  ["m", "app/api/internal/remotion/render-newsletter-video/route.ts", "if (!marketFigures) throw", "if (marketFigures === undefined) throw"],
  ["v", "lib/video/promo-approval-loop.ts", "if (!(policy.asset_manager.max_renders_per_campaign > 0)) return { consumptionId: null }", "if (!(policy.asset_manager.max_renders_per_campaign > 0)) return false"],
  ["o", "lib/video/promo-approval-loop.ts", "loadPlatformHalt(svc, { strict: true })", "loadPlatformHalt(svc)"],
  ["o", "lib/video/promo-approval-loop.ts", "loadTenantAutonomyHalt(brokerageId, svc, { strict: true })", "loadTenantAutonomyHalt(brokerageId, svc)"],
  ["m", "lib/kernel/newsletter/assemble.ts", "label: f.label, value: f.value,", "label: f.label, value: String(f.raw),"],
  ["m", "app/api/internal/remotion/render-newsletter-video/route.ts", "videoMarketFigures(camp.content)", "null"],
  ["n", "lib/video/caption-plan.ts", "while (at > 0 && NUMBER_WORD.test(bare(words[at - 1].text))) at--", ""],
  ["n", "lib/video/duration-model.ts", 'NewsletterDigestVideo:     { purpose: "newsletter", host: "voiceover", introFrames: 60, outroFrames: 120,', 'NewsletterDigestVideo:     { purpose: "newsletter", host: "voiceover", introFrames: 60, outroFrames: 60,'],
  ["v", "lib/video/promo-approval-loop.ts", 'if (project.approval_status !== "approved") continue', ""],
  ["v", "lib/video/promo-approval-loop.ts", "if (!(await approverAllowed(svc, project))) {", "if (!project) {"],
  ["v", "lib/video/promo-approval-loop.ts", "if (await promoAiHalted(svc, project.brokerage_id)) return false", ""],
  ["v", "lib/video/promo-approval-loop.ts", "if (age >= PROMO_ESCALATE_HOURS) {", "if (age < 0) {"],
  ["v", "lib/marketing/content-winner.ts", "if (loser) {", "if (!loser) {"],
  ["v", "lib/video/listing-promo-reactor.ts", 'approval_status: "pending_review",', 'approval_status: "approved",'],
  ["v", "app/api/internal/remotion/render-just-listed/route.ts", "if (!scriptApproval?.by) {", "if (!promo) {"],
  ["w", "lib/video/director-content.ts", "...(id.agentPhotoUrl ? { agentPhotoUrl: id.agentPhotoUrl } : {}),", ""],
  ["w", "lib/video/director-content.ts", "...(id.agentName ? { agentName: id.agentName } : {}),", ""],
  ["w", "lib/video/cinema-finish.ts", "headFadeSeconds: poster ? 0 : 0.35,", "headFadeSeconds: 0.35,"],
]

async function main() {
  if (ONLY) { await SECTIONS[ONLY](); process.exit(failed ? 1 : 0) }
  for (const k of Object.keys(SECTIONS)) await SECTIONS[k]().catch((e) => check(`section ${k} ran to the end`, false, String(e?.message ?? e)))
  console.log("\n[controls] each defect put back turns its section red")
  for (const [section, file, fixed, broken] of CONTROLS) {
    const path = join(ROOT, file)
    const original = readFileSync(path, "utf8")
    if (!original.includes(fixed)) { check(`control ${section}: the mutated line is still in ${file}`, false, fixed); continue }
    try {
      writeFileSync(path, original.replace(fixed, broken))
      const r = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env: { ...process.env, W160_PB_ONLY: section }, encoding: "utf8" })
      check(`control ${section} (${file}): red with the defect back`, r.status === 1 && /✗/.test(r.stdout), { status: r.status, out: r.stdout.slice(-300), err: r.stderr.slice(-300) })
    } finally { writeFileSync(path, original) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
