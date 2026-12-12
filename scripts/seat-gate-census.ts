#!/usr/bin/env tsx
/**
 * scripts/seat-gate-census.ts  (npm run test:seat-gate-census) — pure, no DB, no network, writes nothing.
 *
 * A "use server" EXPORT THAT CHECKS ONLY "IS THERE A SESSION WITH A TENANT" AND THEN WRITES WITH
 * THE SERVICE CLIENT, SENDS, SPENDS, OR READS ANOTHER TENANT'S ROW BY A CALLER-SUPPLIED ID
 * (lane 159R3, wave 159).
 *
 * CLAUDE.md §4: every export of a "use server" file is a public HTTP endpoint. The independent
 * review of wave 159 kept finding ONE family by hand, one door at a time — session + tenant, no
 * SEAT — (R2B-06 lead import, R2E-08 seller CMA, R2B-01 contacts, R2A-01 CDA send, R2D-01 consent).
 * A hand review cannot give the owner a NUMBER with a denominator. This census does:
 *
 *   DENOMINATOR  every exported function with a body in every "use server" file under app/ and lib/
 *                (the directive by Next's rule, on COMMENT-STRIPPED source), plus every
 *                app/api/** /route.ts method handler that reads a session — outside app/api/cron and
 *                app/api/webhooks (scripts/sessionless-use-server-census.ts owns those).
 *   SESSION      the export's body, plus every same-file function it calls to a fixpoint, reads the
 *                session (scripts/session-tokens.ts — the SAME spelling list the two sibling
 *                censuses use — or createClient() in a file that imports the cookie client), or calls
 *                ONE HOP into an imported function whose own closure does (requireAuth, …).
 *   SEAT GATE    before the first consequential sink, the same closure calls a RECOGNISED gate.
 *                The recognised set is DERIVED, never hand-written: the exported functions of
 *                lib/auth/**, lib/kernel/portal-auth.ts, lib/transactions/role-guard.ts,
 *                lib/platform/staff-action-gate.ts, lib/security/** (and any module those re-export)
 *                whose NAME is require* / assert* / authorize* / gate* / can* / is*Admin* / *Roster*
 *                AND whose own closure reads a role, user type, platform role, roster Set or reach
 *                relation. A helper that only returns ids (getAgentContext, resolveWriteContext,
 *                requireAuth) is a session reader, not a gate. The derived list is printed with
 *                file:line for a human to audit (section 2). Also a gate: a reference to a ROLE SET
 *                exported by those modules (TENANT_ADMIN_USER_TYPES.has(…)), and — published as its
 *                own count, because it is hand-rolled — an INLINE comparison of user_type /
 *                platform_role / role against a literal.
 *   SINK         ranked: (a) a write to a consent / stop / opt-out table or column; (b) a money table
 *                write or a money/legal document send; (c) a SERVICE-client insert/update/upsert/
 *                delete/rpc — direct, or one hop into an imported function that builds the service
 *                client or is handed one; (d) an outbound dispatch (email, SMS, voice, mail, push,
 *                social); (e) paid or model spend. And separately (f): one hop into an imported
 *                function that READS on the service client by a caller-supplied id with no tenant
 *                predicate on that query and no tenant comparison after it (the R2E-08 shape).
 *   FINDING      SESSION ∧ ¬SEAT GATE ∧ a sink (a)–(e); every (f) is listed on its own. An export
 *                whose only writes ride the COOKIE client (RLS judges them) and that neither sends
 *                nor spends is NOT a finding — it is counted in its own bucket.
 *
 * THE LEDGER (scripts/seat-gate-census-ledger.json). Each finding is FIXED (it leaves the list),
 * ADJUDICATED with evidence a reader can check, or OPEN with its sink rank and a suggested owning
 * lane. A finding in no list FAILS; a listed key that is no longer a finding FAILS too — the list
 * only shrinks (§2: a retired name must not sit there reading as enforced).
 *
 * HOW IT READS SOURCE (§2). The directive and import specifiers are read on stripComments()
 * output (a tombstone that names an old gate or import is prose, not a call — the orphan doctrine
 * REQUIRES such tombstones); identifiers, function bodies and call sites are read on blankStrings()
 * output (a string that says "requireDealDesk refused" is not a gate, a brace in a string cannot
 * unbalance a body); table names and payload keys are read on blankComments() output at the SAME
 * offsets (a table name IS a string). Every one of those choices has a positive control below.
 *
 * STATED BLIND SPOTS (published beside the number — section 6 prints them):
 *   · CROSS-FILE DEPTH IS ONE HOP. A gate, a sink or a session read two imports away is not seen.
 *     A sink two hops away UNDER-reports; a gate two hops away OVER-reports (adjudicated by reading).
 *   · A computed `import(\`${x}\`)`, a namespace import (`import * as k`) and a higher-order
 *     wrapper (`export const POST = withAuth(async …)`) are not followed; wrapped exports are counted
 *     as "no body" beside the denominator.
 *   · A GATE THAT RUNS BUT WHOSE RESULT IS IGNORED (`await requireDealDesk(x)` with no check of the
 *     returned { ok }) reads as gated.
 *   · A GATE TOO WIDE FOR THE ACT — R2A-01's half — is invisible: the census asks whether a seat is
 *     checked, never whether it is the RIGHT seat.
 *   · Middleware / page-level gates (proxy.ts, a layout's redirect) are not seen: a "use server"
 *     export is callable without the page, so this is the correct direction.
 *   · RLS as the only judge: a cookie-client write is bucketed, not judged; a permissive policy
 *     (159R R-01/R-02/R-05) makes such a door wrong too.
 *   · An inline literal role comparison counts as a gate even when it EXCLUDES one seat rather than
 *     admitting a roster (`if (t === "vendor") return`). Counted separately and sampled.
 *   · Service-client receivers are matched by binding NAME inside one function (plus a same-file
 *     helper handed the binding by position). A client stored on an object or returned from a
 *     helper other than createServiceClient() reads as the cookie client — UNDER-reports (c).
 *   · Sink vocabularies (consent/money table words, dispatch and spend verbs) are spelling lists;
 *     a sink spelled another way is missed. The sample error rate (section 5) measures the effect.
 */
import { readFileSync, existsSync } from "node:fs"
import { join, dirname, normalize } from "node:path"
import { walkTs } from "./runtime-roots"
import { stripComments, blankComments, blankStrings } from "./strip-comments"
import { SESSION_TOKENS, hasUseServerDirective } from "./session-tokens"

// ─── Source model ───────────────────────────────────────────────────────────────
export interface SourceSet { files: string[]; read(f: string): string }

interface Views { raw: string; stripped: string; ids: string; code: string }
interface Fn { name: string; start: number; end: number; body: string; params: string[]; exported: boolean; line: number }
interface ImportBinding { file: string; name: string }

export type SinkRank = "a" | "b" | "c" | "d" | "e"
export interface Sink { rank: SinkRank; what: string; file: string; line: number; via?: string }
export interface FShape { callee: string; file: string; line: number; table: string; arg: string }
export type Bucket = "no-session" | "gated" | "gated-one-hop" | "session-no-sink" | "cookie-only" | "finding"
export interface Verdict {
  key: string; file: string; exportName: string; line: number; kind: "action" | "route"
  session: string[]; gates: string[]; inlineRoleCheck: boolean; gateAfterSink: boolean
  sinks: Sink[]; cookieWrites: number; bucket: Bucket; fShapes: FShape[]; oneHopGate?: string
}
export interface CensusResult {
  useServerFiles: number; routeFiles: number; routeHandlersAll: number; noBodyExports: string[]
  verdicts: Verdict[]
  gates: Array<{ name: string; file: string; line: number }>
  roleSets: Array<{ name: string; file: string; line: number }>
  /** gate-NAMED exports of the gate modules whose closure decides on no role — session/tenant readers, printed for audit */
  rejected: Array<{ name: string; file: string; line: number }>
  /** not gate-NAMED, but a seat/reach decision by name and by closure (resolveLeadVisibility, decideDealDesk) */
  resolvers: Array<{ name: string; file: string; line: number }>
}

/** The shared spelling list (scripts/session-tokens.ts) MINUS headers(): reading a request header (an IP for a rate
 *  limit, Sec-GPC) is not reading WHO the caller is. The sessionless census keeps it — for that question any request-
 *  scoped read is the failure; for this one only an identity read is a session. Control P16. */
const SEAT_SESSION_TOKENS = SESSION_TOKENS.filter((t) => t.name !== "headers()")
const GATE_SPEC = /["']@\/lib\/(?:auth\/|security\/|kernel\/portal-auth|transactions\/role-guard|platform\/staff-action-gate)/
const COOKIE_CLIENT_SPECIFIER = /from\s*["']@\/lib\/supabase\/server["']/
const GATE_MODULE = (f: string) =>
  /^lib\/auth\//.test(f) || /^lib\/security\//.test(f) ||
  f === "lib/kernel/portal-auth.ts" || f === "lib/transactions/role-guard.ts" || f === "lib/platform/staff-action-gate.ts"
const RESOLVER_NAME = /^(?:resolve|decide|load|check|verify)\w*(?:Visibility|Desk|Access|Reach|Scope|Seat|Authority|Oversight|Approver|Role)\w*$/
/** A gate ONE HOP away (outside the gate modules) is recognised by a gate-shaped name OR a reach-shaped one. */
const HOP_GATE_NAME = /^(?:require|assert|authorize|gate|can|verify|check|ensure)[A-Z_]|^is\w*Admin|Roster|Access|Visibility|Reach|Desk|Approver|Authority|Oversight|Principal/
/** `^get(?:Staff|Seat)[A-Z]` (wave 159, lane 159F6): a getter whose NAME claims the seat class it returns —
 *  lib/auth/require-caller.ts getStaffAgentContext() answers a non-staff seat with the unauthenticated shape. It still
 *  has to pass the closure test below (readsRole) like every other gate-named export; a get-Staff-named reader that
 *  decides on no role is rejected (controls P16 / P17). `getAgentContext` does not match and stays a session reader. */
const GATE_NAME = /^(?:require|assert|authorize|gate|can)[A-Z_]|^get(?:Staff|Seat)[A-Z]|^is\w*Admin|Roster/
/** What a gate's own closure must DECIDE on (read on blankComments output — a role literal is the evidence): a role /
 *  user type / platform role compared or tested for membership, a role-predicate call, a roster Set test, or a reach
 *  relation. SELECTING `user_type` into a return value is not a decision — requireCaller() returns it and is a session
 *  reader (control G2 below). */
const ROLE_DECISION = new RegExp([
  /\b[A-Z][A-Z0-9_]*(?:USER_TYPES|ROLES|ROSTER|ROLE_SET|_SEATS)\w*\s*\.\s*(?:has|includes)\s*\(/.source,
  /\bis[A-Z]\w*(?:Admin|Staff|Role|Roster|Lender|Vendor|Broker|Owner|Coordinator|Compliance|Lead|Isa|ISA|Superadmin|Identity)\w*\s*\(/.source,
  /\b(?:recordInScope|resolveRecordGateScope|resolveTeamLeadContactScope|assignedSeatOf|oversees\w*|lenderVendorForUser)\s*\(/.source,
  /\b(?:assert|authorize)[A-Z]\w*\s*\(/.source,
  /\brequire\w*(?:Admin|Staff|Desk|Actor|Platform|Permission|Capability|Superadmin|Role)\w*\s*\(/.source,
  /\.eq\(\s*["'`](?:team_lead_id|category)["'`]/.source,
  /\bROLE_\w+\s*\[/.source,
  /\b(?:hasPermission|checkPermission|can[A-Z]\w*|platformStaffCan|resolvePlatformRole\w*|isPlatform\w+)\s*\(/.source,
  /\.from\(\s*["'`]user_role_assignments["'`]/.source,
  /\.(?:agent_id|user_id)\s*===?\s*[\w.]*(?:userId|agentId)\b/.source,
].join("|"))
const ROLE_SET_NAME = /^[A-Z][A-Z0-9_]*(?:USER_TYPES|ROLES|ROSTER|ROLE_SET|_SEATS)$/
/** Hand-rolled seat check: user_type / platform_role / role against a literal, or a call to a ROLE PREDICATE
 *  (isPlatformStaffIdentity, isPlatformSuperadminIdentity, platformStaffCan, …) from anywhere. Read on blankComments. */
const INLINE_ROLE_CHECK = new RegExp([
  /\bis[A-Z]\w*(?:Admin|Staff|Superadmin|Broker|Owner|Roster)\w*\s*\(/.source,
  /\b(?:platformStaffCan|resolvePlatformRole\w*)\s*\(/.source,
  /\b(?:user_type|userType|platform_role|platformRole|role|user_role|userRole)\s*(?:===|!==|==|!=)\s*["'`]/.source,
  /["'`][\w-]*["'`]\s*(?:===|!==)\s*[\w.?]*\b(?:user_type|userType|platform_role|platformRole|role)\b/.source,
  /\.(?:includes|has)\([^)]{0,40}?\b(?:user_type|userType|platform_role|platformRole|role|userRole)\b/.source,
  // a resolved reach / seat object's verdict, read as a property (access.canEditBrokerage, admin.isTenantAdmin)
  /\.\s*(?:can(?:Edit|Manage|Write|Approve|Act|Administer)\w*|is(?:Tenant|Brokerage|Platform|Office|Team)?(?:Admin|Staff|Owner|Principal|Superadmin)\w*)\b/.source,
  // an authority decision's list tested for the session user (decision.permittedUserIds.includes(ctx.userId))
  /\b\w*(?:[pP]ermitted|[aA]pprover|[aA]uthorized)\w*\s*\.\s*(?:includes|has)\(/.source,
].join("|"))

const CONSENT_TABLE = /consent|opt_?outs?\b|suppression|unsubscrib|\bdnc\b|do_not_|communication_preferences|contact_preferences|stop_requests/
const EVENT_LOG_TABLE = /_events?$|_logs?$|activities$|activity$|audit|_history$|timeline/
const CONSENT_KEY = /\b(?:\w*consent\w*|opt(?:ed)?_?out\w*|opt_?in\w*|dnc\w*|do_not_\w+|unsubscribed\w*|sms_opt\w*|email_opt\w*|marketing_opt\w*)\s*:/
const NOT_MONEY_TABLE = /push_|alert|newsletter|calendar|webhook|notification|feed/
const MONEY_TABLE = /commission|payout|invoice|payment|billing|ledger|disburse|escrow|earnest|subscription|charge|refund|_fees?\b|fee_|split|\bcda|wire|stripe|seat_|payroll|cap_track|revenue|deposit|price_lock|credits?\b|wallet/
const LEGAL_DOC_CONTEXT = /\bcda\b|disbursement|commission|invoice|closing_disclosure|purchase_agreement|contract|esign|e_sign|docusign|dotloop|agreement|addend|w9|1099|settlement/i
const OUTBOUND_CALL = /\b(?:dispatch(?:Email|Sms|SMS|Mail|Voice|Push|Social|DirectMail|Message|Text)\w*|send(?:Email|Emails|Sms|SMS|Text|Mail|Push|DirectMail|Postcard|Letter|Invite|Invitation|Transactional|Template|Bulk)\w*|placeCall|placeOutboundCall|initiateOutboundCall|startOutboundCall|createOutboundCall|publish(?:Post|ToSocial|Social|Now)\w*|enqueue(?:Email|Sms|Message)\w*|queue(?:Email|Sms)\w*)\s*\(/
const OUTBOUND_TABLE = /email_queue|sms_queue|outbound_messages|message_queue|scheduled_messages|direct_mail_(?:orders|sends|queue)|social_posts_queue/
const SPEND_CALL = /\b(?:generateAIResponse|runPaidEgress|generateText|streamText|generateObject|streamObject|callOpenAI|callAnthropic|callClaude|callLLM|callModel|chatCompletion|createChatCompletion|requestPropertyValuation|getRentcastAVM|skipTrace\w*|runEnrichment\w*|enrichContact\w*|enrichLead\w*|generateEmbedding\w*|createEmbedding\w*|textToSpeech|synthesizeSpeech|generateVideo\w*|createHeygen\w*|generateImage\w*)\s*\(|\b(?:openai|anthropic)\s*\.\s*\w+\s*\.\s*(?:create|stream)\s*\(/
const NON_SESSION_CREDENTIAL = new RegExp([
  /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_SECRET\b/.source, /\btimingSafeEqual\b/.source, /x-internal(?:-api)?-secret/.source,
  /\bverifyCronAuth\b/.source, /x-twilio-signature/.source, /\bvalidateRequest\b/.source, /\bconstructEvent(?:Async)?\b/.source,
].join("|"), "i")
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"])
const TENANT_PREDICATE = /\.(?:eq|match|in|filter)\(\s*["'`](?:brokerage_id|tenant_id|organization_id|agent_id|user_id|owner_id|created_by|team_id|location_id)["'`]|\.match\(\s*\{[^}]*\b(?:brokerage_id|tenant_id)\b/
const TENANT_POSTCHECK = /\.(?:brokerage_id|tenant_id)\s*(?:!==?|===?)|(?:!==?|===?)\s*[\w.?]*\.(?:brokerage_id|tenant_id)\b|\b[\w.?]*[bB]rokerageId\s*(?:!==?|===?)|(?:!==?|===?)\s*[\w.?]*[bB]rokerageId\b/

export function runCensus(set: SourceSet): CensusResult {
  const fileSet = new Set(set.files.map((f) => normalize(f)))
  const vcache = new Map<string, Views>()
  const views = (f: string): Views => {
    let v = vcache.get(f)
    if (!v) {
      const raw = set.read(f)
      v = { raw, stripped: stripComments(raw), ids: blankStrings(raw), code: blankComments(raw) }
      vcache.set(f, v)
    }
    return v
  }
  const lineAt = (f: string, off: number) => { const s = views(f).ids; let n = 1; for (let i = 0; i < off && i < s.length; i++) if (s.charCodeAt(i) === 10) n++; return n }
  const resolve = (from: string, spec: string): string | null => {
    let base: string
    if (spec.startsWith("@/components/")) base = join("app/components", spec.slice("@/components/".length))
    else if (spec.startsWith("@/")) base = spec.slice(2)
    else if (spec.startsWith(".")) base = join(dirname(from), spec)
    else return null
    base = normalize(base)
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) if (fileSet.has(c)) return c
    return null
  }

  // ── functions of a module (on blankStrings output, offsets preserved) ──
  const splitParams = (p: string): string[] => {
    const out: string[] = []
    let depth = 0, cur = ""
    for (const ch of p) {
      if ("([{<".includes(ch)) depth++
      else if (")]}>".includes(ch)) depth--
      if (ch === "," && depth === 0) { out.push(cur); cur = "" } else cur += ch
    }
    if (cur.trim()) out.push(cur)
    return out.map((x) => x.trim()).filter(Boolean).map((x) => {
      const d = /^\{([\s\S]*?)\}/.exec(x)
      if (d) return "{" + d[1].split(",").map((y) => y.trim().split(/[\s:=]/)[0]).filter(Boolean).join(",") + "}"
      return (/^(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(x) ?? [, ""])[1]!
    })
  }
  const fcache = new Map<string, Map<string, Fn>>()
  const fnsOf = (f: string): Map<string, Fn> => {
    const hit = fcache.get(f)
    if (hit) return hit
    const code = views(f).ids
    const out = new Map<string, Fn>()
    const re = /(^|\n)[ \t]*(export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>(]*>)?\s*\(|(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s*)?(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s*(?::[^=>{\n]+)?=>\s*\{)/g
    for (const m of code.matchAll(re)) {
      const name = m[3] ?? m[4]
      let open: number, paramText: string
      if (m[3]) {
        let depth = 0, j = code.indexOf("(", m.index! + m[0].length - 1)
        const p0 = j
        if (j < 0) continue
        for (; j < code.length; j++) { const ch = code[j]; if (ch === "(") depth++; else if (ch === ")") { depth--; if (depth === 0) break } }
        paramText = code.slice(p0 + 1, j)
        // skip a return-type annotation up to the body brace: `: Promise<{ … }>` (braces inside
        // angle brackets) and `: { ok: boolean } | null` (a top-level object type, then the body)
        open = code.indexOf("{", j)
        let k0 = j + 1
        while (k0 < code.length && /\s/.test(code[k0])) k0++
        if (code[k0] === ":") {
          let angle = 0, k = k0 + 1, lastWasType = false
          for (; k < code.length; k++) {
            const ch = code[k]
            if (ch === "<" || ch === "(" || ch === "[") angle++
            else if ((ch === ">" && code[k - 1] !== "=") || ch === ")" || ch === "]") angle--
            else if (ch === "{" && angle === 0) {
              // a `{` right after the colon or after `|`/`&`/`,` is an object TYPE; skip it whole
              const before = code.slice(k0 + 1, k).trim()
              if (before === "" || /[|&,]$/.test(before)) {
                let d = 0
                for (; k < code.length; k++) { if (code[k] === "{") d++; else if (code[k] === "}") { d--; if (d === 0) break } }
                lastWasType = true
                continue
              }
              break
            } else if (ch === "{") { let d = 0; for (; k < code.length; k++) { if (code[k] === "{") d++; else if (code[k] === "}") { d--; if (d === 0) break } } }
          }
          void lastWasType
          open = k
        }
      } else { open = m.index! + m[0].length - 1; paramText = m[5] ?? m[6] ?? "" }
      if (open < 0) continue
      let d = 0, k = open
      for (; k < code.length; k++) { if (code[k] === "{") d++; else if (code[k] === "}") { d--; if (d === 0) break } }
      if (!out.has(name)) out.set(name, { name, start: open, end: k + 1, body: code.slice(open, k + 1), params: splitParams(paramText), exported: !!m[2], line: lineAt(f, m.index! + (m[1] ? 1 : 0)) })
    }
    // expression-bodied arrows: `const gate = () => gateStaffAction("tenants")` — body runs to the end of the statement
    for (const m of code.matchAll(/(^|\n)[ \t]*(export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s*)?(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s*(?::[^=>{\n]+)?=>\s*(?=[^\s{])/g)) {
      const name = m[3]
      if (out.has(name)) continue
      const start = m.index! + m[0].length
      let d = 0, k = start
      for (; k < code.length; k++) {
        const ch = code[k]
        if ("([{".includes(ch)) d++
        else if (")]}".includes(ch)) { if (d === 0) break; d-- }
        else if ((ch === "\n" || ch === ";") && d === 0) break
      }
      out.set(name, { name, start, end: k, body: code.slice(start, k), params: splitParams(m[4] ?? m[5] ?? ""), exported: !!m[2], line: lineAt(f, m.index! + (m[1] ? 1 : 0)) })
    }
    fcache.set(f, out)
    return out
  }

  // ── imports (on stripComments output) ──
  const icache = new Map<string, Map<string, ImportBinding>>()
  const importsOf = (f: string): Map<string, ImportBinding> => {
    const hit = icache.get(f)
    if (hit) return hit
    const s = views(f).stripped
    const out = new Map<string, ImportBinding>()
    const add = (spec: string, pairs: Array<[string, string]>) => {
      const t = resolve(f, spec)
      if (!t) return
      for (const [imported, local] of pairs) out.set(local, { file: t, name: imported })
    }
    for (const m of s.matchAll(/(?:^|[\n;])\s*import\s+(type\s+)?([^;]*?)\s+from\s*["']([^"']+)["']/g)) {
      if (m[1]) continue
      const clause = m[2].trim()
      const pairs: Array<[string, string]> = []
      const brace = /\{([\s\S]*)\}/.exec(clause)
      if (brace) for (const x of brace[1].split(",").map((y) => y.trim()).filter((y) => y && !y.startsWith("type "))) {
        const [a, b] = x.split(/\s+as\s+/).map((y) => y.trim()); pairs.push([a, b ?? a])
      }
      const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause)
      if (def) pairs.push(["default", def[1]])
      add(m[3], pairs)
    }
    for (const m of s.matchAll(/(?:const|let|var)\s+\{([^}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']\s*\)/g)) {
      add(m[2], m[1].split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [a, b] = x.split(/\s*:\s*/); return [a.trim(), (b ?? a).trim()] as [string, string] }))
    }
    icache.set(f, out)
    return out
  }
  const reexportsOf = (f: string): string[] => {
    const out: string[] = []
    for (const m of views(f).stripped.matchAll(/export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s*["']([^"']+)["']/g)) { const t = resolve(f, m[1]); if (t) out.push(t) }
    return out
  }

  /** Same-file closure: the function and every same-file function it calls, to a fixpoint. */
  const closureOf = (f: string, name: string): Fn[] => {
    const fns = fnsOf(f)
    const seen = new Set<string>(), out: Fn[] = [], stack = [name]
    while (stack.length) {
      const n = stack.pop()!
      if (seen.has(n)) continue
      seen.add(n)
      const fn = fns.get(n)
      if (!fn) continue
      out.push(fn)
      for (const m of fn.body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) if (fns.has(m[1]) && !seen.has(m[1])) stack.push(m[1])
    }
    return out
  }

  // ── DERIVED GATES ──
  const gateModules = new Set<string>()
  for (const f of set.files) if (GATE_MODULE(f)) gateModules.add(f)
  for (const f of [...gateModules]) for (const t of reexportsOf(f)) gateModules.add(t)
  const roleReader = new Map<string, boolean>() // `${file}::${name}`
  const readsRole = (f: string, name: string, depth = 0): boolean => {
    const k = `${f}::${name}`
    if (roleReader.has(k)) return roleReader.get(k)!
    roleReader.set(k, false)
    let yes = false
    const imps = importsOf(f)
    for (const fn of closureOf(f, name)) {
      const fcode = views(f).code.slice(fn.start, fn.end)
      // the function's OWN name inside its body (recursion, its signature) is not a decision
      const own = fcode.slice(1)
      if (ROLE_DECISION.test(own.replace(new RegExp(`\\b${fn.name}\\s*\\(`, "g"), "_(")) || INLINE_ROLE_CHECK.test(fcode)) { yes = true; break }
      if (depth < 3) for (const m of fn.body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
        const b = imps.get(m[1])
        if (b && gateModules.has(b.file) && readsRole(b.file, b.name, depth + 1)) { yes = true; break }
      }
      if (yes) break
    }
    roleReader.set(k, yes)
    return yes
  }
  const gates: CensusResult["gates"] = []
  const roleSets: CensusResult["roleSets"] = []
  const rejected: CensusResult["rejected"] = []
  const resolvers: CensusResult["resolvers"] = []
  const resolverNames = new Set<string>()
  const gateNames = new Set<string>()
  const roleSetNames = new Set<string>()
  for (const f of [...gateModules].sort()) {
    for (const fn of fnsOf(f).values()) {
      if (!fn.exported || !GATE_NAME.test(fn.name)) continue
      if (readsRole(f, fn.name)) { gates.push({ name: fn.name, file: f, line: fn.line }); gateNames.add(fn.name) }
      else rejected.push({ name: fn.name, file: f, line: fn.line })
    }
    const ids = views(f).ids
    // RESOLVERS: exported, NOT gate-named, but the closure decides on a role / reach and the name says so
    // (resolveLeadVisibility, decideDealDesk, loadDealWorkAccess) — printed apart for audit (section 2).
    for (const fn of fnsOf(f).values()) {
      if (!fn.exported || GATE_NAME.test(fn.name) || !RESOLVER_NAME.test(fn.name)) continue
      if (readsRole(f, fn.name)) { resolvers.push({ name: fn.name, file: f, line: fn.line }); resolverNames.add(fn.name) }
    }
    for (const m of ids.matchAll(/(^|\n)[ \t]*export\s+const\s+([A-Z][A-Z0-9_]*)\b/g)) {
      if (ROLE_SET_NAME.test(m[2])) { roleSets.push({ name: m[2], file: f, line: lineAt(f, m.index! + 1) }); roleSetNames.add(m[2]) }
    }
    // `export { X as Y } from` / `export { X }` re-export names keep the gate's identity
    for (const m of views(f).stripped.matchAll(/export\s+\{([^}]*)\}/g)) for (const x of m[1].split(",")) {
      const [a, b] = x.trim().split(/\s+as\s+/).map((y) => y.trim())
      if (a && b && gateNames.has(a) && GATE_NAME.test(b)) gateNames.add(b)
    }
  }

  /** STRICT seat decision for a gate one hop away (outside the gate modules): the closure calls a DERIVED gate, tests a
   *  derived role Set, compares a role literal, or reads a reach relation — never merely "calls something named assert…". */
  const STRICT_REACH = /\b(?:recordInScope|resolveRecordGateScope|resolveTeamLeadContactScope|assignedSeatOf|lenderVendorForUser)\s*\(|\.from\(\s*["'`]user_role_assignments["'`]|\.eq\(\s*["'`]team_lead_id["'`]|\.(?:agent_id|user_id)\s*===?\s*[\w.]*(?:userId|agentId)\b/
  const seatCache = new Map<string, boolean>()
  const decidesSeat = (f: string, name: string): boolean => {
    const k = `${f}::${name}`
    if (seatCache.has(k)) return seatCache.get(k)!
    let yes = false
    for (const fn of closureOf(f, name)) {
      const fcode = views(f).code.slice(fn.start, fn.end)
      if (INLINE_ROLE_CHECK.test(fcode) || STRICT_REACH.test(fcode)) { yes = true; break }
      for (const m of fn.body.matchAll(/\b([A-Za-z_$][\w$]*)\s*[(.]/g)) {
        const b = importsOf(f).get(m[1])
        if (b && gateModules.has(b.file) && (gateNames.has(b.name) || resolverNames.has(b.name) || roleSetNames.has(b.name))) { yes = true; break }
      }
      if (yes) break
    }
    seatCache.set(k, yes)
    return yes
  }

  // ── per-function DIRECT facts ──
  interface Facts {
    session: Array<{ at: number; what: string }>; gates: Array<{ at: number; what: string }>; inline: Array<{ at: number }>
    sinks: Array<{ at: number; rank: SinkRank; what: string }>; cookieWrites: number
    calls: Array<{ at: number; local: string; args: string[] }>
    reads: Array<{ at: number; table: string; chain: string; argIds: string[] }>
  }
  const parseArgs = (s: string, open: number): { args: string[]; close: number } => {
    let d = 0, cur = "", args: string[] = [], k = open
    for (; k < s.length; k++) {
      const ch = s[k]
      if (ch === "(" || ch === "[" || ch === "{") { d++; if (d === 1 && ch === "(") continue }
      else if (ch === ")" || ch === "]" || ch === "}") { d--; if (d === 0) break }
      if (ch === "," && d === 1) { args.push(cur.trim()); cur = "" } else if (d >= 1) cur += ch
    }
    if (cur.trim()) args.push(cur.trim())
    return { args, close: k }
  }
  /** A supabase-style chain starting at `.from(` / `.rpc(`: method names and the end offset. */
  const chainAt = (ids: string, at: number): { methods: string[]; end: number } => {
    const methods: string[] = []
    let k = at
    for (;;) {
      const m = /^\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(ids.slice(k, k + 200))
      if (!m) break
      methods.push(m[1])
      const { close } = parseArgs(ids, k + m[0].length - 1)
      k = close + 1
      // allow `await`-free chains broken across lines and `!`/`?.`
      const q = /^\s*\??/.exec(ids.slice(k))
      if (q) k += q[0].length
    }
    return { methods, end: k }
  }
  const factCache = new Map<string, Facts>()
  const factsOf = (f: string, fn: Fn, serviceParams: Set<string>): Facts => {
    const ck = `${f}::${fn.name}::${[...serviceParams].sort().join(",")}`
    const hit = factCache.get(ck)
    if (hit) return hit
    const v = views(f)
    const ids = fn.body, code = v.code.slice(fn.start, fn.end)
    const importsCookie = COOKIE_CLIENT_SPECIFIER.test(v.stripped)
    const imps = importsOf(f)
    const out: Facts = { session: [], gates: [], inline: [], sinks: [], cookieWrites: 0, calls: [], reads: [] }
    for (const t of SEAT_SESSION_TOKENS) if (t.on === "identifiers") { const m = t.re.exec(ids); if (m) out.session.push({ at: m.index, what: t.name }) }
    if (importsCookie) { const m = /\bcreateClient\s*\(/.exec(ids); if (m) out.session.push({ at: m.index, what: "createClient() (cookie client)" }) }
    for (const m of ids.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      const bound = imps.get(m[1])
      // by the IMPORTED name (an alias — `requireTenantAdminOrSoloOwner as requireAdmin` — keeps the gate's identity)
      if (bound && gateModules.has(bound.file) && (gateNames.has(bound.name) || resolverNames.has(bound.name))) { out.gates.push({ at: m.index!, what: bound.name === m[1] ? m[1] : `${m[1]} (= ${bound.name})` }); continue }
      if (GATE_MODULE(f) && gateNames.has(m[1])) { out.gates.push({ at: m.index!, what: m[1] }); continue }
      // `(await import("@/lib/transactions/role-guard")).requireDealDesk(…)` — an inline member of a gate module
      if ((gateNames.has(m[1]) || resolverNames.has(m[1])) && /\)\s*\.\s*$/.test(ids.slice(Math.max(0, m.index! - 4), m.index!)) && GATE_SPEC.test(v.stripped)) out.gates.push({ at: m.index!, what: `${m[1]} (inline import)` })
    }
    for (const m of ids.matchAll(/\b([A-Z][A-Z0-9_]*)\b/g)) { const b = imps.get(m[1]); if (b && roleSetNames.has(b.name)) out.gates.push({ at: m.index!, what: m[1] }) }
    for (const m of code.matchAll(new RegExp(INLINE_ROLE_CHECK.source, "g"))) out.inline.push({ at: m.index! })
    // service bindings declared here
    const svc = new Set(serviceParams)
    for (const m of ids.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:await\s+)?createServiceClient\s*\(/g)) svc.add(m[1])
    for (const m of ids.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:await\s+)?createClient\s*\(/g)) if (!importsCookie) svc.delete(m[1])
    // chains
    for (const m of ids.matchAll(/(?:\b([A-Za-z_$][\w$]*(?:\.(?:svc|service|serviceClient))?)|createServiceClient\s*\(\s*\))\s*(?:\?)?\s*\.\s*(from|rpc|schema)\s*\(/g)) {
      const recv = m[1]?.replace(/^[\w$]+\.(svc|service|serviceClient)$/, "__svc_member__")
      if (recv && ["Array", "Object", "Buffer", "Promise", "z"].includes(recv)) continue
      const isService = recv ? (recv === "__svc_member__" || svc.has(recv)) : true
      const startDot = m.index! + m[0].lastIndexOf(".")
      const { methods, end } = chainAt(ids, startDot)
      if (!methods.length) continue
      const chainCode = code.slice(startDot, end)
      const tableM = /^\s*\.\s*(?:schema\s*\([^)]*\)\s*\.\s*)?(?:from|rpc)\s*\(\s*["'`]([^"'`]+)["'`]/.exec(chainCode)
      const table = tableM ? tableM[1] : "?"
      const write = methods[0] === "rpc" || methods.some((x) => ["insert", "update", "upsert", "delete"].includes(x))
      if (!write) {
        if (isService && methods.includes("select")) {
          const argIds = [...chainCode.matchAll(/\.(?:eq|in|match|filter)\(\s*["'`][^"'`]*["'`]\s*,\s*([A-Za-z_$][\w$.]*)/g)].map((x) => x[1])
          out.reads.push({ at: m.index!, table, chain: chainCode, argIds })
        }
        continue
      }
      if (!isService) { out.cookieWrites++; continue }
      const verb = methods[0] === "rpc" ? "rpc" : methods.find((x) => ["insert", "update", "upsert", "delete"].includes(x))!
      // a consent KEY in an event / log / activity row is a record of consent, not the consent of record — table name only there
      if (CONSENT_TABLE.test(table) || (verb !== "delete" && !EVENT_LOG_TABLE.test(table) && CONSENT_KEY.test(chainCode))) out.sinks.push({ at: m.index!, rank: "a", what: `service ${verb} ${table} (consent/stop)` })
      else if (MONEY_TABLE.test(table) && !NOT_MONEY_TABLE.test(table)) out.sinks.push({ at: m.index!, rank: "b", what: `service ${verb} ${table} (money)` })
      else if (OUTBOUND_TABLE.test(table)) out.sinks.push({ at: m.index!, rank: "d", what: `service ${verb} ${table} (outbound queue)` })
      else out.sinks.push({ at: m.index!, rank: "c", what: `service ${verb} ${table}` })
    }
    for (const m of ids.matchAll(new RegExp(OUTBOUND_CALL.source, "g"))) {
      const name = /[A-Za-z_$][\w$]*/.exec(m[0])![0]
      // money/legal only when the SEND ITSELF names it (its argument text: subject, template, attachment), not the file
      const { close } = parseArgs(ids, m.index! + m[0].length - 1)
      const legal = LEGAL_DOC_CONTEXT.test(code.slice(m.index!, close + 1))
      out.sinks.push({ at: m.index!, rank: legal ? "b" : "d", what: legal ? `${name}() — money/legal document context` : `${name}()` })
    }
    for (const m of ids.matchAll(new RegExp(SPEND_CALL.source, "g"))) out.sinks.push({ at: m.index!, rank: "e", what: `${/[A-Za-z_$][\w$.]*/.exec(m[0])![0]}()` })
    for (const m of ids.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (!imps.has(m[1])) continue
      const { args } = parseArgs(ids, m.index! + m[0].length - 1)
      out.calls.push({ at: m.index!, local: m[1], args })
    }
    factCache.set(ck, out)
    return out
  }
  /** Service params of same-file helpers: a helper handed a service binding by position. */
  const serviceParamsFor = (f: string): Map<string, Set<string>> => {
    const fns = fnsOf(f)
    const res = new Map<string, Set<string>>()
    for (const fn of fns.values()) {
      const svc = new Set<string>()
      for (const m of fn.body.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:await\s+)?createServiceClient\s*\(/g)) svc.add(m[1])
      if (!svc.size) continue
      for (const m of fn.body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
        const callee = fns.get(m[1])
        if (!callee || callee === fn) continue
        const { args } = parseArgs(fn.body, m.index! + m[0].length - 1)
        args.forEach((a, i) => { if (svc.has(a) && callee.params[i]) { if (!res.has(callee.name)) res.set(callee.name, new Set()); res.get(callee.name)!.add(callee.params[i]) } })
      }
    }
    return res
  }
  const spCache = new Map<string, Map<string, Set<string>>>()
  const spOf = (f: string) => { let x = spCache.get(f); if (!x) { x = serviceParamsFor(f); spCache.set(f, x) } return x }

  /** Aggregated, ONE file, closure-wide facts with no further hops. */
  interface Agg { session: string[]; gates: string[]; inline: boolean; sinks: Sink[]; cookieWrites: number; firstGate: number; firstSink: number; reads: Array<{ fn: Fn; read: Facts["reads"][number] }> }
  const aggCache = new Map<string, Agg>()
  const aggOf = (f: string, name: string, extraService: Set<string> = new Set()): Agg => {
    const ck = `${f}::${name}::${[...extraService].sort().join(",")}`
    const hit = aggCache.get(ck)
    if (hit) return hit
    const sp = spOf(f)
    const fns = fnsOf(f)
    const res: Agg = { session: [], gates: [], inline: false, sinks: [], cookieWrites: 0, firstGate: Infinity, firstSink: Infinity, reads: [] }
    aggCache.set(ck, res)
    const root = fns.get(name)
    if (!root) return res
    // positions are judged on the ROOT body: a same-file call carries its callee's facts to the call site
    const helperFacts = new Map<string, { gate: boolean; sink: boolean }>()
    for (const fn of closureOf(f, name)) {
      const service = new Set([...(sp.get(fn.name) ?? []), ...(fn === root ? extraService : [])])
      const fx = factsOf(f, fn, service)
      res.session.push(...fx.session.map((s) => `${fn.name}: ${s.what}`))
      res.gates.push(...fx.gates.map((g) => `${fn.name}: ${g.what}`))
      if (fx.inline.length) res.inline = true
      res.cookieWrites += fx.cookieWrites
      for (const s of fx.sinks) res.sinks.push({ rank: s.rank, what: s.what, file: f, line: lineAt(f, fn.start + s.at) })
      for (const r of fx.reads) res.reads.push({ fn, read: r })
      helperFacts.set(fn.name, { gate: fx.gates.length > 0 || fx.inline.length > 0, sink: fx.sinks.length > 0 })
    }
    // closure-level gate/sink per helper (fixpoint over the call graph)
    const closureGate = (n: string) => closureOf(f, n).some((x) => helperFacts.get(x.name)?.gate)
    const closureSink = (n: string) => closureOf(f, n).some((x) => helperFacts.get(x.name)?.sink)
    const rf = factsOf(f, root, new Set([...(sp.get(root.name) ?? []), ...extraService]))
    for (const g of [...rf.gates, ...rf.inline]) res.firstGate = Math.min(res.firstGate, g.at)
    for (const s of rf.sinks) res.firstSink = Math.min(res.firstSink, s.at)
    for (const m of root.body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (!fns.has(m[1]) || m[1] === name) continue
      if (closureGate(m[1])) res.firstGate = Math.min(res.firstGate, m.index!)
      if (closureSink(m[1])) res.firstSink = Math.min(res.firstSink, m.index!)
    }
    res.session = [...new Set(res.session)]
    res.gates = [...new Set(res.gates)]
    return res
  }

  // ── judge one export ──
  const judge = (f: string, fn: Fn, kind: "action" | "route"): Verdict => {
    const a = aggOf(f, fn.name)
    const session = [...a.session]
    const sinks = [...a.sinks]
    const fShapes: FShape[] = []
    let firstSink = a.firstSink
    let firstGate = a.firstGate
    let oneHopGate: string | undefined
    let hopSinkOnlyGated = true
    let hopGatePos = Infinity
    let hopGateWhat: string | undefined
    let anyHopSink = false
    const imps = importsOf(f)
    const params = new Set(fn.params.flatMap((p) => p.startsWith("{") ? p.slice(1, -1).split(",") : [p]).filter(Boolean))
    const fns = fnsOf(f)
    // THE EXPORT ALREADY PINNED THE ID: a same-closure read keyed on it WITH a tenant predicate (or a tenant comparison after
    // it), or a gate / resolver handed it — then the callee's bare-id read cannot reach another tenant's row.
    const closureCode = closureOf(f, fn.name).map((x) => views(f).code.slice(x.start, x.end)).join("\n")
    const closureIds = closureOf(f, fn.name).map((x) => x.body).join("\n")
    const preVerified = (arg: string): boolean => {
      const esc = arg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      for (const m of closureCode.matchAll(new RegExp(`\\.(?:eq|in|match)\\(\\s*["'\`][^"'\`]*["'\`]\\s*,\\s*${esc}\\b`, "g"))) {
        const around = closureCode.slice(Math.max(0, m.index! - 400), m.index! + 600)
        if (TENANT_PREDICATE.test(around) || TENANT_POSTCHECK.test(closureCode.slice(m.index!, m.index! + 1200))) return true
      }
      // any call handed the id whose result is compared to a tenant within the next few lines (offerBrokerageId(id) !== tenant)
      for (const m of closureIds.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
        const { args, close } = parseArgs(closureIds, m.index! + m[0].length - 1)
        if (!args.some((a) => new RegExp(`^${esc}$`).test(a))) continue
        if (TENANT_POSTCHECK.test(closureCode.slice(close, close + 300))) return true
      }
      for (const m of closureIds.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
        const b = imps.get(m[1])
        const isGate = (b && gateModules.has(b.file) && (gateNames.has(b.name) || resolverNames.has(b.name))) || (b && HOP_GATE_NAME.test(b.name) && decidesSeat(b.file, b.name)) || (fns.has(m[1]) && HOP_GATE_NAME.test(m[1]))
        if (!isGate) continue
        const { args } = parseArgs(closureIds, m.index! + m[0].length - 1)
        if (args.some((a) => new RegExp(`\\b${esc}\\b`).test(a))) return true
      }
      return false
    }
    for (const cf of closureOf(f, fn.name)) {
      const fx = factsOf(f, cf, new Set(spOf(f).get(cf.name) ?? []))
      const svcHere = new Set<string>(spOf(f).get(cf.name) ?? [])
      for (const m of cf.body.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:await\s+)?createServiceClient\s*\(/g)) svcHere.add(m[1])
      for (const c of fx.calls) {
        const b = imps.get(c.local)!
        if (gateNames.has(b.name) && gateModules.has(b.file)) continue
        if (!fnsOf(b.file).has(b.name)) continue
        const calleeFn = fnsOf(b.file).get(b.name)!
        // A GATE ONE HOP AWAY: a gate-NAMED imported function outside the gate modules whose own closure decides on a
        // role / reach (readsRole) — e.g. a lib/kernel `authorize…` helper. Positioned like any gate; published apart.
        if (HOP_GATE_NAME.test(b.name) && decidesSeat(b.file, b.name)) {
          const pos0 = cf === fn ? c.at : (() => { const mm = new RegExp(`\\b${cf.name.replace(/\$/g, "\\$")}\\s*\\(`).exec(fn.body); return mm ? mm.index : Infinity })()
          hopGatePos = Math.min(hopGatePos, pos0)
          hopGateWhat = hopGateWhat ?? `${b.name} (${b.file}:${calleeFn.line})`
          const ga = aggOf(b.file, b.name)
          if (ga.session.length && !session.some((x) => x.startsWith("hop"))) session.push(`hop ${c.local} → ${b.file}: ${ga.session[0]}`)
          if (!session.length) session.push(`hop gate ${b.name}`)
          continue
        }
        // a callee handed the service client by position
        const extra = new Set<string>()
        c.args.forEach((arg, i) => { if ((svcHere.has(arg) || /^(?:\(\s*)?createServiceClient\s*\(\s*\)/.test(arg) || /^[\w$]+\.(?:svc|service|serviceClient)$/.test(arg)) && calleeFn.params[i]) extra.add(calleeFn.params[i]) })
        const ca = aggOf(b.file, b.name, extra)
        const pos = cf === fn ? c.at : (() => { const mm = new RegExp(`\\b${cf.name.replace(/\$/g, "\\$")}\\s*\\(`).exec(fn.body); return mm ? mm.index : Infinity })()
        // a session read inside ANOTHER "use server" action is that action's own refusal, not this caller's session
        if (ca.session.length && !session.some((s) => s.startsWith("hop")) && !hasUseServerDirective(views(b.file).stripped)) session.push(`hop ${c.local} → ${b.file}: ${ca.session[0]}`)
        if (ca.sinks.length) {
          anyHopSink = true
          const calleeGated = ca.firstGate <= ca.firstSink
          if (calleeGated) oneHopGate = oneHopGate ?? `${b.name} (${b.file}:${calleeFn.line}) — ${ca.gates[0] ?? "inline role check"}`
          else hopSinkOnlyGated = false
          for (const s of ca.sinks) sinks.push({ ...s, via: `${c.local}()` + (calleeGated ? " [callee gated]" : "") })
          if (!calleeGated) firstSink = Math.min(firstSink, pos)
        }
        // (f): a service READ in the callee by a caller-supplied id, no tenant predicate, no tenant post-check
        const idArgs = c.args.map((arg, i) => ({ arg, i })).filter(({ arg }) => {
          const root = arg.split(/[.?!]/)[0]
          return params.has(root) && !/brokerage|tenant/i.test(arg) && !preVerified(arg)
        })
        if (idArgs.length) {
          for (const { arg, i } of idArgs) {
            const pn = calleeFn.params[i]
            if (!pn) continue
            const pnames = pn.startsWith("{") ? pn.slice(1, -1).split(",") : [pn]
            for (const r of ca.reads) {
              const hits = r.read.argIds.some((x) => pnames.includes(x.split(".")[0]) || pnames.some((p) => x === `${pn}.${p}`))
              if (!hits) continue
              if (TENANT_PREDICATE.test(r.read.chain)) continue
              const rest = r.fn.body.slice(r.read.at)
              if (TENANT_POSTCHECK.test(rest)) continue
              fShapes.push({ callee: `${b.name}`, file: b.file, line: lineAt(b.file, r.fn.start + r.read.at), table: r.read.table, arg })
            }
          }
        }
      }
    }
    // a derived gate call counts as a session read too (each gate reads the caller)
    const gateCall = a.gates.find((g) => !/^[^:]+: [A-Z][A-Z0-9_]*$/.test(g))
    if (!session.length && gateCall) session.push(`gate ${gateCall}`)
    const hasSink = sinks.some((s) => !s.via || !s.via.endsWith("[callee gated]"))
    const gated = firstGate !== Infinity && firstGate <= firstSink
    const hopGated = !gated && hopGatePos !== Infinity && hopGatePos <= firstSink
    if (hopGated) oneHopGate = `gate one hop away: ${hopGateWhat}`
    const gateAfterSink = firstGate !== Infinity && firstGate > firstSink
    let bucket: Bucket
    if (!session.length) bucket = "no-session"
    else if (gated) bucket = "gated"
    else if (hopGated && hasSink) bucket = "gated-one-hop"
    else if (!hasSink && anyHopSink && hopSinkOnlyGated && sinks.every((s) => s.via)) bucket = "gated-one-hop"
    else if (hasSink) bucket = "finding"
    else if (a.cookieWrites > 0) bucket = "cookie-only"
    else bucket = "session-no-sink"
    const seen = new Set<string>()
    const dedupF = fShapes.filter((x) => { const k = `${x.file}:${x.line}`; if (seen.has(k)) return false; seen.add(k); return true })
    void fns
    return {
      key: `${f}::${fn.name}`, file: f, exportName: fn.name, line: fn.line, kind, session, gates: a.gates, inlineRoleCheck: a.inline,
      gateAfterSink, sinks, cookieWrites: a.cookieWrites, bucket, fShapes: session.length ? dedupF : [], oneHopGate,
    }
  }

  // ── DENOMINATOR ──
  const verdicts: Verdict[] = []
  const noBodyExports: string[] = []
  let useServerFiles = 0, routeFiles = 0, routeHandlersAll = 0
  for (const f of [...set.files].sort()) {
    if (!/^(app|lib)\//.test(f) || !/\.tsx?$/.test(f) || f.endsWith(".d.ts")) continue
    const v = views(f)
    if (hasUseServerDirective(v.stripped)) {
      useServerFiles++
      const fns = fnsOf(f)
      const exported = new Set<string>()
      for (const m of v.ids.matchAll(/(^|\n)[ \t]*export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*([A-Za-z_$][\w$]*)|(?:const|let)\s+([A-Za-z_$][\w$]*))/g)) exported.add(m[2] ?? m[3])
      for (const name of [...exported].sort()) {
        const fn = fns.get(name)
        if (!fn || !fn.exported) { noBodyExports.push(`${f}::${name}`); continue }
        verdicts.push(judge(f, fn, "action"))
      }
      continue
    }
    if (/^app\/api\/.+\/route\.tsx?$/.test(f)) {
      if (/^app\/api\/(cron|webhooks)\//.test(f)) continue
      routeFiles++
      const fns = fnsOf(f)
      for (const m of v.ids.matchAll(/(^|\n)[ \t]*export\s+(?:async\s+)?(?:function\s+|const\s+)([A-Z]+)\b/g)) {
        if (!HTTP_METHODS.has(m[2])) continue
        routeHandlersAll++
        const fn = fns.get(m[2])
        if (!fn) { noBodyExports.push(`${f}::${m[2]}`); continue }
        const verdict = judge(f, fn, "route")
        if (verdict.bucket === "no-session") continue // a sessionless handler is the sessionless census's
        if (NON_SESSION_CREDENTIAL.test(v.code) && !verdict.session.some((s) => !s.startsWith("hop"))) continue
        verdicts.push(verdict)
      }
    }
  }
  return { useServerFiles, routeFiles, routeHandlersAll, noBodyExports, verdicts, gates, roleSets, rejected, resolvers }
}

// ─── Reporting ───────────────────────────────────────────────────────────────────
let pass = 0, fail = 0
const failures: string[] = []
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`) }
  else { fail++; failures.push(label); console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`) }
}
const RANK_ORDER: SinkRank[] = ["a", "b", "c", "d", "e"]
const topRank = (v: Verdict): SinkRank => RANK_ORDER.find((r) => v.sinks.some((s) => s.rank === r && !(s.via ?? "").endsWith("[callee gated]")))!
const firstSinkOf = (v: Verdict, r: SinkRank) => v.sinks.find((s) => s.rank === r && !(s.via ?? "").endsWith("[callee gated]"))!

if (process.argv.includes("--self-test-only")) { /* fallthrough: controls run below either way */ }

// ═════════════════════════════════════════════════════════════════════════════════
console.log("\n═══ 1. POSITIVE CONTROLS — the finder still recognises the defect it was written for ═══")
{
  const fixture = (files: Record<string, string>): SourceSet => ({ files: Object.keys(files), read: (f) => files[f] })
  // A minimal gate module, shaped like lib/auth/contact-access.ts and lib/transactions/role-guard.ts.
  const GATE_LIB: Record<string, string> = {
    "lib/auth/resolve-user-role.ts": `import "server-only"\nexport const TENANT_ADMIN_USER_TYPES = new Set(["broker", "broker_admin", "broker_owner", "team_lead", "admin", "compliance_officer"])\n`,
    "lib/auth/contact-access.ts": `import "server-only"\nimport { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"\nexport async function assertCanActOnContact(contactId: string) {\n  const ctx = await getAgentContext()\n  if (!TENANT_ADMIN_USER_TYPES.has(ctx.userType) && ctx.agentId !== contactId) return { ok: false }\n  return { ok: true }\n}\nexport async function resolveContactTenant() {\n  const ctx = await getAgentContext()\n  return ctx.brokerageId\n}\n`,
    "lib/transactions/role-guard.ts": `import "server-only"\nexport async function requireDealDesk(dealId: string) {\n  const ctx = await getAgentContext()\n  if (ctx.userType !== "broker_owner") return { ok: false }\n  return { ok: true }\n}\n`,
    "lib/supabase/service.ts": `export function createServiceClient() { return null as any }\n`,
  }
  const run = (files: Record<string, string>) => runCensus(fixture({ ...GATE_LIB, ...files }))
  const verdict = (r: CensusResult, key: string) => r.verdicts.find((v) => v.key === key)

  // P1 — R2B-06 (pre-fix lead import): session + getAgentContext().brokerageId only → service capture that flips tcpa_consent + spends AI.
  const R2B06 = `"use server"\nimport { createClient } from "@/lib/supabase/server"\nimport { createServiceClient } from "@/lib/supabase/service"\nimport { getAgentContext } from "@/lib/identity/get-agent-context"\nexport async function runImport(params: { importId: string; rows: any[] }) {\n  const supabase = await createClient()\n  const { data: { user } } = await supabase.auth.getUser()\n  if (!user) throw new Error("Unauthorized")\n  const { brokerageId } = await getAgentContext()\n  if (!brokerageId) throw new Error("No tenant")\n  const svc = createServiceClient()\n  for (const row of params.rows) {\n    await svc.from("contacts").upsert({ brokerage_id: brokerageId, email: row.email, tcpa_consent: true })\n  }\n  await generateAIResponse({ prompt: "dedupe" })\n  return { ok: true }\n}\n`
  const p1 = run({ "app/actions/lead-import/import-actions.ts": R2B06 })
  const v1 = verdict(p1, "app/actions/lead-import/import-actions.ts::runImport")
  ok("P1 R2B-06 specimen (session + tenant only → service upsert flipping tcpa_consent + model spend) IS a finding, rank (a)",
    v1?.bucket === "finding" && topRank(v1) === "a" && v1.sinks.some((s) => s.rank === "e"), JSON.stringify(v1 && { b: v1.bucket, s: v1.sinks }))

  // P2 — R2E-08 (seller CMA): session + users.brokerage_id only → lib function on the SERVICE client reads/writes by caller id, no tenant predicate.
  const PRICING = `import "server-only"\nimport { createServiceClient } from "@/lib/supabase/service"\nexport async function generatePricePrediction(listingId: string, brokerageId: string, actorUserId: string) {\n  const supabase = createServiceClient()\n  const { data: listing } = await supabase\n    .from("listings")\n    .select("*")\n    .eq("id", listingId)\n    .single()\n  const out = await generateAIResponse({ prompt: String(listing) })\n  await supabase.from("price_predictions").insert({ listing_id: listingId, brokerage_id: brokerageId, value: out })\n  return { success: true }\n}\n`
  const R2E08 = `"use server"\nimport { createClient } from "@/lib/supabase/server"\nimport { generatePricePrediction } from "@/lib/pricing/predictive-pricing"\nexport async function triggerPricePrediction(listingId: string) {\n  const supabase = await createClient()\n  const { data: user } = await supabase.auth.getUser()\n  if (!user.user) return { success: false }\n  const { data: profile } = await supabase.from("users").select("brokerage_id").eq("id", user.user.id).single()\n  if (!profile?.brokerage_id) return { success: false }\n  return generatePricePrediction(listingId, profile.brokerage_id, user.user.id)\n}\n`
  const p2 = run({ "app/actions/seller-cma.ts": R2E08, "lib/pricing/predictive-pricing.ts": PRICING })
  const v2 = verdict(p2, "app/actions/seller-cma.ts::triggerPricePrediction")
  ok("P2 R2E-08 specimen (session + users.brokerage_id → service lib writes + model spend one hop) IS a finding",
    v2?.bucket === "finding" && v2.sinks.some((s) => s.rank === "c" && s.via) && v2.sinks.some((s) => s.rank === "e"), JSON.stringify(v2 && { b: v2.bucket, s: v2.sinks }))
  ok("P2f …and its caller-supplied listingId read on the service client with no tenant predicate IS an (f), at the lib function's line",
    !!v2 && v2.fShapes.length === 1 && v2.fShapes[0].file === "lib/pricing/predictive-pricing.ts" && v2.fShapes[0].line === 5 && v2.fShapes[0].table === "listings",
    JSON.stringify(v2?.fShapes))
  const PRICING_PINNED = PRICING.replace(`.eq("id", listingId)\n`, `.eq("id", listingId)\n    .eq("brokerage_id", brokerageId)\n`)
  const p2b = run({ "app/actions/seller-cma.ts": R2E08, "lib/pricing/predictive-pricing.ts": PRICING_PINNED })
  ok("P2f-negative the SAME read pinned with .eq(\"brokerage_id\", brokerageId) is NOT an (f)", verdict(p2b, "app/actions/seller-cma.ts::triggerPricePrediction")?.fShapes.length === 0)

  // P3 — R2B-01 (pre-fix contacts): session + tenant only → kernel write pinned to tenant, one hop.
  const KERNEL = `import "server-only"\nimport { createServiceClient } from "@/lib/supabase/service"\nexport async function updateContactRecord(brokerageId: string, contactId: string, patch: any) {\n  const svc = createServiceClient()\n  const { data, error } = await svc.from("contacts").update(patch).eq("id", contactId).eq("brokerage_id", brokerageId).select("id")\n  return { data, error }\n}\n`
  const R2B01 = `"use server"\nimport { getAgentContext } from "@/lib/identity/get-agent-context"\nimport { updateContactRecord } from "@/lib/kernel/contacts"\nexport async function updateContact(contactId: string, patch: any) {\n  const ctx = await getAgentContext()\n  if (!ctx.brokerageId) return { success: false }\n  return updateContactRecord(ctx.brokerageId, contactId, patch)\n}\n`
  const p3 = run({ "app/actions/contacts.ts": R2B01, "lib/kernel/contacts.ts": KERNEL })
  const v3 = verdict(p3, "app/actions/contacts.ts::updateContact")
  ok("P3 R2B-01 specimen (session + tenant only → kernel service update one hop, tenant-pinned) IS a finding, rank (c), and NOT an (f)",
    v3?.bucket === "finding" && topRank(v3) === "c" && v3.fShapes.length === 0, JSON.stringify(v3 && { b: v3.bucket, s: v3.sinks, f: v3.fShapes }))

  // P4 — R2A-01 (pre-fix CDA send): session only → request-supplied recipient on a money document.
  const R2A01 = `"use server"\nimport { requireAuth } from "@/lib/kernel/api-auth"\nimport { dispatchEmail } from "@/lib/providers/dispatch"\nexport async function sendCdaToTitleAction(input: { cdaId: string; titleEmail: string; html: string }) {\n  const auth = await requireAuth()\n  if (!auth.brokerageId) return { ok: false }\n  return dispatchEmail({ to: input.titleEmail, subject: "Commission Disbursement Authorization", html: input.html })\n}\n`
  const API_AUTH = `import "server-only"\nimport { createClient } from "@/lib/supabase/server"\nexport async function requireAuth() { const s = await createClient(); const { data } = await s.auth.getUser(); return { userId: data.user?.id, brokerageId: "b" } }\n`
  const p4 = run({ "app/actions/cda-portal.ts": R2A01, "lib/kernel/api-auth.ts": API_AUTH })
  const v4 = verdict(p4, "app/actions/cda-portal.ts::sendCdaToTitleAction")
  ok("P4 R2A-01 specimen (requireAuth only — a session reader ONE HOP away — → dispatchEmail of a CDA) IS a finding, rank (b)",
    v4?.bucket === "finding" && topRank(v4) === "b" && v4.session.some((s) => s.startsWith("hop")), JSON.stringify(v4 && { b: v4.bucket, s: v4.sinks, sess: v4.session }))

  // P5 — the gate commented out is still a finding (stripped source).
  const GATED = (gateLine: string) => `"use server"\nimport { getAgentContext } from "@/lib/identity/get-agent-context"\nimport { assertCanActOnContact } from "@/lib/auth/contact-access"\nimport { updateContactRecord } from "@/lib/kernel/contacts"\nexport async function updateContact(contactId: string, patch: any) {\n  const ctx = await getAgentContext()\n${gateLine}\n  return updateContactRecord(ctx.brokerageId, contactId, patch)\n}\n`
  const p5 = run({ "app/actions/contacts.ts": GATED(`  // const gate = await assertCanActOnContact(contactId); if (!gate.ok) return gate`), "lib/kernel/contacts.ts": KERNEL })
  ok("P5 a specimen whose gate is COMMENTED OUT is still a finding", verdict(p5, "app/actions/contacts.ts::updateContact")?.bucket === "finding")
  const p6 = run({ "app/actions/contacts.ts": GATED(`  /* TOMBSTONE (wave 159): the assertCanActOnContact(contactId) call that stood here moved to\n     lib/kernel/contacts.ts:12 — survivor named per CLAUDE.md §1 */`), "lib/kernel/contacts.ts": KERNEL })
  ok("P6 a specimen whose gate is a TOMBSTONE comment naming its survivor is still a finding", verdict(p6, "app/actions/contacts.ts::updateContact")?.bucket === "finding")
  const p7 = run({ "app/actions/contacts.ts": GATED(`  const gate = await assertCanActOnContact(contactId)\n  if (!gate.ok) return { success: false }`), "lib/kernel/contacts.ts": KERNEL })
  const v7 = verdict(p7, "app/actions/contacts.ts::updateContact")
  ok("P7 the CORRECTLY gated specimen (assertCanActOnContact before the write) is NOT a finding", v7?.bucket === "gated", JSON.stringify(v7 && { b: v7.bucket, g: v7.gates }))
  const p8 = run({ "app/actions/contacts.ts": GATED(`  if (!ctx.brokerageId) throw new Error("assertCanActOnContact(contactId) refused: requireDealDesk")`), "lib/kernel/contacts.ts": KERNEL })
  ok("P8 a STRING LITERAL containing a gate's name is not a gate (blankStrings) — still a finding", verdict(p8, "app/actions/contacts.ts::updateContact")?.bucket === "finding")
  const p9 = run({ "app/actions/contacts.ts": GATED(`  const tenant = await resolveContactTenant()\n  if (!tenant) return { success: false }`).replace(`import { assertCanActOnContact }`, `import { resolveContactTenant }`), "lib/kernel/contacts.ts": KERNEL })
  ok("P9 a lib/auth helper that only RETURNS the tenant (no role read) is not a gate — still a finding", verdict(p9, "app/actions/contacts.ts::updateContact")?.bucket === "finding")
  const p10 = run({ "app/actions/contacts.ts": GATED(`  const ok = await updateContactRecord(ctx.brokerageId, contactId, patch)\n  await assertCanActOnContact(contactId)\n  return ok`), "lib/kernel/contacts.ts": KERNEL })
  const v10 = verdict(p10, "app/actions/contacts.ts::updateContact")
  ok("P10 a gate AFTER the sink does not gate it — a finding, flagged gate-after-sink", v10?.bucket === "finding" && v10.gateAfterSink)
  const p11 = run({ "app/actions/contacts.ts": GATED(`  if (!TENANT_ADMIN_USER_TYPES.has(ctx.userType)) return { success: false }`).replace(`import { assertCanActOnContact } from "@/lib/auth/contact-access"`, `import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"`), "lib/kernel/contacts.ts": KERNEL })
  ok("P11 an inline comparison against a ROLE SET imported from lib/auth counts as a gate", verdict(p11, "app/actions/contacts.ts::updateContact")?.bucket === "gated")
  const p12 = run({ "app/actions/contacts.ts": `"use server"\nimport { createClient } from "@/lib/supabase/server"\nexport async function renameContact(id: string, name: string) {\n  const s = await createClient()\n  const { data: { user } } = await s.auth.getUser()\n  if (!user) return null\n  return s.from("contacts").update({ name }).eq("id", id)\n}\n` })
  ok("P12 a COOKIE-client-only write (RLS judges it) is NOT a finding — it lands in the cookie-only bucket", verdict(p12, "app/actions/contacts.ts::renameContact")?.bucket === "cookie-only")
  const p13 = run({ "app/actions/contacts.ts": GATED(`  const gate = await requireDealDesk(contactId)\n  if (!gate.ok) return gate`).replace(`import { assertCanActOnContact } from "@/lib/auth/contact-access"`, `import { requireDealDesk } from "@/lib/transactions/role-guard"`), "lib/kernel/contacts.ts": KERNEL })
  ok("P13 a gate reached through a same-file helper is a gate (closure)", verdict(run({ "app/actions/contacts.ts": `"use server"\nimport { getAgentContext } from "@/lib/identity/get-agent-context"\nimport { assertCanActOnContact } from "@/lib/auth/contact-access"\nimport { createServiceClient } from "@/lib/supabase/service"\nasync function gate(id: string) { const g = await assertCanActOnContact(id); if (!g.ok) throw new Error("no") }\nexport async function del(id: string) {\n  const ctx = await getAgentContext()\n  await gate(id)\n  const svc = createServiceClient()\n  return svc.from("contacts").delete().eq("id", id)\n}\n` }), "app/actions/contacts.ts::del")?.bucket === "gated" && verdict(p13, "app/actions/contacts.ts::updateContact")?.bucket === "gated")
  const p14 = run({ "app/actions/x.ts": `"use server"\nexport async function ping(id: string) { return { id } }\n` })
  ok("P14 an export with no session read lands in the no-session bucket (never silently gated)", verdict(p14, "app/actions/x.ts::ping")?.bucket === "no-session")
  const p15 = run({ "app/actions/x.ts": `// "use server" — removed in lane 86E\nexport async function ping(id: string) { return { id } }\n` })
  ok("P15 a \"use server\" that survives only in a comment is not a directive — the export is outside the denominator", p15.verdicts.length === 0 && p15.useServerFiles === 0)
  // P16 / P17 (lane 159F6) — the staff-seat floor's getter is a gate BY THE RULE (name claims the seat class AND the closure
  // decides on a role); a get-Staff-named reader that decides nothing is not.
  const FLOOR = `import "server-only"\nimport { getAgentContext } from "@/lib/identity/get-agent-context"\nimport { isCrmContactStaff } from "@/lib/auth/crm-contact-staff"\nexport async function getStaffAgentContext() {\n  const ctx = await getAgentContext()\n  if (!isCrmContactStaff(ctx.userType)) return { ...ctx, isAuthenticated: false, brokerageId: null }\n  return ctx\n}\nexport async function getStaffDirectory() {\n  const ctx = await getAgentContext()\n  return [ctx.userId]\n}\n`
  const FLOOR_DOOR = (call: string) => `"use server"\nimport { ${call} } from "@/lib/auth/require-caller"\nimport { createServiceClient } from "@/lib/supabase/service"\nexport async function noteContact(id: string) {\n  const ctx = await ${call}()\n  if (!ctx.brokerageId) return { ok: false }\n  return createServiceClient().from("contact_notes").insert({ contact_id: id, brokerage_id: ctx.brokerageId })\n}\n`
  const p16 = run({ "lib/auth/require-caller.ts": FLOOR, "lib/auth/crm-contact-staff.ts": `export function isCrmContactStaff(t: string) { return t === "agent" }\n`, "app/actions/notes.ts": FLOOR_DOOR("getStaffAgentContext") })
  ok("P16 getStaffAgentContext (get-Staff-named AND its closure decides on a role) is DERIVED as a gate, and a door that calls it before the service write is gated",
    p16.gates.some((g) => g.name === "getStaffAgentContext") && verdict(p16, "app/actions/notes.ts::noteContact")?.bucket === "gated", JSON.stringify(verdict(p16, "app/actions/notes.ts::noteContact")?.bucket))
  const p17 = run({ "lib/auth/require-caller.ts": FLOOR, "lib/auth/crm-contact-staff.ts": `export function isCrmContactStaff(t: string) { return t === "agent" }\n`, "app/actions/notes.ts": FLOOR_DOOR("getStaffDirectory") })
  ok("P17 a get-Staff-named export whose closure decides on NO role (getStaffDirectory) is REJECTED, and a door behind it is still a finding",
    p17.rejected.some((g) => g.name === "getStaffDirectory") && !p17.gates.some((g) => g.name === "getStaffDirectory") && verdict(p17, "app/actions/notes.ts::noteContact")?.bucket === "finding")
}

// ═════════════════════════════════════════════════════════════════════════════════
const TREE: SourceSet = {
  files: [...walkTs("app"), ...walkTs("lib")].map((f) => normalize(f)).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts")),
  read: (f) => readFileSync(f, "utf8"),
}
const r = runCensus(TREE)

console.log("\n═══ 2. THE DERIVED GATE LIST — exported, gate-named, and its own closure reads a role / roster / reach ═══")
for (const g of r.gates) console.log(`    ${g.name}  ${g.file}:${g.line}`)
console.log(`  RESOLVERS (not gate-named; a seat/reach decision by name and closure — counted as gates): ${r.resolvers.map((g) => `${g.name} ${g.file}:${g.line}`).join(" · ")}`)
console.log(`  gate-NAMED but rejected (closure decides on no role — session/tenant readers): ${r.rejected.map((g) => `${g.name} ${g.file}:${g.line}`).join(" · ")}`)
console.log(`  role sets (inline .has()/.includes() on these counts as a gate): ${r.roleSets.map((s) => `${s.name} ${s.file}:${s.line}`).join(" · ")}`)
{
  const names = new Set(r.gates.map((g) => g.name))
  const wave = ["authorizeContactEdit", "assertCanActOnContact", "requireDealDesk", "assertOverseesAgentWork", "requireLenderVendorActor"]
  ok(`the derived gate list is non-empty (${r.gates.length}) and contains the five gates the wave built (${wave.join(", ")})`,
    r.gates.length > 0 && wave.every((w) => names.has(w)), wave.filter((w) => !names.has(w)).join(", "))
  const notGates = ["getAgentContext", "resolveWriteContext", "requireAuth", "requireCaller", "requireCallerWithAgent", "requireUserRowContext"]
  ok(`id-only session readers are NOT in the derived list (${notGates.join(", ")})`, notGates.every((n) => !names.has(n)), notGates.filter((n) => names.has(n)).join(", "))
}

console.log("\n═══ 3. THE CENSUS ═══")
const actions = r.verdicts.filter((v) => v.kind === "action")
const routes = r.verdicts.filter((v) => v.kind === "route")
const count = (b: Bucket, vs = r.verdicts) => vs.filter((v) => v.bucket === b).length
console.log(`  DENOMINATOR: ${r.verdicts.length} = ${actions.length} exported functions of ${r.useServerFiles} "use server" files (app/ + lib/) + ${routes.length} session-reading handlers of ${r.routeFiles} app/api route files (of ${r.routeHandlersAll} method handlers outside cron/webhooks)`)
console.log(`  NOT JUDGED (no parseable body — a wrapper or a re-export): ${r.noBodyExports.length}`)
console.log(`  BUCKETS: no-session ${count("no-session")} · seat-gated ${count("gated")} · gate one hop away (a reach-named callee that decides, or the sink's own callee gates) ${count("gated-one-hop")} · session, no sink ${count("session-no-sink")} · cookie-client only (RLS judges) ${count("cookie-only")} · FINDINGS ${count("finding")}`)
const findings = r.verdicts.filter((v) => v.bucket === "finding")
const byRank = Object.fromEntries(RANK_ORDER.map((k) => [k, findings.filter((v) => topRank(v) === k).length]))
console.log(`  FINDINGS BY TOP SINK RANK: (a) consent ${byRank.a} · (b) money/legal ${byRank.b} · (c) service write ${byRank.c} · (d) outbound ${byRank.d} · (e) spend ${byRank.e}  (gate after sink: ${findings.filter((v) => v.gateAfterSink).length})`)
const gatedInlineOnly = r.verdicts.filter((v) => v.bucket === "gated" && v.gates.length === 0 && v.inlineRoleCheck).length
console.log(`  seat-gated by an INLINE literal role check only (hand-rolled; a blind-spot class): ${gatedInlineOnly}`)
const fList = r.verdicts.flatMap((v) => v.fShapes.map((x) => ({ v, x })))
console.log(`  (f) CROSS-TENANT BARE-ID SERVICE READS one hop away: ${fList.length} reads under ${new Set(fList.map((y) => y.v.key)).size} exports`)

// ── ledger ──
type Ruling = { status: "OPEN"; rank: string; lane: string; note?: string } | { status: "ADJUDICATED"; evidence: string }
interface LedgerFile { findings: Record<string, Ruling>; f: Record<string, Ruling>; sample?: { seed: number; findings: Record<string, string>; nonFindings: Record<string, string> } }
const LEDGER_PATH = "scripts/seat-gate-census-ledger.json"
const ledger: LedgerFile = existsSync(LEDGER_PATH) ? JSON.parse(readFileSync(LEDGER_PATH, "utf8")) : { findings: {}, f: {} }
const fKey = (v: Verdict, x: FShape) => `${v.key}::f::${x.file}:${x.callee}:${x.table}`
if (process.argv.includes("--emit-skeleton")) {
  // bootstrap helper: prints every current finding with its rank (never writes a file — redirect it yourself)
  const sk: LedgerFile = { findings: {}, f: {} }
  for (const v of findings) sk.findings[v.key] = ledger.findings[v.key] ?? { status: "OPEN", rank: topRank(v), lane: "?" }
  for (const { v, x } of fList) sk.f[fKey(v, x)] = ledger.f[fKey(v, x)] ?? { status: "OPEN", rank: "f", lane: "?" }
  console.log("SKELETON-BEGIN\n" + JSON.stringify(sk, null, 1) + "\nSKELETON-END")
}
if (process.argv.includes("--dump")) {
  for (const v of r.verdicts) console.log(`DUMP\t${v.bucket}\t${v.key}\t${v.line}\t${v.bucket === "finding" ? topRank(v) : ""}\t${v.sinks.map((s) => `${s.rank}:${s.what}@${s.file}:${s.line}${s.via ? ` via ${s.via}` : ""}`).join(" | ")}\t${v.gates.join(",")}${v.inlineRoleCheck ? " +inline" : ""}\t${v.session.slice(0, 2).join(",")}\t${v.fShapes.map((x) => `${x.callee}@${x.file}:${x.line}(${x.table},${x.arg})`).join(" | ")}`)
}

console.log("\n  OPEN findings (rank · export · first sink · suggested lane):")
for (const k of RANK_ORDER) for (const v of findings.filter((y) => topRank(y) === k)) {
  const rule = ledger.findings[v.key]
  const s = firstSinkOf(v, k)
  const tag = !rule ? "✗ NEW" : rule.status === "OPEN" ? `· OPEN (${rule.lane})` : "· adjudicated"
  if (rule?.status === "ADJUDICATED") continue
  console.log(`    ${tag} (${k}) ${v.file}:${v.line} ${v.exportName} — ${s.what} @ ${s.file}:${s.line}${s.via ? ` via ${s.via}` : ""}`)
}
console.log("\n  (f) reads (export → lib read):")
for (const { v, x } of fList) {
  const rule = ledger.f[fKey(v, x)]
  if (rule?.status === "ADJUDICATED") continue
  console.log(`    ${!rule ? "✗ NEW" : `· OPEN (${(rule as any).lane})`} ${v.file}:${v.line} ${v.exportName}(${x.arg}) → ${x.callee} ${x.file}:${x.line} from("${x.table}")`)
}

ok("the census sees SOMETHING — \"use server\" files, exports, routes, and at least one finding (zero would mean the finder is blind)",
  r.useServerFiles > 100 && actions.length > 1000 && routes.length > 10 && findings.length > 0)
const newF = findings.filter((v) => !ledger.findings[v.key])
ok(`ZERO unledgered findings — each is FIXED, ADJUDICATED with evidence, or OPEN with rank and lane (found ${newF.length} new)`, newF.length === 0,
  newF.slice(0, 15).map((v) => v.key).join(", ") + (newF.length > 15 ? ` … +${newF.length - 15}` : ""))
const fKeys = new Set(fList.map(({ v, x }) => fKey(v, x)))
const newFf = [...fKeys].filter((k) => !ledger.f[k])
ok(`ZERO unledgered (f) reads (found ${newFf.length} new)`, newFf.length === 0, newFf.slice(0, 10).join(", "))
const fk = new Set(findings.map((v) => v.key))
const staleF = Object.keys(ledger.findings).filter((k) => !fk.has(k))
const staleFf = Object.keys(ledger.f).filter((k) => !fKeys.has(k))
ok("every ledger key is STILL a finding (a fixed one must leave the list — shrink-only, §2)", staleF.length === 0 && staleFf.length === 0,
  [...staleF, ...staleFf].slice(0, 15).join(", "))
ok("every OPEN entry names a sink rank and a suggested lane; every ADJUDICATED entry names evidence with a file:line",
  Object.values({ ...ledger.findings, ...ledger.f }).every((x) => x.status === "OPEN" ? !!x.rank && !!x.lane && x.lane !== "?" : /\S+\.tsx?:\d+/.test(x.evidence)))

// ═════════════════════════════════════════════════════════════════════════════════
console.log("\n═══ 4. LIVE CONTROLS — known members of the family, read at the head ═══")
{
  const v = r.verdicts.find((x) => x.key === "app/actions/seller-cma.ts::triggerPricePrediction")
  console.log(`  app/actions/seller-cma.ts::triggerPricePrediction → ${v ? `${v.bucket}${v.fShapes.length ? `, (f) ${v.fShapes.map((x) => `${x.file}:${x.line}`).join(", ")}` : ""}` : "absent"} (R2E-08; may be fixed by another lane — the specimen P2 above is the control that cannot move)`)
  const imp = r.verdicts.find((x) => x.key === "app/actions/lead-import/import-actions.ts::runImport")
  console.log(`  app/actions/lead-import/import-actions.ts::runImport → ${imp ? imp.bucket : "absent"} (R2B-06; specimen P1 is the fixed control)`)
}

// ═════════════════════════════════════════════════════════════════════════════════
console.log("\n═══ 5. MEASURED ERROR RATE — a seeded random sample, each item READ by hand (ledger.sample) ═══")
{
  const seed = ledger.sample?.seed ?? 159
  let s = seed >>> 0
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
  const pick = <T,>(xs: T[], n: number): T[] => { const a = [...xs]; const out: T[] = []; while (a.length && out.length < n) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out }
  const nonFindings = r.verdicts.filter((v) => v.bucket !== "finding" && v.bucket !== "no-session")
  const sf = pick(findings.map((v) => v.key).sort(), 30)
  const sn = pick(nonFindings.map((v) => v.key).sort(), 30)
  if (process.argv.includes("--sample")) { console.log("SAMPLE-F " + sf.join(" ")); console.log("SAMPLE-N " + sn.join(" ")) }
  const audit = ledger.sample
  if (!audit) console.log("  no audited sample recorded")
  else {
    const fVals = Object.values(audit.findings), nVals = Object.values(audit.nonFindings)
    const fp = fVals.filter((x) => x.startsWith("WRONG")).length, fn = nVals.filter((x) => x.startsWith("WRONG")).length
    console.log(`  findings sampled ${fVals.length}: ${fp} WRONG (false positive) · ${fVals.length - fp} right`)
    console.log(`  non-findings sampled ${nVals.length}: ${fn} WRONG (false negative — a real ungated sink the census missed) · ${nVals.length - fn} right`)
    for (const [k, x] of [...Object.entries(audit.findings), ...Object.entries(audit.nonFindings)]) if (x.startsWith("WRONG")) console.log(`    ${k}: ${x}`)
    ok("the audited sample is the size the brief asks for (30 + 30), recorded with its seed", fVals.length === 30 && nVals.length === 30)
  }
}

// ═════════════════════════════════════════════════════════════════════════════════
console.log("\n═══ 6. PUBLISHED BLIND SPOTS (beside the number) ═══")
for (const line of [
  `cross-file depth is ONE hop — a gate, sink or session read two imports away is not seen (sink: under-report; gate: over-report)`,
  `${r.noBodyExports.length} exports have no parseable body (higher-order wrappers, re-exports) and are outside the denominator`,
  `computed import() specifiers and namespace imports are not followed`,
  `a gate that RUNS but whose result is IGNORED reads as gated`,
  `a gate too WIDE for the act (R2A-01's half) is invisible — the census asks whether a seat is checked, not whether it is the right seat`,
  `middleware / page-level gates are not seen (correct direction: a "use server" export is callable without its page)`,
  `RLS as the only judge: ${count("cookie-only")} cookie-only exports are bucketed, not judged — a permissive policy (159R R-01/R-02/R-05) makes them wrong too`,
  `${gatedInlineOnly} exports are "gated" only by an INLINE literal role comparison — which may exclude one seat rather than admit a roster`,
  `service receivers are matched by binding NAME within a function (+ same-file helpers by position); a client held on an object reads as cookie`,
  `sink vocabularies (consent/money table words, dispatch and spend verbs) are spelling lists — section 5's sample measures the effect`,
  // MEASURED by the seed-1593 sample (each named in ledger.sample with its file:line) — the shapes behind its 1 false positive
  // and 3 false negatives, published rather than tuned away so the recorded rate stays a measurement of THIS scanner:
  `a service client bound as \`x ?? createServiceClient()\` (a deps/opts default) is not recognised as a service receiver (measured: 2 of 3 sampled false negatives)`,
  `model calls through gatewayChat*() and multi-channel sends through orchestrate*Send() are outside the spend / dispatch vocabularies (measured: 2 of 3 sampled false negatives)`,
  `a seat decision inside a resolver outside the gate modules (lib/forms resolvePacketActor → formLibrarySeatRefusal) is not derived as a gate (measured: the 1 sampled false positive)`,
  `a sink is attributed per callee, not per branch — a callee's write in a branch the caller's arguments never reach is still counted (seen in the sample on a RIGHT finding)`,
]) console.log(`  · ${line}`)

console.log(`\n${"═".repeat(70)}`)
console.log(`SEAT-GATE CENSUS — ${pass} passed, ${fail} failed · denominator ${r.verdicts.length} · ${findings.length} findings (${findings.filter((v) => ledger.findings[v.key]?.status === "OPEN").length} open, ${findings.filter((v) => ledger.findings[v.key]?.status === "ADJUDICATED").length} adjudicated, ${newF.length} new) · ${fList.length} (f) reads`)
if (fail > 0) {
  console.log("\nFailures:")
  for (const f of failures) console.log(`  · ${f}`)
  // exitCode, not exit(): a piped stdout is flushed asynchronously and exit() truncates it
  process.exitCode = 1
} else console.log("✅ SEAT_GATE_CENSUS_PASS — every session-only door in front of a sink is fixed, adjudicated with evidence, or OPEN with its lane.")
