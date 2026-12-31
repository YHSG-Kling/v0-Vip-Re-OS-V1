#!/usr/bin/env tsx
/**
 * scripts/ai-tools-hub-tenanted-spend-simulator.ts
 *   (tsx scripts/ai-tools-hub-tenanted-spend-simulator.ts)
 * ─────────────────────────────────────────────────────────────────────────────
 * WHOSE BILL IT IS, WHICH MODEL SERVED IT, AND WHETHER THE TOOL WAS EVEN GIVEN
 * THE FIELDS ITS OWN FORM COLLECTS.
 *
 * Wave 12 made app/actions/ai-tools-hub.ts stop INVENTING token figures: a
 * `ToolTokens` union with no arm that lets a tool name a number of its own. It
 * also handed back four findings that the union made visible but did not close.
 * This proof stands over those four.
 *
 *   F1  FOUR TOOLS SPENT TOKENS NOBODY BOOKED. explainTerm, compareProperties,
 *       runAffordabilityTool and researchNeighborhood called generateTextRouted
 *       with no identity at all. generateTextRouted calls logAIUsage only when
 *       it is handed a brokerageId, so their spend landed on NO ai_tool_usage
 *       row anywhere — absent from meter_readings.ai_tokens, from the per-tier
 *       overage projection, from every cost roll-up. And checkAIFairUse reads a
 *       missing brokerageId as "background job → uncapped", so the same four
 *       buttons also spent the tenant's included AI allowance without being
 *       counted against it. Unbilled AND uncapped.
 *
 *       CLOSED BY GIVING THEM THE SESSION'S TENANT — and then the ledger has to
 *       decide who books the figure, because two rows for one call would make
 *       the brokerage's meter read double. The rule proved below: with a tenant
 *       the routed lane ledgers and this hub books 0; with no tenant nothing
 *       else ledgered and this hub books the measured counts itself. Exactly
 *       one row carries the spend, either way.
 *
 *   F2  model_used WAS THE PINNED MODEL, NOT THE SERVED ONE. The hub decided
 *       what to write in a billing record by comparing the SURVIVOR'S NAME to a
 *       string — `lane === "generateSocialPostContent" ? "claude-sonnet" :
 *       "gpt-4o-mini"` — and stamped "claude-sonnet" on every Smart Reply row
 *       even though that lane routes with a gpt-4o FALLBACK that serves
 *       whenever the primary throws. The tokens were real; the label was an
 *       assertion about another file. It is not cosmetic: cost_cents is priced
 *       off the label, and claude-sonnet bills $3/$15 per 1M against gpt-4o's
 *       $2.50/$10 and gpt-4o-mini's $0.15/$0.60 — a 20x spread on the same
 *       counts, on rows the overage projection is derived from.
 *
 *       CLOSED by carrying the SERVED model out of the two model boundaries
 *       that had it and dropped it (lib/ai/generate.ts's generateObject shim,
 *       lib/inbox/smart-replies.ts over generateObjectRouted's RoutedUsage).
 *       A lane that reports counts it CANNOT attribute books zero rather than
 *       being priced against a guess — m508 refuses a row that claims tokens
 *       without naming the model that produced them.
 *
 *   F3  TOOLS WERE HANDED `undefined`. The dispatch read `params.address` while
 *       the Neighborhood Research card renders neighborhood/city/state, so that
 *       tool analysed the string "undefined" on every run since it shipped —
 *       and paid for the answer. The same defect was sitting on a SECOND tool
 *       nobody had named: Explain This renders one input called `concept` and
 *       the dispatch read `params.term`.
 *
 *   F4  A BARE OBJECT INTO A `Record<string, string>`. Fixed in wave 12 at the
 *       dispatch boundary; VERIFIED here rather than redone — every tool that
 *       produces a structure is asserted to reach the panel as text.
 *
 * ── HOW THIS PROOF IS BUILT ─────────────────────────────────────────────────
 *   BEHAVIOUR — the REAL `executeAITool` runs. Only the lane's EDGES are
 *   stubbed (Supabase, the routed model call, the compliance gate, the session,
 *   each survivor) through globalThis, so what is asserted is THE ROW THE
 *   PRODUCTION FUNCTION WRITES TO ai_tool_usage and THE REQUEST IT HANDED THE
 *   ROUTING LAYER — not what the source looks like.
 *
 *   UNIT — modelIdentityFor is imported from the REAL lib/ai/models.ts (by file
 *   URL, so the specifier stub does not shadow it) and exercised directly,
 *   including the case it must refuse: two AIModel names sharing one gateway
 *   model id.
 *
 *   CONSTRUCT — the handful of facts behaviour cannot see: that
 *   generateTextRouted ledgers exactly when it is given a tenant, that
 *   checkAIFairUse is uncapped without one, and that the two model boundaries
 *   report the model they called instead of one named locally.
 *
 * ── NEGATIVE CONTROLS ───────────────────────────────────────────────────────
 * Each control writes one defect class back into the real file and re-runs the
 * WHOLE proof IN A CHILD PROCESS. The patch is verified to have applied, the
 * child is required to EXIT NON-ZERO, and the file is restored and re-verified
 * by sha256.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { createHash } from "node:crypto"
import { registerHooks } from "node:module"
import { spawnSync } from "node:child_process"
import { stripComments } from "./strip-comments"

const ROOT = process.cwd()
const CHILD = process.env.AITH_TENANT_SIM_CHILD === "1"
const ASSERT_ONLY = CHILD || process.argv.includes("--assert-only")

const raw = (p: string) => readFileSync(join(ROOT, p), "utf8")
const sha = (p: string) => createHash("sha256").update(raw(p)).digest("hex")
/** Comment-stripped source. LOAD-BEARING: these files quote the defects they
 *  fixed in their own headers, so a raw-source scan would accuse the fix. */
const code = (p: string) => stripComments(raw(p))

const F = {
  hub: "app/actions/ai-tools-hub.ts",
  models: "lib/ai/models.ts",
  generate: "lib/ai/generate.ts",
  smart: "lib/inbox/smart-replies.ts",
  fairUse: "lib/ai/fair-use.ts",
  overage: "lib/billing/ai-overage.ts",
  client: "app/dashboard/ai-tools/ai-tools-client.tsx",
}

let pass = 0
const failures: string[] = []
const findings: string[] = []
function check(name: string, ok: boolean, detail?: string): boolean {
  if (ok) { pass++; console.log(`  ✓ ${name}`) }
  else { failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
  return ok
}
function finding(name: string, detail: string): void {
  findings.push(`${name} — ${detail}`)
  console.log(`  ⚠ FINDING ${name}`)
}

// ─────────────────────────────────────────────────────────────────────────────
// MODULE INTERCEPTION — so the REAL executeAITool runs
// ─────────────────────────────────────────────────────────────────────────────
const STUBS: Record<string, string> = {
  // ── the hub's own edges ──────────────────────────────────────────────────
  "@/lib/supabase/server":
    "export const createClient = (...a) => globalThis.__AITT.createClient(...a)",
  "@/lib/supabase/service":
    "export const createServiceClient = (...a) => globalThis.__AITT.createClient(...a)",
  "@/lib/ai/models":
    "export const generateTextRouted = (...a) => globalThis.__AITT.generateTextRouted(...a)",
  "@/lib/ai/cost-tracking":
    "export const calculateCost = (...a) => globalThis.__AITT.calculateCost(...a)",
  "@/lib/identity/get-agent-context":
    "export const getAgentContext = (...a) => globalThis.__AITT.getAgentContext(...a)",
  "@/lib/kernel/compliance":
    "export const evaluateOutbound = (...a) => globalThis.__AITT.evaluateOutbound(...a)",
  "@/app/actions/ai-content-generation":
    "export const generateListingDescription = (...a) => globalThis.__AITT.generateListingDescription(...a)",
  "@/app/actions/social/generate-social-post":
    "export const generateContextualDraft = (...a) => globalThis.__AITT.generateContextualDraft(...a);" +
    "export const generateSocialPostContent = (...a) => globalThis.__AITT.generateSocialPostContent(...a)",
  "@/lib/inbox/smart-replies":
    "export const generateSmartReplies = (...a) => globalThis.__AITT.generateSmartReplies(...a)",
  "@/lib/kernel/reporting":
    "export const generateTeamPerformanceReport = (...a) => globalThis.__AITT.generateTeamPerformanceReport(...a)",
  "@/app/actions/ai-predictions":
    "export const predictMarketShift = (...a) => globalThis.__AITT.predictMarketShift(...a)",
  "@/lib/offers/closing-cost-accuracy":
    "export const parseMoney = (v) => globalThis.__AITT.parseMoney(v)",
  "@/app/actions/calculators":
    "export const calculateAffordability = (...a) => globalThis.__AITT.calculateAffordability(...a)",
  // The two counter rails the hub's own row is responsible for when IT books
  // the spend (usage_counters.ai_tokens_monthly and billing_usage.ai_calls).
  "@/lib/usage":
    "export const incrementUsage = (...a) => globalThis.__AITT.incrementUsage(...a)",
  "@/lib/kernel/billing":
    "export const recordUsageEvent = (...a) => globalThis.__AITT.recordUsageEvent(...a)",
  // ── what the REAL lib/ai/models.ts needs, for the modelIdentityFor unit ──
  // resolve-model is deliberately NOT stubbed: alias resolution is part of what
  // modelIdentityFor is being asked to get right.
  // Both the barrel AND the module lib/ai/models.ts imports since the proxy-graph cuts (wave 148: models.ts imports
  // compliance-engine / validator directly, so the stub must answer that specifier too — the real validator imports logAIUsage
  // from the cost-tracking stub above, which deliberately has no such export; 2026-11-01 this proof went red on exactly that).
  "@/lib/compliance-rules": "export const evaluateContentCompliance = async () => ({ compliance_status: 'pass' })",
  "@/lib/compliance-rules/compliance-engine": "export const evaluateContentCompliance = async () => ({ compliance_status: 'pass' })",
  "@/lib/them-first": "export const validateThemFirstContent = async () => ({ passed: true, score: 1 })",
  "@/lib/them-first/validator": "export const validateThemFirstContent = async () => ({ passed: true, score: 1 })",
  "@/lib/kernel/ai-model": "export const resolveAIModel = async () => 'claude-sonnet'",
  "@/lib/usage/check-cap": "export const checkUsageCap = async () => ({ allowed: true, used: 0, limit: -1 })",
}

registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true }
    const stub = STUBS[spec]
    if (stub) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(spec, ctx)
  },
})

// ─────────────────────────────────────────────────────────────────────────────
// THE WORLD each scenario configures
// ─────────────────────────────────────────────────────────────────────────────
interface LedgerRow {
  brokerage_id: string | null
  user_id: string
  agent_id: string | null
  tool_name: string
  success: boolean
  tokens_used: number
  model_used: string | null
  cost_cents: number
  output_text: string
  feature: string | null
}

/** Exactly what the hub handed the routing layer. The whole of F1 lives here:
 *  generateTextRouted ledgers and caps on the identity in this object. */
interface RoutedCall {
  feature?: string
  prompt?: string
  userId?: string
  brokerageId?: string | null
  agentId?: string
}

interface World {
  ctx: any
  routed: RoutedCall[]
  /** What the stubbed provider reports for a call the hub makes itself. */
  routedUsage: { inputTokens: number; outputTokens: number; totalTokens: number; model: string }
  routedText: string
  /** Set to make the routed lane refuse the way a tripped fair-use cap does. */
  routedThrows: string | null
  gate: { allowed: boolean; violations: string[] }
  saved: any[]
  smart: any
  social: any
  draft: any
  ledger: LedgerRow[]
  /** usage_counters.ai_tokens_monthly bumps — the fair-use AND overage canon. */
  counterBumps: Array<{ brokerageId: string; metric: string; amount: number }>
  /** billing_usage.ai_calls records. */
  callMeter: Array<{ brokerageId: string; metric: string; units: number }>
}

let W: World

const SESSION_USER = "11111111-1111-1111-1111-111111111111"
const SESSION_AGENT = "22222222-2222-2222-2222-222222222222"
const SESSION_BROKERAGE = "33333333-3333-3333-3333-333333333333"
/** What a browser might claim it is. Nothing may ever be billed to this. */
const BROWSER_CLAIMED_USER = "99999999-9999-9999-9999-999999999999"

function newWorld(over: Partial<World> = {}): World {
  return {
    ctx: {
      isAuthenticated: true,
      userId: SESSION_USER,
      agentId: SESSION_AGENT,
      brokerageId: SESSION_BROKERAGE,
      teamId: null,
      userType: "agent",
      role: "agent",
    },
    routed: [],
    routedUsage: { inputTokens: 640, outputTokens: 210, totalTokens: 850, model: "perplexity-sonar-pro" },
    routedText: "Schools, walkability and the last twelve months of inventory, read off live sources.",
    routedThrows: null,
    gate: { allowed: true, violations: [] },
    saved: [],
    smart: {
      replies: [{ intent: "affirm", body: "Yes — Saturday works." }],
      usage: { modelCalled: true, inputTokens: 70, outputTokens: 20, totalTokens: 90, estimated: false, model: "claude-sonnet" },
    },
    social: {
      success: true,
      data: { content: "Your next chapter starts here.", hashtags: ["OakPark"] },
      usage: { inputTokens: 200, outputTokens: 60, totalTokens: 260, estimated: false, model: "claude-sonnet" },
    },
    draft: {
      success: true,
      draft: "Here is what you asked for.",
      usage: { inputTokens: 90, outputTokens: 30, totalTokens: 120, estimated: false, model: "gpt-4o-mini" },
    },
    ledger: [],
    counterBumps: [],
    callMeter: [],
    ...over,
  }
}

/** Chainable PostgREST-shaped stub; thenable so `await` anywhere resolves. */
function chain(result: any): any {
  const obj: any = { then: (res: any, rej: any) => Promise.resolve(result).then(res, rej) }
  for (const m of [
    "select", "eq", "in", "is", "or", "not", "gte", "lte", "gt", "lt", "order",
    "limit", "range", "textSearch", "maybeSingle", "single", "update", "delete", "upsert",
  ]) obj[m] = () => obj
  return obj
}

/** The REAL pricing, so a wrong model label shows up as a wrong cost. Only the
 *  three models these lanes can serve are needed; anything else is a bug. */
const PRICE: Record<string, { input: number; output: number }> = {
  "claude-sonnet":        { input: 3.0,  output: 15.0 },
  "claude-haiku":         { input: 0.25, output: 1.25 },
  "gpt-4o":               { input: 2.5,  output: 10.0 },
  "gpt-4o-mini":          { input: 0.15, output: 0.6 },
  "perplexity-sonar-pro": { input: 3.0,  output: 15.0 },
}

/** What lib/ai/cost-tracking.ts::calculateCost would charge — cents, rounded up. */
function priceOf(model: string, input: number, output: number): number {
  const p = PRICE[model]
  if (!p) return 0
  return Math.ceil(((input / 1_000_000) * p.input + (output / 1_000_000) * p.output) * 100)
}

;(globalThis as any).__AITT = {
  createClient: async () => ({
    from(table: string) {
      if (table === "ai_tool_usage") {
        return { insert: (row: LedgerRow) => { W.ledger.push(row); return Promise.resolve({ error: null }) } }
      }
      if (table === "saved_properties") return chain({ data: W.saved, error: null })
      return chain({ data: [], error: null })
    },
    auth: { getUser: async () => ({ data: { user: { id: SESSION_USER } } }) },
  }),
  generateTextRouted: async (req: RoutedCall) => {
    W.routed.push(req)
    // A tripped fair-use cap surfaces exactly this way — generateTextRouted
    // throws from its pre-flight, before any provider call.
    if (W.routedThrows) throw new Error(W.routedThrows)
    return { text: W.routedText, usage: W.routedUsage }
  },
  calculateCost: (model: string, i: number, o: number) => priceOf(model, i, o),
  incrementUsage: async (brokerageId: string, metric: string, amount: number) => {
    W.counterBumps.push({ brokerageId, metric, amount })
  },
  recordUsageEvent: async (input: { brokerageId: string; metric: string; units: number }) => {
    W.callMeter.push(input)
    return { success: true }
  },
  getAgentContext: async () => W.ctx,
  evaluateOutbound: async () => ({ allowed: W.gate.allowed, violations: W.gate.violations }),
  generateListingDescription: async () => ({ success: true, data: { headline: "h", medium_description: "d" } }),
  generateContextualDraft: async () => W.draft,
  generateSocialPostContent: async () => W.social,
  generateSmartReplies: async () => W.smart,
  generateTeamPerformanceReport: async () => ({ success: true, data: { teams: [] } }),
  predictMarketShift: async () => ({ success: true, prediction: {} }),
  parseMoney: (v: any) => (typeof v === "number" ? v : Number(String(v).replace(/[^0-9.]/g, "")) || null),
  calculateAffordability: async () => ({
    maxHomePrice: 480000, downPayment: 50000, loanAmount: 430000,
    monthlyBreakdown: { total: 3300, principal_interest: 2700, property_tax: 400, insurance: 120, pmi: 80, hoa: 0 },
    hiddenCosts: { closing_costs: 14000, maintenance_budget: 400, utilities_estimate: 260 },
    recommendations: [],
  }),
}

type Hub = { executeAITool: (t: string, u: string, ut: string, p: any) => Promise<any> }
let hub: Hub

async function run(
  toolName: string,
  params: any,
  shape: Partial<World> = {},
): Promise<{ res: any; row: LedgerRow | undefined; call: RoutedCall | undefined; world: World }> {
  W = newWorld(shape)
  const res = await hub.executeAITool(toolName, BROWSER_CLAIMED_USER, "buyer", params)
  return { res, row: W.ledger[0], call: W.routed[0], world: W }
}

/** A session with a user but no brokerage — a real state (setup incomplete). */
const NO_TENANT_CTX = {
  isAuthenticated: true, userId: SESSION_USER, agentId: SESSION_AGENT,
  brokerageId: null, teamId: null, userType: "buyer", role: "agent",
}

/** The four tools this finding is about, with the form fields their own card
 *  renders — read off app/dashboard/ai-tools/ai-tools-client.tsx, not invented. */
const EDUCATION_TOOLS: Array<{ tool: string; params: any; lane: string }> = [
  { tool: "explain_this", lane: "explainTerm", params: { concept: "What is a 1031 exchange?" } },
  { tool: "property_comparison", lane: "compareProperties", params: { property1: "123 Main St", property2: "456 Oak Ave", buyerCriteria: "3 bed" } },
  // Wave 156 (156H round 2): the engine needs every figure the agent used to leave to defaults (term, tax, insurance, the two income limits).
  { tool: "affordability_calculator", lane: "runAffordabilityTool", params: { income: "$120,000", debt: "$500", downPayment: "$50,000", rate: "6.5%", termYears: "30", propertyTax: "$4,800", insurance: "$1,800", housingRatio: "28%", debtRatio: "36%" } },
  { tool: "neighborhood_research", lane: "researchNeighborhood", params: { neighborhood: "Capitol Hill", city: "Denver", state: "CO" } },
]

// ─────────────────────────────────────────────────────────────────────────────
// 1. F1 — WHOSE BILL IT IS
// ─────────────────────────────────────────────────────────────────────────────
async function tenantLayer(): Promise<void> {
  if (!CHILD) console.log("1. F1 — the four tools that spent tokens nobody booked")

  for (const { tool, params, lane } of EDUCATION_TOOLS) {
    const r = await run(tool, params)

    // THE FIX ITSELF: the routed lane is handed the tenant, which is the only
    // thing that makes logAIUsage fire and checkAIFairUse cap.
    check(`${tool}: the routed call carries the SESSION brokerage (${lane} → logAIUsage fires)`,
      r.call?.brokerageId === SESSION_BROKERAGE, `brokerageId=${String(r.call?.brokerageId)}`)
    check(`${tool}: the routed call carries the SESSION user, not the id the browser sent`,
      r.call?.userId === SESSION_USER, `userId=${String(r.call?.userId)}`)
    check(`${tool}: the routed call carries the SESSION agent`,
      r.call?.agentId === SESSION_AGENT, `agentId=${String(r.call?.agentId)}`)

    // AND THEN EXACTLY ONE ROW CARRIES IT. The routed lane wrote one; this row
    // books 0 rather than putting the same call on the meter twice.
    check(`${tool}: the hub's own row books ZERO — the routed lane already ledgered this call`,
      r.row?.tokens_used === 0, `tokens_used=${r.row?.tokens_used}`)
    check(`${tool}: a row that books nothing names no model and costs nothing`,
      r.row?.model_used === null && r.row?.cost_cents === 0,
      `model_used=${String(r.row?.model_used)} cost_cents=${r.row?.cost_cents}`)
    check(`${tool}: ledgered as a successful run`, r.row?.success === true, `success=${r.row?.success}`)
    // ...AND NEITHER DOES IT BUMP A COUNTER. logAIUsage made all four writes
    // for this call (row + monthly aggregate + usage_counters + ai_calls); a
    // second bump here would double-count on rails that cannot tell.
    check(`${tool}: a row that books nothing bumps no counter either`,
      r.world.counterBumps.length === 0 && r.world.callMeter.length === 0,
      `bumps=${r.world.counterBumps.length} calls=${r.world.callMeter.length}`)
    check(`${tool}: the row is filed under the SESSION user and brokerage`,
      r.row?.user_id === SESSION_USER && r.row?.brokerage_id === SESSION_BROKERAGE)
    // F4, verified rather than redone: the panel takes a string.
    check(`${tool}: the result reaches the panel as text, never a bare object`,
      typeof r.res?.result === "string" && !r.res.result.includes("[object Object]"),
      typeof r.res?.result)
  }

  // ── NO TENANT ON THE SESSION: nothing else ledgered, so this row must ──────
  const noTenant = await run("neighborhood_research",
    { neighborhood: "Capitol Hill", city: "Denver", state: "CO" }, { ctx: NO_TENANT_CTX })
  check("no brokerage on the session: the routed lane is told so and ledgers nothing",
    noTenant.call?.brokerageId === null, `brokerageId=${String(noTenant.call?.brokerageId)}`)
  check("no brokerage on the session: the hub books the measured counts ITSELF (640+210)",
    noTenant.row?.tokens_used === 850, `tokens_used=${noTenant.row?.tokens_used}`)
  check("no brokerage on the session: the row names the model that served",
    noTenant.row?.model_used === "perplexity-sonar-pro", `model_used=${String(noTenant.row?.model_used)}`)
  check("no brokerage on the session: cost is priced off the booked tokens",
    (noTenant.row?.cost_cents ?? 0) > 0, `cost_cents=${noTenant.row?.cost_cents}`)

  // THE FIGURE FOLLOWS THE PROVIDER. A constant cannot do this.
  const moved = await run("neighborhood_research",
    { neighborhood: "Capitol Hill", city: "Denver", state: "CO" },
    { ctx: NO_TENANT_CTX, routedUsage: { inputTokens: 7, outputTokens: 3, totalTokens: 10, model: "claude-sonnet" } })
  check("the booked figure MOVES when the provider reports different counts (7+3)",
    moved.row?.tokens_used === 10, `tokens_used=${moved.row?.tokens_used}`)
  check("the booked model MOVES when a different model serves the call",
    moved.row?.model_used === "claude-sonnet", `model_used=${String(moved.row?.model_used)}`)
  // The cost is a function of BOTH — the counts the provider reported and the
  // model that reported them. Priced here with the real per-1M rates rather
  // than compared to a constant.
  check("the booked cost is exactly what that model and those counts price to",
    noTenant.row?.cost_cents === priceOf("perplexity-sonar-pro", 640, 210) &&
      moved.row?.cost_cents === priceOf("claude-sonnet", 7, 3),
    `booked=${noTenant.row?.cost_cents}/${moved.row?.cost_cents} expected=${priceOf("perplexity-sonar-pro", 640, 210)}/${priceOf("claude-sonnet", 7, 3)}`)

  // ── THE CAP CAN NOW REFUSE THESE TOOLS, AND A REFUSAL IS NOT A RUN ────────
  const capped = await run("neighborhood_research",
    { neighborhood: "Capitol Hill", city: "Denver", state: "CO" },
    { routedThrows: "AI fair-use limit reached for this billing period." })
  check("a tripped fair-use cap is ledgered as success=false, not as a run",
    capped.row?.success === false, `success=${capped.row?.success}`)
  check("a tripped fair-use cap books ZERO tokens and no model",
    capped.row?.tokens_used === 0 && capped.row?.model_used === null)
  check("a tripped fair-use cap reaches the caller with its reason",
    capped.res?.success === false && String(capped.res?.error ?? "").includes("fair-use"),
    JSON.stringify(capped.res?.error)?.slice(0, 80))

  // The routing table has a row named after this tool, and it is now ridden.
  const routedFeature = await run("neighborhood_research", { neighborhood: "Capitol Hill", city: "Denver", state: "CO" })
  check("neighborhood_research rides its OWN routing row (the one model with web access)",
    routedFeature.call?.feature === "neighborhood_research", `feature=${String(routedFeature.call?.feature)}`)
  check("the ledger row records the routing key the run actually rode",
    routedFeature.row?.feature === "neighborhood_research", `feature=${String(routedFeature.row?.feature)}`)

  // ── THE TWO TOOLS THE HUB RUNS ON ITS OWN ACCOUNT ────────────────────────
  //
  // This was FINDING 1 of this proof, and it is now an assertion. runHubModel
  // (objection_handler, team_performance_analyzer) omitted brokerageId ON
  // PURPOSE so the hub could book the counts on its own row without logAIUsage
  // writing a second one. That reasoning was right about the INVOICE rail and
  // silent about three others: checkAIFairUse reads a missing brokerageId as
  // "background job → uncapped" (lib/ai/fair-use.ts:123), and logAIUsage is
  // also the only writer of usage_counters.ai_tokens_monthly — which
  // lib/billing/ai-overage.ts derives the tenant's BILLABLE OVERAGE from — and
  // of billing_usage.ai_calls. Same rule as the education tools now: the tenant
  // goes to the routed lane, and routedTokens books 0 here.
  const built = await run("objection_handler", { objection: "Your commission is too high." })
  check("objection_handler: the hub's OWN model call carries the SESSION brokerage, so the cap runs",
    built.call?.brokerageId === SESSION_BROKERAGE, `brokerageId=${String(built.call?.brokerageId)}`)
  check("objection_handler: it also carries the session user and agent",
    built.call?.userId === SESSION_USER && built.call?.agentId === SESSION_AGENT)
  check("objection_handler: the hub's row books ZERO — the routed lane ledgered this call",
    built.row?.tokens_used === 0 && built.row?.model_used === null && built.row?.cost_cents === 0,
    `tokens_used=${built.row?.tokens_used}`)
  check("objection_handler: a row that books nothing bumps no counter",
    built.world.counterBumps.length === 0 && built.world.callMeter.length === 0)
  const builtCapped = await run("objection_handler", { objection: "Your commission is too high." },
    { routedThrows: "AI fair-use limit reached for this billing period." })
  check("objection_handler: a tripped fair-use cap can now REFUSE this tool at all",
    builtCapped.row?.success === false && builtCapped.row?.tokens_used === 0,
    `success=${builtCapped.row?.success}`)

  // ── THE COUNTER RAILS THE HUB'S OWN ROW OWES ─────────────────────────────
  //
  // FINDING 2 of this proof, likewise now an assertion. When the hub books the
  // spend itself, no logAIUsage ran — so the row was the ONLY write, and the
  // tokens on it never reached the fair-use counter or the ai_calls meter. The
  // live case is the smart-reply lane: it calls generateObjectRouted with no
  // tenant, so nothing else can carry the figure.
  const smart = await run("smart_reply", { lastMessage: "Can we see it Saturday?", relationshipType: "active-buyer" })
  check("smart_reply: the hub books the lane's measured counts (70+20)",
    smart.row?.tokens_used === 90, `tokens_used=${smart.row?.tokens_used}`)
  check("smart_reply: a row the hub books itself ALSO bumps usage_counters.ai_tokens_monthly",
    smart.world.counterBumps.length === 1 &&
      smart.world.counterBumps[0]?.metric === "ai_tokens_monthly" &&
      smart.world.counterBumps[0]?.brokerageId === SESSION_BROKERAGE,
    JSON.stringify(smart.world.counterBumps))
  check("smart_reply: the bump is the row's OWN figure, not a second estimate",
    smart.world.counterBumps[0]?.amount === smart.row?.tokens_used,
    `bump=${smart.world.counterBumps[0]?.amount} row=${smart.row?.tokens_used}`)
  check("smart_reply: and it records exactly one billing_usage ai_call",
    smart.world.callMeter.length === 1 && smart.world.callMeter[0]?.metric === "ai_calls" &&
      smart.world.callMeter[0]?.units === 1,
    JSON.stringify(smart.world.callMeter))
  check("no brokerage on the session: there is no tenant whose counter could be bumped",
    noTenant.world.counterBumps.length === 0 && noTenant.world.callMeter.length === 0)
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. F3 — THE FIELDS THE FORM ACTUALLY COLLECTS
// ─────────────────────────────────────────────────────────────────────────────
async function fieldsLayer(): Promise<void> {
  if (!CHILD) console.log("\n2. F3 — the tools that were handed `undefined`")

  const hood = await run("neighborhood_research", { neighborhood: "Capitol Hill", city: "Denver", state: "CO" })
  check("neighborhood_research: the prompt names the place the FORM collected",
    (hood.call?.prompt ?? "").includes("Capitol Hill, Denver, CO"),
    (hood.call?.prompt ?? "").slice(0, 120))
  check("neighborhood_research: the word `undefined` never reaches the model",
    !(hood.call?.prompt ?? "").includes("undefined"))

  const hoodPartial = await run("neighborhood_research", { city: "Denver", state: "CO" })
  check("neighborhood_research: a partly-filled form researches what was given",
    (hoodPartial.call?.prompt ?? "").includes("Denver, CO") && !(hoodPartial.call?.prompt ?? "").includes("undefined"))

  const hoodBlank = await run("neighborhood_research", {})
  check("neighborhood_research: an empty form REFUSES instead of researching nothing",
    hoodBlank.row?.success === false && hoodBlank.world.routed.length === 0,
    `success=${hoodBlank.row?.success} routedCalls=${hoodBlank.world.routed.length}`)
  check("neighborhood_research: that refusal books zero", hoodBlank.row?.tokens_used === 0)

  const explain = await run("explain_this", { concept: "What is a 1031 exchange?" })
  check("explain_this: the prompt names the concept the FORM collected (`concept`, not `term`)",
    (explain.call?.prompt ?? "").includes("1031 exchange"), (explain.call?.prompt ?? "").slice(0, 120))
  check("explain_this: the word `undefined` never reaches the model",
    !(explain.call?.prompt ?? "").includes("undefined"))
  check("explain_this: no empty `Additional context:` line is sent when the card has no context box",
    !(explain.call?.prompt ?? "").includes("Additional context: undefined"))

  const explainBlank = await run("explain_this", {})
  check("explain_this: an empty form REFUSES instead of explaining nothing",
    explainBlank.row?.success === false && explainBlank.world.routed.length === 0,
    `success=${explainBlank.row?.success} routedCalls=${explainBlank.world.routed.length}`)

  // The affordability tool's unreadable-input path is a refusal, not a run.
  const unreadable = await run("affordability_calculator", { income: "a lot", debt: "", downPayment: "", rate: "" })
  check("affordability_calculator: unreadable inputs REFUSE and call no model",
    unreadable.row?.success === false && unreadable.world.routed.length === 0,
    `success=${unreadable.row?.success} routedCalls=${unreadable.world.routed.length}`)
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. F2 — WHICH MODEL SERVED IT
// ─────────────────────────────────────────────────────────────────────────────
async function servedModelLayer(): Promise<void> {
  if (!CHILD) console.log("\n3. F2 — model_used is the SERVED model, not the pinned one")

  const smartParams = { lastMessage: "Can we see it Saturday?", relationshipType: "active-buyer" }

  const primary = await run("smart_reply", smartParams)
  check("smart_reply: the row names the model the lane says served it (primary)",
    primary.row?.model_used === "claude-sonnet", `model_used=${String(primary.row?.model_used)}`)

  // THE ONE THAT USED TO BE WRONG. smart_reply_generation routes claude-sonnet
  // with a gpt-4o fallback; the hub stamped "claude-sonnet" on both. The counts
  // here are a long inbound thread (the generator carries recentThread), which
  // is where the mislabelling actually costs money — at 70 tokens the two
  // models round to the same cent and the defect is invisible.
  const smartReply = (model: string) => ({
    replies: [{ intent: "affirm", body: "Yes — Saturday works." }],
    usage: { modelCalled: true, inputTokens: 20_000, outputTokens: 400, totalTokens: 20_400, estimated: false, model },
  })
  const longPrimary = await run("smart_reply", smartParams, { smart: smartReply("claude-sonnet") })
  const fellBack = await run("smart_reply", smartParams, { smart: smartReply("gpt-4o") })
  check("smart_reply: when the FALLBACK served, the row names the fallback",
    fellBack.row?.model_used === "gpt-4o", `model_used=${String(fellBack.row?.model_used)}`)
  check("smart_reply: the counts are identical across primary and fallback",
    longPrimary.row?.tokens_used === 20_400 && fellBack.row?.tokens_used === 20_400)
  check("smart_reply: and the COST differs, because the label prices the tokens",
    (longPrimary.row?.cost_cents ?? 0) !== (fellBack.row?.cost_cents ?? 0),
    `primary=${longPrimary.row?.cost_cents} fallback=${fellBack.row?.cost_cents}`)
  check("smart_reply: each cost is exactly what its own model prices those counts at",
    longPrimary.row?.cost_cents === priceOf("claude-sonnet", 20_000, 400) &&
      fellBack.row?.cost_cents === priceOf("gpt-4o", 20_000, 400))

  // A lane that reports counts it cannot attribute books ZERO — m508 refuses a
  // row that claims tokens with no model, and inventing one to satisfy it is
  // the defect this whole file exists to stop.
  const unattributed = await run("smart_reply", smartParams, {
    smart: {
      replies: [{ intent: "affirm", body: "Yes — Saturday works." }],
      usage: { modelCalled: true, inputTokens: 70, outputTokens: 20, totalTokens: 90, estimated: false, model: null },
    },
  })
  check("smart_reply: counts with no model to name book ZERO rather than a guessed label",
    unattributed.row?.tokens_used === 0 && unattributed.row?.model_used === null,
    `tokens_used=${unattributed.row?.tokens_used} model_used=${String(unattributed.row?.model_used)}`)

  // Lane 99B — social_post and email_composer's survivor (app/actions/social/generate-social-post.ts)
  // is now bound to the BOOKED shim (bookedGenerateObject → logAIUsage, session tenant), so the
  // spend is on the survivor's own ai_tool_usage row and the hub row books ZERO — whatever model
  // or counts the survivor reports. A hub row that still carried tokens here would DOUBLE-BILL.
  const social = await run("social_post", { platform: "instagram", context: "4 bed in Oak Park" })
  const socialRepinned = await run("social_post", { platform: "instagram", context: "4 bed in Oak Park" }, {
    social: {
      success: true, data: { content: "c", hashtags: [] },
      usage: { inputTokens: 200, outputTokens: 60, totalTokens: 260, estimated: false, model: "gpt-4o" },
    },
  })
  check("social_post: booked_by_survivor — the hub row books ZERO tokens and names no model",
    social.row?.tokens_used === 0 && socialRepinned.row?.tokens_used === 0 && !social.row?.model_used,
    `tokens_used=${social.row?.tokens_used}/${socialRepinned.row?.tokens_used} model_used=${String(social.row?.model_used)}`)

  const email = await run("email_composer", { emailType: "follow-up", recipient: "John", context: "Toured 3 homes" })
  const emailRepinned = await run("email_composer", { emailType: "follow-up", context: "Toured 3 homes" }, {
    draft: {
      success: true, draft: "d",
      usage: { inputTokens: 90, outputTokens: 30, totalTokens: 120, estimated: false, model: "claude-sonnet" },
    },
  })
  check("email_composer: booked_by_survivor — the hub row books ZERO tokens",
    email.row?.tokens_used === 0 && emailRepinned.row?.tokens_used === 0,
    `tokens_used=${email.row?.tokens_used}/${emailRepinned.row?.tokens_used}`)

  const unnamedSocial = await run("social_post", { platform: "instagram", context: "4 bed in Oak Park" }, {
    social: {
      success: true, data: { content: "c", hashtags: [] },
      usage: { inputTokens: 200, outputTokens: 60, totalTokens: 260, estimated: false, model: null },
    },
  })
  check("social_post: a survivor that cannot name its model still books ZERO here, not a priced guess",
    unnamedSocial.row?.tokens_used === 0 && unnamedSocial.row?.model_used === null,
    `tokens_used=${unnamedSocial.row?.tokens_used}`)

  // NO ROW ANYWHERE CARRIES TOKENS WITHOUT A MODEL — the m508 invariant, held
  // by the application over every row this proof produced.
  const rows = [primary, fellBack, unattributed, social, socialRepinned, email, emailRepinned, unnamedSocial]
    .map((r) => r.row)
  check("m508, held in the application: no row claims tokens without naming a model",
    rows.every((r) => (r?.tokens_used ?? 0) === 0 || !!r?.model_used),
    JSON.stringify(rows.find((r) => (r?.tokens_used ?? 0) !== 0 && !r?.model_used)))
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. UNIT — modelIdentityFor, from the REAL lib/ai/models.ts
// ─────────────────────────────────────────────────────────────────────────────
async function identityLayer(): Promise<void> {
  if (!CHILD) console.log("\n4. UNIT — turning a gateway model string back into a billing identity")

  // By FILE URL, so the "@/lib/ai/models" specifier stub above does not shadow
  // the real module. Its own imports still resolve through the stubs.
  const mod: any = await import(pathToFileURL(join(ROOT, F.models)).href)
  const idFor = mod.modelIdentityFor

  check("modelIdentityFor exists and is a function", typeof idFor === "function")
  if (typeof idFor !== "function") return

  // DERIVED, NOT PINNED (§2 — a literal slug is a waypoint: wave 59 moved
  // claude-sonnet from claude-sonnet-4-20250514 to the live catalog's
  // claude-sonnet-4.6 and this proof went red for the work finishing).
  // The identity list comes from the routing table (every model any lane can
  // name) and the slug from the ONE alias table, lib/ai/resolve-model.ts —
  // wave 59's proof (test:ai-agent-surfaces) holds MODEL_CONFIG equal to it.
  const rm: any = await import(pathToFileURL(join(ROOT, "lib/ai/resolve-model.ts")).href)
  const routing: Record<string, { model: string; fallback: string }> = mod.AI_TASK_ROUTING ?? {}
  const identities = [...new Set(Object.values(routing).flatMap((r) => [r.model, r.fallback]))]
  const cfg: Record<string, true> = Object.fromEntries(identities.map((id) => [id, true]))
  const slugOf = (id: string) => String(rm.resolveModel(id))
  check("AI_TASK_ROUTING is exported and names claude-sonnet + gpt-4o-mini", !!cfg["claude-sonnet"] && !!cfg["gpt-4o-mini"])
  check("a canonical gateway string resolves to its billing identity",
    idFor(slugOf("claude-sonnet")) === "claude-sonnet", `${slugOf("claude-sonnet")} → ${String(idFor(slugOf("claude-sonnet")))}`)
  check("a short alias resolves through resolve-model to the same identity",
    idFor("claude-sonnet") === "claude-sonnet", String(idFor("claude-sonnet")))
  check("the email lane's pinned model resolves",
    idFor(slugOf("gpt-4o-mini")) === "gpt-4o-mini", String(idFor(slugOf("gpt-4o-mini"))))
  check("an already-built provider instance cannot be named, and says so with null",
    idFor({ specificationVersion: "v2" }) === null, String(idFor({ specificationVersion: "v2" })))
  check("an unknown model string is null, never a nearest guess",
    idFor("openai/gpt-9-imaginary") === null, String(idFor("openai/gpt-9-imaginary")))
  // Two identities sharing one slug price apart and would invent the tenant's
  // cost, so the reverse lookup must refuse. Assert the RULE over the live
  // table: every slug shared by >1 identity → null; every unique slug → its key.
  const bySlug = new Map<string, string[]>()
  for (const id of Object.keys(cfg)) (bySlug.get(slugOf(id)) ?? bySlug.set(slugOf(id), []).get(slugOf(id))!).push(id)
  const shared = [...bySlug].filter(([, ids]) => ids.length > 1)
  const unique = [...bySlug].filter(([, ids]) => ids.length === 1)
  check("every slug shared by two identities refuses (null) rather than picking one",
    shared.every(([slug]) => idFor(slug) === null), JSON.stringify(shared.map(([slug]) => [slug, idFor(slug)])))
  check("every unique slug round-trips to exactly its own identity (bijection)",
    unique.length > 0 && unique.every(([slug, ids]) => idFor(slug) === ids[0]),
    JSON.stringify(unique.filter(([slug, ids]) => idFor(slug) !== ids[0])))
  // positive control for the refusal rule: a synthetic shared slug
  check("positive control: the shared-slug rule is exercised by at least one live or synthetic pair",
    shared.length > 0 || idFor("google/gemini-2.0-flash-exp") === null)
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. CONSTRUCT — what behaviour cannot reach
// ─────────────────────────────────────────────────────────────────────────────
function constructLayer(): void {
  if (!CHILD) console.log("\n5. CONSTRUCT — the source facts behind the behaviour")

  const hub = code(F.hub)
  const models = code(F.models)
  const gen = code(F.generate)
  const smart = code(F.smart)
  const fairUse = code(F.fairUse)
  const client = code(F.client)

  // F1 — the tenant is the thing that makes the routed lane ledger AND cap.
  // Lane 86D re-anchor (rule, not spelling): the gate is now
  // `if (request.brokerageId || request.platformPaid)` — the platform's OWN
  // tenant-less agents book platform_paid (m668). A tenant tool (this hub) is
  // still ledgered only through the tenant it hands the lane.
  check("generateTextRouted ledgers ONLY when it is given a tenant (both routed lanes)",
    (models.match(/if \(request\.brokerageId\b[^)]*\) \{\s*await logAIUsage\(\{/g) ?? []).length === 2,
    `matches=${(models.match(/if \(request\.brokerageId\b[^)]*\) \{\s*await logAIUsage\(\{/g) ?? []).length}`)
  check("checkAIFairUse treats a missing tenant as uncapped — which is why the gap was silent",
    /if \(!params\.brokerageId \|\| params\.bypass\) \{/.test(fairUse))
  check("all four education tools now hand the routed lane the session tenant",
    (hub.match(/brokerageId: tenant\.brokerageId/g) ?? []).length === 4,
    `matches=${(hub.match(/brokerageId: tenant\.brokerageId/g) ?? []).length}`)
  check("the tenant is built from the session context and from nothing else",
    /function tenantOf\(ctx: AgentContext\): HubTenant \{\s*return \{ userId: ctx\.userId, brokerageId: ctx\.brokerageId, agentId: ctx\.agentId \}/.test(hub))
  check("no education tool passes a model of its own any more (generateTextRouted ignored it anyway)",
    !/model: "openai\/gpt-4o-mini"/.test(hub), (hub.match(/[^\n]*model: "openai[^\n]*/) ?? [])[0])
  check("the double-book guard is the tenant, not a per-tool decision",
    /function routedTokens\(/.test(hub) && /if \(tenant\.brokerageId\) \{/.test(hub))
  // The hub's OWN model call rides the same rule — it cannot be made without a
  // tenant, because the tenant is a required parameter of runHubModel.
  check("runHubModel cannot be called without a tenant",
    /async function runHubModel\(opts: \{[\s\S]{0,400}?tenant: HubTenant/.test(hub))
  check("the hub's own model call hands the routed lane that tenant",
    /brokerageId: opts\.tenant\.brokerageId/.test(hub))
  check("its provenance comes from routedTokens, so a tenanted call books 0 here",
    /return \{ text, usage, tokens: routedTokens\(usage, opts\.tenant, opts\.lane\) \}/.test(hub))
  check("both hub-owned tools pass the SESSION tenant into it",
    (hub.match(/tenant: tenantOf\(ctx\)/g) ?? []).length === 2,
    `matches=${(hub.match(/tenant: tenantOf\(ctx\)/g) ?? []).length}`)

  // THE ROW IS NOT THE WHOLE METER. logAIUsage makes four writes; this hub's
  // insert made one. The other two that matter are merged onto it here, gated
  // so they fire only when THIS row carries the tokens.
  check("the hub's own row bumps the fair-use counter with the figure it booked",
    /incrementUsage\(brokerageId, "ai_tokens_monthly", ledgerTokens\)/.test(hub))
  check("the hub's own row records one billing_usage ai_call",
    /recordUsageEvent\(\{ brokerageId, metric: "ai_calls", units: 1 \}\)/.test(hub))
  check("both bumps are gated on THIS row carrying the tokens — never on a survivor's row",
    /if \(run\.tokens\.measured && brokerageId && ledgerTokens > 0\) \{/.test(hub))
  // WHY THE COUNTER IS AN INVOICE FACT AND NOT ONLY A CAP FACT: the overage
  // billing run reads usage_counters — not ai_tool_usage — and derives
  // max(0, used − included) from it. Tokens that stop at the ledger row are
  // tokens the tenant is never billed for.
  {
    const overage = code(F.overage)
    // RULE MOVED BY THE OWNER (CLAUDE.md §5: ai_tool_usage is the cost ledger and feeds the overage projection) — F7 derives
    // AI-token overage from that ledger (one tenant-pinned read, lib/usage/period.ts); video minutes stay on usage_counters.
    const ledgerRead = code("lib/usage/period.ts")
    const invoiceFromLedger = (inv: string, led: string) => /readAITokenLedger\(svc, brokerageId, periodStartIso, periodEndIso\)/.test(inv) && /usedTokens = sumAITokens\(ledger\.rows\)/.test(inv) &&
      /Math\.max\(0, usedTokens - includedTokens\)/.test(inv) && /\.from\("ai_tool_usage"\)[\s\S]{0,200}\.eq\("brokerage_id", brokerageId\)/.test(led)
    check("the AI-token overage invoice is derived from the cost ledger, pinned to the tenant", invoiceFromLedger(overage, ledgerRead))
    check("[control] an invoice that stops reading the ledger is refused", !invoiceFromLedger(overage.replace("usedTokens = sumAITokens(ledger.rows)", "usedTokens = Number(counter.value)"), ledgerRead))
  }

  // F2 — the served model is carried, not named locally.
  check("the generateObject shim reports the model it called",
    /usage: readUsage\(usage, promptForEstimate, servedModel\)/.test(gen) &&
      /const servedModel = modelIdentityFor\(model\)/.test(gen))
  check("GeneratedUsage carries the served model to its callers",
    /model: AIModel \| null/.test(gen))
  check("the smart-reply survivor carries the ROUTED model out instead of naming one",
    /model: usage\.model,/.test(smart) && !/model: "claude-/.test(smart),
    (smart.match(/[^\n]*model: "claude-[^\n]*/) ?? [])[0])
  check("generateObjectRouted already reported which of primary/fallback served",
    /modelUsed {4}= fallback/.test(models) && /model: modelUsed \}/.test(models))
  check("the hub no longer decides model_used by comparing a survivor's NAME",
    !/model: lane === /.test(hub), (hub.match(/[^\n]*model: lane === [^\n]*/) ?? [])[0])
  check("every measured arm in the hub reads its model off a usage object",
    (hub.match(/measured: true,\s*\n\s*inputTokens: usage\.(inputTokens|model)/g) ?? []).length >= 2 ||
      (hub.match(/model: usage\.model,/g) ?? []).length >= 2,
    `matches=${(hub.match(/model: usage\.model,/g) ?? []).length}`)
  check("no measured arm binds a model NAME as a literal",
    !/measured: true,[\s\S]{0,220}?model: "/.test(hub),
    (hub.match(/measured: true,[\s\S]{0,220}?model: "[^"]*"/) ?? [])[0]?.replace(/\s+/g, " "))

  // F3 — the dispatch reads the names the card renders.
  check("the Neighborhood Research card still renders neighborhood/city/state",
    /name: "neighborhood"/.test(client) && /name: "city"/.test(client) && /name: "state"/.test(client))
  check("the Explain This card still renders a single input named `concept`",
    /id: "explain_this"/.test(client) && /name: "concept"/.test(client))
  check("the dispatch reads those field names",
    /field\(params\.neighborhood\)/.test(hub) && /field\(params\.concept\)/.test(hub))
  check("neither tool can reach a model with nothing to work on",
    /if \(!place\) \{/.test(hub) && /if \(!concept\) return refuse\(/.test(hub))

  // F4 — verified, not redone: ToolRun.output is a string and every structured
  // result goes through toPanelText on its way to the panel.
  check("ToolRun.output is typed as a string", /output: string/.test(hub))
  check("every structured tool result is serialised at the boundary",
    (hub.match(/toPanelText\(/g) ?? []).length >= 5,
    `toPanelText calls=${(hub.match(/toPanelText\(/g) ?? []).length}`)
  check("the panel's own store is still Record<string, string>",
    /toolResults, setToolResults\] = useState<Record<string, string>>/.test(client))

  // TENANT — never from the argument list.
  check("executeAITool still resolves identity from the session only",
    /const ctx = await getAgentContext\(\)/.test(hub) && /const brokerageId = ctx\.brokerageId/.test(hub))
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. FINDINGS — found here, not fixed here
// ─────────────────────────────────────────────────────────────────────────────
function findingsLayer(): void {
  console.log("\n6. FINDINGS")

  // CLOSED, and kept here as a note rather than deleted, because the two
  // findings this section used to carry are now ASSERTIONS above and the reader
  // needs to know which way they went:
  //
  //   · "the hub's own model calls are still outside the tenant's fair-use cap"
  //     — CLOSED. runHubModel now takes the session tenant and hands it to
  //     generateTextRouted, so checkAIFairUse caps these two tools; routedTokens
  //     books 0 on the hub's row because logAIUsage wrote the survivor's.
  //   · "the hub's own ai_tool_usage insert bumps no counter but the invoice
  //     one" — CLOSED. executeAITool now bumps usage_counters.ai_tokens_monthly
  //     and billing_usage.ai_calls when, and only when, THIS row carries the
  //     tokens. usage_counters is what lib/billing/ai-overage.ts derives the
  //     tenant's billable overage from, so this was an invoice defect, not only
  //     a cap one.
  //
  // WHAT WAS STILL OPEN one layer down is now CLOSED from both ends: a lane
  // that neither ledgers nor names its model still books 0 here
  // (lane_reports_no_usage), but lib/inbox/smart-replies.ts now takes the
  // tenant through to generateObjectRouted when its caller passes one, and the
  // formerly unledgered caller — app/api/inbox/smart-replies/route.ts — was
  // DELETED 2026-08-27 (zero callers; tombstone at
  // lib/inbox/smart-replies.ts:generateSmartReplies). Every remaining caller of
  // the smart-reply lane books its spend: this hub on its own ai_tool_usage
  // row, and any tenant-passing caller through the routed lane.
  finding(
    "the smart-reply lane's unledgered HTTP door is gone",
    "lib/inbox/smart-replies.ts ledgers/caps through generateObjectRouted when handed a brokerageId. Through this " +
    "hub the spend is booked by executeAITool (measured counts, both counters). The one caller that historically " +
    "rode it unbilled — app/api/inbox/smart-replies/route.ts — was deleted (no callers anywhere in first-party " +
    "source; tombstone names the survivor), so no unbilled path onto this lane remains in the tree.",
  )
  finding(
    "three client-education tools ride the 'unspecified' routing row",
    "AI_TASK_ROUTING has no key for client education, property comparison or an affordability narrative, so " +
    "explainTerm, compareProperties and runAffordabilityTool ledger feature='unspecified'. Left alone " +
    "deliberately: adding routing rows changes which model serves them, which is a product decision. " +
    "researchNeighborhood is the exception — a row named neighborhood_research already existed and it now rides it.",
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. NEGATIVE CONTROLS — a check that cannot fail proves nothing
// ─────────────────────────────────────────────────────────────────────────────
interface Control { file: string; find: string; replace: string }

function controlled(label: string, c: Control): void {
  const before = raw(c.file)
  const beforeSha = sha(c.file)
  const after = before.replace(c.find, c.replace)
  if (after === before) {
    console.log(`  ✗ NEGATIVE CONTROL ${label} — PATCH DID NOT APPLY; proves nothing`)
    failures.push(`negative control did not apply: ${label}`)
    return
  }
  writeFileSync(join(ROOT, c.file), after)
  let wentRed = false
  try {
    const child = spawnSync("npx", ["tsx", "scripts/ai-tools-hub-tenanted-spend-simulator.ts", "--assert-only"], {
      cwd: ROOT, encoding: "utf8", env: { ...process.env, AITH_TENANT_SIM_CHILD: "1" },
    })
    wentRed = child.status !== 0
  } finally {
    writeFileSync(join(ROOT, c.file), before)
    if (sha(c.file) !== beforeSha) {
      console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
      failures.push(`FAILED TO RESTORE ${c.file}`)
      return
    }
  }
  console.log(wentRed
    ? `  ✓ NEGATIVE CONTROL ${label} — went RED as required`
    : `  ✗ NEGATIVE CONTROL ${label} — STAYED GREEN with the defect present`)
  if (!wentRed) failures.push(`negative control stayed green: ${label}`)
}

// ─────────────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  if (!CHILD) console.log("AI TOOLS HUB — whose bill it is, which model served it, and what the tool was handed\n")

  hub = (await import(pathToFileURL(join(ROOT, F.hub)).href)) as unknown as Hub

  await tenantLayer()
  await fieldsLayer()
  await servedModelLayer()
  await identityLayer()
  constructLayer()
  if (!CHILD) findingsLayer()

  if (!ASSERT_ONLY) {
    console.log("\n7. NEGATIVE CONTROLS")

    // F1.1 — the tenant taken back off the routed call: unbilled, uncapped again.
    controlled("a routed education-tool call made with no tenant again", {
      file: F.hub,
      find: `    userId: tenant.userId,
    brokerageId: tenant.brokerageId,
    agentId: tenant.agentId ?? undefined,
  })

  return {
    output: toPanelText({
      term,`,
      replace: `    userId: tenant.userId,
    brokerageId: null,
    agentId: tenant.agentId ?? undefined,
  })

  return {
    output: toPanelText({
      term,`,
    })

    // F1.2 — the same call booked twice: once by the routed lane, once here.
    controlled("the routed lane's spend booked a second time on the hub's row", {
      file: F.hub,
      find: "  if (tenant.brokerageId) {",
      replace: "  if (false) {",
    })

    // F1.3 — the HUB'S OWN model call made with no tenant again: uncapped, and
    //        off every counter logAIUsage bumps.
    controlled("the hub's own model call made with no tenant again", {
      file: F.hub,
      find: `    userId: opts.tenant.userId,
    brokerageId: opts.tenant.brokerageId,`,
      replace: `    userId: opts.tenant.userId,
    brokerageId: null,`,
    })

    // F1.4 — the counter rails dropped: the row lands, the cap and the overage
    //        invoice never see the spend.
    controlled("a row the hub books itself bumping no fair-use counter", {
      file: F.hub,
      find: "  if (run.tokens.measured && brokerageId && ledgerTokens > 0) {",
      replace: "  if (false && run.tokens.measured && brokerageId && ledgerTokens > 0) {",
    })

    // F1.5 — the counter rails fired on EVERY row, including the ones a
    //        survivor's logAIUsage already bumped for. Double count.
    controlled("the counter bumped on a row whose spend a survivor already booked", {
      file: F.hub,
      find: "  if (run.tokens.measured && brokerageId && ledgerTokens > 0) {",
      replace: "  if (brokerageId) {",
    })

    // F2.1 (lane 99B) — the pinned-model mutation this control used to apply lived in the hub's
    // usageToTokens, which is DELETED (tombstone in app/actions/ai-tools-hub.ts): its two callers'
    // survivor now books its own calls, so the hub no longer books social usage at all. The
    // defect that replaced it as the live risk is the DOUBLE-BILL — the hub booking the social
    // survivor's reported usage again on top of the survivor's own logAIUsage row.
    controlled("the social survivor's usage booked AGAIN by the hub (double-bill)", {
      file: F.hub,
      find: `    tokens: {
      measured: false,
      reason: "booked_by_survivor",
      detail: "generateSocialPostContent → bookedGenerateObject`,
      replace: `    tokens: res.usage && res.usage.model ? { measured: true, inputTokens: res.usage.inputTokens, outputTokens: res.usage.outputTokens, model: res.usage.model } : {
      measured: false,
      reason: "booked_by_survivor",
      detail: "generateSocialPostContent → bookedGenerateObject`,
    })

    // F2.1b — the same defect on the tool the hub runs itself.
    controlled("an education tool's row stamped with a model name instead of the served one", {
      file: F.hub,
      find: `  return {
    measured: true,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    model: usage.model,
  }
}`,
      replace: `  return {
    measured: true,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    model: "claude-sonnet",
  }
}`,
    })

    // F2.2 — tokens booked against a model nobody could name (m508's defect).
    controlled("tokens booked with no model to attribute them to", {
      file: F.hub,
      find: `  if (!usage.model) {
    return {
      measured: false,
      reason: "lane_reports_no_usage",
      detail: \`generateSmartReplies reported`,
      replace: `  if (false) {
    return {
      measured: false,
      reason: "lane_reports_no_usage",
      detail: \`generateSmartReplies reported`,
    })

    // F2.3 — the shim going back to not naming the model it called.
    controlled("the generateObject shim discarding the model it called", {
      file: F.generate,
      find: "usage: readUsage(usage, promptForEstimate, servedModel),",
      replace: "usage: readUsage(usage, promptForEstimate, null),",
    })

    // F2.4 — the smart-reply lane naming a model instead of reporting one.
    controlled("the smart-reply lane naming its pinned model instead of the served one", {
      file: F.smart,
      find: "        model: usage.model,",
      replace: '        model: "claude-sonnet",',
    })

    // F3.1 — the dispatch reading a field the card does not render.
    controlled("neighborhood_research reading a field the form does not collect", {
      file: F.hub,
      find: `        [field(params.neighborhood), field(params.city), field(params.state)].filter(Boolean).join(", ")`,
      replace: `        ""`,
    })

    // F3.2 — the same defect on the second tool.
    controlled("explain_this reading params.term again", {
      file: F.hub,
      find: "const concept = field(params.concept) ?? field(params.term)",
      replace: "const concept = field(params.term)",
    })

    // F1.3 — the tenant taken from the browser rather than the session.
    controlled("the tenant read off the session's user id replaced by the browser's claim", {
      file: F.hub,
      find: "  return { userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId }",
      replace: "  return { userId: ctx.userId, brokerageId: null, agentId: ctx.agentId }",
    })
  }

  if (findings.length && !CHILD) {
    console.log(`\nFINDINGS (${findings.length}) — reported, not failed:`)
    for (const f of findings) console.log(`  ⚠ ${f}`)
  }

  console.log("")
  if (failures.length) {
    console.log(`RESULT: FAILED (${failures.length} of ${pass + failures.length} assertions)`)
    for (const f of failures) console.log(`  · ${f}`)
    console.log("❌ AI_TOOLS_HUB_TENANTED_SPEND_FAIL")
    process.exit(1)
  }
  console.log(
    `RESULT: PASSED (${pass} assertions) — every AI Toolkit tool's spend lands on exactly one ai_tool_usage row ` +
    `against the session's tenant, the model on that row is the one the lane says served the call rather than the ` +
    `one it pins, counts that cannot be attributed to a model book zero instead of being priced against a guess, ` +
    `and no tool reaches a model with a field its own form never collected`,
  )
  console.log("✅ AI_TOOLS_HUB_TENANTED_SPEND_PASS")
}

main().catch((e) => { console.error(e); process.exit(1) })
