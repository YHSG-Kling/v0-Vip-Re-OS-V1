#!/usr/bin/env tsx
/**
 * scripts/referral-consolidation-simulator.ts (npm run test:referral-consolidation)
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE REFERRAL STATUS VOCABULARY, AND ONE FUNCTION THAT WRITES A REFERRAL.
 *
 * `referrals.status` is CHECK-constrained to seven values. FOUR places each
 * carried their own idea of that list, and they disagreed:
 *
 *   referral-pipeline-panel.tsx      "new","contacted","qualified","converted","closed"
 *   app/dashboard/agent/referrals    5 of the 7 — no "assigned", no "lost"
 *   app/referrals/pipeline/page.tsx  all 7 (the only one that was right)
 *   multi-persona.ts:trackReferral   all 7 — and ZERO callers
 *
 * WHAT THAT COST.
 *
 * 1. TWO STAGES ON THE BOARD COULD NOT BE SET. `new` and `converted` are in no
 *    constraint. Both call sites passed the board's string through
 *    `status as any` and awaited updateReferralStatus with no catch, so picking
 *    either stage sent an UPDATE the database refused and the UI showed nothing.
 *    Proved live: both inserts raise check_violation.
 *
 * 2. THREE STAGES HAD NO COLUMN. assigned / under_contract / lost referrals
 *    matched none of the board's five columns and rendered nowhere at all.
 *
 * 3. THE ONLY CODE THAT COULD WRITE referred_lead_id HAD NO CALLERS. trackReferral
 *    was the single writer of that column in the whole codebase, so in practice
 *    it was never set. Same for a partner-less referral (partner_id is nullable)
 *    and for closed_at stamped at creation.
 *
 * 4. THE CREATE DIALOG DROPPED WHAT IT COLLECTED. The referred person's name is
 *    a required field and went nowhere — referrals.referral_name, which every
 *    pipeline card renders, was never written by anything. "Potential Value" was
 *    folded into commission_amount, and Notes was sent as referral_source.
 *
 * 5. IT INVENTED A PARTNER TO SATISFY A REQUIRED ARGUMENT. Because partnerId was
 *    required, the panel created a referral_partners row named after the REFERRED
 *    person — backwards, a partner is who SENT the referral — then deleted it
 *    again as a compensating transaction when the insert failed.
 *
 * trackReferral is now retired: every one of its four unique capabilities was
 * moved onto the wired createReferral FIRST. Its `transactionId` parameter was
 * accepted and never written, so there was nothing there to carry over.
 * deletePartner, whose only caller was that rollback, is now a real affordance
 * on the partner list instead of becoming an orphan.
 *
 * Verified live on brokerage b0000000…0001: a partner-less referral at
 * status='assigned' with referred_lead_id set persisted with referral_name,
 * value_estimate and notes; a referral created at status='closed' carried
 * closed_at; 'new' and 'converted' were both refused by the constraint. Test
 * rows removed; ZZTEST residue = 0.
 */
import { readFileSync, existsSync } from "node:fs"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stripComments } from "./strip-comments"

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean) => {
  if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; fails.push(n); console.log(`  ✗ ${n}`) }
}
/** Comments stripped: this file's own prose must never satisfy an assertion. */
const src = (p: string) =>
  existsSync(p)
    ? stripComments(readFileSync(p, "utf8"))
    : ""

const VOCAB    = src("lib/referrals/referral-status.ts")
const ACTIONS  = src("app/actions/referrals/referral-actions.ts")
// Lane 76A: the ONE referrals insert moved out of the "use server" action into
// lib/referrals/referral-record.ts::insertReferralRecord (the AI-agent
// capture_referral tool reuses it). Column writes are asserted on the SURVIVOR;
// the action is asserted to pass each parameter through.
const RECORD   = src("lib/referrals/referral-record.ts")
const PANEL    = src("app/dashboard/referrals/components/os/referral-pipeline-panel.tsx")
const OSCLIENT = src("app/referrals/referrals-os-client.tsx")
const PIPECLI  = src("app/referrals/pipeline/pipeline-os-client.tsx")
const AGENTPG  = src("app/dashboard/agent/referrals/page.tsx")
const PERSONA  = src("app/actions/multi-persona.ts")

const LIVE = CHECK_VOCABULARIES.referrals?.status ?? []

console.log("\n── the vocabulary module mirrors the live constraint ──")
{
  check("the live constraint still has exactly 7 values", LIVE.length === 7)
  for (const v of LIVE) {
    check(`  '${v}' is offered by the module`, new RegExp(`value:\\s*"${v}"`).test(VOCAB))
  }
  // A member here that the database does not admit is the whole failure mode.
  const declared = [...VOCAB.matchAll(/value:\s*"([a-z_]+)"/g)].map((m) => m[1])
  check("the module offers nothing the constraint refuses",
    declared.every((d) => LIVE.includes(d)))
  check("…and offers every value the constraint admits",
    LIVE.every((v) => declared.includes(v)))
  check("the two states that cannot be stored are not offered",
    !/value:\s*"(new|converted)"/.test(VOCAB))
}

console.log("\n── no surface carries its own copy of the list ──")
{
  check("the board reads the module, not a local array",
    /REFERRAL_STATUSES/.test(PANEL) && !/const STATUSES\s*=\s*\[/.test(PANEL))
  check("…and no longer offers 'new' or 'converted'",
    !/"(new|converted)"/.test(PANEL))
  check("the agent pipeline builds its stages from the module",
    /PIPELINE_STAGES[^=]*=\s*REFERRAL_STATUSES\.map/.test(AGENTPG))
  check("…so 'assigned' and 'lost' now have a column",
    !/key:\s*"received"[\s\S]{0,300}?key:\s*"closed"/.test(AGENTPG))
  check("the row type takes its status from the module",
    /status:\s*ReferralStatus/.test(ACTIONS) &&
    !/status:\s*"received"\s*\|\s*"contacted"/.test(ACTIONS))
}

console.log("\n── every surface reads the module's labels, none formats its own ──")
{
  const PIPEPG = src("app/referrals/pipeline/page.tsx")
  const LIFETIME = src("app/lifetime-customers/page.tsx")
  check("the pipeline page dropped its local colour map",
    !/const statusColors\s*=\s*\{/.test(PIPEPG) && /referralStatusBadgeClass\(referral\.status\)/.test(PIPEPG))
  check("…and labels the status instead of regexing the stored value",
    /referralStatusLabel\(referral\.status\)/.test(PIPEPG) &&
    !/referral\.status\.replace\(/.test(PIPEPG))
  check("the lifetime-customers radar labels it too",
    /referralStatusLabel\(ref\.status\)/.test(LIFETIME) &&
    !/ref\.status\?\.replace\(/.test(LIFETIME))
}

console.log("\n── the `as any` that let an unstorable value reach the column is gone ──")
{
  check("referrals-os-client passes a typed status",
    /status:\s*ReferralStatus/.test(OSCLIENT) && !/status as any/.test(OSCLIENT))
  check("pipeline-os-client passes a typed status",
    /status:\s*ReferralStatus/.test(PIPECLI) && !/status as any/.test(PIPECLI))
  check("the board's prop is typed too",
    /onUpdateStatus:\s*\(referralId:\s*string,\s*status:\s*ReferralStatus\)/.test(PANEL))
  // A type is a compile-time promise. The server action takes client input.
  check("the server action validates the status at runtime as well",
    /if \(!isReferralStatus\(status\)\)/.test(ACTIONS))
}

console.log("\n── trackReferral's four capabilities live on the wired path ──")
{
  check("trackReferral is gone", !/export async function trackReferral/.test(PERSONA))
  check("…and its removal is recorded with named replacements",
    /CONSOLIDATED AWAY — trackReferral/.test(readFileSync("app/actions/multi-persona.ts", "utf8")))

  check("[1/4] the caller can choose the starting status",
    /status\?:\s*ReferralStatus/.test(ACTIONS))
  check("…defaulting to the canonical default, not a literal",
    /params\.status \?\? DEFAULT_REFERRAL_STATUS/.test(ACTIONS))

  check("[2/4] referred_lead_id has a caller-facing parameter",
    /referredLeadId\?:\s*string/.test(ACTIONS))
  check("…and the insert writes it (action passes it, survivor writes it)",
    // RULE, not spelling (§2): the caller's referredLeadId is read and reaches the insert — directly, or through the
    // local createReferral keeps (since 2026-12-21 a referred person landed as a lead can fill it too).
    // PIN MOVED (wave 159 Dec 22, lane RF): createReferral hands the caller's referredLeadId to THE one workflow
    // (recordReferral), which carries it onto the one insert (insertReferralRecord) unless the workflow itself landed or
    // promoted the referred person's lead. The rule (the caller's value reaches the column) is unchanged.
    (/referredLeadId:\s*params\.referredLeadId \?\? null/.test(ACTIONS) ||
      (/referredLeadId[^=\n]*=\s*params\.referredLeadId \?\? null/.test(ACTIONS) && /recordReferral\(db, \{[\s\S]{0,800}?\breferredLeadId\b/.test(ACTIONS)
        && /input\.referredLeadId \?\? null/.test(RECORD) && /insertReferralRecord\(svc as never, \{[\s\S]{0,400}?\breferredLeadId:\s*out\.referredLeadId/.test(RECORD))) &&
    /referred_lead_id:\s*input\.referredLeadId \?\? null/.test(RECORD))

  check("[3/4] a partner-less referral is expressible",
    // A missing partner is written as null. Since 2026-12-21 a referral still needs a referrer — a current customer
    // (referrerContactId) when there is no partner — but the partner itself stays optional.
    // Wave 159 Dec 22 (owner §5 "Anyone can provide a referral"): the referrer itself is optional too (a name typed in).
    /partnerId\?:\s*string/.test(ACTIONS) &&
    (/partner_id:\s*params\.partnerId \?\? null/.test(ACTIONS) ||
      (/const partnerIdIn = \(params\.partnerId \?\? ""\)\.trim\(\) \|\| null/.test(ACTIONS) && /partnerId:\s*partnerIdIn/.test(ACTIONS))) &&
    /partnerId:\s*input\.referrer\.partnerId \?\? null/.test(RECORD))
  check("…and the partner counter is skipped when there is no partner",
    // PIN MOVED (wave 159 Dec 22): the counter moved with the insert into the one workflow (recordReferral).
    /if \((?:params\.partnerId|partnerIdIn)\) \{[\s\S]{0,600}?increment_referral_received/.test(ACTIONS) ||
      /if \(input\.referrer\.partnerId\) \{[\s\S]{0,300}?increment_referral_received/.test(RECORD))

  // ASSERT THE RULE, NOT THE SPELLING (CLAUDE.md §2). This used to match the
  // literal `closed_at: status === "closed" ? … : null`, so it was pinned to one
  // way of writing the branch: hoisting the terminal into the named constant
  // REFERRAL_TERMINAL_WON — which is what the vocabulary module now exports, and
  // what stops a re-labelled stage leaving a stale "closed" behind — broke a
  // check about a behaviour that had not changed.
  //
  // The rule is: creating a referral in the WON terminal stamps the completion
  // columns, and creating it anywhere else leaves them null.
  {
    // BLIND SPOT FIXED (2026-12-21): this used to slice createReferral up to its first `.select("id")`. createReferral
    // had none, so the slice ran on into updateReferralStatus and the check read THAT function's terminal branch —
    // never the insert. The closed-on-arrival rule lives in the survivor the action calls (lib/referrals/
    // referral-record.ts::insertReferralRecord, the tombstone in createReferral says so), so the check reads it there
    // and also requires createReferral to route through it.
    const recordFn = RECORD.slice(RECORD.indexOf("export async function insertReferralRecord"))
    // PIN MOVED (wave 159 Dec 22): createReferral → recordReferral (the one workflow) → insertReferralRecord.
    const createFn = ACTIONS.slice(ACTIONS.indexOf("export async function createReferral"))
    const routes = /insertReferralRecord\s*\(/.test(createFn) || (/recordReferral\s*\(/.test(createFn) && /insertReferralRecord\s*\(/.test(RECORD.slice(RECORD.indexOf("async function runReferralIntake"))))
    const insert = routes ? recordFn : ""
    const terminalBranch = /status === (?:REFERRAL_TERMINAL_WON|"closed")/.test(insert)
    check("[4/4] a referral created already closed is stamped closed_at",
      terminalBranch && /closed_at/.test(insert) && /null/.test(insert))
    // converted_at rides with it (BURN-C 2026-09-04): the ROI rollups key on
    // converted_at, so a referral that ARRIVED won counted as closed and as
    // never converted. Same branch, same rule.
    check("…and converted_at with it, so the ROI rollups can see it",
      terminalBranch && /converted_at/.test(insert))
  }
}

console.log("\n── the create dialog's fields reach a column ──")
{
  check("referral_name is written (action passes referralName, survivor writes the column)",
    /referralName,/.test(ACTIONS) && /referral_name:\s*input\.referralName/.test(RECORD))
  check("…derived from the referred person, not from a partner row",
    /referralName[\s\S]{0,200}?params\.referredPerson\?\.firstName/.test(ACTIONS))
  check("value_estimate has its own parameter and is not folded into commission",
    /valueEstimate\?:\s*number/.test(ACTIONS) && /valueEstimate:\s*params\.valueEstimate \?\? null/.test(ACTIONS) && /value_estimate:\s*input\.valueEstimate \?\? null/.test(RECORD))
  // PIN MOVED (lane FX-B, wave 159 Dec 22). Root cause of the red: this pin read `notes: params.notes?.trim() || null` ANYWHERE in
  // the actions file. When createReferral's insert moved into the workflow (lane RF: createReferral → recordReferral →
  // insertReferralRecord) the literal left createReferral, and the pin stayed green only because createPartner's partner INSERT
  // carried the same literal — it was judging the WRONG function. Lane SP moved that insert to insertReferralPartner and the pin
  // went red on a tree where referrals.notes is still written correctly. The RULE, read where it now lives: CreateReferralParams
  // has `notes`, createReferral hands it on as `notes` (never as referralSource), and the one referral insert trims it into
  // referrals.notes while referral_source comes from referralSource.
  const fnBody = (srcText: string, head: string): string => { const i = srcText.indexOf(head); if (i < 0) return ""; const j = srcText.indexOf("export async function", i + head.length); return srcText.slice(i, j < 0 ? undefined : j) }
  const refParams = ACTIONS.slice(ACTIONS.indexOf("export type CreateReferralParams"), ACTIONS.indexOf("export type CreatePartnerParams"))
  const createRef = fnBody(ACTIONS, "export async function createReferral")
  const insertRec = fnBody(RECORD, "export async function insertReferralRecord")
  const notesRule = (params: string, create: string, insert: string): boolean =>
    /\bnotes\?:\s*string/.test(params) && /\bnotes:\s*params\.notes\b/.test(create) && !/referralSource:\s*params\.notes\b/.test(create)
    && /\bnotes:\s*input\.notes\?\.trim\(\) \|\| null/.test(insert) && /referral_source:\s*input\.referralSource\b/.test(insert)
  check("notes has its own parameter and is not sent as referral_source",
    refParams.length > 0 && createRef.length > 0 && insertRec.length > 0 && notesRule(refParams, createRef, insertRec))
  check("REGRESSION CONTROL — the rule fails on the defect it names (notes sent as referralSource), on a createReferral that drops notes, and on an insert that writes notes from referralSource",
    !notesRule(refParams, createRef.replace(/referralSource:[^\n]*/, "referralSource: params.notes ?? null,"), insertRec)
    && !notesRule(refParams, createRef.replace(/\bnotes:\s*params\.notes[^\n]*/, ""), insertRec)
    && !notesRule(refParams, createRef, insertRec.replace(/\bnotes:\s*input\.notes[^\n]*/, "notes: input.referralSource ?? null,")))
  check("…and the old literal is no longer what holds it: createReferral's body (not the whole file) is what is read",
    !createRef.includes("export async function createPartner") && !createRef.includes("export async function updateReferralStatus"))
  check("the board sends the name it makes required",
    /firstName:\s*firstName \|\| undefined/.test(PANEL))
  check("…the potential value as a value estimate",
    /valueEstimate:\s*formData\.potential_value/.test(PANEL))
  check("…and the notes as notes",
    /notes:\s*formData\.notes \|\| undefined/.test(PANEL))
}

console.log("\n── the throwaway partner, and the failure that was swallowed ──")
{
  check("the board no longer creates a partner to satisfy a required argument",
    !/createPartner\(/.test(PANEL))
  check("…so there is no compensating delete to run either",
    !/deletePartner\(/.test(PANEL))
  check("a failed create is shown to the agent, not swallowed",
    /setError\(err instanceof Error \? err\.message/.test(PANEL) && !/\}\s*catch\s*\{\s*$/m.test(PANEL))
  check("a failed status change is shown too",
    /Failed to update status/.test(PANEL))
}

console.log("\n── deletePartner was finished, not orphaned ──")
{
  check("deletePartner still exists", /export async function deletePartner/.test(ACTIONS))
  check("…it is tenant-scoped",
    /deletePartner[\s\S]{0,700}?\.eq\("agent_id",\s*agentId\)[\s\S]{0,200}?\.eq\("brokerage_id",\s*brokerageId\)/.test(ACTIONS))
  check("…and the agent has a real surface for it",
    /deletePartner\(partner\.id\)/.test(AGENTPG))
  check("…which refuses to strand referrals",
    /referralCount > 0/.test(AGENTPG))
}

console.log("\n── partner details that were captured are now shown ──")
{
  check("the partner row type carries email/phone/agreement_date",
    /email:\s*string \| null/.test(ACTIONS) &&
    /phone:\s*string \| null/.test(ACTIONS) &&
    /agreement_date:\s*string \| null/.test(ACTIONS))
  check("the partner list renders the stored contact details",
    /p\.email &&/.test(AGENTPG) && /p\.phone &&/.test(AGENTPG))
  check("…and shows a label where it used to print the stored value",
    /referralPartnerTypeLabel\(p\.partner_type\)/.test(AGENTPG))
}

console.log("\n──────────────────────────────────────────────────")
if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
console.log(` RESULT: ${pass} passed, ${fail} failed`)
if (fail > 0) { console.log(" ❌ REFERRAL_CONSOLIDATION_FAIL"); process.exit(1) }
console.log(" ✅ REFERRAL_CONSOLIDATION_PASS — one status vocabulary, one referral writer, nothing lost")
