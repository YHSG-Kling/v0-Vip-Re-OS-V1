#!/usr/bin/env tsx
/**
 * scripts/ai-insight-tenant-guard.ts   (tsx scripts/ai-insight-tenant-guard.ts)
 * ─────────────────────────────────────────────────────────────────────────────
 * ELEVEN WRITERS OMITTED THE TENANT, AND THE READER'S COMMENT SAID OTHERWISE.
 *
 * `app/dashboard/agent/page.tsx` carried this, next to the query it described:
 *
 *     // … RLS scopes reads to the caller's brokerage.
 *
 * RLS did not. The policy on `ai_insights` is the migration-029 tenant shape —
 *
 *     USING (brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id())
 *
 * — so an UNTENANTED row belongs to everyone. And every one of the eleven
 * `ai_insights` inserts in `app/actions/ai-predictions.ts` omitted
 * `brokerage_id`, which made every insight this system has ever written
 * untenanted: 64 rows, 64 of them NULL, measured on the live database. The read
 * then widened further with `agent_id.is.null` and carried no brokerage
 * predicate at all, so the only tenant boundary in the whole path was the one
 * that was not there.
 *
 * Executed rather than reasoned about, `set local role authenticated` with each
 * tenant's jwt claims, in a transaction that was rolled back and verified
 * (`probe_leftovers = 0`): tenant B writes an insight the OLD way (no
 * brokerage_id), tenant A runs the OLD read → **1 row, tenant B's**. Tenant A
 * runs the NEW read → **0**. The policy's WITH CHECK does hold the stamp honest
 * (tenant A stamping tenant B's brokerage is refused 42501), which is exactly
 * why omitting the stamp — not forging it — was the whole defect.
 *
 * ── WHAT THIS GUARD STANDS OVER ──────────────────────────────────────────────
 *
 *   A1  ZERO BASELINE ON THE WRITE SIDE. No `.from("ai_insights").insert(…)`
 *       anywhere in app/ or lib/ may omit a top-level `brokerage_id` key. Zero,
 *       not a ratchet — there is no acceptable first one, because a single
 *       untenanted row is readable by every tenant on the platform.
 *
 *   A2  THE WRITERS STILL EXIST. At least the eleven sites this wave stamped are
 *       still present in ai-predictions.ts. A1 goes green just as happily
 *       against a file with no writers left in it, and "we deleted the feature"
 *       is not the same result as "we fixed it".
 *
 *   A3  THE READER CARRIES A CONJUNCTIVE BROKERAGE PREDICATE. Not merely the
 *       three letters `brokerage_id` somewhere in the chain: PostgREST's `.or()`
 *       WIDENS, so a brokerage term inside the `.or()` is the defect wearing the
 *       fix's clothes. The predicate must be its own `.eq` / `.in` / `.filter`
 *       link in the chain, which is what ANDs.
 *
 *   A4  THE WIDENING SURVIVES. `agent_id.is.null` is a deliberate product
 *       decision — unattributed insights belong to the desk — and A3 is what
 *       makes it widen WITHIN a tenant. Recorded so a later "tighten it" edit is
 *       a decision somebody makes, not one that happens.
 *
 *   A5  THE READ DESTRUCTURES `error`. supabase-js RESOLVES a refused query, so
 *       `const { data }` alone reads a refusal as an empty feed — and an empty
 *       feed is precisely what this card renders on success.
 *
 * ── WAVE 21: THE SAME INVARIANT, THE OTHER THREE TABLES ──────────────────────
 *
 * This guard was EXTENDED rather than copied, because "no writer in this file
 * files a row without its tenant" is ONE invariant, and wave 20's own sweep of
 * `ai-predictions.ts` had already found the other three tables it applies to.
 * Three overlapping guards would each have to be kept in step with the same
 * scanner; one cannot drift from itself.
 *
 * The three tables fail in DIFFERENT directions, which is why they are asserted
 * together and described separately — measured on the live database, not assumed:
 *
 *   · `ai_predictions` CARRIES the escape. Its SELECT policy is
 *     `is_platform_admin() OR (brokerage_id IS NULL) OR has_brokerage_access(…)`,
 *     so an untenanted prediction is readable by EVERY tenant — the `ai_insights`
 *     exposure class exactly, on rows holding a named deal's close probability
 *     and a brokerage's negotiation band.
 *   · `ai_autopilot_plans` and `conversation_intelligence` do NOT carry it. Both
 *     are `is_platform_admin() OR has_brokerage_access(brokerage_id) OR
 *     (is_agent_role() AND agent_id = current_user_agent_id())`, and
 *     `has_brokerage_access` guards `target_brokerage_id IS NOT NULL` — so on an
 *     untenanted row THE BROKERAGE LANE IS DEAD. These rows do not leak; they are
 *     INVISIBLE to the broker and to platform admin, readable only by the one
 *     agent who wrote them. Stamping revives the lane the policy was written to
 *     provide; it takes nothing away.
 *
 *   B1  ZERO BASELINE ON ALL FOUR TABLES. Same construct, same depth-1 rule.
 *   B2  THE WRITERS STILL EXIST, per table and per file — a floor each, for the
 *       A2 reason: deleting a writer is not fixing it.
 *   B3  `getLeadPredictions` ANDs a brokerage predicate. It filtered
 *       `.eq("entity_id", leadId).in("entity_type", […])` and carried NO
 *       brokerage predicate at all, so with the escape in the policy the only
 *       boundary between one tenant's prediction and another's was a uuid.
 *   B4  ITS `entity_type` WIDENING SURVIVES. `predictLeadConversion` stamps
 *       either "lead" or "contact" depending on which class the id resolved to,
 *       so narrowing to one would hide half of what the writer writes. Recorded
 *       for the A4 reason.
 *   B5  `captureWinProbabilitySnapshot`'s dedupe read is TENANT-SCOPED and reads
 *       its `error`. The other two readers in that module are only ever reached
 *       with a SERVICE client (BYPASSRLS) — this one is not: its sole caller
 *       hands it the SESSION client, so it runs under the escape. A foreign
 *       untenanted snapshot matching on probability would report "unchanged
 *       claim" and silently suppress this tenant's frozen snapshot.
 *
 * ── WHY A SOURCE GUARD, WHEN THE DATABASE ALREADY BACK-FILLS ─────────────────
 *
 * Found by reading the live database rather than the migrations: all three
 * wave-21 tables carry a BEFORE INSERT trigger (`<table>_set_brokerage`) that
 * fills `brokerage_id` from the record the row is filed against when it is NULL.
 * That is a real net, and it is the reason these tables are not as exposed as the
 * audit assumed. It is NOT a boundary, and this guard does not stand down for it:
 *
 *   · `ai_predictions_set_brokerage` has branches for lead / contact /
 *     transaction / agent and NONE for `property` — which is exactly the row
 *     `predictWinningOffer` writes. Proven live: brokerage_id NULL, and the
 *     tenant-A read that carried no brokerage predicate returned tenant B's rows.
 *   · Every one of the three is SECURITY INVOKER, so its lookup runs under the
 *     INSERTING caller's RLS and yields NULL — silently — whenever that caller
 *     cannot read the anchor record. Also proven live.
 *   · All three fire only `IF NEW.brokerage_id IS NULL`, so an application stamp
 *     always wins and the two mechanisms never contradict each other.
 *
 * A guard that trusted the trigger would be a comment asserting a gate, which is
 * the exact defect wave 20 named. The stamp is asserted in the source.
 *
 * ── WAVE 23: THE TWO HEAVIEST TABLES, AND A READER EVERY USER SEES ───────────
 *
 * EXTENDED AGAIN rather than copied, for wave 21's reason: "no writer files a row
 * without its tenant" is ONE invariant and this file already owns its scanner.
 * `notifications` and `automation_errors` are the two heaviest escape tables in
 * W22-4's census (16 and 17 unstamped sites), and both are TENANT-CLASS — decided
 * by reading their readers, never their names.
 *
 * BOTH FAIL THE SAME WAY, AND IT IS NOT THE LEAK. Both carry the escape
 * (`brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()`), so RLS
 * admits an untenanted row to everyone. But every application reader ANDs an
 * EQUALITY predicate, and `NULL = <uuid>` is NULL, never true — so the row is
 * filtered out of the surface that owns it:
 *
 *   · `app/api/dashboard/badge-counts/route.ts` — THE UNREAD BADGE COUNT EVERY
 *     USER SEES. It resolves `brokerage_id` from the SESSION USER's `users` row
 *     and then filters `.eq("brokerage_id", …).eq("user_id", …).eq("is_read", false)`.
 *     An unstamped notification is written and never counted: the row exists, the
 *     bell stays dark.
 *   · `app/api/cron/qbr-invitations/route.ts` and
 *     `lib/transactions/stranded-offer-reaper.ts` use their reads to decide
 *     "have we already told them?", so an unstamped row ALSO FAILS TO SUPPRESS —
 *     the same QBR invitation and the same stranded-offer alert fire again.
 *   · `app/actions/workflows.ts:retryFailedWorkflow` reads `automation_errors`
 *     `.eq("brokerage_id", brokerageId)` as an OWNERSHIP CHECK and returns
 *     "Forbidden" on a miss. An untenanted automation error is therefore invisible
 *     in the automations console AND UN-RESOLVABLE THROUGH IT, forever.
 *   · `app/actions/system-health.ts:getAutomationErrors` filters the same way, and
 *     its `HEALTH_READER_ROLES` is ["superadmin","admin","broker"] — broker is a
 *     TENANT role, which is what settles the class.
 *
 * NEITHER TABLE HAS A BACK-FILL TRIGGER. Measured live: `pg_trigger` returns zero
 * non-internal triggers for both. Unlike the wave-21 tables there is no net at
 * all — the application stamp is the only mechanism.
 *
 *   C1  ZERO BASELINE ON BOTH TABLES, across app/ and lib/. Same construct, same
 *       depth-1 rule. Scoped to the production surfaces on purpose: the
 *       `scripts/*-simulator.ts` proofs carry defective inserts as STRING
 *       FIXTURES (their own negative-control patch text), and a source scan that
 *       blanked string contents could not find `.from("<table>")` at all. That is
 *       a scoping decision with a reason, not an exemption of a real writer —
 *       specificity control S3 keeps it honest.
 *   C2  THE WRITERS STILL EXIST, per file. A2's reason on both tables.
 *   C3  THE BADGE COUNT STILL NARROWS BY BROKERAGE, and its `users` read
 *       destructures `error`. That read produces the value every writer stamps;
 *       refused, it yields `brokerageId = null` and EVERY badge silently reports
 *       zero.
 *   C4  BOTH SUPPRESSION READS still AND a brokerage predicate AND destructure
 *       `error`. A refused dedupe read that arrives as "no prior row" duplicates
 *       the message — the identical outcome to the unstamped row this wave fixed,
 *       reached by the other door.
 *   C5  THE AUTOMATIONS-CONSOLE OWNERSHIP CHECK still ANDs its brokerage
 *       predicate. Dropping it would turn "Forbidden" into "any brokerage may
 *       resolve any error".
 *   C6  THE EXPLICITLY-UNTENANTED SITES ARE EXACTLY THE DEFENDED SIX.
 *       `brokerage_id: null` at depth 1 counts as a stamp for C1 — an explicit,
 *       greppable decision is not the same thing as an omission — which would
 *       otherwise make `brokerage_id: null` a way to turn C1 green without
 *       thinking. C6 pins the allow-list so a seventh cannot appear quietly.
 *   C7  NO `notifications` WRITER PUTS AN AGENT ID IN `user_id`.
 *       `notifications.user_id` is `REFERENCES users(id)`, and `agents.id` is a
 *       DISJOINT space — three sites were passing one (widget intake, agent
 *       certification, the portal learn client), so those inserts were refused
 *       23503 and the refusals were discarded. Asserted on the VALUE EXPRESSION at
 *       depth 1, which is where the id space is visible.
 *
 * ── HOW THIS PROOF IS BUILT ──────────────────────────────────────────────────
 *   · CONSTRUCTS, never spellings. The insert argument is located by a
 *     string-aware balanced-delimiter scan (template literals, nested objects
 *     and braces inside strings all appear in these call sites), and the key is
 *     required at DEPTH 1 of the object — `brokerage_id` nested inside
 *     `estimated_impact` is not a stamp, and a substring match cannot tell the
 *     difference. That case is negative-control #4.
 *   · Comments are stripped before every structural assertion. The defect this
 *     guard replaces was a COMMENT asserting a gate; prose is never evidence.
 *   · Every assertion carries a NEGATIVE CONTROL: the defect is written into the
 *     real file, THE PATCH IS VERIFIED TO HAVE APPLIED (a find-string that
 *     silently stops matching leaves the file untouched, the assertion green,
 *     and the control proving nothing), the check is required to flip RED, and
 *     the file is restored and re-verified by sha256.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from "node:fs"
import { resolve, join } from "node:path"
import { tmpdir } from "node:os"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { blankComments } from "./strip-comments"

const ROOT = process.cwd()
const RUN_NEGATIVE = !process.argv.includes("--no-negative")

const WRITERS = "app/actions/ai-predictions.ts"
const READER = "app/dashboard/agent/page.tsx"
const OUTCOMES = "lib/analytics/ai-prediction-outcomes.ts"

/** The eleven sites wave 20 stamped. The writers may grow; they may not vanish. */
const WRITER_SITE_FLOOR = 11

/**
 * Every table in this file's blast radius whose tenant policy makes an
 * unstamped row wrong — in EITHER direction. Zero baseline on all of them.
 */
const TENANT_TABLES = ["ai_insights", "ai_predictions", "ai_autopilot_plans", "conversation_intelligence"] as const

/**
 * Per-table writer floors, per file. A2's reason, applied per table: A1/B1 go
 * green just as happily against a file with no writers left in it.
 */
const WRITER_FLOORS: Array<{ file: string; table: string; floor: number }> = [
  { file: WRITERS, table: "ai_predictions", floor: 3 },
  { file: WRITERS, table: "ai_autopilot_plans", floor: 1 },
  { file: WRITERS, table: "conversation_intelligence", floor: 1 },
  { file: OUTCOMES, table: "ai_predictions", floor: 1 },
]

/**
 * This guard quotes `.from("<table>")` in its own negative-control patches, so
 * it would otherwise scan itself. Excluded by construction rather than by luck.
 */
const SELF = "scripts/ai-insight-tenant-guard.ts"

const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): boolean {
  if (ok) {
    console.log(`  ✓ ${label}`)
  } else {
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`)
    failures.push(label)
  }
  return ok
}

const raw = (p: string) => readFileSync(resolve(ROOT, p), "utf8")
const sha = (p: string) => createHash("sha256").update(raw(p)).digest("hex")

// ─────────────────────────────────────────────────────────────────────────────
// A string-aware scanner. Everything below depends on it, because these call
// sites contain template literals holding `${…}`, emoji, quotes and braces —
// a regex over the raw text cannot find the end of the insert argument.
// ─────────────────────────────────────────────────────────────────────────────

// blankComments() now comes from scripts/strip-comments.ts — see the import above.
// hand-rolled scanner replaced (finding #250): it could not see nested `${…}` templates, regex literals, or an apostrophe in JSX text, and went blind on the code it judges.

/** Index just past the string/template starting at `start`. Handles `${…}`. */
function skipString(src: string, start: number): number {
  const quote = src[start]
  let i = start + 1
  while (i < src.length) {
    const c = src[i]
    if (c === "\\") { i += 2; continue }
    if (c === quote) return i + 1
    if (quote === "`" && c === "$" && src[i + 1] === "{") {
      i = skipBalanced(src, i + 1) // the `{ … }` of the interpolation
      continue
    }
    i++
  }
  return i
}

/**
 * Index just past the delimiter pair opening at `open` (which must be one of
 * `(` `{` `[`). String-aware, so braces inside strings never move the depth.
 */
function skipBalanced(src: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" }
  const stack: string[] = [pairs[src[open]]]
  let i = open + 1
  while (i < src.length && stack.length > 0) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "(" || c === "{" || c === "[") { stack.push(pairs[c]); i++; continue }
    if (c === stack[stack.length - 1]) { stack.pop(); i++; continue }
    i++
  }
  return i
}

/**
 * The properties declared at DEPTH 1 of the object literal opening at `open`,
 * with the source text of each value.
 *
 * SHORTHAND COUNTS. `{ brokerage_id, type, title }` stamps the tenant exactly as
 * `{ brokerage_id: brokerage_id, … }` does, and requiring the colon reported
 * `app/api/widget/intake/route.ts` as unstamped when it was not — a FALSE RED,
 * which is the failure mode that gets a guard switched off. An identifier at key
 * position followed by `,` or `}` is a shorthand property; its value text is the
 * identifier itself.
 */
function topLevelProps(src: string, open: number): Array<{ key: string; value: string }> {
  const props: Array<{ key: string; value: string }> = []
  let depth = 0
  let i = open
  let atKeyPosition = false
  let pending: { key: string; from: number } | null = null
  const closePending = (end: number) => {
    if (pending) {
      props.push({ key: pending.key, value: src.slice(pending.from, end).trim() })
      pending = null
    }
  }
  while (i < src.length) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "{" || c === "(" || c === "[") {
      depth++
      if (c === "{" && depth === 1) atKeyPosition = true
      else if (depth > 1) { i = skipBalanced(src, i) ; depth--; continue }
      i++
      continue
    }
    if (c === "}" || c === ")" || c === "]") {
      depth--
      if (depth === 0) { closePending(i); return props }
      i++
      continue
    }
    if (depth === 1) {
      if (c === ",") { closePending(i); atKeyPosition = true; i++; continue }
      if (atKeyPosition && /[A-Za-z_$]/.test(c)) {
        const m = /^[A-Za-z0-9_$]+/.exec(src.slice(i))
        if (m) {
          const rest = src.slice(i + m[0].length)
          if (/^\s*:/.test(rest)) {
            const colon = i + m[0].length + rest.indexOf(":")
            pending = { key: m[0], from: colon + 1 }
          } else if (/^\s*[,}]/.test(rest)) {
            // Shorthand property — the identifier IS both key and value.
            props.push({ key: m[0], value: m[0] })
          }
          i += m[0].length
          atKeyPosition = false
          continue
        }
      }
      if (!/\s/.test(c)) atKeyPosition = false
    }
    i++
  }
  closePending(i)
  return props
}

/** The keys declared at DEPTH 1 of the object literal opening at `open`. */
function topLevelKeys(src: string, open: number): string[] {
  return topLevelProps(src, open).map((p) => p.key)
}

interface InsertSite {
  file: string
  line: number
  keys: string[]
  props: Array<{ key: string; value: string }>
  hasObjectArg: boolean
  /** True when the row object was reached through a `.map(… => ({…}))` fan-out. */
  viaRowMapper: boolean
  /**
   * Where this site's argument list opens, RECORDED ONLY — nothing above reads
   * it. The enumerate mode at the foot of this file uses it to try a second,
   * wider resolution on the sites this one could not resolve, WITHOUT re-walking
   * `.from(` → window → `.insert(` and thereby forking the scan.
   */
  openParen: number
  /** Where the resolved row object opens, RECORDED ONLY — enumerate mode again. */
  rowOpen: number | null
}

/**
 * The body of `function <name>(…)`, as a `[start, end)` span into `src`.
 *
 * THE BRACE-MATCHING TRAP: "the first `{` after the name" is wrong twice over —
 * a DESTRUCTURED PARAMETER (`function f({ a, b })`) puts a `{` before the
 * parameter list even closes, and a RETURN TYPE (`function f(): { a: number }`)
 * puts one after it. So the parameter list is skipped as a balanced group first,
 * and then the candidate `{` is disambiguated by what FOLLOWS it: if the next
 * non-space character after the balanced group is another `{`, the group just
 * skipped was the return type and the body is the next one.
 */
function functionBody(src: string, name: string): [number, number] | null {
  const decl = new RegExp(`function\\s+${name}\\s*(?=[(<])`).exec(src)
  if (!decl) return null
  let i = decl.index + decl[0].length
  // A generic parameter list, if any, before the value parameters.
  while (i < src.length && /\s/.test(src[i])) i++
  if (src[i] === "<") i = skipBalancedAngle(src, i)
  while (i < src.length && /\s/.test(src[i])) i++
  if (src[i] !== "(") return null
  i = skipBalanced(src, i) // past the parameter list, destructuring and all
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++
    if (i >= src.length) return null
    if (src[i] === "<") {
      // A type-argument list in the return type. It is skipped WHOLE, because
      // `Promise<{ captured: boolean }>` hides a brace that is not the body —
      // stepping into it returns the type object as the function body.
      i = skipBalancedAngle(src, i)
      continue
    }
    if (src[i] !== "{") {
      // A return-type annotation with no brace of its own (`: Promise<void>`),
      // or modifiers — step over one character and look again.
      if (src[i] === ";") return null
      i++
      continue
    }
    const close = skipBalanced(src, i)
    let j = close
    while (j < src.length && /\s/.test(src[j])) j++
    if (src[j] === "{") { i = j; continue } // that was the return type
    return [i, close]
  }
}

/** Index just past the `<…>` group opening at `open`. */
function skipBalancedAngle(src: string, open: number): number {
  let depth = 0
  let i = open
  while (i < src.length) {
    const c = src[i]
    if (c === "<") depth++
    else if (c === ">") { depth--; if (depth === 0) return i + 1 }
    else if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    i++
  }
  return i
}

/**
 * Every `.from("<table>") … .insert(<object>)` in a file, with the keys the
 * object declares at depth 1.
 *
 * The `.insert(` is found by walking FORWARD from the `.from(` — the two are
 * usually adjacent but are freely allowed to be split across chained lines, and
 * anchoring on "the next `{`" would land inside `.select("…")` arguments or a
 * type annotation. The scan stops at the end of the statement.
 */
function insertSites(file: string, table: string): InsertSite[] {
  const src = blankComments(raw(file))
  const sites: InsertSite[] = []
  const from = new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)`, "g")
  let m: RegExpExecArray | null
  while ((m = from.exec(src)) !== null) {
    const after = m.index + m[0].length
    // The chain that follows, bounded so a `.insert(` many statements later is
    // never mistaken for this one's — AND CUT AT THE NEXT `.from(`, because a
    // READ on this table followed by an INSERT on a DIFFERENT one otherwise gets
    // attributed here. That produced 26 phantom sites across the two wave-23
    // tables, each of them "unstamped" rows belonging to another table entirely.
    let window = src.slice(after, after + 4000)
    const nextFrom = window.search(/\.\s*from\s*\(/)
    if (nextFrom !== -1) window = window.slice(0, nextFrom)
    const ins = /^[\s\S]{0,400}?\.\s*(?:insert|upsert)\s*\(/.exec(window)
    if (!ins) continue
    const openParen = after + ins[0].length - 1
    const line = src.slice(0, m.index).split("\n").length
    const resolved = resolveRowObject(src, openParen)
    if (resolved === null) {
      sites.push({ file, line, keys: [], props: [], hasObjectArg: false, viaRowMapper: false, openParen, rowOpen: null })
      continue
    }
    const props = topLevelProps(src, resolved.open)
    // A BUILT-UP array contributes several row literals to ONE insert. The keys
    // this site is credited with are the INTERSECTION across all of them: a
    // column stamped on the seed row and forgotten on a pushed branch is not
    // stamped, and crediting the union would hide exactly that.
    let keys = props.map((p) => p.key)
    for (const extra of resolved.extraOpens) {
      const extraKeys = new Set(topLevelProps(src, extra).map((p) => p.key))
      keys = keys.filter((k) => extraKeys.has(k))
    }
    sites.push({
      file,
      line,
      keys,
      props,
      hasObjectArg: true,
      viaRowMapper: resolved.viaRowMapper,
      openParen,
      rowOpen: resolved.open,
    })
  }
  return sites
}

/**
 * The `{` that opens the ROW object of an insert whose argument list starts at
 * `openParen`.
 *
 * Three shapes reach a row object, and a fan-out insert is a real writer:
 *   1. `.insert({ … })` / `.insert([{ … }])`  — the direct object.
 *   2. `.insert(xs.map((x) => ({ … })))`      — an INLINE row mapper.
 *   3. `.insert(rows)` where `const rows = xs.map((x) => ({ … }))` earlier in
 *      the file — a NAMED row mapper.
 *
 * Shapes 2 and 3 are how ten of this tree's `notifications` writers are spelled
 * (every multi-recipient fan-out), and treating them as "argument is not an
 * object literal — cannot prove the stamp" would have made the zero baseline
 * unachievable for a correctly-stamped tree. `null` still means genuinely
 * unresolvable, which stays an offender: a stamp that cannot be seen is not a
 * stamp that can be trusted.
 *
 *   4. `.insert(rows)` where `const rows = [{ … }]` and later `rows.push({ … })`
 *      — a BUILT-UP array. Added after lib/kernel/client-welcome.ts's agent
 *      first-touch notifier, which seeds one row and pushes one of two more
 *      depending on whether the welcome actually went out. Every one of its three
 *      literals carries brokerage_id, and the scan called it unprovable because it
 *      only knew how to follow a `.map()`. That is the false-red class again: a
 *      guard that calls a correctly-stamped writer broken is the one that gets
 *      switched off.
 *
 * EVERY contributing literal is returned, not just the first, and the caller
 * intersects their key sets. Reading only the seed row would let a `.push()`
 * branch omit the tenant and still pass — the exact hole this shape opens.
 */
interface ResolvedRows { open: number; viaRowMapper: boolean; extraOpens: number[] }

/** Top-level `{` positions of the object elements of the array literal at `openBracket`. */
function arrayElementObjects(src: string, openBracket: number): number[] {
  const end = skipBalanced(src, openBracket) // one past the matching `]`
  const opens: number[] = []
  let i = openBracket + 1
  let depth = 0
  while (i < end - 1) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "{") {
      if (depth === 0) opens.push(i)
      i = skipBalanced(src, i)
      continue
    }
    if (c === "(" || c === "[") { depth++; i++; continue }
    if (c === ")" || c === "]") { depth--; i++; continue }
    i++
  }
  return opens
}

/** `{` positions of every `IDENT.push({ … })` between `lo` and `hi`. */
function pushedObjects(src: string, ident: string, lo: number, hi: number): number[] {
  const re = new RegExp(`\\b${ident}\\s*\\.\\s*push\\s*\\(`, "g")
  re.lastIndex = lo
  const opens: number[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    if (m.index >= hi) break
    let j = m.index + m[0].length
    while (j < hi && /\s/.test(src[j])) j++
    if (src[j] === "{") opens.push(j)
  }
  return opens
}

function resolveRowObject(src: string, openParen: number): ResolvedRows | null {
  const close = skipBalanced(src, openParen)
  const argText = src.slice(openParen + 1, close - 1)

  // 1 — the direct object, optionally inside an array literal.
  let i = openParen + 1
  while (i < close && /[\s[]/.test(src[i])) i++
  if (src[i] === "{") return { open: i, viaRowMapper: false, extraOpens: [] }

  // 2 — an inline `… => ({ … })` row mapper anywhere in the argument.
  const inline = findArrowObject(src, openParen + 1, close - 1)
  if (inline !== null) return { open: inline, viaRowMapper: true, extraOpens: [] }

  // 3/4 — a bare identifier argument, bound earlier to a row mapper or to an
  // array that is then pushed into.
  const ident = /^\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*$/.exec(argText)
  if (!ident) return null
  const name = ident[1]
  const decl = new RegExp(`(?:const|let|var)\\s+${name}\\s*(?::[^=]*)?=`, "g")
  let d: RegExpExecArray | null
  let best: number | null = null
  let extras: number[] = []
  let declEnd = 0
  while ((d = decl.exec(src)) !== null) {
    if (d.index >= openParen) break
    const bodyStart = d.index + d[0].length
    const bodyEnd = initializerEnd(src, bodyStart)
    const arrow = findArrowObject(src, bodyStart, bodyEnd)
    if (arrow !== null) { best = arrow; extras = []; declEnd = bodyEnd; continue }
    // Shape 4: an ARRAY literal initializer. Its elements are rows, and so is
    // every object pushed into it between the declaration and this insert.
    let k = bodyStart
    while (k < bodyEnd && /\s/.test(src[k])) k++
    if (src[k] === "[") {
      const elems = arrayElementObjects(src, k)
      if (elems.length > 0) { best = elems[0]; extras = elems.slice(1); declEnd = bodyEnd }
    }
  }
  if (best === null) return null
  extras = extras.concat(pushedObjects(src, name, declEnd, openParen))
  return { open: best, viaRowMapper: true, extraOpens: extras }
}

/**
 * The end of the initializer expression that starts at `start` (just past an
 * `=`), as an index into `src`. DEPTH-TRACKED, not line-oriented.
 *
 * The line-oriented version this replaced cut the initializer at the first
 * newline followed by `const` / `let` / `var` / `return` / `await` / `if` — which
 * is inside the mapper for any row builder with a block body, because such a body
 * opens with exactly those keywords. `lib/social/orchestrate-social-preset-
 * publish.ts` binds `const rowsToInsert = preset.target_platforms.map((platform)
 * => { const raw = … ; return { brokerage_id: …, … } })`, and the cut landed on
 * that inner `const`, three lines before the row object. The scan then reported a
 * correctly-stamped writer as unprovable.
 *
 * Depth tracking gets it right for free: everything between `.map(` and its
 * matching `)` is at depth ≥ 1, so no newline inside the mapper can end the
 * statement. A `;`, or a newline at depth 0, does.
 */
function initializerEnd(src: string, start: number): number {
  const cap = Math.min(src.length, start + 8000)
  let i = start
  let depth = 0
  while (i < cap) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "(" || c === "{" || c === "[") { depth++; i++; continue }
    if (c === ")" || c === "}" || c === "]") {
      if (depth === 0) return i // the enclosing group closed — the statement is over
      depth--; i++; continue
    }
    if (depth === 0 && c === ";") return i
    if (depth === 0 && c === "\n") return i
    i++
  }
  return cap
}

/**
 * The `{` of the first row object produced by an arrow function between `lo` and
 * `hi`, string-aware. TWO SPELLINGS, because both are real in this tree:
 *
 *   · `=> ({ … })`                 — the concise body.
 *   · `=> { … return { … } }`      — the BLOCK body, whose row object is behind a
 *                                    `return`, not behind the arrow.
 *
 * Wave 24 added the second. `lib/social/orchestrate-social-preset-publish.ts`
 * expands a preset into one `social_posts` row per platform with
 * `preset.target_platforms.map((platform) => { … return { brokerage_id: …, … } })`
 * — CORRECTLY STAMPED, and reported by the concise-body-only scan as "insert
 * argument resolves to no object literal", i.e. an offender. A guard that calls a
 * correct writer broken is the failure mode that gets a guard switched off, and
 * it is the same class as the shorthand-property false red wave 23 found.
 *
 * The block body's `{` is skipped WHOLE and the search resumes after it when no
 * `return {` is found inside, so an arrow that returns something other than an
 * object literal does not swallow the rest of the window.
 */
function findArrowObject(src: string, lo: number, hi: number): number | null {
  let i = lo
  while (i < hi) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "=" && src[i + 1] === ">") {
      let j = i + 2
      while (j < hi && /\s/.test(src[j])) j++
      if (src[j] === "(") {
        let k = j + 1
        while (k < hi && /\s/.test(src[k])) k++
        if (src[k] === "{") return k
      }
      if (src[j] === "{") {
        // A BLOCK body. Its row object is whatever a `return` hands back, so the
        // search is scoped to the block and anchored on `return {` rather than on
        // the arrow. Bounded by the block's own extent, never past it.
        const blockEnd = Math.min(skipBalanced(src, j), hi)
        const ret = findReturnObject(src, j + 1, blockEnd)
        if (ret !== null) return ret
        i = blockEnd
        continue
      }
      i = j
      continue
    }
    i++
  }
  return null
}

/**
 * The `{` of the first `return { … }` (or `return ({ … })`) between `lo` and
 * `hi`, string-aware. The parenthesised form is accepted because it is the same
 * row object with a redundant wrapper — rejecting it would make a correct writer
 * unprovable on a formatting choice, which is the false-red class again.
 */
function findReturnObject(src: string, lo: number, hi: number): number | null {
  let i = lo
  while (i < hi) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "r" && /^return\b/.test(src.slice(i, i + 7)) && !/[A-Za-z0-9_$.]/.test(src[i - 1] ?? " ")) {
      let j = i + 6
      while (j < hi && /\s/.test(src[j])) j++
      if (src[j] === "(") { j++; while (j < hi && /\s/.test(src[j])) j++ }
      if (src[j] === "{") return j
      i = j
      continue
    }
    i++
  }
  return null
}

/** The `ai_insights` sites — A1/A2 keep their exact original meaning. */
const aiInsightInsertSites = (file: string): InsertSite[] => insertSites(file, "ai_insights")

/**
 * THE WORKING TREE, NOT THE INDEX (lane 87E).
 *
 * Both enumerators below were `git grep -l` with no `--untracked`, which searches
 * TRACKED files only. A new writer file that a lane has created but not yet
 * `git add`ed — exactly the state every lane works in until its patch is cut, and
 * the state this guard runs in inside a lane's sweep — was never opened, so an
 * unstamped insert in it passed A1/C1 green. The zero was a blind finder, not a
 * clean tree (§2). `--untracked` adds untracked files that are not ignored
 * (.gitignore still applies, so node_modules/.next stay out); tracked files are
 * already read from the working tree, not the index.
 *
 * Exit status 1 from git grep means "no match" — an empty answer, not a failure.
 * Any other failure THROWS: a finder that cannot run must not report zero
 * (CLAUDE.md §4 fail closed). Positive control WT1 proves the untracked arm.
 */
function grepWorkingTree(needles: readonly string[], pathspecs: readonly string[], cwd: string = ROOT): string[] {
  const found = new Set<string>()
  for (const needle of needles) {
    let out = ""
    try {
      out = execFileSync("git", ["grep", "--untracked", "-l", "-F", "--", needle, "--", ...pathspecs], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch (e: any) {
      if (e?.status === 1) continue // no match for this needle
      throw new Error(`git grep failed in ${cwd} for ${JSON.stringify(needle)}: ${e?.message ?? e}`)
    }
    for (const f of out.split("\n")) if (f.endsWith(".ts") || f.endsWith(".tsx")) found.add(f)
  }
  return [...found].sort()
}

/**
 * WT1 — POSITIVE CONTROL for the working-tree enumerator. A scratch repo holds a
 * TRACKED writer, an UNTRACKED writer, an untracked file that matches nothing,
 * and an IGNORED writer. grepWorkingTree must return exactly the first two; the
 * pre-87E form (no `--untracked`) must return only the tracked one — proving the
 * blind spot was real and that this control can tell the two forms apart.
 */
function assertEnumeratorReadsWorkingTree(): boolean {
  const dir = mkdtempSync(join(tmpdir(), "ai-insight-w1-"))
  try {
    const put = (p: string, body: string) => {
      mkdirSync(resolve(dir, p, ".."), { recursive: true })
      writeFileSync(resolve(dir, p), body)
    }
    execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "ignore" })
    const writer = `await svc.from("ai_insights").insert({ insight_type: "x" })\n`
    put("app/tracked-writer.ts", writer)
    put("app/untracked-writer.ts", writer)
    put("app/untracked-other.ts", `export const n = 1\n`)
    put("app/ignored/writer.ts", writer)
    put(".gitignore", "app/ignored/\n")
    execFileSync("git", ["add", "app/tracked-writer.ts", ".gitignore"], { cwd: dir, stdio: "ignore" })

    const now = grepWorkingTree([`from("ai_insights")`], ["app"], dir)
    let old: string[] = []
    try {
      old = execFileSync("git", ["grep", "-l", "-F", "--", `from("ai_insights")`, "--", "app"], { cwd: dir, encoding: "utf8" })
        .split("\n").filter(Boolean)
    } catch { old = [] }
    const want = ["app/tracked-writer.ts", "app/untracked-writer.ts"]
    return check(
      "WT1 the table enumerator reads the WORKING TREE: an untracked writer is found, an ignored one is not (and the tracked-only form it replaced was blind to it)",
      JSON.stringify(now) === JSON.stringify(want) && JSON.stringify(old) === JSON.stringify(["app/tracked-writer.ts"]),
      `working-tree=${JSON.stringify(now)} tracked-only=${JSON.stringify(old)}`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Every source file in the WORKING TREE (tracked or untracked) that mentions the table. */
function filesTouching(table: string): string[] {
  // Both quote styles, for the reason filesTouchingProd records below.
  return grepWorkingTree([`from("${table}")`, `from('${table}')`], ["app", "lib", "scripts"])
    .filter((f) => f !== SELF)
}

const filesTouchingAiInsights = (): string[] => filesTouching("ai_insights")

// ─────────────────────────────────────────────────────────────────────────────
// A1 — every ai_insights insert stamps the tenant. Zero baseline.
// ─────────────────────────────────────────────────────────────────────────────
function assertEveryInsertStampsTenant(): boolean {
  const offenders: string[] = []
  let total = 0
  for (const f of filesTouchingAiInsights()) {
    if (!existsSync(resolve(ROOT, f))) continue
    for (const s of aiInsightInsertSites(f)) {
      total++
      if (!s.hasObjectArg) {
        offenders.push(`${f}:${s.line} (insert argument is not an object literal — cannot prove the stamp)`)
        continue
      }
      if (!s.keys.includes("brokerage_id")) offenders.push(`${f}:${s.line}`)
    }
  }
  return check(
    `A1  all ${total} ai_insights insert site(s) declare brokerage_id at the TOP LEVEL of the row`,
    offenders.length === 0,
    offenders.length === 0 ? "" : `unstamped: ${offenders.join(", ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// A2 — the writers are still there
// ─────────────────────────────────────────────────────────────────────────────
function assertWritersStillExist(): boolean {
  const n = aiInsightInsertSites(WRITERS).length
  return check(
    `A2  ${WRITERS} still holds >= ${WRITER_SITE_FLOOR} ai_insights writers (found ${n})`,
    n >= WRITER_SITE_FLOOR,
    n >= WRITER_SITE_FLOOR ? "" : `writers disappeared rather than being stamped`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// The reader's query chain
// ─────────────────────────────────────────────────────────────────────────────
interface ChainLink {
  method: string
  args: string
}

/**
 * The `.method(…)` links following a `.from("<table>")` in `file`, optionally
 * restricted to the body of one named function — which is how the ONE read that
 * belongs to `getLeadPredictions` is separated from the three other
 * `.from("ai_predictions")` chains in the same file.
 */
function tableChain(
  file: string,
  table: string,
  fnName?: string,
): { links: ChainLink[]; fromIndex: number; src: string } | null {
  const full = blankComments(raw(file))
  let lo = 0
  let hi = full.length
  if (fnName) {
    const span = functionBody(full, fnName)
    if (!span) return null
    ;[lo, hi] = span
  }
  const re = new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)`, "g")
  re.lastIndex = lo
  const m = re.exec(full)
  if (!m || m.index >= hi) return null
  const src = full
  const links: ChainLink[] = []
  let i = m.index + m[0].length
  for (;;) {
    const rest = src.slice(i)
    const next = /^\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(rest)
    if (!next) break
    const openParen = i + next[0].length - 1
    const close = skipBalanced(src, openParen)
    links.push({ method: next[1], args: src.slice(openParen + 1, close - 1) })
    i = close
  }
  return { links, fromIndex: m.index, src }
}

const readerChain = (file: string) => tableChain(file, "ai_insights")

/** `.eq` / `.in` / `.filter` / `.match` links AND together in PostgREST. */
const CONJUNCTIVE = new Set(["eq", "in", "filter", "match", "is", "neq"])

/**
 * A brokerage predicate that ANDs. Shared by A3 and B3 so the two cannot drift:
 * a term inside `.or()` WIDENS, which is the fix inverted and reads almost
 * identically at a glance.
 */
function brokeragePredicateVerdict(
  chain: { links: ChainLink[] },
): { narrowed: boolean; detail: string } {
  const narrowing = chain.links.filter((l) => CONJUNCTIVE.has(l.method) && /["']brokerage_id["']/.test(l.args))
  const widening = chain.links.filter((l) => l.method === "or" && /brokerage_id/.test(l.args))
  if (narrowing.length > 0) return { narrowed: true, detail: "" }
  return {
    narrowed: false,
    detail:
      widening.length > 0
        ? "brokerage_id appears only inside .or(), which WIDENS — it must be its own .eq/.in/.filter link"
        : `chain has no brokerage predicate: ${chain.links.map((l) => l.method).join(".")}`,
  }
}

/**
 * Does the assignment owning the read at `fromIndex` destructure `error`?
 *
 * THE LAST OPEN ASSIGNMENT, NOT THE FIRST. `.exec` returns the earliest match,
 * and this tree writes no semicolons — so `[^;]*$` let an assignment from an
 * EARLIER statement stretch all the way to the read and answer on its behalf.
 * Measured on `app/actions/seller-open-house.ts:endOpenHouseEvent`, where the
 * attendee read was NOT destructured and the helper reported `{error: updateErr}`
 * from the `open_house_events` update three lines above it: a false GREEN on the
 * exact property the assertion exists to catch. Wave 24 takes the LAST `const {…}
 * = await` in the window and requires no `;` between it and the read.
 */
function destructuresError(src: string, fromIndex: number): { ok: boolean; bindings: string } {
  const before = src.slice(Math.max(0, fromIndex - 400), fromIndex)
  const decl = /const\s*\{([^}]*)\}\s*=\s*await\b/g
  let m: RegExpExecArray | null
  let last: RegExpExecArray | null = null
  while ((m = decl.exec(before)) !== null) last = m
  let bindings = ""
  if (last && !/;/.test(before.slice(last.index + last[0].length))) bindings = last[1]
  return { ok: /\berror\b/.test(bindings), bindings }
}

// ─────────────────────────────────────────────────────────────────────────────
// A3 — a CONJUNCTIVE brokerage predicate, not a term inside the .or()
// ─────────────────────────────────────────────────────────────────────────────
function assertReaderNarrowsByBrokerage(): boolean {
  const chain = readerChain(READER)
  if (!chain) return check("A3  reader narrows by brokerage", false, `no ai_insights read found in ${READER}`)

  const narrowing = chain.links.filter(
    (l) => CONJUNCTIVE.has(l.method) && /["']brokerage_id["']/.test(l.args),
  )
  // A brokerage term inside `.or()` would WIDEN — the defect in the fix's
  // clothes. Named explicitly so the failure message says which one happened.
  const widening = chain.links.filter((l) => l.method === "or" && /brokerage_id/.test(l.args))

  return check(
    "A3  the reader ANDs a brokerage predicate onto the ai_insights read",
    narrowing.length > 0,
    narrowing.length > 0
      ? ""
      : widening.length > 0
        ? "brokerage_id appears only inside .or(), which WIDENS — it must be its own .eq/.in/.filter link"
        : `chain has no brokerage predicate: ${chain.links.map((l) => l.method).join(".")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// A4 — the unattributed-insight widening survives, INSIDE the tenant
// ─────────────────────────────────────────────────────────────────────────────
function assertUnattributedWideningKept(): boolean {
  const chain = readerChain(READER)
  if (!chain) return check("A4  unattributed widening kept", false, `no ai_insights read found in ${READER}`)
  const widened = chain.links.some((l) => l.method === "or" && /agent_id\.is\.null/.test(l.args))
  return check(
    "A4  unattributed rows (agent_id IS NULL) are still included — the product decision, now tenant-bounded",
    widened,
    widened ? "" : "the .or(…agent_id.is.null) widening was dropped; that is a product decision, not a cleanup",
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// A5 — the read destructures `error`
// ─────────────────────────────────────────────────────────────────────────────
function assertReaderDestructuresError(): boolean {
  const chain = readerChain(READER)
  if (!chain) return check("A5  reader destructures error", false, `no ai_insights read found in ${READER}`)
  // Walk back to the assignment that owns this read. supabase-js resolves a
  // refusal, so `const { data }` alone renders a refused feed as an empty one.
  const before = chain.src.slice(Math.max(0, chain.fromIndex - 400), chain.fromIndex)
  const assign = /const\s*\{([^}]*)\}\s*=\s*await\s*[^;]*$/.exec(before)
  const bindings = assign ? assign[1] : ""
  const ok = /\berror\b/.test(bindings)
  return check(
    "A5  the ai_insights read destructures `error` (a refusal is not an empty feed)",
    ok,
    ok ? "" : `bindings were: {${bindings.trim()}}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// B1 — the same zero baseline across ALL FOUR tenant tables
// ─────────────────────────────────────────────────────────────────────────────
function assertEveryTenantTableInsertStampsTenant(): boolean {
  const offenders: string[] = []
  let total = 0
  for (const table of TENANT_TABLES) {
    for (const f of filesTouching(table)) {
      if (!existsSync(resolve(ROOT, f))) continue
      for (const s of insertSites(f, table)) {
        total++
        if (!s.hasObjectArg) {
          offenders.push(`${f}:${s.line} ${table} (insert argument is not an object literal — cannot prove the stamp)`)
          continue
        }
        if (!s.keys.includes("brokerage_id")) offenders.push(`${f}:${s.line} ${table}`)
      }
    }
  }
  return check(
    `B1  all ${total} insert site(s) across ${TENANT_TABLES.length} tenant table(s) declare brokerage_id at the TOP LEVEL of the row`,
    offenders.length === 0,
    offenders.length === 0 ? "" : `unstamped: ${offenders.join(", ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// B2 — per-table, per-file writer floors
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyOneWritersStillExist(): boolean {
  const short: string[] = []
  for (const { file, table, floor } of WRITER_FLOORS) {
    const n = existsSync(resolve(ROOT, file)) ? insertSites(file, table).length : 0
    if (n < floor) short.push(`${file} ${table}: ${n} < ${floor}`)
  }
  return check(
    `B2  every wave-21 writer still exists (${WRITER_FLOORS.length} table/file floors)`,
    short.length === 0,
    short.length === 0 ? "" : `writers disappeared rather than being stamped — ${short.join("; ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// B3 — getLeadPredictions ANDs a brokerage predicate onto the ai_predictions read
// ─────────────────────────────────────────────────────────────────────────────
function assertLeadPredictionsReaderNarrows(): boolean {
  const chain = tableChain(WRITERS, "ai_predictions", "getLeadPredictions")
  if (!chain) {
    return check("B3  getLeadPredictions narrows by brokerage", false, `no ai_predictions read found in getLeadPredictions (${WRITERS})`)
  }
  const v = brokeragePredicateVerdict(chain)
  return check("B3  getLeadPredictions ANDs a brokerage predicate onto the ai_predictions read", v.narrowed, v.detail)
}

// ─────────────────────────────────────────────────────────────────────────────
// B4 — its entity_type widening survives, inside the tenant
// ─────────────────────────────────────────────────────────────────────────────
function assertLeadPredictionsEntityTypeWideningKept(): boolean {
  const chain = tableChain(WRITERS, "ai_predictions", "getLeadPredictions")
  if (!chain) {
    return check("B4  getLeadPredictions keeps its entity_type widening", false, `no ai_predictions read found in getLeadPredictions`)
  }
  const widened = chain.links.some(
    (l) =>
      CONJUNCTIVE.has(l.method) &&
      /["']entity_type["']/.test(l.args) &&
      /["']lead["']/.test(l.args) &&
      /["']contact["']/.test(l.args),
  )
  return check(
    'B4  both id classes still read ("lead" AND "contact") — predictLeadConversion stamps either, now within a tenant',
    widened,
    widened ? "" : "the entity_type widening was narrowed; that hides half of what the writer writes — a product decision, not a cleanup",
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// B5 — the ONE ai_predictions read that is NOT on the service client
// ─────────────────────────────────────────────────────────────────────────────
function assertSnapshotDedupeIsTenantScoped(): boolean {
  const chain = tableChain(OUTCOMES, "ai_predictions", "captureWinProbabilitySnapshot")
  if (!chain) {
    return check("B5  the win-probability dedupe read is tenant-scoped", false, `no ai_predictions read found in captureWinProbabilitySnapshot (${OUTCOMES})`)
  }
  const v = brokeragePredicateVerdict(chain)
  const narrowed = check(
    "B5a the win-probability dedupe read ANDs a brokerage predicate (its caller passes the SESSION client, not the service one)",
    v.narrowed,
    v.detail,
  )
  const e = destructuresError(chain.src, chain.fromIndex)
  const errored = check(
    "B5b that read destructures `error` (a refused dedupe must not read as 'no prior snapshot')",
    e.ok,
    e.ok ? "" : `bindings were: {${e.bindings.trim()}}`,
  )
  return narrowed && errored
}

// ─────────────────────────────────────────────────────────────────────────────
// B6 — getLeadPredictions destructures `error`
// ─────────────────────────────────────────────────────────────────────────────
function assertLeadPredictionsReaderDestructuresError(): boolean {
  const chain = tableChain(WRITERS, "ai_predictions", "getLeadPredictions")
  if (!chain) {
    return check("B6  getLeadPredictions destructures error", false, "no ai_predictions read found in getLeadPredictions")
  }
  const e = destructuresError(chain.src, chain.fromIndex)
  return check(
    "B6  the getLeadPredictions read destructures `error` (a refusal is not an empty history)",
    e.ok,
    e.ok ? "" : `bindings were: {${e.bindings.trim()}}`,
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 23 — notifications · automation_errors
// ═════════════════════════════════════════════════════════════════════════════

const BADGE_READER = "app/api/dashboard/badge-counts/route.ts"
const QBR_READER = "app/api/cron/qbr-invitations/route.ts"
const STRANDED_READER = "lib/transactions/stranded-offer-reaper.ts"
const CONSOLE_OWNERSHIP = "app/actions/workflows.ts"

/** The two heaviest escape tables in W22-4's census. Both tenant-class BY THEIR READERS. */
const W23_TABLES = ["notifications", "automation_errors"] as const

/**
 * Writer floors, per file and table. A2's reason: C1 is just as green against a
 * file with no writers left in it, and "we deleted the feature" is not "we fixed
 * it". One floor per file this wave touched.
 */
const W23_WRITER_FLOORS: Array<{ file: string; table: string; floor: number }> = [
  { file: "app/actions/ai-agent-onboarding.ts", table: "notifications", floor: 1 },
  // MOVED, NOT LOST. This floor stood on app/actions/assistant.ts, whose single
  // notifications write lived in handleTaskDelegated — an unwired duplicate of the
  // task reassignment that app/actions/tasks.ts:updateTask performs. The duplicate
  // was merged into the survivor and deleted, and the notice went with it, so the
  // floor follows the writer to its new home rather than being dropped. It is
  // dropped from assistant.ts because that file now has no notifications writer at
  // all: a floor of 1 there would demand the duplicate back.
  { file: "app/actions/tasks.ts", table: "notifications", floor: 1 },
  // MOVED, NOT LOST — the same class as the tasks.ts entry above, and handled the
  // same way. `copilot.ts:handleMorningKickoff` was a duplicate of
  // lib/intelligence/daily-briefing-generator.ts:generateDailyBriefing: one source
  // and a single sentence, against the survivor's seven sources persisted to
  // ai_daily_briefings. The ONE thing the survivor lacked was DELIVERY — it wrote
  // the briefing row and never rang the bell — so the duplicate was kept for that
  // alone. The delivery has now been merged ONTO the survivor
  // (daily-briefing-generator.ts:876-893, keyed on users.id, tenant-stamped, its
  // refusal destructured and logged rather than discarded the way the orphan did),
  // and the duplicate deleted with a tombstone naming it.
  //
  // So copilot.ts drops to the one notifications writer it still has, and the
  // floor follows the write to its new home. Lowering copilot's floor WITHOUT
  // raising the survivor's would let a genuine deletion look like a merge.
  { file: "app/actions/copilot.ts", table: "notifications", floor: 1 },
  // Floor 1, not 2: this file touches `notifications` twice but only ONE of those is
  // a write (the delivery insert at :877). The other, at :330, is a SELECT that reads
  // yesterday's briefing notice back. A floor counts writers, so counting the read
  // would demand a second insert that was never supposed to exist.
  { file: "lib/intelligence/daily-briefing-generator.ts", table: "notifications", floor: 1 },
  // MOVED, not lost (lane 86F). Two of credit-copilot.ts's three notifications
  // writers were the orchestrator handlers handleTargetReached /
  // handlePartnerStatusUpdate — cookie-bound "use server" doors a cron dispatch
  // could never write through. Their ONE shared, tenant-proven writer
  // (notifyInTenant) now lives in lib/credit/credit-event-handlers.ts, so the
  // floor follows the write: credit-copilot keeps its budget alert (1) and the
  // core carries the event notifications (1 site, both reactions call it).
  { file: "app/actions/credit-copilot.ts", table: "notifications", floor: 1 },
  // RETIRED, not lost (wave 155, lane 155R24): that core's notifications writer served only the two credit event reactions nothing emitted;
  // both are retired onto app/actions/credit-copilot.ts triggerCreditFlowActions, whose own floor (above) stays. The floor follows the capability.
  // MOVED, not lost (wave 26, lane L3). social-publishing.ts's notifications write
  // lived inside `handleContentApproved`, one of THREE functions that approved a
  // social post. It was deleted onto `approveSocialPost` in social-media-automation.ts
  // — and the notification it carried, which the survivor lacked, was PORTED FIRST,
  // so that file went from one notifications writer to two. The floor follows the
  // capability rather than the filename; leaving it here would have demanded a
  // second approver be rebuilt to satisfy a count.
  { file: "app/actions/social-media-automation.ts", table: "notifications", floor: 2 },
  // MOVED, not lost (lane 86F3): the three video notifications writers left the
  // retired "use server" handlers for ONE tenant-proven writer (notifyInTenant) in the
  // server-only reactions core, which all four video reactions call.
  { file: "lib/video/video-event-reactions.ts", table: "notifications", floor: 1 },
  { file: "app/actions/portal-education.ts", table: "notifications", floor: 1 },
  { file: "app/api/widget/intake/route.ts", table: "notifications", floor: 1 },
  { file: "lib/kernel/onboarding-reminders.ts", table: "notifications", floor: 1 },
  { file: "lib/notifications/platform-staff.ts", table: "notifications", floor: 1 },
  { file: "lib/platform/prospect-sourcer.ts", table: "notifications", floor: 1 },
  { file: "app/actions/lead-governance/govern-lead.ts", table: "automation_errors", floor: 1 },
  { file: "lib/ai-isa/direct-mail-trigger.ts", table: "automation_errors", floor: 1 },
  { file: "lib/communication-spine/ingest-message-service.ts", table: "automation_errors", floor: 1 },
  { file: "lib/communication-spine/message-persister.ts", table: "automation_errors", floor: 1 },
  { file: "lib/contact-promotion/promote-lead-to-contact.ts", table: "automation_errors", floor: 2 },
  { file: "lib/lead-promotion/initial-scorer.ts", table: "automation_errors", floor: 1 },
  { file: "lib/lead-readiness/readiness-logger.ts", table: "automation_errors", floor: 2 },
  { file: "lib/vendor-governance/usage-logger.ts", table: "automation_errors", floor: 2 },
]

/**
 * THE ONLY SITES ALLOWED TO STAMP `brokerage_id: null` ON PURPOSE.
 *
 * Six writes, one class: an OUTER catch on a sweep that spans every brokerage
 * (five cron routes), plus Engine 1's platform lead-distribution failure, which
 * is about a lead deliberately created with `brokerage_id: null` and which no
 * tenant is permitted to see. There is no record to resolve a tenant through, and
 * inventing one would file a platform outage inside one brokerage's console.
 *
 * These rows are NOT unreadable, which is what makes the exception defensible
 * rather than a loophole. Measured: `lib/platform/ai-ops.ts:73` reads
 * `automation_errors` cross-tenant on the service client with NO brokerage
 * predicate and its row type carries `brokerageId: string | null`; and
 * `app/actions/superadmin/ai-ops.ts:resolveAutomationErrorAction` resolves by id
 * with no brokerage predicate either. So the platform AI-ops console — the right
 * audience for a platform-wide failure — both sees and resolves them.
 *
 * The list is pinned because C1 counts `brokerage_id: null` as a stamp (an
 * explicit decision is not an omission), which would otherwise make `: null` a
 * way to turn C1 green without thinking.
 */
const EXPLICIT_NULL_TENANT_SITES: ReadonlySet<string> = new Set([
  "app/api/cron/earnings-rollup/route.ts",
  "app/api/cron/engagement-scores/route.ts",
  "app/api/cron/referral-asks/route.ts",
  "app/api/cron/seller-updates/route.ts",
  "app/api/cron/team-heatmap-snapshot/route.ts",
  "lib/lead-pipeline/pipeline-processor.ts",
])

/**
 * Production surfaces only — `app/` and `lib/`.
 *
 * `scripts/*-simulator.ts` are excluded BY CONSTRUCTION, with a reason: they
 * carry defective `.from("<table>").insert({…})` calls as STRING FIXTURES (their
 * own negative-control patch text, e.g. `scripts/wave11-slice-loops-simulator.ts`
 * and `scripts/automation-error-collection-simulator.ts`). Those are not writers,
 * and a scanner cannot tell them apart without blanking string contents — which
 * would also blank the `"<table>"` argument this scan matches on. Specificity
 * control S3 proves the exclusion is scoped to `scripts/` and does not quietly
 * cover a real writer under `app/` or `lib/`.
 */
function filesTouchingProd(table: string): string[] {
  // BOTH QUOTE STYLES. `filesTouching` greps only `from("<table>")`, and this
  // tree writes `from('automation_errors')` with SINGLE quotes in six of the
  // seventeen files — including every one in lib/communication-spine,
  // lib/vendor-governance and lib/lead-promotion. Greppping one style silently
  // dropped those files from the scan, and C1 then went green over writers it had
  // never looked at. Caught by a negative control staying green, which is exactly
  // what the applied-check and the control discipline are for.
  // Working tree, untracked included — see grepWorkingTree.
  return grepWorkingTree([`from("${table}")`, `from('${table}')`], ["app", "lib"])
}

// ─────────────────────────────────────────────────────────────────────────────
// C1 — zero baseline on notifications + automation_errors
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyThreeInsertsStampTenant(): boolean {
  const offenders: string[] = []
  let total = 0
  for (const table of W23_TABLES) {
    for (const f of filesTouchingProd(table)) {
      if (!existsSync(resolve(ROOT, f))) continue
      for (const s of insertSites(f, table)) {
        total++
        if (!s.hasObjectArg) {
          offenders.push(`${f}:${s.line} ${table} (insert argument resolves to no object literal — cannot prove the stamp)`)
          continue
        }
        if (!s.keys.includes("brokerage_id")) offenders.push(`${f}:${s.line} ${table}`)
      }
    }
  }
  return check(
    `C1  all ${total} insert site(s) across ${W23_TABLES.length} wave-23 table(s) declare brokerage_id at the TOP LEVEL of the row`,
    offenders.length === 0,
    offenders.length === 0 ? "" : `unstamped: ${offenders.join(", ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// C2 — the wave-23 writers still exist
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyThreeWritersStillExist(): boolean {
  const short: string[] = []
  for (const { file, table, floor } of W23_WRITER_FLOORS) {
    const n = existsSync(resolve(ROOT, file)) ? insertSites(file, table).length : 0
    if (n < floor) short.push(`${file} ${table}: ${n} < ${floor}`)
  }
  return check(
    `C2  every wave-23 writer still exists (${W23_WRITER_FLOORS.length} table/file floors)`,
    short.length === 0,
    short.length === 0 ? "" : `writers disappeared rather than being stamped — ${short.join("; ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// C3 — the badge count: the reader every user sees
// ─────────────────────────────────────────────────────────────────────────────
function assertBadgeCountNarrowsByBrokerage(): boolean {
  const chain = tableChain(BADGE_READER, "notifications")
  if (!chain) {
    return check("C3  the badge count narrows by brokerage", false, `no notifications read found in ${BADGE_READER}`)
  }
  const v = brokeragePredicateVerdict(chain)
  const narrowed = check(
    "C3a the unread-badge count ANDs a brokerage predicate onto the notifications read (the value every writer must stamp)",
    v.narrowed,
    v.detail,
  )
  // The `users` read that PRODUCES that value. Refused, it yields brokerageId
  // null and every badge on the page silently reports zero.
  const src = blankComments(raw(BADGE_READER))
  const usersFrom = src.indexOf('.from("users")')
  const e = usersFrom === -1 ? { ok: false, bindings: "" } : destructuresError(src, usersFrom)
  const errored = check(
    "C3b the `users` read that resolves that brokerage destructures `error` (a refusal must not read as 'no brokerage, all badges zero')",
    e.ok,
    e.ok ? "" : `bindings were: {${e.bindings.trim()}}`,
  )
  return narrowed && errored
}

// ─────────────────────────────────────────────────────────────────────────────
// C4 — the two suppression reads
// ─────────────────────────────────────────────────────────────────────────────
function assertSuppressionReadsAreTenantScoped(): boolean {
  let all = true
  for (const [label, file] of [
    ["QBR invitation de-duplication", QBR_READER],
    ["stranded-offer re-notify suppression", STRANDED_READER],
  ] as const) {
    const chain = tableChain(file, "notifications")
    if (!chain) {
      all = check(`C4  ${label} read found`, false, `no notifications read found in ${file}`) && all
      continue
    }
    const v = brokeragePredicateVerdict(chain)
    all = check(`C4  ${label} ANDs a brokerage predicate (${file})`, v.narrowed, v.detail) && all
    const e = destructuresError(chain.src, chain.fromIndex)
    all = check(
      `C4  ${label} destructures \`error\` (a refused suppression read must not read as "we have not told them yet")`,
      e.ok,
      e.ok ? "" : `bindings were: {${e.bindings.trim()}}`,
    ) && all
  }
  return all
}

// ─────────────────────────────────────────────────────────────────────────────
// C5 — the automations-console ownership check
// ─────────────────────────────────────────────────────────────────────────────
function assertConsoleOwnershipCheckNarrows(): boolean {
  const chain = tableChain(CONSOLE_OWNERSHIP, "automation_errors", "retryFailedWorkflow")
  if (!chain) {
    return check(
      "C5  the automations-console ownership check narrows by brokerage",
      false,
      `no automation_errors read found in retryFailedWorkflow (${CONSOLE_OWNERSHIP})`,
    )
  }
  const v = brokeragePredicateVerdict(chain)
  return check(
    'C5  retryFailedWorkflow ANDs a brokerage predicate — without it "Forbidden" becomes "any brokerage may resolve any error"',
    v.narrowed,
    v.detail,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// C6 — the explicitly-untenanted allow-list is exactly the defended six
// ─────────────────────────────────────────────────────────────────────────────
function assertExplicitNullTenantsAreAllowListed(): boolean {
  const found = new Set<string>()
  const strays: string[] = []
  for (const table of W23_TABLES) {
    for (const f of filesTouchingProd(table)) {
      if (!existsSync(resolve(ROOT, f))) continue
      for (const s of insertSites(f, table)) {
        const stamp = s.props.find((p) => p.key === "brokerage_id")
        if (!stamp) continue
        if (!/^null$/.test(stamp.value.trim())) continue
        found.add(f)
        if (!EXPLICIT_NULL_TENANT_SITES.has(f)) strays.push(`${f}:${s.line} ${table}`)
      }
    }
  }
  const missing = [...EXPLICIT_NULL_TENANT_SITES].filter((f) => !found.has(f))
  const ok = strays.length === 0 && missing.length === 0
  return check(
    `C6  exactly the ${EXPLICIT_NULL_TENANT_SITES.size} defended sites stamp \`brokerage_id: null\` on purpose`,
    ok,
    ok
      ? ""
      : [
          strays.length ? `NEW untenanted write not on the allow-list: ${strays.join(", ")}` : "",
          missing.length ? `allow-listed site no longer writes untenanted (update the list deliberately): ${missing.join(", ")}` : "",
        ].filter(Boolean).join(" · "),
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// C7 — no notifications writer puts an AGENT id in `user_id`
// ─────────────────────────────────────────────────────────────────────────────
function assertNoAgentIdInNotificationRecipient(): boolean {
  const columnOffenders: string[] = []
  const fallbackOffenders: string[] = []
  for (const f of filesTouchingProd("notifications")) {
    if (!existsSync(resolve(ROOT, f))) continue
    for (const s of insertSites(f, "notifications")) {
      const recipient = s.props.find((p) => p.key === "user_id")
      if (!recipient) continue
      const v = recipient.value

      // C7a — A COLUMN READ, not a variable name. `contacts.agent_id`,
      // `transactions.agent_id` and `listings.agent_id` are all
      // `REFERENCES agents(id)` on the live schema, so `<row>.agent_id` in a
      // `REFERENCES users(id)` column is an id-space crossing established by the
      // SCHEMA rather than by spelling. `agents.user_id` (`.user_id` present) is
      // the RESOLVED form and is correct.
      //
      // Deliberately NOT flagged: a bare local named `agentId`. Three of those
      // exist in this tree and all three hold a users.id resolved a line earlier
      // (lib/kernel/manager-signals.ts, lib/kernel/stalled-deferrals-runner.ts).
      // A guard that flags names rather than constructs is the defect wave 20
      // named, pointed at identifiers instead of comments.
      if (/(?:^|[^A-Za-z0-9_$.])[A-Za-z0-9_$]+(?:\?)?\.agent_id\b/.test(v) && !/\.user_id\b/.test(v)) {
        columnOffenders.push(`${f}:${s.line} → user_id: ${v.slice(0, 60)}`)
      }

      // C7b — RESOLVE, never `??`. `certAgent?.user_id ?? params.agentId` was the
      // actual shape at the agent-certification site: a resolved users.id with a
      // fallback into the agents space, so the moment the resolve came back empty
      // (or was refused — the read destructured no `error`) the row carried an
      // agents.id and was refused 23503. A `??` whose left side is a resolved
      // `.user_id` and whose right side is not is that defect exactly.
      const nullish = v.split("??")
      if (nullish.length > 1 && /\.user_id\b|\buserId\b/.test(nullish[0])) {
        const tail = nullish.slice(1).join("??")
        if (!/\.user_id\b|\buserId\b|\buser\.id\b/.test(tail)) {
          fallbackOffenders.push(`${f}:${s.line} → user_id: ${v.slice(0, 80)}`)
        }
      }
    }
  }
  const a = check(
    "C7a no notifications writer passes a `<row>.agent_id` as `user_id` (agents.id is DISJOINT from users.id — the FK refuses it 23503)",
    columnOffenders.length === 0,
    columnOffenders.join(", "),
  )
  const b = check(
    "C7b no notifications writer `??`s a resolved users.id into a non-users fallback (RESOLVE between id spaces, never default across them)",
    fallbackOffenders.length === 0,
    fallbackOffenders.join(", "),
  )
  return a && b
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 24 — six more tables, every one triaged by READING ITS READER
// ═════════════════════════════════════════════════════════════════════════════
//
// Same invariant, extended again rather than copied. Six tables were dispatched;
// reading them corrected the brief in BOTH directions, which is the whole reason
// the class is decided by the reader and the count by the scanner:
//
//   · `smart_assistant_suggestions` — 3 unstamped, as briefed. Reader:
//     `app/actions/contact-details.ts:getContactCopilotSuggestions`, which pairs
//     `.eq("agent_id", ctx.agentId)` with `.eq("brokerage_id", ctx.brokerageId)`
//     from ONE `getAgentContext()` — so the value to stamp is the OWNING AGENT'S
//     `users.brokerage_id`, resolved through `agents.user_id`, not the caller's
//     brokerage and not `agents.brokerage_id`. (Wave 23's badge-count lesson: a
//     wrong tenant hides the row exactly as NULL does.)
//   · `sequence_step_executions` — 4 unstamped, as briefed, all in one file.
//     Reader: `lib/campaign-sequences/channel-order-runner.ts`, which counts
//     `status='sent'` and `replied_at` within `.eq("brokerage_id", …)`. Every
//     execution was outside that window, so the channel-order advisory was
//     computed over an empty set for every brokerage. The tenant comes off
//     `sequence_enrollments.brokerage_id`, already read at step 1.
//   · `open_house_attendees` — TWO unstamped, not four. Reader:
//     `app/actions/seller-open-house.ts:endOpenHouseEvent`, `.eq("event_id", …)
//     .eq("brokerage_id", <caller's users.brokerage_id>)`. The tenant is the
//     EVENT'S, which is also the ownership check.
//   · `cron_execution_logs` — FIVE unstamped, not four, and the important one is
//     not a missing key: `lib/kernel/cron-logging.ts:createCronRunContext`
//     ACCEPTED `brokerage_id` and dropped it, so the column no caller could fill
//     was the one `system-health.ts:getCronExecutionLogs` filters on.
//   · `social_posts` — ZERO unstamped, not three. All 22 insert sites across 51
//     files already stamp. The brief's 3 came from W22-4's proximity heuristic;
//     reading them, the table is clean.
//   · `system_health_checks` — ZERO unstamped. One writer, and it already stamps
//     `service.brokerage_id` off the `service_status` row it is checking.
//
// NEITHER a back-fill trigger NOR a net anywhere: `pg_trigger` returns zero
// non-internal triggers for all six, measured live. The application stamp is the
// only mechanism, as it was for the wave-23 pair.
//
//   D1  ZERO BASELINE ON ALL SIX. Same construct, same depth-1 rule, same app/
//       + lib/ scoping (S3's reason).
//   D2  THE WRITERS STILL EXIST, per file and table — A2's reason.
//   D3  EVERY CONFIRMED READER STILL ANDS ITS BROKERAGE PREDICATE, and reads its
//       `error` where the owning assignment is visible to the scanner. These are
//       the six predicates that decide what a stamped row is worth.
//   D4  THE UNTENANTED CRON ROWS ARE EXACTLY THE DEFENDED ONES. `brokerage_id:
//       null` counts as a stamp for D1 (an explicit decision is not an omission),
//       so the allow-list is what stops `: null` becoming a way to turn D1 green
//       without thinking. Three writes, two files, one class: a run that swept
//       EVERY brokerage.
//   D5  …AND THE PLATFORM READERS SCOPE **DISJUNCTIVELY**, so a broker sees
//       their own tenant's runs AND the untenanted platform sweeps, never
//       another tenant's. REWRITTEN IN WAVE 27, and the reason matters.
//
//       This assertion used to demand the ABSENCE of any brokerage predicate,
//       on the theory that cross-tenant reading is what keeps an allow-listed
//       untenanted row visible. That was true of the rows and false of the
//       people: `getCronHealth` and `loadScrapingDiagnostics` showed a
//       broker_admin every tenant's cron job names and failure text.
//
//       The owner ruled that a broker sees their own tenant's runs. Taken
//       literally that would show a broker an EMPTY PAGE — 0 of 130
//       `createCronRunContextAction` routes pass a `brokerage_id`, and by
//       architecture none can: a Vercel cron fires once, platform-wide, and
//       `daily-briefing` sweeps every brokerage in a single run. So the
//       reconciliation is `.or(brokerage_id.is.null, brokerage_id.eq.<tenant>)`
//       — own tenant plus the platform sweeps.
//
//       An `.eq()` here would be WRONG, not merely stricter: `NULL = <uuid>` is
//       NULL, so it would hide every platform sweep from the only surface that
//       reports them. That is the failure this assertion now guards, and it is
//       why D5 tests for the disjunction rather than for silence. The predicate
//       is exactly what `cron_execution_logs`' own SELECT policy computes, so
//       the service-client read and the policy cannot drift apart.
//   D6  `createCronRunContext` STAMPS THE TENANT IT WAS GIVEN. D1 is satisfied by
//       any value; the defect here was specifically that the accepted input never
//       reached the row, so this asserts the VALUE EXPRESSION carries it.
//   D7  THE BLOCK-BODIED ROW MAPPER IS RESOLVED, NOT MERELY ABSENT. A writer the
//       scanner cannot resolve is an offender, so "unstamped: 0" is only worth
//       something if the scan can actually see through every fan-out shape in the
//       tree. `lib/social/orchestrate-social-preset-publish.ts` uses `.map(x => {
//       … return {…} })`, which the wave-23 scanner could not follow — it called
//       a correctly-stamped writer unprovable.

const W24_TABLES = [
  "smart_assistant_suggestions",
  "sequence_step_executions",
  "open_house_attendees",
  "cron_execution_logs",
  "social_posts",
  "system_health_checks",
] as const

/** A2's reason, per table and file: D1 is green against a file with no writers left. */
const W24_WRITER_FLOORS: Array<{ file: string; table: string; floor: number }> = [
  // lane 92A: the reply-draft generator moved to a lib core (the action is its gated door)
  { file: "lib/ai-reply-coach/reply-draft-core.ts", table: "smart_assistant_suggestions", floor: 1 },
  { file: "lib/fatigue/fatigue-calculator.ts", table: "smart_assistant_suggestions", floor: 1 },
  { file: "lib/property-alerts/alert-notifier.ts", table: "smart_assistant_suggestions", floor: 1 },
  // floor 4 → 5 (wave 153, lane 153S: a crashed step now writes an awaiting-recovery row instead of being dropped as failed).
  // A floor only TIGHTENS: at 4 the "writer removed" control (42) stayed green against five live writers.
  { file: "lib/campaign-sequences/step-executor.ts", table: "sequence_step_executions", floor: 5 },
  // DELIBERATE LIST UPDATE (wave 146, lane 146G — owner ruling 15). open-house-automation.ts held TWO
  // open_house_attendees writers: recordVisitor and a twin checkInAttendee with no importer, which defaulted
  // tcpa_consent to true. The twin is RETIRED with its eight-step proof (scripts/manager-duplicate-proof-guard.ts,
  // row checkInAttendee) and a tombstone naming app/actions/seller-open-house.ts:661. The check-in writer did not
  // "disappear rather than being stamped": it is the kiosk check-in in seller-open-house.ts, whose floor below now
  // holds it (event-derived brokerage_id at the top level of the row).
  { file: "app/actions/open-house-automation.ts", table: "open_house_attendees", floor: 1 },
  { file: "app/actions/seller-open-house.ts", table: "open_house_attendees", floor: 1 },
  { file: "lib/kernel/cron-logging.ts", table: "cron_execution_logs", floor: 2 },
  // DELIBERATE LIST UPDATE (dead-import tranche). `app/api/cron/health-check/
  // route.ts` no longer writes `cron_execution_logs` at all — its two hand-rolled
  // inserts were a DUPLICATE of the kernel path and are deleted in favour of it
  // (createCronRunContextAction / recordCronStartAction / recordCronSuccessAction
  // / recordCronFailureAction, all four of which that file already imported and
  // called none of). The writers did not "disappear rather than being stamped",
  // which is what this floor exists to catch: they MOVED onto
  // lib/kernel/cron-logging.ts, whose own floor of 2 above is what now holds
  // them — and the kernel additionally stamps cron_health_snapshot and fires
  // CRON_FAILED, neither of which the deleted inserts did.
  { file: "app/api/cron/contact-enrichment/route.ts", table: "cron_execution_logs", floor: 1 },
  { file: "lib/social/orchestrate-social-preset-publish.ts", table: "social_posts", floor: 1 },
  // MOVED, not lost (wave 148 integrator): createSocialPost's two social_posts writers (the held draft and the scheduled row) now live in
  // lib/social/create-social-post-draft.ts createSocialPostDraft — the writer with an explicit actor the orchestrator can call without a
  // session; app/actions/social-publishing.ts is its session door and writes no social_posts row of its own. The floor follows the survivor.
  { file: "lib/social/create-social-post-draft.ts", table: "social_posts", floor: 2 },
  { file: "app/api/cron/health-check/route.ts", table: "system_health_checks", floor: 1 },
]

/**
 * THE ONLY WAVE-24 SITES ALLOWED TO STAMP `brokerage_id: null` ON PURPOSE.
 *
 * Three writes, two files, one class: the run swept EVERY brokerage, so no
 * brokerage is what it is about. `contact-enrichment` iterates every active
 * tenant and reports their sum; `health-check` polls `service_status` for all of
 * them, once on the success path and once from the OUTER CATCH — where the
 * failure can fire before any service row is even known.
 *
 * Defensible rather than lost, and D5 is what keeps that true: both platform
 * readers of this ledger carry NO brokerage predicate, so these rows are read by
 * the surface that should see a platform-wide run. The per-tenant findings of
 * both crons are written elsewhere and ARE stamped — `system_health_checks` rows
 * carry each `service_status` row's own brokerage.
 *
 * Note what is NOT here: `lib/kernel/cron-logging.ts`. Its `?? null` is the
 * absence of a tenant the CALLER declared, not a decision this file makes — D6
 * asserts it carries the input, and a bare `null` there would be a stray.
 */
// DELIBERATE LIST UPDATE (dead-import tranche): `app/api/cron/health-check/
// route.ts` is removed because it no longer stamps anything on this table — both
// of its untenanted inserts moved onto lib/kernel/cron-logging.ts, which reaches
// the same null through `input.brokerage_id ?? null` (the absence of a tenant the
// CALLER declared, which is why that file is deliberately NOT on this list — see
// the note above). D4's "allow-listed site no longer writes untenanted" arm is
// exactly the prompt for this edit, and this is the edit it asked for.
const W24_EXPLICIT_NULL_TENANT_SITES: ReadonlySet<string> = new Set([
  "app/api/cron/contact-enrichment/route.ts",
])

interface TenantReaderCase {
  label: string
  file: string
  table: string
  fn: string
  /**
   * False ONLY where the read is built in stages (`let q = supabase.from(…)` …
   * `const { data, error } = await q`), which the walk-back to the owning
   * assignment cannot see. Asserting it there would report the PREVIOUS
   * statement's bindings — a false GREEN on the exact property being asserted,
   * which is worse than no assertion. The predicate is still asserted.
   */
  assertError: boolean
}

/** The readers that decide whether a stamped row is worth anything. */
const W24_READERS: TenantReaderCase[] = [
  {
    label: "the contact copilot suggestion queue",
    file: "app/actions/contact-details.ts",
    table: "smart_assistant_suggestions",
    fn: "getContactCopilotSuggestions",
    // Staged query builder — see TenantReaderCase.assertError. The real read IS
    // destructured (`const { data, error } = await query`).
    assertError: false,
  },
  {
    label: "the channel-order learner",
    file: "lib/campaign-sequences/channel-order-runner.ts",
    table: "sequence_step_executions",
    fn: "runChannelOrderLearning",
    assertError: true,
  },
  {
    label: "the open-house attendee scorer",
    file: "app/actions/seller-open-house.ts",
    table: "open_house_attendees",
    fn: "endOpenHouseEvent",
    assertError: true,
  },
  {
    label: "the broker cron-run history",
    file: "app/actions/system-health.ts",
    table: "cron_execution_logs",
    fn: "getCronExecutionLogs",
    assertError: true,
  },
  {
    label: "the service health history",
    file: "app/actions/system-health.ts",
    table: "system_health_checks",
    fn: "getServiceHealthHistory",
    assertError: true,
  },
  {
    label: "the social-post brand-compliance ownership check",
    file: "app/actions/social/generate-social-post.ts",
    table: "social_posts",
    fn: "stampPostBrandCompliance",
    assertError: true,
  },
]

/**
 * The two readers of `cron_execution_logs`. Asserted to scope DISJUNCTIVELY —
 * own tenant OR untenanted platform sweep — see D5. (`system-health.ts:
 * getCronExecutionLogs` was already scoped and is not one of these two.)
 */
const W24_PLATFORM_READERS: Array<{ label: string; file: string; fn: string }> = [
  { label: "getCronHealth (7-day run/failure counts)", file: "app/actions/pl-truth-engine.ts", fn: "getCronHealth" },
  { label: "loadScrapingDiagnostics (cron run history)", file: "lib/kernel/scraping.ts", fn: "loadScrapingDiagnostics" },
]

const PRESET_FANOUT = "lib/social/orchestrate-social-preset-publish.ts"

// ─────────────────────────────────────────────────────────────────────────────
// D1 — zero baseline across all six wave-24 tables
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyFourInsertsStampTenant(): boolean {
  const offenders: string[] = []
  let total = 0
  for (const table of W24_TABLES) {
    for (const f of filesTouchingProd(table)) {
      if (!existsSync(resolve(ROOT, f))) continue
      for (const s of insertSites(f, table)) {
        total++
        if (!s.hasObjectArg) {
          offenders.push(`${f}:${s.line} ${table} (insert argument resolves to no object literal — cannot prove the stamp)`)
          continue
        }
        if (!s.keys.includes("brokerage_id")) offenders.push(`${f}:${s.line} ${table}`)
      }
    }
  }
  return check(
    `D1  all ${total} insert site(s) across ${W24_TABLES.length} wave-24 table(s) declare brokerage_id at the TOP LEVEL of the row`,
    offenders.length === 0,
    offenders.length === 0 ? "" : `unstamped: ${offenders.join(", ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// D2 — the wave-24 writers still exist
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyFourWritersStillExist(): boolean {
  const short: string[] = []
  for (const { file, table, floor } of W24_WRITER_FLOORS) {
    const n = existsSync(resolve(ROOT, file)) ? insertSites(file, table).length : 0
    if (n < floor) short.push(`${file} ${table}: ${n} < ${floor}`)
  }
  return check(
    `D2  every wave-24 writer still exists (${W24_WRITER_FLOORS.length} table/file floors)`,
    short.length === 0,
    short.length === 0 ? "" : `writers disappeared rather than being stamped — ${short.join("; ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// D3 — every confirmed reader still narrows, and reads its error
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyFourReadersNarrow(): boolean {
  let all = true
  for (const r of W24_READERS) {
    const chain = tableChain(r.file, r.table, r.fn)
    if (!chain) {
      all = check(`D3  ${r.label} read found`, false, `no ${r.table} read found in ${r.fn} (${r.file})`) && all
      continue
    }
    const v = brokeragePredicateVerdict(chain)
    all = check(`D3  ${r.label} ANDs a brokerage predicate on ${r.table} (${r.fn})`, v.narrowed, v.detail) && all
    if (!r.assertError) continue
    const e = destructuresError(chain.src, chain.fromIndex)
    all = check(
      `D3  ${r.label} destructures \`error\` (supabase-js RESOLVES a refusal — it must not read as "nothing there")`,
      e.ok,
      e.ok ? "" : `bindings were: {${e.bindings.trim()}}`,
    ) && all
  }
  return all
}

// ─────────────────────────────────────────────────────────────────────────────
// D4 — the untenanted cron rows are exactly the defended ones
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyFourExplicitNullsAreAllowListed(): boolean {
  const found = new Set<string>()
  const strays: string[] = []
  for (const table of W24_TABLES) {
    for (const f of filesTouchingProd(table)) {
      if (!existsSync(resolve(ROOT, f))) continue
      for (const s of insertSites(f, table)) {
        const stamp = s.props.find((p) => p.key === "brokerage_id")
        if (!stamp) continue
        if (!/^null$/.test(stamp.value.trim())) continue
        found.add(f)
        if (!W24_EXPLICIT_NULL_TENANT_SITES.has(f)) strays.push(`${f}:${s.line} ${table}`)
      }
    }
  }
  const missing = [...W24_EXPLICIT_NULL_TENANT_SITES].filter((f) => !found.has(f))
  const ok = strays.length === 0 && missing.length === 0
  return check(
    `D4  exactly the ${W24_EXPLICIT_NULL_TENANT_SITES.size} defended file(s) stamp \`brokerage_id: null\` on purpose`,
    ok,
    ok
      ? ""
      : [
          strays.length ? `NEW untenanted write not on the allow-list: ${strays.join(", ")}` : "",
          missing.length ? `allow-listed site no longer writes untenanted (update the list deliberately): ${missing.join(", ")}` : "",
        ].filter(Boolean).join(" · "),
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// D5 — D4's defence: the platform readers carry NO brokerage predicate
// ─────────────────────────────────────────────────────────────────────────────
function assertPlatformCronReadersStayCrossTenant(): boolean {
  let all = true
  for (const p of W24_PLATFORM_READERS) {
    const chain = tableChain(p.file, "cron_execution_logs", p.fn)
    if (!chain) {
      all = check(`D5  ${p.label} read found`, false, `no cron_execution_logs read found in ${p.fn} (${p.file})`) && all
      continue
    }
    // The read is built across TWO statements (`runsBase`/`cronBase`, then a
    // ternary that applies the scope), so the chain walker alone cannot see the
    // `.or()`. Follow one hop through the local binding by reading the whole
    // function body — the same move W6 makes for the agents-class detector.
    const span = functionBody(chain.src, p.fn)
    const body = span ? chain.src.slice(span[0], span[1]) : ""

    // The CONSTRUCT, not a spelling: a disjunction that admits the untenanted
    // sweep AND the caller's own tenant. Both terms are required — either one
    // alone is a different (and wrong) policy.
    const admitsPlatformSweep = /brokerage_id\.is\.null/.test(body)
    const admitsOwnTenant = /brokerage_id\.eq\./.test(body)
    const isDisjunction = /\.or\s*\(/.test(body)

    // An `.eq("brokerage_id", …)` in the CHAIN is the specific regression this
    // guards: `NULL = <uuid>` is NULL, so it would hide every platform sweep
    // from the only surface that reports them. `.or` is not in CONJUNCTIVE, and
    // the scope string carries no quoted "brokerage_id", so the disjunctive form
    // cannot trip this by accident.
    const conjunctive = chain.links.some((l) => CONJUNCTIVE.has(l.method) && /["']brokerage_id["']/.test(l.args))

    const scoped = isDisjunction && admitsPlatformSweep && admitsOwnTenant && !conjunctive
    all = check(
      `D5  ${p.label} scopes cron_execution_logs DISJUNCTIVELY — own tenant OR untenanted platform sweep, never another tenant's`,
      scoped,
      scoped
        ? ""
        : conjunctive
          ? "a CONJUNCTIVE brokerage predicate appeared here. `NULL = <uuid>` is NULL, so every untenanted platform sweep — which is all 130 of them, since no cron route passes a brokerage_id and a Vercel cron fires once platform-wide — just went dark on the only surface that reports it. The scope must be `.or(brokerage_id.is.null, brokerage_id.eq.<tenant>)`, which is exactly what this table's SELECT policy computes"
          : !isDisjunction
            ? "no `.or()` scope found: this reader uses a service client, so RLS is NOT the enforcement here and an unscoped read shows a broker_admin every other tenant's cron job names and failure text"
            : `the disjunction is incomplete (admits platform sweep: ${admitsPlatformSweep}, admits own tenant: ${admitsOwnTenant}) — both terms are required, and dropping either one silently changes who sees what`,
    ) && all
  }
  return all
}

// ─────────────────────────────────────────────────────────────────────────────
// D6 — createCronRunContext stamps the tenant it was GIVEN
// ─────────────────────────────────────────────────────────────────────────────
function assertCronContextCarriesItsInputTenant(): boolean {
  const file = "lib/kernel/cron-logging.ts"
  const sites = existsSync(resolve(ROOT, file)) ? insertSites(file, "cron_execution_logs") : []
  const carriers = sites.filter((s) => {
    const stamp = s.props.find((p) => p.key === "brokerage_id")
    return stamp ? /\binput\s*\.\s*brokerage_id\b/.test(stamp.value) : false
  })
  return check(
    `D6  both cron-kernel writers stamp the tenant their INPUT declared (found ${carriers.length}/${sites.length})`,
    carriers.length === sites.length && sites.length >= 2,
    carriers.length === sites.length && sites.length >= 2
      ? ""
      : "the accepted `brokerage_id` is being dropped again — CreateCronRunContextInput has always carried it and the row never did, which is why the broker health page could not show a scoped run",
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// D7 — the block-bodied row mapper is RESOLVED, not merely absent
// ─────────────────────────────────────────────────────────────────────────────
function assertBlockBodiedRowMapperResolves(): boolean {
  const sites = existsSync(resolve(ROOT, PRESET_FANOUT)) ? insertSites(PRESET_FANOUT, "social_posts") : []
  const resolved = sites.filter((s) => s.hasObjectArg && s.viaRowMapper)
  return check(
    `D7  the \`.map(x => { … return {…} })\` fan-out in ${PRESET_FANOUT} RESOLVES to its row object (${resolved.length}/${sites.length})`,
    sites.length >= 1 && resolved.length === sites.length,
    sites.length === 0
      ? "the fan-out writer is gone — D1's zero baseline no longer proves the block-body shape can be seen at all"
      : "a correctly-stamped writer is unprovable again: the scan cannot follow a BLOCK arrow body to its `return {…}`, and D1 reports it as an offender rather than reading it",
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 25 — `activities`: the net, and the two holes in it
// ═════════════════════════════════════════════════════════════════════════════
//
// `activities` is the heaviest remaining table by a factor of ten — 42 unstamped
// sites of 193, with 28 brokerage-equality readers — and it was ABSENT from every
// earlier heaviest-first list, because it is trigger-covered and each census
// bucketed it as netted and stopped looking. So the question here was never "is it
// unstamped". It was WHICH SHAPES THE NET MISSES.
//
// ── THE NET ─────────────────────────────────────────────────────────────────
//
//   activities_set_brokerage()  -- BEFORE INSERT, SECURITY INVOKER (prosecdef = false)
//   IF NEW.brokerage_id IS NULL THEN
//     contact_id → contacts | entity_type='contact' → contacts
//     listing_id → listings | entity_type='listing' → listings
//     transaction_id → transactions | entity_type='transaction' → transactions
//     agent_id → agents | agent_user_id → users
//   END IF
//
// ── THE CORRECTION THAT REFRAMES THE WHOLE TABLE ────────────────────────────
//
// `activities.brokerage_id` is **NOT NULL**, with no default. Verified live, and
// there are zero NULL rows in the table because there cannot be one.
//
// So this is NOT the wave-21/22/23 class. There is no untenanted row for a
// reader's `NULL = <uuid>` to hide, because the row never lands: where the trigger
// resolves nothing the insert is REFUSED, **SQLSTATE 23502**. The failure mode is
// a silently-refused WRITE, not a silently-invisible ROW — and supabase-js
// RESOLVES a refused query, so a writer that does not destructure `error` (or one
// wrapped in a `try/catch`, which catches nothing) reports success over a row that
// was never written. Every fix in this wave therefore stamps AND reads its result.
//
// ── HOLE 1: BRANCH GAP ──────────────────────────────────────────────────────
//
// The row sets none of the eight anchors. Found and fixed:
//
//   · `lib/lead-governance/sla-monitor.ts:logEscalation`  — NO ANCHOR AT ALL.
//     Every lead SLA-breach escalation ever raised was refused 23502. The row did
//     not even reference the lead; `leadId` appeared only in its log lines.
//   · `lib/lead-readiness/readiness-logger.ts`            — `entity_type: "lead"`,
//     and there is no `lead` branch. The tenant was ALREADY being resolved four
//     lines above for the automation_errors fallback and simply never reached the
//     row it was about.
//   · `lib/brand-template-registry/registry-logger.ts` ×3 — `entity_type:
//     "content"`, whose only other possible anchor was `agent_user_id: userId`, an
//     OPTIONAL parameter the single live caller (`app/dashboard/admin/brand/
//     brand-client.tsx:302,310,363`) does not pass. The brand compliance history
//     panel at `app/dashboard/admin/brand/page.tsx:47` has been rendering an empty
//     list because no row was ever written, not because nothing was validated.
//   · `app/actions/documents.ts:askDocumentQuestion`      — `entity_type:
//     "document"`, no branch, and `.then(() => {}, () => {})` swallowing both the
//     refusal and its error.
//   · `app/api/cron/referral-asks/route.ts`               — a CONDITIONAL gap: the
//     trigger's `contact_id`/`agent_id` branches do resolve on this cron's service
//     client, but BOTH columns are nullable on `transactions`, so a closed deal
//     carrying neither is refused. Stamped from the transaction's own brokerage,
//     the one anchor that cannot go missing.
//
// ── HOLE 2: SECURITY INVOKER ────────────────────────────────────────────────
//
// The anchor IS set, but the lookup runs under the INSERTING CALLER'S RLS. A
// service client bypasses RLS and the trigger works; a session client that cannot
// read the anchor row gets nothing. `contacts` is where this bites: a
// `user_type = 'agent'` caller has `agent_read_own_contacts` and NOTHING WIDER —
// only the contacts assigned to their own `agents.id`.
//
// AND THE CHAIN IS ELSIF, which is what makes it sharp. A branch that MATCHES but
// RESOLVES TO NOTHING stops the chain; it does not fall through to a later anchor
// the caller COULD have read. Proven live: a row carrying BOTH `contact_id` (not
// readable by the caller) and `listing_id` (readable — `listings` RLS is
// brokerage-wide) is refused 23502, while the identical row with an explicit stamp
// lands and RLS admits it.
//
//   · `app/actions/cma-presentation/net-sheet-calculator.ts` ×2 — session client,
//     `contact_id` set, and the action never reads `contacts` at all so nothing
//     establishes the caller can see the seller it is writing about.
//   · `app/actions/ai-voice-transcription.ts`               — session client, and
//     the contact read that WOULD have established it did not destructure `error`,
//     so a refusal read as "no details" and the action continued.
//
// ── AND THE THIRD ANSWER: THE SITE IS FINE ──────────────────────────────────
//
// 32 of the 42 are ALREADY COVERED and are deliberately left alone. Stamping a
// covered site is churn. They divide cleanly, and E2/E5 pin the division so a new
// writer cannot join either group quietly:
//
//   · 22 sites in 10 files use a SERVICE client with a `contacts`/`listings`
//     anchor — RLS is bypassed, the trigger resolves, there is nothing to do.
//   · 10 sites in 7 files use a SESSION client but their anchor is PROVEN
//     READABLE on every path that reaches the insert: an early-return guard on the
//     same row (`presentation-assembler`, `voice-call-bridge`, `credit-copilot`),
//     or an anchor that is the CALLER THEMSELVES (`require-admin-maintenance-
//     access` and `rbac` stamp `agent_user_id = user.id`; `approval-logger` stamps
//     the caller's own `agents.id`), or an already-present conditional spread that
//     every caller fills (`generation-logger`).
//
// `app/actions/seller-listing/execution-engine.ts:70` is the table's one
// UNRESOLVED site. Read rather than guessed: it is a `logLifecycleActivity(supabase,
// row)` helper, and all 18 of its callers pass `brokerage_id: brokerageId`. E6
// asserts that, because the helper is the only thing standing between those 18
// rows and this table.
//
//   E1  THE TEN REPAIRED SITES STILL STAMP. Not a whole-table zero baseline —
//       that would be WRONG here and would push 32 covered writers into pointless
//       churn. Per-file floors, like D2, on the sites this wave actually fixed.
//   E2  THE TRIGGER-COVERED SET IS EXACTLY THE 32 NAMED SITES. D4's allow-list
//       shape, and for D4's reason: "the trigger handles it" depends on the anchor
//       AND the client, neither of which the scanner can see, so the judgement is
//       pinned per site and a NEW unstamped `activities` writer fails until
//       someone makes the same judgement out loud.
//   E3  EVERY ALLOW-LISTED SITE ACTUALLY CARRIES AN ANCHOR THE TRIGGER CAN MATCH.
//       This is the structural form of HOLE 1 and the assertion that would have
//       caught `sla-monitor` on the day it was written: a row on the covered list
//       whose object declares none of the eight anchors is a branch gap, whatever
//       anyone believed when they added it.
//   E4  THE READERS STILL NARROW, AND READ THEIR ERROR. A stamped row is worth
//       exactly what the surfaces reading it compare.
//   E5  THE SERVICE-CLIENT HALF OF E2 REALLY USES A SERVICE CLIENT. `contacts`
//       RLS is why those 22 sites are safe and the two net-sheet sites were not;
//       the day one of those files switches to `createClient` the coverage claim
//       is void.
//   E6  THE UNRESOLVED HELPER'S CALLERS ALL STAMP. What the scanner cannot see,
//       assert about the callers it can.
//   E7  ONE LEAD RESOLVER, NOT MANY. `readiness-logger` carried a private copy
//       that `sla-monitor` was about to become the second of.

/**
 * THE ONLY `activities` INSERT SITES ALLOWED TO CARRY NO `brokerage_id`.
 *
 * Every entry is a site where `activities_set_brokerage` DOES resolve, verified by
 * reading the anchor and the client. `file → number of covered sites`, so a NEW
 * writer in an already-listed file fails too.
 *
 * `service` means the file builds its client with `createServiceClient` — RLS is
 * bypassed and the trigger's anchor lookup cannot be refused (E5 asserts it).
 * `session` means the anchor is proven readable another way; the reason is
 * recorded per entry because nothing in the source states it.
 */
const W25_TRIGGER_COVERED: ReadonlyArray<{ file: string; sites: number; client: "service" | "session"; why: string }> = [
  // ── SERVICE CLIENT: RLS bypassed, so every anchor lookup resolves. ──────────
  { file: "lib/buyer-execution/governance-guards.ts", sites: 2, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-execution/rollback-handler.ts", sites: 1, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-lifecycle/extensions/contact-lifecycle-sync.ts", sites: 4, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-lifecycle/extensions/expiration-handler.ts", sites: 3, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-lifecycle/extensions/multi-offer-guards.ts", sites: 2, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-lifecycle/extensions/recovery-paths.ts", sites: 2, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-lifecycle/extensions/sla-metadata.ts", sites: 3, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-lifecycle/financial-verification.ts", sites: 1, client: "service", why: "entity_type 'contact' + entity_id" },
  { file: "lib/buyer-search/search-logger.ts", sites: 2, client: "service", why: "entity_type 'contact' + entity_id" },
  // `lib/property-matching/match-logger.ts` (2 sites) WAS HERE AND IS DELIBERATELY GONE (wave 155, lane 155R19, verified
  // live 2026-11-20): `entity_type 'listing'` never made the trigger resolve for these rows — every buyer-match signal was
  // REFUSED 23502 and nobody read it. Both writers now stamp `brokerage_id: tenant.brokerageId` (a REQUIRED tenant from the
  // gated caller), so they are not trigger-covered; they moved to W25_REPAIRED (E1) with floor 2.
  // ── SESSION CLIENT: the anchor is readable by THIS caller, established here. ─
  {
    file: "app/actions/cma-presentation/presentation-assembler.ts",
    sites: 3,
    client: "session",
    why: "both `listing` and `contact` are read with .single() and the action RETURNS EARLY on either being absent, so reaching the insert proves this caller can read the anchor the trigger will read",
  },
  {
    file: "app/actions/credit-copilot.ts",
    sites: 1,
    client: "session",
    why: "the contact arrives JOINED onto the account row (`.select(\"*, contact:contacts(*)\")`) under this same session, and is dereferenced before the insert — so it was readable",
  },
  // `app/actions/voice-call-bridge.ts` (1 site) WAS HERE AND IS DELIBERATELY GONE (wave 159, lane 159E1 — bridge-call P0): the
  // whisper bridge's activity row moved with the dial into the voice chokepoint (lib/voice/twilio-outbound.ts
  // placeWhisperBridgeCall), where it is written on the SERVICE client and stamps `brokerage_id: viewer.brokerageId` (the
  // session tenant) — not trigger-covered; held stamped by W25_REPAIRED (E1) below, floor 1. The door's other writer
  // (triggerAiVoiceCall) already stamps.
  {
    file: "lib/auth/require-admin-maintenance-access.ts",
    sites: 1,
    client: "session",
    why: "the anchor is the CALLER: `agent_user_id: user.id`, and `users` RLS admits `id = auth.uid()` unconditionally",
  },
  // `lib/approval-workflow/approval-logger.ts` (1 site) WAS HERE AND IS DELIBERATELY GONE (wave 155, lanes 155R19/155R17):
  // the approval signal was refused 23502 too; the row now stamps `brokerage_id: params.brokerage_id` (REQUIRED, refused
  // when absent) and the module lost its "use server" doors. Not trigger-covered any more — moved to W25_REPAIRED (E1), floor 1.
  {
    file: "lib/content-generation/generation-logger.ts",
    sites: 2,
    client: "session",
    why: "carries `...(params.brokerage_id ? { brokerage_id } : {})` and every caller in content-generation-engine.ts passes `brokerage_id: auth.brokerageId`; the agent_id/agent_user_id anchors are the caller's own besides",
  },
  // `lib/security/rbac.ts` WAS HERE AND IS DELIBERATELY GONE (wave 27).
  //
  // Its entry existed to record a defect it was not yet authorised to fix: the
  // audit insert was never awaited and never `.then()`ed, and a PostgrestBuilder
  // only issues its request from `then()`, so it had never written a row at all.
  // The owner ruled — log DENIALS only — so the write now fires, and it stamps
  // the tenant explicitly rather than leaning on the trigger. A file that stamps
  // is not trigger-covered, so keeping it allow-listed would make E2 assert a
  // reliance that no longer exists.
  //
  // The old note also said "five audit call sites". There are SIX (rbac.ts
  // lines 39/55/67/78 permission_check, 106 access_granted, 125 access_revoked);
  // the wrong count had propagated into manager-registry.ts as well.
]

/** E1's floors — the sites this wave repaired, per file. */
const W25_REPAIRED: ReadonlyArray<{ file: string; floor: number }> = [
  { file: "lib/lead-governance/sla-monitor.ts", floor: 1 },
  { file: "lib/lead-readiness/readiness-logger.ts", floor: 1 },
  { file: "lib/brand-template-registry/registry-logger.ts", floor: 3 },
  { file: "app/actions/documents.ts", floor: 1 },
  { file: "app/api/cron/referral-asks/route.ts", floor: 1 },
  { file: "app/actions/cma-presentation/net-sheet-calculator.ts", floor: 2 },
  { file: "app/actions/ai-voice-transcription.ts", floor: 1 },
  // wave 155 (lane 155R19): left the trigger-covered list because they now stamp — E1 holds them stamped from here on.
  { file: "lib/property-matching/match-logger.ts", floor: 2 },
  { file: "lib/approval-workflow/approval-logger.ts", floor: 1 },
  // wave 159 (lane 159E1): the whisper bridge's activity row, moved from app/actions/voice-call-bridge.ts — stamps the session tenant.
  { file: "lib/voice/twilio-outbound.ts", floor: 1 },
]

/**
 * The eight anchors `activities_set_brokerage` can actually match, as they appear
 * in a row object. `entity_type` counts only when its literal value is one of the
 * three the trigger tests — `entity_type: "lead"` is the branch gap, not an anchor.
 */
const W25_ANCHOR_KEYS = ["contact_id", "listing_id", "transaction_id", "agent_id", "agent_user_id"] as const
const W25_ANCHOR_ENTITY_TYPES = ["contact", "listing", "transaction"]

/** A sample of the 28 brokerage-equality readers — the surfaces a stamped row reaches. */
const W25_READERS: TenantReaderCase[] = [
  {
    label: "the contact activity timeline",
    file: "lib/kernel/crm.ts",
    table: "activities",
    fn: "loadContactWorkspace",
    // Destructured inside a `Promise.all([...])` array whose bindings the
    // walk-back to the owning assignment cannot attribute — asserting it here
    // would report a NEIGHBOURING read's bindings, which is the false GREEN wave
    // 24 caught. The predicate is still asserted.
    assertError: false,
  },
  { label: "the compliance flag dashboard", file: "app/actions/compliance/dashboard.ts", table: "activities", fn: "getComplianceDashboard", assertError: true },
  { label: "the transaction-parties idempotency gate", file: "lib/notifications/notify-helpers.ts", table: "activities", fn: "notifyTransactionParties", assertError: true },
  { label: "the buyer-match signal history", file: "app/actions/property-buyer-matching.ts", table: "activities", fn: "getListingMatchHistory", assertError: true },
]

/**
 * The `activities` insert sites the ASSERTION-SIDE scanner cannot resolve —
 * `.insert(identifier)` where the row is a `const` bound above. The enumerate
 * mode at the foot of this file DOES resolve them (that is why it reports 42, not
 * 45); `insertSites()` does not, and inventing a second resolution here is how
 * five false-positive families were born in this sequence.
 *
 * So they are pinned instead, each READ BY HAND, and E2b fails on a fifth:
 *
 *   · `app/actions/offers/present-to-seller.ts`              `const notification = { brokerage_id: listing.brokerage_id, … }` — stamped
 *   · `app/actions/voice-assistant/core/emit-audit-event.ts` `const activity: any = { brokerage_id, … }`                      — stamped
 *   · `app/components/action-framework/task-note-creator.tsx` `const activityData = { brokerage_id: agent.brokerage_id, … }`  — stamped
 *   · `app/actions/seller-listing/execution-engine.ts`        the logLifecycleActivity helper                                 — E6 owns it
 */
const W25_SCANNER_UNRESOLVABLE: ReadonlyArray<{ file: string; sites: number }> = [
  { file: "app/actions/offers/present-to-seller.ts", sites: 1 },
  { file: "app/actions/voice-assistant/core/emit-audit-event.ts", sites: 1 },
  { file: "app/components/action-framework/task-note-creator.tsx", sites: 1 },
  { file: "app/actions/seller-listing/execution-engine.ts", sites: 1 },
]

const W25_UNRESOLVED_HELPER = "app/actions/seller-listing/execution-engine.ts"
const W25_TENANT_RESOLVER = "lib/activities/activity-tenant.ts"

/** Every `activities` insert site in app/ or lib/, with its file. */
function activitiesSites(): Array<{ file: string; site: InsertSite }> {
  const out: Array<{ file: string; site: InsertSite }> = []
  for (const f of filesTouchingProd("activities")) {
    if (!existsSync(resolve(ROOT, f))) continue
    for (const s of insertSites(f, "activities")) out.push({ file: f, site: s })
  }
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// E1 — the ten repaired sites still stamp
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyFiveRepairsStampTenant(): boolean {
  const all = activitiesSites()
  const offenders: string[] = []
  let stamped = 0
  for (const { file, floor } of W25_REPAIRED) {
    const mine = all.filter((a) => a.file === file && a.site.hasObjectArg)
    const bare = mine.filter((a) => !a.site.keys.includes("brokerage_id"))
    stamped += mine.length - bare.length
    // BOTH halves matter. The floor alone is satisfied by a file that keeps one
    // stamped writer and loses the repaired one; the zero-bare check alone is
    // satisfied by a file whose writers were deleted rather than fixed. This is
    // D2's lesson applied per file.
    if (mine.length < floor) {
      offenders.push(`${file}: ${mine.length} resolvable site(s) < ${floor} — the repaired writer is GONE, not fixed`)
    }
    if (bare.length > 0) {
      offenders.push(`${file}: ${bare.length} site(s) unstamped again (${bare.map((b) => b.site.line).join(", ")})`)
    }
  }
  return check(
    `E1  all ${stamped} activities insert site(s) across the ${W25_REPAIRED.length} repaired file(s) declare brokerage_id at the TOP LEVEL of the row, and none has gone bare`,
    offenders.length === 0,
    offenders.length === 0
      ? ""
      : `a wave-25 repair regressed — these rows go back to relying on a trigger branch that does not exist for them, and activities.brokerage_id is NOT NULL so they are REFUSED 23502, not written untenanted: ${offenders.join("; ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// E2 — the trigger-covered set is EXACTLY the named sites
// ─────────────────────────────────────────────────────────────────────────────
function assertTriggerCoveredSetIsExact(): boolean {
  const expected = new Map(W25_TRIGGER_COVERED.map((c) => [c.file, c.sites]))
  const actual = new Map<string, number>()
  for (const { file, site } of activitiesSites()) {
    // Sites this scanner cannot resolve are NOT counted as unstamped here —
    // that is the false-red family this sequence has been bitten by five times.
    // E2b pins them by name instead, and E6 reads the helper's callers.
    if (!site.hasObjectArg) continue
    if (site.keys.includes("brokerage_id")) continue
    actual.set(file, (actual.get(file) ?? 0) + 1)
  }

  const strays: string[] = []
  const drifted: string[] = []
  for (const [file, n] of actual) {
    if (!expected.has(file)) strays.push(`${file} (${n} site(s))`)
    else if (expected.get(file) !== n) drifted.push(`${file}: ${n} unstamped, allow-list says ${expected.get(file)}`)
  }
  const gone = [...expected.keys()].filter((f) => !actual.has(f))

  const ok = strays.length === 0 && drifted.length === 0 && gone.length === 0
  const total = [...expected.values()].reduce((a, b) => a + b, 0)
  return check(
    `E2  exactly the ${total} allow-listed activities site(s) across ${expected.size} file(s) rely on the trigger instead of stamping`,
    ok,
    ok
      ? ""
      : [
          strays.length
            ? `NEW unstamped activities writer not on the covered list: ${strays.join(", ")} — decide out loud whether its anchor and its client actually make the trigger resolve, because if they do not the insert is REFUSED 23502 and nothing will say so`
            : "",
          drifted.length ? `covered-site count changed: ${drifted.join("; ")}` : "",
          gone.length ? `allow-listed file no longer has an unstamped site (update the list deliberately): ${gone.join(", ")}` : "",
        ].filter(Boolean).join(" · "),
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// E2b — the sites this scanner cannot resolve are exactly the four read by hand
// ─────────────────────────────────────────────────────────────────────────────
function assertUnresolvableActivitiesSitesArePinned(): boolean {
  const expected = new Map(W25_SCANNER_UNRESOLVABLE.map((c) => [c.file, c.sites]))
  const actual = new Map<string, number>()
  for (const { file, site } of activitiesSites()) {
    if (site.hasObjectArg) continue
    actual.set(file, (actual.get(file) ?? 0) + 1)
  }
  const strays: string[] = []
  const drifted: string[] = []
  for (const [file, n] of actual) {
    if (!expected.has(file)) strays.push(`${file} (${n} site(s))`)
    else if (expected.get(file) !== n) drifted.push(`${file}: ${n}, pinned at ${expected.get(file)}`)
  }
  const gone = [...expected.keys()].filter((f) => !actual.has(f))
  const ok = strays.length === 0 && drifted.length === 0 && gone.length === 0
  const total = [...expected.values()].reduce((a, b) => a + b, 0)
  return check(
    `E2b exactly the ${total} pinned activities site(s) resolve to no object literal for this scanner (each one read by hand)`,
    ok,
    ok
      ? ""
      : [
          strays.length
            ? `a NEW \`.insert(<identifier>)\` on activities the assertion scanner cannot see through: ${strays.join(", ")} — READ IT, do not assume either way. E2's zero-unstamped claim covers only the sites it can resolve, so an unpinned one is an unmeasured one`
            : "",
          drifted.length ? `pinned count changed: ${drifted.join("; ")}` : "",
          gone.length ? `pinned site became resolvable (drop it from the list deliberately): ${gone.join(", ")}` : "",
        ].filter(Boolean).join(" · "),
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// E3 — every allow-listed site carries an anchor the trigger can match
// ─────────────────────────────────────────────────────────────────────────────
function assertTriggerCoveredSitesCarryAnAnchor(): boolean {
  const covered = new Set(W25_TRIGGER_COVERED.map((c) => c.file))
  const gaps: string[] = []
  let checked = 0
  for (const { file, site } of activitiesSites()) {
    if (!covered.has(file)) continue
    if (!site.hasObjectArg) continue
    if (site.keys.includes("brokerage_id")) continue
    checked++

    const hasColumnAnchor = W25_ANCHOR_KEYS.some((k) => {
      const p = site.props.find((q) => q.key === k)
      // `agent_id: null` is not an anchor. An explicit null is a declared absence.
      return p !== undefined && !/^null$/.test(p.value.trim())
    })
    const et = site.props.find((p) => p.key === "entity_type")
    const etLiteral = et ? /^["'](.+)["']$/.exec(et.value.trim())?.[1] : undefined
    const hasEntityAnchor = etLiteral !== undefined && W25_ANCHOR_ENTITY_TYPES.includes(etLiteral)
    // A top-level spread can carry an anchor the scan cannot see; not a gap.
    const hasSpread = site.props.some((p) => p.key === "...")

    if (!hasColumnAnchor && !hasEntityAnchor && !hasSpread) {
      gaps.push(`${file}:${site.line}${etLiteral ? ` (entity_type "${etLiteral}" matches no branch)` : " (no anchor key at all)"}`)
    }
  }
  return check(
    `E3  all ${checked} trigger-covered activities row(s) declare an anchor activities_set_brokerage can actually match`,
    gaps.length === 0,
    gaps.length === 0
      ? ""
      : `BRANCH GAP — this row is on the trigger-covered list but sets none of contact_id/listing_id/transaction_id/agent_id/agent_user_id and no entity_type the trigger tests, so the trigger matches nothing, brokerage_id stays NULL, and the NOT NULL column REFUSES the insert 23502 while supabase-js resolves it as success: ${gaps.join(", ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// E4 — the readers still narrow, and read their error
// ─────────────────────────────────────────────────────────────────────────────
function assertWaveTwentyFiveReadersNarrow(): boolean {
  let all = true
  for (const r of W25_READERS) {
    const chain = tableChain(r.file, r.table, r.fn)
    if (!chain) {
      all = check(`E4  ${r.label} read found`, false, `no ${r.table} read found in ${r.fn} (${r.file})`) && all
      continue
    }
    const v = brokeragePredicateVerdict(chain)
    all = check(`E4  ${r.label} ANDs a brokerage predicate on activities (${r.fn})`, v.narrowed, v.detail) && all
    if (!r.assertError) continue
    const e = destructuresError(chain.src, chain.fromIndex)
    all = check(
      `E4  ${r.label} destructures \`error\` (supabase-js RESOLVES a refusal — it must not read as "nothing there")`,
      e.ok,
      e.ok ? "" : `bindings were: {${e.bindings.trim()}}`,
    ) && all
  }
  return all
}

// ─────────────────────────────────────────────────────────────────────────────
// E5 — the service-client half of E2 really uses a service client
// ─────────────────────────────────────────────────────────────────────────────
function assertCoveredServiceWritersStayService(): boolean {
  const want = W25_TRIGGER_COVERED.filter((c) => c.client === "service")
  const offenders: string[] = []
  for (const c of want) {
    if (!existsSync(resolve(ROOT, c.file))) {
      offenders.push(`${c.file} (gone)`)
      continue
    }
    // The IMPORT SOURCE, not the identifier. A control that aliased
    // `createClient as createServiceClient` from `@/lib/supabase/server` left the
    // name intact and this assertion STAYED GREEN over exactly the substitution
    // it exists to catch — a session client wearing the service client's name.
    // `@/lib/supabase/service` is the only module that hands out the service-role
    // key, so that is what gets asserted.
    if (!/from\s+["']@\/lib\/supabase\/service["']/.test(raw(c.file))) {
      offenders.push(`${c.file} (no import from @/lib/supabase/service)`)
      continue
    }
    if (!/\bcreateServiceClient\s*\(/.test(raw(c.file))) offenders.push(`${c.file} (never calls createServiceClient)`)
  }
  return check(
    `E5  all ${want.length} service-client covered file(s) still build a SERVICE client`,
    offenders.length === 0,
    offenders.length === 0
      ? ""
      : `these files are on the trigger-covered list BECAUSE the service role bypasses RLS — activities_set_brokerage is SECURITY INVOKER, and under a session client its \`contacts\` lookup is limited to agent_read_own_contacts, so the anchor a colleague owns resolves to nothing and the insert is REFUSED 23502: ${offenders.join(", ")}`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// E6 — the unresolved helper's callers all stamp
// ─────────────────────────────────────────────────────────────────────────────
function assertLifecycleHelperCallersStamp(): boolean {
  if (!existsSync(resolve(ROOT, W25_UNRESOLVED_HELPER))) {
    return check(`E6  ${W25_UNRESOLVED_HELPER} exists`, false, "the one UNRESOLVED activities site is gone; re-read before trusting E2")
  }
  const src = raw(W25_UNRESOLVED_HELPER)
  // `^[ \t]*await` deliberately: the file's own header PROSE quotes this call
  // shape (`await logLifecycleActivity(supabase, {…})`) to explain the defect it
  // documents, and a bare match counted that sentence as a nineteenth caller with
  // no stamp — a comment answering for code, which is the false-red family this
  // guard keeps catching.
  const calls = [...src.matchAll(/^[ \t]*await\s+logLifecycleActivity\(\s*supabase\s*,\s*\{/gm)]
  const unstamped = calls.filter((m) => {
    const open = m.index! + m[0].length - 1
    return !topLevelKeys(src, open).includes("brokerage_id")
  })
  return check(
    `E6  all ${calls.length} logLifecycleActivity(…) caller(s) stamp brokerage_id (the table's one UNRESOLVED site, read rather than guessed)`,
    calls.length >= 18 && unstamped.length === 0,
    calls.length < 18
      ? `only ${calls.length} callers found; this helper carried 18 and E2 excuses its site on that basis`
      : `${unstamped.length} caller(s) stopped stamping — the helper passes the row straight through, so these become branch gaps the scanner cannot see and the seller listing lifecycle stops being recorded`,
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// E7 — one lead resolver, not many
// ─────────────────────────────────────────────────────────────────────────────
function assertOneLeadTenantResolver(): boolean {
  if (!existsSync(resolve(ROOT, W25_TENANT_RESOLVER))) {
    return check(`E7  ${W25_TENANT_RESOLVER} exists`, false, "the shared activities tenant resolver is gone")
  }
  const definers = ["lib/lead-readiness/readiness-logger.ts", "lib/lead-governance/sla-monitor.ts", W25_TENANT_RESOLVER]
    .filter((f) => existsSync(resolve(ROOT, f)))
    .filter((f) => /(?:function|const)\s+resolveLeadBrokerageId\b/.test(raw(f)))
  return check(
    `E7  \`resolveLeadBrokerageId\` is defined in exactly one place (${W25_TENANT_RESOLVER})`,
    definers.length === 1 && definers[0] === W25_TENANT_RESOLVER,
    definers.length === 1 && definers[0] === W25_TENANT_RESOLVER
      ? ""
      : `defined in: ${definers.join(", ")} — two resolvers is how two callers come to stamp two different values for one lead, and a row stamped with the wrong brokerage is exactly as invisible to its reader as an unstamped one`,
  )
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 27 — THE AI-ISA HANDOFF: ONE PROP, ONE ID SPACE, AND A BELL THAT RINGS
// ═════════════════════════════════════════════════════════════════════════════
//
// `app/dashboard/voice/isa/handoff-queue-panel.tsx` took an `agentId` prop that
// ONE caller filled with an `agents.id` and the OTHER with a `users.id`, and then
// used that single value for THREE columns. Wrong in one caller either way.
//
// ── THE RULING, AND THE FACT THAT SETTLES IT ────────────────────────────────
//
// The owner's ruling: this is the AI handing a live caller off to a HUMAN agent,
// because the caller asked for a person. So the queue assigns a human and must
// notify that human.
//
// The three columns were then read off the LIVE CATALOGUE rather than off their
// names, and all three FK `users(id)`:
//
//   ai_isa_qualifications.assigned_to_agent_id → users(id)   ← despite the NAME
//   lifecycle_events.actor_user_id             → users(id)
//   notifications.user_id                      → users(id)
//
// `assigned_to_agent_id` is the trap, and it is a name collision rather than a
// subtlety: `tasks.assigned_to_agent_id` — the SAME COLUMN NAME on another table
// — really does FK `agents(id)`, and a dozen call sites in this tree carry
// comments saying so. This repo already recorded the difference:
// `scripts/agent-fk-columns.ts` lists `ai_isa_qualifications.
// assigned_to_agent_id` under `USERS_FK_AGENTISH_COLUMNS`. So the brief's
// premise — "assigned_to_agent_id → an agents.id" — is FALSIFIED BY THE FK, and
// the contract collapses to ONE identity rather than two.
//
// ── SO THE `voice/isa` CALLER WAS THE WRONG ONE, AND WRONG THREE TIMES ──────
//
// Proven live, RLS on, as the recipient's own authenticated session, in a
// transaction that was rolled back and verified rolled back (probe_leftovers 0):
//
//   agents.id → assigned_to_agent_id ......... REFUSED 23503
//                (ai_isa_qualifications_assigned_to_agent_id_fkey)
//   agents.id → lifecycle_events.actor_user_id REFUSED 23503
//   agents.id → notifications.user_id ........ REFUSED 23503
//   resolved users.id → all three ............ ACCEPTED; badge-counts returns 1,
//                the `users!assigned_to_agent_id` embed resolves 1, the kernel
//                event lands 1, and the queue stops listing it as unclaimed.
//
// And supabase-js RESOLVES a refused query, so with a `try/catch` that catches
// NOTHING and two writes that never destructured `error`, every claim on that
// console removed the row from the queue and navigated to the contact page while
// assigning nobody and notifying nobody. A live handoff that notifies nobody.
//
// ── WAVE 26 (lane H2) MOVED THE THREE WRITES OUT OF THE BROWSER ──────────────
//
// The panel is a client component. Its direct `lifecycle_events` insert landed
// in the audit table and never reached the kernel reactor (lib/kernel/emit.ts is
// server-only), so AI_ISA_HANDOFF_TO_AGENT fired no notification_rules and no
// handler. The three writes now live in `app/actions/ai-isa/claim-handoff.ts`,
// which takes ONLY a qualification id: the claimant AND the tenant come from the
// session (CLAUDE.md §4), never from a prop and never from the request body. The
// panel no longer declares `assignedToUserId` at all, and both callers pass only
// `queue`. The assertions below were re-pointed at that shape on 2026-09-03 —
// the first version pinned the panel's pre-H2 layout (three writes in the
// panel, a `users.id` prop on both callers) and went red BECAUSE the work
// finished: a waypoint, §2's forbidden pin. Each rule below is stated against
// the id-space contract, and each carries a control that re-introduces its
// defect shape and must go red.
//
//   W1  ALL THREE users-FK COLUMNS THE CLAIM WRITES COME FROM ONE IDENTIFIER —
//       `ai_isa_qualifications.assigned_to_agent_id`, `notifications.user_id`,
//       and `lifecycle_events.actor_user_id` (reached through emitKernelEvent's
//       `actorUserId`). The original defect was one value of the WRONG CLASS
//       used for three columns; the fix is ONE value of the RIGHT class, and a
//       later edit that splits them is back to answering "who is the human"
//       twice. W1b: that identifier ROOTS AT THE SESSION — the binding it reads
//       is `await getAgentContext()`, not the action's input.
//   W2  NO CALLER PASSES AN IDENTITY. No `<HandoffQueuePanel>` element carries
//       `assignedToUserId`, `agentId`, `brokerageId` or `userId` (W2a), and the
//       action's input type declares no such field (W2b). A caller cannot feed
//       an agents.id into a users(id) column when there is no prop to feed.
//   W3  THE ACTION DERIVES THE CLAIMANT FROM THE SESSION and refuses when the
//       session has no user or no tenant — the fail-closed gate, in the file.
//   W4  THE AMBIGUOUS PROP IS GONE FROM THE CONTRACT. HandoffQueuePanelProps
//       declares no identity prop at all; `agentId` on this component meant two
//       different id spaces on two different pages.
//   W5  EVERY WRITE IN THE ACTION DESTRUCTURES `error` (W5b); the action still
//       does its three things — the assignment update, the notification insert,
//       and the kernel emit whose result's `.error` is read (W5a); the PANEL
//       makes no direct write (W5c — a browser write cannot reach the reactor);
//       and the action inserts no `lifecycle_events` row itself (W5d — the
//       spine, lib/kernel/emit.ts, is the one way an event is fired).
//   W6  THE ISA ASSIGNMENT WRITER CROSSES THE SPACE THROUGH THE SHARED RESOLVER.
//       `lib/ai-isa/qualification-evaluator.ts` wrote `evaluateAndAssignLead`'s
//       return — an `agents.id` in every branch — straight into
//       `assigned_to_agent_id`, and destructured no `error`, so the whole update
//       (`assigned_at`, `qualified_at`, `qualification_result` with it) was
//       refused and lost. It must resolve via `resolveAgentRecipient`, not grow
//       a private copy of `agents.user_id` — E7's rule for a second table.

const W27_PANEL = "app/dashboard/voice/isa/handoff-queue-panel.tsx"
/** The server half: the three writes, the session-derived claimant and tenant. */
const W27_ACTION = "app/actions/ai-isa/claim-handoff.ts"
const W27_CALLERS = ["app/dashboard/voice/isa/page.tsx", "app/dashboard/isa/page.tsx"]
const W27_ISA_ASSIGNMENT_WRITER = "lib/ai-isa/qualification-evaluator.ts"
const W27_RECIPIENT_RESOLVER = "lib/notifications/recipient-tenant.ts"

/**
 * Every prop name under which a caller could hand the panel an identity. The
 * panel used to declare the first two (one after the other); the contract now
 * declares none, and the action's input declares none either.
 */
const W27_IDENTITY_PROPS = ["assignedToUserId", "agentId", "brokerageId", "userId"] as const
/** The prop that meant `agents.id` on one page and `users.id` on the other. */
const W27_AMBIGUOUS_PROP = "agentId"
/** The one session resolver the action may take its identity from. */
const W27_SESSION_RESOLVER = "get(?:Staff)?AgentContext" // wave 159 (159F6): getStaffAgentContext is getAgentContext behind the staff-seat floor (a regex fragment)

/**
 * The value written into each of the claim's three `users(id)` FK columns.
 *
 * Read out of the action's source rather than matched as a string:
 * `assigned_to_agent_id` is a property of the update object, `user_id` a
 * property of the notifications insert, and `actor_user_id` is reached through
 * emitKernelEvent's `actorUserId` option (lib/kernel/emit.ts is the one writer of
 * lifecycle_events rows). All three are found through the same `topLevelProps`
 * walker the rest of this guard uses, so a reformatted object is followed
 * rather than missed.
 */
function w27ActionRecipientValues(): Array<{ column: string; value: string }> {
  if (!existsSync(resolve(ROOT, W27_ACTION))) return []
  const src = blankComments(raw(W27_ACTION))
  const out: Array<{ column: string; value: string }> = []

  // The INSERT resolves through the shared site walker.
  for (const s of insertSites(W27_ACTION, "notifications")) {
    const p = s.props.find((x) => x.key === "user_id")
    if (p) out.push({ column: "notifications.user_id", value: p.value.trim() })
  }

  // The UPDATE is not an insert site, so it is resolved directly: find the
  // `.update(` that follows `.from("ai_isa_qualifications")` and walk its object.
  const from = /\.from\(\s*["']ai_isa_qualifications["']\s*\)/g
  let m: RegExpExecArray | null
  while ((m = from.exec(src)) !== null) {
    const after = m.index + m[0].length
    let window = src.slice(after, after + 4000)
    const nextFrom = window.search(/\.\s*from\s*\(/)
    if (nextFrom !== -1) window = window.slice(0, nextFrom)
    const upd = /^[\s\S]{0,400}?\.\s*update\s*\(/.exec(window)
    if (!upd) continue
    const openParen = after + upd[0].length - 1
    const resolved = resolveRowObject(src, openParen)
    if (!resolved) continue
    const p = topLevelProps(src, resolved.open).find((x) => x.key === "assigned_to_agent_id")
    if (p) out.push({ column: "ai_isa_qualifications.assigned_to_agent_id", value: p.value.trim() })
  }

  // The kernel event: `emitKernelEvent({ …, actorUserId: <value>, … })`.
  const emit = /\bemitKernelEvent\s*\(/g
  while ((m = emit.exec(src)) !== null) {
    const openParen = m.index + m[0].length - 1
    const resolved = resolveRowObject(src, openParen)
    if (!resolved) continue
    const p = topLevelProps(src, resolved.open).find((x) => x.key === "actorUserId")
    if (p) out.push({ column: "lifecycle_events.actor_user_id (emitKernelEvent actorUserId)", value: p.value.trim() })
  }
  return out
}

/**
 * The root binding of a member expression — `ctx` for `ctx.userId`,
 * `ctx?.userId` or `ctx!.userId` — and what that root is bound to in `src`,
 * one hop. One hop, deliberately: chasing further needs a type checker, and an
 * assertion that quietly gives up on the second hop is worse than one that says
 * so.
 */
function w27RootBinding(src: string, value: string): { root: string; boundTo: string | null } {
  const root = /^([A-Za-z_$][A-Za-z0-9_$]*)/.exec(value)?.[1] ?? value
  const bind = new RegExp(`\\b(?:const|let|var)\\s+${root}\\s*(?::[^=]+)?=\\s*([^\\n]+)`).exec(src)
  return { root, boundTo: bind ? bind[1].trim() : null }
}

// ─────────────────────────────────────────────────────────────────────────────
// W1 — one identifier feeds all three users-FK columns, and it roots at the session
// ─────────────────────────────────────────────────────────────────────────────
function assertHandoffWritesOneIdentity(): boolean {
  const vals = w27ActionRecipientValues()
  if (vals.length < 3) {
    return check(
      "W1  the claim action still writes all three users-FK columns",
      false,
      `found ${vals.length} of 3: ${vals.map((v) => v.column).join(", ") || "(none)"} — if a write was removed the handoff stopped doing one of the three things it exists to do`,
    )
  }
  const distinct = [...new Set(vals.map((v) => v.value))]
  const one = check(
    "W1  ai_isa_qualifications.assigned_to_agent_id, notifications.user_id and lifecycle_events.actor_user_id all come from ONE identifier",
    distinct.length === 1,
    distinct.length === 1
      ? ""
      : `${vals.map((v) => `${v.column} ← ${v.value}`).join("; ")} — three users(id) columns describing one human must not be fed from more than one expression`,
  )
  if (!one) return false

  // W1b — and that identifier is the SESSION's, not the request's. The value is
  // a member read off a binding; the binding must be the session resolver.
  const src = blankComments(raw(W27_ACTION))
  const { root, boundTo } = w27RootBinding(src, distinct[0])
  const paramNames = [...src.matchAll(/function\s+claimHandoffAction\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)/g)].map((x) => x[1])
  const fromSession = boundTo !== null && new RegExp(`\\bawait\\s+${W27_SESSION_RESOLVER}\\s*\\(`).test(boundTo)
  const fromInput = paramNames.includes(root) || (boundTo !== null && paramNames.some((p) => new RegExp(`\\b${p}\\b`).test(boundTo)))
  return check(
    `W1b the one identifier roots at \`await ${W27_SESSION_RESOLVER}()\` — the claimant comes from the session, never from the action's input (CLAUDE.md §4)`,
    fromSession && !fromInput,
    `${distinct[0]} ← ${root} = ${boundTo ?? "(no binding found)"}${fromInput ? " — bound from the request input" : ""}`,
  )
}

/**
 * Every `<HandoffQueuePanel …>` element in a caller, as source text. Only that
 * element: these pages legitimately pass `agentId` to OTHER components
 * (CoachingInsightsPanel, ISAConfigSummary), where it really is an agents.id.
 */
function w27PanelElements(file: string): string[] {
  if (!existsSync(resolve(ROOT, file))) return []
  const src = blankComments(raw(file))
  return [...src.matchAll(/<HandoffQueuePanel\b[\s\S]*?\/>/g)].map((m) => m[0])
}

// ─────────────────────────────────────────────────────────────────────────────
// W2 / W3 — no caller passes an identity; the action takes it from the session
// ─────────────────────────────────────────────────────────────────────────────
function assertHandoffCallersPassNoIdentity(): boolean {
  // W2a — the call sites.
  const offenders: string[] = []
  let elements = 0
  for (const f of W27_CALLERS) {
    for (const el of w27PanelElements(f)) {
      elements++
      for (const prop of W27_IDENTITY_PROPS) {
        if (new RegExp(`(?:^|[\\s{])${prop}\\s*=`).test(el)) offenders.push(`${f}: <HandoffQueuePanel> passes \`${prop}\``)
      }
    }
  }
  const found = check(
    "W2  both HandoffQueuePanel callers still mount the panel",
    elements >= W27_CALLERS.length,
    `found ${elements} <HandoffQueuePanel> element(s) across ${W27_CALLERS.length} callers`,
  )
  const a = check(
    `W2a no <HandoffQueuePanel> caller passes an identity prop (${W27_IDENTITY_PROPS.join(", ")}) — the claimant and the tenant are the session's, not the page's`,
    offenders.length === 0,
    offenders.join("; "),
  )

  // W2b — the action's input type. Fields are read out of the parameter's
  // object type; any identity-shaped key is a request-supplied identity.
  let b = true
  if (!existsSync(resolve(ROOT, W27_ACTION))) {
    b = check("W2b the claim action exists", false, `${W27_ACTION} is missing`)
  } else {
    const src = blankComments(raw(W27_ACTION))
    const param = /function\s+claimHandoffAction\s*\(\s*[A-Za-z_$][A-Za-z0-9_$]*\s*:\s*\{([\s\S]*?)\n\}\s*\)/.exec(src)
    const keys = param ? [...param[1].matchAll(/(?:^|\n)\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\??\s*:/g)].map((x) => x[1]) : []
    const identityKeys = keys.filter((k) => /(user|agent|brokerage|tenant)_?id$/i.test(k))
    b = check(
      "W2b claimHandoffAction's input declares no identity field — a body-supplied user, agent or tenant id on a service client is the IDOR shape (CLAUDE.md §4)",
      param !== null && identityKeys.length === 0,
      param === null ? "could not read the input type of claimHandoffAction" : identityKeys.join(", "),
    )
  }

  // W3 — the action resolves the session and refuses without a user AND a
  // tenant. The gate is asserted as a construct: the resolver call, then a
  // refusal that names both fields.
  let c = true
  if (existsSync(resolve(ROOT, W27_ACTION))) {
    const src = blankComments(raw(W27_ACTION))
    const { root: ctxRoot } = w27RootBinding(src, w27ActionRecipientValues()[0]?.value ?? "ctx.userId")
    const resolves = new RegExp(`\\b(?:const|let)\\s+${ctxRoot}\\s*=\\s*await\\s+${W27_SESSION_RESOLVER}\\s*\\(`).test(src)
    const gate = new RegExp(`if\\s*\\([^)]*!\\s*${ctxRoot}\\??\\.userId[^)]*!\\s*${ctxRoot}\\??\\.brokerageId[^)]*\\)\\s*\\{?\\s*return`).test(src)
      || new RegExp(`if\\s*\\([^)]*!\\s*${ctxRoot}\\??\\.brokerageId[^)]*!\\s*${ctxRoot}\\??\\.userId[^)]*\\)\\s*\\{?\\s*return`).test(src)
    c = check(
      `W3  the claim action resolves \`${W27_SESSION_RESOLVER}()\` and returns before any write when the session has no userId or no brokerageId (fail closed)`,
      resolves && gate,
      `resolvesSession=${resolves} failClosedGate=${gate}`,
    )
  }
  return found && a && b && c
}

// ─────────────────────────────────────────────────────────────────────────────
// W4 — the contract declares no identity prop (the ambiguous one included)
// ─────────────────────────────────────────────────────────────────────────────
function assertAmbiguousHandoffPropIsGone(): boolean {
  const offenders: string[] = []
  if (!existsSync(resolve(ROOT, W27_PANEL))) {
    offenders.push(`${W27_PANEL} is missing`)
  } else {
    const src = blankComments(raw(W27_PANEL))
    const iface = /interface\s+HandoffQueuePanelProps\s*\{([\s\S]*?)\n\}/.exec(src)
    if (!iface) offenders.push(`${W27_PANEL}: HandoffQueuePanelProps not found`)
    else {
      for (const prop of W27_IDENTITY_PROPS) {
        if (new RegExp(`(?:^|\\n)\\s*${prop}\\s*[?:]`).test(iface[1])) {
          offenders.push(`${W27_PANEL}: HandoffQueuePanelProps declares \`${prop}\`${prop === W27_AMBIGUOUS_PROP ? " — the prop that meant two id spaces on two pages" : ""}`)
        }
      }
    }
  }
  for (const f of W27_CALLERS) {
    for (const el of w27PanelElements(f)) {
      if (new RegExp(`(?:^|[\\s{])${W27_AMBIGUOUS_PROP}\\s*=`).test(el)) {
        offenders.push(`${f}: <HandoffQueuePanel> still passes \`${W27_AMBIGUOUS_PROP}\``)
      }
    }
  }
  return check(
    `W4  HandoffQueuePanelProps declares no identity prop (the ambiguous \`${W27_AMBIGUOUS_PROP}\` included) and no <HandoffQueuePanel> call site passes it`,
    offenders.length === 0,
    offenders.join("; "),
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// W5 — every write in the action reads its own refusal; the panel writes nothing
//
// NOT `destructuresError`. That helper takes the LAST `const {…} = await` within
// 400 characters and requires no `;` between it and the read — wave 24's rule,
// written after an earlier statement was caught answering for a later one. THIS
// TREE WRITES NO SEMICOLONS, so in a function with consecutive supabase writes
// the FIRST write's `const { error: … } = await` answers for the second and
// third: the W5 control below (which strips the notification write's
// destructuring) STAYED GREEN under that helper. A false green on the exact
// property the assertion exists to catch — the third of this family in this
// sequence, and found the same way, by watching a control fail to go red.
//
// So W5 does not scan a window at all. It walks BACKWARDS from the `.from(` over
// its own receiver — `… = await svc` — and requires the destructuring that
// binds THIS call, syntactically. An earlier statement cannot reach it.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * True when the supabase call whose `.from(` starts at `fromIndex` is itself
 * bound to a destructuring containing `error`.
 *
 * Walks the receiver chain backwards: `.from(` ← `svc` ← `await` ← `=` ←
 * `}` … `{`, and reads the bindings out of the braces it lands on. Every step is
 * an adjacency, so nothing that belongs to a previous statement can satisfy it.
 */
function w27ErrorBoundAt(src: string, fromIndex: number): boolean {
  let i = fromIndex
  const backWs = () => {
    while (i > 0 && /\s/.test(src[i - 1])) i--
  }
  backWs()
  // the receiver identifier, e.g. `svc`
  const idEnd = i
  while (i > 0 && /[A-Za-z0-9_$]/.test(src[i - 1])) i--
  if (i === idEnd) return false
  backWs()
  if (i < 5 || src.slice(i - 5, i) !== "await") return false
  if (i - 6 >= 0 && /[A-Za-z0-9_$]/.test(src[i - 6])) return false
  i -= 5
  backWs()
  if (src[i - 1] !== "=") return false
  i--
  backWs()
  if (src[i - 1] !== "}") return false
  const close = i - 1
  let depth = 0
  let j = close
  for (; j >= 0; j--) {
    if (src[j] === "}") depth++
    else if (src[j] === "{") {
      depth--
      if (depth === 0) break
    }
  }
  if (j < 0) return false
  return /\berror\b/.test(src.slice(j + 1, close))
}

/** Every `.from("<table>")` followed by a write verb, with its offset. */
function w27WriteSites(src: string): Array<{ table: string; verb: string; index: number }> {
  const out: Array<{ table: string; verb: string; index: number }> = []
  for (const m of src.matchAll(/\.from\(\s*["']([a-z_]+)["']\s*\)/g)) {
    const after = m.index! + m[0].length
    let window = src.slice(after, after + 4000)
    const nextFrom = window.search(/\.\s*from\s*\(/)
    if (nextFrom !== -1) window = window.slice(0, nextFrom)
    const verb = /^[\s\S]{0,400}?\.\s*(insert|upsert|update|delete)\s*\(/.exec(window)
    if (!verb) continue
    out.push({ table: m[1], verb: verb[1], index: m.index! })
  }
  return out
}

function assertHandoffWritesDestructureError(): boolean {
  if (!existsSync(resolve(ROOT, W27_ACTION))) {
    return check("W5  the claim action exists", false, `${W27_ACTION} is missing`)
  }
  const src = blankComments(raw(W27_ACTION))
  const writes = w27WriteSites(src)

  // W5a — the three things the claim does, by NAME rather than by count: an
  // update on the qualification, an insert on notifications, and a kernel emit
  // of the handoff event whose result is bound and read for `.error`.
  const hasAssign = writes.some((w) => w.table === "ai_isa_qualifications" && w.verb === "update")
  const hasNotify = writes.some((w) => w.table === "notifications" && w.verb === "insert")
  const emitBind = /\b(?:const|let)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*await\s+emitKernelEvent\s*\(/.exec(src)
  const emitsHandoff = /emitKernelEvent\s*\(\s*\{[\s\S]{0,200}?\bevent\s*:\s*KernelEvent\.AI_ISA_HANDOFF_TO_AGENT\b/.test(src)
  const emitErrorRead = emitBind !== null && new RegExp(`\\b${emitBind[1]}\\s*\\.\\s*error\\b`).test(src)
  const found = check(
    "W5a the claim action still does its three things — the assignment update, the notification insert, and the AI_ISA_HANDOFF_TO_AGENT emit whose result's `.error` is read",
    hasAssign && hasNotify && emitsHandoff && emitErrorRead,
    `assignmentUpdate=${hasAssign} notificationInsert=${hasNotify} handoffEmit=${emitsHandoff} emitErrorRead=${emitErrorRead}`,
  )

  // W5b — every direct write is bound to a destructuring that reads `error`.
  const undestructured = writes.filter((w) => !w27ErrorBoundAt(src, w.index)).map((w) => `${w.table}.${w.verb} at offset ${w.index}`)
  const ok = check(
    "W5b every write in the claim action is bound to a destructuring containing `error` (supabase-js RESOLVES a refusal — the try/catch that used to wrap these caught NOTHING)",
    undestructured.length === 0,
    undestructured.join(", "),
  )

  // W5c — the PANEL writes nothing. A browser write cannot reach the kernel
  // reactor, and the panel's own writes were the defect's original home.
  let panelOk = true
  if (!existsSync(resolve(ROOT, W27_PANEL))) {
    panelOk = check("W5c the handoff panel exists", false, `${W27_PANEL} is missing`)
  } else {
    const panelSrc = blankComments(raw(W27_PANEL))
    const panelWrites = w27WriteSites(panelSrc).map((w) => `${w.table}.${w.verb}`)
    const importsAction = new RegExp(`from\\s+['"]@/${W27_ACTION.replace(/\.ts$/, "")}['"]`).test(panelSrc)
    panelOk = check(
      `W5c the handoff panel makes no direct write and claims through ${W27_ACTION} (a client component cannot reach the reactor)`,
      panelWrites.length === 0 && importsAction,
      `${panelWrites.length ? `panel writes: ${panelWrites.join(", ")}` : ""}${importsAction ? "" : " — panel does not import the claim action"}`,
    )
  }

  // W5d — the action fires the event through the spine, not a hand-rolled row.
  const directLifecycle = writes.filter((w) => w.table === "lifecycle_events")
  const spine = check(
    "W5d the claim action inserts no `lifecycle_events` row itself — emitKernelEvent is the one way a kernel event is fired (row + fan-out)",
    directLifecycle.length === 0,
    directLifecycle.map((w) => `${w.table}.${w.verb} at offset ${w.index}`).join(", "),
  )
  return found && ok && panelOk && spine
}

/** An AGENTS-class source, established by the schema rather than by spelling. */
function w27LooksAgentsClass(text: string): boolean {
  return (
    // `<row>.agent_id` — every `.agent_id` column reached from these files FKs
    // agents(id). `.user_id` present means it has already been resolved across.
    (/(?:^|[^A-Za-z0-9_$.])[A-Za-z0-9_$]+(?:\?)?\.agent_id\b/.test(text) && !/\.user_id\b/.test(text)) ||
    // the `agentId` field of a resolver result, however it is aliased on the way
    // out — AND `<result>.agentId` as a PROPERTY READ, which is how the live
    // defect is actually spelled: `evaluateAndAssignLead` returns `{ agentId }`
    // and every branch of it is an `agents.id`.
    //
    // The `.` is deliberately NOT excluded here, and that is the difference
    // between this and C7a. C7a excludes it because it is looking for the
    // snake_case COLUMN `<row>.agent_id`; the camelCase `.agentId` in this
    // sub-tree is always the agents-side field of a resolver result
    // (`getAgentContext().agentId`, `assignResult.agentId`). Leaving `.` in the
    // exclusion made the W6a control STAY GREEN over exactly the write it exists
    // to catch — `assigned_to_agent_id: assignResult.agentId ?? null`, the live
    // defect, character for character.
    /\bagentId\s*:/.test(text) ||
    /(?:^|[^A-Za-z0-9_$])agentId(?:Raw)?\b/.test(text) ||
    // read straight off the agents table
    /\.from\(\s*["']agents["']\s*\)/.test(text)
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// W6 — the ISA assignment writer crosses the space, through the shared resolver
// ─────────────────────────────────────────────────────────────────────────────
function assertIsaAssignmentResolvesRecipient(): boolean {
  if (!existsSync(resolve(ROOT, W27_ISA_ASSIGNMENT_WRITER))) {
    return check("W6  the ISA assignment writer exists", false, `${W27_ISA_ASSIGNMENT_WRITER} is missing`)
  }
  const src = blankComments(raw(W27_ISA_ASSIGNMENT_WRITER))

  // W6a — the value written must not be the assignment engine's return, which is
  // an agents.id in every branch (rule pool from `agents`, capacity pick from
  // `agents`, `resolveSoloAgentOwner` returns `agents.id`).
  const written = [...src.matchAll(/assigned_to_agent_id\s*:\s*([^,\n]+)/g)].map((m) => m[1].trim())
  const agentsClass = written.filter((v) => w27LooksAgentsClass(v))
  const a = check(
    "W6a `ai_isa_qualifications.assigned_to_agent_id` is never written from `evaluateAndAssignLead`'s agents.id (the column FKs users(id) — 23503, and the whole update is lost with it)",
    written.length > 0 && agentsClass.length === 0,
    written.length === 0
      ? "no assigned_to_agent_id write found at all — the qualification outcome stopped being recorded"
      : agentsClass.join(", "),
  )

  // W6b — and it crosses through the SHARED resolver rather than a private copy.
  // E7's rule, for a second table: two resolvers is how two callers come to
  // disagree about which human an agent row belongs to.
  const usesShared =
    new RegExp(`from\\s+['"]@/${W27_RECIPIENT_RESOLVER.replace(/\.ts$/, "")}['"]`).test(src) ||
    new RegExp(`import\\(\\s*['"]@/${W27_RECIPIENT_RESOLVER.replace(/\.ts$/, "")}['"]`).test(src)
  const privateCopy = /\.from\(\s*["']agents["']\s*\)[\s\S]{0,120}?["']user_id["']/.test(src)
  const b = check(
    `W6b it crosses the id space through \`resolveAgentRecipient\` in ${W27_RECIPIENT_RESOLVER}, not a private \`agents.user_id\` read`,
    usesShared && !privateCopy,
    usesShared && !privateCopy ? "" : `usesSharedResolver=${usesShared} privateAgentsUserIdRead=${privateCopy}`,
  )

  // W6c — and it reads the refusal. The original update destructured nothing, so
  // a 23503 arrived as a settled promise and the outcome silently vanished.
  const c = check(
    "W6c the qualification-outcome update destructures `error`",
    /const\s*\{[^}]*\berror\b[^}]*\}\s*=\s*await\s+supabase[\s\S]{0,400}?assigned_to_agent_id/.test(src),
    "the outcome update must read its own refusal — supabase-js resolves one",
  )
  return a && b && c
}

// ─────────────────────────────────────────────────────────────────────────────
// NEGATIVE CONTROLS
// ─────────────────────────────────────────────────────────────────────────────
interface Control {
  file: string
  find: string
  replace: string
}

/**
 * Apply a patch, VERIFY IT CHANGED THE FILE, run `fn`, require RED, restore,
 * verify the restore by sha256.
 *
 * The applied-check is the load-bearing part. A control whose find-string no
 * longer matches leaves the file untouched, the assertion stays green, and the
 * green gets read as "the control passed" when nothing was ever tested.
 */
function controlled(label: string, c: Control, fn: () => boolean): void {
  const before = raw(c.file)
  const beforeSha = sha(c.file)
  const after = before.replace(c.find, c.replace)

  if (after === before) {
    console.log(`  ✗ NEGATIVE CONTROL ${label} — PATCH DID NOT APPLY (find-string not found); control proves nothing`)
    failures.push(`negative control did not apply: ${label}`)
    return
  }

  writeFileSync(resolve(ROOT, c.file), after)
  let wentRed = false
  try {
    const marker = failures.length
    const ok = fn()
    wentRed = !ok
    while (failures.length > marker) failures.pop()
  } finally {
    writeFileSync(resolve(ROOT, c.file), before)
    if (sha(c.file) !== beforeSha) {
      failures.push(`FAILED TO RESTORE ${c.file}`)
      console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
      return
    }
  }

  if (wentRed) {
    console.log(`  ✓ NEGATIVE CONTROL ${label} — went RED as required`)
  } else {
    console.log(`  ✗ NEGATIVE CONTROL ${label} — STAYED GREEN with the defect present`)
    failures.push(`negative control stayed green: ${label}`)
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// ENUMERATE MODE — the same scanner, ASKED A QUESTION instead of asserting
// ═════════════════════════════════════════════════════════════════════════════
//
//   tsx scripts/ai-insight-tenant-guard.ts --enumerate [--tables=a,b] [--tables-file=path]
//
// WHY THIS EXISTS. Four waves have stamped ~15 tables, and every attempt to size
// what remains used an ad-hoc census in scratchpad/ that is measurably weaker
// than the scanner above. Three recorded errors, all of them the SAME two
// classes this file already solved by controls going red:
//
//   · ~93 unstamped `notifications` sites reported when the truth was 15 — the
//     census could not read a shorthand stamp (`brokerage_id,`) or `.insert(rows)`.
//   · `social_posts` reported as 3 unstamped when ALL 22 stamp — the census
//     could not follow `.map(x => { … return {…} })`.
//   · a `.eq("brokerage_id", …)` attributed to the wrong query, because a
//     500-character window bled past the end of one statement into the next
//     `.from(` — `open_house_invitations` reported as having a brokerage-equality
//     reader when its reads are event-scoped.
//
// So this mode adds NO new scanning of its own on the write side: it calls
// `insertSites` — balanced-delimiter scan, depth-1 keys, shorthand properties,
// explicit `null`, both quote styles, arrow and block-bodied row mappers, window
// cut at the next `.from(` — and reports what it finds.
//
// TWO THINGS IT IS NOT.
//
//   1. It is NOT an assertion. It exits 0 unconditionally and runs before every
//      check below, so it can never be mistaken for a passing guard run and can
//      never be wired into the chain as a proof. An enumerator has no pass/fail
//      to own. `npm run test:ai-insight-tenant` does not pass this flag, so the
//      default path is untouched.
//   2. It does NOT relax anything. Every assertion above is reached by exactly
//      the same code as before; the traversal added here is additive.
//
// The reader half answers the question that decides whether a table's unstamped
// rows are a LIVE BUG rather than merely untidy: does any surface read this
// table with an EQUALITY predicate on `brokerage_id`? `NULL = <uuid>` is NULL,
// so such a reader cannot see its own untenanted rows. That is the wave 22–24
// thesis, and it is the only signal that separates "already broken" from "not
// yet tenant-scoped".

const ENUMERATE = process.argv.includes("--enumerate")

/**
 * The end of the chain window that a `.from(` at `after` owns — THE SAME
 * DISCIPLINE `insertSites` USES, and for the same reason: 4000 characters, cut
 * at the next `.from(`.
 *
 * Written as its own helper for the READER scan rather than refactored INTO
 * `insertSites`, deliberately. The asserting path is left byte-for-byte as it
 * was; a shared-helper refactor would be a change to the code every assertion
 * runs through, to make enumeration tidier. That trade is the wrong way round.
 */
function chainWindow(src: string, after: number): string {
  let window = src.slice(after, after + 4000)
  const nextFrom = window.search(/\.\s*from\s*\(/)
  if (nextFrom !== -1) window = window.slice(0, nextFrom)
  return window
}

/**
 * `.eq` / `.in` / `.filter` — the links that AND an EQUALITY-shaped predicate
 * and therefore drop a NULL row.
 *
 * `is` and `neq` are in `CONJUNCTIVE` above (they do AND), but they are NOT
 * equality: `.is("brokerage_id", null)` selects exactly the untenanted rows,
 * which is the opposite of the signal being counted here. Counting it would
 * report a table as "already broken" on the strength of a reader that can see
 * the rows perfectly well.
 */
const BROKERAGE_EQUALITY = /\.\s*(?:eq|in|filter)\s*\(\s*["']brokerage_id["']/

/**
 * A `.from(` window that MUTATES rather than reads.
 *
 * `update` and `delete` are here with `insert`/`upsert` on purpose, and it
 * changes an answer: `app/actions/seller-open-house.ts:259` updates
 * `open_house_invitations` with `.eq("brokerage_id", auth.brokerageId)`, and
 * counting that as a reader reports `open_house_invitations` as having a
 * brokerage-equality reader — the exact call wave 24 established as a TRUE
 * NEGATIVE by reading it (its reads are `.eq("event_id", …)`). A tenant-scoped
 * UPDATE says something real — it cannot touch an untenanted row either — but it
 * is not the signal being counted, which is whether a SURFACE can SEE the rows.
 * Reported separately below rather than folded in.
 */
const WINDOW_MUTATES = /\.\s*(?:insert|upsert|update|delete)\s*\(/

interface ReaderSite {
  file: string
  line: number
  /** The first chain method after `.from(` — select / update / delete / … */
  op: string
}

/**
 * Every `.from("<table>")` in `file` that ANDs a brokerage-equality predicate
 * within the window that `.from(` owns, split into READS and MUTATIONS.
 */
function brokerageEqualitySites(file: string, table: string): { readers: ReaderSite[]; mutations: ReaderSite[] } {
  const src = blankComments(raw(file))
  const readers: ReaderSite[] = []
  const mutations: ReaderSite[] = []
  const from = new RegExp(`\\.from\\(\\s*["']${table}["']\\s*\\)`, "g")
  let m: RegExpExecArray | null
  while ((m = from.exec(src)) !== null) {
    const after = m.index + m[0].length
    const window = chainWindow(src, after)
    if (!BROKERAGE_EQUALITY.test(window)) continue
    const op = /^\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(window)?.[1] ?? "?"
    const site = { file, line: src.slice(0, m.index).split("\n").length, op }
    ;(WINDOW_MUTATES.test(window) ? mutations : readers).push(site)
  }
  return { readers, mutations }
}

/**
 * The end of the FIRST argument of the list opening at `openParen` — the first
 * top-level comma, or the closing paren. String-aware, depth-tracked.
 */
function firstArgEnd(src: string, openParen: number): number {
  const close = skipBalanced(src, openParen)
  let i = openParen + 1
  let depth = 0
  while (i < close - 1) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "(" || c === "{" || c === "[") { depth++; i++; continue }
    if (c === ")" || c === "}" || c === "]") { depth--; i++; continue }
    if (depth === 0 && c === ",") return i
    i++
  }
  return close - 1
}

/**
 * A SECOND CHANCE at the row object, for enumeration only.
 *
 * `resolveRowObject` above is deliberately left exactly as the assertions run
 * it. It resolves the direct object, the inline `=> ({…})` mapper and a bare
 * identifier bound to a mapper — and calls everything else unresolvable, which
 * for an ASSERTION is the right stance: a stamp that cannot be seen is not a
 * stamp that can be trusted, so an unresolvable site is an offender and somebody
 * has to look at it.
 *
 * For a CENSUS that stance inflates the number, and inflating it is the exact
 * failure this mode exists to end. Two shapes were counted as unstamped in the
 * first full run and are, on reading, correctly stamped:
 *
 *   · `.upsert(rows, { onConflict: … })` — a SECOND ARGUMENT. `resolveRowObject`
 *     requires the WHOLE argument text to be one identifier, so every
 *     conflict-target upsert in the tree resolved to nothing.
 *     `app/actions/open-house.ts:482` and `app/actions/seller-open-house.ts:217`
 *     are this: both map `brokerage_id` into every row, both were reported
 *     unstamped, and `open_house_invitations` is a table wave 24 specifically
 *     ruled on.
 *   · `const row = { … }` / `const insertData = { … }` then `.insert(row)` — an
 *     identifier bound to a PLAIN OBJECT, not to a `.map()`. `app/actions/
 *     voice-tenancy.ts:95` stamps `brokerage_id: auth.brokerageId` in exactly
 *     this shape.
 *
 * What it still refuses to guess: `insert(milestoneJourneyFor(t))`,
 * `insert(plan.raw as never)`, and an identifier bound to an accumulator or a
 * call. Those stay UNRESOLVED and are counted and reported as their own class —
 * not folded into the unstamped total, and not waved through either.
 *
 * An EMPTY object literal counts as unresolved on purpose: `let row: any = {}`
 * followed by property assignment would otherwise turn a provable-nothing into a
 * confident "unstamped".
 */
function resolveRowObjectDeep(src: string, openParen: number): { open: number; how: string } | null {
  const lo = openParen + 1
  const hi = firstArgEnd(src, openParen)

  // 1 — the direct object, optionally inside an array literal.
  let i = lo
  while (i < hi && /[\s[]/.test(src[i])) i++
  if (src[i] === "{") return { open: i, how: "literal" }

  // 2 — an inline `… => ({ … })` or `… => { … return {…} }` row mapper.
  const inline = findArrowObject(src, lo, hi)
  if (inline !== null) return { open: inline, how: "inline row mapper" }

  // 3 — an identifier bound earlier, to a mapper OR to a plain object literal.
  const ident = /^\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*$/.exec(src.slice(lo, hi))
  if (!ident) return null
  const decl = new RegExp(`(?:const|let|var)\\s+${ident[1]}\\s*(?::[^=]*)?=`, "g")
  let d: RegExpExecArray | null
  let best: { open: number; how: string } | null = null
  while ((d = decl.exec(src)) !== null) {
    if (d.index >= openParen) break
    const bodyStart = d.index + d[0].length
    const bodyEnd = initializerEnd(src, bodyStart)
    const arrow = findArrowObject(src, bodyStart, bodyEnd)
    if (arrow !== null) { best = { open: arrow, how: "named row mapper" }; continue }
    let j = bodyStart
    while (j < bodyEnd && /[\s[]/.test(src[j])) j++
    if (src[j] === "{" && topLevelProps(src, j).length > 0) best = { open: j, how: "named object" }
  }
  return best
}

/**
 * Does the object literal opening at `open` carry a SPREAD at depth 1?
 *
 * `topLevelProps` cannot see one — a spread has no key — so a row spelled
 * `{ owner_type: …, ...fields }` reports as unstamped when `fields` may well
 * carry the tenant at runtime. `lib/platform/platform-social.ts:250` is exactly
 * this. W22-3 counted these separately ("carrying a spread that may stamp") and
 * so does this: still listed as unstamped, because nothing here PROVES a stamp,
 * but flagged so the reader knows which ones a source scan cannot settle.
 */
function hasTopLevelSpread(src: string, open: number): boolean {
  let depth = 0
  let i = open
  while (i < src.length) {
    const c = src[i]
    if (c === '"' || c === "'" || c === "`") { i = skipString(src, i); continue }
    if (c === "{" || c === "(" || c === "[") {
      depth++
      if (depth > 1) { i = skipBalanced(src, i); depth--; continue }
      i++
      continue
    }
    if (c === "}" || c === ")" || c === "]") {
      depth--
      if (depth === 0) return false
      i++
      continue
    }
    if (depth === 1 && c === "." && src.slice(i, i + 3) === "...") return true
    i++
  }
  return false
}

interface TableCensus {
  table: string
  files: number
  sites: number
  /** Unstamped sites whose row carries a top-level spread — see hasTopLevelSpread. */
  spreads: number
  unstamped: Array<{ ref: string; why: string }>
  /** Sites neither scan could resolve. NOT counted as unstamped — see below. */
  unresolved: string[]
  readers: ReaderSite[]
  mutations: ReaderSite[]
}

function censusTable(table: string): TableCensus {
  const files = filesTouchingProd(table).filter((f) => existsSync(resolve(ROOT, f)))
  const unstamped: Array<{ ref: string; why: string }> = []
  const unresolved: string[] = []
  const readers: ReaderSite[] = []
  const mutations: ReaderSite[] = []
  let sites = 0
  let spreads = 0
  for (const f of files) {
    const src = blankComments(raw(f))
    for (const s of insertSites(f, table)) {
      sites++
      let keys = s.keys
      let rowOpen = s.rowOpen
      let how = ""
      if (!s.hasObjectArg) {
        // Second chance — `.upsert(rows, opts)` and `const row = {…}`.
        const deep = resolveRowObjectDeep(src, s.openParen)
        if (deep === null) {
          unresolved.push(`${f}:${s.line}`)
          continue
        }
        keys = topLevelProps(src, deep.open).map((p) => p.key)
        rowOpen = deep.open
        how = ` via ${deep.how}`
      }
      if (!keys.includes("brokerage_id")) {
        const spread = rowOpen !== null && hasTopLevelSpread(src, rowOpen)
        unstamped.push({
          ref: `${f}:${s.line}`,
          why: `no brokerage_id at depth 1${how}${spread ? " — BUT carries a top-level spread that may stamp it at runtime" : ""}`,
        })
        if (spread) spreads++
      }
    }
    const eq = brokerageEqualitySites(f, table)
    readers.push(...eq.readers)
    mutations.push(...eq.mutations)
  }
  return { table, files: files.length, sites, spreads, unstamped, unresolved, readers, mutations }
}

/** `--tables=a,b,c` and/or `--tables-file=<path>` (one table per line, `#` comments). */
function enumerationTables(): string[] {
  const wanted: string[] = []
  for (const a of process.argv) {
    if (a.startsWith("--tables=")) wanted.push(...a.slice("--tables=".length).split(","))
    if (a.startsWith("--tables-file=")) {
      const p = a.slice("--tables-file=".length)
      wanted.push(...readFileSync(resolve(ROOT, p), "utf8").split("\n").map((l) => l.replace(/#.*$/, "")))
    }
  }
  const cleaned = wanted.map((t) => t.trim()).filter((t) => /^[A-Za-z0-9_]+$/.test(t))
  if (cleaned.length > 0) return [...new Set(cleaned)]
  // No set supplied — the tables this guard already stands over.
  return [...new Set([...TENANT_TABLES, ...W23_TABLES, ...W24_TABLES])]
}

function runEnumeration(): void {
  const tables = enumerationTables()
  console.log(`TENANT-STAMP ENUMERATOR — ${tables.length} table(s), app/ + lib/ only\n`)
  console.log("NOT AN ASSERTION. This reports; it does not pass or fail. Exit code is 0 either way.\n")

  const censuses = tables.map(censusTable)
  const withUnstamped = censuses.filter((c) => c.unstamped.length > 0)
  const alreadyBroken = withUnstamped.filter((c) => c.readers.length > 0)

  console.log("UNSTAMPED INSERT/UPSERT SITES — no brokerage_id at depth 1")
  if (withUnstamped.length === 0) console.log("  (none)")
  for (const c of [...withUnstamped].sort((a, b) => b.unstamped.length - a.unstamped.length || a.table.localeCompare(b.table))) {
    const reader =
      c.readers.length > 0
        ? `READER FILTERS brokerage_id — these rows are invisible to their own surface (${c.readers
            .map((r) => `${r.file}:${r.line} .${r.op}`)
            .join(", ")})`
        : "no brokerage-equality reader found — class NOT established by this scan; read it"
    console.log(`\n  ${c.table}  ${c.unstamped.length}/${c.sites} unstamped across ${c.files} file(s)`)
    console.log(`    ${reader}`)
    if (c.readers.length === 0 && c.mutations.length > 0) {
      console.log(
        `    (a brokerage-scoped UPDATE/DELETE does exist — ${c.mutations
          .map((r) => `${r.file}:${r.line} .${r.op}`)
          .join(", ")} — which cannot touch an untenanted row either, but is not a reader)`,
      )
    }
    for (const u of c.unstamped) console.log(`      ${u.ref}  (${u.why})`)
    if (c.unresolved.length > 0) console.log(`      + ${c.unresolved.length} UNRESOLVED site(s) on this table, listed below`)
  }

  const withUnresolved = censuses.filter((c) => c.unresolved.length > 0)
  console.log("\n\nUNRESOLVED SITES — neither scan can see the row object; these are UNKNOWN, not unstamped")
  if (withUnresolved.length === 0) console.log("  (none)")
  for (const c of withUnresolved.sort((a, b) => b.unresolved.length - a.unresolved.length || a.table.localeCompare(b.table))) {
    console.log(`\n  ${c.table}  (${c.unresolved.length})`)
    for (const u of c.unresolved) console.log(`      ${u}`)
  }
  console.log(
    "\n  These are `.insert(someCall(x))`, `.insert(obj.field as never)` and identifiers bound to an\n" +
      "  accumulator or a call. They must be READ. They are excluded from the unstamped total on purpose:\n" +
      "  counting an unknown as a defect is how the previous census produced numbers that did not survive\n" +
      "  contact with the files.",
  )

  const clean = censuses.filter((c) => c.unstamped.length > 0 === false && c.sites > 0)
  const noWriters = censuses.filter((c) => c.sites === 0)

  // The roster. A table with ZERO unstamped sites is a RESULT, not an absence —
  // `social_posts` (22 sites, all stamped) and `notifications` (15 fixed in wave
  // 23) are the two the shell census got wrong, and they are invisible in the
  // detail section above precisely because they are clean.
  console.log("\n\nROSTER — every scanned table with a writer in app/ or lib/")
  console.log("  unstamped/sites  unresolved  eq-reader  table")
  for (const c of censuses.filter((c) => c.sites > 0).sort((a, b) => a.table.localeCompare(b.table))) {
    const flag = c.readers.length > 0 ? `yes(${c.readers.length})` : "no"
    console.log(
      `  ${String(c.unstamped.length).padStart(6)}/${String(c.sites).padEnd(4)}  ${String(c.unresolved.length).padStart(10)}  ${flag.padEnd(9)}  ${c.table}`,
    )
  }
  if (noWriters.length > 0) {
    console.log(`\n  ${noWriters.length} scanned table(s) have no .insert()/.upsert() in app/ or lib/ at all.`)
  }
  const sites = withUnstamped.reduce((n, c) => n + c.unstamped.length, 0)
  const brokenSites = alreadyBroken.reduce((n, c) => n + c.unstamped.length, 0)
  const unresolvedSites = censuses.reduce((n, c) => n + c.unresolved.length, 0)
  const spreadSites = censuses.reduce((n, c) => n + c.spreads, 0)
  const allSites = censuses.reduce((n, c) => n + c.sites, 0)

  console.log("\n\nSUMMARY")
  console.log(`  tables scanned                                  ${censuses.length}`)
  console.log(`  …with no .insert()/.upsert() in app/ or lib/     ${noWriters.length}`)
  console.log(`  …fully stamped                                  ${clean.length}`)
  console.log(`  …with at least one unstamped site               ${withUnstamped.length}`)
  console.log(`  insert/upsert sites seen                        ${allSites}`)
  console.log(`  unstamped sites                                 ${sites}`)
  console.log(`  …of those, carrying a spread that MAY stamp     ${spreadSites}`)
  console.log(`  UNRESOLVED sites (unknown, must be read)        ${unresolvedSites} across ${withUnresolved.length} table(s)`)
  console.log(`  tables ALREADY BROKEN (unstamped + eq reader)   ${alreadyBroken.length}`)
  console.log(`  unstamped sites on those tables                 ${brokenSites}`)
  console.log(
    "\n  'Already broken' means a reader ANDs an EQUALITY predicate on brokerage_id, so NULL = <uuid> is NULL\n" +
      "  and the row is filtered out of the surface that owns it — a live bug, not a latent one.\n" +
      "  The remainder is NOT thereby safe: it means this scan found no such reader, which is a\n" +
      "  reason to READ the table, not a verdict on its class.",
  )
}

// ─────────────────────────────────────────────────────────────────────────────
function main(): void {
  // Report-only, before anything asserts, and exits 0 unconditionally.
  if (ENUMERATE) {
    runEnumeration()
    process.exit(0)
  }

  console.log(
    "TENANT-STAMP GUARD — ai_insights · ai_predictions · ai_autopilot_plans · conversation_intelligence · notifications · " +
      "automation_errors · smart_assistant_suggestions · sequence_step_executions · open_house_attendees · cron_execution_logs · " +
      "social_posts · system_health_checks\n",
  )

  console.log("ASSERTIONS")
  assertEnumeratorReadsWorkingTree()
  assertEveryInsertStampsTenant()
  assertWritersStillExist()
  assertReaderNarrowsByBrokerage()
  assertUnattributedWideningKept()
  assertReaderDestructuresError()
  assertEveryTenantTableInsertStampsTenant()
  assertWaveTwentyOneWritersStillExist()
  assertLeadPredictionsReaderNarrows()
  assertLeadPredictionsEntityTypeWideningKept()
  assertLeadPredictionsReaderDestructuresError()
  assertSnapshotDedupeIsTenantScoped()
  assertWaveTwentyThreeInsertsStampTenant()
  assertWaveTwentyThreeWritersStillExist()
  assertBadgeCountNarrowsByBrokerage()
  assertSuppressionReadsAreTenantScoped()
  assertConsoleOwnershipCheckNarrows()
  assertExplicitNullTenantsAreAllowListed()
  assertNoAgentIdInNotificationRecipient()
  assertWaveTwentyFourInsertsStampTenant()
  assertWaveTwentyFourWritersStillExist()
  assertWaveTwentyFourReadersNarrow()
  assertWaveTwentyFourExplicitNullsAreAllowListed()
  assertPlatformCronReadersStayCrossTenant()
  assertCronContextCarriesItsInputTenant()
  assertBlockBodiedRowMapperResolves()
  assertWaveTwentyFiveRepairsStampTenant()
  assertTriggerCoveredSetIsExact()
  assertUnresolvableActivitiesSitesArePinned()
  assertTriggerCoveredSitesCarryAnAnchor()
  assertWaveTwentyFiveReadersNarrow()
  assertCoveredServiceWritersStayService()
  assertLifecycleHelperCallersStamp()
  assertOneLeadTenantResolver()
  assertHandoffWritesOneIdentity()
  assertHandoffCallersPassNoIdentity()
  assertAmbiguousHandoffPropIsGone()
  assertHandoffWritesDestructureError()
  assertIsaAssignmentResolvesRecipient()

  for (const table of TENANT_TABLES) {
    const files = filesTouching(table)
    const n = files.reduce((acc, f) => acc + (existsSync(resolve(ROOT, f)) ? insertSites(f, table).length : 0), 0)
    console.log(`\n  ${table}: ${files.length} file(s) · ${n} insert site(s)`)
  }
  for (const table of [...W23_TABLES, ...W24_TABLES]) {
    const files = filesTouchingProd(table)
    const sites = files.flatMap((f) => (existsSync(resolve(ROOT, f)) ? insertSites(f, table) : []))
    const mapped = sites.filter((s) => s.viaRowMapper).length
    console.log(`\n  ${table}: ${files.length} app/lib file(s) · ${sites.length} insert site(s) (${mapped} via a row mapper)`)
  }

  if (RUN_NEGATIVE) {
    console.log("\nNEGATIVE CONTROLS")

    // 1. One writer loses its stamp. This is the wave-20 defect exactly.
    //
    //    The find-string reaches into `insight_type` deliberately. Wave 21 gave
    //    the ai_predictions insert in the SAME function the SAME anchor variable
    //    at a shallower indent, and a plain-substring find of just the
    //    `brokerage_id: dealBrokerageId,` line then lands on THAT one — leaving
    //    A1 (which scans ai_insights only) green and the control proving nothing.
    //    The guard caught exactly that, which is the applied-check earning its
    //    keep; the fix is to anchor on a key only this row has.
    controlled(
      "one ai_insights insert loses brokerage_id",
      {
        file: WRITERS,
        find: "            brokerage_id: dealBrokerageId,\n            insight_type: \"risk\",",
        replace: "            insight_type: \"risk\",",
      },
      assertEveryInsertStampsTenant,
    )

    // 2. A NEW unstamped writer is added — the way the eleven got there, by
    //    copying a neighbour. Patched into a real function body so it is real
    //    code in a real call position, not an appended stub.
    controlled(
      "a NEW unstamped ai_insights insert added to the writers file",
      {
        file: WRITERS,
        find: "    // Save negotiation strategy",
        replace:
          "    await supabase.from(\"ai_insights\").insert({\n" +
          "      insight_type: \"recommendation\",\n" +
          "      entity_type: \"transaction\",\n" +
          "      insight_title: \"nc probe\",\n" +
          "    })\n" +
          "    // Save negotiation strategy",
      },
      assertEveryInsertStampsTenant,
    )

    // 3. The stamp is present but WRAPPED across an intervening chained call —
    //    a line-oriented scan anchored on "the line after .insert(" sails past
    //    this. The construct scan must still find it and stay GREEN, so this
    //    control is inverted: it asserts the guard does NOT false-positive.
    {
      const c: Control = {
        file: WRITERS,
        find: "      const { error: negotiationInsightError } = await supabase.from(\"ai_insights\").insert({\n        brokerage_id: negotiationBrokerageId,",
        replace:
          "      const { error: negotiationInsightError } = await supabase\n        .from(\"ai_insights\")\n        .insert({\n        brokerage_id: negotiationBrokerageId,",
      }
      const before = raw(c.file)
      const patched = before.replace(c.find, c.replace)
      if (patched === before) {
        console.log("  ✗ NEGATIVE CONTROL the same insert split across chained lines — PATCH DID NOT APPLY")
        failures.push("negative control did not apply: wrapped insert")
      } else {
        const beforeSha = sha(c.file)
        writeFileSync(resolve(ROOT, c.file), patched)
        let stillGreen = false
        try {
          const marker = failures.length
          stillGreen = assertEveryInsertStampsTenant()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, c.file), before)
          if (sha(c.file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${c.file}`)
            console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
          }
        }
        if (stillGreen) {
          console.log("  ✓ NEGATIVE CONTROL the same insert split across chained lines — stayed GREEN (statement-level, as required)")
        } else {
          console.log("  ✗ NEGATIVE CONTROL the same insert split across chained lines — went RED; the scan is line-oriented")
          failures.push("wrapped-insert control went red: scan is line-oriented")
        }
      }
    }

    // 4. THE SPELLING TRAP. `brokerage_id` moved INSIDE estimated_impact — the
    //    three letters are still in the call, at the wrong depth, stamping
    //    nothing. A substring match cannot tell this from a fix.
    controlled(
      "brokerage_id demoted into a NESTED object (present as text, absent as a stamp)",
      {
        file: WRITERS,
        find: "        brokerage_id: negotiationBrokerageId,\n        insight_type: \"recommendation\",",
        replace: "        insight_type: \"recommendation\",",
      },
      () => {
        const p = resolve(ROOT, WRITERS)
        const cur = readFileSync(p, "utf8")
        const nested = cur.replace(
          "          win_probability: strategy.data.winProbability,",
          "          brokerage_id: negotiationBrokerageId,\n          win_probability: strategy.data.winProbability,",
        )
        if (nested === cur) {
          failures.push("nested-stamp control second patch did not apply")
          return false
        }
        writeFileSync(p, nested)
        return assertEveryInsertStampsTenant()
      },
    )

    // 5. The reader loses its brokerage predicate — the wave-20 read exactly.
    controlled(
      "the reader's brokerage predicate removed",
      {
        file: READER,
        find: '.eq("brokerage_id", agentRow.brokerage_id)\n            ',
        replace: "",
      },
      assertReaderNarrowsByBrokerage,
    )

    // 6. The brokerage term moved INTO the .or() — it now WIDENS instead of
    //    narrowing, which is the fix inverted and reads almost identically.
    controlled(
      "the brokerage term moved inside .or() (widens instead of narrowing)",
      {
        file: READER,
        find:
          '.eq("brokerage_id", agentRow.brokerage_id)\n            .or(`agent_id.eq.${agentRow.id},agent_id.is.null`)',
        replace:
          '.or(`brokerage_id.eq.${agentRow.brokerage_id},agent_id.eq.${agentRow.id},agent_id.is.null`)',
      },
      assertReaderNarrowsByBrokerage,
    )

    // 7. The unattributed widening dropped — a product decision, not a cleanup.
    controlled(
      "the agent_id IS NULL widening dropped",
      {
        file: READER,
        find: ".or(`agent_id.eq.${agentRow.id},agent_id.is.null`)",
        replace: '.eq("agent_id", agentRow.id)',
      },
      assertUnattributedWideningKept,
    )

    // 8. The read stops destructuring `error` — a refused feed becomes an empty
    //    one, silently, which is how this whole class of defect hides.
    controlled(
      "the reader stops destructuring `error`",
      {
        file: READER,
        find: "const { data: insightRows, error: insightsError } = await supabase",
        replace: "const { data: insightRows } = await supabase",
      },
      assertReaderDestructuresError,
    )

    // 9. The writers deleted rather than stamped — A1 alone would go green.
    controlled(
      "the writers file emptied of ai_insights inserts",
      {
        file: WRITERS,
        find: 'from("ai_insights")',
        replace: 'from("ai_insights_disabled")',
      },
      assertWritersStillExist,
    )

    // ── WAVE 21 ──────────────────────────────────────────────────────────────

    // 10. The ai_predictions row this wave stamped loses its tenant. This is the
    //     W21-1 defect exactly, on the table that CARRIES the escape.
    controlled(
      "the deal-close ai_predictions insert loses brokerage_id",
      {
        file: WRITERS,
        find: "          brokerage_id: dealBrokerageId,\n          prediction_type: \"deal_close_probability\",",
        replace: "          prediction_type: \"deal_close_probability\",",
      },
      assertEveryTenantTableInsertStampsTenant,
    )

    // 11. THE SPELLING TRAP, on ai_predictions. `brokerage_id` demoted into the
    //     nested `prediction_value` payload — the three letters are still in the
    //     call, at the wrong depth, stamping nothing. A substring match cannot
    //     tell this from a fix. THE CONTROL THE BRIEF NAMES.
    controlled(
      "ai_predictions: brokerage_id demoted into a NESTED object (present as text, absent as a stamp)",
      {
        file: WRITERS,
        find: "      brokerage_id: offerBrokerageId,\n      prediction_type: \"winning_offer\",",
        replace: "      prediction_type: \"winning_offer\",",
      },
      () => {
        const p = resolve(ROOT, WRITERS)
        const cur = readFileSync(p, "utf8")
        const nested = cur.replace(
          "      prediction_value: offerStrategy.data,",
          "      prediction_value: { brokerage_id: offerBrokerageId, ...offerStrategy.data },",
        )
        if (nested === cur) {
          failures.push("ai_predictions nested-stamp control second patch did not apply")
          return false
        }
        writeFileSync(p, nested)
        return assertEveryTenantTableInsertStampsTenant()
      },
    )

    // 12. THE SPECIFICITY CONTROL. The same ai_predictions insert split across
    //     chained lines — a line-oriented scan anchored on "the line after
    //     .insert(" sails past this. The construct scan must still find the stamp
    //     and stay GREEN. A guard that flags everything proves nothing.
    {
      const c: Control = {
        file: WRITERS,
        find: "    const { error: offerPredictionError } = await supabase.from(\"ai_predictions\").insert({\n      brokerage_id: offerBrokerageId,",
        replace:
          "    const { error: offerPredictionError } = await supabase\n      .from(\"ai_predictions\")\n\n      .insert({\n      brokerage_id: offerBrokerageId,",
      }
      const before = raw(c.file)
      const patched = before.replace(c.find, c.replace)
      if (patched === before) {
        console.log("  ✗ NEGATIVE CONTROL the ai_predictions insert split across chained lines — PATCH DID NOT APPLY")
        failures.push("negative control did not apply: wrapped ai_predictions insert")
      } else {
        const beforeSha = sha(c.file)
        writeFileSync(resolve(ROOT, c.file), patched)
        let stillGreen = false
        try {
          const marker = failures.length
          stillGreen = assertEveryTenantTableInsertStampsTenant()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, c.file), before)
          if (sha(c.file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${c.file}`)
            console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
          }
        }
        if (stillGreen) {
          console.log("  ✓ NEGATIVE CONTROL the ai_predictions insert split across chained lines — stayed GREEN (statement-level, as required)")
        } else {
          console.log("  ✗ NEGATIVE CONTROL the ai_predictions insert split across chained lines — went RED; the scan is line-oriented")
          failures.push("wrapped ai_predictions control went red: scan is line-oriented")
        }
      }
    }

    // 13. The autopilot plan loses its tenant — the row goes invisible to the
    //     broker and to platform admin, which is the W21-2 defect.
    controlled(
      "the ai_autopilot_plans insert loses brokerage_id",
      {
        file: WRITERS,
        // The insert stamps the FK the anchor lookup proved (lead_id: planLeadId /
        // contact_id: planContactId since 2026-09-01 — before that, an
        // unconditional `lead_id: data.leadId`); the find-string tracks that shape.
        find: "        brokerage_id: autopilotBrokerageId,\n        lead_id: planLeadId,",
        replace: "        lead_id: planLeadId,",
      },
      assertEveryTenantTableInsertStampsTenant,
    )

    // 14. Same, for conversation_intelligence. The find-string reaches past the
    //     shared identifier into `lead_id` so it cannot land on one of the two
    //     OTHER writers in the same function that use the same anchor variable.
    controlled(
      "the conversation_intelligence insert loses brokerage_id",
      {
        file: WRITERS,
        find: "          brokerage_id: conversationBrokerageId,\n          lead_id: data.leadId,",
        replace: "          lead_id: data.leadId,",
      },
      assertEveryTenantTableInsertStampsTenant,
    )

    // 15. A NEW unstamped writer on a wave-21 table, added the way the originals
    //     got there: by copying a neighbour into a real call position.
    controlled(
      "a NEW unstamped ai_predictions insert added to the writers file",
      {
        file: WRITERS,
        find: "    // Save negotiation strategy",
        replace:
          "    await supabase.from(\"ai_predictions\").insert({\n" +
          "      prediction_type: \"nc_probe\",\n" +
          "      entity_type: \"transaction\",\n" +
          "    })\n" +
          "    // Save negotiation strategy",
      },
      assertEveryTenantTableInsertStampsTenant,
    )

    // 16. A wave-21 writer DELETED rather than stamped — B1 alone goes green.
    controlled(
      "the conversation_intelligence writer removed rather than stamped",
      {
        file: WRITERS,
        find: '.from("conversation_intelligence")\n        .insert({',
        replace: '.from("conversation_intelligence_disabled")\n        .insert({',
      },
      assertWaveTwentyOneWritersStillExist,
    )

    // 17. getLeadPredictions loses its brokerage predicate — the W21-1 read
    //     exactly, with the escape in the policy standing behind it.
    controlled(
      "getLeadPredictions' brokerage predicate removed",
      {
        file: WRITERS,
        find: '    .eq("brokerage_id", readerBrokerageId)\n',
        replace: "",
      },
      assertLeadPredictionsReaderNarrows,
    )

    // 18. The brokerage term moved INTO an .or() — it now WIDENS instead of
    //     narrowing. The fix inverted, reading almost identically.
    controlled(
      "getLeadPredictions' brokerage term moved inside .or() (widens instead of narrowing)",
      {
        file: WRITERS,
        find: '    .eq("brokerage_id", readerBrokerageId)\n    .eq("entity_id", leadId)',
        replace: '    .or(`brokerage_id.eq.${readerBrokerageId},entity_id.eq.${leadId}`)',
      },
      assertLeadPredictionsReaderNarrows,
    )

    // 19. The entity_type widening narrowed to one class — half of what
    //     predictLeadConversion writes silently stops being read.
    controlled(
      "getLeadPredictions narrowed to a single entity_type",
      {
        file: WRITERS,
        find: '.in("entity_type", ["lead", "contact"])',
        replace: '.eq("entity_type", "lead")',
      },
      assertLeadPredictionsEntityTypeWideningKept,
    )

    // 20. getLeadPredictions stops destructuring `error` — a refused history
    //     renders as "this lead has never been predicted on".
    controlled(
      "getLeadPredictions stops destructuring `error`",
      {
        file: WRITERS,
        find: "  const { data, error } = await supabase\n    .from(\"ai_predictions\")",
        replace: "  const { data } = await supabase\n    .from(\"ai_predictions\")",
      },
      assertLeadPredictionsReaderDestructuresError,
    )

    // 21. The one ai_predictions read NOT on the service client loses its tenant
    //     scope — a foreign untenanted snapshot can then suppress this tenant's.
    controlled(
      "the win-probability dedupe read loses its brokerage predicate",
      {
        file: OUTCOMES,
        find: '    .eq("brokerage_id", input.brokerageId)\n',
        replace: "",
      },
      assertSnapshotDedupeIsTenantScoped,
    )

    // 22. …and stops reading its `error`, so a refusal reads as "no prior snapshot".
    controlled(
      "the win-probability dedupe read stops destructuring `error`",
      {
        file: OUTCOMES,
        find: "const { data: latest, error: latestError } = await svc",
        replace: "const { data: latest } = await svc",
      },
      assertSnapshotDedupeIsTenantScoped,
    )

    // ── WAVE 23 ──────────────────────────────────────────────────────────────

    // 23. A DIRECT notifications writer loses its stamp — the W23-1 defect
    //     exactly, on the table whose reader is the unread badge count.
    controlled(
      "a direct notifications insert loses brokerage_id",
      {
        // Re-aimed lane 86F3: the video notifications writer moved to the server-only
        // reactions core (one tenant-proven insert all four reactions call).
        file: "lib/video/video-event-reactions.ts",
        find: '    user_id: userId,\n    brokerage_id: brokerageId,\n    type: row.type,',
        replace: '    user_id: userId,\n    type: row.type,',
      },
      assertWaveTwentyThreeInsertsStampTenant,
    )

    // 24. THE DEPTH-1 DEMOTION CONTROL, on notifications. `brokerage_id` moved
    //     into the nested `entity_id`-adjacent payload — the three letters are
    //     still in the call, at the wrong depth, stamping nothing. A substring
    //     match cannot tell this from a fix.
    controlled(
      "notifications: brokerage_id demoted into a NESTED object (present as text, absent as a stamp)",
      {
        file: "lib/video/video-event-reactions.ts",
        find: '    user_id: userId,\n    brokerage_id: brokerageId,\n    type: row.type,',
        replace: '    user_id: userId,\n    type: row.type,\n    meta_stamp: "pending",',
      },
      () => {
        const p = resolve(ROOT, "lib/video/video-event-reactions.ts")
        const cur = readFileSync(p, "utf8")
        const nested = cur.replace(
          '    meta_stamp: "pending",',
          '    entity_ref: { brokerage_id: brokerageId },',
        )
        if (nested === cur) {
          failures.push("notifications nested-stamp control second patch did not apply")
          return false
        }
        writeFileSync(p, nested)
        return assertWaveTwentyThreeInsertsStampTenant()
      },
    )

    // 25. A MAPPED (fan-out) notifications writer loses its stamp. Ten of this
    //     tree's notifications writers are spelled `.insert(rows)` with
    //     `const rows = xs.map(x => ({ … }))` elsewhere — if the scan cannot see
    //     through that shape, every one of them is invisible to C1 and the zero
    //     baseline means nothing. This control proves it CAN.
    controlled(
      "a MAPPED notifications insert loses brokerage_id (the .map(… => ({…})) fan-out shape)",
      {
        file: "lib/notifications/brokerage-admins.ts",
        find: "    user_id:      id,\n    brokerage_id: brokerageId,",
        replace: "    user_id:      id,",
      },
      assertWaveTwentyThreeInsertsStampTenant,
    )

    // 26. An automation_errors writer loses its stamp — the W23-2 defect, on the
    //     table whose reader returns "Forbidden" when the predicate misses.
    controlled(
      "an automation_errors insert loses brokerage_id",
      {
        file: "lib/vendor-governance/usage-logger.ts",
        find: "        brokerage_id: event.brokerageId,\n        workflow_name: 'vendor_usage_logging',",
        replace: "        workflow_name: 'vendor_usage_logging',",
      },
      assertWaveTwentyThreeInsertsStampTenant,
    )

    // 27. THE DEPTH-1 DEMOTION CONTROL, on automation_errors — and this is the
    //     shape the real defect had: `brokerageId` was ALREADY in the call,
    //     serialized inside `context_json`, stamping nothing.
    controlled(
      "automation_errors: brokerage_id demoted into the context_json payload (present as text, absent as a stamp)",
      {
        file: "lib/communication-spine/message-persister.ts",
        find: "      brokerage_id: context.brokerageId,\n      workflow_name: 'communication_spine_persist_message',",
        replace: "      workflow_name: 'communication_spine_persist_message',",
      },
      () => {
        const p = resolve(ROOT, "lib/communication-spine/message-persister.ts")
        const cur = readFileSync(p, "utf8")
        const nested = cur.replace(
          "      context_json: JSON.stringify({\n        contactId: context.contactId,",
          "      context_json: JSON.stringify({\n        brokerage_id: context.brokerageId,\n        contactId: context.contactId,",
        )
        if (nested === cur) {
          failures.push("automation_errors nested-stamp control second patch did not apply")
          return false
        }
        writeFileSync(p, nested)
        return assertWaveTwentyThreeInsertsStampTenant()
      },
    )

    // 28. A wave-23 writer DELETED rather than stamped — C1 alone goes green.
    controlled(
      "a wave-23 writer removed rather than stamped",
      {
        file: "lib/lead-readiness/readiness-logger.ts",
        find: 'from("automation_errors")',
        replace: 'from("automation_errors_disabled")',
      },
      assertWaveTwentyThreeWritersStillExist,
    )

    // 29. The badge count loses its brokerage predicate — the read that made the
    //     unstamped rows invisible in the first place.
    controlled(
      "the unread-badge count loses its brokerage predicate",
      {
        file: BADGE_READER,
        find: '.eq("brokerage_id", brokerageId)\n        .eq("user_id", user.id)',
        replace: '.eq("user_id", user.id)',
      },
      assertBadgeCountNarrowsByBrokerage,
    )

    // 30. …and the `users` read that PRODUCES that brokerage stops destructuring
    //     `error`, so a refusal renders every badge as zero.
    controlled(
      "the badge route's `users` read stops destructuring `error`",
      {
        file: BADGE_READER,
        find: "const { data: userData, error: userLookupError } = await supabase",
        replace: "const { data: userData } = await supabase",
      },
      assertBadgeCountNarrowsByBrokerage,
    )

    // 31. The QBR suppression read loses its brokerage predicate — it would then
    //     dedupe against every tenant's invitations at once.
    controlled(
      "the QBR suppression read loses its brokerage predicate",
      {
        file: QBR_READER,
        find: '.select("user_id").eq("brokerage_id", b.id)',
        replace: '.select("user_id")',
      },
      assertSuppressionReadsAreTenantScoped,
    )

    // 32. The stranded-offer suppression read stops destructuring `error`, so a
    //     refusal reads as "we have not told them yet" and re-alerts.
    controlled(
      "the stranded-offer suppression read stops destructuring `error`",
      {
        file: STRANDED_READER,
        find: "const { data: prior, error: priorError } = await svc",
        replace: "const { data: prior } = await svc",
      },
      assertSuppressionReadsAreTenantScoped,
    )

    // 33. The automations-console OWNERSHIP check loses its brokerage predicate —
    //     "Forbidden" becomes "any brokerage may resolve any error".
    controlled(
      "retryFailedWorkflow's ownership predicate removed",
      {
        file: CONSOLE_OWNERSHIP,
        find: '      .eq("id", workflowId)\n      .eq("brokerage_id", brokerageId)\n      .maybeSingle()',
        replace: '      .eq("id", workflowId)\n      .maybeSingle()',
      },
      assertConsoleOwnershipCheckNarrows,
    )

    // 34. A SEVENTH untenanted write appears — `brokerage_id: null` used as a way
    //     to turn C1 green without thinking. C1 stays green by design (an explicit
    //     decision is not an omission); C6 is what must catch it.
    controlled(
      "a NEW site starts stamping `brokerage_id: null` (C1 green by design — C6 must go red)",
      {
        file: "lib/vendor-governance/usage-logger.ts",
        find: "        brokerage_id: event.brokerageId,\n        workflow_name: 'vendor_usage_anomaly',",
        replace: "        brokerage_id: null,\n        workflow_name: 'vendor_usage_anomaly',",
      },
      assertExplicitNullTenantsAreAllowListed,
    )

    // 35. A `<row>.agent_id` column read is passed as `notifications.user_id`
    //     again — the crossing that made these writers fail 23503 on every call,
    //     invisibly, because the refusal was never destructured.
    controlled(
      "a <row>.agent_id column read is written into notifications.user_id",
      {
        file: "lib/property-alerts/alert-notifier.ts",
        find: "        user_id:     alertRecipient.userId,",
        replace: "        user_id:     contact.agent_id ?? null,",
      },
      assertNoAgentIdInNotificationRecipient,
    )

    // 36. The `??`-across-id-spaces shape returns — a resolved users.id with an
    //     agents.id fallback, which is what the agent-certification writer had.
    controlled(
      "a resolved users.id is `??`'d into a non-users fallback",
      {
        file: "app/actions/ai-agent-onboarding.ts",
        find: "        user_id: certRecipient.userId,",
        replace: "        user_id: certRecipient.userId ?? params.agentId,",
      },
      assertNoAgentIdInNotificationRecipient,
    )

    // S4. THE SPECIFICITY CONTROL FOR C7. A bare local named `agentId` that HOLDS
    //     a users.id — the shape lib/kernel/manager-signals.ts and
    //     lib/kernel/stalled-deferrals-runner.ts both use after resolving — must
    //     stay GREEN. C7 asserts a schema fact, not a naming convention; a guard
    //     that flagged the name would have demanded "fixes" to two already-correct
    //     writers and taught everyone to ignore it.
    {
      const c: Control = {
        file: "lib/video/video-event-reactions.ts",
        find: "    user_id: userId,\n    brokerage_id: brokerageId,\n    type: row.type,",
        replace: "    user_id: agentId,\n    brokerage_id: brokerageId,\n    type: row.type,",
      }
      const before = raw(c.file)
      const patched = before.replace(c.find, c.replace)
      if (patched === before) {
        console.log("  ✗ SPECIFICITY CONTROL S4 a bare local named agentId — PATCH DID NOT APPLY")
        failures.push("specificity control did not apply: bare agentId local")
      } else {
        const beforeSha = sha(c.file)
        writeFileSync(resolve(ROOT, c.file), patched)
        let stillGreen = false
        try {
          const marker = failures.length
          stillGreen = assertNoAgentIdInNotificationRecipient()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, c.file), before)
          if (sha(c.file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${c.file}`)
            console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
          }
        }
        if (stillGreen) {
          console.log("  ✓ SPECIFICITY CONTROL S4 a bare local named `agentId` — stayed GREEN (C7 asserts a schema fact, not a naming convention)")
        } else {
          console.log("  ✗ SPECIFICITY CONTROL S4 — went RED; C7 is flagging names rather than constructs")
          failures.push("C7 specificity control went red: the assertion is name-based")
        }
      }
    }

    // ── WAVE 24 ──────────────────────────────────────────────────────────────

    // 37. A `sequence_step_executions` writer loses its stamp — the W24 defect on
    //     the ledger the channel-order learner counts. The find-string reaches
    //     into `sequence_id` because THREE writers in this file use the same
    //     `brokerageId` anchor; the 8-space indent belongs to the authority-gate
    //     one alone.
    controlled(
      "a sequence_step_executions insert loses brokerage_id",
      {
        file: "lib/campaign-sequences/step-executor.ts",
        find: "        brokerage_id: brokerageId,\n        sequence_id: enrollment.sequence_id,",
        replace: "        sequence_id: enrollment.sequence_id,",
      },
      assertWaveTwentyFourInsertsStampTenant,
    )

    // 38. THE DEPTH-1 DEMOTION CONTROL, on smart_assistant_suggestions — and this
    //     is the shape the real row already had: the alert and contact ids are
    //     serialized into `action_payload_json`, so `brokerage_id` sitting beside
    //     them looks exactly like a stamp and is one level too deep to be one.
    controlled(
      "smart_assistant_suggestions: brokerage_id demoted into the action_payload_json object (present as text, absent as a stamp)",
      {
        file: "lib/property-alerts/alert-notifier.ts",
        find: "      brokerage_id:        alertRecipient.brokerageId,\n",
        replace: "",
      },
      () => {
        const p = resolve(ROOT, "lib/property-alerts/alert-notifier.ts")
        const cur = readFileSync(p, "utf8")
        const nested = cur.replace(
          "JSON.stringify({ alert_id: alert.id, contact_id: alert.contact_id })",
          "JSON.stringify({ brokerage_id: alertRecipient.brokerageId, alert_id: alert.id, contact_id: alert.contact_id })",
        )
        if (nested === cur) {
          failures.push("smart_assistant_suggestions nested-stamp control second patch did not apply")
          return false
        }
        writeFileSync(p, nested)
        return assertWaveTwentyFourInsertsStampTenant()
      },
    )

    // 39. THE BLOCK-BODIED FAN-OUT loses its stamp. Ten notifications writers are
    //     the concise `=> ({…})` shape and control 25 covers those; this is the
    //     OTHER one — `=> { … return {…} }` — and if the scan could not follow it,
    //     D1 would be red for the wrong reason and this control would prove
    //     nothing. D7 is what separates the two, and it is asserted above.
    controlled(
      "the BLOCK-bodied social_posts fan-out loses brokerage_id (`.map(x => { … return {…} })`)",
      {
        file: PRESET_FANOUT,
        find: "      brokerage_id:   args.brokerageId,\n",
        replace: "",
      },
      assertWaveTwentyFourInsertsStampTenant,
    )

    // 40. THE ARGUMENT BECOMES UNPROVABLE. `.insert(rowsToInsert)` resolves to a
    //     row object; `.insert(rowsToInsert.slice(0))` does not. A stamp that
    //     cannot be seen is not a stamp that can be trusted, so D1 must call this
    //     an offender rather than pass over it — and D7 must say WHICH shape
    //     stopped resolving.
    controlled(
      "a social_posts insert argument stops resolving to a row object (unprovable is an OFFENDER, not a pass)",
      {
        file: PRESET_FANOUT,
        find: ".insert(rowsToInsert)",
        replace: ".insert(rowsToInsert.slice(0))",
      },
      () => assertWaveTwentyFourInsertsStampTenant() && assertBlockBodiedRowMapperResolves(),
    )

    // 41. An `open_house_attendees` writer loses its stamp — the row then falls
    //     out of `endOpenHouseEvent`'s `.eq("event_id", …).eq("brokerage_id", …)`
    //     and the attendee is never scored.
    controlled(
      "an open_house_attendees insert loses brokerage_id",
      {
        file: "app/actions/open-house-automation.ts",
        find: "          brokerage_id: event.brokerage_id,\n          contact_id: params.contactId,",
        replace: "          contact_id: params.contactId,",
      },
      assertWaveTwentyFourInsertsStampTenant,
    )

    // 42. A wave-24 writer DELETED rather than stamped — D1 alone goes green.
    controlled(
      "a wave-24 writer removed rather than stamped",
      {
        file: "lib/campaign-sequences/step-executor.ts",
        find: 'from("sequence_step_executions")',
        replace: 'from("sequence_step_executions_disabled")',
      },
      assertWaveTwentyFourWritersStillExist,
    )

    // 43. The channel-order learner loses its brokerage predicate — it would then
    //     rank channels over every tenant's sends at once and advise each
    //     brokerage from the platform's aggregate.
    controlled(
      "the channel-order learner loses its brokerage predicate",
      {
        file: "lib/campaign-sequences/channel-order-runner.ts",
        find: '    .eq("brokerage_id", brokerageId)\n',
        replace: "",
      },
      assertWaveTwentyFourReadersNarrow,
    )

    // 44. The broker cron-run history loses its brokerage predicate.
    controlled(
      "the broker cron-run history loses its brokerage predicate",
      {
        file: "app/actions/system-health.ts",
        find: '    .eq("brokerage_id", ctx.brokerageId)\n    .order("started_at", { ascending: false })',
        replace: '    .order("started_at", { ascending: false })',
      },
      assertWaveTwentyFourReadersNarrow,
    )

    // 45. THE CONTROL THAT PROVES THE `destructuresError` FIX. The attendee read
    //     stops destructuring `error`. Under the OLD walk-back — first match,
    //     `[^;]*$` in a tree with no semicolons — this stayed GREEN, because the
    //     `open_house_events` UPDATE three lines above answered on its behalf.
    //     That was a false green on the exact property being asserted.
    controlled(
      "the open-house attendee read stops destructuring `error` (the false-green the last-match walk-back closed)",
      {
        file: "app/actions/seller-open-house.ts",
        find: "const { data: attendees, error: attendeesError } = await supabase",
        replace: "const { data: attendees } = await supabase",
      },
      assertWaveTwentyFourReadersNarrow,
    )

    // 46. A FOURTH untenanted cron write appears — `brokerage_id: null` used to
    //     turn D1 green without thinking. D1 stays green BY DESIGN (an explicit
    //     decision is not an omission); D4 is what must catch it.
    controlled(
      "a NEW cron site starts stamping `brokerage_id: null` (D1 green by design — D4 must go red)",
      {
        file: "lib/kernel/cron-logging.ts",
        find: "        brokerage_id: input.brokerage_id ?? null,",
        replace: "        brokerage_id: null,",
      },
      assertWaveTwentyFourExplicitNullsAreAllowListed,
    )

    // 47. …and the same patch is the D6 defect: the accepted tenant dropped again,
    //     which is exactly how this column came to be NULL for every caller.
    controlled(
      "createCronRunContext stops carrying the brokerage_id it was given",
      {
        file: "lib/kernel/cron-logging.ts",
        find: "        brokerage_id: input.brokerage_id ?? null,",
        replace: "        brokerage_id: null,",
      },
      assertCronContextCarriesItsInputTenant,
    )

    // 48. THE DISJUNCTION COLLAPSES INTO AN EQUALITY. REWRITTEN IN WAVE 27 with
    //     D5 itself: the old control ADDED a predicate to an unscoped read,
    //     which is now the correct state rather than the defect. The defect it
    //     must model today is the seductive one — swapping the `.or()` for the
    //     `.eq()` that "looks stricter". It is not stricter, it is wrong:
    //     `NULL = <uuid>` is NULL, so every untenanted platform sweep — all of
    //     them, since no cron route passes a brokerage_id — disappears from the
    //     only surface that reports it, and the broker gets an empty page.
    controlled(
      "the platform cron reader's `.or()` tenant scope collapses into an `.eq()` (every untenanted sweep goes dark)",
      {
        file: "app/actions/pl-truth-engine.ts",
        find: "    (auth.isPlatformAdmin ? runsBase : runsBase.or(tenantScope))",
        replace: '    (auth.isPlatformAdmin ? runsBase : runsBase.eq("brokerage_id", auth.brokerageId))',
      },
      assertPlatformCronReadersStayCrossTenant,
    )

    // 48b. THE SCOPE GOES AWAY ENTIRELY — the wave-24 state, where a broker_admin
    //      read every other tenant's cron job names and failure text through a
    //      service client with no predicate at all. D5 must still catch this.
    controlled(
      "the platform cron reader drops its tenant scope entirely (back to cross-tenant reads on a service client)",
      {
        file: "app/actions/pl-truth-engine.ts",
        find: "    (auth.isPlatformAdmin ? runsBase : runsBase.or(tenantScope))",
        replace: "    runsBase",
      },
      assertPlatformCronReadersStayCrossTenant,
    )

    // ── WAVE 25 · `activities` ────────────────────────────────────────────────

    // 49. E1: the SECURITY INVOKER repair regresses. The net-sheet start event
    //     goes back to trusting the trigger — whose first matching branch is
    //     `contact_id → contacts`, read under the SESSION caller's RLS, where an
    //     agent sees only their own contacts. Refused 23502, silently.
    controlled(
      "the net-sheet start event drops its stamp and trusts the SECURITY INVOKER trigger again",
      {
        file: "app/actions/cma-presentation/net-sheet-calculator.ts",
        find: '      brokerage_id: brokerageId,\n      activity_type: "seller.net_sheet.started",',
        replace: '      activity_type: "seller.net_sheet.started",',
      },
      assertWaveTwentyFiveRepairsStampTenant,
    )

    // 50. E1 again, on the BRANCH GAP class and in a different file — a control
    //     that only ever exercises one shape proves one shape. `entity_type:
    //     "lead"` matches nothing in the chain, so this row cannot be saved by any
    //     branch however the caller is authenticated.
    controlled(
      "the lead readiness transition drops its stamp (entity_type 'lead' matches no trigger branch)",
      {
        file: "lib/lead-readiness/readiness-logger.ts",
        find: "    brokerage_id: tenant.brokerageId,\n    // activities.contact_id FKs contacts(id)",
        replace: "    // activities.contact_id FKs contacts(id)",
      },
      assertWaveTwentyFiveRepairsStampTenant,
    )

    // 51. E2: a NEW unstamped `activities` writer appears in a file that is not on
    //     the trigger-covered allow-list. This is the whole point of the list —
    //     "the trigger handles it" depends on the anchor AND the client, and
    //     neither is visible to a scanner, so it must be a decision somebody
    //     records rather than a default nobody notices.
    controlled(
      "a new unstamped activities writer appears outside the trigger-covered allow-list",
      {
        file: "lib/lead-governance/sla-monitor.ts",
        find: "  const { error } = await supabase.from('activities').insert({\n    // TENANT: the lead's own brokerage — `leads.brokerage_id` is NOT NULL.\n    brokerage_id: tenant.brokerageId,",
        replace:
          "  await supabase.from('activities').insert({ entity_type: 'lead', activity_type: 'stray' })\n" +
          "  const { error } = await supabase.from('activities').insert({\n    brokerage_id: tenant.brokerageId,",
      },
      assertTriggerCoveredSetIsExact,
    )

    // 52. E2b: a new `.insert(<identifier>)` the assertion scanner cannot resolve.
    //     It must be READ, not assumed — in either direction. Three of the four
    //     pinned ones turned out to be correctly stamped, and counting them as
    //     defects is precisely the habit that produced every wrong number in this
    //     sequence; excusing them silently is the opposite error.
    controlled(
      "a new unresolvable .insert(<identifier>) on activities appears unpinned",
      {
        file: "lib/property-matching/match-logger.ts",
        find: "  const { error, count } = await supabase.from('activities').insert(records)",
        replace:
          "  const strayRow = { entity_type: 'listing', entity_id: listingId }\n" +
          "  await supabase.from('activities').insert(strayRow)\n" +
          "  const { error, count } = await supabase.from('activities').insert(records)",
      },
      assertUnresolvableActivitiesSitesArePinned,
    )

    // 53. E3: a trigger-covered row loses the anchor that made it covered. This is
    //     `sla-monitor`'s defect reproduced on a file the allow-list vouches for —
    //     the row stays on the covered list, the trigger now matches nothing, and
    //     every SLA breach signal is refused 23502 while the caller reads
    //     `{ success: true }`.
    //
    //     THE TARGET WAS CHOSEN BY A CONTROL FAILING FIRST. The obvious pick,
    //     `contact-lifecycle-sync`, STAYED GREEN — and correctly so: those rows
    //     also carry `agent_user_id`, which is the trigger's eighth branch, so
    //     flipping `entity_type` leaves them genuinely covered and E3 was right to
    //     say so. `emitSLABreachSignal` is the row whose `entity_type` is its ONLY
    //     anchor, which is what makes it the real negative control.
    controlled(
      "a trigger-covered row loses its ONLY anchor (the sla-monitor defect, on a vouched-for file)",
      {
        file: "lib/buyer-lifecycle/extensions/sla-metadata.ts",
        find: '    activity_type: "buyer.lifecycle.sla_breach",\n    entity_type: "contact",',
        replace: '    activity_type: "buyer.lifecycle.sla_breach",\n    entity_type: "lead",',
      },
      assertTriggerCoveredSitesCarryAnAnchor,
    )

    // 54. E4: the compliance dashboard stops narrowing. 28 readers AND an equality
    //     predicate on this table; a stamped row is worth exactly what they
    //     compare, and a reader that drops the predicate is a cross-tenant leak
    //     rather than a missing row.
    controlled(
      "the compliance flag dashboard stops narrowing activities by brokerage",
      {
        file: "app/actions/compliance/dashboard.ts",
        find: '    .eq("brokerage_id", brokerageId)\n    .eq("activity_type", OFFER_COMPLIANCE_FLAG_EVENT)',
        replace: '    .eq("activity_type", OFFER_COMPLIANCE_FLAG_EVENT)',
      },
      assertWaveTwentyFiveReadersNarrow,
    )

    // 55. E4: …and the same reader stops reading its `error`, so a refused read
    //     renders as "no compliance items right now".
    controlled(
      "the compliance flag dashboard stops destructuring its error",
      {
        file: "app/actions/compliance/dashboard.ts",
        find: "  const { data: flags, error: flagsError } = await supabase",
        replace: "  const { data: flags } = await supabase",
      },
      assertWaveTwentyFiveReadersNarrow,
    )

    // 56. E5: a service-client covered writer switches to a session client. The 22
    //     sites in that half of the allow-list are covered BECAUSE the service role
    //     bypasses RLS; under a session client the same `entity_type: 'contact'`
    //     anchor is limited to `agent_read_own_contacts` and the coverage claim is
    //     void without a single line of the insert changing.
    controlled(
      "a service-client covered writer switches to a session client (coverage claim voided invisibly)",
      {
        file: "lib/buyer-search/search-logger.ts",
        find: "import { createServiceClient } from '@/lib/supabase/service'",
        replace: "import { createClient as createServiceClient } from '@/lib/supabase/server'",
      },
      assertCoveredServiceWritersStayService,
    )

    // 57. E6: one of the 18 callers of the UNRESOLVED helper stops stamping. The
    //     helper passes its row straight through, so the scanner sees nothing at
    //     all — the callers are the only place this can be asserted.
    controlled(
      "a logLifecycleActivity caller stops stamping (invisible to the scanner: the helper passes the row through)",
      {
        file: "app/actions/seller-listing/execution-engine.ts",
        find: '    brokerage_id:  brokerageId,\n    agent_id:      await resolveAgentId(supabase as any, userId),\n    listing_id:    listingId,\n    activity_type: "seller.appointment.scheduled",',
        replace: '    agent_id:      await resolveAgentId(supabase as any, userId),\n    listing_id:    listingId,\n    activity_type: "seller.appointment.scheduled",',
      },
      assertLifecycleHelperCallersStamp,
    )

    // 58. E7: a second `resolveLeadBrokerageId` appears. Two resolvers is how two
    //     callers come to stamp two different values for one lead — and a row
    //     stamped with the WRONG brokerage is exactly as invisible to its reader
    //     as an unstamped one. Wave 23's badge-count lesson.
    controlled(
      "a second resolveLeadBrokerageId is defined alongside the shared one",
      {
        file: "lib/lead-governance/sla-monitor.ts",
        find: 'import { resolveLeadBrokerageId } from "@/lib/activities/activity-tenant"',
        replace:
          'async function resolveLeadBrokerageId(c: any, id: string) {\n' +
          '  const { data } = await c.from("leads").select("brokerage_id").eq("id", id).maybeSingle()\n' +
          '  return { ok: true as const, brokerageId: data?.brokerage_id ?? null }\n' +
          '}',
      },
      assertOneLeadTenantResolver,
    )

    // ── SPECIFICITY CONTROLS (these must stay GREEN) ─────────────────────────

    // S1. THE STATEMENT-LEVEL CONTROL, on a wave-23 table. The same stamped
    //     insert split across chained lines — a line-oriented scan anchored on
    //     "the line after .insert(" sails past this. The construct scan must
    //     still find the stamp and stay GREEN.
    {
      const c: Control = {
        file: "lib/vendor-governance/usage-logger.ts",
        find: "      const { error: usageLogError } = await supabase.from('automation_errors').insert({\n        brokerage_id: event.brokerageId,",
        replace:
          "      const { error: usageLogError } = await supabase\n        .from('automation_errors')\n\n        .insert({\n        brokerage_id: event.brokerageId,",
      }
      const before = raw(c.file)
      const patched = before.replace(c.find, c.replace)
      if (patched === before) {
        console.log("  ✗ SPECIFICITY CONTROL S1 the automation_errors insert split across chained lines — PATCH DID NOT APPLY")
        failures.push("specificity control did not apply: wrapped automation_errors insert")
      } else {
        const beforeSha = sha(c.file)
        writeFileSync(resolve(ROOT, c.file), patched)
        let stillGreen = false
        try {
          const marker = failures.length
          stillGreen = assertWaveTwentyThreeInsertsStampTenant()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, c.file), before)
          if (sha(c.file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${c.file}`)
            console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
          }
        }
        if (stillGreen) {
          console.log("  ✓ SPECIFICITY CONTROL S1 the automation_errors insert split across chained lines — stayed GREEN (statement-level, as required)")
        } else {
          console.log("  ✗ SPECIFICITY CONTROL S1 — went RED; the scan is line-oriented")
          failures.push("wrapped automation_errors control went red: scan is line-oriented")
        }
      }
    }

    // S2. THE WINDOW-BOUNDARY CONTROL. A READ on a wave-23 table immediately
    //     followed by an INSERT on a DIFFERENT table must NOT be attributed here.
    //     Without the `.from(` cut this produced 26 phantom "unstamped" sites.
    {
      const c: Control = {
        file: "lib/lead-readiness/readiness-logger.ts",
        find: '  console.error("[ReadinessLogger] Readiness anomaly detected for lead:", leadId, anomalyDescription)',
        replace:
          '  await supabase.from("automation_errors").select("id").eq("id", leadId)\n' +
          '  await supabase.from("some_other_table").insert({ id: leadId })\n' +
          '  console.error("[ReadinessLogger] Readiness anomaly detected for lead:", leadId, anomalyDescription)',
      }
      const before = raw(c.file)
      const patched = before.replace(c.find, c.replace)
      if (patched === before) {
        console.log("  ✗ SPECIFICITY CONTROL S2 read-then-other-table-insert — PATCH DID NOT APPLY")
        failures.push("specificity control did not apply: window boundary")
      } else {
        const beforeSha = sha(c.file)
        writeFileSync(resolve(ROOT, c.file), patched)
        let stillGreen = false
        try {
          const marker = failures.length
          stillGreen = assertWaveTwentyThreeInsertsStampTenant()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, c.file), before)
          if (sha(c.file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${c.file}`)
            console.log(`  ✗ FAILED TO RESTORE ${c.file}`)
          }
        }
        if (stillGreen) {
          console.log("  ✓ SPECIFICITY CONTROL S2 a READ on the table followed by an INSERT on another — stayed GREEN (window cut at the next .from()")
        } else {
          console.log("  ✗ SPECIFICITY CONTROL S2 — went RED; the insert window runs past the next .from()")
          failures.push("window-boundary control went red")
        }
      }
    }

    // ── WAVE 27 CONTROLS ─────────────────────────────────────────────────────

    // W1 — one of the three columns fed from a different expression. This is the
    //      original defect's SHAPE (one component answering "who is the human"
    //      more than one way), not its original spelling.
    controlled(
      "the claim action notifies a different identity from the one it assigns",
      {
        file: W27_ACTION,
        find: "    user_id:      ctx.userId,",
        replace: "    user_id:      ctx.brokerageId,",
      },
      assertHandoffWritesOneIdentity,
    )

    // W1b — the one identifier still feeds all three columns, but its ROOT is
    //       rebound to the request input. Every write still spells `ctx.userId`;
    //       only the binding underneath crosses back to the body. This is the
    //       hop that makes W1b a construct rather than a spelling test.
    controlled(
      "the session binding behind the claimant is quietly rebound to the request input",
      {
        file: W27_ACTION,
        find: "  const ctx = await getStaffAgentContext()",
        replace: "  const ctx = { ...(input as unknown as { userId: string; brokerageId: string }), isAuthenticated: true }",
      },
      assertHandoffWritesOneIdentity,
    )

    // W2a — THE DEFECT ITSELF, restored: the voice/isa console passing the
    //       `agents.id` it holds to the panel. Proven live to be 23503 on all
    //       three writes when the panel wrote them; today there is no prop to
    //       feed, and re-adding one must fail here.
    controlled(
      "the voice/isa console passes its agents.id to the handoff panel again",
      {
        file: "app/dashboard/voice/isa/page.tsx",
        find: "<HandoffQueuePanel queue={(handoffQueue || []) as any[]} />",
        replace: "<HandoffQueuePanel queue={(handoffQueue || []) as any[]} assignedToUserId={agentId} />",
      },
      assertHandoffCallersPassNoIdentity,
    )

    // W2b — the action's input grows an identity field: the body-supplied
    //       tenant/claimant on a service client, the IDOR shape (§4).
    controlled(
      "claimHandoffAction's input declares a request-supplied userId",
      {
        file: W27_ACTION,
        find: "export async function claimHandoffAction(input: {\n  qualificationId: string\n})",
        replace: "export async function claimHandoffAction(input: {\n  qualificationId: string\n  userId: string\n})",
      },
      assertHandoffCallersPassNoIdentity,
    )

    // W3 — the fail-closed gate stops checking the tenant.
    controlled(
      "the claim action no longer refuses a session without a brokerage",
      {
        file: W27_ACTION,
        find: "  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) {",
        replace: "  if (!ctx.isAuthenticated || !ctx.userId) {",
      },
      assertHandoffCallersPassNoIdentity,
    )

    // W4 — the ambiguous prop reintroduced on the component's contract.
    controlled(
      "HandoffQueuePanelProps re-declares the ambiguous `agentId`",
      {
        file: W27_PANEL,
        find: "  queue: QualifiedContact[]\n}",
        replace: "  queue: QualifiedContact[]\n  agentId: string\n}",
      },
      assertAmbiguousHandoffPropIsGone,
    )

    // W5b — the notification write stops reading its own refusal. This is the
    //       exact shape that made three refused writes look like a completed
    //       handoff: supabase-js resolves, so nothing throws and nothing is read.
    controlled(
      "the handoff notification write stops destructuring `error`",
      {
        file: W27_ACTION,
        find: "const { error: notifyErr } = await svc.from(\"notifications\").insert({",
        replace: "await svc.from(\"notifications\").insert({",
      },
      assertHandoffWritesDestructureError,
    )

    // W5c — the panel regains a direct write, in the browser, where the reactor
    //       cannot be reached.
    controlled(
      "the handoff panel makes a direct browser write again",
      {
        file: W27_PANEL,
        find: "      result = await claimHandoffAction({ qualificationId })",
        replace: "      const { error: _w5c } = await supabase.from(\"notifications\").insert({ user_id: qualificationId })\n      result = await claimHandoffAction({ qualificationId })",
      },
      assertHandoffWritesDestructureError,
    )

    // W5d — the action hand-rolls the lifecycle row beside the spine. The write
    //       reads its error, so only the spine rule can catch it.
    controlled(
      "the claim action inserts its own lifecycle_events row beside emitKernelEvent",
      {
        file: W27_ACTION,
        find: "  const emitted = await emitKernelEvent({",
        replace: "  const { error: _w5d } = await svc.from(\"lifecycle_events\").insert({ event_type: \"ai_isa_handoff_to_agent\" })\n  const emitted = await emitKernelEvent({",
      },
      assertHandoffWritesDestructureError,
    )

    // W6a — the ISA assignment writer putting the assignment engine's agents.id
    //       straight back into a users(id) column.
    controlled(
      "the ISA assignment writer writes evaluateAndAssignLead's agents.id into assigned_to_agent_id",
      {
        file: W27_ISA_ASSIGNMENT_WRITER,
        find: "          assigned_to_agent_id: recipient.userId,",
        replace: "          assigned_to_agent_id: assignResult.agentId ?? null,",
      },
      assertIsaAssignmentResolvesRecipient,
    )

    // W6b — the shared resolver replaced by a private `agents.user_id` read.
    //       Two resolvers is how two callers come to disagree about which human
    //       an agent row belongs to — E7's rule, on a second table.
    controlled(
      "the ISA assignment writer grows a private agents.user_id resolver",
      {
        file: W27_ISA_ASSIGNMENT_WRITER,
        find: "    const { resolveAgentRecipient } = await import('@/lib/notifications/recipient-tenant')\n    const recipient = await resolveAgentRecipient(supabase, assignResult.agentId)",
        replace: "    const { data: agentRow } = await supabase.from('agents').select('user_id').eq('id', assignResult.agentId).maybeSingle()\n    const recipient = { ok: true as const, userId: agentRow?.user_id ?? null }",
      },
      assertIsaAssignmentResolvesRecipient,
    )

    // S5. SPECIFICITY FOR W4. These pages pass `agentId` to OTHER components on
    //     the SAME page — `CoachingInsightsPanel`, `ISAConfigSummary` — where it
    //     genuinely is an `agents.id` and is correct. W4 is scoped to the
    //     `<HandoffQueuePanel>` element, so a NEW `agentId` prop on a sibling
    //     component must stay GREEN. A guard that flags the identifier anywhere
    //     on the page would force the wrong fix on three correct call sites.
    {
      const file = "app/dashboard/voice/isa/page.tsx"
      const before = raw(file)
      const beforeSha = sha(file)
      const patched = before.replace(
        "      <ISAConfigSummary config={voiceConfig} agentId={agentId} />",
        "      <ISAConfigSummary config={voiceConfig} agentId={agentId} secondAgentId={agentId} />",
      )
      let stayedGreen = false
      if (patched === before) {
        console.log("  ✗ SPECIFICITY CONTROL S5 sibling component keeps its agentId — PATCH DID NOT APPLY")
        failures.push("specificity control did not apply: sibling agentId prop")
      } else {
        try {
          writeFileSync(resolve(ROOT, file), patched)
          const marker = failures.length
          stayedGreen = assertHandoffCallersPassNoIdentity() && assertAmbiguousHandoffPropIsGone()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, file), before)
          if (sha(file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${file}`)
            console.log(`  ✗ FAILED TO RESTORE ${file}`)
          }
        }
        if (stayedGreen) {
          console.log("  ✓ SPECIFICITY CONTROL S5 an `agentId` prop on a SIBLING component — stayed GREEN (W4 is scoped to <HandoffQueuePanel>, where the id space is the defect)")
        } else {
          console.log("  ✗ SPECIFICITY CONTROL S5 — went RED; W4 is flagging the identifier rather than the call site")
          failures.push("W4 specificity control went red: the assertion is not scoped to HandoffQueuePanel")
        }
      }
    }

    // S6. SPECIFICITY FOR W2b. The action's input may grow a NON-identity field
    //     (a reason, a note) without tripping the identity rule. If S6 goes
    //     red, W2b is flagging any new field rather than a request-supplied
    //     identity.
    {
      const file = W27_ACTION
      const before = raw(file)
      const beforeSha = sha(file)
      const patched = before.replace(
        "export async function claimHandoffAction(input: {\n  qualificationId: string\n})",
        "export async function claimHandoffAction(input: {\n  qualificationId: string\n  claimNote?: string\n})",
      )
      let stayedGreen = false
      if (patched === before) {
        console.log("  ✗ SPECIFICITY CONTROL S6 non-identity input field — PATCH DID NOT APPLY")
        failures.push("specificity control did not apply: non-identity input field")
      } else {
        try {
          writeFileSync(resolve(ROOT, file), patched)
          const marker = failures.length
          stayedGreen = assertHandoffCallersPassNoIdentity()
          while (failures.length > marker) failures.pop()
        } finally {
          writeFileSync(resolve(ROOT, file), before)
          if (sha(file) !== beforeSha) {
            failures.push(`FAILED TO RESTORE ${file}`)
            console.log(`  ✗ FAILED TO RESTORE ${file}`)
          }
        }
        if (stayedGreen) {
          console.log("  ✓ SPECIFICITY CONTROL S6 a non-identity field on the action's input — stayed GREEN (W2b flags request-supplied identities, not new fields)")
        } else {
          console.log("  ✗ SPECIFICITY CONTROL S6 — went RED; W2b is flagging every new input field")
          failures.push("W2b specificity control went red: the check is not scoped to identity fields")
        }
      }
    }

    // S3. THE SCOPE CONTROL. C1 excludes `scripts/` because the simulators carry
    //     defective inserts as STRING FIXTURES. That exclusion must be scoped to
    //     scripts/ and must NOT quietly cover a real writer under app/ or lib/ —
    //     so an unstamped insert added to a lib/ file goes RED while the identical
    //     text added to a scripts/ file stays GREEN.
    {
      const libFile = "lib/vendor-governance/usage-logger.ts"
      const scriptFile = "scripts/ai-ops-simulator.ts"
      const stub = '\nawait supabase.from("automation_errors").insert({ workflow_name: "s3_probe" })\n'
      const libBefore = raw(libFile)
      const scriptBefore = raw(scriptFile)
      const libSha = sha(libFile)
      const scriptSha = sha(scriptFile)
      let scriptStayedGreen = false
      let libWentRed = false
      try {
        writeFileSync(resolve(ROOT, scriptFile), scriptBefore + stub)
        const m1 = failures.length
        scriptStayedGreen = assertWaveTwentyThreeInsertsStampTenant()
        while (failures.length > m1) failures.pop()
        writeFileSync(resolve(ROOT, libFile), libBefore + stub)
        const m2 = failures.length
        libWentRed = !assertWaveTwentyThreeInsertsStampTenant()
        while (failures.length > m2) failures.pop()
      } finally {
        writeFileSync(resolve(ROOT, scriptFile), scriptBefore)
        writeFileSync(resolve(ROOT, libFile), libBefore)
        if (sha(scriptFile) !== scriptSha || sha(libFile) !== libSha) {
          failures.push("FAILED TO RESTORE the S3 control files")
          console.log("  ✗ FAILED TO RESTORE the S3 control files")
        }
      }
      if (scriptStayedGreen && libWentRed) {
        console.log("  ✓ SPECIFICITY CONTROL S3 the scripts/ exclusion is scoped — identical defect GREEN in scripts/, RED in lib/")
      } else {
        console.log(
          `  ✗ SPECIFICITY CONTROL S3 — scripts/ stayed green: ${scriptStayedGreen}, lib/ went red: ${libWentRed}`,
        )
        failures.push("scope control failed: the scripts/ exclusion is not scoped as described")
      }
    }
  }

  console.log("")
  if (failures.length) {
    console.log(`FAILED (${failures.length})`)
    for (const f of failures) console.log(`  · ${f}`)
    process.exit(1)
  }
  console.log("PASSED")
}

main()
