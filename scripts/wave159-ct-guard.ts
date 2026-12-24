#!/usr/bin/env tsx
/**
 * scripts/wave159-ct-guard.ts — `npm run test:wave159-ct` (wave 159, round QZ, lane CT). No database, no network.
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CODE HALF OF m1361. m1361 (APPLIED 2026-12-16) narrowed contacts_contact_type_check to the owner's four — buyer,
 * seller, both, lifetime_customer. A sphere contact is now contact_type NULL plus the contacts.tags TAG 'sphere' (a
 * referral partner the tag 'referral_partner'). Every reader that used to find the sphere with
 * `.in("contact_type", SPHERE_/LIFETIME_CONTACT_TYPES)` would therefore find NONE of them, and supabase-js resolves an
 * empty match exactly like "you have no sphere" (CLAUDE.md §3). The survivor is the roster in lib/contact-types.ts — a
 * TYPE half and a TAG half (LIFETIME_ROSTER, SPHERE_ROSTER, contactRosterOrFilter, isOnContactRoster).
 *
 * WHAT IS PROVEN
 *   A  the roster's pure halves: the PostgREST or-filter it emits, and the row predicate.
 *   B  THE REAL READER lib/sphere/next-best-actions.ts rankSphereActions, driven on scripts/in-memory-supabase.ts:
 *      a contact with contact_type NULL + tags ['sphere'] IS found; another tenant's identically tagged contact is NOT;
 *      POSITIVE CONTROL — a lifetime_customer by type is found, and the pre-m1361 type-only filter MISSES the tag row
 *      (so the proof is not vacuous: the defect it guards against is real on this fake).
 *   C  THE REAL READER lib/kernel/referral-radar.ts runReferralRadar (its past-client pull), same three facts.
 *   D  STRIPPED-source census over the eight sphere/lifetime readers lane CT moved: none still filters the sphere by the
 *      type list alone, each reads the roster, and every roster read sits in a chain that carries a tenant predicate.
 *      POSITIVE CONTROLS show the finders still see the defect, and do not see it inside a comment.
 *   E  THE ROW PREDICATE isLifetimeRelationshipType reads the same roster (type, or the 'sphere' tag — from the row's
 *      tags, or the tag a legacy 'sphere' spelling reads as), and THE REAL PLANNER planNextBestExperience gives a tag-only
 *      sphere contact the wave-108 lifetime video routed via sphere_of_influence; its loader and the sphere follow-up
 *      conductor select `tags` so a stored row carries it. CONTROLS: a referral-partner tag and an untagged NULL do not.
 *
 * MOVED PINS (wave 159, lane CV — owner §3, 2026-12-22: "Sphere is not lifetime history … A sphere member is never a lifetime
 * customer by relationship alone"). Lane CT kept the 'sphere' TAG on THE LIFETIME ROSTER; lane CV takes it off. The checks
 * below that pinned "the tag row is lifetime" now pin "the tag row is in the SPHERE MANAGER's book (SPHERE_MANAGER_ROSTER) and
 * NOT lifetime", each beside a REGRESSION CONTROL that fails on CT's old rule: the radar's past-client pull is the typed row
 * alone (scanned 3 → 1), the planner gives the tag row the agent's personal touch instead of the lifetime video, and the
 * campaign audience of a relationship-only person is none (null) instead of lifetime_customer. The FINDING half of CT's
 * proof stands unchanged: the Sphere Manager's readers still find the tag row (B), in their own tenant only.
 *
 * BLIND SPOTS (published beside the number): memSupabase enforces no CHECK, FK or RLS, so the tag row is seeded as the
 * live database holds it after m1361, not written through the CHECK; PostgREST's real `cs` operator is modelled by the
 * fake (array contains every element); the census reads the eight files lane CT changed, not every contacts reader in the
 * tree (scripts/contact-vocabulary-guard.ts holds the whole-tree rule that no no-type spelling reaches Postgres); the server
 * actions among the eight (ai-sphere-management, ai-client-gifting, ai-referral-management, ai-predictions) and the NPV
 * cron are held by the census here, and aiSegmentSphere is driven by scripts/wave159-f5-guard.ts.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { memSupabase, type Row } from "./in-memory-supabase"
import { blankStrings, stripComments } from "./strip-comments"
import {
  LIFETIME_ROSTER,
  SPHERE_MANAGER_ROSTER,
  SPHERE_ROSTER,
  LIFETIME_CONTACT_TYPES,
  contactRosterOrFilter,
  isOnContactRoster,
  isLifetimeRelationshipType,
  canonicalContactType,
} from "../lib/contact-types"
import { planNextBestExperience, EXPERIENCE_CONTACT_COLUMNS, type NextBestExperienceInput } from "../lib/ai-isa/lead-action-plan"
import { rankSphereActions } from "../lib/sphere/next-best-actions"
import { runReferralRadar, isPastClient } from "../lib/kernel/referral-radar"
import { platformFollowupPolicy } from "../lib/ai-isa/followup-policy"

const ROOT = process.cwd()
let pass = 0, fail = 0
const fails: string[] = []
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`) }
}

const A = "aaaaaaaa-0000-4000-8000-0000000000a1"
const B = "bbbbbbbb-0000-4000-8000-0000000000b2"
const AG_A = "agent-a", AG_A2 = "agent-a2", AG_B = "agent-b"
const OLD = new Date(Date.now() - 200 * 86_400_000).toISOString()

/** The world as the live database holds it AFTER m1361. */
function world(): Record<string, Row[]> {
  const c = (id: string, brokerage_id: string, agent_id: string, contact_type: string | null, tags: string[] | null, extra: Row = {}): Row =>
    ({ id, contact_id: `${id}-cid`, brokerage_id, agent_id, contact_type, tags, first_name: id, last_name: "Test", last_contacted_at: OLD, nurture_status: null, ...extra })
  return {
    contacts: [
      c("a-tag", A, AG_A, null, ["sphere"]),                 // THE CASE: a sphere contact after m1361 — must be found
      c("a-life", A, AG_A, "lifetime_customer", []),         // POSITIVE CONTROL: a past client by type — must be found
      c("a-buyer", A, AG_A, "buyer", ["vip"]),               // not on the roster
      c("a-untyped", A, AG_A, null, null),                   // not on the roster
      c("a-referral", A, AG_A, null, ["referral_partner"]),  // on the SPHERE roster, not the LIFETIME one
      c("a2-tag", A, AG_A2, null, ["sphere"]),               // same tenant, another agent (agent scope)
      c("b-tag", B, AG_B, null, ["sphere"]),                 // ANOTHER TENANT, identically tagged — must NOT be found
      c("b-life", B, AG_B, "lifetime_customer", []),         // another tenant's past client — must NOT be found
    ],
    home_value_estimates: [],
    relationship_edges: [],
    agent_client_messages: [],
    notifications: [],
  }
}

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" wave 159 · lane CT — the sphere is a TAG since m1361; the readers still find it, in their own tenant only")
  console.log("══════════════════════════════════════════════════")

  // ─── A. the roster's pure halves ─────────────────────────────────────────────
  console.log("\n[A · the roster — a TYPE half and a TAG half]")
  // MOVED PIN (lane CV): LIFETIME_ROSTER was "type OR tagged 'sphere'"; it is the TYPE alone — the tag half moved to the Sphere
  // Manager's ownership roster. REGRESSION CONTROL: CT's filter string is no longer what the lifetime roster emits.
  check("LIFETIME_ROSTER's filter: lifetime_customer by TYPE alone (lane CV)",
    contactRosterOrFilter(LIFETIME_ROSTER) === "contact_type.in.(lifetime_customer)", contactRosterOrFilter(LIFETIME_ROSTER))
  check("SPHERE_MANAGER_ROSTER's filter: lifetime_customer by type OR tagged 'sphere' (the Sphere Manager's book — CT's old lifetime filter)",
    contactRosterOrFilter(SPHERE_MANAGER_ROSTER) === "contact_type.in.(lifetime_customer),tags.cs.{sphere}"
    && contactRosterOrFilter(LIFETIME_ROSTER) !== "contact_type.in.(lifetime_customer),tags.cs.{sphere}", contactRosterOrFilter(SPHERE_MANAGER_ROSTER))
  check("SPHERE_ROSTER's filter: lifetime_customer by type OR tagged 'sphere' OR tagged 'referral_partner'",
    contactRosterOrFilter(SPHERE_ROSTER) === "contact_type.in.(lifetime_customer),tags.cs.{sphere},tags.cs.{referral_partner}", contactRosterOrFilter(SPHERE_ROSTER))
  check("isOnContactRoster: the tag row and a legacy 'sphere' TYPE are on the SPHERE MANAGER's roster; the typed row is on both",
    isOnContactRoster(SPHERE_MANAGER_ROSTER, { contact_type: null, tags: ["sphere"] })
    && isOnContactRoster(SPHERE_MANAGER_ROSTER, { contact_type: "sphere" })
    && isOnContactRoster(LIFETIME_ROSTER, { contact_type: "lifetime_customer", tags: null })
    && isOnContactRoster(SPHERE_MANAGER_ROSTER, { contact_type: "lifetime_customer", tags: null }))
  check("REGRESSION CONTROL (lane CT's pin now fails) — the tag row and a legacy 'sphere' TYPE are NOT on the lifetime roster",
    !isOnContactRoster(LIFETIME_ROSTER, { contact_type: null, tags: ["sphere"] }) && !isOnContactRoster(LIFETIME_ROSTER, { contact_type: "sphere" }))
  check("POSITIVE CONTROL — isOnContactRoster refuses a buyer, an untagged NULL, and (lifetime roster) a referral partner",
    !isOnContactRoster(LIFETIME_ROSTER, { contact_type: "buyer", tags: ["vip"] })
    && !isOnContactRoster(LIFETIME_ROSTER, { contact_type: null, tags: null })
    && !isOnContactRoster(LIFETIME_ROSTER, { contact_type: null, tags: ["referral_partner"] })
    && isOnContactRoster(SPHERE_ROSTER, { contact_type: null, tags: ["referral_partner"] }))
  check("isPastClient (the radar's row gate) reads the lifetime roster: the typed row is a past client; the tag row and the buyer are not (lane CV)",
    !isPastClient({ contact_type: null, tags: ["sphere"], nurture_status: null })
    && isPastClient({ contact_type: "lifetime_customer", tags: null, nurture_status: null })
    && !isPastClient({ contact_type: "buyer", tags: ["vip"], nurture_status: null }))
  check("…a sphere member who was in a 'lifetime' NURTURE is still not a past client (nurture received ≠ business completed); 'closed' nurture still is",
    !isPastClient({ contact_type: null, tags: ["sphere"], nurture_status: "lifetime" })
    && isPastClient({ contact_type: "buyer", tags: null, nurture_status: "closed" }))

  // ─── B. rankSphereActions — the real reader on the in-memory database ─────────
  console.log("\n[B · lib/sphere/next-best-actions.ts rankSphereActions — GONE QUIET, driven]")
  {
    const svc = memSupabase(world())
    const policy = platformFollowupPolicy().sphere
    const ranked = await rankSphereActions(svc, { brokerageId: A, policy, limit: 50 })
    const quiet = new Set(ranked.filter((r) => r.signal === "gone_quiet").map((r) => r.contactId))
    check("a contact with contact_type NULL + tags ['sphere'] IS found (tenant A, brokerage-wide)", quiet.has("a-tag"), [...quiet])
    check("another tenant's identically tagged contact is NOT found (nor its past client)", !quiet.has("b-tag") && !quiet.has("b-life"), [...quiet])
    check("POSITIVE CONTROL — a lifetime_customer by TYPE is found", quiet.has("a-life"), [...quiet])
    check("off-roster contacts are not found (a buyer, an untyped NULL, a referral partner on the LIFETIME roster)",
      !quiet.has("a-buyer") && !quiet.has("a-untyped") && !quiet.has("a-referral"), [...quiet])
    check("exactly the roster: tenant A's three roster rows (a-tag, a-life, a2-tag) and nothing else",
      quiet.size === 3 && quiet.has("a2-tag"), [...quiet])

    const scoped = await rankSphereActions(memSupabase(world()), { brokerageId: A, agentId: AG_A, policy, limit: 50 })
    const scopedQuiet = new Set(scoped.filter((r) => r.signal === "gone_quiet").map((r) => r.contactId))
    check("agent-scoped: the agent's own tag row is found, a colleague's tag row is not",
      scopedQuiet.has("a-tag") && !scopedQuiet.has("a2-tag") && !scopedQuiet.has("b-tag"), [...scopedQuiet])

    // POSITIVE CONTROL for the whole proof: on this same fake, the pre-m1361 shape — the TYPE list alone — misses the tag
    // row. If this ever passed, the fake would not be able to tell the fix from the defect.
    const { data: typeOnly, error: typeOnlyErr } = await memSupabase(world()).from("contacts").select("id")
      .eq("brokerage_id", A).in("contact_type", [...LIFETIME_CONTACT_TYPES])
    const typeOnlyIds = ((typeOnly ?? []) as Row[]).map((r) => r.id)
    check("POSITIVE CONTROL — the pre-m1361 type-only filter MISSES the tag row on this fake (the defect is real here)",
      !typeOnlyErr && typeOnlyIds.includes("a-life") && !typeOnlyIds.includes("a-tag"), { typeOnlyIds, typeOnlyErr })
  }

  // ─── C. runReferralRadar — the past-client pull ─────────────────────────────────
  console.log("\n[C · lib/kernel/referral-radar.ts runReferralRadar — the past-client pull, driven]")
  {
    const svc = memSupabase(world())
    let res: Awaited<ReturnType<typeof runReferralRadar>> | null = null
    let err: string | null = null
    const logged: unknown[][] = []
    const origError = console.error
    console.error = (...a: unknown[]) => { logged.push(a) }
    try {
      // No contact carries a life-event signal, so the pass reads, scans and proposes NOTHING — `scanned` is the pull.
      res = await runReferralRadar(A, { now: new Date(), copyGenerator: async () => null }, svc)
    } catch (e) { err = e instanceof Error ? e.message : String(e) } finally { console.error = origError }
    check("the radar pass ran on the in-memory database without throwing", err === null && res !== null, err ?? undefined)
    // MOVED PIN (lane CV): tenant A's pull is the TYPED past client alone (a-life). Lane CT pulled the two sphere tag rows too
    // (scanned 3); a sphere friend is not a past client, so the radar no longer reads them as one. B's rows, the buyer, the
    // untyped and the referral partner are not pulled either.
    check("the past-client pull finds tenant A's typed past client and nothing else — no sphere tag row, nothing of tenant B (scanned = 1; lane CT's 3 now fails)",
      res?.scanned === 1, res)
    check("POSITIVE CONTROL — nothing was proposed (no life-event signal), so `scanned` measured the pull alone",
      res !== null && res.detected === 0 && res.nudges === 0 && res.touchpoints === 0, res)
    check("no refused read was logged by the pull", logged.length === 0, logged.map((l) => l.map(String).join(" ")))
  }

  // ─── D. stripped-source census over the eight readers lane CT moved ─────────────
  console.log("\n[D · census — the sphere is not filtered by the type list alone; every roster read carries its tenant]")
  const READERS = [
    "app/actions/ai-client-gifting.ts",
    "app/actions/ai-referral-management.ts",
    "app/actions/ai-sphere-management.ts",
    "app/actions/ai-predictions.ts",
    "app/api/cron/lifetime-npv-forecast-rollup/route.ts",
    "lib/kernel/brokerage-twin.ts",
    "lib/sphere/next-best-actions.ts",
    "lib/kernel/referral-radar.ts",
  ]
  // The defect: a contact_type filter whose list is the type-only roster (spread or bare).
  const TYPE_ONLY = /\.in\(\s*["']contact_type["']\s*,\s*(?:\[\s*\.\.\.\s*)?(?:SPHERE|LIFETIME)_CONTACT_TYPES\b/
  // The roster read: `.or(contactRosterOrFilter(…))`, or the radar's `.or(orClause)` built from contactRosterOrTerms.
  const ROSTER_OR = /\.or\(\s*(?:contactRosterOrFilter\(|orClause\s*\))/g
  const TENANT = /\.eq\(\s*["'](?:brokerage_id|agent_id)["']/
  /** Every roster read in `src` (comments stripped) and whether its OWN chain — back to the nearest `.from(` — names contacts and a tenant. */
  const rosterReads = (src: string) => [...src.matchAll(ROSTER_OR)].map((m) => {
    const head = src.lastIndexOf(".from(", m.index!)
    const chain = head < 0 ? "" : src.slice(head, m.index!)
    return { contacts: /^\.from\(\s*["']contacts["']\s*\)/.test(chain), tenant: TENANT.test(chain), line: src.slice(0, m.index!).split("\n").length }
  })
  let reads = 0
  for (const rel of READERS) {
    const raw = readFileSync(join(ROOT, rel), "utf8")
    const src = stripComments(raw)
    const code = blankStrings(src)
    const found = rosterReads(src)
    reads += found.length
    check(`${rel}: no contact_type filter by the type list alone`, !TYPE_ONLY.test(src), TYPE_ONLY.exec(src)?.[0])
    check(`${rel}: reads the roster (${found.length} roster read${found.length === 1 ? "" : "s"}), each on contacts with a tenant predicate`,
      found.length > 0 && found.every((f) => f.contacts && f.tenant) && /\bcontactRoster(?:OrFilter|OrTerms)\(/.test(code),
      found.filter((f) => !f.contacts || !f.tenant).map((f) => `line ${f.line}`).join(", ") || `${found.length} found`)
  }
  console.log(`  · ${READERS.length} files, ${reads} roster reads`)
  check("POSITIVE CONTROL — the type-only finder sees the defect, spread and bare, and not inside a comment",
    TYPE_ONLY.test(`q.in("contact_type", [...SPHERE_CONTACT_TYPES])`) && TYPE_ONLY.test(`q.in('contact_type', LIFETIME_CONTACT_TYPES)`)
    && !TYPE_ONLY.test(stripComments(`// was q.in("contact_type", [...SPHERE_CONTACT_TYPES])\nconst x = 1`)))
  check("POSITIVE CONTROL — the tenant finder flags a roster read with no tenant predicate, and passes one with it",
    (() => {
      const bad = rosterReads(`svc.from("contacts").select("id").or(contactRosterOrFilter(SPHERE_ROSTER))`)
      const good = rosterReads(`svc.from("contacts").select("id").eq("agent_id", a).or(contactRosterOrFilter(SPHERE_ROSTER))`)
      const other = rosterReads(`svc.from("contacts").eq("agent_id", a)\nsvc.from("leads").select("id").or(contactRosterOrFilter(SPHERE_ROSTER))`)
      return bad.length === 1 && !bad[0].tenant && good.length === 1 && good[0].tenant && good[0].contacts
        && other.length === 1 && !other[0].contacts && !other[0].tenant
    })())

  // ─── E. the row predicate and the experience planner ─────────────────────────────
  console.log("\n[E · isLifetimeRelationshipType + planNextBestExperience — the tag row gets the lifetime video]")
  {
    // MOVED PIN (lane CV): the tag row and a legacy 'sphere' spelling were lifetime; they are not. The typed row is.
    check("isLifetimeRelationshipType: the typed row is lifetime; the tag row (tags passed) and a legacy 'sphere' spelling are NOT (lane CV), and 'sphere' is never mapped onto a type",
      !isLifetimeRelationshipType(null, ["sphere"]) && isLifetimeRelationshipType("lifetime_customer")
      && !isLifetimeRelationshipType("sphere") && canonicalContactType("sphere") === null)
    check("POSITIVE CONTROL — isLifetimeRelationshipType refuses a referral-partner tag, an untagged NULL, a buyer, and a tag row whose tags were not passed",
      !isLifetimeRelationshipType(null, ["referral_partner"]) && !isLifetimeRelationshipType(null, null)
      && !isLifetimeRelationshipType("buyer", ["vip"]) && !isLifetimeRelationshipType(null))
    const NOW = new Date("2026-12-16T15:00:00Z")
    const plan = (person: NextBestExperienceInput["person"]) => planNextBestExperience({
      now: NOW, subject: "contact", nba: { memoryFacts: [] }, person,
      behavior: { touchpoints7d: 0, lastTouchpointChannel: null, portalEducationViews: 0 },
      transaction: null, education: null, fatigue: { riskLevel: null },
      policy: { complianceHardFlag: false, allowedChannels: ["email", "sms"], autoSendAllowed: true, videoAllowed: true },
    } as NextBestExperienceInput)
    const tagRow = plan({ contactType: null, persona: null, hasAssignedAgent: true, tags: ["sphere"] })
    // MOVED PIN (lane CV): the tag row got the lifetime memory video; it now gets the agent's own personal touch.
    check("planNextBestExperience: a contact_type NULL + tags ['sphere'] contact → the agent's personal touch (agent_intervention), NOT the lifetime video (lane CT's pin now fails)",
      tagRow.chosen.kind === "agent_intervention" && !tagRow.ranked.some((r) => r.kind === "video" && r.via === "sphere_of_influence"), tagRow.chosen)
    const typed = plan({ contactType: "lifetime_customer", persona: null, hasAssignedAgent: true, tags: null })
    check("POSITIVE CONTROL — a lifetime_customer by TYPE gets the same video, same route", typed.chosen.kind === "video" && typed.chosen.via === "sphere_of_influence", typed.chosen)
    const refRow = plan({ contactType: null, persona: null, hasAssignedAgent: true, tags: ["referral_partner"] })
    const untagged = plan({ contactType: null, persona: null, hasAssignedAgent: true, tags: null })
    check("CONTROL — a referral-partner tag and an untagged NULL get no lifetime video route",
      ![refRow, untagged].some((p) => p.ranked.some((r) => r.kind === "video" && r.via === "sphere_of_influence")), [refRow.chosen, untagged.chosen])
    const cols = EXPERIENCE_CONTACT_COLUMNS.split(",").map((c) => c.trim())
    const lap = blankStrings(stripComments(readFileSync(join(ROOT, "lib/ai-isa/lead-action-plan.ts"), "utf8")))
    const lapRaw = stripComments(readFileSync(join(ROOT, "lib/ai-isa/lead-action-plan.ts"), "utf8"))
    check("the loader reads `tags` (EXPERIENCE_CONTACT_COLUMNS) and hands it to the planner's person",
      cols.includes("tags") && /person:\s*\{[^}]*\btags:\s*Array\.isArray\(contact\.tags\)/.test(lap)
      && (lapRaw.match(/isLifetimeRelationshipType\(type,\s*input\.person\.tags\)/g) ?? []).length === 2, cols)
    const moments = stripComments(readFileSync(join(ROOT, "lib/sphere/followup-moments.ts"), "utf8"))
    check("the sphere follow-up conductor's contact read selects `tags` (it hands that row to the same loader)",
      /from\(\s*["']contacts["']\s*\)\s*\.select\(\s*"[^"]*\bcontact_type\b[^"]*\btags"/.test(moments))
    check("POSITIVE CONTROL — the census finders see a person with no tags and a select with no tags as missing",
      !/person:\s*\{[^}]*\btags:\s*Array\.isArray\(contact\.tags\)/.test(`person: { contactType: contact.contact_type ?? null }`)
      && !/from\(\s*["']contacts["']\s*\)\s*\.select\(\s*"[^"]*\bcontact_type\b[^"]*\btags"/.test(`from("contacts").select("id, contact_type, buyer_stage")`))
  }

  // ═══ E (review of 4d50bbdd2): every reader that classifies a STORED contact as lifetime hands over the row's TAGS ═══════════════
  // Since m1361 the sphere is a tag. A call that passes only contact_type sees a tag-only sphere contact as an ordinary one — the
  // follow-up arbiter then engaged it at once instead of through the approval-gated Sphere flow. Stripped source, strings blanked.
  {
    const ct = await import("../lib/contact-types")
    const cs = await import("../lib/campaigns/contact-sources")
    // MOVED PIN (lane CV): the tags still decide — but they decide "a sphere relationship", never "lifetime". A one-argument
    // caller would now misread a sphere member as an ordinary BUYER (the default), so the census below still requires the tags.
    check("isSphereManaged(NULL type, ['sphere']) is the Sphere Manager's; with no tags it is not (the gap a one-argument caller falls into); neither is lifetime",
      ct.isSphereManaged(null, ["sphere"]) === true && ct.isSphereManaged(null) === false
      && ct.isLifetimeRelationshipType(null, ["sphere"]) === false && ct.isLifetimeRelationshipType(null) === false)
    check("contactTypeForContact(NULL, ['sphere']) is NO campaign audience (null — relationship only; CT's lifetime_customer now fails); POSITIVE CONTROL — untagged NULL is still a buyer",
      cs.contactTypeForContact(null, ["sphere"]) === null && cs.contactTypeForContact(null) === "buyer"
      && cs.contactTypeForSource(cs.CONTACT_SOURCE_LEAD_MAGNET, null, ["sphere"]) === null && cs.contactTypeForSource(cs.CONTACT_SOURCE_LEAD_MAGNET, null) === "buyer")
    const { execSync } = await import("node:child_process")
    const files = execSync("git ls-files lib app", { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
    const argCount = (code: string, open: number): number => {
      let depth = 0, n = 1, empty = true
      for (let i = open; i < code.length; i++) {
        const ch = code[i]
        if (ch === "(" || ch === "[" || ch === "{") depth++
        else if (ch === ")" || ch === "]" || ch === "}") { depth--; if (depth === 0) return empty ? 0 : n }
        else if (ch === "," && depth === 1) n++
        else if (depth >= 1 && !/\s/.test(ch)) empty = false
      }
      return -1
    }
    const oneArgCalls = (code: string): number => {
      let k = 0
      for (const m of code.matchAll(/\b(isLifetimeRelationshipType|isSphereManaged|isRelationshipOnly|contactTypeForContact|contactTypeForSource)\(/g)) {
        if (/function\s+$/.test(code.slice(Math.max(0, m.index! - 12), m.index!))) continue
        const need = m[1] === "contactTypeForSource" ? 3 : 2 // the tags argument is the last one
        const got = argCount(code, m.index! + m[0].length - 1)
        if (got >= 0 && got < need) k++
      }
      return k
    }
    // NO exemption (review of 8ff653bff): a capture MERGES into a returning contact, so even the source-keyed enroller holds a stored
    // row — the lead-magnet read-back selects tags and contactTypeForSource hands them on.
    const ONE_ARG_ALLOWED: Record<string, number> = {}
    let calls = 0
    const offenders: string[] = []
    for (const rel of files) {
      const code = blankStrings(stripComments(readFileSync(join(ROOT, rel), "utf8")))
      calls += (code.match(/\b(isLifetimeRelationshipType|isSphereManaged|isRelationshipOnly|contactTypeForContact|contactTypeForSource)\(/g) ?? []).length
      const k = oneArgCalls(code)
      if (k > (ONE_ARG_ALLOWED[rel] ?? 0)) offenders.push(`${rel}: ${k} call(s) without tags`)
    }
    console.log(`    census: ${calls} call sites (definitions included) across ${files.length} lib/app files; no exemption`)
    check("no stored-contact reader classifies lifetime from contact_type alone (every call hands over the row's tags)", offenders.length === 0 && calls >= 10, offenders)
    check("POSITIVE CONTROL — the census sees a one-argument call and passes a two-argument one and a definition",
      oneArgCalls(`const z = isSphereManaged(c.contact_type)\nconst a = isLifetimeRelationshipType(c.contact_type)\nconst b = contactTypeForContact(t, c.tags)\nexport function isLifetimeRelationshipType(x) {}\nconst s = contactTypeForSource(k, t)\nconst u = contactTypeForSource(k, t, c.tags)`) === 3)
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed${fail === 0 ? " ✅ WAVE159_CT_PASS" : " ❌ WAVE159_CT_FAIL"}`)
  if (fail > 0) { console.log(fails.map((f) => `  - ${f}`).join("\n")); process.exit(1) }
}

main().catch((e) => { console.error(e); process.exit(1) })
