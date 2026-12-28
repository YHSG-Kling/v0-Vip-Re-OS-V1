#!/usr/bin/env tsx
/**
 * scripts/wave159-va-guard.ts — wave 159 round QZ (screen pass 8), fix lane VA: the Marketing Studio's Catalog ("studio") and its
 * Create → presentation choice ("studio-create-choice"), scores-p7/score-T2.md (task 3 and substance 3 on studio; substance 3 on
 * studio-create-choice).
 *
 *   A  placement: "Approval and next steps" — the work waiting on the agent — comes DIRECTLY under the Catalog heading, above the
 *      Create card, the status chips and the flow; never over an error, a first load or the one empty state; while a Create form
 *      is open its "Review them in Approvals" is a secondary (outlined) button
 *   B  the piece's story: a row only for a fact the record holds; every missing one said once, in one plain sentence; the chain
 *      ("Path") only the links on record, and only when it says more than Artifact and Channels
 *   C  one approval truth: the summary names the piece the viewer's queue does not hold and who approves it, in the rule its own
 *      door enforces; a piece the viewer decides in Approvals is not also "Not available" in its story
 *   D  the rail: the current page's own menu item is never left out because a sibling shares its path (the data capture had no
 *      highlighted "Marketing Studio")
 *   E  the 390 tab strip ends at its last shown tab (no blank slot before "More"); the delegation hint is addressed to the agent
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-va-guard.ts
 * Red at base:  W159VA_ROOT=<a tree at d98c45103> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-va-guard.ts
 * Harness: scripts/wave159-uc-guard.ts's (module seams; every app/actions/* module is stubbed, nothing is called, no database, no
 * network).
 *
 * BLIND SPOTS (published beside the numbers): nothing here runs a browser. The Catalog loads its rows in an effect, which server
 * rendering never runs, so the decisions card and the story are not rendered: their ORDER and wiring are read from stripped source
 * and their WORDS from the exported pure helpers (decisionsEmptyLine, elsewhereDecider, storyFacts, chainLine, storyBlocked,
 * approvalsLinkClass). The 390 strip is judged on class tokens, not measured pixels. The rail is judged through its pure function
 * (sidebarItemsShownOnPage) on the real agent menu; the page's links are handed in as the paths the rail's reader would collect.
 * The delegation hint's "is this the agent themself" test is the panel's own (one principal on the board), not re-derived.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159VA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (wave159-ta-guard's): modules load from ROOT; Next-only specifiers and server actions are stubbed ─────────────────────
const G = globalThis as any
G.__VA = { React: null as any }
const S = "globalThis.__VA"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/marketing/studio'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
}
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)

const CCC = "app/dashboard/marketing/studio/components/content-command-center.tsx"
const PDF = "app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"
const CLIENT = "app/dashboard/marketing/studio/marketing-studio-client.tsx"
const DELEGATION = "app/dashboard/marketing/studio/components/agent-delegation-panel.tsx"
const SIDEBAR = "app/components/layout/sidebar.tsx"
const NAV = "app/config/navigation-config.ts"
const CATALOG = "lib/marketing/content-catalog.ts"
const SCRIPT_DOOR = "app/actions/video-generation.ts"
const QUEUE = "lib/kernel/approval-queue-aggregator.ts"
const TABS = "app/components/ui/tabs.tsx"

/** A story row, shaped as lib/marketing/content-catalog.ts CatalogRow carries it (only the fields the story reads). */
function storyRow(over: Record<string, unknown> = {}): any {
  return {
    key: "newsletter_campaigns:n1", sourceType: "newsletter_campaigns", sourceId: "n1", title: "First-home path — January", artifactLabel: "Newsletter",
    lifecycle: { stage: "awaiting_approval", label: "Awaiting approval", evidence: "" }, blocked: [], actions: [],
    creatorName: null, visibility: null, rightsVerdict: null, rights: null, providerCostVisibility: "shown", providerCostUsd: null, campaign: null,
    channelLabels: ["Email"], leadLinkVisibility: "shown", leadLink: null, recipientContactId: null, version: null, expiresAt: null, topics: [],
    campaignPurposeLabel: null, audience: null, scheduledAt: null, engagement: null, attributedResults: null, lastDecision: null, arbiterChoice: null,
    receipts: [], nextAction: null, ...over,
  }
}
/** The words a story row's fallback printed at base: a value that is not one. */
const NON_VALUES = ["unknown", "none", "none linked", "none recorded", "not stated", "No campaign", "no delivery channel", "not recorded"]
/** as a FALLBACK value (`?? "…"`, `|| "…"`, `: "…"`) — never an attribute such as preload="none" */
const nonValuesIn = (src: string) => NON_VALUES.filter((w) => new RegExp(`(\\?\\?|\\|\\||:)\\s*"${w}"`).test(src))

async function main() {
  const React = await import("react")
  G.__VA.React = React
  ;(globalThis as any).React ??= React
  console.log(`wave159-va-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)
  const ccc = code(CCC), pdf = code(PDF), client = code(CLIENT), delegation = code(DELEGATION), sidebar = code(SIDEBAR), catalog = code(CATALOG)
  check("[control] the files this guard judges are readable on this tree", [ccc, pdf, client, delegation, sidebar, catalog, code(SCRIPT_DOOR), code(QUEUE), code(TABS)].every((s) => s.length > 0))
  const C = await load(CCC)
  const seam = C?.contentCommandCenterProofSeam ?? {}
  const SB = await load(SIDEBAR)
  const N = await load(NAV)
  check("[control] the Catalog, the rail and the menus load on this tree (each judged module is the real one)", !C?.__err && !SB?.__err && !N?.__err, [C?.__err, SB?.__err, N?.__err].filter(Boolean).join(" | "))

  // ═══ A. PLACEMENT ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the work waiting on the agent leads the tab; with a Create form open it steps back")
  {
    /** where the card sits: before the Create panel, the chips and the flow, and the flow before the pieces */
    const order = (src: string) => {
      const at = (s: string) => src.indexOf(s)
      const o = { title: at('aria-labelledby="ccc-title"'), decisions: at('aria-labelledby="ccc-decisions"'), create: at("{createPanel}"), chips: at('aria-label="Filter by where it stands"'), flow: at('aria-labelledby="ccc-flow"'), pieces: at('aria-labelledby="ccc-artifacts"') }
      return { ...o, leads: o.title >= 0 && o.decisions > o.title && o.create > o.decisions && o.chips > o.decisions && o.flow > o.decisions && o.pieces > o.flow }
    }
    const baseShape = `<section aria-labelledby="ccc-title"></section>{createPanel}<nav aria-label="Filter by where it stands"></nav><section aria-labelledby="ccc-decisions"></section><section aria-labelledby="ccc-flow"></section><section aria-labelledby="ccc-artifacts"></section>`
    check("A1 POSITIVE CONTROL the order finder refuses the pass-7 shape (heading → Create → chips → decisions → flow) and accepts decisions straight under the heading",
      !order(baseShape).leads && order(baseShape.replace('<section aria-labelledby="ccc-decisions"></section>', "").replace("</section>{createPanel}", '</section><section aria-labelledby="ccc-decisions"></section>{createPanel}')).leads)
    const o = order(ccc)
    check("A1 NEGATIVE (red at base) — \"Approval and next steps\" comes directly under the Catalog heading: before the Create panel, the status chips and the flow; the flow still precedes the pieces",
      o.leads, o)
    check("A2 NEGATIVE (red at base) — the card is drawn only once a reading exists: never over an error, a first load or the one empty state (the empty state stays the one thing an empty studio says)",
      /const ready = !error && !\(loading && rows\.length === 0\) && !empty\b/.test(ccc) && /\{ready \? \(\s*<section aria-labelledby="ccc-decisions"/.test(ccc)
        && /\) : empty \? \(/.test(ccc) && (ccc.match(/data-surface-state="empty"/g) ?? []).length === 1)
    const flowAt = ccc.indexOf('aria-labelledby="ccc-flow"'), piecesAt = ccc.indexOf('aria-labelledby="ccc-artifacts"'), footAt = ccc.indexOf("Results count only measured outcomes on the record")
    check("A3 NEGATIVE (red at base) — the results footnote sits under the flow it describes (the leading card says only what waits on you)", footAt > flowAt && footAt < piecesAt && flowAt > 0, { flowAt, footAt, piecesAt })
    const look = fn(seam, "approvalsLinkClass")
    check("A4 NEGATIVE (absent at base) — \"Review them in Approvals\" is filled while it is the tab's next step and OUTLINED while a Create form is open (one filled call to action, the form's)",
      !!look && /\bbg-primary\b/.test(look(false)) && /\btext-primary-foreground\b/.test(look(false)) && !/\bbg-primary\b/.test(look(true)) && /\bborder\b/.test(look(true)), look ? [look(false), look(true)] : absent("approvalsLinkClass"))
    const nextRow = /<div className="[^"]*" data-ccc-next-row="">([\s\S]*?)<\/div>/.exec(ccc)?.[1] ?? ""
    check("A4 NEGATIVE (red at base) — the link takes that look from whether a Create form is open, and stays the one Approvals link in the next-step row",
      /data-ccc-your-approvals=""/.test(nextRow) && /\$\{approvalsLinkClass\(createOpen\)\}/.test(nextRow) && /const \[createOpen, setCreateOpen\] = useState\(false\)/.test(ccc), nextRow.slice(0, 300))
    check("A5 NEGATIVE (red at base) — the Catalog hands its Create panel an onOpenChange and still draws {createPanel} once; the Create panel reports whether a form is open (kind chosen)",
      /cloneElement\(createPanelNode, \{ onOpenChange: setCreateOpen \}\)/.test(ccc) && (ccc.match(/\{createPanel\}/g) ?? []).length === 1
        && /export default function ArtifactPdfStudio\(\{ onOpenChange \}: \{ onOpenChange\?: \(open: boolean\) => void \} = \{\}\)/.test(pdf)
        && /useEffect\(\(\) => \{ onOpenChange\?\.\(kind !== null\) \}, \[kind, onOpenChange\]\)/.test(pdf))
    check("A5 POSITIVE CONTROL the studio still mounts the Create panel exactly as before (one mount, no new prop — wave159-fd B3 / fq2 D7 hold)",
      /<ContentCommandCenter [^>]*createPanel=\{<ArtifactPdfStudio \/>\}/.test(client) && (client.match(/<ArtifactPdfStudio\b/g) ?? []).length === 1)
  }

  // ═══ B. THE STORY ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the piece's story: only facts on record; what is missing is said once, plainly")
  {
    const story = ccc.slice(ccc.indexOf('aria-labelledby="ccc-detail"'), ccc.indexOf("{canLink ? ("))
    const specimen = `<dt className="text-muted-foreground">Made by</dt><dd>{selected.creatorName ?? "unknown"}</dd><dt>Topic</dt><dd>{x || "none linked"}</dd><dt>Purpose</dt><dd>{p ?? "not stated"}</dd>`
    check("B1 POSITIVE CONTROL the finder sees the pass-7 fallbacks it was written for (\"unknown\", \"none linked\", \"not stated\" printed as values)",
      nonValuesIn(specimen).length === 3, nonValuesIn(specimen))
    check("B1 NEGATIVE (red at base) — the story prints no non-value as a value: no \"unknown\", \"none\", \"none linked\", \"none recorded\", \"not stated\", \"No campaign\", \"no delivery channel\" or \"not recorded\" in a row",
      story.length > 0 && nonValuesIn(story).length === 0, nonValuesIn(story))
    const facts = fn(seam, "storyFacts")
    const sparse = facts ? facts(storyRow(), null) : null
    check("B2 NEGATIVE (absent at base) — a sparse record (a title, an artifact and one channel — the shape of the fixture's January newsletter) draws only what it holds, and says the rest in ONE sentence that names each missing fact",
      !!sparse && sparse.channels === "Email" && sparse.madeBy === null && sparse.topic === null && sparse.campaign === null && sparse.purpose === null && sparse.budget === null && sparse.chain === null
        // PIN MOVED (round QZ pass 11, lane YA — reviewer: "Not on record yet: rights, contact, version …" read as system language):
        // the sentence leads in plain words ("Not recorded for this piece yet: usage rights, a linked contact …"); the rule held is
        // unchanged — ONE sentence that names each missing fact
        && typeof sparse.notRecorded === "string" && /^Not recorded for this piece yet: /.test(sparse.notRecorded) && (sparse.notRecorded.match(/\./g) ?? []).length === 1
        && ["who made it", "rights", "cost", "version", "topic", "campaign", "purpose", "audience", "schedule", "engagement", "results", "delivery receipt", "decision", "next step"].every((w) => sparse.notRecorded.includes(w))
        && !/unknown|\bnone\b|not stated/.test(sparse.notRecorded), sparse ?? absent("storyFacts"))
    check("B2 NEGATIVE (absent at base) — with no decision on record and nothing set to follow, the sentence says so (wave 159 K2's rule: \"nothing is promised to follow\")",
      !!sparse && /so nothing is promised to follow\.$/.test(sparse.notRecorded ?? ""), sparse?.notRecorded)
    const rich = facts ? facts(storyRow({
      creatorName: "Jordan Lee", visibility: null, topics: [{ title: "Closing costs" }], receipts: [{ id: "r1" }, { id: "r2" }], engagement: { leads: 2 },
      campaign: { id: "c1", name: "Winter buyers" }, providerCostVisibility: "restricted", leadLinkVisibility: "restricted",
      nextAction: { actionLabel: "Send the follow-up", dueAt: null, managerLabel: null, status: "open", why: null },
    }), { budgetTotal: 500, budgetSpent: 120 }) : null
    check("B3 POSITIVE CONTROL (absent at base) a fact the record holds is still drawn: maker, topic, campaign and its budget, engagement, the restricted cost and lead link (a fact about the seat), and a chain that names topic → … → next",
      !!rich && rich.madeBy === "Jordan Lee" && rich.topic === "Closing costs" && rich.campaign === "Winter buyers" && /\$500\.00 budget · \$120\.00 spent/.test(rich.budget ?? "")
        && rich.engagement === "2 leads" && rich.cost === "Only finance admins see this" && rich.leadLink === "restricted to the lead desk"
        && /^Closing costs → Newsletter → Email → 2 receipts → 2 leads → next: Send the follow-up$/.test(rich.chain ?? "")
        && !/topic|engagement|delivery receipt|next step|campaign\b/.test(rich.notRecorded ?? "") && !/nothing is promised/.test(rich.notRecorded ?? ""), rich ?? absent("storyFacts"))
    const chain = fn(seam, "chainLine")
    check("B4 NEGATIVE (absent at base) — the chain (\"Path\") holds only the links on record, and is not drawn when it would only repeat Artifact and Channels",
      !!chain && chain(storyRow()) === null && chain(storyRow({ receipts: [{ id: "r" }] })) === "Newsletter → Email → 1 receipt" && !/no topic|no receipt|engagement unknown|no next trigger/.test(String(chain(storyRow({ receipts: [{ id: "r" }] })))),
      chain ? [chain(storyRow()), chain(storyRow({ receipts: [{ id: "r" }] }))] : absent("chainLine"))
    check("B5 NEGATIVE (red at base) — the story draws each row only from its fact (facts.X ? <dt>…) and the missing ones in the one sentence; the decision box only when a decision is on record",
      /* PIN MOVED (round QZ pass 11, lane YA): the story also tells storyFacts whether it already shows the viewer's next step (the
         piece is in their approval queue — the same test as "you decide it there"), so the sentence does not also say "next step"
         is missing; wave159-ya drives that */
      /* PIN MOVED (round QZ pass 12, lane AA): that test is now the story's own line (storyDecision) saying the viewer decides the
         piece — the same answer as the card's count; the rule held is unchanged */
      /const facts = selected \? storyFacts\(selected, budget, !!said && said\.kind !== "elsewhere"\) : null/.test(ccc) && /\{facts\.madeBy \? <><dt/.test(story) && /\{facts\.topic \? <><dt/.test(story)
        && /\{facts\.chain \? <><dt className="text-muted-foreground">Path<\/dt><dd data-testid="ccc-chain">/.test(story) && /\{facts\.purpose \? <><dt className="text-muted-foreground">Purpose<\/dt><dd data-testid="ccc-campaign-purpose">/.test(story)
        && /data-ccc-not-recorded="">\{facts\.notRecorded\}/.test(story) && /\{selected\.arbiterChoice \? \(\s*<div[^>]*data-testid="ccc-arbiter-choice"/.test(story))
  }

  // ═══ C. ONE APPROVAL TRUTH ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the summary names the piece someone else decides, and who; the story says one thing about approving")
  {
    const door = code(SCRIPT_DOOR)
    const fnBody = door.slice(door.indexOf("export async function updateScriptApprovalStatus"), door.indexOf("export async function", door.indexOf("export async function updateScriptApprovalStatus") + 10))
    // the queue's ONE mention of video_scripts_library is its approve WRITER (applyMarketingAssetApproval, the admin console's); the
    // listing reads none, so a script is in "your approval queue" only through a legacy approval_items row (matched by linkedId —
    // wave159-ta D4) and is otherwise decided at its own door (the finder's positive control: it does see that writer)
    const q = code(QUEUE)
    const wAt = q.indexOf("export async function applyMarketingAssetApproval"), wEnd = q.indexOf("export async function", wAt + 10)
    const scriptReads = (src: string) => (src.match(/\.from\("video_scripts_library"\)/g) ?? []).length
    const scriptsListed = { writer: wAt >= 0 ? scriptReads(q.slice(wAt, wEnd)) : -1, elsewhere: wAt >= 0 ? scriptReads(q.slice(0, wAt) + q.slice(wEnd)) : -1 }
    const R = await load("lib/auth/resolve-user-role.ts")
    const admits = fn(R, "isAdminOrBroker")
    const seats = admits ? Object.fromEntries(["agent", "team_lead", "broker", "compliance_officer"].map((t) => [t, admits({ user_type: t })])) : null
    // PIN MOVED (round QZ pass 11, lane YF — the owner, 2026-12-26: "an agent can approve their video script"; owner ruling OI-P7-8).
    // The door the sentence names now admits the roster with reach over the script's agent AND the script's own agent for its own
    // script, and asks ONE rule for its writer (lib/kernel/approval-authority.ts scriptSelfApprovalVerdict — an agent's own script
    // unless its words carry a hard fair-housing finding; any other writer refused with the library's sentence, which moved there).
    // The rule held is unchanged: the door enforces exactly what elsewhereDecider says (test:wave159-yf drives the door).
    const kernelSrc = code("lib/kernel/approval-authority.ts")
    // PIN MOVED (round QZ pass 12, lane AA — the Studio's card now counts a script by the door's own answer): the door's reach rule,
    // role gate and writer rule moved, unchanged and in the same order, into ONE kernel function the door and the catalog both ask
    // (lib/kernel/approval-authority.ts decideVideoScriptApproval); the door throws its refusal. The rule held is unchanged: the
    // door admits the roster with reach, an agent for its OWN script only, and asks the one writer rule — read in that function now.
    const scriptRule = kernelSrc.slice(kernelSrc.indexOf("export async function decideVideoScriptApproval"), kernelSrc.indexOf("export function approvalsPageListsPiece"))
    check("C1 POSITIVE CONTROL the door the sentence names enforces what it says: updateScriptApprovalStatus admits the tenant-admin roster (an agent no, a team lead, broker or compliance officer yes) with reach over the writer, an agent for its OWN script only, and asks the one writer rule; and the approval queue lists no video script from its own table (its one read of it is its approve writer) — a script reaches the queue only as a legacy approval_items row, which the card counts as the viewer's",
      /authority\.decideVideoScriptApproval\(supabase, \{/.test(fnBody) && /if \(!decided\.ok\) throw new Error\(decided\.reason\)/.test(fnBody)
        && /if \(!isAdminOrBroker\(\{ user_type: userType \}\) && reach\.basis !== "own work"\) return \{ ok: false, reason: SCRIPT_ROLE_GATE_REFUSAL \}/.test(scriptRule) && /assertOverseesAgentWork\(/.test(scriptRule) && /scriptSelfApprovalVerdict\(/.test(scriptRule)
        && /const SCRIPT_ROLE_GATE_REFUSAL = "Only brokers and admins can change a script's approval status"/.test(kernelSrc)
        && /You wrote this script, so someone else must approve it/.test(kernelSrc) && /if \(agentSeat && !flagged\) return \{ self: true, allowed: true/.test(kernelSrc)
        && !!seats && seats.agent === false && seats.team_lead === true && seats.broker === true && seats.compliance_officer === true
        && scriptsListed.writer === 1 && scriptsListed.elsewhere === 0 && /id: `vsn:\$\{/.test(q), { seats, R: R?.__err, body: fnBody.length, scriptsListed })
    const line = fn(seam, "decisionsEmptyLine"), decider = fn(seam, "elsewhereDecider")
    const scriptDecider = decider ? decider({ sourceType: "video_scripts_library" }) : null
    const named = line && decider ? line(3, 2, [{ title: "Three costs first-time buyers forget", decider: scriptDecider }]) : null
    // PIN MOVED (round QZ pass 11, lane YA — reviewer: "2 pieces are waiting for your approval" beside "3 awaiting approval", and the
    // script sentence did not say it was the third): the line now leads with the total and calls the named piece "the other one".
    // The rule held is unchanged — the piece and who decides it are named, in the door's own words (wave159-ya pins the new shape).
    check("C2 NEGATIVE (absent at base) — \"1 more is with its approver\" names the piece and its approver: the video script, and a team lead or broker over its writer or the compliance officer, in the video library",
      !!named && named.includes("“Three costs first-time buyers forget”") && named.includes(`${scriptDecider}.`) && /\b2 are yours to decide\b/.test(named), named ?? absent("elsewhereDecider"))
    check("C3 POSITIVE CONTROL the readings without that list are unchanged (wave159-ta D4, wave159-fd A1), and a list that does not account for every piece is never named as the whole",
      !!line && line(3, 1) === "1 piece is waiting for your approval. 2 more are with their approver." && line(3, null) === "3 pieces are awaiting approval." && line(3, 0) === "Nothing is waiting on your decision — 3 pieces are with their approver."
        && line(0, 0) === "Nothing is waiting on your decision." && line(3, 1, [{ title: "x", decider: null }]) === "1 piece is waiting for your approval. 2 more are with their approver.")
    check("C4 NEGATIVE (absent at base) — with nothing of the viewer's waiting, the card still names whose the waiting piece is; a piece whose door this screen cannot read is \"with its approver\", never an invented rule",
      !!line && !!decider && line(1, 0, [{ title: "Three costs first-time buyers forget", decider: scriptDecider }]) === `Nothing is waiting on your decision. “Three costs first-time buyers forget” ${scriptDecider}.`
        && decider({ sourceType: "newsletter_campaigns" }) === null && line(1, 0, [{ title: "Q", decider: null }]) === "Nothing is waiting on your decision. “Q” is with its approver.")
    // PIN MOVED (round QZ pass 12, lane AA): the list handed in is approvalTally's — a piece that carries its door's decision is
    // the viewer's or someone else's by that decision (test:wave159-aa); for a piece without one the rule held here is unchanged and
    // is now DRIVEN: exactly the awaiting pieces the queue does NOT hold, each with elsewhereDecider, and nothing until it is read.
    const tallyOf = fn(seam, "approvalTally")
    const undecided = (id: string, sourceType = "newsletter_campaigns") => ({ title: id, sourceType, sourceId: id, lifecycle: { stage: "awaiting_approval" } })
    const t5 = tallyOf ? tallyOf([undecided("a"), undecided("b", "video_scripts_library"), { ...undecided("c"), lifecycle: { stage: "draft" } }], new Set(["a"])) : null
    check("C5 NEGATIVE (red at base) — the card hands in exactly the awaiting pieces the viewer's queue does NOT hold, and only once the queue was read",
      !!t5 && JSON.stringify(t5.elsewhere) === JSON.stringify([{ title: "b", decider: decider ? decider({ sourceType: "video_scripts_library" }) : "?" }]) && tallyOf([undecided("a")], undefined).elsewhere.length === 0 && tallyOf([undecided("a")], undefined).yours === null
        && /const tally = approvalTally\(shown, queueIds\)/.test(ccc) && /decisionsEmptyLine\(awaitingShown, tally\.yours, tally\.elsewhere, tally\.where\)/.test(ccc), t5 ?? absent("approvalTally"))
    const rule = typeof seam.APPROVAL_RULE_LINE === "string" ? seam.APPROVAL_RULE_LINE : ""
    // PIN MOVED (round QZ pass 11, lane YF — the owner: "an agent can approve their video script"): the video-script exception now
    // says what that door enforces — the video library, and someone over the agent only for a fair-housing problem. Rule held: the
    // line names the script's door and its one exception, beside wave159-uc C1's rule.
    check("C6 NEGATIVE (red at base) — the rule line beside the count carries the video-script exception, and keeps wave159-uc C1's rule (maker, team lead or broker over them, first decision, publication policy)",
      /a video script in the video library/.test(rule) && /fair-housing problem goes to someone over its agent/.test(rule) && /agent who made a piece can approve it/.test(rule) && /team lead or broker over that agent/.test(rule) && /first decision counts/.test(rule) && /publication policy/.test(rule), rule)
    const blocked = fn(seam, "storyBlocked")
    const panelReason = "approving from this panel is for a broker or admin — the piece's own agent, or a team lead or admin over that agent, decides it in Approvals"
    const nl = storyRow({ blocked: [{ kind: "approve", reason: panelReason }] })
    check("C7 NEGATIVE (absent at base) — a piece the viewer decides in Approvals is not also \"Not available — approving from this panel …\" in its story",
      !!blocked && blocked(nl, new Set(["n1"])).length === 0, blocked ? blocked(nl, new Set(["n1"])) : absent("storyBlocked"))
    check("C7 POSITIVE CONTROL (absent at base) every other refusal stands: the same piece outside the viewer's queue (or before the queue is read) keeps it, and a refusal of another kind on a queue piece stays",
      !!blocked && blocked(nl, new Set()).length === 1 && blocked(nl, null).length === 1
        && blocked(storyRow({ blocked: [{ kind: "send_personal_email", reason: "x" }, { kind: "approve", reason: panelReason }] }), new Set(["n1"])).map((b: any) => b.kind).join() === "send_personal_email"
        && blocked(storyRow({ sourceType: "marketing_assets", blocked: [{ kind: "approve", reason: "not in your scope" }] }), new Set(["n1"])).length === 1)
    const arm = /case "newsletter_campaigns":[^\n]*?:\s*\n/.exec(catalog)?.[0] ?? ""
    const armSources = [...arm.matchAll(/case "([a-z_]+)":/g)].map((m) => m[1]).sort().join()
    const mirror = seam.QUEUE_DECIDED_SOURCES instanceof Set ? [...seam.QUEUE_DECIDED_SOURCES].sort().join() : ""
    // PIN MOVED (round QZ pass 11, lane YF — owner ruling OI-P7-3): the arm's offer is now THE ONE function's answer
    // (offerPieceDecision, writing approve_queue), and its refusals are that function's own words — the old panel line is gone. The
    // rule held is unchanged: the mirror list IS the arm.
    // PIN MOVED (round QZ pass 11, lane YL — the compliance officer's pointer is true per kind, complianceDecisionPointer): the
    // offer now names the piece's kind first. The rule held is unchanged: the arm's offer is THE ONE function's answer, writing
    // approve_queue.
    check("C8 POSITIVE CONTROL (absent at base) the Catalog's list of queue-decided sources IS the catalog's own arm (the one whose Approve writes approve_queue, decided by the one function)",
      armSources.length > 0 && mirror === armSources && !catalog.includes(panelReason) && /offerPieceDecision\(CATALOG_PIECE_KIND\[row\.sourceType\], piece, add, blocked, \{ approve: "Approve", approveWriter: "approve_queue"/.test(catalog), { armSources, mirror })
    const story = ccc.slice(ccc.indexOf('aria-labelledby="ccc-detail"'), ccc.indexOf("{canLink ? ("))
    // PIN MOVED (round QZ pass 12, lane AA — the brief: "It is in your approval queue — you decide it there" sat above the panel's
    // own working Approve and Reject). The story's line is storyDecision's (one decision with the card); for a piece without a door
    // decision the rule held here is unchanged and now DRIVEN: a queue piece says the viewer decides it in Approvals (and "here or in
    // Approvals" only when this panel offers its Approve), with the card's link; a piece the queue does not hold names who decides it.
    const sayOf = fn(seam, "storyDecision")
    const waiting = (over: Record<string, unknown> = {}) => ({ title: "n1", sourceType: "newsletter_campaigns", sourceId: "n1", lifecycle: { stage: "awaiting_approval" }, actions: [], ...over })
    const inQueue = sayOf ? sayOf(waiting(), new Set(["n1"])) : null, offeredHere = sayOf ? sayOf(waiting({ actions: [{ kind: "approve" }] }), new Set(["n1"])) : null
    const notHeld = sayOf ? sayOf(waiting({ sourceType: "video_scripts_library" }), new Set()) : null
    check("C9 NEGATIVE (red at base) — the story lists storyBlocked (not every refusal), says where the viewer decides a queue piece, and names who decides a piece the queue does not hold",
      /storyBlocked\(selected, queueIds \?\? null\)\.map/.test(story) && !/selected\.blocked\.map/.test(story) && /const said = selected \? storyDecision\(selected, queueIds \?\? null\) : null/.test(ccc)
        && /data-ccc-story-queue=""[^>]*>\s*\{said\.text\}/.test(story) && /data-ccc-story-elsewhere="">\{said\.text\}/.test(story)
        && inQueue?.text === "You decide this in Approvals." && inQueue?.link?.href === "/approvals" && offeredHere?.text === "You can decide this here or in Approvals." && offeredHere?.link?.href === "/approvals"
        && notHeld?.kind === "elsewhere" && notHeld?.text === `This piece ${decider ? decider({ sourceType: "video_scripts_library" }) : "?"}.` && sayOf(waiting(), null) === null, { inQueue, offeredHere, notHeld })
  }

  // ═══ D. THE RAIL ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the current page's own menu item is never left out of the rail")
  {
    const hide = fn(SB, "sidebarItemsShownOnPage")
    const items = fn(N, "getNavigationForRole") ? N.getNavigationForRole("agent").sidebarItems : []
    const group = items.find((i: any) => (i.children ?? []).some((c: any) => c.href === "/dashboard/marketing/studio"))
    const siblings = (group?.children ?? []).filter((c: any) => typeof c.href === "string" && c.href.startsWith("/dashboard/marketing/studio?")).map((c: any) => c.href)
    check("[control] the agent's menu has the Marketing Studio item and a sibling that differs from it only by its query (the shape the finding turns on)", !!group && siblings.length >= 1, siblings)
    if (hide) {
      const onStudio: Set<string> = hide(items, new Set(["/dashboard/marketing/studio", "/approvals"]), "/dashboard/marketing/studio")
      check("D1 NEGATIVE (red at base) — on the studio, a page that links to its own path (the story's \"Open where it is edited\" → ?tab=newsletters) no longer leaves the current page's item out of the rail",
        !onStudio.has("/dashboard/marketing/studio"), [...onStudio])
      const comms = items.find((i: any) => (i.children ?? []).some((c: any) => c.href === "/dashboard/communications"))
      const kids = (comms?.children ?? []).filter((c: any) => c.href && c.href !== "/dashboard/communications").map((c: any) => c.href as string)
      const onHub: Set<string> = hide(items, new Set(kids), "/dashboard/communications")
      check("D1 POSITIVE CONTROL wave159-sh SH9's rule still holds: on Communications the sub-items the page links to are left out, the hub is not",
        kids.length >= 3 && kids.every((k: string) => onHub.has(k)) && !onHub.has("/dashboard/communications"), [...onHub])
      const elsewhere: Set<string> = hide(items, new Set(["/dashboard/marketing/studio"]), "/dashboard/contacts")
      check("D2 POSITIVE CONTROL on another page that links to the studio, the studio's items are still listed once (left out of the rail beside the page's own link), so the fix is scoped to the CURRENT page",
        elsewhere.has("/dashboard/marketing/studio"), [...elsewhere])
    } else check("D sidebarItemsShownOnPage", false, absent("sidebarItemsShownOnPage"))
  }

  // ═══ E. SMALLER ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the 390 strip ends at its last shown tab; the delegation hint speaks to the agent")
  {
    const list = /<TabsList className="([^"]*)"/.exec(client)?.[1] ?? ""
    const ends = (cls: string) => /(^|\s)max-md:w-auto(\s|$)/.test(cls) && /(^|\s)max-md:flex-initial(\s|$)/.test(cls)
    check("E1 POSITIVE CONTROL the rule refuses the pass-7 list (flex-1 w-full: the spare width sat inside the list, between \"Catalog\" and \"More\") and the fit measures the WRAPPER, so a list sized to its tabs fits the same",
      !ends("flex w-full min-w-0 flex-1 justify-start gap-1 overflow-x-auto h-auto bg-muted p-2 rounded-xl max-md:bg-transparent max-md:p-0 md:grid md:grid-cols-8 md:overflow-visible")
        && /const available = Math\.floor\(wrap\.clientWidth/.test(code(TABS)))
    check("E1 NEGATIVE (red at base) — below md the studio's tab list is as wide as the tabs it shows (it still shrinks and scrolls before the fit runs); from md it is the eight-column grid",
      ends(list) && /\bmin-w-0\b/.test(list) && /\boverflow-x-auto\b/.test(list) && /\bmd:grid\b/.test(list) && /\bmd:grid-cols-8\b/.test(list), list)
    check("E2 NEGATIVE (red at base) — addressed to the agent themself (the board lists the viewer ALONE — not merely one principal, which a broker over one agent also sees), the hint says \"only you can add these three\" (and the description \"only you can add them\"); to anyone else it still names the agent",
      /\{isSelf \? "\(only you can add these three\)" : "\(only the agent can add these three\)"\}/.test(delegation) && /only you can add them, and you always approve the piece\./.test(delegation)
        && /const isSelf = board\.selfOnly === true/.test(delegation)
        && /selfOnly: principals\.length === 1 && principals\[0\]\.userId === me \}/.test(code("lib/marketing/campaign-registry.ts")))
  }

  console.log(`\n${failed === 0 ? "WAVE159_VA_PASS" : "WAVE159_VA_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_VA_FAIL — the guard itself threw"); process.exit(1) })
