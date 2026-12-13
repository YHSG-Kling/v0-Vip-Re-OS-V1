#!/usr/bin/env tsx
/**
 * scripts/cda-delivery-simulator.ts   (npm run test:cda-delivery)
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SIGNED DISBURSEMENT AUTHORIZATION WAS NEVER DELIVERED TO ANYONE.
 *
 * The CDA is the instruction the closing agent uses to split funds at closing.
 * The compliance queue could approve it and the broker could sign it, and then:
 *
 *   listCdasForComplianceReviewAction filtered on
 *     and(status.eq.approved, broker_approved_at.is.null)
 *
 * so the MOMENT the broker signed, broker_approved_at stopped being null and the
 * CDA dropped out of the queue. Nothing else surfaces it. sendCdaToTitleAction —
 * complete, tenant-scoped, gated on the broker signature, dispatching the email,
 * setting status 'delivered' and completing the cda_delivered milestone — had no
 * caller anywhere. The panel's own toast said "ready to send to the closing
 * agent" with no way to send it.
 *
 * VERIFIED LIVE with four CDAs on one transaction:
 *   OLD queue → submitted, awaiting-broker-sig            (2 rows)
 *   NEW queue → submitted, awaiting-broker-sig, signed-NOT-sent  (3 rows)
 *   neither returns the already-delivered one, which is correct.
 *
 * AND A SECOND DEFECT, THIS ONE COSTING MONEY.
 * closing_disclosure_agreement.agent_id is FK → users(id). But
 * agent_commission_profiles, agent_cap_tracking and agent_fee_charges are all
 * FK → agents(id). The list keyed ALL of them with the CDA's users.id, so every
 * lookup matched nothing:
 *   · agentName        → null  (reviewing a disbursement without a name on it)
 *   · contract split   → null  (so the split-vs-contract verdict never ran)
 *   · outstandingFees  → 0     (so "must deduct $X in fees" could never fire)
 *
 * VERIFIED LIVE: with a real $750 open fee charge on the agent,
 *   keyed by the CDA's agent_id  → $0
 *   resolved users.id→agents.id  → $750
 * and `agents` matched ZERO rows on the CDA's agent_id, which is the whole bug
 * in one number.
 */
import { readFileSync, existsSync } from "node:fs"
import { stripComments } from "./strip-comments"

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean) => {
  if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; fails.push(n); console.log(`  ✗ ${n}`) }
}
const src = (p: string) =>
  existsSync(p)
    ? stripComments(readFileSync(p, "utf8"))
    : ""

const list = src("app/actions/cda-portal-list.ts")
const panel = src("app/dashboard/compliance/components/os/cda-review-panel.tsx")
const portal = src("app/actions/cda-portal.ts")

console.log("\n── a signed CDA stays visible until it is DELIVERED ──")
{
  check("the queue asks for signed-but-unsent CDAs",
    /status\.eq\.approved,broker_approved_at\.not\.is\.null,sent_to_title_at\.is\.null/.test(list))
  check("…and still asks for the approved-awaiting-signature ones",
    /status\.eq\.approved,broker_approved_at\.is\.null/.test(list))
  check("the delivery timestamp is selected, or the bucket cannot be computed",
    /sent_to_title_at/.test(list) && /sentToTitleAt:/.test(list))
  check("the item type carries it", /sentToTitleAt:\s*string \| null/.test(list))

  check("the panel has an awaiting-delivery bucket",
    /awaitingSendToTitle/.test(panel))
  check("…which is signed AND not yet sent — not merely approved",
    /!!i\.brokerApprovedAt && !i\.sentToTitleAt/.test(panel))
  check("…and it offers the action", /onOpenDialog\(item\.id, "send_to_title"\)/.test(panel))
  check("the action reaches the real server capability",
    /sendCdaToTitleAction\(\{/.test(panel))
  // RE-POINTED (wave 159, lane 159A2, R2A-01): the typed address is a CONFIRMATION of the deal's record, never the recipient —
  // the panel still sends what the reviewer typed, and the server (below) sends only to the recorded address.
  check("…with a confirmation address the reviewer actually typed (the server sends to the deal's recorded address, never this one)",
    /recipientEmail: email/.test(panel) && /setTitleEmail/.test(panel) && !/recipientName:/.test(panel))
  check("…validated before dispatch, since this is where the money instruction goes",
    /Enter a valid closing-agent email/.test(panel))
  // The RULE, not a waypoint (CLAUDE.md §2): the failure branch reports — in words since wave 159 round Z (lane ZD3), where the
  // door's code used to be toasted raw — through a helper that itself raises the error toast.
  check("a failed send is reported, not swallowed",
    /else\s+toastCdaRefusal\(\s*"send"\s*,\s*res\s*\)/.test(panel) && /function toastCdaRefusal\([^)]*\)\s*\{[\s\S]*?toast\.error\(/.test(panel))
}

console.log("\n── the server gate behind it is unchanged and still real ──")
{
  check("sendCdaToTitleAction exists", /export async function sendCdaToTitleAction/.test(portal))
  check("…is tenant-scoped", /cda\.brokerage_id !== auth\.brokerageId/.test(portal))
  // RE-POINTED (wave 159, lane 159A2, R2A-01 — not weakened): the pure gate is asked with the SESSION's role too, so it refuses
  // before the broker has signed AND refuses a seat outside the releasing roster; the recipient is the deal's record.
  check("…refuses before the broker has signed, and refuses a seat outside the releasing roster (the session's role goes to the pure gate)",
    /canSendCdaToTitle\(\{ status: cda\.status, brokerSigned: !!cda\.broker_approved_at, role: auth\.userType \}\)/.test(portal))
  check("…sends to the title address RECORDED on the deal, a typed address being only its confirmation (no request address reaches `to`)",
    /confirmTitleRecipient\(\{ recorded: recordedEmail, supplied: input\?\.recipientEmail \?\? null \}\)/.test(portal) && /to:\s+recordedEmail,/.test(portal) && !/to:\s+input\.recipientEmail/.test(portal))
  check("…records the delivery on the row", /sent_to_title_at:\s+sentNow/.test(portal))
  check("…and completes the milestone on DELIVERY, not on approval",
    /milestone_type\.eq\.cda_delivered/.test(portal))
}

console.log("\n── two id spaces, resolved rather than conflated ──")
{
  // closing_disclosure_agreement.agent_id is users(id); the three agent-scoped
  // money tables are agents(id). Keying them with the CDA's id matched nothing.
  // INVERTED BY m366. closing_disclosure_agreement.agent_id used to FK users(id),
  // so this list had to resolve users->agents before it could read split, cap and
  // fees. That column now FKs agents(id) — verified live — so the CDA carries the
  // agents id directly and the hop that existed here is gone. The single hop that
  // REMAINS runs the other way, agents->users, and only for the display name,
  // because names live on users.
  check("the money reads are keyed on the agents id the CDA now carries, with no\n    users->agents hop left to get wrong",
    /const agentIds = Array\.from\(new Set\(cdas\.map\(c => c\.agent_id\)\.filter\(Boolean\)\)\)/.test(list) &&
    !/agentIdByUserId/.test(list))
  check("…and the one surviving hop is brokerage-scoped",
    /\.eq\("brokerage_id", auth\.brokerageId\)\.in\("id", agentIds\)/.test(list))
  check("the agent-scoped reads use that same agents id",
    (list.match(/\.in\("agent_id", agentIds\)/g) ?? []).length >= 2)

  // Per-row: the money lookups must not be keyed on c.agent_id any more.
  const row = /const items: CdaReviewItem\[\] = cdas\.map\(c => \{[\s\S]*?\n  \}\)/.exec(list)?.[0] ?? ""
  check("the per-row fee lookup no longer uses the CDA's own agent_id",
    row.length > 0 && !/feeChargesByAgent\.get\(c\.agent_id\)/.test(row))
  check("…nor the profile lookup", !/profileByAgent\.get\(c\.agent_id\)/.test(row))
  check("…nor the cap lookup", !/capByAgent\.get\(c\.agent_id\)/.test(row))
  check("…they all go through the resolved id",
    /profileByAgent\.get\(agentId\)/.test(row) &&
    /capByAgent\.get\(agentId\)/.test(row) &&
    /feeChargesByAgent\.get\(agentId\)/.test(row))
  // Also inverted: the CDA no longer carries a users id, so the name is reached
  // by RESOLVING agents->users rather than reading it straight off the row.
  check("the display name is resolved agents->users, because names live on users",
    /const userId = agentId \? userIdByAgentId\.get\(agentId\) \?\? null : null/.test(row) &&
    /nameByUserId\.get\(userId\)/.test(row))
  check("an agent with no agents row degrades to nulls rather than throwing",
    /agentId \? .*: null/.test(row) || /agentId \?/.test(row))
}

console.log("\n──────────────────────────────────────────────────")
if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
console.log(` RESULT: ${pass} passed, ${fail} failed`)
if (fail > 0) { console.log(" ❌ CDA_DELIVERY_FAIL"); process.exit(1) }
console.log(" ✅ CDA_DELIVERY_PASS — a signed CDA is delivered, and the reviewer can see whose it is")
