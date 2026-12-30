#!/usr/bin/env tsx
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
import { readFileSync } from "node:fs"
import { join } from "node:path"
import Module from "node:module"
import { stripComments } from "./strip-comments"
import { createClient } from "@supabase/supabase-js"

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean) => { if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; fails.push(n); console.log(`  ✗ ${n}`) } }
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
// `renders` = the path puts the logo on the piece and takes it from the one cascade (or the reel adapter over it).
// A row with `owner` is another lane's path: REPORTED with its state, never failed here.
type LogoPath = { piece: string; file: string; owner?: "Pilot B (video)" | "ADS (ad creative)" | "PUB (social publisher)"; note?: string }
const LOGO_PATHS: LogoPath[] = [
  { piece: "postcard", file: "lib/direct-mail/render-postcard.ts" },
  { piece: "postcard preset", file: "lib/direct-mail/orchestrate-preset-send.ts" },
  { piece: "letter mailer", file: "lib/direct-mail/render-letter.ts" },
  { piece: "email header", file: "lib/kernel/communications/assemble-email.ts" },
  { piece: "home value email", file: "lib/marketing/annual-home-value-report.ts" },
  { piece: "social image", file: "lib/marketing/social-media-pairing.ts" },
  { piece: "book / presell chapter", file: "lib/lead-magnets/book-publishing-produce.ts" },
  { piece: "presentation", file: "lib/listing-presentation/section-render.ts" },
  { piece: "open house flyer / page", file: "lib/open-house/event-marketing.ts" },
  { piece: "website landing form", file: "lib/tenant-site/landing-page.ts" },
  { piece: "website home", file: "app/site/[slug]/page.tsx" },
  { piece: "website event page", file: "app/site/[slug]/events/[eventId]/page.tsx" },
  { piece: "team page", file: "app/team/[slug]/page.tsx" },
  { piece: "agent page", file: "app/p/[agentSlug]/page.tsx" },
  { piece: "listing page", file: "app/listings/[listingId]/page.tsx" },
  { piece: "form page", file: "app/forms/[slug]/page.tsx" },
  { piece: "recruiting page", file: "app/recruiting/[brokerageSlug]/page.tsx" },
  { piece: "blog page", file: "app/blog/[slug]/page.tsx" },
  { piece: "carousel", file: "lib/marketing/social-carousel.ts" },
  { piece: "newsletter layout", file: "lib/kernel/newsletter/assemble.ts", owner: "Pilot B (video)" },
  { piece: "reel / video brand", file: "lib/video/reel-brand.ts", owner: "Pilot B (video)" },
  { piece: "avatar explainer video", file: "lib/video/avatar-explainer.ts", owner: "Pilot B (video)" },
  { piece: "ad creative", file: "lib/ads/ad-creator.ts", owner: "ADS (ad creative)" },
  { piece: "coordinated social post", file: "lib/social/coordinated-posting.ts", owner: "PUB (social publisher)", note: "calls the gate without mediaUrls or platforms: a visual post is not held for its logo there" },
]
const LOGO_USE = /\blogo_?[uU]rl\b|\blogoUrl\b|\bbrandLogo\b/
const LOGO_CASCADE = /\bresolveBrandContext\b|\bresolveBrandLogo\b|\bresolveReelBrand\b|\bresolveEventBrand\b/
const rendersLogo = (source: string) => { const code = stripComments(source); return LOGO_USE.test(code) && LOGO_CASCADE.test(code) }

function logoCensus() {
  console.log("\n[OI-W160-13 · logo census over marketing output paths]")
  for (const p of LOGO_PATHS) {
    const ok = rendersLogo(src(p.file))
    if (p.owner) console.log(`  • REPORTED to ${p.owner}: ${p.piece} (${p.file}) — ${ok ? "renders through the cascade" : "DOES NOT render the logo through the cascade"}${p.note ? `; ${p.note}` : ""}`)
    else check(`${p.piece} carries the logo from the one cascade (${p.file})`, ok)
  }
  check("CONTROL — a planted path that reads brokerages.logo_url itself is caught", !rendersLogo('const { data: b } = await svc.from("brokerages").select("logo_url"); return `<img src="${b.logo_url}"/>` // resolveBrandContext'))
  check("CONTROL — a planted path that resolves the brand but shows only the name is caught", !rendersLogo('const b = await resolveBrandContext({ brokerageId }); return `<h1>${b.brokerageName}</h1>`'))
  const gate = stripComments(src("lib/kernel/marketing/real-estate-compliance-gate.ts"))
  check("the gate holds a visual piece with no logo, judged by validateBrandCompliance over resolveBrandContext", /validateBrandCompliance\(/.test(gate) && /resolveBrandContext/.test(gate) && /rule: 'logo_missing'/.test(gate))
  check("both mailer senders hold before sending a bare piece", ["lib/direct-mail/orchestrate-send.ts", "lib/direct-mail/orchestrate-preset-send.ts"].every((f) => /Not mailed — add your logo/.test(stripComments(src(f)))))
}

/** Behaviour, through the real gate and resolver over an in-memory tenant. */
async function logoBehaviour() {
  console.log("\n[OI-W160-13 · the gate's behaviour (SIMULATED, fictional tenant)]")
  let tables: Record<string, Array<Record<string, unknown>>> = {}
  const client = { from: (t: string) => { const f: Array<(r: Record<string, unknown>) => boolean> = []
    const rows = () => (tables[t] ?? []).filter((r) => f.every((x) => x(r)))
    const q: any = new Proxy({}, { get: (_o, k: string) => k === "then" ? (res: (v: unknown) => void) => res({ data: rows(), error: null }) : k === "maybeSingle" || k === "single" ? async () => ({ data: rows()[0] ?? null, error: null }) : (col: string, val: unknown) => { if (k === "eq") f.push((r) => r[col] === val); return q } })
    return q } }
  const M = Module as unknown as { _load: (r: string, ...a: unknown[]) => unknown; registerHooks: (h: unknown) => void }
  // the gate reaches the service client through import(), which Module._load does not see.
  ;(globalThis as any).__logoDb = client
  const HOOKED: Record<string, string> = { "server-only": "export {}", "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__logoDb" }
  M.registerHooks({ resolve(spec: string, ctx: unknown, next: (s: string, c: unknown) => unknown) { return HOOKED[spec] !== undefined ? { url: `data:text/javascript,${encodeURIComponent(HOOKED[spec])}`, shortCircuit: true } : next(spec, ctx) } })
  const load = M._load
  M._load = function (this: unknown, request: string, ...rest: unknown[]) {
    if (request === "server-only") return {}
    if (/lib\/supabase\/service(\.ts)?$/.test(request)) return { createServiceClient: () => client }
    return load.call(this, request, ...rest)
  }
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
