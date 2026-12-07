/**
 * WAVE 159 · LANE 159L (resumed) — SCREENSHOTS of the sign-up clickwrap and the public legal page (the wave159-k1-screens.ts
 * pattern).
 *
 * WHAT IS RENDERED (say it plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL sign-up form (app/get-started/trial-funnel-form.tsx
 * TrialFunnelForm) inside the page's own wrapper classes, fed the REAL legal plan (lib/legal/subscription-agreement.ts
 * loadLegalDocumentState → planSignupClickwrap, mapped to plain data exactly as app/get-started/page.tsx signupLegalPlan does —
 * that function is private to the page, so the mapping is repeated here and named), the REAL tier loader (loadPublicTiers) over
 * sample tier rows, and the REAL optional marketing wording (getPlatformMarketingConsent). The REAL /legal page
 * (app/legal/page.tsx, awaited as the server component it is) renders one document by exact version. The database is an
 * in-memory client holding sample rows only (no approval record, so every document is a draft); the form's server actions are
 * inert stubs (nothing is submitted). Server-rendered with react-dom/server, styled by app/globals.css compiled with the
 * installed Tailwind. No Next.js server, no live database, no session, no hydration.
 *
 * Two environments: outside production (drafts shown, labeled) and production (VERCEL_ENV=production: unapproved versions
 * are held — sign-up offers none, /legal does not publish them). Widths 1440 and 390. Writes ONLY under W159L_SHOTS (default
 * os.tmpdir()/wave159-l-screens) — never inside the repository. The markup is checked for the properties a person relies on:
 * no checkbox starts checked, the required boxes are required, the marketing box is not, the button starts disabled, and each
 * document link names its exact version.
 *
 * Run: W159L_SHOTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_OPTIONS=--max-old-space-size=3072 \
 *      npx tsx scripts/wave159-l-screens.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"

const ROOT = process.env.W159L_ROOT || process.cwd()
const OUT = process.env.W159L_SHOTS || join(tmpdir(), "wave159-l-screens")
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"

const G = globalThis as any
G.__LS = { React: null as any, svc: null as any }
const S = "globalThis.__LS"
// The form's own server actions — inert (a static render never calls them; nothing is submitted).
const FORM_STUBS: Record<string, string> = {
  "@/app/actions/auth/signup-brokerage": "export const signupBrokerageAction = async () => ({ ok: false, error: 'not submitted in a component render' })",
  "@/app/actions/public/tos-acceptance": "export const recordTosAcceptanceAction = async () => ({ ok: false, error: 'not submitted' }); export const getCurrentTosVersionAction = async () => ({ ok: true, version: '2026-07-01' })",
  "@/app/actions/superadmin/platform-growth": "export const capturePlatformProspectAction = async () => ({ ok: false })",
  "./actions": "export const checkFunnelCouponAction = async () => ({ ok: false })",
}
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/get-started'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const redirect = () => { throw new Error('redirect') }; export const notFound = () => { throw new Error('notFound') }",
  "next/headers": "export const headers = async () => new Map(); export const cookies = async () => ({ get() { return undefined }, getAll() { return [] }, set() {} })",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}; export const unstable_cache = (f) => f",
  "@/lib/supabase/service": `export const createServiceClient = () => ${S}.svc`,
  "@/lib/supabase/server": `export const createClient = async () => ({ from: (t) => ${S}.svc.from(t), auth: { getUser: async () => ({ data: { user: null }, error: null }) } })`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (FORM_STUBS[spec] !== undefined && /app\/get-started\/trial-funnel-form\.tsx$/.test(ctx.parentURL ?? "")) return { url: dataUrl(FORM_STUBS[spec]), shortCircuit: true }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
const load = (p: string): Promise<any> => import(pathToFileURL(join(ROOT, p)).href)

// Sample tier rows (fake prices; the live catalog is a setting, never read here).
const TIER_ROWS = [
  { tier_name: "solo_agent", display_name: "Solo Agent", description: "One producing agent.", marketing_bullets: ["Your own site and CRM"], is_featured: false, monthly_price_cents: 9900, annual_price_cents: 99000, setup_fee_cents: 0, is_active: true },
  { tier_name: "team", display_name: "Team", description: "A team and its lead.", marketing_bullets: ["Shared lead desk"], is_featured: true, monthly_price_cents: 19900, annual_price_cents: 199000, setup_fee_cents: 50000, is_active: true },
  { tier_name: "brokerage", display_name: "Brokerage", description: "A brokerage and its office.", marketing_bullets: ["Compliance desk"], is_featured: false, monthly_price_cents: 49900, annual_price_cents: 499000, setup_fee_cents: 100000, is_active: true },
]

type Shot = { key: string; title: string; html: string }

async function renderAll(React: any, renderToStaticMarkup: any): Promise<{ shots: Shot[]; findings: string[] }> {
  const h = React.createElement
  const { memSupabase } = await load("scripts/in-memory-supabase.ts")
  G.__LS.svc = memSupabase({ platform_settings: [{ id: "00000000-0000-4000-8000-0000000000a1", tos_version: "2026-07-01", product_brand: null }], platform_contract_templates: [], subscription_tiers: TIER_ROWS })
  const agreement = await load("lib/legal/subscription-agreement.ts")
  const tiersMod = await load("lib/platform/public-tiers.ts")
  const growth = await load("app/actions/superadmin/platform-growth.ts")
  const { TrialFunnelForm } = await load("app/get-started/trial-funnel-form.tsx")
  const LegalNoticePage = (await load("app/legal/page.tsx")).default
  const shots: Shot[] = []
  const findings: string[] = []

  for (const env of ["preview", "production"] as const) {
    if (env === "production") process.env.VERCEL_ENV = "production"
    else delete process.env.VERCEL_ENV
    const state = await agreement.loadLegalDocumentState(G.__LS.svc)
    // == app/get-started/page.tsx signupLegalPlan (private to the page; the same mapping, field for field).
    const plan = state.ok ? (() => {
      const p = agreement.planSignupClickwrap(state)
      return { bindingRequired: p.bindingRequired, allBinding: p.allBinding, heldNotice: p.heldNotice, groups: p.groups.map((g: any) => ({ group: g.group, shortName: g.shortName, label: g.label, documents: g.documents.map((d: any) => ({ key: d.key, title: d.title, versionLabel: d.versionLabel, documentId: d.documentId, href: d.href, binding: d.binding, statusLabel: d.statusLabel })) })) }
    })() : null
    const tiers = await tiersMod.loadPublicTiers(G.__LS.svc)
    const marketing = await growth.getPlatformMarketingConsent()
    const form = renderToStaticMarkup(
      h("div", { className: "min-h-screen bg-gradient-to-b from-slate-50 to-white" },
        h("div", { className: "max-w-5xl mx-auto px-6 py-14" },
          h(TrialFunnelForm, { tiers, funnelSnapshots: {}, initialTier: "team", initialZip: null, legal: plan, marketing }))))
    shots.push({ key: `signup-${env}`, title: `Sign-up — ${env === "production" ? "production (held)" : "outside production (drafts, labeled)"}`, html: form })

    // The properties a person relies on, read from the rendered markup.
    const boxes = [...form.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0])
    const legalBoxes = boxes.filter((b) => /id="gs-ack-/.test(b))
    const mkt = boxes.filter((b) => /id="gs-marketing-consent"/.test(b))
    const submit = (/<button[^>]*type="submit"[^>]*>/.exec(form) ?? [""])[0]
    const links = [...form.matchAll(/href="(\/legal\?document=[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"))
    findings.push(`${env}: ${boxes.length} checkboxes on the form, ${boxes.filter((b) => / checked=""/.test(b)).length} start checked`)
    findings.push(`${env}: ${legalBoxes.length} required legal boxes (${legalBoxes.filter((b) => / required=""/.test(b)).length} marked required, ${legalBoxes.filter((b) => / disabled=""/.test(b)).length} disabled); marketing box ${mkt.length ? (/ required=""/.test(mkt[0]) ? "REQUIRED (wrong)" : "optional") : "not shown"}`)
    findings.push(`${env}: submit button ${/ disabled=""/.test(submit) ? "starts disabled" : "starts ENABLED (wrong)"}; ${links.length} document links, ${links.filter((l) => /[?&]version=[^&#]+/.test(l)).length} naming an exact version`)
    findings.push(`${env}: ${/data-renewal-terms="shown"/.test(form) ? "renewal sentence shown" : "no renewal sentence"}; ${plan?.heldNotice && form.includes("Book a call") ? "held notice with Book a call" : "no held notice"}`)

    const first = state.ok ? state.documents.find((d: any) => d.key === "platform_terms") : null
    const legalEl = await LegalNoticePage({ searchParams: Promise.resolve({ document: "platform_terms", version: first?.versionLabel ?? "v2026-12-07-draft" }) })
    const legal = renderToStaticMarkup(legalEl)
    shots.push({ key: `legal-${env}`, title: `/legal?document=platform_terms — ${env === "production" ? "production (held)" : "outside production (draft, labeled)"}`, html: legal })
    findings.push(`${env}: /legal ${/data-legal-status="draft"/.test(legal) ? "renders the draft under its draft label" : /not published here/.test(legal) ? "does not publish the unapproved version" : "renders neither (check)"}; copyright section ${/id="copyright"/.test(legal) ? "present" : "MISSING"}`)
  }
  delete process.env.VERCEL_ENV
  return { shots, findings }
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__LS.React = React
  G.React = React
  const { shots, findings } = await renderAll(React, renderToStaticMarkup)
  const classes = new Set<string>()
  for (const s of shots) for (const m of s.html.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c)
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "screens.css"), compiler.build([...classes]))
  const font = `<style>body{font-family:Inter,ui-sans-serif,system-ui,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}</style>`
  for (const s of shots) {
    const badge = `<div style="position:fixed;right:8px;top:8px;z-index:9999;pointer-events:none;background:#fff8;border:1px solid #8888;border-radius:8px;padding:2px 8px;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${s.title}</div>`
    writeFileSync(join(OUT, `${s.key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${s.title} — ${LABEL}</title><link rel="stylesheet" href="screens.css">${font}</head><body>${s.html}${badge}</body></html>`)
  }

  const ORIGIN = "http://ux.wave159l.test"
  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const rows: string[] = []
  try {
    for (const s of shots) for (const { w, h } of [{ w: 1440, h: 900 }, { w: 390, h: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
      const page = await ctx.newPage()
      await page.route("**/*", (r: any) => {
        const u = new URL(r.request().url())
        const f = join(OUT, u.pathname.slice(1))
        return u.pathname.startsWith("/") && existsSync(f) && !statSync(f).isDirectory() ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" })
      })
      await page.goto(`${ORIGIN}/${s.key}.html`)
      const sw = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollWidth)
      const full = `${s.key}-${w}.png`
      await page.screenshot({ path: join(OUT, full), fullPage: true })
      let clip = ""
      // The detail: from the clickwrap card's top to the submit button's bottom (the boxes, the optional marketing box and the
      // button a person presses), or the first 2,400 px of a legal document.
      const card = await page.$("[data-signup-clickwrap]")
      const button = await page.$('button[type="submit"]')
      const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
      if (card) {
        const a = await card.boundingBox(), b = button ? await button.boundingBox() : null
        if (a) { clip = `${s.key}-${w}-clickwrap.png`; const top = Math.max(0, a.y - 8), bottom = Math.max(a.y + a.height, b ? b.y + b.height : 0) + 16; await page.screenshot({ path: join(OUT, clip), fullPage: true, clip: { x: 0, y: top, width: w, height: Math.min(sh - top, bottom - top) } }) }
      }
      if (await page.$("#document")) { clip = `${s.key}-${w}-document.png`; await page.screenshot({ path: join(OUT, clip), fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.min(2400, sh) } }) }
      rows.push(`${s.key}\t${w}\t${full}\t${clip}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}`)
      await ctx.close()
    }
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), `# ${LABEL}. Sample data only; no live app, database or session.\nscreen\twidth\tfull page\tdetail\tnote\n${rows.join("\n")}\n`)
  writeFileSync(join(OUT, "FINDINGS.txt"), findings.join("\n") + "\n")
  console.log(findings.join("\n"))
  console.log(rows.join("\n"))
  const bad = findings.filter((f) => /\(wrong\)|MISSING|ENABLED|[1-9]\d* start checked|renders neither/.test(f))
  console.log(`\n${rows.length} screenshots → ${OUT}`)
  console.log(bad.length ? `WAVE159_L_SCREENS_FAIL: ${bad.join(" | ")}` : "WAVE159_L_SCREENS_PASS")
  process.exit(bad.length ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
