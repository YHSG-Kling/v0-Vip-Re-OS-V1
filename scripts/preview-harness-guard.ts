#!/usr/bin/env tsx
/**
 * scripts/preview-harness-guard.ts — test:preview-harness · WAVE 159 · ROUND Z · LANE ZP (the running-app screenshots).
 *
 * WHAT IT PROVES about the preview harness under scripts/preview/ (the local fixture backend a real `next dev` renders
 * against, and the Playwright driver that screenshots it):
 *   P1  the PostgREST grammar the pages send is PARSED the way PostgREST parses it — select trees (alias, !hint, !inner,
 *       ...spread, ::cast, json arrows), filters (not., in.() with quoted commas, nested or()/and(), embed.col filters),
 *       order modifiers, limit/offset. Each with a POSITIVE and a NEGATIVE control.
 *   P2  rows are MATCHED the way Postgres matches them after a text cast — booleans and numbers from text, SQL NULL
 *       three-valued logic (NULL satisfies neither `= v` nor `NOT (= v)`), array and jsonb containment.
 *   P3  embeds resolve through the committed FK graph (scripts/schema-fk-map.ts): to-one → object, to-many → array,
 *       !inner drops the parent — and the LIVE refusals are reproduced, not papered over: PGRST201 for an unhinted embed
 *       between two tables joined by more than one FK, PGRST205 for a table the live cache lacks, 42703 for a missing
 *       column, PGRST204 for a write naming one (CLAUDE.md §3), PGRST116 for single() over zero rows.
 *   P4  over HTTP, the REAL supabase-js client (the one the app uses) gets the answers it expects from the fixture server:
 *       session user, embeds, count=exact, single(), or(), rpc → safe null, and the tenant RLS emulation (an empty tenant's
 *       seat reads nothing of the other tenant through the session client; the service key reads everything).
 *   P5  the SSR session cookie is the @supabase/ssr encoding and its token is verified (a tampered token is refused).
 *   P6  NO file under app/, lib/, components/, hooks/ or the root entry files IMPORTS scripts/preview/ — the harness adds
 *       zero modules to the app graph. Read through scripts/strip-comments.ts: a comment naming the folder is NOT an import
 *       (positive control: a synthetic import IS detected; a synthetic comment is NOT).
 *   P7  the dev launcher builds its environment from nothing (`env -i`) and refuses an .env.local in the app tree; the
 *       generated doc docs/operations/WAVE159-RUNNING-APP-SCREENS.md carries the label, ≥14 distinct real pages, and names
 *       its PNGs `<page>@<width>.png` (it states where they live; they are not committed).
 *   P8  THE DEFECTS THE RUNNING APP SHOWED, and the rule each fix holds (every scan reads stripComments output — a tombstone
 *       naming the old shape is not the old shape — and each finder is proven on a specimen of the defect first):
 *         a. no file under app/, lib/, components/, hooks/ value-imports @d-id/client-sdk at module scope (the SDK reads
 *            `window` while it loads, so every contact portal page 500ed during SSR); loadDidSdk in lib/did/agent-presenter.ts
 *            — the module both widgets already import, so the fix adds no module to the app graph — is the one load
 *         b. every portal nav icon NAME lib/kernel/portal.ts writes is a key of PortalNav's icon map, and PortalNav never
 *            renders the name itself as a component (it made <home> / <file-text> DOM elements: a nav with no icons)
 *         c. the buyer properties page passes no component-bearing persona config into the client dashboard (500: "Functions
 *            cannot be passed directly to Client Components") and reads offers by named columns, none of them seller_*
 *         d. the weekly plan says when it could not be written (a catch that sets the failed state) instead of "No plan"
 *         e. the briefing fallback pluralises each count ("1 pending tasks")
 *         f. the coaching badges show words, not stored keys ("Objection_handling", "Phigh")
 *         g. the seller's "Listed" date (a DATE column) is formatted in UTC — in the browser's zone it read a day early
 *         h. the Command Center says "not checked" when NO exception area could be read for the view — rendered, it read
 *            "All clear where it was checked · Nothing needs you right now · All 0 areas that could be read are clear" for
 *            the office broker and the team lead (positive control: a view with one readable area still says all clear)
 *         i. the contact portal's header row wraps — at 360/390 the account button sat 69/39 px past the edge and every
 *            portal page scrolled sideways
 *         j. the Design Studio dialog is not a direct child of a `space-y-*` column (Tailwind v4 gives every child but the
 *            last a bottom margin, so the `fixed inset-0` dialog stopped 24 px short of the viewport)
 *         k. every form control on the Command Center's coverage, missions and announcement cards has a NAME — an
 *            aria-label, or an id that a Label's htmlFor points at (five controls had none; four labels were unbound)
 *         l. the shared tab panel (app/components/ui/tabs.tsx TabsContent) draws a ring on keyboard focus — Radix makes
 *            every panel a Tab stop, and with `outline-none` alone /login's second stop showed no focus at all
 *   P9  the fixture seed obeys the live CHECK vocabularies (scripts/check-vocabularies.ts) — 0 violations, with a seeded
 *       bogus value refused 23514 as the positive control — and the seller-private leak scan: every canary token is seeded,
 *       the buyer page plan carries all of them, a positive-control plan expects them, and scanCanaries tells a rendered
 *       hit from a payload-only hit from a miss.
 *   P10 every capture's caption strip carries the WHOLE label at phone width (scripts/preview/stamp.ts wraps it; the first
 *       cut drew one line and cut it off at 360/390) — positive control: the caption on one line does NOT fit 360.
 *   P11 the layout audit (scripts/preview/layout-audit.ts, wave 159 round QZ lane FC): a box cut by a clipping ancestor,
 *       a control past the screen's right edge, overlapping text runs, a control covered by a floating layer, sideways
 *       scroll inside <main>, and "truncated at N px" — each with its positive control and its exclusions;
 *       PREVIEW_HARNESS_BROWSER=1 also runs the in-page half in headless Chromium on a static fixture page.
 *   P12 the four measurement defects reviewer B found (scripts/preview/harness-probes.ts, wave 159 round QZ lane FC): the
 *       keyboard walk starts at the top of the document (not inside the sidebar its click landed on); a click delegated to an
 *       ancestor up to seven levels up is not "dead"; the editor coverage check finds the read / review view; a console
 *       error keeps its whole first line; the editor-conflict plans are taken at 1024 and 1440 only — each with its control.
 *
 * SIMULATED: no live database, no real Supabase host, no provider, no network beyond 127.0.0.1 (the fixture server is
 * started in-process on an ephemeral port and closed). Nothing is written inside the repository.
 * BLIND SPOTS: the fixture backend emulates TENANT row security only (brokerage_id); finer live policies are not
 * emulated, so this guard proves nothing about live RLS (that is Z23, owner-held). PostgREST features no page sends
 * (aggregates beyond count, computed columns, many-to-many through junctions) are not modelled and are logged, not proven.
 * Red-at-base: `W159ZP_ROOT=<tree>` points the P6/P7 file checks and every P8 defect check at another tree (the harness
 * itself is always this tree's — at base it does not exist, so P1–P5, P9 and P10 test the harness, not the base).
 *
 *   npx tsx scripts/preview-harness-guard.ts        → last line PREVIEW_HARNESS_PASS / PREVIEW_HARNESS_FAIL
 */

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs"
import { join } from "node:path"
import type { AddressInfo } from "node:net"
import { createClient } from "@supabase/supabase-js"
import { stripComments } from "./strip-comments"
import { parseSelect, parseQuery, parseRhs, runSelect, matchRows, checkWriteColumns, checkVocabulary, evalLeaf, QueryError, type Db, type EvalContext } from "./preview/postgrest"
import { createFixtureServer } from "./preview/fixture-server"
import { PERSONAS, TENANT, EMPTY_TENANT, buildFixtures, SELLER_PRIVATE_CANARIES } from "./preview/fixtures"
import { PAGES } from "./preview/pages"
import { scanCanaries } from "./preview/canary"
import { wrapCaption, captionFor } from "./preview/stamp"
import { pathToFileURL } from "node:url"
import { sessionCookies, mintSession, verifyJwt, storageKeyFor, STUB_ANON_KEY, STUB_SERVICE_KEY } from "./preview/session"

const ROOT = process.env.W159ZP_ROOT || process.cwd()
let passed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail = ""): void {
  if (ok) { passed++; console.log(`  ok  ${name}`) }
  else { failures.push(`${name}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`) }
}
const q = (s: string) => parseQuery(new URLSearchParams(s))
const throwsCode = (fn: () => unknown): string | null => { try { fn(); return null } catch (e) { return e instanceof QueryError ? e.code : `non-query:${(e as Error).message}` } }

async function main() {
  console.log("P1 · PostgREST grammar")
  {
    const sel = parseSelect("id,name:first_name,agent:agents!inner(id,users!agents_user_id_fkey(first_name)),...teams(team_name:name),meta->a->>b,amount::text")
    const agent = sel.find((n) => n.kind === "embed" && n.alias === "agent")
    check("P1 POSITIVE select: alias, !inner embed with nested !hint embed, spread, json path, cast", !!agent && agent.kind === "embed" && agent.inner && agent.name === "agents" && agent.fields.some((f) => f.kind === "embed" && f.hint === "agents_user_id_fkey") && sel.some((n) => n.kind === "embed" && n.spread && n.name === "teams") && sel.some((n) => n.kind === "field" && n.path === "meta->a->>b") && sel.some((n) => n.kind === "field" && n.cast === "text"))
    check("P1 NEGATIVE select: a cast `::` is never read as an alias", !parseSelect("amount::text").some((n) => n.kind === "field" && n.alias !== null))
    const pq = q("status=not.in.(%22a,b%22,c)&or=(x.eq.1,and(y.gt.2,z.is.null))&agents.user_id=eq.u1&order=created_at.desc.nullslast,name&limit=5&offset=10")
    const notIn = pq.filters[""]?.find((f) => f.kind === "leaf" && f.col === "status")
    check("P1 POSITIVE filters: not.in with a quoted comma, nested or(and()), embed-scoped filter, order modifiers, window", !!notIn && notIn.kind === "leaf" && notIn.negate && notIn.op === "in" && pq.filters[""]!.some((f) => f.kind === "or" && f.kids.some((k) => k.kind === "and")) && !!pq.filters["agents"] && pq.order[""]?.[0]?.asc === false && pq.order[""]?.[0]?.nullsFirst === false && pq.limit[""] === 5 && pq.offset[""] === 10)
    check("P1 NEGATIVE filters: an unknown operator is reported as unknown grammar, never silently matched", q("a=bogus.1").unknown.length === 1 && throwsCode(() => parseRhs("a", "bogus.1")) !== null)
  }

  console.log("P2 · matching after a text cast")
  {
    const row = { active: true, n: 12, s: null as string | null, tags: ["coastal", "pool"], meta: { tier: "gold", k: 1 }, at: "2026-12-01T10:00:00Z" }
    check("P2 POSITIVE booleans and numbers from text", evalLeaf(row, parseRhs("active", "eq.true")) && evalLeaf(row, parseRhs("n", "gte.10")) && evalLeaf(row, parseRhs("at", "lt.2026-12-02")))
    check("P2 NEGATIVE the opposite literal does not match", !evalLeaf(row, parseRhs("active", "eq.false")) && !evalLeaf(row, parseRhs("n", "gt.12")))
    check("P2 POSITIVE NULL: is.null matches, not.is.null does not", evalLeaf(row, parseRhs("s", "is.null")) && !evalLeaf(row, parseRhs("s", "not.is.null")))
    check("P2 NEGATIVE NULL three-valued logic: NULL satisfies neither eq nor not.eq, nor not.in", !evalLeaf(row, parseRhs("s", "eq.x")) && !evalLeaf(row, parseRhs("s", "not.eq.x")) && !evalLeaf(row, parseRhs("s", "not.in.(x,y)")))
    check("P2 POSITIVE containment: array cs, jsonb cs, overlap", evalLeaf(row, parseRhs("tags", "cs.{coastal}")) && evalLeaf(row, parseRhs("meta", 'cs.{"tier":"gold"}')) && evalLeaf(row, parseRhs("tags", "ov.{pool,garage}")))
    check("P2 NEGATIVE containment refuses what is not contained", !evalLeaf(row, parseRhs("tags", "cs.{garage}")) && !evalLeaf(row, parseRhs("meta", 'cs.{"tier":"silver"}')))
    check("P2 POSITIVE json text arrow and ilike", evalLeaf(row, parseRhs("meta->>tier", "eq.gold")) && evalLeaf({ name: "Harbor Office" }, parseRhs("name", "ilike.*harbor*")))
  }

  console.log("P3 · embeds and live-faithful refusals")
  {
    const db: Db = buildFixtures()
    const ctx: EvalContext = { db, visible: () => true }
    const agents = runSelect(ctx, "agents", q(`select=user_id,users(first_name)&brokerage_id=eq.${TENANT}&user_id=eq.${PERSONAS.agent.userId}`))
    check("P3 POSITIVE to-one embed by table name through the FK graph (agents.user_id → users)", agents.rows.length === 1 && agents.rows[0].users?.first_name === "Jordan")
    const offices = runSelect(ctx, "locations", q(`select=name,agents(id)&brokerage_id=eq.${TENANT}&order=name`))
    check("P3 POSITIVE to-many embed returns an array (locations ← agents.location_id)", offices.rows.length === 2 && Array.isArray(offices.rows[0].agents) && offices.rows.every((r) => r.agents.length > 0))
    const inner = runSelect(ctx, "contacts", q(`select=id,agents!inner(id)&agents.id=eq.${PERSONAS.agent.agentId}`))
    const all = runSelect(ctx, "contacts", q("select=id"))
    check("P3 POSITIVE !inner with an embed filter drops parents whose embed misses", inner.rows.length > 0 && inner.rows.length < all.rows.length)
    check("P3 NEGATIVE PGRST201: unhinted embed between transactions and contacts (three FKs) is refused as live refuses it", throwsCode(() => runSelect(ctx, "transactions", q("select=id,contacts(id)"))) === "PGRST201")
    check("P3 POSITIVE the !<fk column> hint disambiguates the same embed", throwsCode(() => runSelect(ctx, "transactions", q("select=id,contacts!contact_id(id)"))) === null)
    check("P3 NEGATIVE PGRST205: a table the live schema cache lacks", throwsCode(() => runSelect(ctx, "no_such_table_zp", q("select=id"))) === "PGRST205")
    check("P3 NEGATIVE 42703: a selected column the table lacks", throwsCode(() => runSelect(ctx, "contacts", q("select=id,not_a_column_zp"))) === "42703")
    check("P3 NEGATIVE PGRST204: a write naming an absent column is refused entirely", throwsCode(() => checkWriteColumns("contacts", [{ first_name: "x", not_a_column_zp: 1 }])) === "PGRST204")
    check("P3 POSITIVE a write naming only real columns passes; PATCH matching nothing matches nothing", throwsCode(() => checkWriteColumns("contacts", [{ first_name: "x" }])) === null && matchRows(ctx, "contacts", q("id=eq.00000000-0000-0000-0000-000000000000")).length === 0)
  }

  console.log("P4 · the real supabase-js client over HTTP")
  {
    const { server } = createFixtureServer({ port: 0 })
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
    const port = (server.address() as AddressInfo).port
    const url = `http://127.0.0.1:${port}`
    try {
      const svc = createClient(url, STUB_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
      const asUser = (persona: string) => {
        const s = mintSession({ id: PERSONAS[persona].userId, email: PERSONAS[persona].email })
        return createClient(url, STUB_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } })
      }
      const owner = asUser("owner")
      const { data: u, error: ue } = await owner.auth.getUser(String(mintSession({ id: PERSONAS.owner.userId, email: PERSONAS.owner.email }).access_token))
      check("P4 POSITIVE auth.getUser answers the session's user", !ue && u.user?.id === PERSONAS.owner.userId)
      const { data: ag, error: ae } = await owner.from("agents").select("user_id, users(first_name, last_name)").eq("brokerage_id", TENANT).not("user_id", "is", null).limit(200)
      check("P4 POSITIVE embed + not.is.null through supabase-js", !ae && (ag ?? []).length >= 7 && (ag ?? []).every((a: any) => typeof a.users?.first_name === "string"), ae?.message)
      const { count, error: ce } = await owner.from("contacts").select("id", { count: "exact", head: true }).eq("brokerage_id", TENANT)
      check("P4 POSITIVE count=exact with head:true", !ce && (count ?? 0) >= 40, `${count} ${ce?.message ?? ""}`)
      const { data: one, error: se } = await owner.from("contacts").select("id").eq("id", "00000000-0000-0000-0000-000000000000").single()
      check("P4 NEGATIVE single() over zero rows resolves PGRST116 (never a fabricated row)", one === null && se?.code === "PGRST116")
      const { data: orRows, error: oe } = await owner.from("listings").select("id, status").or("status.eq.active,status.eq.coming_soon").eq("brokerage_id", TENANT)
      check("P4 POSITIVE or() through supabase-js", !oe && (orRows ?? []).length > 0 && (orRows ?? []).every((r: any) => ["active", "coming_soon"].includes(r.status)))
      const { data: rpc, error: re } = await owner.rpc("some_unmodelled_fn_zp", { a: 1 })
      check("P4 POSITIVE an unmodelled rpc answers a SAFE EMPTY null, never a figure", rpc === null && !re)
      const empty = asUser("emptyOwner")
      const { data: leak, error: le } = await empty.from("contacts").select("id")
      const { data: svcAll } = await svc.from("contacts").select("id")
      check("P4 NEGATIVE tenant RLS emulation: the EMPTY tenant's seat reads none of the other tenant's contacts", !le && (leak ?? []).length === 0, `${(leak ?? []).length}`)
      check("P4 POSITIVE the service key reads every contact (it bypasses row security, as live)", (svcAll ?? []).length >= 40)
      const { data: own } = await empty.from("brokerages").select("id")
      check("P4 NEGATIVE a seat sees only its own brokerage row", (own ?? []).length === 1 && (own ?? [])[0].id === EMPTY_TENANT)
      const { error: we } = await owner.from("contacts").update({ not_a_column_zp: 1 } as any).eq("id", PERSONAS.buyer.contactId!)
      check("P4 NEGATIVE PGRST204 reaches supabase-js as a resolved error (CLAUDE.md §3: read the error)", we?.code === "PGRST204")
    } finally {
      await new Promise<void>((r) => server.close(() => r()))
    }
  }

  console.log("P5 · the SSR session cookie")
  {
    const s = mintSession({ id: PERSONAS.agent.userId, email: PERSONAS.agent.email })
    const cookies = sessionCookies("http://127.0.0.1:54399", s)
    const decoded = JSON.parse(Buffer.from(cookies.map((c) => c.value).join("").replace(/^base64-/, "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))
    check("P5 POSITIVE cookie name is supabase-js's storage key and the value is base64- + base64url(session)", cookies[0].name.startsWith(storageKeyFor("http://127.0.0.1:54399")) && storageKeyFor("http://127.0.0.1:54399") === "sb-127-auth-token" && decoded.access_token === s.access_token)
    const tok = String(s.access_token)
    check("P5 POSITIVE the minted token verifies", verifyJwt(tok)?.sub === PERSONAS.agent.userId)
    const tampered = tok.split(".").map((p, i) => (i === 1 ? Buffer.from(JSON.stringify({ sub: PERSONAS.owner.userId, exp: 4102444800 })).toString("base64url") : p)).join(".")
    check("P5 NEGATIVE a tampered token (another seat's sub) is refused", verifyJwt(tampered) === null)
  }

  console.log("P6 · the harness adds nothing to the app graph")
  {
    const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'`][^"'`]*scripts\/preview(?:\/|["'`])/
    const finds = (src: string) => IMPORT_RE.test(stripComments(src))
    check("P6 POSITIVE control: a synthetic import of scripts/preview IS detected", finds(`import { x } from "../../scripts/preview/postgrest"\n`) && finds(`const m = await import("@/scripts/preview/fixtures")\n`))
    check("P6 NEGATIVE control: a comment naming scripts/preview is NOT an import (tombstone rule)", !finds(`// see scripts/preview/postgrest.ts for the harness\n/* import "scripts/preview/x" */\nexport const a = 1\n`))
    const files: string[] = []
    const walk = (dir: string) => {
      if (!existsSync(dir)) return
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(p) }
        else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name)) files.push(p)
      }
    }
    for (const d of ["app", "lib", "components", "hooks", "workflows"]) walk(join(ROOT, d))
    for (const f of ["proxy.ts", "middleware.ts", "instrumentation.ts", "instrumentation-client.ts", "next.config.ts"]) if (existsSync(join(ROOT, f))) files.push(join(ROOT, f))
    const offenders = files.filter((f) => finds(readFileSync(f, "utf8")))
    check(`P6 POSITIVE no app-graph file imports scripts/preview (${files.length} files scanned)`, files.length > 1000 && offenders.length === 0, offenders.slice(0, 5).join(", "))
  }

  console.log("P7 · launcher hygiene and the generated doc")
  {
    const launcher = join(ROOT, "scripts/preview/start-dev.sh")
    const src = existsSync(launcher) ? readFileSync(launcher, "utf8") : ""
    check("P7 POSITIVE the dev launcher builds its environment from nothing and refuses an .env.local", /nohup env -i /.test(src) && /\.env\.local/.test(src) && /refusing:/.test(src))
    check("P7 NEGATIVE the launcher passes no real key: only the two stub values reach next dev", src.length > 0 && !/SUPABASE_SERVICE_ROLE_KEY="\$/.test(src) && /SUPABASE_SERVICE_ROLE_KEY="preview-service-stub"/.test(src) && /NEXT_PUBLIC_SUPABASE_ANON_KEY="preview-anon-stub"/.test(src))
    const docPath = join(ROOT, "docs/operations/WAVE159-RUNNING-APP-SCREENS.md")
    const doc = existsSync(docPath) ? readFileSync(docPath, "utf8") : ""
    const pngs = [...doc.matchAll(/`([a-z0-9-]+(?:--empty)?)@(\d{3,4})\.png`/g)]
    const pages = new Set(pngs.map((m) => m[1].replace(/--empty$/, "")))
    check("P7 POSITIVE the doc carries the evidence label and ≥14 distinct real pages", doc.includes("running app · fixture backend (not the live database)") && pages.size >= 14, `${pages.size} pages`)
    check("P7 NEGATIVE no PNG is committed under docs/ or scripts/preview (they live in the scratchpad)", !existsSync(join(ROOT, "scripts/preview")) ? false : !readdirSync(join(ROOT, "scripts/preview")).some((f) => f.endsWith(".png")) && !(existsSync(join(ROOT, "docs/operations")) && readdirSync(join(ROOT, "docs/operations")).some((f) => /\.png$/.test(f) && statSync(join(ROOT, "docs/operations", f)).isFile())))
  }

  console.log("P8 · the defects the running app showed, held")
  {
    const read = (rel: string) => (existsSync(join(ROOT, rel)) ? readFileSync(join(ROOT, rel), "utf8") : "")
    const code = (src: string) => stripComments(src)

    // a. the D-ID SDK is never evaluated at module scope
    const SDK_VALUE_IMPORT = /(?:^|[\n;])\s*import\s+(?!type\s)[^;"'`]*?\bfrom\s*["']@d-id\/client-sdk["']|\brequire\s*\(\s*["']@d-id\/client-sdk["']\s*\)|(?:^|[\n;])\s*import\s*["']@d-id\/client-sdk["']/
    const sdkImports = (src: string) => SDK_VALUE_IMPORT.test(code(src))
    check("P8a POSITIVE control: a static value import of the SDK IS found (namespace, named, inline-type mix, bare, require)",
      sdkImports(`import * as didSdk from "@d-id/client-sdk"\n`) && sdkImports(`import { createAgentManager } from "@d-id/client-sdk"\n`)
      && sdkImports(`import { type AgentManager, ChatMode } from "@d-id/client-sdk"\n`) && sdkImports(`import "@d-id/client-sdk"\n`) && sdkImports(`const d = require("@d-id/client-sdk")\n`))
    check("P8a NEGATIVE control: a type-only import, a dynamic import() and a comment are NOT module-scope evaluation",
      !sdkImports(`import type * as DidSdk from "@d-id/client-sdk"\nconst m = await import("@d-id/client-sdk")\n// import * as didSdk from "@d-id/client-sdk"\n`)
      // the clause of one import never runs on into the next: a value import of React above a type-only SDK import is not an SDK import
      && !sdkImports(`import { useEffect } from "react"\nimport { Loader2 } from "lucide-react"\nimport type * as DidSdk from "@d-id/client-sdk"\n`))
    const appFiles: string[] = []
    const walk = (dir: string) => {
      if (!existsSync(dir)) return
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(p) }
        else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name)) appFiles.push(p)
      }
    }
    for (const d of ["app", "lib", "components", "hooks"]) walk(join(ROOT, d))
    const sdkOffenders = appFiles.filter((f) => { const t = readFileSync(f, "utf8"); return t.includes("@d-id/client-sdk") && sdkImports(t) })
    const sdkUsers = appFiles.filter((f) => code(readFileSync(f, "utf8")).includes("@d-id/client-sdk"))
    check(`P8a no app file evaluates @d-id/client-sdk at module scope (${appFiles.length} files scanned, ${sdkUsers.length} name it)`, appFiles.length > 1000 && sdkUsers.length >= 3 && sdkOffenders.length === 0, sdkOffenders.map((f) => f.replace(ROOT + "/", "")).join(", "))
    const LOADER = "lib/did/agent-presenter.ts"
    const loader = code(read(LOADER))
    const dynamicLoaders = appFiles.filter((f) => /\bimport\(\s*["']@d-id\/client-sdk["']\s*\)\.then/.test(code(readFileSync(f, "utf8")))).map((f) => f.replace(ROOT + "/", ""))
    check("P8a the one load is loadDidSdk's dynamic import() in lib/did/agent-presenter.ts, refused on the server — and no other file loads the SDK", dynamicLoaders.length === 1 && dynamicLoaders[0] === LOADER && /export function loadDidSdk\(/.test(loader) && /typeof window === "undefined"/.test(loader), dynamicLoaders.join(", "))
    check("P8a both live-avatar widgets load the SDK through it", ["app/components/features/ai-avatar-chat/AgentsWidget.tsx", "app/embed/[publicId]/embed-widget.tsx"].every((f) => /import\s*\{[^}]*\bloadDidSdk\b[^}]*\}\s*from\s*["']@\/lib\/did\/agent-presenter["']/.test(code(read(f))) && /await loadDidSdk\(\)/.test(code(read(f)))))
    // the hazard itself, MEASURED (printed, not pinned — a later SDK that loads on the server would make this note false, not the rule)
    const hazard = await import("@d-id/client-sdk").then(() => "the installed SDK now evaluates in Node", (e: Error) => `the installed SDK throws in Node: ${e.message}`)
    console.log(`      note: ${hazard}`)

    // b. the portal nav renders icons from names
    const portalKernel = code(read("lib/kernel/portal.ts"))
    const navSrc = code(read("app/components/features/portal/base/PortalNav.tsx"))
    const iconNames = [...new Set([...portalKernel.matchAll(/\bicon:\s*["']([a-z0-9-]+)["']/g)].map((m) => m[1]))]
    const mapBlock = /PORTAL_NAV_ICONS[^=]*=\s*\{([\s\S]*?)\n\}/.exec(navSrc)?.[1] ?? ""
    const mapKeys = new Set([...mapBlock.matchAll(/^\s*(?:"([a-z0-9-]+)"|([a-z0-9]+))\s*:/gm)].map((m) => m[1] ?? m[2]))
    const missingIcons = (names: string[]) => names.filter((n) => !mapKeys.has(n))
    check("P8b POSITIVE control: a name the map lacks IS reported", missingIcons(["home", "not-an-icon-zp"]).join() === "not-an-icon-zp")
    check(`P8b every icon name lib/kernel/portal.ts writes (${iconNames.length}) is a key of PortalNav's map (${mapKeys.size})`, iconNames.length >= 10 && missingIcons(iconNames).length === 0, missingIcons(iconNames).join(", "))
    const RENDERS_NAME = /const\s+Icon\s*=\s*item\.icon\s*(?:\n|;|$)/
    check("P8b NEGATIVE control + rule: rendering the name itself is found in a specimen, and absent from PortalNav", RENDERS_NAME.test("const Icon = item.icon\n") && !RENDERS_NAME.test(navSrc) && /PORTAL_NAV_ICONS\[item\.icon\]/.test(navSrc))
    check("P8b the portal layout no longer hides the type mismatch behind `as any`", !/<PortalNav\s+items=\{[^}]*as any\}/.test(code(read("app/portal/[contactId]/layout.tsx"))) && /<PortalNav\s+items=\{navItems\}/.test(code(read("app/portal/[contactId]/layout.tsx"))))

    // c. the buyer properties page
    const props = code(read("app/portal/[contactId]/properties/page.tsx"))
    const WHOLE_CONFIG = /personaConfig=\{\s*personaConfig\s*\}/
    check("P8c POSITIVE control + rule: passing the whole persona config is found in a specimen, and absent from the page", WHOLE_CONFIG.test("<X personaConfig={personaConfig} />") && !WHOLE_CONFIG.test(props) && /personaConfig=\{\{/.test(props))
    const offersSelect = (src: string) => /\.from\(\s*["']offers["']\s*\)\s*\.select\(\s*["'`]([^"'`]*)["'`]/.exec(src)?.[1] ?? null
    const leaky = (sel: string | null) => sel === null || sel.trim() === "*" || /\bseller_/.test(sel)
    check("P8c POSITIVE control: an offers read of `*` or of a seller_* column IS leaky", leaky(offersSelect(`.from("offers")\n  .select("*")`)) && leaky(offersSelect(`.from("offers").select("id, seller_net_estimate")`)))
    check("P8c the buyer page reads offers by named columns, none seller-private", !leaky(offersSelect(props)), String(offersSelect(props)))

    // d. the weekly plan names its failure
    const weekly = code(read("app/dashboard/agent/components/weekly-plan-widget.tsx"))
    const CATCH_SETS_FAILED = /\bcatch\s*(?:\([^)]*\))?\s*\{[^}]*setFailed\(true\)/
    check("P8d POSITIVE/NEGATIVE control: a catch that sets the failed state is found; a try/finally without one is not", CATCH_SETS_FAILED.test("try { a() } catch { setPlan(null); setFailed(true) } finally { b() }") && !CATCH_SETS_FAILED.test("try { a() } finally { setLoading(false) }"))
    check("P8d the weekly plan catches a thrown action and says the plan could not be written", CATCH_SETS_FAILED.test(weekly) && /could not be written right now/.test(weekly) && /role="status"/.test(weekly))

    // e. the briefing fallback pluralises
    const brief = code(read("lib/intelligence/daily-briefing-generator.ts"))
    const UNPLURAL = /\$\{tasks\.length\} pending tasks|\$\{transactions\.length\} active deals|\$\{tasksOverdue\} tasks are overdue/
    check("P8e POSITIVE control: the old fixed-plural sentence IS found in a specimen", UNPLURAL.test("summary: `You have ${tasks.length} pending tasks and ${transactions.length} active deals.`"))
    check("P8e the briefing fallback no longer prints a fixed plural, and chooses each noun by its count", !UNPLURAL.test(brief) && /tasks\.length === 1 \? "task" : "tasks"/.test(brief) && /transactions\.length === 1 \? "deal" : "deals"/.test(brief))

    // f. the coaching badges show words
    const coach = code(read("app/dashboard/coaching/coaching-dashboard-client.tsx"))
    const RAW_KEYS = /P\{suggestion\.priority\}|>\{tip\.category\}</
    check("P8f POSITIVE control: a raw-key badge IS found in a specimen", RAW_KEYS.test("<Badge>P{suggestion.priority}</Badge>") && RAW_KEYS.test('<Badge className="capitalize">{tip.category}</Badge>'))
    check("P8f the coaching badges no longer print stored keys", !RAW_KEYS.test(coach) && /tip\.category \?\? ""\)\.replace\(\/_\/g, " "\)/.test(coach))

    // g. a DATE column formatted in the browser's zone shows the day before (and mismatches the server's render)
    // The pin MOVED with the line (wave 159 round QZ, lane FE): the card prints listingMarketLine(listing).dateLabel, and the ONE
    // formatter of that date is fmtDay in app/components/features/portal/portal-facts.ts. Same assertion — the stored calendar
    // day, formatted in UTC — read at its new address; a zoneless call left in the card still fails it.
    const stats = code(read("app/components/portal/ListingStatsCard.tsx"))
    const facts = code(read("app/components/features/portal/portal-facts.ts"))
    const dateCall = (src: string) => /new Date\((?:listing\.listing_date|`\$\{ymd\}T00:00:00Z`)\)\.toLocaleDateString\(([^)]*)\)/.exec(src)?.[1] ?? null
    const zoned = (args: string | null) => args !== null && /timeZone:\s*["']UTC["']/.test(args)
    check("P8g POSITIVE control: formatting the DATE column without a zone IS found", dateCall('new Date(listing.listing_date).toLocaleDateString("en-US", { month: "short" })') !== null && !zoned(dateCall('new Date(listing.listing_date).toLocaleDateString("en-US", { month: "short" })')))
    check("P8g the seller's \"Listed\" date prints the stored calendar day (formatted in UTC, the same on server and browser)",
      /listingMarketLine\(listing\)/.test(stats) && (dateCall(stats) === null || zoned(dateCall(stats))) && zoned(dateCall(facts)),
      `card: ${dateCall(stats)} · formatter: ${dateCall(facts)}`)

    // i. the portal header row must wrap on a phone
    const portalLayout = code(read("app/portal/[contactId]/layout.tsx"))
    const headerRow = (src: string) => /<header className="border-b">\s*(?:\{\s*\}\s*)?<div className="([^"]*)"/.exec(src)?.[1] ?? null // a stripped {/* */} leaves {}
    const wraps = (cls: string | null) => cls !== null && /\bflex-wrap\b/.test(cls)
    check("P8i POSITIVE control: the one-line header row (no flex-wrap) IS found", headerRow('<header className="border-b">\n<div className="container mx-auto px-4 py-4 flex items-center justify-between">') !== null && !wraps(headerRow('<header className="border-b">\n<div className="container mx-auto px-4 py-4 flex items-center justify-between">')))
    check("P8i the contact portal's header row wraps (no sideways scroll at 360/390)", wraps(headerRow(portalLayout)), String(headerRow(portalLayout)))

    // j. the studio dialog must not take the column's space-y margin
    const ccc = code(read("app/dashboard/marketing/studio/components/content-command-center.tsx"))
    const mount = (src: string) => /\{designOpen \? (<div className="contents">)?<DesignStudioEditor\b/.exec(src)
    check("P8j POSITIVE control: the editor mounted bare in the spaced column IS found", !!mount("{designOpen ? <DesignStudioEditor initialDesignId={x} /> : null}") && !mount("{designOpen ? <DesignStudioEditor initialDesignId={x} /> : null}")![1])
    check("P8j the Design Studio dialog is wrapped out of the space-y column (it covers the whole viewport)", !!mount(ccc)?.[1], String(mount(ccc)?.[0]))

    // n. one interactive element per control on the help page (integrator, after this lane: support@1440 measured two buttons
    //    nested inside links — a <button> inside an <a> is two Tab stops and an invalid control for a screen reader)
    const nested = (src: string) => (src.match(/<a\b[^>]*>\s*<Button\b/g) ?? []).length
    check("P8n POSITIVE control: a Button nested inside a link IS found", nested('<a href={`tel:${p}`}><Button variant="outline">x</Button></a>') === 1)
    const helpSrc = code(read("app/dashboard/help/help-client.tsx"))
    check("P8n the help page's phone and email are each ONE control (Button asChild around the link), never a button inside a link",
      helpSrc.length > 0 && nested(helpSrc) === 0 && (helpSrc.match(/<Button variant="outline" asChild><a href=\{`(?:tel|mailto):/g) ?? []).length === 2, `nested ${nested(helpSrc)}`)

    // m. the editor's export verdict must read the print check's blockers (integrator, after this lane: "Ready to export" sat
    //    directly above "Print check · 6 to fix before export" on studio-editor@1440 — the verdict read only the layout errors)
    const edSrc = code(read("app/dashboard/marketing/studio/components/design-studio-editor.tsx"))
    const verdict = (src: string) => /<PanelSection title=\{((?:(?!<PanelSection)[\s\S]){0,400}?)"Ready to export"\}>/.exec(src)?.[1] ?? null
    const readsBlockers = (v: string | null) => v !== null && /\bprintBlockers\b/.test(v)
    const verdictSpecimen = '<PanelSection title={errorCount ? `Before it can export · ${errorCount}` : issues.length ? `Notes · ${issues.length}` : "Ready to export"}>'
    check("P8m POSITIVE control: a verdict that says Ready to export on layout errors alone IS found", verdict(verdictSpecimen) !== null && !readsBlockers(verdict(verdictSpecimen)))
    check("P8m the editor's export verdict and its \"every check passes\" sentence wait on the print check's blockers (one count, printQaBlockerCount)",
      readsBlockers(verdict(edSrc)) && /const printBlockers = useMemo\(\(\) => \(doc && brand \? printQaBlockerCount\(/.test(edSrc) && (edSrc.match(/printBlockers \? <p\b/g) ?? []).length >= 2,
      String(verdict(edSrc)).slice(0, 160))
    const DD = await import(pathToFileURL(join(ROOT, "lib/design-studio/design-document.ts")).href).catch((e) => ({ __err: String(e) }))
    if (typeof DD.printQaBlockerCount === "function" && typeof DD.printQaPanelHtml === "function") {
      const tri = (DD.DESIGN_TEMPLATES as Array<{ id: string; build: () => unknown }>).find((t) => t.id === "fp-brochure-trifold-listing")
      const brand = { brokerageName: "Larkhaven Realty Group", displayName: "Larkhaven", agentName: "Avery Lane", phone: "(555) 010-0000", website: "larkhaven.example", tagline: null, licenseLine: "License # 0000000", brokerageLicenseLine: null, primary: "#0b3d5c", secondary: "#c2a060", accent: "#2f8f83", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null }
      const doc = tri?.build()
      const n = doc ? DD.printQaBlockerCount(doc, brand) : -1
      const html: string = doc ? DD.printQaPanelHtml(doc, brand) : ""
      const pill = /(\d+) to fix before export/.exec(html)?.[1]
      check("P8m DRIVEN — the fresh tri-fold (no photos chosen yet) carries print blockers, and the count is the pill's number", n > 0 && pill === String(n), `count ${n}, pill ${pill ?? "none"}`)
    } else check("P8m printQaBlockerCount exists beside the print-check panel", false, String(DD.__err ?? "printQaBlockerCount absent"))

    // k. every form control on three Command Center cards carries a name a screen reader can announce
    const openTags = (src: string, names: string[]): string[] => {
      const out: string[] = []
      const re = new RegExp(`<(?:${names.join("|")})(?=[\\s/>])`, "g")
      for (let m = re.exec(src); m; m = re.exec(src)) {
        let depth = 0, q = "", i = m.index + 1
        for (; i < src.length; i++) {
          const c = src[i]
          if (q) { if (c === q) q = ""; continue }
          if (c === "{") depth++
          else if (c === "}") depth--
          else if (depth === 0 && (c === '"' || c === "'")) q = c
          else if (depth === 0 && c === ">") break
        }
        out.push(src.slice(m.index, i + 1))
      }
      return out
    }
    const CONTROLS = ["select", "input", "textarea", "Input", "Textarea", "SelectTrigger"]
    // an attribute's whole value — a "string", or a {expression} with its braces balanced (`${fieldId}` nests one)
    const attrValues = (src: string, name: string): string[] => {
      const out: string[] = []
      const re = new RegExp(`(?<![\\w-])${name}=`, "g")
      for (let m = re.exec(src); m; m = re.exec(src)) {
        const at = m.index + m[0].length
        if (src[at] === '"') { out.push(src.slice(at, src.indexOf('"', at + 1) + 1)); continue }
        if (src[at] !== "{") continue
        let depth = 0, i = at
        for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break }
        out.push(src.slice(at, i + 1))
      }
      return out
    }
    const unnamed = (src: string): string[] => {
      const bound = new Set(attrValues(src, "htmlFor"))
      return openTags(src, CONTROLS).filter((t) => {
        if (/\btype="hidden"/.test(t) || /\baria-label(?:ledby)?=/.test(t)) return false
        const id = attrValues(t, "id")[0]
        return !(id && bound.has(id))
      })
    }
    const specimen = '<select value={x} onChange={(e) => f(e.target.value)} className="h-8"><option value="">Who is away…</option></select>\n<input type="date" aria-label="Away until" value={u} />\n<Label htmlFor={`${id}-s`}>Subject</Label>\n<Input id={`${id}-s`} placeholder="x" />\n<Label>Message</Label>\n<Textarea placeholder="What does the team need to know?" />\n<SelectTrigger id={`${id}-p`} className="h-8">'
    const specHits = unnamed(specimen)
    check("P8k POSITIVE control: an unnamed select, a placeholder-only Textarea under an unbound Label, and a trigger whose id no Label points at ARE found; aria-label and htmlFor→id pass", specHits.length === 3 && specHits[0].startsWith("<select") && specHits[1].startsWith("<Textarea") && specHits[2].startsWith("<SelectTrigger"), JSON.stringify(specHits))
    for (const rel of ["app/dashboard/admin/command-center/coverage-card.tsx", "app/dashboard/admin/command-center/missions-card.tsx", "app/dashboard/admin/command-center/team-announcement-composer.tsx"]) {
      const src = code(read(rel))
      const tags = openTags(src, CONTROLS)
      check(`P8k ${rel.split("/").pop()}: every form control has a name (${tags.length} controls)`, tags.length > 0 && unnamed(src).length === 0, JSON.stringify(unnamed(src).map((t) => t.slice(0, 80))))
    }

    // l. a tab panel is a Tab stop (Radix tabIndex 0) — it must show keyboard focus
    const panelClass = (src: string) => /function TabsContent[\s\S]*?<TabsPrimitive\.Content[\s\S]*?className=\{cn\(\s*(['"`])([^'"`]*)\1/.exec(src)?.[2] ?? null
    const showsFocus = (cls: string | null) => !!cls && /(?:^|\s)focus-visible:(?:ring|outline)(?:-|\s|$)/.test(cls) && !/(?:^|\s)focus-visible:(?:ring-0|outline-none)(?:\s|$)/.test(cls)
    const tabsSpec = "function TabsContent({ className, ...props }) {\n  return (\n    <TabsPrimitive.Content\n      data-slot=\"tabs-content\"\n      className={cn('flex-1 outline-none', className)}\n      {...props}\n    />\n  )\n}"
    check("P8l POSITIVE control: the panel class `flex-1 outline-none` IS read and IS judged to show no focus", panelClass(tabsSpec) === "flex-1 outline-none" && !showsFocus(panelClass(tabsSpec)))
    const tabsCls = panelClass(code(read("app/components/ui/tabs.tsx")))
    check("P8l the shared tab panel shows keyboard focus (focus-visible ring)", showsFocus(tabsCls), String(tabsCls))

    // h. a Command Center view in which nothing could be read must not say "all clear" — rendered, not grepped
    const panelPath = join(ROOT, "app/dashboard/admin/command-center/exceptions-first-panel.tsx")
    const excPath = join(ROOT, "lib/kernel/exceptions-first.ts")
    const EF = existsSync(panelPath) ? await import(pathToFileURL(panelPath).href).catch((e) => ({ __err: String(e) })) : { __err: "absent" }
    const EXC = existsSync(excPath) ? await import(pathToFileURL(excPath).href).catch((e) => ({ __err: String(e) })) : { __err: "absent" }
    if (typeof EF.ExceptionsFirstPanel === "function" && EXC.EXCEPTION_CATEGORIES) {
      const React = await import("react")
      // A tree outside this checkout (W159ZP_ROOT=base-z) is compiled without this tsconfig's `jsx: react-jsx`, i.e. with
      // the classic `React.createElement` — which needs a React in scope. Give it one, so the base RENDERS and is judged on
      // what it says rather than failing on how it was compiled.
      ;(globalThis as unknown as { React?: unknown }).React ??= React
      const { renderToStaticMarkup } = await import("react-dom/server")
      const cat = (key: string, status: "published" | "refused" | "withheld") => ({ key, label: EXC.EXCEPTION_CATEGORIES[key]?.label ?? key, reader: EXC.EXCEPTION_CATEGORIES[key]?.reader ?? "", status, count: 0, reason: status === "withheld" ? "not shown in this view — it covers the whole brokerage" : status === "refused" ? "read refused" : null, blindSpot: null, door: EXC.EXCEPTION_CATEGORIES[key]?.door ?? { label: "Open", href: "/dashboard" } })
      const keys = Object.keys(EXC.EXCEPTION_CATEGORIES).slice(0, 3)
      const base = { headline: "", scope: "location", activity: { status: "counted", total: 0, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "", buckets: [], unbucketed: 0, blindSpots: [] }, exceptions: [], handledAutomatically: { total: 0, buckets: [], unbucketed: 0 } }
      const text = (view: unknown) => { try { return renderToStaticMarkup(React.createElement(EF.ExceptionsFirstPanel, { view, shape: "office_broker", scopeLabel: "This location", now: new Date("2026-03-04T12:00:00Z") })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") } catch (e) { return `THREW ${String(e)}` } }
      const ALL_CLEAR = /All clear where it was checked|Nothing needs you right now|All 0 areas/
      const oneReadable = text({ ...base, categories: [cat(keys[0], "published"), cat(keys[1], "withheld"), cat(keys[2], "refused")] })
      const noneReadable = text({ ...base, categories: keys.map((k, i) => cat(k, i === 2 ? "refused" : "withheld")) })
      check("P8h POSITIVE control: a view with one readable area renders the all-clear card", ALL_CLEAR.test(oneReadable) && /Nothing needs you right now/.test(oneReadable), oneReadable.slice(0, 200))
      check("P8h a view in which NO area could be read says so and never reads as all clear (nor \"Needs you 0\")", !ALL_CLEAR.test(noneReadable) && /No area in this view could be checked/.test(noneReadable) && /Needs you\s+Not checked/.test(noneReadable), noneReadable.slice(0, 300))
    } else check("P8h the Command Center panel renders", false, String(EF.__err ?? EXC.__err ?? "ExceptionsFirstPanel absent"))
  }

  console.log("P9 · the seed obeys the live vocabularies; the seller-private leak scan")
  {
    const db = buildFixtures()
    const violations: string[] = []
    for (const [table, rows] of Object.entries(db)) {
      for (const r of rows) { const c = throwsCode(() => checkVocabulary(table, [r])); if (c) violations.push(`${table}:${c}`) }
    }
    check("P9 POSITIVE control: a seeded value outside the CHECK vocabulary is refused 23514", throwsCode(() => checkVocabulary("transactions", [{ status: "bogus_zp" }])) === "23514" && throwsCode(() => checkVocabulary("transactions", [{ status: null }])) === null)
    const rowCount = Object.values(db).reduce((a, r) => a + r.length, 0)
    check(`P9 the whole fixture seed obeys the live CHECK vocabularies (${rowCount} rows, ${Object.keys(db).length} tables)`, rowCount > 200 && violations.length === 0, violations.slice(0, 5).join(", "))
    const seed = JSON.stringify(db)
    const unseeded = SELLER_PRIVATE_CANARIES.filter((t) => !seed.includes(t) && !seed.includes(t.replace(/,/g, "")))
    check(`P9 every seller-private canary (${SELLER_PRIVATE_CANARIES.length}) is seeded — a zero on the buyer page means the field was withheld, not absent`, unseeded.length === 0, unseeded.join(", "))
    const buyerPlan = PAGES.find((p) => p.id === "buyer-portal-properties")
    check("P9 the buyer properties plan scans for every canary, and a positive-control plan expects them", !!buyerPlan && SELLER_PRIVATE_CANARIES.every((t) => buyerPlan.canaries?.includes(t)) && PAGES.some((p) => p.canaryExpect === "present" && (p.canaries?.length ?? 0) > 0))
    const hits = scanCanaries(["KX-4417", "387654", "absent-zp"], "Lockbox code KX-4417", '{"seller_net_estimate":387654}')
    check("P9 POSITIVE/NEGATIVE scanCanaries: a rendered hit, a payload-only hit and a miss are told apart", hits.length === 2 && hits[0].where === "text" && hits[1].where === "payload" && !hits.some((h) => h.token === "absent-zp"))
  }

  console.log("P10 · every caption strip carries the whole label at phone width")
  {
    const PX_PER_CHAR = 13 * 0.62
    const fits = (line: string, w: number) => line.length * PX_PER_CHAR + 20 <= w
    const caption = captionFor("before", "buyer-portal-properties", "empty", 360, "emptyAgent")
    check("P10 POSITIVE control: the caption on ONE line does not fit a 360 px image (the defect the wrap fixes)", !fits(caption, 360))
    const lines = wrapCaption(caption, 360)
    const words = (s: string) => s.split(/[\s·]+/).filter(Boolean)
    check("P10 at 360 px every caption line fits, and together they hold every word of the label, tree, page, width and persona", lines.length > 1 && lines.every((l) => fits(l, 360)) && words(lines.join(" ")).join(" ") === words(caption).join(" "), JSON.stringify(lines))
    check("P10 at 1440 px the caption is one line", wrapCaption(caption, 1440).length === 1)
  }

  // P11 (wave 159 round QZ, lane FC): the round-QZ manifest said `clipped: []` and `horizontalScroll: null` on screens that
  // visibly clipped — `clipped` asked only about an element's OWN overflow and `horizontalScroll` only about the DOCUMENT,
  // while the shell scrolls inside <main>. The layout audit's pure half decides the findings; each detector is driven here with
  // its positive control and with the exclusions that keep it from accusing deliberate design. `PREVIEW_HARNESS_BROWSER=1`
  // also runs the in-page half in headless Chromium against a static fixture page (one browser, no app server).
  console.log("P11 · the layout audit: cut by an ancestor, past the right edge, overlapping text, covered by a floating layer")
  {
    const LA = await import("./preview/layout-audit")
    type N = import("./preview/layout-audit").LayoutNode
    const node = (p: Partial<N>): N => ({ sel: "x", text: "t", rect: { l: 0, t: 0, r: 10, b: 10 }, textRects: [], interactive: false, textBearing: true, decoration: false, layer: null, clip: null, clipBy: null, clipEllipsis: false, xScroller: "page", ...p })
    const snap = (nodes: N[], extra: Partial<import("./preview/layout-audit").LayoutSnapshot> = {}) => ({ viewport: { width: 390, height: 844 }, nodes, layers: [], scrollers: [], ellipsisTexts: [], hits: [], nodeCapHit: false, ...extra })
    const run = (nodes: N[], extra = {}) => LA.analyzeLayout(snap(nodes, extra))
    const cutBtn = node({ sel: "button.cut", text: "Approve", interactive: true, rect: { l: 300, t: 10, r: 380, b: 50 }, clip: { l: 0, t: 0, r: 360, b: 900 }, clipBy: "div.row" })
    check("P11 POSITIVE clippedByAncestor: a button running 20 px past a clipping row is reported, naming the row", run([cutBtn]).clippedByAncestor.some((c) => c.sel === "button.cut" && c.by === "div.row" && c.px === 20))
    check("P11 NEGATIVE clippedByAncestor: inside the clip, within the slack, wholly outside (collapsed / off-canvas), under an ancestor's ellipsis, or a decoration — none reported",
      run([
        node({ ...cutBtn, rect: { l: 300, t: 10, r: 350, b: 50 } }), node({ ...cutBtn, rect: { l: 300, t: 10, r: 363, b: 50 } }),
        node({ ...cutBtn, rect: { l: 400, t: 10, r: 480, b: 50 } }), node({ ...cutBtn, clipEllipsis: true }), node({ ...cutBtn, decoration: true }),
      ]).counts.clippedByAncestor === 0)
    const wideSelect = node({ sel: "select.period", text: "Last 30 days", interactive: true, rect: { l: 300, t: 100, r: 420, b: 140 } })
    check("P11 POSITIVE pastViewportRight: a control 30 px past the 390 px screen inside the page's own scroller (or none) is reported",
      run([wideSelect, node({ ...wideSelect, sel: "a.next", xScroller: "none" })]).counts.pastViewportRight === 2)
    check("P11 NEGATIVE pastViewportRight: inside an element scroller (a carousel), wholly off-screen (a drawer), or cut by an ancestor at the edge — none reported",
      run([node({ ...wideSelect, xScroller: "element" }), node({ ...wideSelect, rect: { l: 400, t: 100, r: 520, b: 140 } }), node({ ...wideSelect, clip: { l: 0, t: 0, r: 390, b: 900 } })]).counts.pastViewportRight === 0)
    const tA = node({ sel: "h2.a", text: "Pipeline", textRects: [{ l: 10, t: 100, r: 120, b: 120 }] })
    const tB = node({ sel: "p.b", text: "Seven deals", textRects: [{ l: 60, t: 106, r: 200, b: 126 }] })
    check("P11 POSITIVE textOverlaps: two text runs crossing by 60×14 px are reported as a pair", run([tA, tB]).textOverlaps.some((o) => o.a !== o.b && o.w === 60 && o.h === 14))
    check("P11 NEGATIVE textOverlaps: touching lines, an aria-hidden decoration, and page text under a FULL-WIDTH bar — none reported",
      run([tA, node({ ...tB, textRects: [{ l: 10, t: 120, r: 120, b: 140 }] })]).counts.textOverlaps === 0
      && run([tA, node({ ...tB, decoration: true })]).counts.textOverlaps === 0
      && run([tA, node({ ...tB, layer: 0 })], { layers: [{ sel: "nav.bottom", width: 390 }] }).counts.textOverlaps === 0)
    check("P11 POSITIVE textOverlaps: page text under a NARROW floating layer (a launcher pill) IS reported",
      run([tA, node({ ...tB, layer: 0 })], { layers: [{ sel: "button.launcher", width: 120 }] }).counts.textOverlaps === 1)
    const more = node({ sel: "a.more", text: "More", interactive: true, layer: 0, rect: { l: 320, t: 780, r: 380, b: 840 } })
    const card = node({ sel: "p.card", text: "Due today", rect: { l: 300, t: 700, r: 380, b: 720 } })
    const layers = [{ sel: "nav[data-mobile-bottom-nav]", width: 390 }, { sel: "button[data-floating-launcher]", width: 56 }]
    check("P11 POSITIVE occluded: the bottom nav's More covered by a launcher, and page text covered by a launcher, are reported",
      run([more, card], { layers, hits: [{ node: 0, by: 1 }, { node: 1, by: 1 }] }).counts.occluded === 2)
    check("P11 NEGATIVE occluded: page text the full-width bottom nav scrolls over is not reported",
      run([card], { layers, hits: [{ node: 0, by: 0 }] }).counts.occluded === 0)
    const sc = run([], { scrollers: [{ sel: "main#main-content", scrollWidth: 512, clientWidth: 390, page: true }, { sel: "div.table-wrap", scrollWidth: 900, clientWidth: 360, page: false }] })
    check("P11 POSITIVE innerHorizontalScroll: the shell's <main> scrolling sideways is reported (the document never does); a table's own scroller is not",
      sc.innerHorizontalScroll.length === 1 && sc.innerHorizontalScroll[0].sel === "main#main-content")
    const cut = LA.captureHeightVerdict(25_000, 16_000), whole = LA.captureHeightVerdict(12_000, 12_000)
    check("P11 POSITIVE/NEGATIVE captureHeightVerdict: a 25,000 px page shot at the 16,000 px cap says truncated at 16000; a page that fits says nothing", cut.truncatedAtPx === 16_000 && cut.contentPx === 25_000 && whole.truncatedAtPx === null)
    const expr = LA.layoutAuditExpression({ maxNodes: 10 })
    let parses = false
    // parsed, never run (node:vm compiles it without executing — it reads `window`, which node has not)
    try { new (await import("node:vm")).Script(expr); parses = true } catch { parses = false }
    check("P11 the in-page expression is the collector's own source with an identity __name, and it parses", parses && expr.startsWith("(() => { const __name = (f) => f;") && expr.includes("elementFromPoint"))
    const cap = stripComments(readFileSync("scripts/preview/capture.ts", "utf8"))
    check("P11 capture.ts runs the audit and records every new field beside the old ones (clipped, ellipsis, horizontalScroll kept) and the height verdict",
      /page\.evaluate\(layoutAuditExpression\(/.test(cap) && /analyzeLayout\(/.test(cap) && /captureHeightVerdict\(/.test(cap)
      && ["clippedByAncestor:", "pastViewportRight:", "textOverlaps:", "occluded:", "ellipsisTexts:", "innerHorizontalScroll:", "layoutCounts:", "captureHeight,"].every((f) => cap.includes(f))
      && /clipped: m\.clipped, ellipsis: m\.ellipsis, horizontalScroll: m\.horizontalScroll/.test(cap) && /TRUNCATED at/.test(cap))
    if (process.env.PREVIEW_HARNESS_BROWSER === "1") {
      const { chromium } = await import("playwright")
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
        await page.setContent(`<!doctype html><html><body style="margin:0;font:16px/1.4 sans-serif">
          <main style="height:100vh;overflow:auto">
            <div style="width:200px;overflow:hidden;white-space:nowrap"><button style="margin-left:150px;width:120px">Cut button</button></div>
            <div style="width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">A long title that the box truncates on purpose</div>
            <select style="margin-left:300px;width:200px"><option>Wide select</option></select>
            <h2 style="margin:0">Overlapping heading</h2><p style="margin:-18px 0 0 40px">Overlapping paragraph</p>
            <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">screen reader only text</span>
            <div style="overflow-x:auto;width:300px"><div style="width:900px">A wide table inside its own scroller</div></div>
          </main>
          <nav style="position:fixed;left:0;right:0;bottom:0;height:60px;background:#fff"><a href="#" style="position:absolute;right:10px;bottom:10px;width:60px">More</a></nav>
          <button aria-label="Open assistant" style="position:fixed;right:10px;bottom:10px;width:56px;height:56px;border-radius:28px"></button>
        </body></html>`)
        const found = LA.analyzeLayout(await page.evaluate(LA.layoutAuditExpression()) as import("./preview/layout-audit").LayoutSnapshot)
        check("P11 BROWSER (static fixture, headless Chromium) the cut button, the wide select, the overlapping texts, the covered More and the truncated title are each found; the sr-only text and the scrolled table are not",
          found.clippedByAncestor.some((c) => c.text === "Cut button") && found.pastViewportRight.some((p) => /select/.test(p.sel))
          && found.textOverlaps.some((o) => /Overlapping/.test(o.aText) && /Overlapping/.test(o.bText)) && found.occluded.some((o) => o.text === "More")
          && found.ellipsisTexts.some((e) => /truncates on purpose/.test(e.text))
          && !JSON.stringify(found).includes("screen reader only") && !found.pastViewportRight.some((p) => /wide table/.test(p.text)),
          JSON.stringify(found).slice(0, 1200))
      } finally { await browser.close() }
    } else console.log("  ..  P11 BROWSER skipped (set PREVIEW_HARNESS_BROWSER=1 to run the in-page half in headless Chromium against the static fixture)")
  }

  // P12 (wave 159 round QZ, lane FC — the four measurement defects independent reviewer B found in the round-QZ capture):
  // where the keyboard walk starts, how far up the dead-control finder looks for a delegated click, which dialog the editor
  // coverage check finds, how much of a console error survives, and the widths the editor-conflict plans are taken at.
  console.log("P12 · the walk's start, delegated clicks, the editor's read view, whole first lines, editor widths")
  {
    const HP = await import("./preview/harness-probes")
    const PG = await import("./preview/pages")
    const cap = stripComments(readFileSync("scripts/preview/capture.ts", "utf8"))

    // ── console text ──
    const cause = "AI_GATEWAY_API_KEY is not set for this deployment"
    const serverError = `[ Server ] Error: ${"the assistant could not answer because the model gateway refused the request; ".repeat(4)}${cause}\n${"    at runAssistant (lib/ai/assistant.ts:120:11)\n".repeat(40)}`
    const kept = HP.keepFirstLine(serverError)
    const oldCut = serverError.replace(/\s+/g, " ").slice(0, 300)
    check("P12 POSITIVE control: the round-QZ 300-character cut loses the cause on a long first line", !oldCut.includes(cause) && serverError.indexOf(cause) > 300)
    check("P12 keepFirstLine keeps a server error's whole first line (its cause) and cuts only the stack after it to REST_MAX",
      kept.includes(cause) && kept.includes(" ⏎ at runAssistant") && kept.length <= serverError.split("\n")[0].length + 3 + HP.REST_MAX + 1 && !kept.includes("\n"))
    check("P12 keepFirstLine: a one-line message is returned whole (whitespace collapsed); a leading newline does not empty it",
      HP.keepFirstLine("a  b\tc") === "a b c" && HP.keepFirstLine("\n  Error: boom\n  at x") === "Error: boom ⏎ at x")
    check("P12 capture.ts records console and page errors through keepFirstLine, with no 300-character cut left on either",
      /page\.on\("console",[^\n]*keepFirstLine\(m\.text\(\)\)/.test(cap) && /page\.on\("pageerror",[^\n]*keepFirstLine\(e\.message\)/.test(cap)
      && !/page\.on\("(console|pageerror)",[^\n]*slice\(0, 300\)/.test(cap))

    // ── dead controls ──
    type Chain = import("./preview/harness-probes").ControlChain
    const chain = (label: string, levels: string[][], extra: Partial<Chain> = {}): Chain => ({ label, levels, composed: false, inNativeActivator: false, ...extra })
    const printRow = chain("print-row", [[], [], [], [], ["onClick"]])
    const dialogKey = chain("in-dialog", [[], [], [], ["onKeyDown"], []])
    const tooFar = chain("too-far", [[], [], [], [], [], [], [], ["onClick"]])
    const nearKey = chain("near-key", [[], ["onKeyDown"]])
    const bare = chain("bare", [[], [], []])
    const old = { walk: HP.NEAR_LEVELS }
    check("P12 POSITIVE control: the round-QZ three-level walk calls a row clicked through an onClick FOUR levels up dead",
      HP.deadControlsFrom([printRow], old).includes("print-row"))
    check("P12 the delegated onClick four levels up (the Print-check finding rows) is now handled",
      HP.deadControlsFrom([printRow]).length === 0 && HP.DEAD_CONTROL_WALK > 4)
    check("P12 NEGATIVE beyond the near levels only an onClick counts: a dialog's Escape onKeyDown does not make the buttons in it live; nor does an onClick past the walk",
      JSON.stringify(HP.deadControlsFrom([dialogKey, tooFar, bare])) === JSON.stringify(["in-dialog", "too-far", "bare"]))
    check("P12 the near levels keep the original rule: any handler within three levels, a composed (asChild / data-state) control, a control inside label / summary / details",
      HP.deadControlsFrom([nearKey, chain("own", [["onClick"]]), chain("composed", [[]], { composed: true }), chain("label", [[]], { inNativeActivator: true })]).length === 0
      && HP.deadControlsFrom([nearKey], old).length === 0)
    check("P12 capture.ts takes its dead controls from the probe (controlChainsExpression → deadControlsFrom), says so when the scan cannot run, and keeps no three-level walk",
      /page\.evaluate\(controlChainsExpression\(\)\)/.test(cap) && /deadControlsFrom\(chains\)/.test(cap) && /dead-control scan did not run/.test(cap) && !/depth < 3/.test(cap))

    // ── the editor's dialog ──
    const editorSrc = stripComments(readFileSync("app/dashboard/marketing/studio/components/design-studio-editor.tsx", "utf8"))
    const fullScreenIds = [...new Set([...editorSrc.matchAll(/<div role="dialog" aria-modal="true" aria-labelledby="([\w-]+)" className="fixed inset-0\b/g)].map((m) => m[1]))]
    const covers = (selector: string) => fullScreenIds.every((id) => selector.includes(`[aria-labelledby="${id}"]`))
    check("P12 POSITIVE control: the editor draws more than one full-screen dialog label, and the round-QZ selector covers only one of them",
      fullScreenIds.length >= 2 && fullScreenIds.includes("ds-read-title") && !covers('[aria-labelledby="ds-dialog-title"]'), JSON.stringify(fullScreenIds))
    check("P12 EDITOR_DIALOG_SELECTOR covers every full-screen dialog the editor draws (the editing view AND the read / review view)", covers(HP.EDITOR_DIALOG_SELECTOR), HP.EDITOR_DIALOG_SELECTOR)
    check("P12 capture.ts's editor coverage check queries EDITOR_DIALOG_SELECTOR and says so when no editor is on screen",
      /\}, EDITOR_DIALOG_SELECTOR\)/.test(cap) && /document\.querySelector\(selector\)/.test(cap) && /no editor dialog found on screen/.test(cap) && !/querySelector\('\[aria-labelledby="ds-dialog-title"\]'\)/.test(cap))

    // ── the editor-conflict plans' widths ──
    const editorThreshold = editorSrc.match(/setWide\(window\.innerWidth >= (\d+)\)/)
    check("P12 EDITOR_MIN_WIDTH is the editor's own threshold (design-studio-editor.tsx setWide)", !!editorThreshold && Number(editorThreshold[1]) === PG.EDITOR_MIN_WIDTH, editorThreshold?.[0] ?? "no setWide(innerWidth >= N) found — the rule cannot be checked")
    const editPlans = PG.PAGES.filter((p) => p.steps && PG.EDITOR_EDIT_STEPS.includes(p.steps))
    const base = [390, 1440], extra = [360, 768, 1280]
    check("P12 POSITIVE control: without its own widths an editing plan would be taken at 390, where the editor has no editing",
      editPlans.length >= 2 && editPlans.every((p) => PG.widthsFor({ ...p, widths: undefined }, base, extra).some((w) => w < PG.EDITOR_MIN_WIDTH)))
    check("P12 every plan that drives an editor EDIT is taken at the editor's width and up only (studio-editor-conflict, studio-editor-restore: 1024 and 1440)",
      editPlans.every((p) => { const ws = PG.widthsFor(p, base, extra); return ws.length >= 2 && ws.every((w) => w >= PG.EDITOR_MIN_WIDTH) && ws.includes(1440) })
      && ["studio-editor-conflict", "studio-editor-restore"].every((id) => JSON.stringify(PG.widthsFor(PG.PAGES.find((p) => p.id === id)!, base, extra)) === "[1024,1440]"),
      JSON.stringify(editPlans.map((p) => [p.id, PG.widthsFor(p, base, extra)])))
    const login = PG.PAGES.find((p) => p.id === "login")!, plain = PG.PAGES.find((p) => !p.extraWidths && !p.widths)!
    check("P12 NEGATIVE every other plan keeps its widths: 390 / 1440, plus 360 / 768 / 1280 for extraWidths (and not with --no-extra)",
      JSON.stringify(PG.widthsFor(login, base, extra)) === "[390,1440,360,768,1280]" && JSON.stringify(PG.widthsFor(plain, base, extra)) === "[390,1440]" && JSON.stringify(PG.widthsFor(login, base, [])) === "[390,1440]")
    check("P12 every editing step a plan names is a step capture.ts drives, and capture.ts chooses each plan's widths through widthsFor",
      PG.EDITOR_EDIT_STEPS.every((s) => cap.includes(`"${s}": async (page) =>`)) && /const widths = widthsFor\(plan, BASE_WIDTHS, NO_EXTRA \? \[\] : EXTRA_WIDTHS\)/.test(cap))

    // ── where the keyboard walk starts ──
    check("P12 capture.ts's keyboard walk moves the focus start to the top of the document after its click and before its first Tab",
      /mouse\.click\(1, 1\)[\s\S]{0,600}page\.evaluate\(focusStartExpression\(\)\)[\s\S]{0,600}keyboard\.press\("Tab"\)/.test(cap) && /startedAtTop, walk: 2/.test(cap))
    let fsParses = false, ccParses = false
    try { new (await import("node:vm")).Script(HP.focusStartExpression()); fsParses = true } catch { fsParses = false }
    try { new (await import("node:vm")).Script(HP.controlChainsExpression()); ccParses = true } catch { ccParses = false }
    check("P12 both in-page probes are their own source with an identity __name, and parse", fsParses && ccParses && HP.controlChainsExpression().includes(`"levels":${HP.DEAD_CONTROL_WALK}`))

    if (process.env.PREVIEW_HARNESS_BROWSER === "1") {
      const { chromium } = await import("playwright")
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
        // the shell's shape: the skip link first, then a sidebar whose brand block sits at (1, 1), then <main>
        const shell = `<!doctype html><html><body style="margin:0;font:16px/1.4 sans-serif">
          <a href="#main" style="position:absolute;left:-9999px">Skip to main content</a>
          <div style="display:flex"><aside style="width:256px"><div style="height:80px">Larkhaven Realty Group</div>
            <nav><a href="#a">Dashboard</a> <a href="#b">Contacts</a></nav></aside>
            <main id="main" tabindex="-1"><button type="button">Design Studio</button></main></div></body></html>`
        const firstStop = async (reset: boolean) => {
          await page.setContent(shell)
          await page.mouse.click(1, 1)
          const took = reset ? await page.evaluate(HP.focusStartExpression()) : null
          await page.keyboard.press("Tab")
          await page.waitForTimeout(50)
          return { took, label: await page.evaluate(() => (document.activeElement?.textContent ?? "").trim()), markLeft: await page.evaluate(() => document.querySelectorAll("[data-harness-focus-start]").length) }
        }
        const without = await firstStop(false), withReset = await firstStop(true)
        check("P12 BROWSER POSITIVE control: after a click on the brand block at (1, 1), Tab skips the skip link and lands in the sidebar", without.label === "Dashboard", JSON.stringify(without))
        check("P12 BROWSER with the focus start reset, the first Tab is the shell's skip link, and the mark is gone", withReset.took === true && withReset.label === "Skip to main content" && withReset.markLeft === 0, JSON.stringify(withReset))

        await page.setContent(`<!doctype html><html><body>
          <ul id="list"><li><div><span><button type="button">Finding 1</button></span></div></li></ul>
          <div id="dlg" role="dialog"><div><div><div><button type="button">Inside dialog</button></div></div></div></div>
          <button id="own" type="button">Own handler</button>
          <div role="dialog" aria-modal="true" aria-labelledby="ds-read-title" style="position:fixed;inset:0"><h2 id="ds-read-title">Trifold</h2></div></body></html>`)
        // a string, not a function: tsx would wrap a named helper in `__name`, which this page (no init script) has not got
        await page.evaluate(`document.querySelector("#list").__reactProps$fixture = { onClick: function () {} };
          document.querySelector("#dlg").__reactProps$fixture = { onKeyDown: function () {} };
          document.querySelector("#own").__reactProps$fixture = { onClick: function () {} };`)
        const chains = await page.evaluate(HP.controlChainsExpression()) as Chain[]
        const deadNow = HP.deadControlsFrom(chains).join(" | "), deadOld = HP.deadControlsFrom(chains, old).join(" | ")
        check("P12 BROWSER the in-page collector reads React props up the tree: the delegated row is live, the dialog's button is dead, the own-handler button is live (and the three-level walk called the row dead)",
          !/Finding 1/.test(deadNow) && /Inside dialog/.test(deadNow) && !/Own handler/.test(deadNow) && /Finding 1/.test(deadOld), `now: ${deadNow} · old: ${deadOld}`)
        const found = await page.evaluate((sel) => !!document.querySelector(sel), HP.EDITOR_DIALOG_SELECTOR)
        const foundOld = await page.evaluate(() => !!document.querySelector('[aria-labelledby="ds-dialog-title"]'))
        check("P12 BROWSER the read / review view (ds-read-title) is found by EDITOR_DIALOG_SELECTOR and was not by the round-QZ selector", found && !foundOld)
      } finally { await browser.close() }
    } else console.log("  ..  P12 BROWSER skipped (set PREVIEW_HARNESS_BROWSER=1 to drive the focus start and the control collector in headless Chromium)")
  }

  console.log(`\n${passed} passed, ${failures.length} failed`)
  for (const f of failures) console.log(`  - ${f}`)
  console.log(failures.length === 0 ? "PREVIEW_HARNESS_PASS" : "PREVIEW_HARNESS_FAIL")
  process.exit(failures.length === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("PREVIEW_HARNESS_FAIL"); process.exit(1) })
