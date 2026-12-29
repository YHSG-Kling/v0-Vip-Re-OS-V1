#!/usr/bin/env tsx
/**
 * scripts/data-steward-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Data Steward (10th manager) — proves the manager's ONE rule end-to-end:
 * data moves across the spine's boundaries WITHOUT silent loss.
 *
 *   Layer 1 — the pure steward core (no DB):
 *     • mergeIdentityFields  — dedup-merge: most-complete value wins, a real
 *       conflict is preserved (returned for notes), never silently dropped.
 *     • routeUnknownToNotes  — ingress: known canonical fields map to columns,
 *       EVERYTHING else routes to notes ("match their field to the best
 *       matching and anything else gets put in as notes").
 *     • CANONICAL_CONTACT_FIELDS — the protected identity/address field set
 *       must stay in lockstep with the live contacts schema snapshot.
 *
 *   Layer 2 — live DB round-trip (real schema, full cleanup):
 *     Drives the same write shapes contact-capture.ts uses — a CRM-flavored
 *     CSV row routed through the REAL routeUnknownToNotes lands as a contact
 *     (mapped columns + unmapped-to-notes), then a colliding second capture is
 *     merged with the REAL mergeIdentityFields and the conflict line is
 *     verified in notes. Deletes every test row (including on failure).
 *     Requires SUPABASE_SERVICE_ROLE_KEY; skips cleanly without it.
 *
 * Run:  npx tsx scripts/data-steward-simulator.ts   (npm run test:data-steward)
 */
import {
  CANONICAL_CONTACT_FIELDS,
  mergeIdentityFields,
  routeUnknownToNotes,
} from "../lib/data-steward/field-steward"
import {
  ENUM_VOCABULARIES,
  normalizeEnumValue,
  normalizeRowEnums,
  sanitizeEnumValue,
} from "../lib/data-steward/value-normalizer"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { classifyContactType } from "../lib/contact-types"

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

// ─────────────────────────────────────────────────────────────────────────────
// LAYER 1 — pure steward core
// ─────────────────────────────────────────────────────────────────────────────

function testCanonicalFieldSet() {
  console.log("\n[Layer 1 · canonical field set ⟷ live contacts schema]")
  // Every protected field must exist on the live contacts snapshot — if a rename
  // ever lands in the DB, this fails before any boundary starts dropping data.
  const contactsCols = new Set(SCHEMA_SNAPSHOT.contacts)
  const missing = CANONICAL_CONTACT_FIELDS.filter((f) => !contactsCols.has(f))
  check("every canonical field exists on contacts", missing.length === 0, missing.join(", "))
  const leadsCols = new Set(SCHEMA_SNAPSHOT.leads)
  const missingLeads = CANONICAL_CONTACT_FIELDS.filter((f) => !leadsCols.has(f))
  check("every canonical field exists on leads (lossless promotion)", missingLeads.length === 0, missingLeads.join(", "))
}

function testLosslessMerge() {
  console.log("\n[Layer 1 · mergeIdentityFields — lossless dedup merge]")
  const m1 = mergeIdentityFields<Record<string, string | null>>(
    { first_name: "Ann", email: "", phone: "3055550100", city: null },
    { email: "ann@x.com", phone: "3055559999", city: "Miami" },
  )
  check("empty fields filled from incoming", m1.merged.email === "ann@x.com" && m1.merged.city === "Miami")
  check("existing non-empty value survives", m1.merged.phone === "3055550100")
  check("conflicting incoming value preserved as conflict, not dropped",
    m1.conflicts.length === 1 && m1.conflicts[0].includes("3055559999"))
  check("same value (case/space-insensitive) → no conflict",
    mergeIdentityFields({ email: "A@X.com" }, { email: " a@x.com " }).conflicts.length === 0)
  check("null/undefined incoming never overwrites",
    mergeIdentityFields({ phone: "111" }, { phone: null as any }).merged.phone === "111")
  // The exact own-but-don't-live case: mailing must merge independently of physical.
  const m2 = mergeIdentityFields<Record<string, string | null>>(
    { address: "1 Main St", mailing_address: null },
    { address: null, mailing_address: "PO Box 9" },
  )
  check("mailing fills independently of physical address",
    m2.merged.address === "1 Main St" && m2.merged.mailing_address === "PO Box 9" && m2.conflicts.length === 0)
}

function testIngressRouting() {
  console.log("\n[Layer 1 · routeUnknownToNotes — import field routing]")
  const crmRow = {
    "First Name": "Lin", "Last Name": "Wu", "Email Address": "lin@x.com",
    "Mobile Phone": "3055550111", "Home Phone": "3055550222",
    "Street Address": "9 Palm Ave", City: "Miami", State: "FL", Zip: "33133",
    "Anniversary": "2019-06-12", "Favorite Color": "teal",
  }
  const aliases = {
    "First Name": "first_name", "Last Name": "last_name", "Email Address": "email",
    "Mobile Phone": "phone", "Home Phone": "phone_secondary",
    "Street Address": "address", City: "city", State: "state", Zip: "zip_code",
  }
  const r = routeUnknownToNotes(crmRow, { aliases })
  check("aliased CRM headers map to canonical columns",
    r.mapped.first_name === "Lin" && r.mapped.phone === "3055550111" &&
    r.mapped.phone_secondary === "3055550222" && r.mapped.zip_code === "33133")
  check("unmapped columns route to notes (never dropped)",
    r.notes.includes("Anniversary=2019-06-12") && r.notes.includes("Favorite Color=teal"))
  check("unmapped kv also returned structured", r.unmapped["Favorite Color"] === "teal")
  check("fully-mapped payload → empty notes", routeUnknownToNotes({ email: "a@x.com" }).notes === "")
  check("empty values are skipped, not noted", !routeUnknownToNotes({ junk: "" }).notes.includes("junk"))
}

function testValueNormalization() {
  console.log("\n[Layer 1 · value normalization — imported values → canonical vocabulary]")

  // Vocabulary integrity: the normalizer's canonical lists must be EXACTLY what the
  // live check constraints allow (copied from pg_constraint on 2026-06-09). If a
  // migration changes a constraint, this fails before imports start writing
  // values the DB rejects — or worse, values reporting doesn't recognize.
  const LIVE_CONSTRAINTS: Record<string, string[]> = {
    // contact_type is DERIVED from the GENERATED vocabulary cache, not retyped
    // (CLAUDE.md §2 — do not pin an assertion to a waypoint). It was a hand-copied
    // 12-value list "re-read 2026-08-23"; m539 had collapsed lifetime / past_client
    // onto lifetime_customer and m563 then REMOVED 'client' (owner: "client isn't a
    // type"), so a hand-kept copy would have declared a value the live CHECK refuses
    // to be inside the constraint — i.e. this vocabulary-integrity check would have
    // passed a normalizer that writes rows the database drops (23514). The other
    // three lists below have no generated source and stay written out.
    contact_type: [...(CHECK_VOCABULARIES.contacts?.contact_type ?? [])],
    lead_temperature: ['hot', 'warm', 'cold'],
    lender_status: ['cash', 'pre_approved', 'needs_pre_approval', 'unknown'],
    preferred_channel: ['phone', 'email', 'sms'], // TS contract (captureContact)
  }
  for (const [field, allowed] of Object.entries(LIVE_CONSTRAINTS)) {
    const vocab = ENUM_VOCABULARIES[field]
    const outOfBounds = vocab.canonical.filter((v) => !allowed.includes(v))
    check(`${field}: vocabulary ⊆ live constraint`, outOfBounds.length === 0, outOfBounds.join(", "))
    const synTargetsOk = Object.values(vocab.synonyms).every((t) => vocab.canonical.includes(t))
    check(`${field}: every synonym maps to a canonical value`, synTargetsOk)
  }

  // Tier-1 behavior — the messy values another CRM actually exports.
  check('"SELLER" → seller (case)', normalizeEnumValue("contact_type", "SELLER").value === "seller")
  check('"Hot Lead!" → hot (synonym + punctuation)', normalizeEnumValue("lead_temperature", "Hot Lead!").value === "hot")
  check('"B" → warm (letter grading)', normalizeEnumValue("lead_temperature", "B").value === "warm")
  check('"Txt Only" → sms', normalizeEnumValue("preferred_channel", "Txt Only").value === "sms")
  check('"Pre-Approved" → pre_approved', normalizeEnumValue("lender_status", "Pre-Approved").value === "pre_approved")
  // m1361 (wave 159, lane CT): 'sphere' is no longer a contact_type, so "SOI" must NOT resolve to a column value — it is a
  // RELAY the import hands to captureContact, which files it as the 'sphere' TAG. Same strength as the old pin ("SOI" →
  // exactly 'sphere'), now on the path that carries it: unresolved as a value AND relayed as exactly 'sphere'.
  check('"SOI" → not a contact_type (m1361)', normalizeEnumValue("contact_type", "SOI").value === null)
  const soiRow = normalizeRowEnums({ contact_type: "SOI" })
  check('"SOI" → relayed as exactly "sphere" (the tag captureContact writes)', soiRow.relayed.contact_type === "sphere"
    && soiRow.resolved.contact_type === undefined, JSON.stringify(soiRow))
  check('a relay is never handed to the AI matcher (not in unresolved)', !soiRow.unresolved.some((u) => u.field === "contact_type"))
  check('a relay gets an audit line', soiRow.transforms.some((t) => t.includes('"SOI"') && t.includes('"sphere"')))
  check('"Other" is NOT a relay — it names nothing and stays unresolved',
    normalizeRowEnums({ contact_type: "Other" }).unresolved.some((u) => u.field === "contact_type"))
  check("sanitize rejects a relay spelling as a contact_type", sanitizeEnumValue("contact_type", "sphere") === null)
  // Relay integrity: every relay target must be read by THE ONE classifier as type NULL plus that tag, or as that
  // not-a-consumer class (the vendor refusal) — otherwise the relay would hand captureContact a spelling it misfiles.
  const relayLands = (target: string) => {
    const r = classifyContactType(target)
    return r.type === null && (r.tags.includes(target) || r.notAConsumerContact === target)
  }
  for (const [field, vocab] of Object.entries(ENUM_VOCABULARIES)) {
    const relays = vocab.relays ?? {}
    const badTargets = Object.entries(relays).filter(([, t]) => field !== "contact_type" || !relayLands(t)).map(([k, t]) => `${k}→${t}`)
    check(`${field}: every relay lands as a tag or a not-a-consumer refusal`, badTargets.length === 0, badTargets.join(", "))
    const shadowed = Object.keys(relays).filter((k) => k in vocab.synonyms || vocab.canonical.includes(k))
    check(`${field}: no relay key is also a synonym or a canonical value`, shadowed.length === 0, shadowed.join(", "))
  }
  // POSITIVE CONTROL — the relay-integrity predicate rejects a relay onto a storable type and onto nonsense.
  check("CONTROL: relay predicate rejects a storable type ('buyer') and nonsense", !relayLands("buyer") && !relayLands("galactic"))
  check('nonsense → unresolved (never guesses)', normalizeEnumValue("contact_type", "Galactic Overlord").value === null)
  check('empty → unresolved', normalizeEnumValue("contact_type", "  ").value === null)

  // AI-output gate — a hallucinated value can never reach a column.
  check("sanitize accepts literal canonical", sanitizeEnumValue("lead_temperature", "hot") === "hot")
  check("sanitize rejects off-vocabulary AI proposal", sanitizeEnumValue("lead_temperature", "scorching") === null)
  check("sanitize rejects non-string", sanitizeEnumValue("lead_temperature", 42 as any) === null)

  // Row-level partitioning: resolved vs transform-audit vs unresolved.
  const row = normalizeRowEnums({
    contact_type: "Home Buyer", lead_temperature: "hot",
    lender_status: "Mystery Money", preferred_channel: "text",
  })
  check("row: synonyms resolved", row.resolved.contact_type === "buyer" && row.resolved.preferred_channel === "sms")
  check("row: exact match has NO transform line", !row.transforms.some((t) => t.startsWith("lead_temperature")))
  check("row: transformed values get audit lines", row.transforms.some((t) => t.includes('"Home Buyer" → "buyer"')))
  check("row: unresolved collected for the batched AI pass",
    row.unresolved.length === 1 && row.unresolved[0].field === "lender_status")
}

// ─────────────────────────────────────────────────────────────────────────────
// LAYER 2 — live DB round-trip (real schema, real steward functions, cleanup)
// ─────────────────────────────────────────────────────────────────────────────

type Cleanup = { table: string; column: string; value: string }

async function testLiveImportAndMerge() {
  console.log("\n[Layer 2 · live import → contact → colliding capture → lossless merge]")
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY ||
      !(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    console.log("  ⏭  Skipped — SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set (pure layer still ran).")
    return
  }
  const { createServiceClient } = await import("../lib/supabase/service")
  const svc = createServiceClient()
  const RUN = `__steward_${Date.now()}__`
  const email = `${RUN}@example.com`
  const cleanup: Cleanup[] = []

  try {
    const { data: brk } = await svc.from("brokerages").select("id").limit(1).single()
    if (!brk) { console.log("  ⏭  Skipped — no brokerage in DB."); return }
    const brokerageId = (brk as { id: string }).id

    // 1. IMPORT: a CRM-flavored row through the REAL ingress router, then the same
    //    insert shape contact-capture's CREATE path writes.
    const row = {
      first_name: "Stew", last_name: "Ardman", email, phone: "3055550100",
      "Home Phone": "3055550222", address: "9 Palm Ave", city: "Miami",
      state: "FL", "Zip": "33133", "Mailing Address": "PO Box 9",
      "Anniversary": "2019-06-12",
    }
    const { mapped, notes } = routeUnknownToNotes(row, {
      aliases: { "Home Phone": "phone_secondary", "Zip": "zip_code", "Mailing Address": "mailing_address" },
    })
    const { data: created, error: cErr } = await svc.from("contacts").insert({
      brokerage_id: brokerageId,
      first_name: mapped.first_name, last_name: mapped.last_name,
      email: mapped.email, phone: mapped.phone, phone_secondary: mapped.phone_secondary,
      address: mapped.address, city: mapped.city, state: mapped.state,
      zip_code: mapped.zip_code, mailing_address: mapped.mailing_address,
      notes: notes || null, source: "import", tcpa_consent: false, dnc_status: false,
    }).select("*").single()
    check("import row lands as contact", !cErr && !!created, cErr?.message)
    if (!created) throw new Error("contact insert failed")
    cleanup.push({ table: "contacts", column: "id", value: (created as any).id })
    check("mapped CRM columns persisted (phone_secondary / zip_code / mailing_address)",
      (created as any).phone_secondary === "3055550222" &&
      (created as any).zip_code === "33133" &&
      (created as any).mailing_address === "PO Box 9")
    check("unmapped column preserved in notes", `${(created as any).notes}`.includes("Anniversary=2019-06-12"))

    // 2. MERGE: colliding capture (same email, conflicting phone, new mailing city)
    //    through the REAL steward merge, then the same update shape the MERGE path writes.
    const incoming = { first_name: "Stew", last_name: "Ardman", email, phone: "3055559999", mailing_city: "Tampa" }
    const { merged, conflicts } = mergeIdentityFields(created as any, incoming)
    const noteLine = conflicts.length ? `[merge via import] ${conflicts.join("; ")}` : ""
    const mergedNotes = [(created as any).notes, noteLine].filter(Boolean).join("\n")
    const { error: uErr } = await svc.from("contacts").update({
      first_name: merged.first_name, last_name: merged.last_name, email: merged.email,
      phone: merged.phone, phone_secondary: merged.phone_secondary,
      address: merged.address, city: merged.city, state: merged.state, zip_code: merged.zip_code,
      mailing_address: merged.mailing_address, mailing_city: merged.mailing_city,
      mailing_state: merged.mailing_state, mailing_zip: merged.mailing_zip,
      notes: mergedNotes, updated_at: new Date().toISOString(),
    }).eq("id", (created as any).id)
    check("steward merge update succeeds against live schema", !uErr, uErr?.message)

    const { data: after } = await svc.from("contacts").select("*").eq("id", (created as any).id).single()
    check("existing phone survives the collision", (after as any)?.phone === "3055550100")
    check("conflicting phone preserved in notes (lossless)",
      `${(after as any)?.notes}`.includes("3055559999"))
    check("empty mailing_city filled from incoming", (after as any)?.mailing_city === "Tampa")
    check("original import note still intact after merge",
      `${(after as any)?.notes}`.includes("Anniversary=2019-06-12"))
  } catch (err) {
    check("live steward round-trip completed", false, err instanceof Error ? err.message : String(err))
  } finally {
    for (const c of cleanup.reverse()) {
      await svc.from(c.table).delete().eq(c.column, c.value)
    }
    const { count } = await svc.from("contacts").select("id", { count: "exact", head: true }).eq("email", email)
    check("cleanup: zero test rows left", (count ?? 0) === 0)
  }
}

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" Data Steward simulator (lossless boundaries: import · dedup-merge · promotion)")
  console.log("══════════════════════════════════════════════════")
  testCanonicalFieldSet()
  testLosslessMerge()
  testIngressRouting()
  testValueNormalization()
  await testLiveImportAndMerge()
  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) { console.log(" ✗ Failures:"); for (const f of failures) console.log(`   - ${f}`); process.exit(1) }
  console.log(" ✅ Data Steward verified — no boundary drops a field (test rows cleaned up)")
}

main()
