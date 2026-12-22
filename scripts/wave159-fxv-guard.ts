/**
 * scripts/wave159-fxv-guard.ts (npm run test:wave159-fxv)
 *
 * Wave 159 round QZ — three vocabulary defects lane FX found while seeding the capture fixtures. Each rule is held
 * against the live CHECK vocabulary cache (scripts/check-vocabularies.ts), not against a spelling typed here.
 *
 *   V1  Ads: ad_campaigns_status_check stores a running campaign as 'live'. The dashboard counted and filtered on
 *       'active', which is never written, so its "Active" tab always read 0; 'ended' and 'failed' had no style and fell
 *       back to the draft look. Rule: every status the dashboard counts or tabs on is an allowed status, and every
 *       allowed status has a style.
 *   V2  Pattern accuracy: pattern_predictions.outcome allows 'pending' and is nullable with no default. The pending count
 *       read only NULL. Rule: the pending count includes NULL and every allowed outcome that is not a verdict.
 *   V3  messages.sender_type had two spellings for an AI-authored message ('ai' and 'ai_assistant'); each inbox read only
 *       one, and the reply-gap average did not count 'ai' as the agent side. Rule: no writer or reader in app/ or lib/
 *       names 'ai_assistant' as a sender_type, and a contact → 'ai' reply is measured.
 *
 * Source scans read comments stripped and strings kept (the token IS a string literal), per CLAUDE.md §2.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159FXV_ROOT || process.cwd()
let pass = 0, fail = 0
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  ✓ ${name}`) } else { fail++; console.log(`  ✗ ${name}${detail ? `\n      ${detail}` : ""}`) }
}
const src = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))

// ── V1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nV1 · the ads dashboard speaks ad_campaigns_status_check")
const allowedAd = new Set(CHECK_VOCABULARIES.ad_campaigns?.status ?? [])
check("the vocabulary cache holds ad_campaigns.status (a missing cache entry would make this guard vacuous)", allowedAd.size >= 5, [...allowedAd].join(","))
const adsPath = "app/dashboard/campaigns/ads/ads-dashboard-client.tsx"
const ads = src(adsPath)
const countsBlock = ads.slice(ads.indexOf("const statusCounts"), ads.indexOf("}", ads.indexOf("const statusCounts")))
const counted = [...countsBlock.matchAll(/c\.status === "([a-z_]+)"/g)].map((m) => m[1])
const tabs = [...ads.matchAll(/<TabsTrigger value="([a-z_]+)">[A-Za-z ]+\(\{statusCounts\./g)].map((m) => m[1])
const badCounted = counted.filter((s) => !allowedAd.has(s))
const badTabs = tabs.filter((s) => s !== "all" && !allowedAd.has(s))
check("every status the dashboard counts is an allowed status", counted.length >= 3 && badCounted.length === 0, `counted=${counted.join(",")} not allowed=${badCounted.join(",")}`)
check("every status tab filters on an allowed status", tabs.length >= 3 && badTabs.length === 0, `tabs=${tabs.join(",")} not allowed=${badTabs.join(",")}`)
check("a running campaign ('live') has its own tab", tabs.includes("live"))
const cfgBlock = ads.slice(ads.indexOf("const STATUS_CONFIG"), ads.indexOf("const PLATFORM_COLORS"))
const styled = new Set([...cfgBlock.matchAll(/^\s*([a-z_]+): \{ icon:/gm)].map((m) => m[1]))
const unstyled = [...allowedAd].filter((s) => !styled.has(s))
check("every allowed status has a style (none falls back to the draft look)", unstyled.length === 0, `unstyled=${unstyled.join(",")}`)
// Positive control: the finder still recognises the defect it was written for.
const oldBlock = `const statusCounts = { all: 1, active: campaigns.filter((c) => c.status === "active").length, }`
check("POSITIVE CONTROL · a count on 'active' is caught as not allowed",
  [...oldBlock.matchAll(/c\.status === "([a-z_]+)"/g)].map((m) => m[1]).some((s) => !allowedAd.has(s)))

// ── V2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nV2 · the pending prediction count reads every unscored outcome")
const outcomes = CHECK_VOCABULARIES.pattern_predictions?.outcome ?? []
const verdicts = new Set(["correct", "incorrect", "inconclusive"])
const unscored = outcomes.filter((o) => !verdicts.has(o))
check("the vocabulary cache holds pattern_predictions.outcome and it has an unscored value", unscored.length >= 1, outcomes.join(","))
const pa = src("app/actions/pattern-actions.ts")
const pendingLine = (pa.match(/const pending = [^\n]+/) ?? [""])[0]
check("the pending count includes NULL", /d\.outcome === null/.test(pendingLine), pendingLine)
for (const u of unscored) check(`the pending count includes '${u}'`, pendingLine.includes(`d.outcome === "${u}"`), pendingLine)
check("POSITIVE CONTROL · the old NULL-only line is caught", !`const pending = data.filter((d) => d.outcome === null).length`.includes(`d.outcome === "${unscored[0]}"`))

// ── V3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log("\nV3 · one spelling for an AI-authored message")
const walk = (d: string): string[] => readdirSync(join(ROOT, d)).flatMap((n) => {
  const rel = join(d, n)
  if (n === "node_modules" || n.startsWith(".")) return []
  return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : /\.(ts|tsx)$/.test(n) ? [rel] : []
})
const SENDER_OLD = /sender_type[^\n]{0,60}"ai_assistant"|"ai_assistant"[^\n]{0,10}\)?\s*:\s*undefined|AI_SENDER_TYPES[^\n]*"ai_assistant"|AGENT_SIDE_SENDERS[^\n]*"ai_assistant"/
const hits: string[] = []
let scanned = 0
for (const f of [...walk("app"), ...walk("lib")]) {
  scanned++
  const s = src(f)
  s.split("\n").forEach((line, i) => { if (SENDER_OLD.test(line)) hits.push(`${f}:${i + 1}`) })
}
check(`no writer or reader in app/ and lib/ names 'ai_assistant' as a sender_type (${scanned} files scanned)`, scanned > 1000 && hits.length === 0, hits.slice(0, 8).join(" "))
check("POSITIVE CONTROL · the old writer line is caught", SENDER_OLD.test(`    sender_type: "ai_assistant",`))
check("POSITIVE CONTROL · the old inbox reader line is caught", SENDER_OLD.test(`const isOutbound = msg.direction === "outbound" || msg.sender_type === "ai_assistant"`))
check("NOT OVER-BROAD · a note 'source' vocabulary of the same word is not caught", !SENDER_OLD.test(`const AI_NOTE_SOURCE = "ai_assistant"`))

async function driven() {
  const ci = await import(join(ROOT, "lib/intelligence/conversation-insights.ts"))
  const avg = ci.averageReplyMinutes as (m: Array<{ sender_type: string; created_at: string; conversation_id: string }>) => { avgMinutes: number | null; replies: number }
  const t0 = Date.parse("2026-12-14T10:00:00Z")
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString()
  const ai = avg([{ sender_type: "contact", created_at: at(0), conversation_id: "c1" }, { sender_type: "ai", created_at: at(12), conversation_id: "c1" }])
  check("DRIVEN · a contact message answered by the AI ('ai') 12 minutes later is measured as a 12-minute reply", ai.replies === 1 && ai.avgMinutes === 12, JSON.stringify(ai))
  const agent = avg([{ sender_type: "contact", created_at: at(0), conversation_id: "c2" }, { sender_type: "agent", created_at: at(30), conversation_id: "c2" }])
  check("POSITIVE CONTROL · DRIVEN · an agent reply is still measured", agent.replies === 1 && agent.avgMinutes === 30, JSON.stringify(agent))
  const none = avg([{ sender_type: "contact", created_at: at(0), conversation_id: "c3" }, { sender_type: "contact", created_at: at(5), conversation_id: "c3" }])
  check("NEGATIVE · DRIVEN · two contact messages are not a reply", none.replies === 0 && none.avgMinutes === null, JSON.stringify(none))
}

driven().catch((e) => check("DRIVEN · conversation-insights loads", false, String(e?.message ?? e))).finally(() => {
  console.log(`\n${pass} passed, ${fail} failed`)
  console.log(fail === 0 ? "WAVE159_FXV_PASS" : "WAVE159_FXV_FAIL")
  process.exit(fail === 0 ? 0 : 1)
})
