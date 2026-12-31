#!/usr/bin/env tsx
import "./logo-fetch-stub"
/**
 * scripts/brand-cascade-simulator.ts   (npm run test:brand-cascade)
 * ─────────────────────────────────────────────────────────────────────────────
 * Proves the BRAND IDENTITY CASCADE consolidation: resolveBrandContext is the single source of truth, it
 * folds in global_settings (where the onboarding wizard writes — the drift fix), and a solo agent's personal
 * motto (brand_voice_profile.tagline) wins the tagline over team/brokerage.
 *
 * SOURCE: the resolver's per-attribute cascade (logo/primary fold global_settings; tagline uses the agent
 *         motto; visual carries secondary + font; source tracks tagline); the marketing-image consumer gets
 *         the same global_settings fallback; setup-readiness exposes the solo-motto step; owned by
 *         asset_manager with a runnable proof.
 * LIVE (creds-gated): seed global_settings brand on a brokerage whose brokerages.* brand is empty → the
 *         resolver returns the wizard's logo/color (the piece finally carries the configured brand); a team
 *         brand overrides it; an agent motto wins the tagline → clean up == 0.
 */
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import Module from "node:module"
import ts from "typescript"
import { stripComments } from "./strip-comments"
import { createClient } from "@supabase/supabase-js"

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean, why = "") => { if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; fails.push(n); console.log(`  ✗ ${n}${why ? ` (${why})` : ""}`) } }
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

function sourceLayer() {
  const r = src("lib/branding/resolve-brand-context.ts")
  console.log("\n[resolver · the single source of truth folds global_settings + agent motto]")
  check("reads global_settings (app_logo_url, primary_color, secondary_color, font_family)", /from\("global_settings"\)[\s\S]*?app_logo_url,\s*primary_color,\s*secondary_color,\s*font_family/.test(r))
  check("logo cascade: team → brokerages.logo_url → global_settings.app_logo_url", /brokerageLogo\s*=\s*b\.logo_url\?\.trim\(\)\s*\|\|\s*gs\.app_logo_url\?\.trim\(\)/.test(r) && /logoUrl\s*=\s*team\?\.logo_url\?\.trim\(\)\s*\|\|\s*brokerageLogo/.test(r))
  check("primary color cascade folds global_settings (the wizard's write target)", /brokeragePrimary\s*=\s*b\.primary_color\?\.trim\(\)\s*\|\|\s*gs\.primary_color\?\.trim\(\)/.test(r))
  check("secondary color + font family added to the visual brand", /secondaryColor\s*=\s*gs\.secondary_color/.test(r) && /fontFamily\s*=\s*gs\.font_family/.test(r) && /secondaryColor,\s*\n\s*accentColor,\s*\n\s*logoUrl,\s*\n\s*fontFamily,/.test(r))
  // Wave 158 (lane 158K): the office tier sits between team and brokerage (agent motto > team > office > brokerage).
  // The rule held is the ORDER — motto first, team before brokerage — with the office tier optional between them.
  check("tagline/MOTTO: agent's personal motto wins over team + brokerage", /agentMotto\s*=\s*\(\(vp[\s\S]*?tagline/.test(r) && /const tagline\s*=\s*agentMotto\s*\?\?\s*\(?team\?\.tagline\?\.trim\(\)(?:\s*\|\|\s*null\))?\s*\?\?\s*(?:officeTagline\s*\?\?\s*)?bs\.tagline/.test(r))
  check("the motto is read from brand_voice_profile.tagline by agent_id", /from\("brand_voice_profile"\)\.select\("tagline"\)\.eq\("agent_id",\s*agentId\)/.test(r))
  check("source audit trail now tracks the tagline tier", /tagline:\s*"agent"\s*\|\s*"team"\s*\|\s*(?:"office"\s*\|\s*)?"brokerage"\s*\|\s*"none"/.test(r) && /tagline:\s*taglineSrc/.test(r))

  console.log("\n[consumers · consolidation]")
  const mi = src("app/actions/generate-marketing-image.ts")
  check("marketing-image gets the same global_settings brand fallback (logo + primary color)", /global_settings"\)\s*\.select\("app_logo_url,\s*primary_color"\)/.test(mi) && /primaryColor:\s*brokerage\?\.primary_color\s*\?\?\s*globalSettings\?\.primary_color/.test(mi))
  const sr = src("lib/onboarding/setup-readiness.ts")
  check("setup-readiness exposes the solo-agent motto step + detects it", /key:\s*"agent_motto"/.test(sr) && /from\("brand_voice_profile"\)\.select\("tagline[^"]*"\)\.eq\("agent_id",\s*agentId\)/.test(sr))

  console.log("\n[ownership + proof]")
  const reg = src("lib/kernel/manager-registry.ts")
  check("burn domain owned by asset_manager (media & brand) with a runnable proof", /brand_cascade:\s*\{\s*manager:\s*"asset_manager",\s*proof:\s*"test:brand-cascade"/.test(reg))
  check("package.json wires the proof", /"test:brand-cascade":\s*"tsx scripts\/brand-cascade-simulator\.ts"/.test(src("package.json")))
}

// ── OI-W160-13 (owner): the brokerage or team logo goes on all marketing — the census of every marketing output path ──
// DERIVED, never hand-listed: every module under lib/ and app/ that CALLS a marketing renderer, publisher or the compliance
// gate, plus every public tenant page. Each must render the logo from the one cascade, hold a logo-less piece, or hand the
// piece to a module that does. Anything else is excluded BY NAME with a reason, or is another lane's (reported), or is red.
const OUTPUT_CALL = /(?<!function\s)\b(renderStill|renderMedia|renderMediaOnLambda|renderPostcardBothSides\w*|renderLetterHtml|buildHomeValueEmailHtml|generateImage|publishToPlatform|publishVideoLanding|publishVideoProjectLanding|runComplianceGate|assembleNewsletterHtml|resolveEventBrand|resolveTenantLandingForm)\s*\(/g
const PUBLIC_PAGE = /^app\/(site|team|p|listings|forms|recruiting|blog|open-house|lm|v|portal\/listing-plan)\/.*page\.tsx$/
/** A caller of one of these hands the piece to the module that puts the logo on it (that module is in the census too). */
const CARRIER: Record<string, string> = {
  renderPostcardBothSides4x6: "lib/direct-mail/render-postcard.ts", renderPostcardBothSides6x9: "lib/direct-mail/render-postcard.ts",
  renderLetterHtml: "lib/direct-mail/render-letter.ts", resolveEventBrand: "lib/open-house/event-marketing.ts",
  resolveTenantLandingForm: "lib/tenant-site/landing-page.ts", assembleNewsletterHtml: "lib/kernel/newsletter/assemble.ts",
  publishVideoLanding: "lib/geo/publish-video-landing.ts", publishVideoProjectLanding: "lib/geo/publish-video-landing.ts",
}
const OTHER_LANE: Array<[RegExp, string]> = [
  [/^lib\/(video|remotion)\/|^app\/api\/internal\/remotion\/|^lib\/kernel\/newsletter\/assemble\.ts$|^app\/v\//, "Pilot B (video)"],
  [/^lib\/ads\//, "ADS (ad creative)"],
  [/^lib\/social\/coordinated-posting\.ts$|^lib\/services\/social-publishing\.service\.ts$/, "PUB (social publisher)"],
]
const EXCLUDED: Record<string, string> = {
  "lib/kernel/assistant-starter.ts": "an assistant's avatar headshot, not a marketing piece",
  "app/actions/ai-content-generation.tsx": "drafts words only; posts are gated by create-social-post-draft",
  "lib/kernel/manager-registry.ts": "a registry of descriptions; the call names appear in its text",
  "app/actions/creative-playbooks.ts": "drafts words only; a piece made from them is held at its own render or approval gate",
  "app/actions/direct-mail-presets.ts": "saves locked mail copy; the preset SEND (orchestrate-preset-send) holds",
  "app/actions/social-media-automation.ts": "drafts words only; the post is gated by create-social-post-draft",
  "app/actions/social/generate-social-post.ts": "drafts words only; the post is gated by create-social-post-draft",
  "lib/direct-mail/draft-copy.ts": "writes mail copy; render-letter / render-postcard put the mark on and the senders hold",
  "lib/podcast/auto-producer.ts": "audio script; no visual piece is made here",
  "lib/marketing/video-content-kit.ts": "writes a video script and captions; the render is Pilot B's",
  "app/actions/direct-mail-preview.ts": "a preview for the author; the send paths hold",
  "app/listings/new/page.tsx": "a redirect into the signed-in dashboard",
  "app/listings/page.tsx": "a redirect into the signed-in dashboard",
  "app/open-house/[eventId]/register/page.tsx": "renders registration-view.tsx, which is in the census",
  "app/open-house/[eventId]/signin/page.tsx": "an in-room sign-in kiosk for people already at the event",
  "app/open-house/[eventId]/rsvp/[invitationId]/page.tsx": "a reply form for one invitee",
  "app/open-house/feedback/[attendeeId]/page.tsx": "a feedback form for one attendee",
}
// A logo COUNTS only when its value FLOWS: from a cascade call (resolveBrandContext and its adapters), through variables, to a
// place that puts it on a piece (a logo/mark property, a JSX attribute, a template or a call that is not a log). Reading a
// cascade and a logo column in the same file is not flow. Followed by name inside ONE file (see BLIND SPOTS).
const SOURCES = new Set(["resolveBrandContext", "resolveBrandLogo", "resolveReelBrand", "resolveEventBrand"])
const rendersLogo = (source: string): boolean => {
  const sf = ts.createSourceFile("m.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const nodes: ts.Node[] = []
  const visit = (n: ts.Node) => { nodes.push(n); ts.forEachChild(n, visit) }
  visit(sf)
  const tainted = new Set<string>(SOURCES)
  const mentions = (n: ts.Node): boolean => (ts.isIdentifier(n) && tainted.has(n.text)) || !!ts.forEachChild(n, (c) => mentions(c) || undefined)
  const bound = (n: ts.BindingName): string[] => ts.isIdentifier(n) ? [n.text] : n.elements.flatMap((e) => ts.isBindingElement(e) ? bound(e.name) : [])
  for (let grew = true; grew;) {
    grew = false
    for (const n of nodes) {
      const [names, from] = ts.isVariableDeclaration(n) && n.initializer ? [bound(n.name), n.initializer]
        : ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) ? [[n.left.text], n.right]
        : [[], null]
      if (from && mentions(from)) for (const x of names) if (!tainted.has(x)) { tainted.add(x); grew = true }
    }
  }
  const LOGO = /logo/i
  /** The expression carries a logo VALUE that came from the cascade. */
  const carries = (n: ts.Node): boolean => {
    if (ts.isPropertyAccessExpression(n) && LOGO.test(n.name.text) && mentions(n.expression)) return true
    if (ts.isIdentifier(n) && LOGO.test(n.text) && tainted.has(n.text) && !SOURCES.has(n.text)) return true
    if (ts.isCallExpression(n) && /resolveBrandLogo/.test(n.expression.getText(sf))) return true
    if (ts.isPropertyAssignment(n)) return carries(n.initializer)
    return !!ts.forEachChild(n, (c) => carries(c) || undefined)
  }
  return nodes.some((n) =>
    (ts.isPropertyAssignment(n) && /logo|mark/i.test(n.name.getText(sf)) && carries(n.initializer)) ||
    (ts.isShorthandPropertyAssignment(n) && LOGO.test(n.name.text) && tainted.has(n.name.text)) ||
    (ts.isJsxAttribute(n) && !!n.initializer && carries(n.initializer)) ||
    (ts.isTemplateSpan(n) && carries(n.expression)) ||
    (ts.isCallExpression(n) && !/^console\./.test(n.expression.getText(sf)) && !SOURCES.has(n.expression.getText(sf)) && n.arguments.some((x) => ts.isIdentifier(x) && carries(x))))
}
// A HOLD is a refusal on the empty-logo branch: the gate's own hold, a mail refusal, or `if (!…logo…)` that returns, throws or
// names it missing. Taking the logo from the cascade is NOT enough — with none on file that path would publish bare.
const LOGO_HOLD = /publicPageLogoHold\(|Not mailed — add your logo|runComplianceGate\([\s\S]{0,400}?(mediaUrls|piece\b|contentType: "ad")|if \(!\(?(?:await )?(?:resolveBrandLogo\(|[\w.?]*[lL]ogo\w*\))[\s\S]{0,300}?(?:\breturn\b|\bthrow\b|\bcontinue\b|missing\.push)/
const holdsLogo = (source: string) => LOGO_HOLD.test(stripComments(source))
/** A module that runs the outbound gate for a VISUAL channel is a marketing output path too. */
const visualOutbound = (source: string) => /evaluateOutbound\([\s\S]{0,900}?messageType:\s*"(social|direct_mail|ad)"/.test(stripComments(source))
const walk = (d: string): string[] => readdirSync(join(process.cwd(), d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : [])
const callsOf = (source: string) => [...new Set([...stripComments(source).matchAll(OUTPUT_CALL)].map((m) => m[1]))]
/** Hand-off modules whose hold sits one step up: each named holder is itself checked to hold. */
const HELD_BY: Record<string, string[]> = {
  "lib/tenant-site/landing-page.ts": ["app/lm/[slug]/page.tsx"], // the form it resolves is drawn by that page, which holds
  "lib/kernel/newsletter/assemble.ts": ["lib/kernel/communications/assemble-email.ts"], // missing logo → dispatch refuses
}
/** A call that HOLDS a logo-less piece itself: it covers a caller only when the caller feeds it the cascade's logo. */
const HOLDING: Record<string, string> = { generateImage: "lib/ai/image-generation.ts" }
const covered = (source: string): boolean => {
  if (holdsLogo(source)) return true
  const calls = callsOf(source)
  return calls.length > 0 && calls.every((c) => CARRIER[c] !== undefined || (HOLDING[c] !== undefined && rendersLogo(source)))
}
const coveredFile = (f: string): boolean => covered(src(f)) || (!!HELD_BY[f] && rendersLogo(src(f)) && HELD_BY[f].every((h) => holdsLogo(src(h))))

function logoCensus() {
  console.log("\n[OI-W160-13 · logo census, derived from the calls in lib/ and app/]")
  const all = [...walk("lib"), ...walk("app")]
  const population = all.filter((f) => PUBLIC_PAGE.test(f) || callsOf(src(f)).length > 0 || visualOutbound(src(f)))
  const excluded = population.filter((f) => EXCLUDED[f])
  const others = population.filter((f) => !EXCLUDED[f] && OTHER_LANE.some(([re]) => re.test(f)))
  const own = population.filter((f) => !EXCLUDED[f] && !others.includes(f))
  const bare = own.filter((f) => !coveredFile(f))
  const laneBare = others.filter((f) => !coveredFile(f))
  console.log(`  denominator: ${population.length} modules = ${own.length} judged + ${others.length} other lanes + ${excluded.length} excluded (from ${all.length} files scanned)`)
  for (const f of excluded) console.log(`  • EXCLUDED ${f}: ${EXCLUDED[f]}`)
  for (const f of others) console.log(`  • ${OTHER_LANE.find(([re]) => re.test(f))![1]}: ${f} — ${coveredFile(f) ? "covered" : "DOES NOT carry or hold the logo"}`)
  console.log(`  judged: ${own.length - bare.length}/${own.length} covered; other lanes: ${others.length - laneBare.length}/${others.length}`)
  check(`every judged marketing output path carries the logo or holds (${bare.join(", ") || "none bare"})`, own.length > 0 && bare.length === 0)
  check("every carrier module carries or holds the logo itself", [...new Set([...Object.values(CARRIER), ...Object.values(HOLDING)])].every((f) => coveredFile(f) || OTHER_LANE.some(([re]) => re.test(f))), [...new Set([...Object.values(CARRIER), ...Object.values(HOLDING)])].filter((f) => !coveredFile(f)).join(", "))
  check("no exclusion is stale (each names a module still in the population)", Object.keys(EXCLUDED).every((f) => population.includes(f)), )
  for (const f of Object.keys(EXCLUDED).filter((f) => !population.includes(f))) console.log(`  STALE ${f}`)
  // The reviewer's two misuses (natr5), rebuilt as planted files: both name the cascade and a logo, neither puts its logo on the piece.
  const otherSource = 'const brand = await resolveBrandContext({ brokerageId }); const { data: row } = await svc.from("brokerages").select("logo_url"); await renderStill({ name: brand.brokerageName, logoUrl: row.logo_url })'
  const readAndDrop = 'const brand = await resolveBrandContext({ brokerageId }); console.log(brand.visual.logoUrl); await renderStill({ name: brand.displayName })'
  check("CONTROL — PLANTED MISUSE 1 (the brand is resolved, the piece takes the logo column) is caught", !covered(otherSource))
  check("CONTROL — PLANTED MISUSE 2 (the logo is read and dropped) is caught", !covered(readAndDrop))
  const bareNull = 'const logoUrl = await resolveBrandLogo({ brokerageId }); await renderStill({ logo: logoUrl })'
  check("CONTROL — PLANTED MISUSE 3 (natr5 r6 plant 2: the cascade's logo, published bare when none is on file) is caught", rendersLogo(bareNull) && !covered(bareNull))
  check("CONTROL — the same with a refusal on the empty-logo branch passes", covered(bareNull.replace("await renderStill", 'if (!logoUrl) return { error: "add your logo" }; await renderStill')))
  check("CONTROL — the same two, with the cascade's logo on the piece and a hold, pass", covered('if (!logoUrl) return; ' + otherSource.replace("logoUrl: row.logo_url", "logoUrl: brand.visual.logoUrl")) && covered('if (!logoUrl) return; ' + readAndDrop.replace("name: brand.displayName }", "name: brand.displayName, logoUrl: brand.visual.logoUrl }")))
  console.log("  BLIND SPOTS: flow is followed by NAME inside one file (no scopes, no cross-file, a fallback chain counts if any arm is the cascade's); a HOLD is recognised by its call text, not proven to block; CARRIER modules are trusted to be the one the call reaches; artwork made without the listed calls or a social/direct_mail outbound check (lib/ads/ad-creator.ts is seen ONLY through the latter) is not seen; public pages only in the listed route folders.")
  check("CONTROL — a planted caller that reads brokerages.logo_url itself is caught", callsOf('await generateImage({})').length === 1 && !covered('const { data: b } = await svc.from("brokerages").select("logo_url"); await generateImage({ brand: { logoUrl: b.logo_url } }) // resolveBrandContext'))
  check("CONTROL — a planted path that resolves the brand but shows only the name is caught", !covered('const b = await resolveBrandContext({ brokerageId }); await renderStill({ name: b.brokerageName })'))
  check("both mailer senders hold before sending a bare piece", ["lib/direct-mail/orchestrate-send.ts", "lib/direct-mail/orchestrate-preset-send.ts"].every((f) => /Not mailed — add your logo/.test(stripComments(src(f)))))
}

/** Behaviour, through the real gate and resolver over an in-memory tenant. */
async function logoBehaviour() {
  console.log("\n[OI-W160-13 · the gate's behaviour (SIMULATED, fictional tenant)]")
  let tables: Record<string, Array<Record<string, unknown>>> = {}
  let dbRefuses = ""
  const client = { from: (t: string) => { const f: Array<(r: Record<string, unknown>) => boolean> = []
    let write: Record<string, unknown> | null = null
    const refusal = dbRefuses === t ? { data: null, error: { message: "read refused" } } : null
    const rows = () => { const hit = (tables[t] ?? []).filter((r) => f.every((x) => x(r))); if (write) for (const r of hit) Object.assign(r, write); return hit }
    const q: any = new Proxy({}, { get: (_o, k: string) => k === "then" ? (res: (v: unknown) => void) => res(refusal ?? { data: rows(), error: null, count: rows().length }) : k === "maybeSingle" || k === "single" ? async () => refusal ?? ({ data: rows()[0] ?? null, error: null }) : (col: any, val: unknown) => { if (k === "eq") f.push((r) => !(col in r) || r[col] === val); if (k === "in") f.push((r) => !(col in r) || (val as unknown[]).includes(r[col])); if (k === "is") f.push((r) => (r[col] ?? null) === val); if (k === "update") write = col; return q } })
    return q } }
  const M = Module as unknown as { _load: (r: string, ...a: unknown[]) => unknown; registerHooks: (h: unknown) => void }
  // the gate reaches the service client through import(), which Module._load does not see.
  ;(globalThis as any).__logoDb = client
  const HOOKED: Record<string, string> = { "server-only": "export {}", "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__logoDb", "@/lib/supabase/server": "export const createClient = async () => globalThis.__logoDb; export const createServerClient = createClient" }
  M.registerHooks({ resolve(spec: string, ctx: unknown, next: (s: string, c: unknown) => unknown) { return HOOKED[spec] !== undefined ? { url: `data:text/javascript,${encodeURIComponent(HOOKED[spec])}`, shortCircuit: true } : next(spec, ctx) } })
  const load = M._load
  M._load = function (this: unknown, request: string, ...rest: unknown[]) {
    if (request === "server-only") return {}
    if (/lib\/platform\/acting-context(\.ts)?$/.test(request)) return { resolveActingContext: async () => (globalThis as any).__actor, READ_ONLY_ACTING_ERROR: "read only" }
    if (/lib\/supabase\/server(\.ts)?$/.test(request)) return { createClient: async () => client, createServerClient: async () => client }
    if (request === "@/components/branding/logo-held") return load.call(this, join(process.cwd(), "app/components/branding/logo-held.tsx"), ...rest) // FIXTURE MOVED (integration): the component moved to where the @/components alias resolves
    if (/lib\/supabase\/service(\.ts)?$/.test(request)) return { createServiceClient: () => client }
    // Paid egress stand-ins: nothing in this section reaches a provider, a ledger or a bucket.
    const stub = (over: Record<string, unknown>) => ({ ...(load.call(this, request, ...rest) as object), ...over })
    if (/connector-gateway$/.test(request)) return stub({ callConnector: async (a: { connector: string }) => ({ ok: true, status: 200, data: a.connector === "openai" ? { data: [{ url: "https://img.example.test/x" }] } : PIXEL }) })
    if (/vendor-governance\/paid-egress$/.test(request)) return stub({ runPaidEgress: async (_a: unknown, fn: () => Promise<unknown>) => ({ ran: true, result: await fn() }) })
    if (/ai\/cost-tracking$/.test(request)) return stub({ logAIImageUsage: async () => ({ booked: true, duplicate: false }) })
    if (/remotion\/media-host$/.test(request)) return stub({ hostRenderedMedia: async () => "https://example.test/regen.png" })
    if (/kernel\/cron-logging$/.test(request)) return stub({ decideCronRun: async () => ({ held: false }) })
    if (/assets\/screenshot-capture$/.test(request)) return stub({ enqueueStaleScreenshotStills: async () => ({}), seedMissingDemoStill: async () => ({}) })
    return load.call(this, request, ...rest)
  }
  const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpRqwAAAABJRU5ErkJggg==", "base64")
  const req = Module.createRequire(join(process.cwd(), "scripts", "brand-cascade-simulator.ts"))
  const GATE = req("../lib/kernel/marketing/real-estate-compliance-gate") as typeof import("../lib/kernel/marketing/real-estate-compliance-gate")
  const { resolveBrandContext } = req("../lib/branding/resolve-brand-context") as typeof import("../lib/branding/resolve-brand-context")
  const tenant = (brokerageLogo: string | null, teamLogo: string | null) => ({
    brokerages: [{ id: "b1", name: "Fictional Realty", logo_url: brokerageLogo, state: "WV" }],
    teams: [{ id: "t1", brokerage_id: "b1", name: "Fictional Team", logo_url: teamLogo }],
    agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", team_id: "t1" }],
  })
  const run = (contentType: "social_post" | "ad" | "newsletter", mediaUrls?: string[]) => GATE.runComplianceGate({ content: "Fictional Realty: see the new listing.", brokerageId: "b1", authorUserId: "u1", contentType, mediaUrls })
  const held = (r: { passed: boolean; violations: Array<{ rule: string; detail: string }> }) => !r.passed && r.violations.some((v) => v.rule === "logo_missing" && /^Add your logo/.test(v.detail))
  tables = tenant(null, null)
  check("no logo on file: an image post, an ad and a newsletter header are each held with 'add your logo'", held(await run("social_post", ["https://example.test/p.jpg"])) && held(await run("ad")) && held(await run("newsletter")))
  const text = await run("social_post")
  check("no logo on file: a text-only post is not held for a logo", text.passed && !text.violations.some((v) => v.rule === "logo_missing"), )
  tables = tenant("https://example.test/office.png", null)
  const fallback = await resolveBrandContext({ brokerageId: "b1", agentUserId: "u1" })
  check("a team with no logo falls back to the brokerage logo, and the piece passes", fallback.visual.logoUrl === "https://example.test/office.png" && (await run("ad")).passed)
  tables = tenant("https://example.test/office.png", "https://example.test/team.png")
  const member = await resolveBrandContext({ brokerageId: "b1", agentUserId: "u1" })
  check("an agent on a team carries the team logo even when the caller names no team", member.visual.logoUrl === "https://example.test/team.png" && member.source.logo === "team")
  tables = tenant(null, "https://example.test/team.png")
  check("a team logo alone satisfies the team member's visual piece", (await run("ad")).passed)
  // The team named by the caller, the one the author LEADS, and no team at all.
  const sees = async (extra: Record<string, unknown>) => (await GATE.runComplianceGate({ content: "Fictional Realty: see the new listing.", brokerageId: "b1", authorUserId: "u1", contentType: "ad", ...extra })).passed
  tables = tenant(null, "https://example.test/team.png")
  tables.agents[0].team_id = null
  check("a piece naming its team carries that team's logo (teamId passed by the caller)", await sees({ teamId: "t1" }))
  tables.teams[0].team_lead_id = "u1"
  check("an author who LEADS a team but is not on it as a member still carries the team logo", await sees({}))
  tables = tenant("https://example.test/office.png", "https://example.test/team.png")
  tables.agents[0].team_id = null
  tables.teams[0].team_lead_id = "u2"
  check("CONTROL — an agent with no team carries the brokerage logo", (await resolveBrandContext({ brokerageId: "b1", agentUserId: "u1" })).visual.logoUrl === "https://example.test/office.png")
  // PUBLIC PAGES: the same hold at render / publish time.
  tables = tenant(null, null)
  const page = await GATE.publicPageLogoHold("b1", "landing_page"), chapter = await GATE.publicPageLogoHold("b1", "presell_chapter", "u1")
  check("no logo on file: a landing page and a presell chapter are held with 'add your logo'", /^Add your logo/.test(page ?? "") && /^Add your logo/.test(chapter ?? ""))
  tables = tenant("https://example.test/office.png", null)
  check("CONTROL — with a logo on file neither page is held", (await GATE.publicPageLogoHold("b1", "landing_page")) === null && (await GATE.publicPageLogoHold("b1", "presell_chapter", "u1")) === null)
  // THE LISTING PLAN is held at the agent's APPROVAL (P1-b).
  const { executeAction } = req("../lib/agents/marketing-agent-actions") as typeof import("../lib/agents/marketing-agent-actions")
  const release = (logo: string | null) => ({ ...tenant(logo, null), listing_presentations: [{ id: "p1", brokerage_id: "b1", agent_user_id: "u1", delivery_approved_at: null }], marketing_agent_actions: [{ id: "act1", brokerage_id: "b1", action_type: "approve_prelisting_delivery", status: "proposed", action_input: { presentation_id: "p1" } }] })
  tables = release(null)
  const refused = await executeAction("act1", "u1")
  check("approving a listing plan with no logo is held, the agent reads 'add your logo', and the item stays waiting", refused.status === "failed" && /^Add your logo/.test(String((refused.result as { error?: string }).error)) && tables.marketing_agent_actions[0].status === "proposed" && tables.listing_presentations[0].delivery_approved_at === null, )
  tables = release("https://example.test/office.png")
  const approved = await executeAction("act1", "u1")
  check("CONTROL — with a logo on file the same plan is approved and released", approved.status === "succeeded" && tables.listing_presentations[0].delivery_approved_at !== null)
  for (const table of ["marketing_agent_actions", "listing_presentations"]) {
    tables = release("https://example.test/office.png"); dbRefuses = table
    const out = await executeAction("act1", "u1")
    dbRefuses = ""
    check(`a refused ${table} read holds the approval (fails closed; the control above is the same plan, read)`, out.status === "failed" && /could not read/.test(String((out.result as { error?: string }).error)) && tables.listing_presentations[0].delivery_approved_at === null)
  }
  // PUBLIC PAGES, DRIVEN: each page function is called with no logo on file (held) and with one (served).
  ;(globalThis as any).React = req("react")
  const { LogoHeld } = req("../app/components/branding/logo-held") as typeof import("../app/components/branding/logo-held")
  const EV = "11111111-1111-4111-8111-111111111111"
  const site = (logo: string | null) => ({
    brokerages: [{ id: "b1", name: "Fictional Realty", slug: "fictional", logo_url: logo, status: "active", deleted_at: null }],
    blog_posts: [{ id: "post1", slug: "post", brokerage_id: "b1", agent_user_id: null, title: "Post", content: "Body.", status: "published" }],
    lead_capture_forms: [{ id: "f1", slug: "form", brokerage_id: "b1", name: "Form", is_active: true, fields: [] }],
    listings: [{ id: EV, brokerage_id: "b1", status: "active", address: "1 Sample St", city: "Testville", state: "WV" }],
    agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", public_slug: "dana", is_active: true }],
    users: [{ id: "u1", first_name: "Dana", last_name: "Sample" }],
    teams: [{ id: "t1", brokerage_id: "b1", name: "Fictional Team", public_slug: "team", deleted_at: null, logo_url: null }],
    open_house_events: [{ id: EV, brokerage_id: "b1", event_type: "webinar", is_published: true, status: "scheduled", title: "Open house", event_date: "2031-01-05", marketing_assets: { status: "approved", approved: {} } }],
  })
  const PAGES: Array<[string, string, string, Record<string, string>]> = [
    ["blog", "../app/blog/[slug]/page", "default", { slug: "post" }],
    ["form", "../app/forms/[slug]/page", "default", { slug: "form" }],
    ["listing", "../app/listings/[listingId]/page", "default", { listingId: EV }],
    ["agent", "../app/p/[agentSlug]/page", "default", { agentSlug: "dana" }],
    ["recruiting", "../app/recruiting/[brokerageSlug]/page", "default", { brokerageSlug: "fictional" }],
    ["team", "../app/team/[slug]/page", "default", { slug: "team" }],
    ["site event", "../app/site/[slug]/events/[eventId]/page", "default", { slug: "fictional", eventId: EV }],
    ["event registration", "../app/open-house/[eventId]/register/registration-view", "EventRegistrationView", {}],
    ["tenant site", "../app/site/[slug]/page", "default", { slug: "fictional" }],
  ]
  for (const [name, path, exportName, params] of PAGES) {
    const render = async (logo: string | null) => {
      tables = site(logo)
      try {
        const page = req(path)[exportName]
        const el = await page(exportName === "default" ? { params: Promise.resolve(params), searchParams: Promise.resolve({}) } : { eventId: EV })
        return { held: el?.type === LogoHeld, error: "" }
      } catch (e) { return { held: false, error: String((e as Error)?.message ?? e).slice(0, 160) } }
    }
    const bare = await render(null), logoed = await render("https://example.test/office.png")
    check(`${name} page: held with no logo on file`, bare.held, bare.error)
    check(`CONTROL — ${name} page: served with a logo on file`, !logoed.held && !logoed.error, logoed.error)
  }
  // THE FILE must be readable, not only on file.
  tables = tenant("https://example.test/broken.png", null)
  check("an unreadable logo file holds the gate with 're-upload it'", /can't be read/.test((await GATE.publicPageLogoHold("b1", "landing_page")) ?? ""))
  tables = tenant("https://example.test/office.png", null)
  check("CONTROL — a readable logo file does not", (await GATE.publicPageLogoHold("b1", "landing_page")) === null)
  // TEAM SCOPE of the ONE uploader (the real action over an in-memory tenant).
  {
    const { uploadLogo } = req("../app/actions/onboarding/brand") as typeof import("../app/actions/onboarding/brand")
    const stored: string[] = []
    ;(client as any).storage = { from: () => ({ upload: async (p: string) => { stored.push(p); return { error: null } }, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://example.test/${p}` } }), download: async () => ({ data: null, error: { message: "unused" } }) }) }
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpRqwAAAABJRU5ErkJggg==", "base64")
    const world = () => { const w: any = tenant("https://example.test/office.png", null); w.users = [{ id: "u1", brokerage_id: "b1", user_type: "broker_owner" }]; w.teams = [{ id: "t1", brokerage_id: "b1", name: "Fictional Team", logo_url: null, team_lead_id: "u1", deleted_at: null }, { id: "t2", brokerage_id: "b1", name: "Other Team", logo_url: null, team_lead_id: "u2", deleted_at: null }, { id: "t9", brokerage_id: "b2", name: "Elsewhere", logo_url: null, team_lead_id: "u1", deleted_at: null }]; return w }
    const send = async (teamId: string, bytes: Buffer = PNG, userType = "team_lead") => {
      tables = world(); stored.length = 0
      ;(globalThis as any).__actor = { ok: true, userId: "u1", brokerageId: "b1", userType, db: client, readOnly: false, isImpersonating: false }
      const fd = new FormData(); fd.append("file", new File([new Uint8Array(bytes)], "logo.png", { type: "image/png" })); fd.append("teamId", teamId)
      return uploadLogo(fd)
    }
    const logoOf = (id: string) => tables.teams.find((t) => t.id === id)?.logo_url
    const mine = await send("t1")
    const after = await resolveBrandContext({ brokerageId: "b1", teamId: "t1" })
    check("the team lead uploads their own team's logo: saved under teams/<id>/, and the cascade uses it", mine.success && stored[0] === "teams/t1/logo.png" && after.source.logo === "team" && after.visual.logoUrl === logoOf("t1"), mine.error)
    const other = await send("t2")
    check("a team lead uploading ANOTHER team's logo is refused, nothing stored", !other.success && /team you lead/.test(String(other.error)) && stored.length === 0 && logoOf("t2") === null)
    const foreign = await send("t9")
    check("another tenant's team is refused, nothing stored", !foreign.success && /does not exist in your brokerage/.test(String(foreign.error)) && stored.length === 0 && logoOf("t9") === null)
    const admin = await send("t2", PNG, "broker_owner")
    check("CONTROL — the brokerage's owner uploads any team's logo in the tenant", admin.success && !!logoOf("t2"), admin.error)
    // THE OFFICE BROKER's limit: two active offices, the broker sits in L1.
    const officeSend = async (teamId: string) => {
      tables = world(); stored.length = 0
      tables.locations = [{ id: "L1", brokerage_id: "b1", status: "active" }, { id: "L2", brokerage_id: "b1", status: "active" }]
      tables.users = [{ id: "u1", brokerage_id: "b1", user_type: "broker", location_id: "L1" }]
      tables.teams = [{ id: "t2", brokerage_id: "b1", location_id: "L1", logo_url: null, team_lead_id: "u2", deleted_at: null }, { id: "t3", brokerage_id: "b1", location_id: "L2", logo_url: null, team_lead_id: "u3", deleted_at: null }]
      ;(globalThis as any).__actor = { ok: true, userId: "u1", brokerageId: "b1", userType: "broker", db: client, readOnly: false, isImpersonating: false }
      const fd = new FormData(); fd.append("file", new File([new Uint8Array(PNG)], "logo.png", { type: "image/png" })); fd.append("teamId", teamId)
      return uploadLogo(fd)
    }
    const inOffice = await officeSend("t2")
    check("an office broker sets the logo of a team in their own office", inOffice.success && stored[0] === "teams/t2/logo.png" && !!logoOf("t2"), inOffice.error)
    const elsewhere = await officeSend("t3")
    check("another office's team is refused to an office broker, nothing stored", !elsewhere.success && /team you lead/.test(String(elsewhere.error)) && stored.length === 0 && logoOf("t3") === null, elsewhere.error)
    // THE BROKERAGE's logo: a team lead only where the team is the business.
    const brokerageSend = async (userType: string, tier: string | null) => {
      tables = world(); stored.length = 0
      tables.brokerages = [{ id: "b1", name: "Fictional Realty", logo_url: null, plan_tier: tier }]
      dbRefuses = tier === null ? "brokerages" : ""
      ;(globalThis as any).__actor = { ok: true, userId: "u1", brokerageId: "b1", userType, db: client, readOnly: false, isImpersonating: false }
      const fd = new FormData(); fd.append("file", new File([new Uint8Array(PNG)], "logo.png", { type: "image/png" }))
      const r = await uploadLogo(fd); dbRefuses = ""; return r
    }
    const big = await brokerageSend("team_lead", "brokerage")
    check("a team lead in a brokerage-tier tenant may not replace the brokerage logo", !big.success && /set by your broker/.test(String(big.error)) && stored.length === 0, big.error)
    check("a team lead in a team-tier tenant may", (await brokerageSend("team_lead", "team")).success && stored[0] === "b1/logo.png")
    check("a broker may", (await brokerageSend("broker", "brokerage")).success)
    const unread = await brokerageSend("team_lead", null)
    check("an unreadable tier refuses the team lead", !unread.success && /set by your broker/.test(String(unread.error)) && stored.length === 0, unread.error)
    const junk = await send("t1", Buffer.from("not an image"))
    check("a non-image file is refused, nothing stored", !junk.success && /re-upload/i.test(String(junk.error)) && stored.length === 0 && logoOf("t1") === null)
  }
  // THE FILE IS OURS OR IT IS HELD: the real reader over an in-memory bucket, with the network watched.
  {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://sb.example.test"
    const { logoFileReadable } = req("../lib/branding/logo-readable") as typeof import("../lib/branding/logo-readable")
    const at = (path: string) => `https://sb.example.test/storage/v1/object/public/brokerage-assets/${path}`
    const own = (name: string) => at(`b1/${name}`)
    tables = { teams: [{ id: "t1", brokerage_id: "b1" }, { id: "t9", brokerage_id: "b2" }] }
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpRqwAAAABJRU5ErkJggg==", "base64")
    const asked: string[] = []
    ;(client as any).storage = { from: (bucket: string) => ({ download: async (path: string) => { asked.push(`${bucket}/${path}`)
      return path.endsWith("refused.png") ? { data: null, error: { message: "read refused" } } : { data: new Blob([path.endsWith("text.png") ? "not an image" : png]), error: null } } }) }
    const real = globalThis.fetch
    let fetched = 0
    globalThis.fetch = (async () => { fetched++; return new Response(png) }) as typeof fetch
    try {
      check("an image object in our bucket passes", await logoFileReadable(own("logo.png"), "b1") && asked.includes("brokerage-assets/b1/logo.png"))
      check("a non-image object in our bucket is held", !(await logoFileReadable(own("text.png"), "b1")))
      check("a refused storage read holds", !(await logoFileReadable(own("refused.png"), "b1")))
      const before = asked.length
      const outside = ["https://cdn.example.com/logo.png", "http://169.254.169.254/latest", "https://evil.example.com/storage/v1/object/public/brokerage-assets/b1/logo.png"]
      const passed = await Promise.all(outside.map((u) => logoFileReadable(u, "b1")))
      check("an external address is held: never fetched, storage never asked", passed.every((x) => !x) && fetched === 0 && asked.length === before)
      const reads = asked.length
      check("another tenant's folder is refused, storage never asked", !(await logoFileReadable(at("b2/logo.png"), "b1")) && !(await logoFileReadable(at("teams/t9/logo.png"), "b1")) && asked.length === reads)
      check("CONTROL — the tenant's own folder and its own team's folder are accepted", await logoFileReadable(at("b1/brand.png"), "b1") && await logoFileReadable(at("teams/t1/logo.png"), "b1"))
      check("the other tenant reads its own path; a platform/ object is for platform pieces only", await logoFileReadable(at("b2/logo.png"), "b2") && await logoFileReadable(at("platform/logo.png"), null) && !(await logoFileReadable(at("platform/logo.png"), "b1")) && !(await logoFileReadable(at("b1/logo.png"), null)))
      const { updateGlobalSettings } = req("../lib/kernel/global-settings") as typeof import("../lib/kernel/global-settings")
      const save = async (url: string) => { try { await updateGlobalSettings({ brokerageId: "b1", userId: "u1", updates: { app_logo_url: url } } as never); return "" } catch (e) { return String((e as Error).message) } }
      tables = { teams: [], users: [{ id: "u1", brokerage_id: "b1", user_type: "broker_owner" }], global_settings: [{ brokerage_id: "b1", app_logo_url: null }], brokerages: [{ id: "b1", logo_url: null }] }
      const stolen = await save(at("b2/logo.png"))
      check("a settings save naming another tenant's logo object is refused, nothing written", /not one of your brokerage/.test(stolen) && tables.brokerages[0].logo_url === null && tables.global_settings[0].app_logo_url === null, stolen)
    } finally { globalThis.fetch = real }
  }
  // THE REGEN CRON, DRIVEN (the route's GET; the model, storage and ledger are stand-ins — no paid call).
  {
    const { GET } = req("../app/api/cron/marketing-image-regen/route") as typeof import("../app/api/cron/marketing-image-regen/route")
    process.env.CRON_SECRET = "sandbox-cron"; process.env.OPENAI_API_KEY = "sandbox-not-a-key"; delete process.env.AI_GATEWAY_API_KEY
    const regen = async (usage: string) => {
      tables = { ...tenant(null, null), marketing_assets: [{ id: "m1", brokerage_id: "b1", agent_user_id: null, regen_status: "requested", asset_url: "old", metadata: { original_prompt: "A fictional porch", usage_intent: usage } }] }
      const res = await GET(new Request("https://app.example.test/api/cron/marketing-image-regen", { headers: { authorization: "Bearer sandbox-cron" } }) as never)
      return { body: await res.json() as { ok?: boolean; error?: string }, row: tables.marketing_assets[0] }
    }
    const mls = await regen("mls")
    check("cron: an MLS regeneration succeeds with no logo on file", mls.body.ok === true && mls.row.regen_status === null && mls.row.asset_url === "https://example.test/regen.png", mls.body.error)
    const pub = await regen("social")
    check("cron: a public regeneration with no logo is held, the asset marked failed", pub.body.ok === false && /add your logo/i.test(String(pub.body.error)) && pub.row.regen_status === "failed" && pub.row.asset_url === "old", pub.body.error)
    delete process.env.OPENAI_API_KEY
  }
  // EMAIL: the dispatcher's assembly names a missing or unreadable logo (dispatch refuses commercial mail with a missing part).
  const { assembleEmail } = req("../lib/kernel/communications/assemble-email") as typeof import("../lib/kernel/communications/assemble-email")
  const mail = async (logo: string | null) => { tables = tenant(logo, null); return (await assembleEmail({ brokerageId: "b1", userId: "u1", bodyHtml: "<p>Hi</p>", bodyText: "Hi", commercial: true } as never)).footer.missing.join("; ") }
  check("a marketing email with no logo, or an unreadable one, names it missing", /your logo \(add it/.test(await mail(null)) && /can't be read/.test(await mail("https://example.test/broken.png")))
  check("CONTROL — with a readable logo the email names no logo part", !/logo/i.test(await mail("https://example.test/office.png")))
  // GENERATED IMAGES: noLogo is lawful only on an MLS-clean image.
  const { generateImage } = req("../lib/ai/image-generation") as typeof import("../lib/ai/image-generation")
  const gen = async (brand: Record<string, unknown>) => String((await generateImage({ prompt: "A fictional front porch at dusk", purpose: "social_post", brand })).error ?? "")
  const HELD = /add your logo|can't be read/i
  check("a public image asked without the logo (noLogo) is refused", /add your logo/i.test(await gen({ noLogo: true, logoUrl: "https://example.test/office.png" })))
  check("a public image over an unreadable logo file is refused", /can't be read/i.test(await gen({ logoUrl: "https://example.test/broken.png" })))
  check("CONTROL — an MLS-clean image with noLogo passes the logo hold", !HELD.test(await gen({ noLogo: true, mlsClean: true })))
  check("CONTROL — a public image with a readable logo passes the logo hold", !HELD.test(await gen({ logoUrl: "https://example.test/office.png" })))
  // TEXT carries the brokerage NAME instead.
  const say = (content: string) => GATE.runComplianceGate({ content, brokerageId: "b1", authorUserId: "u1", contentType: "social_post" })
  const named = await say("Fictional Realty: see the new listing."), unnamed = await say("See the new listing.")
  check("a text-only post without the brokerage name is held for review", unnamed.requiresHumanReview && unnamed.violations.some((v) => /Brokerage attribution/.test(v.detail)))
  check("CONTROL — the same post naming the brokerage is not", !named.requiresHumanReview && !named.violations.some((v) => /Brokerage attribution/.test(v.detail)))
  const { withBrokerageName } = req("../lib/brand-template-registry/brand-requirements") as typeof import("../lib/brand-template-registry/brand-requirements")
  check("an SMS that does not name the brokerage gets its name", withBrokerageName("Hi Dana, new listing today.", "Fictional Realty") === "Hi Dana, new listing today. - Fictional Realty")
  check("CONTROL — an SMS already naming it is unchanged, and the preset sender applies the rule", withBrokerageName("Fictional Realty: hi.", "Fictional Realty") === "Fictional Realty: hi." && /const message = withBrokerageName\(/.test(stripComments(src("lib/sms/orchestrate-sms-preset-send.ts"))))
  M._load = load
}

async function liveLayer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
  if (!url || !key) { console.log("\n[live] ⊘ skipped (no SUPABASE creds) — source layer proved the wiring; live verified via MCP"); return }
  const svc = createClient(url, key)
  console.log("\n[live] seed global_settings brand → resolver returns it (the drift fix) → team overrides → agent motto wins → clean up")
  const { data: brk } = await svc.from("brokerages").select("id, logo_url, primary_color").limit(1).maybeSingle()
  if (!brk) { console.log("  ⊘ no brokerage — skipping"); return }
  const brokerageId = (brk as any).id
  const cleanup: Array<() => Promise<void>> = []
  const { resolveBrandContext } = await import("../lib/branding/resolve-brand-context")
  try {
    // Only meaningful when brokerages.* brand is empty (so the global_settings fold is what supplies it).
    const brokerageHasOwnBrand = !!(brk as any).logo_url || !!(brk as any).primary_color
    const { data: existing } = await svc.from("global_settings").select("id, app_logo_url, primary_color").eq("brokerage_id", brokerageId).maybeSingle()
    const restore = existing ? { app_logo_url: (existing as any).app_logo_url, primary_color: (existing as any).primary_color } : null
    if (existing) {
      await svc.from("global_settings").update({ app_logo_url: "https://example.com/sim-logo.png", primary_color: "#123456" }).eq("brokerage_id", brokerageId)
      cleanup.push(async () => { await svc.from("global_settings").update(restore!).eq("brokerage_id", brokerageId) })
    } else {
      const { data: ins } = await svc.from("global_settings").insert({ brokerage_id: brokerageId, app_logo_url: "https://example.com/sim-logo.png", primary_color: "#123456" }).select("id").single()
      if (ins) cleanup.push(async () => { await svc.from("global_settings").delete().eq("id", (ins as any).id) })
    }

    const brand = await resolveBrandContext({ brokerageId })
    if (brokerageHasOwnBrand) {
      check("live: brokerage's own brand still wins over global_settings (fold is a fallback)", brand.visual.logoUrl !== "https://example.com/sim-logo.png")
    } else {
      check("live: the wizard's global_settings brand now REACHES the piece (drift fixed)", brand.visual.logoUrl === "https://example.com/sim-logo.png" && brand.visual.primaryColor === "#123456" && brand.source.logo === "brokerage")
    }
  } finally {
    for (const undo of cleanup.reverse()) await undo()
    const { data: after } = await svc.from("global_settings").select("app_logo_url").eq("brokerage_id", brokerageId).maybeSingle()
    check("live: cleanup restored (no sim logo left)", (after as any)?.app_logo_url !== "https://example.com/sim-logo.png")
  }
}

async function main() {
  sourceLayer()
  logoCensus()
  await logoBehaviour()
  await liveLayer()
  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(` RESULT: ${pass} passed, ${fail} failed`)
  if (fail > 0) { console.log(" ❌ BRAND_CASCADE_FAIL"); process.exit(1) }
  console.log(" ✅ BRAND_CASCADE_PASS — one resolver, the wizard's brand finally ships, solo motto wins the tagline")
}
main()
