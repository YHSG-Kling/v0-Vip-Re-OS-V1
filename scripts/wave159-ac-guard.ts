#!/usr/bin/env tsx
/**
 * scripts/wave159-ac-guard.ts — wave 159 round QZ (screen pass 12), fix lane AC: the agent home and My Contacts, judged on the
 * defects the independent review named (scores-final3 G1: agent-home 19/25, responsive 3; G2: contacts 21/25).
 *
 *   A  agent home: below 640px an escrow row is two lines (the full address, then date · countdown · amount · View); the
 *      time-saved line on an empty queue points at nothing that does not exist; the heading greets without claiming a return visit
 *   C  My Contacts: a refused list is ONE block with ONE "Try again" and no line about search or tabs; the breakdowns fold behind
 *      a button on a phone; the page name is not printed twice; one filled primary action; the Ask example fits a 360px field and
 *      still does what it says; "Last contact" is 12px in the normal muted colour and uses the row's right side from 1024px
 *
 * Run:          npx tsx scripts/wave159-ac-guard.ts
 * Red at base:  W159AC_ROOT=<an export of 8db4dd7a3> npx tsx scripts/wave159-ac-guard.ts
 * Result:       WAVE159_AC_OK | WAVE159_AC_FAIL — N passed, M failed.
 *
 * Client components render through react-dom/server; source scans read stripped source (scripts/strip-comments.ts).
 *
 * BLIND SPOTS: no browser — widths are judged on class tokens, not pixels; effects do not run, so the contacts page's read
 * states are proven from stripped source and the strip's loading render; the header outline is judged on the CSS rule.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159AC_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

const G = globalThis as any
G.__AC = { React: null as any }
G.fetch = async () => { throw new Error("network blocked by the guard") }
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/link": `export default function Link(p) { const R = globalThis.__AC.React; const { href, children, prefetch, ...rest } = p; return R.createElement('a', { ...rest, href: String(href) }, children) }`,
  "next/navigation": "export const useRouter = () => ({ push() {}, replace() {}, refresh() {} }); export const usePathname = () => '/crm'; export const useSearchParams = () => new URLSearchParams()",
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.startsWith("@/")) {
      const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
      return next(a ? pathToFileURL(a).href : realUrl(spec.slice(2)), ctx)
    }
    return next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const read = (p: string) => { const f = join(ROOT, p); return existsSync(f) ? readFileSync(f, "utf8") : "" }
const code = (p: string) => stripComments(read(p))
const plain = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()

async function main() {
  const React = await import("react")
  G.__AC.React = React
  const { renderToStaticMarkup } = await import("react-dom/server")
  const h = React.createElement
  const render = (el: any) => { try { return renderToStaticMarkup(el) } catch (e) { return `render-threw: ${String((e as Error)?.message ?? e)}` } }

  // ═══ A · AGENT HOME ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · agent home — the escrow row on a phone, the empty-queue sentence, the greeting")
  const FIN = await load("app/dashboard/agent/components/agent-financial-intelligence.tsx")
  const deal = { id: "d1", address: "157 Tidewater Drive", closeDate: "2027-01-10", figure: { amount: 13380, basis: "estimated" } }
  const html = FIN.AgentFinancialIntelligence
    ? render(h(FIN.AgentFinancialIntelligence, { pendingGCI: 13380, pendingNote: null, ytdGCI: 0, ytdNote: null, pendingDeals: [deal], awaitingPayout: [], monthlyExpenses: [], loading: false }))
    : ""
  const row = /<div[^>]*class="([^"]*)"[^>]*>\s*<div[^>]*class="([^"]*)"[^>]*>157 Tidewater Drive<\/div>/.exec(html)
  const cls = (s: string | undefined) => new Set((s ?? "").split(/\s+/))
  const bareTruncate = (s: string | undefined) => cls(s).has("truncate")
  check("[control] the card renders the escrow row with the address, the date, the amount and View", !!row && /\$13,380/.test(html) && />View</.test(html), html.slice(0, 300) || FIN.__err)
  check("A1 NEGATIVE (red at base) — below 640px the row is a column and the address wraps (no bare `truncate`); from sm it is one row again",
    !!row && cls(row[1]).has("flex-col") && cls(row[1]).has("sm:flex-row") && !bareTruncate(row[2]) && cls(row[2]).has("break-words"), row ? [row[1], row[2]] : html.slice(0, 400))
  check("A1 POSITIVE CONTROL — the finder sees the base's bare `truncate`", bareTruncate("min-w-0 flex-1 truncate") && !bareTruncate("break-words sm:truncate"))

  const TV = await load("lib/intelligence/time-to-value-radar.ts")
  const line = (o: any) => (TV.composeTimeToValueLine ? String(TV.composeTimeToValueLine({ hoursSaved: 0, minutesSaved: 0, counts: {} }, o)) : "")
  const dangling = (s: string) => /approving those\b/.test(s)
  const empty = line({ draftsWaiting: 0, approvalsWaiting: 0 }), unread = line({ draftsWaiting: 0 })
  check("A2 NEGATIVE (red at base) — with nothing waiting the line never says \"approving those\" (nothing to point at); it still says nothing is waiting",
    !!empty && !dangling(empty) && !dangling(unread) && /nothing is waiting for your approval/.test(empty) && /nothing is drafted/.test(unread), [empty, unread])
  check("A2 POSITIVE CONTROL — the finder sees the base sentence", dangling("It drafts follow-ups for your contacts as they come in; approving those is the fastest win."))

  const PAGE = code("app/dashboard/agent/page.tsx")
  const greetsReturn = (s: string) => /Welcome back/.test(s)
  check("A3 NEGATIVE (red at base) — the heading greets by name without claiming a return visit", !greetsReturn(PAGE) && /`Hello, \$\{agentName\}\.`/.test(PAGE), /<h1[\s\S]{0,300}/.exec(PAGE)?.[0])
  check("A3 POSITIVE CONTROL — the finder sees the base heading", greetsReturn("`Welcome back, ${agentName}.`"))

  // ═══ C · MY CONTACTS ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · /crm — one failure block; a folded book on a phone; one title; one primary; a readable example and last-contact line")
  const CRM = code("app/crm/page.tsx")
  const STRIPSRC = code("app/crm/components/contacts-analytics-strip.tsx")
  const stripAlwaysDrawn = (s: string) => /\n\s*<ContactsAnalyticsStrip\b/.test(s) && !/\{!error && <ContactsAnalyticsStrip\b/.test(s)
  check("C1 NEGATIVE (red at base) — a refused list draws no book card over it: ONE block, ONE \"Try again\"", !stripAlwaysDrawn(CRM) && /\{!error && <ContactsAnalyticsStrip\b/.test(CRM))
  check("C1 POSITIVE CONTROL — the finder sees the base mount", stripAlwaysDrawn("x\n      <ContactsAnalyticsStrip onRefresh={a} />"))
  check("C1 NEGATIVE (red at base) — a refused book read carries no line about totals that are not there", /\{!error && \(\s*<CardDescription/.test(STRIPSRC))

  const STRIP = await load("app/crm/components/contacts-analytics-strip.tsx")
  const stripHtml = STRIP.ContactsAnalyticsStrip ? render(h(STRIP.ContactsAnalyticsStrip, {})) : ""
  check("[control] the strip renders", /Book at a glance/.test(plain(stripHtml)), stripHtml.slice(0, 200) || STRIP.__err)
  const foldWired = /aria-expanded=\{showBreakdown\}/.test(STRIPSRC) && /data-book-breakdown-toggle/.test(STRIPSRC) && /className=\{`\$\{showBreakdown \? "grid" : "hidden"\}[^`]*sm:grid sm:grid-cols-2`\}/.test(STRIPSRC)
  const headline = STRIPSRC.indexOf("grid grid-cols-3"), fold = STRIPSRC.indexOf('id="book-breakdown"'), byType = STRIPSRC.indexOf('label="By type"')
  check("C2 NEGATIVE (red at base) — below 640px the four breakdowns sit behind a disclosure; the headline figures stay outside it; from sm they are open",
    foldWired && headline > 0 && headline < fold && fold < byType)
  check("C2 POSITIVE CONTROL — the finder reads the base's open grid as not folded", !/sm:grid sm:grid-cols-2`\}/.test('<div className="grid gap-3 sm:grid-cols-2">'))

  const visibleH1 = (s: string) => /<h1 className="(?!sr-only)[^"]*">My Contacts<\/h1>/.test(s)
  check("C3 NEGATIVE (red at base) — the page name is printed once: the header bar names it, the h1 is for screen readers", !visibleH1(CRM) && /<h1 className="sr-only">My Contacts<\/h1>/.test(CRM))
  check("C3 POSITIVE CONTROL — the finder sees the base's visible h1", visibleH1('<h1 className="text-2xl font-bold text-gray-900">My Contacts</h1>'))

  // The one scanner (CLAUDE.md §2): globals.css carries no "//", so stripComments removes exactly its /* */ blocks.
  const CSS = stripComments(read("app/globals.css"))
  const demotes = (s: string) => /body:has\(\[data-page-primary\]\) \[data-header-primary\]\s*\{[^}]*background-color: transparent !important[^}]*border/.test(s)
  check("C4 NEGATIVE (red at base) — one primary action: the list page is marked and the header's \"What needs you\" draws as an outline there",
    /data-page-primary=""/.test(CRM) && demotes(CSS))
  check("C4 POSITIVE CONTROL — the finder refuses a rule that keeps the fill", !demotes("body:has([data-page-primary]) [data-header-primary] { color: red; }"))

  const AFF = await load("app/components/shared/intent-affordance.tsx")
  const aff = AFF.IntentAffordance ? render(h(AFF.IntentAffordance, { screen: "contacts", title: "Ask about your contacts" })) : ""
  const placeholder = /placeholder="([^"]*)"/.exec(aff)?.[1] ?? ""
  // 360px: the field is 294px with 12px padding each side; 30 characters of 16px text fit, the 38 of the base did not.
  const tooLong = (s: string) => s.length > 30
  check("C5 NEGATIVE (red at base) — the Ask example fits a 360px field (≤ 30 characters)", !!placeholder && !tooLong(placeholder), placeholder || aff.slice(0, 200) || AFF.__err)
  check("C5 POSITIVE CONTROL — the finder flags the base example", tooLong("Draft a follow up about the open house"))
  const INTENT = await load("lib/voice-admin/intent-interface.ts")
  const route = (u: string) => {
    if (!INTENT.interpretIntent) return null
    const i = INTENT.interpretIntent({ utterance: u, modality: "text", actor: { userId: "u1", role: "agent", userType: "agent" }, tenant: { brokerageId: "b1" }, screen: "contacts", context: { contactId: "c1" }, now: new Date("2026-12-27T12:00:00Z") })
    return i?.capability ?? null
  }
  const got = placeholder ? route(placeholder) : null
  const want = route("Draft a follow up about the open house")
  check("C5 POSITIVE — the shorter example leads where the long one did (same capability, never nowhere)", !!want && got === want, { got, want, err: INTENT.__err })

  const lastSmall = (s: string) => /text-\[1[01]px\][^"]*">\{lastActivityLabel\}|text-muted-foreground\/\d+[^"]*">\{lastActivityLabel\}/.test(s)
  check("C6 NEGATIVE (red at base) — \"Last contact\" is 12px in the normal muted colour and takes the row's right side from 1024px",
    !lastSmall(CRM) && /className="[^"]*\btext-xs text-muted-foreground\b[^"]*\blg:text-right\b[^"]*" data-last-activity="">\{lastActivityLabel\}/.test(CRM))
  check("C6 POSITIVE CONTROL — the finder sees the base line", lastSmall('<p className="mt-0.5 text-[10px] text-muted-foreground/70">{lastActivityLabel}</p>'))

  console.log(`\nBLIND SPOTS: no browser (widths are class tokens); effects do not run; the header outline is judged on the CSS rule.`)
  console.log(`${failed === 0 ? "WAVE159_AC_OK" : "WAVE159_AC_FAIL"} — ${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
void main()
