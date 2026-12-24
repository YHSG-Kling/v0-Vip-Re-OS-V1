// lib/kernel/brokerage-transfer.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE EXPLICIT TRANSFER RAIL — INDEPENDENT SUBSCRIBER → BROKERAGE LOCATION
// (wave 141, lane 141A). Owner, 2026-10-14 (verbatim): "Later adoption by the
// ACTUAL brokerage location = a deliberate relationship transfer: identify the
// exact brokerage/location → explicit agent/team permission → verify → migrate
// membership/data through canonical services → preserve history/evidence → stop
// individual billing at the right effective time → Stripe proration → no double
// billing → brokerage owns the seat/platform relationship … Migration:
// idempotent, cannot cross to the wrong brokerage/location, invoices immutable,
// no lost paid period, no fabricated refund, provenance of contacts/
// transactions/websites/campaigns/assets preserved."
//
// SURVIVORS AUDITED AT 01a71c3c2 — none did this, each is REUSED here:
//   · lib/kernel/users.ts assignUserToBrokerage (users + agents + grants move),
//     assignUserRoleAndEntitlements (user_type + the target grant),
//     createOrRepairUserDomainRecords (tier-aware domain rows in the target) —
//     the canonical membership services; this rail never writes users.brokerage_id.
//   · lib/agents/agent-books.ts / agent-deactivation.ts — the AGENT → AGENT
//     book move inside one tenant (contacts, leads, deal roles, tasks, listings,
//     calendar, alerts). Its move SET names the families a book is made of;
//     TRANSFER_DATA_FAMILIES below is that set widened to the owner's list
//     (campaigns, assets, documents) — every entry carries brokerage_id (the
//     proof derives it from scripts/schema-snapshot.ts + live-tables.ts).
//   · lib/kernel/tenant-creation.ts — the resumable step RECORD pattern
//     (status per step, re-run only what did not finish, one ledger row per
//     attempt) is copied, not re-invented.
//   · lib/billing/subscriber-billing-handoff.ts — the ONE billing call; the
//     Stripe side is lane 141H's behind that contract.
//   · brokerages.status 'archived' + archived_at (live, readerful, WRITERLESS
//     until now) — the archive step is their first writer. Archived, never deleted.
//   · lib/kernel/tenant-readiness.ts evaluateTenantReadiness — the verdict on
//     the target after the move.
//
// IDENTITY (lib/kernel/brokerage-identity.ts): every id on a request is CANONICAL —
// the target is the initiator's SESSION tenant, the source is resolved from the
// subject's account email (users.email → users.brokerage_id), the subject must
// be that tenant's owner. A brokerage NAME never selects anything here.
//
// CANNOT CROSS TO ANOTHER TENANT: every data update is pinned
// `.eq("brokerage_id", source)` and sets brokerage_id to the REQUEST ROW's target
// (never a caller value); the request row itself pins brokerage_id = target
// (m765 CHECK); a request can only be consented by its subject, cancelled or
// retried by its target's admins. A same-name third tenant is never read.
//
// EVIDENCE (LAW 5): one agent_action_ledger row per request / consent / cancel /
// migration ATTEMPT (withActionLedger), the request row's jsonb stages (consent,
// verification, migration steps with counts, billing handoff, readiness), and
// kernel events (audit rows with lineage). HUMANS through registered managers
// only (TRANSFER_HUMAN_ROUTES): the Recruiting Manager carries the roster side
// (consent asked / recorded, completion), the Data Steward a verification or
// data-move failure and a not-ready target, the Finance Manager a pending
// billing handoff. No superadmin fallback, no invented manager.
//
// IMMEDIATE (wave 141): consent → verify → migrate → post-condition → event →
// human, in the consent call itself. A stalled migration is resumable
// (runBrokerageTransferMigration again — a tenant-admin retry door); nothing
// waits for a cron. A second run of a completed transfer changes nothing.

import type { ManagerKey } from "@/lib/kernel/manager-registry"
import type { TenantReadinessVerdict } from "@/lib/kernel/tenant-creation"
import type { SubscriberBillingHandoffInput, SubscriberBillingHandoffResult } from "@/lib/billing/subscriber-billing-handoff"
import type { UserDomainRole, UserProvisioningParams, ProvisioningResult } from "@/lib/kernel/users"
import type { SeatGateVerdict } from "@/lib/kernel/seat-usage"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { isIndependentSubscriberTier } from "@/lib/kernel/brokerage-identity"
import { PIPELINE_COLUMN_STATUSES, TRANSACTION_STATUSES_OPEN, TRANSACTION_STATUSES_TERMINAL } from "@/lib/transactions/transaction-status"

// ── Vocabulary (ONE spelling; m765 CHECKs mirror these) ───────────────────────

export const TRANSFER_STATUSES = ["requested", "consented", "migrating", "completed", "declined", "cancelled", "failed"] as const
export type TransferStatus = (typeof TRANSFER_STATUSES)[number]
export const OPEN_TRANSFER_STATUSES: readonly TransferStatus[] = ["requested", "consented", "migrating"]

/** The seat an adopted owner takes — a producing role, never an admin role by adoption. */
export const TRANSFER_TARGET_ROLES = ["agent", "team_lead"] as const
export type TransferTargetRole = (typeof TRANSFER_TARGET_ROLES)[number]

export const TRANSFER_MIGRATION_STEPS = ["verification", "membership", "data", "billing_handoff", "archive_source", "target_readiness"] as const
export type TransferStep = (typeof TRANSFER_MIGRATION_STEPS)[number]

/** The tenant-stewarded families an independent subscriber's business is made of — each carries
 *  brokerage_id and moves AS A WHOLE (the solo/team tenant's rows are all the adopted agent/team's).
 *  Deliberately NOT here (they stay with the archived tenant, readable by platform staff — history
 *  and evidence are preserved, money never crosses tenants): subscriptions, billing_invoices,
 *  ai_tool_usage, vendor_usage_tracking, agent_action_ledger, lifecycle_events, notifications,
 *  brokerage_settings / policies / entitlements / feature flags / managed_agents, commission_*,
 *  agent_book_transfers, user_invitations, and the BROKERAGE-level rows of brokerage_form_library (wave 144I, m853:
 *  a brokerage packet's license is the source workspace's and it is shared with every agent of its brokerage — moving
 *  it would hand a licensed form to the whole adopting brokerage; the m853 CHECK pins its path under the source).
 *  A TEAM's packets (brokerage_form_library.team_id) are NOT a family either: they follow their TEAM in the membership
 *  step, the way the team itself does (same team id, same `teams/{teamId}/packets/…` path).
 *  brokerage_required_documents is NOT a family either (owner ruling 21, wave 145 — lane 145H's carry, wired by lane
 *  145Z): a moved team's rules are COPIED as the team's rules in the adopting brokerage by
 *  lib/compliance/team-checklist-carry.ts carryTeamChecklistRules in the membership step; the source rows stay as history. */
export const TRANSFER_DATA_FAMILIES: readonly { table: string; what: string }[] = [
  { table: "contacts", what: "the book — contacts (agents see contacts; §5)" },
  { table: "leads", what: "unconverted leads the tenant owned" },
  { table: "transactions", what: "deals, with their agent role columns intact" },
  { table: "transaction_tasks", what: "deal checklists" },
  { table: "listings", what: "listings" },
  { table: "listing_media", what: "listing photos / media" },
  { table: "offers", what: "offers on those listings / for those buyers" },
  { table: "contract_term_versions", what: "the executed-terms record of those offers (wave 143, m797 — a child of offers / transactions; follows its parent)" },
  { table: "outside_offer_messages", what: "the outside-agent email loop on those offers (wave 143, m798 — a child of offers; follows its parent)" },
  { table: "showings", what: "showings" },
  { table: "tasks", what: "open work" },
  { table: "calendar_events", what: "appointments" },
  { table: "property_alerts", what: "buyer alerts" },
  { table: "activities", what: "activity timeline rows" },
  { table: "contact_notes", what: "notes on contacts" },
  { table: "contact_memory", what: "conversation memory facts per contact" },
  { table: "documents", what: "deal / listing documents" },
  { table: "client_documents", what: "client-visible documents" },
  { table: "marketing_campaigns", what: "campaigns" },
  { table: "campaign_sequences", what: "sequences (the one delivery engine)" },
  { table: "sequence_enrollments", what: "enrollments in those sequences" },
  { table: "marketing_attribution_credits", what: "attribution credits (the ROI ledger's rows)" },
  { table: "email_campaigns", what: "email campaigns" },
  { table: "marketing_assets", what: "the media library (lineage intact)" },
  { table: "ai_video_projects", what: "video projects" },
  { table: "video_assets", what: "rendered videos" },
  { table: "blog_posts", what: "the website's blog" },
  // THE WEBSITE'S LANDING PAGES (wave 143G; owner: "landing pages live inside the tenant website"; wave 141 owner list:
  // "provenance of … websites … preserved"). The page keeps its slug, so every printed QR / sent link / live ad still
  // resolves — but its brokerage_id decides which tenant a visitor's submission is filed under. Left behind, a
  // transferred agent's landing page would keep capturing leads into the ARCHIVED source tenant, where nobody reads
  // them. The two tables that FK to the page (form_id -> lead_capture_forms) move WITH it: a submission left in the
  // source would reference a form that lives in another tenant.
  { table: "lead_capture_forms", what: "the website's landing pages / lead magnets (slug, copy and URL unchanged)" },
  { table: "form_submissions", what: "the capture history of those landing pages (form_id stays in ONE tenant)" },
  { table: "ai_search_landing_citation_observations", what: "AI-search citation history of those landing pages (form_id stays in ONE tenant)" },
  // wave 146 (m883, lane 146F; placed by 146Z): what one of those landing pages PROMISED a submitter and the evidence it was
  // delivered (ruling 10). Every parent it names moves — form_id → lead_capture_forms, submission_id → form_submissions,
  // contact_id → contacts, campaign_id → marketing_campaigns — so it follows the page (the landing-page zero-exception rule).
  { table: "lead_magnet_promises", what: "the promises those landing pages made each submitter, with their delivery evidence (form_id / submission_id stay in ONE tenant)" },
  // WAVE 147 (lane 147Z — lane 147I Outside-lane 5; placed like wave 146's lead_magnet_promises): three tables born in wave 147
  // that FK onto moved families are the tenant's OWN business data and move WITH it (never left behind pointing across tenants):
  //  · lead_magnet_deliverables (m898, contract C11) — the produced asset of one of those landing pages: form_id → lead_capture_forms,
  //    so it follows its page (the landing-page zero-exception rule, scripts/brokerage-identity-guard.ts);
  //  · buyer_criteria_changes (m896, contract C10) — the client's own criteria history (what they said, accepted, rejected):
  //    contact_id → contacts — the book it belongs to moves, so its history does (a proposal left behind would re-offer a
  //    change the buyer already rejected);
  //  · movement_signals (m892, contract C9) — the tenant's evidence about its own contacts / leads (with its outcome history):
  //    contact_id → contacts, lead_id → leads. Tenant-owned like the contacts it describes; its license / consent provenance
  //    rides each row (and a raw-lead subject keeps its raw_lead_id — raw_scraped_leads is derived_readonly and re-scraped in
  //    the target, never copied).
  // Holding the FK-closure ceiling (scripts/brokerage-identity-guard.ts FROZEN_UNMOVED_FK_CHILDREN, never raised).
  { table: "lead_magnet_deliverables", what: "the produced delivery asset of each of those landing pages (C11; form_id stays in ONE tenant)" },
  { table: "buyer_criteria_changes", what: "each buyer's criteria change history — stated, accepted, rejected (C10; contact_id stays in ONE tenant)" },
  { table: "movement_signals", what: "the C9 movement records on the tenant's own contacts / leads, with their provenance and outcomes (contact_id / lead_id stay in ONE tenant)" },
  // WAVE 148 (148Z — lane 148G Outside-lane 6, lane 148H Outside-lane 4, lane 148E's m916; placed like wave 147's three): three
  // tables born in wave 148 that FK onto moved families are the tenant's own business data and move WITH it —
  //  · lead_magnet_funnel_items (m921, C21) — a funnel's deliverables: form_id → lead_capture_forms, deliverable_id →
  //    lead_magnet_deliverables, so it follows its page (the landing-page zero-exception rule);
  //  · buyer_criteria_utterances (m916, C10/C18) — the buyer's own words behind their criteria: contact_id → contacts, the
  //    statement record beside buyer_criteria_changes (which moves) — left behind it would orphan the history it explains;
  //  · event_attendance_evidence (m925, C22) — the verified-attendance evidence of the tenant's own events and contacts:
  //    contact_id → contacts; it follows its event / contact (lane 148H).
  // The FK-closure ceiling (scripts/brokerage-identity-guard.ts) is NOT raised — these leave the unmoved-children count.
  { table: "lead_magnet_funnel_items", what: "each funnel's promised deliverables and their staging state (C21; form_id stays in ONE tenant)" },
  { table: "buyer_criteria_utterances", what: "each buyer's own stated words behind their criteria, with interpretation, confidence and consent basis (C10; contact_id stays in ONE tenant)" },
  { table: "event_attendance_evidence", what: "the verified-attendance evidence for the tenant's own events and contacts (C22; event / contact stay in ONE tenant)" },
  // …and the watcher's last-seen digest per watched item (m894) follows the records it points at (last_signal_id →
  // movement_signals): the target's watcher continues from the same baseline (no history re-raised as "new") and the FK
  // stays in ONE tenant. Still doorless by design (service-role only — scripts/production-readiness-guard.ts).
  { table: "movement_source_items", what: "the movement watcher's last-seen digest per watched item (follows movement_signals via last_signal_id)" },
  // A BOOK DISTRIBUTED THROUGH ONE OF THOSE PAGES follows the page (wave 145, lane 145Z — owner ruling 19 + the landing-page
  // zero-exception rule, scripts/brokerage-identity-guard.ts): book_projects.distribution_form_id → lead_capture_forms (m867).
  // The subscriber's OWN book (its manuscript, chapters, publishing state) moves with its workspace; a PLATFORM-owned book has
  // no source brokerage_id and is never selected (correct ownership — ruling 19).
  { table: "book_projects", what: "the workspace's own book projects (a book distributed as a lead magnet keeps its Book entity)" },
  { table: "farm_territories", what: "farm territories served" },
  { table: "relationship_edges", what: "the knowledge graph edges" },
]

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// CLOSED DEALS STAY WITH THE ORIGIN (wave 159, round QZ, lane QM2 — gate QZ12). Owner: "closed deals and their commission
// attribution stay with the origin (brokerage-transfer must not move CLOSED transactions; commission_splits attribution
// preserved); open deals travel only with recorded agreement". The adoption moved EVERY transactions row of the independent
// workspace, closed ones included, while the commission records keyed to those deals (agent_commissions, commission_splits,
// commission_distributions — never a transfer family) stayed behind: the origin's books then named deals that now lived in
// another tenant. A deal whose status is in the pipeline's CLOSED column (PIPELINE_COLUMN_STATUSES.closed — the one "closed deal"
// set the boards read) now STAYS in the origin, and so does every row of a deal-linked family that names it (or names one of its
// offers): its checklist, tasks, activity, documents, attribution credits, its offer and that offer's term history and email
// loop. Everything else moves exactly as before (no retained deal → the same one bulk update per family, unchanged).
// An OPEN deal moves only under the person's recorded consent on this request (TransferConsentEvidence); the open deals it
// carried, and that consent, are written on the migration record (record.deals) — the agreement the deals travelled under.
// BLIND SPOTS (named in the lane report): a retained deal keeps its contact_id / listing_id although that contact and listing
// move (the deal row is history; the moved rows are the person's book); a family table that names a deal by any column other
// than transaction_id / offer_id is not retained with it — scripts/wave159-qm2-guard.ts derives both lists from the schema
// cache and fails when a family gains such a column unlisted here.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** The deal statuses an adoption never moves (the boards' CLOSED column). */
export const TRANSFER_RETAINED_DEAL_STATUSES: readonly string[] = PIPELINE_COLUMN_STATUSES.closed
/**
 * EVERY OTHER ENDED STATUS (wave 159 round QZ, fix lane FP3 — A-P2-12): the vocabulary's TERMINAL statuses that are not in the
 * boards' closed column (today `lost` and `archived`). planDealRetention sorted deals into "closed" and "open" only, so a deal in
 * any other status fell in neither set: it moved with the person, was not named on the agreement record, and its books (a deal
 * archived after it closed still has its commission rows here) were split from it — the defect QZ12 fixed for closed deals. An
 * ended deal is the origin's history (owner: "closed deal history is stored even if an agent leaves"), so it STAYS, with its
 * linked rows, exactly like a closed one. DERIVED from lib/transactions/transaction-status.ts (the CHECK vocabulary's own sets),
 * never typed here, so a terminal status added there is retained without an edit here.
 */
export const TRANSFER_RETAINED_ENDED_DEAL_STATUSES: readonly string[] = TRANSACTION_STATUSES_TERMINAL.filter((s: string) => !TRANSFER_RETAINED_DEAL_STATUSES.includes(s))
/** Where a deal goes on an adoption, by status: `retained` (closed column), `ended` (every other terminal status — also retained),
 *  `open` (TRANSACTION_STATUSES_OPEN — moves under the recorded consent) or `other` (a pre-contract status, an unknown one or none —
 *  moves under the same consent and is named on the record). Every value of the vocabulary lands in exactly one class. */
function classifyTransferDealStatus(status: string | null | undefined): "retained" | "ended" | "open" | "other" {
  const s = String(status ?? "")
  if (TRANSFER_RETAINED_DEAL_STATUSES.includes(s)) return "retained"
  if (TRANSFER_RETAINED_ENDED_DEAL_STATUSES.includes(s)) return "ended"
  if ((TRANSACTION_STATUSES_OPEN as readonly string[]).includes(s)) return "open"
  return "other"
}
/** Families whose rows name a deal by `transaction_id` — a row naming a retained deal stays with it. */
export const TRANSFER_DEAL_CHILDREN_BY_TRANSACTION = ["transaction_tasks", "offers", "contract_term_versions", "tasks", "activities", "documents", "client_documents", "marketing_attribution_credits"] as const
/** Families whose rows name an offer by `offer_id` — a row naming a retained deal's offer stays with it. */
export const TRANSFER_DEAL_CHILDREN_BY_OFFER = ["contract_term_versions", "outside_offer_messages"] as const
const RETENTION_IN_CHUNK = 200

type DealRetentionPlan = { ok: true; closed: string[]; ended: string[]; open: string[]; other: Array<{ id: string; status: string | null }>; retained: Record<string, Set<string>> } | { ok: false; error: string }

/** READ ONLY: which of the source's rows stay with its closed and ended deals. Every read pinned to the source, paged to the end,
 *  refused in words (a refused read is never "nothing to keep" — that would move a closed deal's children away from it). Every
 *  deal is classified (classifyTransferDealStatus): `closed` + `ended` stay; `open` + `other` travel under the recorded consent. */
async function planDealRetention(svc: any, sourceId: string): Promise<DealRetentionPlan> {
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const deals = await readRosterPages<{ id: string; status: string | null; offer_id: string | null }>((f, t) =>
    svc.from("transactions").select("id, status, offer_id").eq("brokerage_id", sourceId).order("id", { ascending: true }).range(f, t))
  if (!deals.ok) return { ok: false, error: `the workspace's deals could not be read (${deals.error})` }
  const classOf = (d: { status: string | null }) => classifyTransferDealStatus(d.status)
  const closedDeals = deals.rows.filter((d) => classOf(d) === "retained")
  const ended = deals.rows.filter((d) => classOf(d) === "ended").map((d) => d.id)
  const open = deals.rows.filter((d) => classOf(d) === "open").map((d) => d.id)
  const other = deals.rows.filter((d) => classOf(d) === "other").map((d) => ({ id: d.id, status: d.status ?? null }))
  // A closed deal and an ended one are kept the same way: the deal, every row that names it, its offer and that offer's rows.
  const closed = deals.rows.filter((d) => classOf(d) === "retained" || classOf(d) === "ended")
  const retained: Record<string, Set<string>> = {}
  if (!closed.length) return { ok: true, closed: [], ended: [], open, other, retained }
  const idsWhere = async (table: string, column: string, values: string[]): Promise<string[] | { error: string }> => {
    const out: string[] = []
    for (let i = 0; i < values.length; i += RETENTION_IN_CHUNK) {
      const chunk = values.slice(i, i + RETENTION_IN_CHUNK)
      const r = await readRosterPages<{ id: string }>((f, t) => svc.from(table).select("id").eq("brokerage_id", sourceId).in(column, chunk).order("id", { ascending: true }).range(f, t))
      if (!r.ok) return { error: `${table} (by ${column.replace(/_/g, " ")}) could not be read (${r.error})` }
      out.push(...r.rows.map((x) => x.id))
    }
    return out
  }
  const add = (table: string, ids: string[]) => { const set = retained[table] ?? new Set<string>(); for (const x of ids) set.add(x); retained[table] = set }
  const dealIds = closed.map((d) => d.id)
  add("transactions", dealIds)
  for (const table of TRANSFER_DEAL_CHILDREN_BY_TRANSACTION) {
    const r = await idsWhere(table, "transaction_id", dealIds)
    if (!Array.isArray(r)) return { ok: false, error: r.error }
    add(table, r)
  }
  // A closed deal's OWN offer (transactions.offer_id) stays too — only one that is the source's own row.
  const ownOffers = await idsWhere("offers", "id", [...new Set(closed.map((d) => d.offer_id).filter((x): x is string => !!x))])
  if (!Array.isArray(ownOffers)) return { ok: false, error: ownOffers.error }
  add("offers", ownOffers)
  const offerIds = [...(retained.offers ?? new Set<string>())]
  for (const table of TRANSFER_DEAL_CHILDREN_BY_OFFER) {
    const r = await idsWhere(table, "offer_id", offerIds)
    if (!Array.isArray(r)) return { ok: false, error: r.error }
    add(table, r)
  }
  return { ok: true, closed: closedDeals.map((d) => d.id), ended, open, other, retained }
}

/** One family moved EXCEPT the retained rows: the source's ids read (paged), the rest moved in pinned chunks (counted), and the
 *  post-condition re-read — only retained rows may remain. Used only when the family has something to retain. */
async function moveFamilyKeeping(svc: any, table: string, sourceId: string, targetId: string, keep: Set<string>): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const readSource = () => readRosterPages<{ id: string }>((f, t) => svc.from(table).select("id").eq("brokerage_id", sourceId).order("id", { ascending: true }).range(f, t))
  const all = await readSource()
  if (!all.ok) return { ok: false, error: `${table}: ${all.error}` }
  const go = all.rows.map((r) => r.id).filter((id) => !keep.has(id))
  let moved = 0
  for (let i = 0; i < go.length; i += RETENTION_IN_CHUNK) {
    const { data, error } = await svc.from(table).update({ brokerage_id: targetId }).eq("brokerage_id", sourceId).in("id", go.slice(i, i + RETENTION_IN_CHUNK)).select("id")
    if (error) return { ok: false, error: `${table}: ${error.message}` }
    moved += (data ?? []).length
  }
  const left = await readSource()
  if (!left.ok) return { ok: false, error: `${table} post-condition read: ${left.error}` }
  const stray = left.rows.filter((r) => !keep.has(r.id)).length
  if (stray) return { ok: false, error: `${table}: ${stray} row(s) remain in the source after the move` }
  return { ok: true, moved }
}

// ── FK-CHILD TRANSFER CLASSIFICATION (wave 145, lane 145A — owner ruling 24, 2026-10-27) ─────────────────────────────────
// Owner, verbatim essentials: "do NOT move all 286 … Classify each FK child relationship (ownership follows parent · shared
// relationship remains · historical reference immutable · explicit transfer required · not transferable · derived/read-only) on
// real domain definitions and tenant policy; never transfer another party's contacts, confidential documents, financial records
// or unrelated brokerage property because an agent changes brokerage; code-level checks and tests now, live transfers only on
// explicit authorization."
//
// THE CENSUS (derived, never listed by hand — scripts/transfer-classification-guard.ts): every live FK in the generated FK cache
// (scripts/schema-fk-map.ts) that points INTO a TRANSFER_DATA_FAMILIES table, from a table that is not itself a family. At HEAD
// b364eb4b: 286 child tables carrying brokerage_id (411 FKs) + 20 tables with no tenant column (21 FKs). Every one of the 306
// tables has exactly ONE class below; each of its FKs onto a moved parent resolves to that class. A FK between two FAMILIES
// (59 at HEAD) is "follows_parent" by construction — both ends move in the data step.
//
// WHAT THE RAIL DOES WITH IT (runBrokerageTransferMigration):
//   · verification REFUSES (fail closed) when a moved family, or a child named for moving, is classified anything but
//     follows_parent — so "not_transferable" / "explicit_transfer" can never be moved by this rail, by code or by a proof seam;
//   · the data step moves ONLY the follows_parent children the owner has AUTHORIZED (TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN —
//     EMPTY: ruling 24, "live transfers only on explicit authorization"), each pinned, counted and post-conditioned like a family;
//   · it then COUNTS what stays behind in the explicit_transfer and safety-critical classes and routes it to the Data Steward
//     (TRANSFER_HUMAN_ROUTES.explicit_transfer_pending) with the owner-approval plan
//     (docs/architecture/FK-CHILD-TRANSFER-CLASSIFICATION.md). Nothing in those classes is ever moved here.

export const CHILD_TRANSFER_CLASSES = ["follows_parent", "shared_remains", "historical_immutable", "explicit_transfer", "not_transferable", "derived_readonly"] as const
export type ChildTransferClass = (typeof CHILD_TRANSFER_CLASSES)[number]

/** What each class MEANS (the definitions the classification below is held to). */
export const CHILD_TRANSFER_CLASS_MEANING: Readonly<Record<ChildTransferClass, string>> = Object.freeze({
  follows_parent: "part of the parent's own record (its sub-records, workflow state, the client's stated preferences, the agent's work product on it) — it belongs to whoever owns the parent; moved only once the owner authorizes the table",
  shared_remains: "a relationship with ANOTHER party (a vendor of the source bench, an outside agent, a title company's users, a referral / credit partner, a deal-team member's portal grant) — it stays where it was formed and the target re-establishes its own",
  historical_immutable: "what the SOURCE did — communications sent under its sender identity and consent basis, outreach, deliveries, analytics events, audits and evidence (LAW 5): immutable, kept with the archived source, readable by platform staff",
  explicit_transfer: "another person's rights or the source brokerage's executed contract (consent, privacy requests, the client's own financial data, a listing / buyer-broker agreement, confidential deal documents) — it may move only by an explicit, evidenced, per-transfer human decision; this rail never moves it",
  not_transferable: "money, billing / usage, the supervising broker's compliance file, ad-account property and bearer tokens — never crosses tenants",
  derived_readonly: "computed from the parent (scores, predictions, insights, health, matches, AI drafts / plans, provider enrichment and scrapes, queues) — never moved; recomputed, re-enriched or re-planned in the target from the moved parent",
})

/** THE CLASSIFICATION — one rule per group, each table in exactly one group (the guard proves coverage and uniqueness). */
const CHILD_CLASS_GROUPS: ReadonlyArray<{ cls: ChildTransferClass; rule: string; tables: readonly string[] }> = [
  // ── not transferable ──
  { cls: "not_transferable", rule: "MONEY — commission, payout, earnest-money (trust), books, cost, invoice and referral-fee records stay with the brokerage that booked them; money never crosses tenants (m765; ruling 9: a referral obligation is the executing brokerage's)", tables: [
    "agent_commissions", "commission_adjustments", "commission_calculations", "commission_distributions", "commission_settlement_payments", "commission_splits", "transaction_commissions",
    "closing_disclosure_agreement", "company_books_obligations", "deposits", "cost_breakdown_tracking", "transaction_cost_breakdown", "net_sheet_reconciliations",
    "referrals", "listing_marketing_packages", "listing_marketing_services", "vendor_invoices",
    // wave 145 (lane 145Z, from lane 145C Outside-lane 9): the partner's EXECUTED referral agreement (m860) is the
    // executing brokerage's ruling-9 obligation and a confidential document — never moved.
    "referral_partners"] },
  { cls: "not_transferable", rule: "BILLING / USAGE — metered usage and vendor spend are the source subscription's invoice lines", tables: ["usage_events", "vendor_usage_tracking"] },
  { cls: "not_transferable", rule: "SUPERVISION — the supervising broker's compliance file for the deal (record retention binds the brokerage that supervised); the target runs its own review", tables: ["compliance_alerts", "compliance_checklists", "compliance_flags", "compliance_tasks"] },
  { cls: "not_transferable", rule: "AD-ACCOUNT PROPERTY — campaigns, creatives and audiences live in the source's connected ad accounts (spend, platform terms); the target rebuilds them in its own", tables: ["ad_campaigns", "ad_creative_variations", "audience_members"] },
  { cls: "not_transferable", rule: "BEARER TOKENS / INVITES — never re-scoped to another tenant; the target re-issues them", tables: ["buyer_intake_tokens", "portal_contact_invites"] },
  // ── explicit transfer required ──
  { cls: "explicit_transfer", rule: "EXECUTED AGREEMENT WITH THE SOURCE BROKERAGE — a listing / buyer-broker agreement is the client's contract with the brokerage, not the agent; it moves only on the client's executed assignment or release. A client-agreement FEE (m859, ruling 5) is a term of that agreement and follows it (lane 145C Outside-lane 9: 'ownership follows the agreement') — so it is never moved apart from it", tables: ["listing_agreements", "buyer_broker_agreements", "client_agreement_fees"] },
  { cls: "explicit_transfer", rule: "CONFIDENTIAL DEAL DOCUMENTS — third-party PII and signatures in the source's deal file; moved only on an explicit, evidenced release (ruling 24)", tables: ["transaction_documents", "generated_documents"] },
  { cls: "explicit_transfer", rule: "CONSENT AND PRIVACY RIGHTS — given to the source sender / controller and never assumed by another; fail-safe while unmoved (the target treats the person as unconsented until consent is re-obtained or a compliance-approved copy lands)", tables: ["contact_consent_events", "newsletter_subscribers", "data_subject_requests"] },
  { cls: "explicit_transfer", rule: "THE CLIENT'S OWN FINANCIAL DATA — credit, income, loan applications; moved only with the client's authorization (contacts see only their own financials — CLAUDE.md §5)", tables: ["buyer_financial_profiles", "credit_accounts", "credit_status", "lender_applications"] },
  // ── shared relationship remains ──
  { cls: "shared_remains", rule: "THE SOURCE'S VENDOR BENCH — the vendor relationship (and its vendors row, which does not move) is the source brokerage's; moving the row would point the target at another tenant's vendor", tables: [
    "contact_vendors", "vendor_assignments", "vendor_bookings", "vendor_contact_assignments", "vendor_jobs", "vendor_reviews", "transaction_vendor_services", "title_orders"] },
  { cls: "shared_remains", rule: "ANOTHER PARTY'S ACCESS OR RELATIONSHIP — outside agents, title-company users, deal-team members with portal grants, credit / referral partners: re-established by the target, never silently re-scoped", tables: [
    "outside_agent_contact_links", "title_company_users", "deal_team_members", "credit_partner_referrals", "referral_sources"] },
  // ── historical reference immutable ──
  { cls: "historical_immutable", rule: "COMMUNICATIONS — sent or received under the source's sender identity, number and consent basis (TCPA / CAN-SPAM evidence)", tables: [
    "communications", "conversation_logs", "conversations", "messages", "email_sends", "email_tracking", "newsletter_sends", "voice_calls", "client_portal_messages",
    "chat_sessions", "embed_sessions", "live_agent_sessions", "smart_landing_sessions", "agent_assistant_sessions", "lead_conversation_history", "transaction_communications"] },
  { cls: "historical_immutable", rule: "OUTREACH AND DELIVERIES — what the source's managers and campaigns sent, gifted or reported", tables: [
    "ai_isa_activities", "ai_isa_calls", "ai_isa_engagement_tracking", "isa_outreach_log", "intelligent_outreach_log", "campaign_bundle_dispatches", "direct_mail_recipients",
    "direct_mail_responses", "mail_response_tracking", "marketing_campaign_touchpoints", "sequence_step_executions", "lifetime_customer_touchpoints", "review_requests",
    "showing_feedback_requests", "open_house_invitations", "open_house_rsvp_tracking", "seller_share_feed", "seller_updates", "seller_weekly_reports",
    "client_friendly_updates", "timeline_transparency", "transparency_updates", "closing_notifications", "thank_you_notes", "client_gifts", "closing_gifts", "notifications"] },
    // lead_magnet_promises (m883) is NOT classified here: it is a moved FAMILY (TRANSFER_DATA_FAMILIES — it follows its landing page).
  { cls: "historical_immutable", rule: "OBSERVED EVENTS AND ANALYTICS — behavior, views, clicks, scans and signals observed by the source", tables: [
    "blog_post_share_clicks", "blog_post_views", "behavioral_signals", "buyer_behavior_log", "client_portal_activity", "external_behavior", "lead_behavioral_data",
    "lead_external_behavior", "lead_idx_property_interactions", "lead_property_searches", "lead_score_history", "podcast_analytics_events", "portal_access_logs",
    "portal_event_stream", "property_alert_delivery_log", "property_search_log", "property_views", "qr_scan_events", "site_activity", "video_engagement_events",
    "website_visitors", "calculator_history", "google_search_activity", "nextdoor_activity", "listing_page_analytics", "ai_search_citation_observations",
    "intelligence_signals_log", "manager_signals", "open_house_attendees", "open_house_feedback", "social_publish_log", "listing_syndication_tracking"] },
  { cls: "historical_immutable", rule: "AUDIT, EVIDENCE AND PROVENANCE — policy decisions, compliance and fair-housing logs, privacy acceptances, e-sign envelopes, extraction / field audits, dedup / assignment / distribution logs, support tickets", tables: [
    // wave 158 (m1201): the former brokerage's own record of what was decided about a departing agent's deal — the two brokers'
    // attestations, the client's authorization and the lineage. It is evidence the former brokerage keeps (its trigger makes the
    // lineage immutable), so it stays with the archived source even when the deal it names is moved.
    "deal_mobility_cases",
    "communication_audit_log", "outbound_message_compliance_log", "transaction_compliance_log", "policy_decisions", "fair_housing_logs", "privacy_acceptances",
    "document_field_audit", "document_extraction_log", "signature_requests", "deconflict_suppression_log", "assignment_log", "lead_deduplication_log", "data_health_logs",
    "automation_errors", "outcome_reconciliations", "platform_lead_distributions", "lead_sla_tracking", "seo_optimization_log", "support_tickets", "business_card_scans",
    // wave 153 (lane 153C, m905): the insert-only Closing Disclosure delivery / receipt evidence the source's deal ran on.
    "trid_disclosure_receipts",
    // wave 159 round Z (lane ZV, m1470 — applied live 2026-12-16, ledger 20261216041920): the recorded release of a real person
    // filmed who is not the agent (uses agreed, text version and fingerprint, signature, a minor's guardian, a withdrawal stamp).
    // A recorded release is evidence the SOURCE brokerage took — its trigger keeps it final except the one withdrawal — so it
    // stays with the source even when the contact or the video project it names is moved.
    "on_camera_releases", /* wave 156 (lane 156J, m1035): the SOURCE tenant's private fraud incident case — its report and evidence fingerprints stay with the tenant that filed it; a moved listing or deal takes no case with it (the FK is ON DELETE SET NULL). */ "fraud_incident_cases"] },
  { cls: "historical_immutable", rule: "JOBS AND RUNS — renders, enhancement jobs, packet jobs and workflow runs the source executed (and paid for)", tables: [
    "workflow_runs", "workflow_webhook_events", "video_render_log", "remotion_composition_renders", "photo_enhancement_jobs", "listing_packet_jobs"] },
  // ── derived / read-only ──
  { cls: "derived_readonly", rule: "COMPUTED FROM THE PARENT — scores, predictions, health, insights, matches, checklists instantiated from policy, AI drafts and plans; recomputed in the target from the moved parent", tables: [
    "ai_autopilot_plans", "ai_comp_scores", "ai_insights", "ai_listing_optimizations", "ai_message_drafts", "buyer_behavior_predictions", "buyer_fatigue_scores",
    "call_analyses", "campaign_roi", "client_detailed_personas", "client_engagement_scores", "closing_checklist_items", "closing_cost_accuracy_observations",
    "comp_risk_flags", "contact_property_insights", "contact_segments", "contract_reviews", "conversation_insights", "conversation_intelligence", "copilot_plans",
    "deal_autopsies", "deal_autopsy_observations", "deal_health_components", "deal_health_factors", "deal_health_scores", "deal_health_snapshots",
    "document_checklist", "document_field_extractions", "fatigue_alerts", "generated_content", "home_value_estimates", "income_gap_recommended_actions",
    "investor_deal_matches", "investor_offmarket_candidates", "lead_engagement_scores", "lead_intelligence", "lead_scores", "lead_value_journey",
    "learning_assignments", "lifetime_customer_npv_scores", "listing_health_interventions", "listing_health_scores", "listing_metrics", "motivated_seller_signals",
    "negotiation_strategies", "neighborhood_reports", "net_sheet_calculations", "offer_comparison", "person_identities", "predictive_lead_scores",
    "predictive_listing_actions", "predictive_listing_scores", "price_predictions", "price_trend_alerts", "proactive_interventions", "property_alert_results",
    "property_intelligence", "property_matches", "scheduled_touchpoints", "showing_analytics", "showing_briefings", "signal_reactivations", "smart_checklists",
    "smart_showing_recommendations", "social_intelligence", "strategy_outcomes", "strategy_recommendations", "transaction_health_factors", "unified_lead_profile",
    "video_performance_tracking", "wealth_advisor_recommendations"] },
  { cls: "derived_readonly", rule: "PROVIDER ENRICHMENT, SCRAPES AND QUEUES — re-enriched under the target's own provider accounts (gap-only, ruling 12) or re-queued; never copied across accounts", tables: [
    "lead_enrichment_queue", "lead_osint_data", "lead_people_data", "lead_property_ownership", "lead_social_intelligence", "batchdata_motivated_sellers_raw",
    "raw_scraped_leads", "social_search_raw_results", "zenrows_property_search_raw", "video_generation_queue", "video_streaming_status"] },
  // NOT NAMED HERE BY DESIGN (wave 145, lane 145Z): the ruling-12 research store (m864) is FIREWALLED — no lib/ or app/ module
  // other than its store may name its table (lane 145F's rule). It declares its own class (derived_readonly, never moved) at
  // lib/enrichment/protected-research-store.ts PROTECTED_RESEARCH_TRANSFER_CLASS; this rail never reads or moves it, and
  // scripts/transfer-classification-guard.ts counts that self-declaration in the census.
  // ── ownership follows parent ──
  { cls: "follows_parent", rule: "THE DEAL FILE — milestones, deadlines, timeline, parties, inspections, repairs, closing prep and the deal's own lender / escrow details", tables: [
    "transaction_milestones", "transaction_deadlines", "transaction_timeline", "transaction_pending_actions", "transaction_closing_prep", "transaction_inspections",
    "transaction_repair_negotiations", "transaction_participants", "transaction_assignments", "transaction_lenders", "transaction_title_escrow",
    "transaction_agent_roles", "trid_timeline", "buyer_move_cases", "document_requests", "document_folders", "workflow_intake_sessions"] },
  { cls: "follows_parent", rule: "THE LISTING FILE — its own price and stage history, inquiries, landing pages, marketing content, presentations, open houses, showings and tours", tables: [
    "listing_price_changes", "pricing_history", "listing_stage_history", "listing_inquiries", "listing_landing_pages", "listing_marketing_content",
    "listing_presentations", "presentation_sections", "listing_promo_videos", "open_house_events", "property_upgrades", "cma_reports", "showing_requests",
    "showing_feedback", "tour_stops", "tours", "appointments", "neighbor_notification_campaigns"] },
  { cls: "follows_parent", rule: "THE CLIENT RECORD — the client's stated preferences, saved homes, journey state, opt-outs, qualification and the agent's notes / reviews / intro videos", tables: [
    // wave 158 (m1241): what the seller told the agent about their own home and plans (upgrades, timing, their worry, video or
    // print), each answer with who said it and through which door. It is the client's stated record and follows the client; like
    // every follows_parent child it moves only once the owner authorizes the table (TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN is empty).
    "seller_intakes",
    "contact_portal_modules", "contact_portal_preferences", "contact_suppression_list", "property_interests", "property_preferences", "property_feedback",
    "saved_properties", "collaborative_searches", "collaborative_search_properties", "offer_intents", "valuation_requests", "journey_states",
    "journey_stage_progress", "journey_task_completions", "ai_isa_qualifications", "ai_assistant_notes", "drip_campaigns", "agent_reviews", "agent_intro_videos"] },
  { cls: "follows_parent", rule: "CAMPAIGN AND CONTENT COMPONENTS — schedules, steps, tasks, triggers, QR codes (printed codes keep resolving), sub-campaigns and the content cut from a moved project", tables: [
    "blog_post_keywords", "campaign_calendar", "campaign_sequence_steps", "marketing_campaign_comments", "marketing_campaign_tasks", "marketing_campaign_triggers",
    "marketing_asset_qr_links", "qr_codes", "direct_mail_campaigns", "newsletter_campaigns", "newsletter_video_renders", "podcast_episodes", "social_posts",
    "video_scripts_library", "video_snippets", "training_videos", "calendar_sync_mappings", "calendar_sync_conflicts"] },
  // book_projects (m867) is NOT classified here: it is a moved FAMILY (TRANSFER_DATA_FAMILIES — it follows its landing page).
]

/** table → its class and the rule that decided it. Built from the groups (a table named twice is caught by the guard). */
export const FK_CHILD_TRANSFER_CLASSIFICATION: Readonly<Record<string, { cls: ChildTransferClass; rule: string }>> = Object.freeze(
  Object.fromEntries(CHILD_CLASS_GROUPS.flatMap((g) => g.tables.map((t) => [t, { cls: g.cls, rule: g.rule }] as const))),
)
/** @proofSeam the guard proves every table is named exactly once (the record above would silently keep the LAST naming). */
export const FK_CHILD_CLASS_NAMINGS: number = CHILD_CLASS_GROUPS.reduce((n, g) => n + g.tables.length, 0)


/**
 * follows_parent children the OWNER has authorized this rail to move live (ruling 24: "live transfers only on explicit
 * authorization"). EMPTY in wave 145 — the owner-approval plan (docs/architecture/FK-CHILD-TRANSFER-CLASSIFICATION.md) names the
 * proposed batches, safety-critical first. Adding a table here IS the authorization; verification refuses any table that is not
 * follows_parent, so this list can never carry money, consent, documents or another party's rows.
 */
export const TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN: readonly string[] = []

/**
 * follows_parent children whose ABSENCE in the target is unsafe, counted and routed to a human on every transfer until the owner
 * authorizes them: an opt-out left in the archived source is invisible to the target (lib/lead-intent/lead-opt-out.ts and
 * lib/direct-mail/address-suppression.ts read contact_suppression_list `.eq("brokerage_id", …)`), so the adopted contact could be
 * messaged again. (A consent left behind is the safe direction — the target sees no consent and sends nothing.)
 */
export const TRANSFER_SAFETY_CRITICAL_CHILDREN: readonly string[] = ["contact_suppression_list"]

// ── RESTRICTIONS ARE COPIED, NEVER MOVED (wave 146, lane 146A — owner, 2026-10-29: "opt-outs and consent restrictions preserved;
// no silent ownership change"; the owner's transfer vocabulary "authorized copies") ──────────────────────────────────────────────
// A safety-critical child whose rows are RESTRICTIONS — an opt-out / do-not-contact entry keyed on the person, their email, their
// phone or their household's mailing address — is COPIED into the adopting brokerage in the data step, row for row, while the
// original stays with the archived source as the evidence of when and how the person asked (TCPA / CAN-SPAM). A copy moves no
// ownership: the source record is untouched, and a restriction can only STOP sending — so the target is never more permissive than
// the source was, which is the whole of the safety argument. It is not the owner's Step-0 authorization to MOVE the table (that
// stays TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN; when it is given, the rows move and no copy is made). Every copy is counted on the
// migration record (closure.restrictions_copied) and named in the Data Steward's closure note — never silent. The re-opt-in door
// (lib/lead-intent/lead-opt-out.ts) finds a copy exactly as it finds a native row, because the copy keeps every column but the id
// and the tenant. Consent itself is NOT copied (contact_consent_events is explicit_transfer): a consent given to the source is never
// assumed by the target, which then treats the person as unconsented — the safe direction.
const TRANSFER_RESTRICTION_COPY_CHILDREN: readonly string[] = ["contact_suppression_list"]
/** Page size of the restriction copy's source read (PostgREST caps an unbounded read at 1000 rows — a silent truncation). */
const RESTRICTION_COPY_PAGE = 500

/** PURE: why the rail must refuse to run — a moved family or a child named for moving that is not follows_parent (module-private:
 *  the guard proves it through the REAL rail, scripts/transfer-classification-guard.ts A3). */
function transferClassificationProblems(families: readonly string[], movingChildren: readonly string[]): string[] {
  const out: string[] = []
  for (const t of families) {
    const own = FK_CHILD_TRANSFER_CLASSIFICATION[t]?.cls
    if (own && own !== "follows_parent") out.push(`family ${t} is classified ${own} — a family must be follows_parent`)
  }
  for (const t of movingChildren) {
    const c = FK_CHILD_TRANSFER_CLASSIFICATION[t]?.cls ?? null
    if (c !== "follows_parent") out.push(`${t} is ${c ?? "UNCLASSIFIED"} — only an owner-authorized follows_parent child may move`)
  }
  return out
}

/** A restriction row's identity for the copy's de-duplication: a household (channel + mailing-address key — the table's live
 *  UNIQUE index per tenant), or a person (channel + contact + email + phone). */
function restrictionKey(r: Record<string, unknown>): string {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v))
  return r.mailing_address_key
    ? `household|${s(r.channel)}|${s(r.mailing_address_key)}`
    : `person|${s(r.channel)}|${s(r.contact_id)}|${s(r.email).toLowerCase()}|${s(r.phone)}`
}

/**
 * COPY a restriction table's source rows into the target (module-private; proven through the REAL rail by
 * scripts/transfer-classification-guard.ts A6). Every column but the id and the tenant is kept — the original reason, source and
 * timestamp are the evidence. Idempotent: a restriction the target already holds (same key) is not inserted again, and a 23505 from
 * the household index reads as "already there". Paged, so a large list is never silently truncated. Any refused read or insert
 * is an ERROR (the data step stalls for a human) — an opt-out that did not reach the target must never read as done.
 */
async function copyRestrictionsToTarget(svc: any, table: string, sourceId: string, targetId: string): Promise<{ ok: true; copied: number; already: number } | { ok: false; error: string }> {
  const readAll = async (brokerageId: string): Promise<{ rows: Array<Record<string, unknown>>; error?: string }> => {
    const out: Array<Record<string, unknown>> = []
    for (let from = 0; ; from += RESTRICTION_COPY_PAGE) {
      const { data, error } = await svc.from(table).select("*").eq("brokerage_id", brokerageId).order("id", { ascending: true }).range(from, from + RESTRICTION_COPY_PAGE - 1)
      if (error) return { rows: out, error: error.message }
      const page = (data ?? []) as Array<Record<string, unknown>>
      out.push(...page)
      if (page.length < RESTRICTION_COPY_PAGE) return { rows: out }
    }
  }
  const src = await readAll(sourceId)
  if (src.error) return { ok: false, error: `the source's ${table} could not be read: ${src.error}` }
  if (src.rows.length === 0) return { ok: true, copied: 0, already: 0 }
  const tgt = await readAll(targetId)
  if (tgt.error) return { ok: false, error: `the target's ${table} could not be read: ${tgt.error}` }
  const held = new Set(tgt.rows.map(restrictionKey))
  let copied = 0, already = 0
  for (const row of src.rows) {
    const key = restrictionKey(row)
    if (held.has(key)) { already += 1; continue }
    const { id: _id, brokerage_id: _b, ...rest } = row
    const { data, error } = await svc.from(table).insert({ ...rest, brokerage_id: targetId }).select("id")
    if (error && String((error as { code?: string }).code ?? "") === "23505") { already += 1; held.add(key); continue }
    if (error) return { ok: false, error: `a ${table} restriction could not be copied to the target: ${error.message}` }
    if (!(data ?? []).length) return { ok: false, error: `a ${table} restriction copy returned no row` }
    copied += 1
    held.add(key)
  }
  return { ok: true, copied, already }
}

/** Rows a closure count stops at (a count, not a census — the human sees "N+" beyond it). */
const CLOSURE_COUNT_CAP = 500

export type TransferHumanTouchpoint = "consent_requested" | "consent_recorded" | "declined" | "verification_failed" | "data_move_failed" | "billing_pending" | "target_not_ready" | "completed" | "explicit_transfer_pending" | "commission_obligations_pending"

/** HUMANS THROUGH REGISTERED MANAGERS ONLY (owner, wave 141). Every value is a MANAGERS key. */
export const TRANSFER_HUMAN_ROUTES: Readonly<Record<TransferHumanTouchpoint, ManagerKey>> = Object.freeze({
  consent_requested: "recruiting_manager",
  consent_recorded: "recruiting_manager",
  declined: "recruiting_manager",
  completed: "recruiting_manager",
  verification_failed: "data_steward",
  data_move_failed: "data_steward",
  target_not_ready: "data_steward",
  billing_pending: "finance_manager",
  // wave 145 (ruling 24): explicit-transfer / safety-critical children left in the archived source need a human decision.
  explicit_transfer_pending: "data_steward",
  // wave 158 (lane 158A, W157 §9 #1): unpaid commission lines in the source hold the adoption — money custody.
  commission_obligations_pending: "finance_manager",
})

/** users.user_type values that are SEATS of the moving tenant (the operational admin roster spread,
 *  never restated — CLAUDE.md §4 — plus the producing / staff seat types). Contacts, vendors, the ISA
 *  system actor and platform staff never move. */
const MOVING_SEAT_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES, "agent", "tc"])

/** Target tenant states that may adopt. brokerages.status vocabulary: active | archived | cancelled | suspended. */
const ADOPTING_STATUSES: ReadonlySet<string> = new Set(["active"])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ── Shapes ────────────────────────────────────────────────────────────────────

interface StepState { status: "done" | "failed" | "skipped"; at: string; detail?: string; error?: string }

export interface TransferMigrationRecord {
  version: 1
  attempts: number
  steps: Partial<Record<TransferStep, StepState>>
  /** Rows moved per family / members / teams — exact counts from the updates' returned ids. */
  counts: Record<string, number>
  last_error?: string | null
  /** wave 145 (ruling 24): what the classification kept in the archived source for a human — rows held per explicit_transfer /
   *  safety-critical table (a count stops at CLOSURE_COUNT_CAP), the tables that could not be read (never "0"), and when. */
  closure?: { at: string; explicit_transfer: Record<string, number>; safety_critical: Record<string, number>; unread: string[]; authorized_moved: Record<string, number>
    /** wave 146 (lane 146A): restriction rows COPIED into the target (never moved — the source keeps its evidence); per table, the
     *  rows this run inserted. A table absent here was not copied (authorized to move instead, or the copy is not on). */
    restrictions_copied?: Record<string, number> }
  /** wave 150 (lane 150Z): the C34 office/team placement of the re-seated members (provisionTenantStructure, source 'transfer'). */
  placement?: { complete: boolean; placed: number; errors: string[]; at: string }
  /** wave 159 round QZ (lane QM2, QZ12): the closed deals (and their linked rows) KEPT in the origin, and the open deals that moved
   *  with the consent they travelled under. Optional: records written before it carry none. */
  deals?: {
    retained_closed: number
    /** fix lane FP3: the ENDED deals (TRANSFER_RETAINED_ENDED_DEAL_STATUSES) also kept in the origin. Absent on older records. */
    retained_ended?: number
    retained_children: Record<string, number>
    moved_open: number
    open_deal_ids: string[]
    /** fix lane FP3: deals that moved in a status that is neither open nor ended (pre-contract, unknown, none), with that status. */
    moved_other?: Array<{ id: string; status: string | null }>
    agreement: { request_id: string; consent_by: string | null; consent_at: string | null; consent_channel: string | null; approved_by: string | null } | null
    at: string
  }
}

export interface TransferConsentEvidence {
  user_id: string
  at: string
  decision: "consent" | "decline"
  statement: string
  channel: string
  request_snapshot: { source_brokerage_id: string; target_brokerage_id: string; target_role: TransferTargetRole; source_name: string | null; target_name: string | null }
}

export interface TransferRequestRow {
  id: string
  brokerage_id: string
  source_brokerage_id: string
  target_brokerage_id: string
  subject_user_id: string
  initiated_by_user_id: string
  target_role: TransferTargetRole
  status: TransferStatus
  reason: string | null
  consent: TransferConsentEvidence | null
  /** `placement` (wave 150, lane 150Z): the target office / team the adopting admin named at request time, each verified
   *  inside the target tenant; carried through the verification step and read by the membership step's placement. */
  verification: { at?: string; ok?: boolean; checks?: Array<{ key: string; ok: boolean; detail: string }>; placement?: { target_location_id: string | null; target_team_id: string | null } } | null
  migration: TransferMigrationRecord | null
  billing_handoff: SubscriberBillingHandoffResult | null
  readiness: TenantReadinessVerdict | null
  effective_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

/** @proofSeam — production callers never pass this; scripts/brokerage-identity-guard.ts injects the
 *  env-bound services (the users.ts movers, the seat gate, entitlements, billing, readiness, the event
 *  bus, the notifiers) so the rail is proven in memory with every table write visible. */
export interface BrokerageTransferDeps {
  now?: () => Date
  assignUserToBrokerage?: (p: { userId: string; brokerageId: string; callerUserId: string }) => Promise<{ success: boolean; error?: string }>
  assignRole?: (p: { userId: string; newRole: UserDomainRole; brokerageId: string; teamId?: string | null; callerUserId: string }) => Promise<{ success: boolean; error?: string }>
  domainRecords?: (p: UserProvisioningParams) => Promise<ProvisioningResult>
  seatGate?: (svc: any, brokerageId: string, role: string, opts?: { subjectUserId?: string | null }) => Promise<Pick<SeatGateVerdict, "allowed" | "reason" | "message">>
  tierAllowsRole?: (tier: string | null | undefined, role: UserDomainRole) => boolean
  mayUseAndAfford?: (i: { brokerageId: string; capability: string; client?: any }) => Promise<{ allowed: boolean; reason: string }>
  billingHandoff?: (svc: any, input: SubscriberBillingHandoffInput) => Promise<SubscriberBillingHandoffResult>
  readiness?: (svc: any, brokerageId: string) => Promise<TenantReadinessVerdict>
  /** Wave 141B's immediate-operation reporter (lib/kernel/immediate-operations.ts reportOperationOutcome). */
  reportOutcome?: (svc: any, input: Record<string, unknown>) => Promise<unknown>
  emit?: (input: Record<string, unknown>) => Promise<unknown>
  notifyAdmins?: (svc: any, brokerageId: string, n: { type: string; title: string; body: string; entityType?: string | null; entityId?: string | null; priority?: "low" | "medium" | "high" }) => Promise<number>
  notifyStaff?: (svc: any, n: { type: string; title: string; body: string; entityType?: string | null; entityId?: string | null; priority?: "low" | "medium" | "high" }) => Promise<number>
  /** Proof seam for the owner-authorized follows_parent children (production reads TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN).
   *  Verification still refuses any table here that is not follows_parent — the seam cannot move a protected class. */
  authorizedFollowingChildren?: readonly string[]
  /** Proof seam for the team-checklist carry (production: lib/compliance/team-checklist-carry.ts carryTeamChecklistRules). */
  carryTeamChecklist?: (svc: any, input: { sourceBrokerageId: string; targetBrokerageId: string; teamIds: string[]; includeWorkspaceRules: boolean; actorUserId: string; reason: string }) => Promise<{ ok: true; carried: number; held: unknown[] } | { ok: false; error: string }>
}

export interface TransferActor {
  userId: string
  /** The actor's SESSION tenant (never a request body) — checked against the request's side. */
  brokerageId: string
  kind: "target_admin" | "subject" | "system"
}

// ── Pure helpers ──────────────────────────────────────────────────────────────

/** @proofSeam scripts/brokerage-identity-guard.ts asserts the step algebra directly. */
export function transferMigrationComplete(record: Pick<TransferMigrationRecord, "steps"> | null | undefined): boolean {
  if (!record) return false
  return TRANSFER_MIGRATION_STEPS.every((s) => { const st = record.steps[s]?.status; return st === "done" || st === "skipped" })
}

/** @proofSeam scripts/brokerage-identity-guard.ts asserts the pending set after a stalled step. */
export function transferStepsPending(record: Pick<TransferMigrationRecord, "steps"> | null | undefined): TransferStep[] {
  if (!record) return [...TRANSFER_MIGRATION_STEPS]
  return TRANSFER_MIGRATION_STEPS.filter((s) => { const st = record.steps[s]?.status; return st !== "done" && st !== "skipped" })
}

/** PURE: the seat a moving member takes in the target. The subject takes the requested role; an
 *  admin-class member of a team tenant becomes a producing agent (adoption never grants admin);
 *  producing / staff types keep their own. */
export function memberTargetRole(userType: string | null, isSubject: boolean, requested: TransferTargetRole): UserDomainRole {
  if (isSubject) return requested
  if (TENANT_ADMIN_USER_TYPES.has(String(userType ?? ""))) return "agent"
  return (userType === "tc" ? "tc" : "agent") as UserDomainRole
}

function nowIso(deps: BrokerageTransferDeps): string { return (deps.now ?? (() => new Date()))().toISOString() }

function managerLabel(key: ManagerKey): string {
  return key.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
}

// ── Row access (every write counted; CLAUDE.md §3) ─────────────────────────────

async function readRequest(svc: any, requestId: string): Promise<{ row: TransferRequestRow | null; error: string | null }> {
  const { data, error } = await svc.from("brokerage_transfer_requests").select("*").eq("id", requestId).maybeSingle()
  if (error) return { row: null, error: error.message }
  return { row: (data ?? null) as TransferRequestRow | null, error: null }
}

async function patchRequest(svc: any, requestId: string, patch: Record<string, unknown>, deps: BrokerageTransferDeps): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await svc.from("brokerage_transfer_requests").update({ ...patch, updated_at: nowIso(deps) }).eq("id", requestId).select("id")
  if (error) return { ok: false, error: error.message }
  if ((data ?? []).length !== 1) return { ok: false, error: "transfer request row not matched" }
  return { ok: true }
}

async function readBrokerage(svc: any, id: string) {
  const { data, error } = await svc.from("brokerages").select("id, name, plan_tier, status, deleted_at, archived_at, ai_isa_system_user_id").eq("id", id).maybeSingle()
  if (error) return { row: null, error: error.message as string }
  return { row: (data ?? null) as { id: string; name: string | null; plan_tier: string | null; status: string | null; deleted_at: string | null; archived_at: string | null; ai_isa_system_user_id: string | null } | null, error: null }
}

async function emitTransferEvent(svc: any, deps: BrokerageTransferDeps, event: string, brokerageId: string, requestId: string, actorUserId: string | null, metadata: Record<string, unknown>) {
  try {
    const emit = deps.emit ?? (await import("@/lib/kernel/emit")).emitKernelEvent
    await emit({ event, brokerageId, entityType: "brokerage_transfer_request", entityId: requestId, actorUserId, auditOnly: true, metadata, client: svc })
  } catch (e) {
    console.warn(`[brokerage-transfer] event ${event} not recorded:`, (e as Error)?.message)
  }
}

/** A human, through the registered manager that owns the touchpoint — never a superadmin fallback. */
async function notifyHumans(svc: any, deps: BrokerageTransferDeps, touch: TransferHumanTouchpoint, req: Pick<TransferRequestRow, "id" | "brokerage_id" | "source_brokerage_id" | "subject_user_id">, body: string, opts: { targetAdmins?: boolean; staff?: boolean; subject?: boolean } = {}): Promise<{ admins: number; staff: number; subject: boolean }> {
  const manager = TRANSFER_HUMAN_ROUTES[touch]
  const title = `${managerLabel(manager)}: brokerage adoption — ${touch.replace(/_/g, " ")}`
  const out = { admins: 0, staff: 0, subject: false }
  if (opts.targetAdmins) {
    try {
      const notify = deps.notifyAdmins ?? (await import("@/lib/notifications/brokerage-admins")).notifyBrokerageAdmins
      out.admins = await notify(svc, req.brokerage_id, { type: `brokerage_transfer_${touch}`, title, body, entityType: "brokerage_transfer_request", entityId: req.id, priority: "high" })
    } catch (e) { console.warn("[brokerage-transfer] target admins not notified:", (e as Error)?.message) }
  }
  if (opts.staff) {
    try {
      const notify = deps.notifyStaff ?? (async (client: any, n: any) => (await import("@/lib/notifications/platform-staff")).notifyPlatformStaff(client as never, n))
      out.staff = await notify(svc, { type: `brokerage_transfer_${touch}`, title, body, entityType: "brokerage_transfer_request", entityId: req.id, priority: "high" })
    } catch (e) { console.warn("[brokerage-transfer] platform staff not notified:", (e as Error)?.message) }
  }
  if (opts.subject) {
    const { error } = await svc.from("notifications").insert({
      user_id: req.subject_user_id, brokerage_id: req.source_brokerage_id, type: `brokerage_transfer_${touch}`,
      title: title.slice(0, 200), body: body.slice(0, 480), entity_type: "brokerage_transfer_request", entity_id: req.id,
      priority: "high", channel: "in_app", is_read: false,
    })
    if (error) console.warn("[brokerage-transfer] subject bell refused:", error.message)
    out.subject = !error
  }
  return out
}

async function ledgered<T extends { ok: boolean; error?: string }>(svc: any, ctx: { brokerageId: string; action: string; actorUserId: string | null; subjectId: string; key: string; riskClass: "LOW_RISK_WRITE" | "FINANCIAL"; detail: Record<string, unknown> }, run: () => Promise<T>, onRefused: (why: string) => T): Promise<T> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<T>({
    brokerageId: ctx.brokerageId, action: ctx.action,
    actor: ctx.actorUserId ? { type: "user", userId: ctx.actorUserId } : { type: "system" },
    subject: { type: "brokerage_transfer_request", id: ctx.subjectId, ref: ctx.key },
    reasonCode: "SUBSCRIPTION_LIFECYCLE", idempotencyKey: ctx.key, riskClass: ctx.riskClass, systemSource: "brokerage_transfer", detail: ctx.detail,
  }, run, {
    settle: (r) => r.ok ? { status: "executed", outcome: ctx.action.split(".").pop() ?? "done", providerRef: ctx.subjectId, error: null } : { status: "failed", outcome: "refused", error: r.error ?? null },
    replay: (claim) => onRefused(claim.kind === "refused" ? claim.error : claim.kind),
  }, { client: svc })
}

// ── 1. REQUEST (the target brokerage admin, from their session tenant) ────────

export interface RequestBrokerageTransferInput {
  /** The initiator's SESSION tenant — the adopting brokerage / location / team. */
  targetBrokerageId: string
  initiatedByUserId: string
  /** The adopted owner's ACCOUNT email — the identity key; never a brokerage name. */
  subjectEmail: string
  targetRole: TransferTargetRole
  reason?: string | null
  /** wave 150 (lane 150Z, C34): the office / team of the ADOPTING tenant the moved seats are placed in — each verified
   *  `.eq("brokerage_id", target)` before the request is filed; omitted = a tenant membership (or the member's own team). */
  targetLocationId?: string | null
  targetTeamId?: string | null
}

export type RequestBrokerageTransferResult =
  | { ok: true; request: TransferRequestRow; notified: { subject: boolean } }
  /** `subjectSide` (wave 159, 159A4): the refusal is about WHO the email belongs to — a door facing a browser answers all of
   *  these with one sentence (app/actions/brokerage-transfer.ts), so the rail is not an account-enumeration oracle. */
  | { ok: false; error: string; subjectSide?: true }

export async function requestBrokerageTransfer(svc: any, input: RequestBrokerageTransferInput, deps: BrokerageTransferDeps = {}): Promise<RequestBrokerageTransferResult> {
  const targetId = String(input.targetBrokerageId ?? "")
  if (!UUID_RE.test(targetId)) return { ok: false, error: "No adopting tenant — refused." }
  if (!(TRANSFER_TARGET_ROLES as readonly string[]).includes(input.targetRole)) return { ok: false, error: `The adopted owner's seat must be one of: ${TRANSFER_TARGET_ROLES.join(", ")}.` }
  const email = String(input.subjectEmail ?? "").trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "The agent's account email is required — it is how the independent workspace is identified (never by brokerage name)." }

  const target = await readBrokerage(svc, targetId)
  if (target.error) return { ok: false, error: `Could not read your brokerage: ${target.error}` }
  if (!target.row || target.row.deleted_at) return { ok: false, error: "Your brokerage record could not be found." }
  if (!ADOPTING_STATUSES.has(String(target.row.status ?? ""))) return { ok: false, error: `Your brokerage is '${target.row.status}' — only an active brokerage can adopt a workspace.` }
  if (target.row.plan_tier === "solo_agent") return { ok: false, error: "A solo workspace cannot adopt another workspace — the adopting side must be a team, brokerage or multi-location tenant." }
  // The ADOPTING side's own checks run BEFORE the account is looked up (wave 159, 159A4): a plan or billing refusal that
  // arrived only after the email had passed every subject check told the caller the email was a valid independent owner.
  const tierAllows = deps.tierAllowsRole ?? (await import("@/lib/kernel/tier-role-matrix")).tierAllowsRole
  if (!tierAllows(target.row.plan_tier, input.targetRole)) return { ok: false, error: `Your ${String(target.row.plan_tier ?? "").replace(/_/g, " ")} plan does not seat a ${input.targetRole.replace(/_/g, " ")}.` }
  const afford = deps.mayUseAndAfford ?? (await import("@/lib/billing/billing-access")).mayUseAndAfford
  const access = await afford({ brokerageId: targetId, capability: "app.access", client: svc })
  if (!access.allowed) return { ok: false, error: `Your subscription cannot take on a workspace right now (${access.reason}).` }

  const { data: subjectRow, error: subjectErr } = await svc.from("users").select("id, email, brokerage_id, user_type, platform_role, first_name, last_name").eq("email", email).maybeSingle()
  if (subjectErr) return { ok: false, error: `Could not look the account up: ${subjectErr.message}` }
  const subject = subjectRow as { id: string; brokerage_id: string | null; user_type: string | null; platform_role: string | null; first_name: string | null; last_name: string | null } | null
  if (!subject) return { ok: false, subjectSide: true, error: "No account with that email — the agent must be an independent subscriber on the platform to be adopted." }
  if (subject.platform_role) return { ok: false, subjectSide: true, error: "That account is platform staff, not a subscriber." }
  const sourceId = subject.brokerage_id
  if (!sourceId) return { ok: false, subjectSide: true, error: "That account holds no workspace — invite them as a user instead (Settings → Users)." }
  if (sourceId === targetId) return { ok: false, error: "That account is already a member of your brokerage." }

  const source = await readBrokerage(svc, sourceId)
  if (source.error) return { ok: false, error: `Could not read the independent workspace: ${source.error}` }
  if (!source.row || source.row.deleted_at) return { ok: false, subjectSide: true, error: "The independent workspace could not be found." }
  if (source.row.archived_at || source.row.status === "archived") return { ok: false, subjectSide: true, error: "That workspace is already archived." }
  if (!isIndependentSubscriberTier(source.row.plan_tier)) return { ok: false, subjectSide: true, error: `That account belongs to a ${String(source.row.plan_tier ?? "").replace(/_/g, " ")} tenant, not an independent solo/team subscription — a brokerage's member cannot be adopted away; they must leave it first.` }
  if (!TENANT_ADMIN_USER_TYPES.has(String(subject.user_type ?? ""))) return { ok: false, subjectSide: true, error: "That account is not the owner of its workspace — only the independent workspace's owner can consent to a transfer." }

  // One open request per source tenant (the m765 partial unique index says the same).
  const { data: open, error: openErr } = await svc.from("brokerage_transfer_requests").select("id, brokerage_id, status").eq("source_brokerage_id", sourceId).in("status", [...OPEN_TRANSFER_STATUSES]).limit(1)
  if (openErr) return { ok: false, error: `Could not check for an open request: ${openErr.message}` }
  if ((open ?? []).length) {
    const o = (open as Array<{ brokerage_id: string; status: string }>)[0]
    return o.brokerage_id === targetId
      ? { ok: false, error: `A request for this workspace is already ${o.status}.` }
      : { ok: false, subjectSide: true, error: "That workspace already has an open adoption request with another brokerage." }
  }

  const gate = deps.seatGate ?? (await import("@/lib/kernel/seat-usage")).seatGate
  const seat = await gate(svc, targetId, input.targetRole, { subjectUserId: subject.id })
  if (!seat.allowed) return { ok: false, error: seat.message ?? `Seat check refused (${seat.reason}).` }

  // C34 placement target — verified INSIDE the adopting tenant (never another tenant's office or team).
  const locId = input.targetLocationId ? String(input.targetLocationId) : null
  const teamId = input.targetTeamId ? String(input.targetTeamId) : null
  if (locId) {
    if (!UUID_RE.test(locId)) return { ok: false, error: "That office is not one of your workspace's offices." }
    const { data: loc, error: locErr } = await svc.from("locations").select("id").eq("id", locId).eq("brokerage_id", targetId).limit(1)
    if (locErr) return { ok: false, error: `Could not read the office: ${locErr.message}` }
    if (!(loc ?? []).length) return { ok: false, error: "That office is not one of your workspace's offices." }
  }
  if (teamId) {
    if (!UUID_RE.test(teamId)) return { ok: false, error: "That team is not one of your workspace's teams." }
    const { data: tm, error: tmErr } = await svc.from("teams").select("id, location_id").eq("id", teamId).eq("brokerage_id", targetId).is("deleted_at", null).limit(1)
    if (tmErr) return { ok: false, error: `Could not read the team: ${tmErr.message}` }
    const row = (tm ?? [])[0] as { location_id: string | null } | undefined
    if (!row) return { ok: false, error: "That team is not one of your workspace's teams." }
    if (locId && row.location_id && row.location_id !== locId) return { ok: false, error: "That team works out of another office." }
  }
  const placement = locId || teamId ? { placement: { target_location_id: locId, target_team_id: teamId } } : null

  const at = nowIso(deps)
  const key = `transfer:request:${sourceId}:${targetId}:${at}`
  return ledgered<RequestBrokerageTransferResult>(svc, {
    brokerageId: targetId, action: "tenant.transfer.request", actorUserId: input.initiatedByUserId, subjectId: sourceId, key, riskClass: "LOW_RISK_WRITE",
    detail: { source_brokerage_id: sourceId, target_role: input.targetRole, subject_user_id: subject.id },
  }, async () => {
    const { data: inserted, error: insErr } = await svc.from("brokerage_transfer_requests").insert({
      brokerage_id: targetId, source_brokerage_id: sourceId, target_brokerage_id: targetId,
      subject_user_id: subject.id, initiated_by_user_id: input.initiatedByUserId, target_role: input.targetRole,
      status: "requested", reason: (input.reason ?? "").trim().slice(0, 500) || null,
      consent: null, verification: placement, migration: null, billing_handoff: null, readiness: null,
      effective_at: null, completed_at: null, created_at: at, updated_at: at,
    }).select("*").single()
    if (insErr || !inserted) return { ok: false as const, error: `Transfer request not recorded: ${insErr?.message ?? "no row"}` }
    const request = inserted as TransferRequestRow
    await emitTransferEvent(svc, deps, "brokerage_transfer_requested", targetId, request.id, input.initiatedByUserId, { source_brokerage_id: sourceId, target_role: input.targetRole, subject_user_id: subject.id })
    const notified = await notifyHumans(svc, deps, "consent_requested", request,
      `${target.row!.name ?? "A brokerage"} has asked to adopt your workspace "${source.row!.name ?? ""}" as its ${input.targetRole.replace(/_/g, " ")}. Nothing moves until you consent in Settings → General → Brokerage affiliation.`,
      { subject: true })
    return { ok: true as const, request, notified: { subject: notified.subject } }
  }, (why) => ({ ok: false, error: `Transfer request evidence could not be recorded (${why}) — nothing was requested.` }))
}

// ── 2. CONSENT / DECLINE (the subject, from their own session) ───────────────

export interface TransferConsentInput {
  requestId: string
  actor: TransferActor
  decision: "consent" | "decline"
  /** The subject's own words — recorded verbatim as evidence (required for consent). */
  statement: string
  channel: string
}

export type TransferConsentResult =
  | { ok: true; request: TransferRequestRow; migration: RunTransferMigrationResult | null }
  | { ok: false; error: string }

export async function recordBrokerageTransferConsent(svc: any, input: TransferConsentInput, deps: BrokerageTransferDeps = {}): Promise<TransferConsentResult> {
  const read = await readRequest(svc, input.requestId)
  if (read.error) return { ok: false, error: `Could not read the request: ${read.error}` }
  const req = read.row
  if (!req) return { ok: false, error: "Transfer request not found." }
  if (req.subject_user_id !== input.actor.userId || req.source_brokerage_id !== input.actor.brokerageId) return { ok: false, error: "Only the owner of the workspace being adopted can answer this request." }
  if (req.status !== "requested") return { ok: false, error: `This request is ${req.status} — it cannot be answered again.` }
  const statement = String(input.statement ?? "").trim()
  if (input.decision === "consent" && statement.length < 8) return { ok: false, error: "Consent needs your own statement (a sentence in your words) — it is recorded as evidence." }

  const [source, target] = await Promise.all([readBrokerage(svc, req.source_brokerage_id), readBrokerage(svc, req.target_brokerage_id)])
  const at = nowIso(deps)
  const consent: TransferConsentEvidence = {
    user_id: input.actor.userId, at, decision: input.decision, statement: statement.slice(0, 1000), channel: String(input.channel ?? "settings_ui").slice(0, 60),
    request_snapshot: { source_brokerage_id: req.source_brokerage_id, target_brokerage_id: req.target_brokerage_id, target_role: req.target_role, source_name: source.row?.name ?? null, target_name: target.row?.name ?? null },
  }
  const nextStatus: TransferStatus = input.decision === "consent" ? "consented" : "declined"
  const key = `transfer:consent:${req.id}`
  const recorded = await ledgered<{ ok: boolean; error?: string }>(svc, {
    brokerageId: req.brokerage_id, action: "tenant.transfer.consent", actorUserId: input.actor.userId, subjectId: req.id, key, riskClass: "LOW_RISK_WRITE",
    detail: { decision: input.decision, source_brokerage_id: req.source_brokerage_id, channel: consent.channel },
  }, async () => {
    const { data, error } = await svc.from("brokerage_transfer_requests").update({ status: nextStatus, consent, updated_at: at }).eq("id", req.id).eq("status", "requested").select("id")
    if (error) return { ok: false, error: `Consent not recorded: ${error.message}` }
    if ((data ?? []).length !== 1) return { ok: false, error: "Consent not recorded: the request changed underneath you." }
    return { ok: true }
  }, (why) => ({ ok: false, error: `Consent evidence could not be recorded (${why}) — nothing changed.` }))
  if (!recorded.ok) return { ok: false, error: recorded.error ?? "consent refused" }

  await emitTransferEvent(svc, deps, input.decision === "consent" ? "brokerage_transfer_consented" : "brokerage_transfer_declined", req.brokerage_id, req.id, input.actor.userId, { source_brokerage_id: req.source_brokerage_id, channel: consent.channel })
  await notifyHumans(svc, deps, input.decision === "consent" ? "consent_recorded" : "declined", req,
    input.decision === "consent"
      ? `${source.row?.name ?? "The workspace"} consented to the adoption; the migration is running now.`
      : `${source.row?.name ?? "The workspace"} declined the adoption request${statement ? `: "${statement.slice(0, 200)}"` : "."}`,
    { targetAdmins: true })

  const after = await readRequest(svc, req.id)
  if (input.decision === "decline" || !after.row) return { ok: true, request: after.row ?? { ...req, status: nextStatus, consent }, migration: null }
  // IMMEDIATE: consent → verify → migrate, in this same call. A stall is recorded and resumable.
  const migration = await runBrokerageTransferMigration(svc, { requestId: req.id, actor: { ...input.actor, kind: "subject" } }, deps)
  const final = await readRequest(svc, req.id)
  return { ok: true, request: final.row ?? after.row, migration }
}

// ── 3. CANCEL (the target brokerage admin, before migration starts) ──────────

export async function cancelBrokerageTransferRequest(svc: any, input: { requestId: string; actor: TransferActor; reason?: string | null }, deps: BrokerageTransferDeps = {}): Promise<{ ok: boolean; error?: string }> {
  const read = await readRequest(svc, input.requestId)
  if (read.error) return { ok: false, error: `Could not read the request: ${read.error}` }
  const req = read.row
  if (!req) return { ok: false, error: "Transfer request not found." }
  if (req.brokerage_id !== input.actor.brokerageId) return { ok: false, error: "That request belongs to another brokerage." }
  if (req.status !== "requested" && req.status !== "consented") return { ok: false, error: `A ${req.status} request cannot be cancelled${req.status === "migrating" ? " — the migration is in progress; retry it to finish" : ""}.` }
  const at = nowIso(deps)
  const r = await ledgered<{ ok: boolean; error?: string }>(svc, {
    brokerageId: req.brokerage_id, action: "tenant.transfer.cancel", actorUserId: input.actor.userId, subjectId: req.id, key: `transfer:cancel:${req.id}`, riskClass: "LOW_RISK_WRITE",
    detail: { reason: input.reason ?? null, was: req.status },
  }, async () => {
    const { data, error } = await svc.from("brokerage_transfer_requests").update({ status: "cancelled", reason: (input.reason ?? req.reason ?? "").toString().slice(0, 500) || null, updated_at: at }).eq("id", req.id).in("status", ["requested", "consented"]).select("id")
    if (error) return { ok: false, error: error.message }
    if ((data ?? []).length !== 1) return { ok: false, error: "The request changed underneath you — nothing cancelled." }
    return { ok: true }
  }, (why) => ({ ok: false, error: `Cancellation evidence could not be recorded (${why}) — nothing changed.` }))
  if (r.ok) await emitTransferEvent(svc, deps, "brokerage_transfer_cancelled", req.brokerage_id, req.id, input.actor.userId, { reason: input.reason ?? null })
  return r
}

// ── 4. MIGRATE (verify → membership → data → billing → archive → readiness) ──

export interface RunTransferMigrationInput { requestId: string; actor: TransferActor }

export type RunTransferMigrationResult =
  | { ok: true; completed: true; alreadyCompleted: boolean; record: TransferMigrationRecord; readiness: TenantReadinessVerdict | null }
  | { ok: false; completed: false; stalledAt: TransferStep | null; error: string; record: TransferMigrationRecord | null }

export async function runBrokerageTransferMigration(svc: any, input: RunTransferMigrationInput, deps: BrokerageTransferDeps = {}): Promise<RunTransferMigrationResult> {
  const read = await readRequest(svc, input.requestId)
  if (read.error) return { ok: false, completed: false, stalledAt: null, error: `Could not read the request: ${read.error}`, record: null }
  const req = read.row
  if (!req) return { ok: false, completed: false, stalledAt: null, error: "Transfer request not found.", record: null }
  // WHO MAY RUN IT: the target's admins (their session tenant is the request's), the subject right
  // after consenting (their session tenant is the source), or the system (a continuation).
  if (input.actor.kind === "target_admin" && req.brokerage_id !== input.actor.brokerageId) return { ok: false, completed: false, stalledAt: null, error: "That request belongs to another brokerage.", record: req.migration }
  if (input.actor.kind === "subject" && (req.subject_user_id !== input.actor.userId || req.source_brokerage_id !== input.actor.brokerageId)) return { ok: false, completed: false, stalledAt: null, error: "Only the consenting owner or the adopting brokerage can run this transfer.", record: req.migration }
  if (req.status === "completed") return { ok: true, completed: true, alreadyCompleted: true, record: req.migration as TransferMigrationRecord, readiness: req.readiness }
  if (req.status !== "consented" && req.status !== "migrating") return { ok: false, completed: false, stalledAt: null, error: `A ${req.status} request cannot be migrated${req.status === "requested" ? " — the workspace owner has not consented" : ""}.`, record: req.migration }
  if (!req.consent || req.consent.decision !== "consent" || req.consent.user_id !== req.subject_user_id) return { ok: false, completed: false, stalledAt: null, error: "No consent evidence from the workspace owner — refused.", record: req.migration }

  const record: TransferMigrationRecord = req.migration && req.migration.version === 1
    ? { ...req.migration, steps: { ...req.migration.steps }, counts: { ...req.migration.counts }, attempts: (req.migration.attempts ?? 0) + 1 }
    : { version: 1, attempts: 1, steps: {}, counts: {} }
  const effectiveAt = req.effective_at ?? nowIso(deps)
  const sourceId = req.source_brokerage_id
  const targetId = req.target_brokerage_id // THE ROW's target — never the caller's
  const actorUserId = input.actor.userId

  const persist = async (extra: Record<string, unknown> = {}) => {
    const r = await patchRequest(svc, req.id, { migration: record, effective_at: effectiveAt, ...extra }, deps)
    if (!r.ok) console.error("[brokerage-transfer] migration record write refused:", r.error, { requestId: req.id })
  }
  const step = async (key: TransferStep, run: () => Promise<{ error?: string | null; skipped?: string | null; detail?: string | null } | void>): Promise<boolean> => {
    const prior = record.steps[key]?.status
    if (prior === "done" || prior === "skipped") return true
    try {
      const r = (await run()) ?? {}
      if (r.skipped) record.steps[key] = { status: "skipped", at: nowIso(deps), detail: r.skipped }
      else if (r.error) { record.steps[key] = { status: "failed", at: nowIso(deps), error: r.error.slice(0, 700) }; record.last_error = r.error.slice(0, 700) }
      else record.steps[key] = { status: "done", at: nowIso(deps), ...(r.detail ? { detail: r.detail } : {}) }
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err)
      record.steps[key] = { status: "failed", at: nowIso(deps), error: msg.slice(0, 700) }
      record.last_error = msg.slice(0, 700)
    }
    await persist()
    return record.steps[key]?.status !== "failed"
  }
  const stall = async (at: TransferStep, touch: TransferHumanTouchpoint, body: string, staff: boolean): Promise<RunTransferMigrationResult> => {
    await emitTransferEvent(svc, deps, "brokerage_transfer_stalled", targetId, req.id, actorUserId, { step: at, error: record.last_error ?? null, attempt: record.attempts })
    await notifyHumans(svc, deps, touch, req, body, { targetAdmins: true, staff })
    return { ok: false, completed: false, stalledAt: at, error: record.last_error ?? `stalled at ${at}`, record }
  }
  // THE BILLING ACTOR IS THE APPROVING BROKERAGE ADMIN, NEVER THE SUBJECT (owner, wave 142: "fix the
  // Stripe handoff to use the APPROVING BROKERAGE ADMIN (not the subject user)"). The consent call runs
  // this migration AS THE SUBJECT (kind "subject"), and the Stripe side (lib/billing/subscriber-handoff.ts)
  // admits only an admin OF THE TARGET or platform staff — so every Stripe-linked adoption handed the
  // subject's id over, was refused actor_not_authorized, and stalled at stripe_handoff_pending on consent.
  // The approval IS the request: initiated_by_user_id is the target admin who filed it
  // (app/actions/brokerage-transfer.ts requireAdoptingAdmin). A target admin retrying a stalled run is
  // that admin re-approving it, so their own id is passed; the subject and a system continuation carry
  // the original approver. The ledger keeps the RUNNING actor (who pressed the button) and records the
  // approver beside it.
  const approvingAdminUserId = input.actor.kind === "target_admin" ? input.actor.userId : req.initiated_by_user_id
  // The follows_parent children the owner authorized (ruling 24) — empty in production until the owner adds one.
  const authorizedChildren: readonly string[] = deps.authorizedFollowingChildren ?? TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN

  return ledgered<RunTransferMigrationResult>(svc, {
    brokerageId: targetId, action: "tenant.transfer.migrate", actorUserId, subjectId: req.id, key: `transfer:migrate:${req.id}:attempt:${record.attempts}`, riskClass: "FINANCIAL",
    detail: { source_brokerage_id: sourceId, attempt: record.attempts, pending: transferStepsPending(record), effective_at: effectiveAt, approving_admin_user_id: approvingAdminUserId },
  }, async () => {
    await persist()

    // ── verification: deterministic checks, each recorded; any failure stops before a row moves ──
    // Held in a ref object: these are assigned inside the step closures, and TS narrows a reassigned
    // `let … = null` read after the closure to `never`.
    const ref: { source: Awaited<ReturnType<typeof readBrokerage>>["row"]; target: Awaited<ReturnType<typeof readBrokerage>>["row"]; verdict: TenantReadinessVerdict | null; closureFresh: boolean } = { source: null, target: null, verdict: null, closureFresh: false }
    const okV = await step("verification", async () => {
      const checks: Array<{ key: string; ok: boolean; detail: string }> = []
      const source = await readBrokerage(svc, sourceId)
      const target = await readBrokerage(svc, targetId)
      ref.source = source.row; ref.target = target.row
      checks.push({ key: "source_tenant", ok: !!source.row && !source.row.deleted_at && isIndependentSubscriberTier(source.row.plan_tier), detail: source.error ?? (source.row ? `${source.row.plan_tier} / ${source.row.status}` : "not found") })
      checks.push({ key: "target_tenant", ok: !!target.row && !target.row.deleted_at && ADOPTING_STATUSES.has(String(target.row.status ?? "")) && target.row.plan_tier !== "solo_agent" && target.row.id === req.brokerage_id, detail: target.error ?? (target.row ? `${target.row.plan_tier} / ${target.row.status}` : "not found") })
      checks.push({ key: "source_ne_target", ok: sourceId !== targetId, detail: sourceId === targetId ? "same tenant" : "distinct canonical ids" })
      const { data: subj, error: subjErr } = await svc.from("users").select("id, brokerage_id, user_type").eq("id", req.subject_user_id).maybeSingle()
      const subject = subj as { brokerage_id: string | null; user_type: string | null } | null
      const membershipDone = record.steps.membership?.status === "done"
      checks.push({ key: "subject_in_source", ok: !subjErr && !!subject && (subject.brokerage_id === sourceId || (membershipDone && subject.brokerage_id === targetId)), detail: subjErr?.message ?? (subject ? `users.brokerage_id=${subject.brokerage_id}` : "subject not found") })
      checks.push({ key: "consent", ok: req.consent?.decision === "consent" && req.consent.request_snapshot?.target_brokerage_id === targetId && req.consent.request_snapshot?.source_brokerage_id === sourceId, detail: req.consent ? `recorded ${req.consent.at} via ${req.consent.channel}` : "missing" })
      const tierAllows = deps.tierAllowsRole ?? (await import("@/lib/kernel/tier-role-matrix")).tierAllowsRole
      checks.push({ key: "target_role_on_tier", ok: tierAllows(target.row?.plan_tier, req.target_role), detail: `${req.target_role} on ${target.row?.plan_tier}` })
      if (!membershipDone) {
        const gate = deps.seatGate ?? (await import("@/lib/kernel/seat-usage")).seatGate
        const seat = await gate(svc, targetId, req.target_role, { subjectUserId: req.subject_user_id })
        checks.push({ key: "target_seat", ok: seat.allowed, detail: seat.message ?? seat.reason })
      }
      const afford = deps.mayUseAndAfford ?? (await import("@/lib/billing/billing-access")).mayUseAndAfford
      const access = await afford({ brokerageId: targetId, capability: "app.access", client: svc })
      checks.push({ key: "target_entitled", ok: access.allowed, detail: access.reason })
      // RULING 24 (wave 145): nothing this run would move may be a protected class — fail closed on a misclassified family or an
      // authorized child that is not follows_parent (money, consent, documents and another party's rows never move here).
      const classProblems = transferClassificationProblems(TRANSFER_DATA_FAMILIES.map((f) => f.table), authorizedChildren)
      checks.push({ key: "child_classification", ok: classProblems.length === 0, detail: classProblems.length ? classProblems.join("; ") : `${TRANSFER_DATA_FAMILIES.length} families + ${authorizedChildren.length} authorized child table(s), all follows_parent` })
      // W157 §9 #1 (wave 158, lane 158A): an EARNED commission obligation must survive the move. The membership step moves the
      // agents rows and the teams the source's unpaid commission lines are routed through, and the data step moves their deals —
      // so an unpaid line left in the archived source would re-route to "direct" or lose its deal (measured by test:wave157-f §O).
      // Fail closed BEFORE anything moves: the lines are paid or settled in the source first (money never crosses tenants), and
      // the Finance Manager is told. A refused read is a refusal, never "none owed". Paid lines are history and do not block.
      if (!membershipDone) {
        const { data: unpaid, error: unpaidErr } = await svc.from("commission_distributions").select("id").eq("brokerage_id", sourceId).is("paid_at", null).is("voided_at", null).limit(CLOSURE_COUNT_CAP)
        const owed = (unpaid ?? []).length
        checks.push({ key: "source_commission_obligations", ok: !unpaidErr && owed === 0, detail: unpaidErr ? `the workspace's commission lines could not be read (${unpaidErr.message})` : owed ? `${owed >= CLOSURE_COUNT_CAP ? `${CLOSURE_COUNT_CAP}+` : owed} unpaid commission line(s) are still owed in the independent workspace — they are paid or settled there before the agents and teams they are routed through move` : "no unpaid commission line in the workspace" })
      }
      const failed = checks.filter((c) => !c.ok)
      const verification = { at: nowIso(deps), ok: failed.length === 0, checks, ...(req.verification?.placement ? { placement: req.verification.placement } : {}) }
      const r = await patchRequest(svc, req.id, { verification, ...(failed.length === 0 ? { status: "migrating" } : {}) }, deps)
      if (!r.ok) return { error: `verification could not be recorded: ${r.error}` }
      if (failed.length) return { error: `verification failed: ${failed.map((c) => `${c.key} (${c.detail})`).join("; ")}` }
      return { detail: `${checks.length} checks passed` }
    })
    if (!okV) {
      const moneyHeld = /source_commission_obligations/.test(record.last_error ?? "")
      return stall("verification", moneyHeld ? "commission_obligations_pending" : "verification_failed", `The adoption of ${ref.source?.name ?? sourceId} could not be verified: ${record.last_error}. Nothing moved.`, false)
    }
    req.status = "migrating"

    // ── membership: the canonical users.ts movers, owner first; source grants retired first ──
    const okM = await step("membership", async () => {
      const isaId = ref.source?.ai_isa_system_user_id ?? null
      const { data: memberRows, error: memErr } = await svc.from("users").select("id, email, first_name, last_name, user_type, team_id, platform_role").eq("brokerage_id", sourceId).is("platform_role", null)
      if (memErr) return { error: `members read refused: ${memErr.message}` }
      const members = ((memberRows ?? []) as Array<{ id: string; email: string | null; first_name: string | null; last_name: string | null; user_type: string | null; team_id: string | null }>)
        .filter((u) => u.id !== isaId && MOVING_SEAT_TYPES.has(String(u.user_type ?? "")))
        .sort((a, b) => (a.id === req.subject_user_id ? -1 : b.id === req.subject_user_id ? 1 : 0))
      const moveUser = deps.assignUserToBrokerage ?? (await import("@/lib/kernel/users")).assignUserToBrokerage
      const setRole = deps.assignRole ?? (await import("@/lib/kernel/users")).assignUserRoleAndEntitlements
      const domain = deps.domainRecords ?? (await import("@/lib/kernel/users")).createOrRepairUserDomainRecords
      let moved = 0
      for (const u of members) {
        const role = memberTargetRole(u.user_type, u.id === req.subject_user_id, req.target_role)
        // Retire the SOURCE tenant's grants first — assignUserToBrokerage re-pins every grant the user
        // holds, and an 'admin' grant re-pinned to the target would make the adopted agent its admin.
        const { data: retired, error: retireErr } = await svc.from("user_role_assignments").delete().eq("user_id", u.id).eq("brokerage_id", sourceId).select("id")
        if (retireErr) return { error: `grants of ${u.email ?? u.id} could not be retired: ${retireErr.message}` }
        record.counts[`grants_retired`] = (record.counts.grants_retired ?? 0) + (retired ?? []).length
        const mv = await moveUser({ userId: u.id, brokerageId: targetId, callerUserId: actorUserId })
        if (!mv.success) return { error: `${u.email ?? u.id} could not be moved: ${mv.error ?? "refused"}` }
        const rl = await setRole({ userId: u.id, newRole: role, brokerageId: targetId, teamId: u.team_id ?? null, callerUserId: actorUserId })
        if (!rl.success) return { error: `${u.email ?? u.id} moved, but their ${role} seat was refused: ${rl.error ?? "refused"}` }
        const dr = await domain({ userId: u.id, email: u.email ?? "", firstName: u.first_name ?? "", lastName: u.last_name ?? "", userType: role, brokerageId: targetId, teamId: u.team_id ?? null, tier: ref.target?.plan_tier ?? null, callerUserId: actorUserId })
        if (!dr.success) return { error: `${u.email ?? u.id} seated, but their domain records were refused: ${dr.error ?? "refused"}` }
        // UPDATE MEMBERSHIPS (wave 151, lane 151A — owner's adoption rule: "update seat memberships and billing
        // responsibility"): the seat's SOURCE-tenant scope memberships (its tenant leadership of the independent
        // workspace, any office/team placement) are REVOKED — stamped with the approving admin and this request as
        // evidence, never deleted (the history stays with the archived source). Left active they would be stale
        // authorization facts in a tenant the person no longer sits in. Blocking: a membership is an authorization
        // fact, and a refused read/update here is a refusal, not "none to revoke".
        const { revokeScopeMemberships } = await import("@/lib/kernel/tenant-creation")
        const rv = await revokeScopeMemberships(svc, {
          brokerageId: sourceId, userId: u.id, actorUserId: approvingAdminUserId, scopes: ["tenant", "location", "team"],
          evidence: { transfer_request_id: req.id, reason: "adopted", target_brokerage_id: targetId },
        })
        if (!rv.ok) return { error: `${u.email ?? u.id} moved, but their memberships in the independent workspace could not be ended: ${rv.error}` }
        record.counts.memberships_revoked = (record.counts.memberships_revoked ?? 0) + rv.revoked
        moved += 1
      }
      record.counts.members = (record.counts.members ?? 0) + moved
      // The team (a mini brokerage) moves as a unit — same id, so every team_id stays coherent.
      const { data: teams, error: teamErr } = await svc.from("teams").update({ brokerage_id: targetId }).eq("brokerage_id", sourceId).select("id")
      if (teamErr) return { error: `teams could not be moved: ${teamErr.message}` }
      record.counts.teams = (record.counts.teams ?? 0) + (teams ?? []).length
      // A TEAM'S FORM PACKETS FOLLOW THE TEAM (wave 144, lane 144I — m853 / lane 144C Outside-lane 3; owner ruling 3:
      // "the brokerage or team uploads approved form packets into THEIR OWN tenant/team bucket"). A team packet
      // (brokerage_form_library.team_id) lives at `teams/{teamId}/packets/…` and the team moves with the SAME id, so the
      // m853 path-under-owner CHECK still holds and the m853 trigger (the team must belong to the row's brokerage) is
      // satisfied because the team moved first. Left behind, the team's own packets would sit in the archived tenant,
      // where its members' RLS (brokerage_id = current_user_brokerage_id()) can no longer reach them.
      // A BROKERAGE-level packet STAYS with the archived source (declared beside TRANSFER_DATA_FAMILIES): its license is
      // the source workspace's, it is shared with EVERY agent of its brokerage (moving it would hand a licensed form to
      // the whole adopting brokerage — the leakage ruling 3 forbids), and the CHECK pins its path under the source.
      // Pre-m853 (no team_id column — 42703 / PGRST204) no team packet can exist: nothing to move, said in the detail.
      const movedTeamIds = ((teams ?? []) as Array<{ id: string }>).map((t) => t.id)
      let teamPacketNote = ""
      if (movedTeamIds.length) {
        const { data: pk, error: pkErr } = await svc.from("brokerage_form_library").update({ brokerage_id: targetId }).eq("brokerage_id", sourceId).in("team_id", movedTeamIds).select("id")
        const missingCol = !!pkErr && (String((pkErr as { code?: string }).code ?? "") === "42703" || String((pkErr as { code?: string }).code ?? "") === "PGRST204")
        if (pkErr && !missingCol) return { error: `the moved team(s)' form packets could not follow them: ${pkErr.message}` }
        if (missingCol) teamPacketNote = ", team form packets: none possible (m853 not applied)"
        else {
          record.counts.team_form_packets = (record.counts.team_form_packets ?? 0) + (pk ?? []).length
          const { data: pkLeft, error: pkLeftErr } = await svc.from("brokerage_form_library").select("id").eq("brokerage_id", sourceId).in("team_id", movedTeamIds).limit(1)
          if (pkLeftErr) return { error: `team form packet post-condition read refused: ${pkLeftErr.message}` }
          if ((pkLeft ?? []).length) return { error: "post-condition failed: a moved team's form packet is still in the source tenant" }
          teamPacketNote = `, ${(pk ?? []).length} team form packet(s)`
        }
      }
      // A TEAM'S REQUIRED-DOCUMENT CHECKLIST FOLLOWS THE TEAM (owner ruling 21, wave 145 — lane 145H's carry; lane 145H
      // Outside-lane 1, wired by lane 145Z). NON-BLOCKING by design: the source rules stay as history either way, and a
      // carry that cannot run is repaired from Settings → Required documents (the settings door carries on request) —
      // so the detail SAYS it, and the adoption is never stalled over a checklist copy.
      let teamChecklistNote = ""
      if (movedTeamIds.length) {
        try {
          const carry = deps.carryTeamChecklist ?? (await import("@/lib/compliance/team-checklist-carry")).carryTeamChecklistRules
          const c = await carry(svc, {
            sourceBrokerageId: sourceId, targetBrokerageId: targetId, teamIds: movedTeamIds,
            includeWorkspaceRules: req.target_role === "team_lead", actorUserId: actorUserId ?? req.initiated_by_user_id, reason: `adoption ${req.id}`,
          })
          if (c.ok) {
            record.counts.team_checklist_rules = (record.counts.team_checklist_rules ?? 0) + c.carried
            teamChecklistNote = `, ${c.carried} team checklist rule(s)${c.held.length ? `, ${c.held.length} held for a person` : ""}`
          } else teamChecklistNote = `, team checklist not carried (${c.error}) — carry it from Settings → Required documents`
        } catch (err) {
          teamChecklistNote = `, team checklist not carried (${(err as Error)?.message ?? err}) — carry it from Settings → Required documents`
        }
      }
      // IMMEDIATE POST-CONDITION: no seat is left behind, and the subject sits in the target.
      const { data: left, error: leftErr } = await svc.from("users").select("id, user_type").eq("brokerage_id", sourceId).is("platform_role", null)
      if (leftErr) return { error: `post-condition read refused: ${leftErr.message}` }
      const stragglers = ((left ?? []) as Array<{ id: string; user_type: string | null }>).filter((u) => u.id !== isaId && MOVING_SEAT_TYPES.has(String(u.user_type ?? "")))
      if (stragglers.length) return { error: `post-condition failed: ${stragglers.length} seat(s) still in the source tenant` }
      const { data: subjNow } = await svc.from("users").select("brokerage_id").eq("id", req.subject_user_id).maybeSingle()
      if ((subjNow as { brokerage_id?: string } | null)?.brokerage_id !== targetId) return { error: "post-condition failed: the adopted owner is not in the target tenant" }
      // C34 OFFICE PLACEMENT (wave 150, lane 150Z — lane 150C Outside-lane 1): the re-seated members get their explicit
      // memberships in the target through THE ONE structure provisioner (lib/kernel/tenant-creation.ts provisionTenantStructure,
      // source 'transfer', the request + consent as evidence) — the target office/team the adopting admin named and verified at
      // request time, else each member's own (moved) team, else a tenant membership. The office seat gate (locationSeatGate)
      // governs seat ownership inside it. NON-BLOCKING like the checklist carry above: a gap is recorded on
      // record.placement and routed by the provisioner to the recruiting manager and the office head ("invite immediately,
      // repair asynchronously"); the adoption is never stalled over a placement, because a stalled membership step would not
      // re-read the already-moved members on retry. The tier passed is a non-office marker: a transfer places seats into the
      // target's EXISTING structure and never plans (or mints) an office.
      let placementNote = ""
      if (members.length) {
        try {
          const placement = req.verification?.placement ?? null
          const { provisionTenantStructure } = await import("@/lib/kernel/tenant-creation")
          const placed = await provisionTenantStructure(svc, {
            brokerageId: targetId, tier: "transfer_placement", ownerUserId: req.initiated_by_user_id, brokerageName: ref.target?.name ?? "",
            actorUserId: approvingAdminUserId, source: "transfer", evidence: { transfer_request_id: req.id, consent_at: req.consent?.at ?? null, consent_channel: req.consent?.channel ?? null },
            input: { members: members.map((u) => ({ existingUserId: u.id, userType: memberTargetRole(u.user_type, u.id === req.subject_user_id, req.target_role), locationId: placement?.target_location_id ?? null, teamId: u.team_id ?? placement?.target_team_id ?? null })) },
          })
          record.placement = { complete: placed.complete, placed: placed.members.filter((m) => m.status === "placed").length, errors: placed.errors.slice(0, 10), at: placed.at }
          placementNote = placed.complete ? `, ${record.placement.placed} seat(s) placed` : `, placement pending for ${placed.errors.length} item(s) — the recruiting manager was told`
        } catch (err) {
          record.placement = { complete: false, placed: 0, errors: [String((err as Error)?.message ?? err).slice(0, 300)], at: nowIso(deps) }
          placementNote = `, placement pending (${record.placement.errors[0]})`
        }
      }
      return { detail: `${moved} member(s), ${(teams ?? []).length} team(s)${teamPacketNote}${teamChecklistNote}${placementNote}` }
    })
    if (!okM) return stall("membership", "data_move_failed", `Membership migration stalled: ${record.last_error}. Retry from Settings → Users once the cause is fixed.`, true)

    // ── data: every family, pinned to the source, re-homed to the ROW's target; post-condition per family ──
    const okD = await step("data", async () => {
      const errors: string[] = []
      // QZ12 (wave 159 round QZ, lane QM2): the closed deals and their linked rows STAY; an open deal moves only under the recorded
      // consent — both written on the record before anything moves (a retry re-plans from what is still in the source).
      const plan = await planDealRetention(svc, sourceId)
      if (!plan.ok) return { error: plan.error }
      // Every deal that travels — open, pre-contract or of unknown status (fix lane FP3) — travels under the same agreement and is
      // named on the record; an ended deal (lost, archived) stays with the closed ones.
      const travelling = plan.open.length + plan.other.length
      if (travelling && req.consent?.decision !== "consent") return { error: `${travelling} deal(s) still in progress would move without the person's recorded agreement — nothing moved` }
      const prevOpen = record.deals?.open_deal_ids ?? []
      const openIds = [...new Set([...prevOpen, ...plan.open])]
      const prevOther = record.deals?.moved_other ?? []
      const otherMoved = [...new Map([...prevOther, ...plan.other].map((d) => [d.id, d])).values()]
      record.deals = {
        retained_closed: plan.closed.length,
        retained_ended: plan.ended.length,
        retained_children: Object.fromEntries(Object.entries(plan.retained).filter(([t]) => t !== "transactions").map(([t, set]) => [t, set.size])),
        moved_open: Math.max(record.deals?.moved_open ?? 0, openIds.length), open_deal_ids: openIds.slice(0, 50),
        moved_other: otherMoved.slice(0, 50),
        agreement: openIds.length || otherMoved.length ? { request_id: req.id, consent_by: req.consent?.user_id ?? null, consent_at: req.consent?.at ?? null, consent_channel: req.consent?.channel ?? null, approved_by: approvingAdminUserId ?? null } : null,
        at: nowIso(deps),
      }
      for (const fam of TRANSFER_DATA_FAMILIES) {
        const keep = plan.retained[fam.table]
        if (keep && keep.size) {
          const r = await moveFamilyKeeping(svc, fam.table, sourceId, targetId, keep)
          if (!r.ok) { errors.push(r.error); continue }
          record.counts[fam.table] = (record.counts[fam.table] ?? 0) + r.moved
          continue
        }
        const { data: moved, error } = await svc.from(fam.table).update({ brokerage_id: targetId }).eq("brokerage_id", sourceId).select("id")
        if (error) { errors.push(`${fam.table}: ${error.message}`); continue }
        record.counts[fam.table] = (record.counts[fam.table] ?? 0) + (moved ?? []).length
        const { data: left, error: leftErr } = await svc.from(fam.table).select("id").eq("brokerage_id", sourceId).limit(1)
        if (leftErr) errors.push(`${fam.table} post-condition read: ${leftErr.message}`)
        else if ((left ?? []).length) errors.push(`${fam.table}: rows remain in the source after the move`)
      }
      // RULING 24: the owner-AUTHORIZED follows_parent children move exactly like a family (pinned, counted, post-conditioned).
      // Verification already refused anything here that is not follows_parent; re-checked so the move can never run unguarded.
      const authorized_moved: Record<string, number> = {}
      if (transferClassificationProblems([], authorizedChildren).length) errors.push("an authorized child is not follows_parent — nothing moved for it")
      else for (const table of authorizedChildren) {
        const { data: moved, error } = await svc.from(table).update({ brokerage_id: targetId }).eq("brokerage_id", sourceId).select("id")
        if (error) { errors.push(`${table}: ${error.message}`); continue }
        authorized_moved[table] = (moved ?? []).length
        record.counts[table] = (record.counts[table] ?? 0) + (moved ?? []).length
        const { data: left, error: leftErr } = await svc.from(table).select("id").eq("brokerage_id", sourceId).limit(1)
        if (leftErr) errors.push(`${table} post-condition read: ${leftErr.message}`)
        else if ((left ?? []).length) errors.push(`${table}: rows remain in the source after the move`)
      }
      // RESTRICTIONS ARE COPIED, NEVER MOVED (wave 146, lane 146A): every safety-critical restriction table the owner has NOT
      // authorized to move is copied into the target so the adopted people's opt-outs hold there; the originals stay as evidence.
      // A refused copy STALLS the step (an opt-out that did not arrive must never read as done); a retry copies only what is missing.
      const restrictions_copied: Record<string, number> = {}
      for (const table of TRANSFER_RESTRICTION_COPY_CHILDREN) {
        if (authorizedChildren.includes(table) || FK_CHILD_TRANSFER_CLASSIFICATION[table]?.cls !== "follows_parent" || !TRANSFER_SAFETY_CRITICAL_CHILDREN.includes(table)) continue
        const copy = await copyRestrictionsToTarget(svc, table, sourceId, targetId)
        if (!copy.ok) { errors.push(copy.error); continue }
        restrictions_copied[table] = copy.copied
        record.counts[`${table}_copied`] = (record.counts[`${table}_copied`] ?? 0) + copy.copied
      }
      if (errors.length) return { error: `data families refused: ${errors.join("; ")}` }
      // THE CLOSURE REPORT — what the classification KEEPS in the source that a human must decide: every explicit_transfer table and
      // every safety-critical child not authorized. Read only, never moved. A refused read is listed as unread, never as 0.
      const closure: NonNullable<TransferMigrationRecord["closure"]> = { at: nowIso(deps), explicit_transfer: {}, safety_critical: {}, unread: [], authorized_moved, restrictions_copied }
      const held = async (table: string): Promise<number | null> => {
        const { data, error } = await svc.from(table).select("id").eq("brokerage_id", sourceId).limit(CLOSURE_COUNT_CAP)
        return error ? null : (data ?? []).length
      }
      for (const [table, c] of Object.entries(FK_CHILD_TRANSFER_CLASSIFICATION)) {
        if (c.cls !== "explicit_transfer") continue
        const n = await held(table)
        if (n === null) closure.unread.push(table)
        else if (n > 0) closure.explicit_transfer[table] = n
      }
      for (const table of TRANSFER_SAFETY_CRITICAL_CHILDREN.filter((t) => !authorizedChildren.includes(t))) {
        const n = await held(table)
        if (n === null) closure.unread.push(table)
        else if (n > 0) closure.safety_critical[table] = n
      }
      record.closure = closure
      ref.closureFresh = true
      return { detail: TRANSFER_DATA_FAMILIES.map((f) => `${f.table}=${record.counts[f.table] ?? 0}`).concat(Object.entries(authorized_moved).map(([t, n]) => `${t}=${n}`)).join(",") }
    })
    if (!okD) return stall("data", "data_move_failed", `Data migration stalled: ${record.last_error}. Membership already moved; retry from Settings → Users once the cause is fixed.`, true)
    // A human decides what the classification kept behind (never moved here). Routed once — a retry finds the data step done.
    const closure = record.closure
    const pending = closure ? [
      ...Object.entries(closure.safety_critical).map(([t, n]) => {
        const count = n >= CLOSURE_COUNT_CAP ? `${CLOSURE_COUNT_CAP}+` : String(n)
        const copied = closure.restrictions_copied?.[t]
        return copied === undefined
          ? `${t}: ${count} row(s) — SAFETY: the target cannot see these opt-outs`
          : `${t}: ${count} row(s) — SAFETY, HANDLED BY COPY: the originals stay with the archived workspace as evidence and each restriction was COPIED into the adopting brokerage (${copied} inserted by this run; the rest it already held), so these opt-outs hold there; moving the originals still needs the owner's authorization`
      }),
      ...Object.entries(closure.explicit_transfer).map(([t, n]) => `${t}: ${n >= CLOSURE_COUNT_CAP ? `${CLOSURE_COUNT_CAP}+` : n} row(s)`),
      ...closure.unread.map((t) => `${t}: could not be read`),
    ] : []
    if (closure && pending.length && ref.closureFresh) {
      await notifyHumans(svc, deps, "explicit_transfer_pending", req,
        `These records stayed with the archived workspace and need an explicit, evidenced decision before anything moves (docs/architecture/FK-CHILD-TRANSFER-CLASSIFICATION.md — owner-approval plan): ${pending.join("; ")}.`,
        { targetAdmins: true, staff: true })
    }

    // ── billing handoff: the ONE billing call; not ok = nothing changed, archive waits ──
    const okB = await step("billing_handoff", async () => {
      const handoff = deps.billingHandoff ?? (await import("@/lib/billing/subscriber-billing-handoff")).handoffSubscriberBillingToBrokerage
      const r = await handoff(svc, { sourceBrokerageId: sourceId, targetBrokerageId: targetId, effectiveAt, transferRequestId: req.id, actorUserId: approvingAdminUserId })
      const p = await patchRequest(svc, req.id, { billing_handoff: r }, deps)
      if (!p.ok) return { error: `billing handoff evidence not recorded: ${p.error}` }
      if (!r.ok) return { error: `billing handoff pending (${r.code}): ${r.error}` }
      return { detail: `${r.mode} effective ${r.effectiveAt}` }
    })
    if (!okB) return stall("billing_handoff", "billing_pending", `The adopted workspace's individual billing has not been handed off yet: ${record.last_error}. The workspace stays open (not archived) until the Finance Manager completes it; retry afterwards.`, true)

    // ── archive the source: status + archived_at (first writer of a live, readerful column) — never deleted ──
    const okA = await step("archive_source", async () => {
      const at = nowIso(deps)
      const { data, error } = await svc.from("brokerages").update({ status: "archived", archived_at: at, updated_at: at }).eq("id", sourceId).neq("status", "archived").select("id")
      if (error) return { error: `archive refused: ${error.message}` }
      if ((data ?? []).length !== 1) {
        const now = await readBrokerage(svc, sourceId)
        if (now.row?.status === "archived") return { detail: "already archived" }
        return { error: "archive matched no row" }
      }
      await emitTransferEvent(svc, deps, "brokerage_archived", sourceId, req.id, actorUserId, { adopted_by_brokerage_id: targetId, archived_at: at })
      return { detail: `archived ${at}` }
    })
    if (!okA) return stall("archive_source", "data_move_failed", `The adopted workspace could not be archived: ${record.last_error}.`, true)

    // ── the target's readiness verdict (evaluate; repairs are the self-healing engine's) ──
    await step("target_readiness", async () => {
      const evaluate = deps.readiness ?? (async (c: any, id: string) => { const r = await (await import("@/lib/kernel/tenant-readiness")).evaluateTenantReadiness(c, id); return { ready: r.ready, blockers: r.blockers, checkedAt: r.checkedAt } })
      try { ref.verdict = await evaluate(svc, targetId) } catch (e) { ref.verdict = { ready: false, blockers: [`readiness evaluation threw: ${(e as Error).message}`], checkedAt: nowIso(deps) } }
      const p = await patchRequest(svc, req.id, { readiness: ref.verdict }, deps)
      if (!p.ok) return { error: `readiness verdict not recorded: ${p.error}` }
      return { detail: ref.verdict.ready ? "READY" : `NOT READY: ${ref.verdict.blockers.join("; ")}` }
    })

    // IMMEDIATE OPERATION (wave 141B, integrated): the transfer's post-condition verdict is evidenced and, when
    // the brokerage is not READY, routed to its owning manager in-request — never a day/week later.
    try {
      const report = deps.reportOutcome ?? (async (c: any, i: Record<string, unknown>) => (await import("@/lib/kernel/immediate-operations")).reportOperationOutcome(c, i as never))
      await report(svc, { operation: "brokerage_transfer", brokerageId: targetId, ok: !!ref.verdict?.ready, subjectType: "brokerage_transfer_request", subjectId: req.id, actorUserId, evidence: { source_brokerage_id: sourceId, counts: record.counts, effective_at: effectiveAt, readiness: ref.verdict }, error: ref.verdict?.ready ? null : (ref.verdict?.blockers.join("; ") ?? "readiness unknown"), tenantFacing: ref.verdict?.ready ? null : "The adoption completed; the brokerage still has setup to finish before it is fully ready." })
    } catch (e) { record.last_error = `operation report failed: ${(e as Error).message}` }

    const completedAt = nowIso(deps)
    await persist({ status: "completed", completed_at: completedAt })
    await emitTransferEvent(svc, deps, "brokerage_transfer_completed", targetId, req.id, actorUserId, { source_brokerage_id: sourceId, counts: record.counts, effective_at: effectiveAt, ready: ref.verdict?.ready ?? null })
    await notifyHumans(svc, deps, "completed", req, `${ref.source?.name ?? "The workspace"} is now part of ${ref.target?.name ?? "your brokerage"}: ${record.counts.members ?? 0} member(s), ${Object.entries(record.counts).filter(([k]) => !["members", "teams", "grants_retired"].includes(k)).reduce((n, [, v]) => n + v, 0)} record(s) moved; individual billing stopped effective ${effectiveAt}.`, { targetAdmins: true, subject: true })
    if (ref.verdict && !ref.verdict.ready) {
      await notifyHumans(svc, deps, "target_not_ready", req, `The adoption completed but the brokerage is not READY: ${ref.verdict.blockers.join("; ")}.`, { targetAdmins: true })
    }
    return { ok: true, completed: true, alreadyCompleted: false, record, readiness: ref.verdict }
  }, (why) => ({ ok: false, completed: false, stalledAt: null, error: `Transfer evidence could not be recorded (${why}) — nothing moved.`, record }))
}

// ── 5. LIST (for the two settings cards) ──────────────────────────────────────

export async function listBrokerageTransferRequests(svc: any, input: { brokerageId: string; side: "target" | "source"; limit?: number }): Promise<{ ok: boolean; error?: string; requests: TransferRequestRow[] }> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100)
  if (input.side === "target") {
    const { data, error } = await svc.from("brokerage_transfer_requests").select("*").eq("brokerage_id", input.brokerageId).order("created_at", { ascending: false }).limit(limit)
    if (error) return { ok: false, error: error.message, requests: [] }
    return { ok: true, requests: (data ?? []) as TransferRequestRow[] }
  }
  const { data, error } = await svc.from("brokerage_transfer_requests").select("*").eq("source_brokerage_id", input.brokerageId).order("created_at", { ascending: false }).limit(limit)
  if (error) return { ok: false, error: error.message, requests: [] }
  return { ok: true, requests: (data ?? []) as TransferRequestRow[] }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 6. DEPARTING AGENT — OPEN-DEAL MOBILITY, DEAL BY DEAL (wave 158, lane 158A)
// Owner, 2026-12-03 (verbatim): "there are times where the agent can leave with their open deal to their new brokerage and/or
// team." Directive W158-02: optional and case-dependent, never all-or-nothing; computed from RECORDED facts only.
//
// ONE RAIL, THREE PATHS NEVER CONFLATED (classifyAgentMovePath):
//   · team_change           — same brokerage, another team: the deal does not move; only membership changes
//                             (lib/kernel/users.ts assignUserToTeam). Refused here, in words.
//   · sponsored_conversion  — a sponsored seat whose payer stopped paying: custody is decided by lib/kernel/sponsor-conversion.ts
//                             (decideDepartedDealCustodyAction). Refused here, in words.
//   · independent_move      — another, independent brokerage: THIS section, one case per open deal.
//
// THE DECISION (decideOpenDealMobility — PURE): transfer_as_active | split_archived_copy_and_new_active_case |
// retain_at_former_brokerage | held_for_approval. A missing fact is held_for_approval with the sentence that names it — never a
// guess. An attestation or a client authorization counts only when a PERSON recorded it through a session door (method
// "session"); anything a model produced is not one. Signed contract parties and commissions are never rewritten.
//
// MONEY NEVER CROSSES TENANTS (W157 §9 #1 / #12): the former brokerage keeps the ORIGINAL deal row (archived, never deleted) with
// every commission line, referral and trust deposit keyed to it, so its earned money and its settlement graph are untouched; the
// new brokerage gets a NEW case (a new id) with the contract's terms copied as written and no commission, CDA or payout row. Each
// side reads only its own rows; the immutable lineage (old id → new id) lives on the case row (m1201 deal_mobility_cases).
// EXACTLY ONE ACTIVE CONTROLLING DEAL: the old row is archived in the same execution, or the new one is removed again (rollback),
// or the case lands in the named reconcile state with both brokerages and platform staff told.
// MANAGERS (W158-16): deal_coordinator owns every emitted action; finance_manager (unresolved money) and compliance_officer
// (agreements, supervision, client authorization) receive TYPED referrals on the case — never a second writer.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export const AGENT_MOVE_PATHS = ["team_change", "sponsored_conversion", "independent_move"] as const
export type AgentMovePath = (typeof AGENT_MOVE_PATHS)[number]

/** PURE: which of the three paths a move is. A sponsored seat is the conversion door's whatever the destination.
 * @proofSeam scripts/wave158-a-guard.ts calls classifyAgentMovePath directly on fixture inputs; production caller in this file: gatherMobilityFacts, openDealMobilityCase. */
export function classifyAgentMovePath(f: { sourceBrokerageId: string; targetBrokerageId: string; sponsoredSeat: boolean }): AgentMovePath {
  if (f.sponsoredSeat) return "sponsored_conversion"
  if (f.sourceBrokerageId === f.targetBrokerageId) return "team_change"
  return "independent_move"
}

export const DEAL_MOBILITY_DECISIONS = ["transfer_as_active", "split_archived_copy_and_new_active_case", "retain_at_former_brokerage", "held_for_approval"] as const
export type DealMobilityDecisionKind = (typeof DEAL_MOBILITY_DECISIONS)[number]
/** awaiting_destination_compliance (m1202): the executed contract was copied to the destination and its own compliance gate has not
 *  allowed a deal there yet (lib/transactions/transaction-creation-gate.ts) — nothing archived, nothing created. */
export const DEAL_MOBILITY_STATUSES = ["open", "held", "awaiting_destination_compliance", "executed", "retained", "reconcile_required"] as const
export type DealMobilityStatus = (typeof DEAL_MOBILITY_STATUSES)[number]

export interface DealMobilityAttestation {
  side: "former" | "new"
  user_id: string
  brokerage_id: string
  at: string
  /** Only "session" counts — a person signed in and pressed the button. */
  method: string
  /** Set by anything that is not a person's own act (a model draft, an import). Such a record is never an attestation. */
  origin?: string | null
  contract_permits_transfer: "yes" | "no" | "unknown"
  supervision_released: boolean
  obligations_acknowledged: boolean
  statement: string
}
export interface DealMobilityClientAuthorization { recorded_by_user_id: string; at: string; method: string; origin?: string | null; evidence_ref: string }

interface DealMobilityFacts {
  path: AgentMovePath
  dealLive: boolean
  underContract: boolean
  executedClientAgreement: boolean
  destinationSeat: boolean
  /** null = the read was refused (never "0"). */
  unpaidCommissionLines: number | null
  openReferrals: number | null
  heldDeposits: number | null
  openEnvelopes: number | null
  documentsAtSource: number | null
  /** The destination's invitation is still proof: the case's transfer request is open, or (when the case opened on a user invitation)
   *  that invitation is still pending and unexpired, or accepted. false = withdrawn / revoked / expired / unreadable. */
  invitationOpen: boolean
  settlementPartyOnFile: boolean
  formerAttestation: DealMobilityAttestation | null
  newAttestation: DealMobilityAttestation | null
  clientAuthorization: DealMobilityClientAuthorization | null
}

export interface DealMobilityDecision {
  decision: DealMobilityDecisionKind
  /** Plain sentences — what decided it, or exactly which fact is missing. */
  reasons: string[]
  /** THE action owner (one per emitted action). */
  owner: ManagerKey
  referrals: Array<{ to: ManagerKey; why: string }>
}

const personMade = (r: { method?: string; origin?: string | null; user_id?: string; recorded_by_user_id?: string } | null): boolean =>
  !!r && r.method === "session" && !r.origin && !!(r.user_id ?? r.recorded_by_user_id)

/** PURE: the deal-by-deal decision, from recorded facts only. */
function decideOpenDealMobility(f: DealMobilityFacts): DealMobilityDecision {
  const owner: ManagerKey = "deal_coordinator"
  const referrals: DealMobilityDecision["referrals"] = []
  if (f.path === "team_change") return { decision: "retain_at_former_brokerage", owner, referrals, reasons: ["Same brokerage, another team: the deal does not change brokerage — only the team membership changes."] }
  if (f.path === "sponsored_conversion") return { decision: "retain_at_former_brokerage", owner, referrals, reasons: ["A sponsored seat's deals are decided by the sponsored-conversion custody door, not here."] }
  if (!f.dealLive) return { decision: "retain_at_former_brokerage", owner, referrals, reasons: ["The deal is closed, cancelled or archived — it is the former brokerage's record and stays there."] }
  const held: string[] = []
  const unread = ([["commission lines", f.unpaidCommissionLines], ["referrals", f.openReferrals], ["trust deposits", f.heldDeposits], ["e-sign envelopes", f.openEnvelopes], ["deal documents", f.documentsAtSource]] as const).filter(([, n]) => n === null).map(([k]) => k)
  if (unread.length) held.push(`The former brokerage's ${unread.join(", ")} could not be read — nothing moves until they can.`)
  const former = personMade(f.formerAttestation) ? f.formerAttestation : null
  const neu = personMade(f.newAttestation) ? f.newAttestation : null
  if (f.formerAttestation && !former) held.push("The former broker's attestation on file was not made by the broker in person (a model or an import cannot attest) — it does not count.")
  if (f.newAttestation && !neu) held.push("The new broker's attestation on file was not made by the broker in person (a model or an import cannot attest) — it does not count.")
  if (!former) held.push("Missing: the former supervising broker's attestation.")
  else if (former.contract_permits_transfer === "no") {
    referrals.push({ to: "compliance_officer", why: "the client agreement does not permit transfer" })
    return { decision: "retain_at_former_brokerage", owner, referrals, reasons: ["The former broker attests the client agreement does not permit this deal to transfer — it stays with the former brokerage."] }
  } else if (former.contract_permits_transfer !== "yes") held.push("Missing: whether the client agreement permits transfer (the former broker must say yes or no).")
  if (!neu) held.push("Missing: the new supervising broker's attestation.")
  if (f.underContract && former && !former.supervision_released) held.push("Missing: the former broker's release of supervision for a deal under contract.")
  const clientAuth = personMade(f.clientAuthorization) && !!f.clientAuthorization?.evidence_ref?.trim() ? f.clientAuthorization : null
  if ((f.executedClientAgreement || f.underContract) && !clientAuth) {
    held.push("Missing: the client's authorization, with its evidence, for a deal under an executed agreement or contract.")
    referrals.push({ to: "compliance_officer", why: "client authorization required" })
  }
  if (!f.invitationOpen) held.push("Missing: the destination brokerage's invitation (its transfer request or its invitation to join, for this agent) is no longer open — nothing moves without it.")
  if (!f.destinationSeat) held.push("Missing: the agent has no seat in the destination brokerage yet — nothing moves until they do.")
  if ((f.openEnvelopes ?? 0) > 0) held.push(`${f.openEnvelopes} e-sign envelope(s) are still out for signature at the former brokerage — complete or void them there first.`)
  const money = (f.unpaidCommissionLines ?? 0) + (f.openReferrals ?? 0) + (f.heldDeposits ?? 0)
  if (money > 0) {
    referrals.push({ to: "finance_manager", why: `${money} unresolved money obligation(s) stay with the former brokerage` })
    if (!former?.obligations_acknowledged) held.push(`Missing: the former broker's acknowledgement of ${money} unresolved obligation(s) (unpaid commission lines, an open referral or a trust deposit) that stay with the former brokerage.`)
  }
  if (held.length) return { decision: "held_for_approval", owner, referrals, reasons: held }
  const clean = !f.underContract && !f.executedClientAgreement && money === 0 && (f.documentsAtSource ?? 0) === 0
  return clean
    ? { decision: "transfer_as_active", owner, referrals, reasons: ["Both brokers attested, nothing is under contract or executed, and no money or document stays behind: the case moves as active."] }
    : { decision: "split_archived_copy_and_new_active_case", owner, referrals, reasons: ["Both brokers attested and the client authorized: the former brokerage keeps the original deal (archived) with its money and documents; the new brokerage gets a new active case."] }
}
export interface DealMobilityCaseRow {
  id: string
  brokerage_id: string
  source_brokerage_id: string
  target_brokerage_id: string
  subject_user_id: string
  source_transaction_id: string
  source_agent_id: string | null
  target_transaction_id: string | null
  transfer_request_id: string | null
  status: DealMobilityStatus
  decision: DealMobilityDecisionKind
  facts: Record<string, unknown> | null
  attestations: { former?: DealMobilityAttestation; new?: DealMobilityAttestation } | null
  client_authorization: DealMobilityClientAuthorization | null
  reasons: string[] | null
  referrals: DealMobilityDecision["referrals"] | null
  lineage: Record<string, unknown> | null
  notices: Record<string, unknown> | null
  /** m1202: the destination's lineage-stamped copy of the executed contract (offer + documents) its compliance gate judges. */
  staged_evidence?: DealMobilityStagedEvidence | null
  created_by_user_id: string
  created_at: string
  updated_at: string
  executed_at: string | null
}

const MOBILITY_TABLE = "deal_mobility_cases"
const MOBILITY_OPEN: readonly DealMobilityStatus[] = ["open", "held", "awaiting_destination_compliance", "executed", "reconcile_required"]
/** The statuses a decision may still be written over (never executed / retained / reconcile_required). */
const MOBILITY_UNDECIDED: readonly DealMobilityStatus[] = ["open", "held", "awaiting_destination_compliance"]
/** The columns of a deal a new case carries AS WRITTEN (the contract's own terms; never a party id of another tenant, never a commission row). */
const MOBILITY_COPY_COLUMNS = [
  "property_address", "property_city", "property_state", "property_zip", "legal_description", "deal_name", "deal_type", "client_name",
  "status", "stage", "purchase_price", "contract_date", "close_date", "estimated_close_date", "contract_closing_date", "contract_closing_terms",
  "financing_type", "financing_subtype", "loan_amount", "down_payment_amount", "down_payment_percent", "earnest_money",
  "inspection_period_days", "inspection_deadline", "financing_contingency_days", "financing_deadline", "appraisal_contingency_days", "appraisal_deadline",
  "commission_percentage", "listing_offered_commission_percentage", "possession_terms", "escalation_clause", "escalation_cap",
  "closing_cost_contribution", "due_diligence_fee", "tax_proration",
] as const
const UNDER_CONTRACT_STATUSES: ReadonlySet<string> = new Set(["under_contract", "pending", "clear_to_close"])
const TERMINAL_TASK_STATUSES = ["completed", "cancelled", "done"]

/** @proofSeam production never passes these. */
export interface DealMobilityDeps {
  now?: () => Date
  notifyAdmins?: BrokerageTransferDeps["notifyAdmins"]
  notifyStaff?: BrokerageTransferDeps["notifyStaff"]
}

export interface DealMobilityActor { userId: string; /** the SESSION tenant — never a body value */ brokerageId: string }

const MOBILITY_ADMIN_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

async function readMobilityCase(svc: any, id: string): Promise<{ row: DealMobilityCaseRow | null; error: string | null }> {
  if (!UUID_RE.test(String(id ?? ""))) return { row: null, error: null }
  const { data, error } = await svc.from(MOBILITY_TABLE).select("*").eq("id", id).maybeSingle()
  if (error) return { row: null, error: error.message }
  return { row: (data ?? null) as DealMobilityCaseRow | null, error: null }
}

/** A supervising broker of ONE side, judged by the ONE office scope (lib/kernel/resolve-user-office.ts) against the agent's office there. */
async function mobilityBrokerOf(svc: any, actor: DealMobilityActor, brokerageId: string, agentId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (actor.brokerageId !== brokerageId) return { ok: false, error: "That deal belongs to another brokerage." }
  const { data: u, error } = await svc.from("users").select("user_type, brokerage_id, platform_role").eq("id", actor.userId).maybeSingle()
  if (error) return { ok: false, error: `Could not resolve your seat: ${error.message}` }
  const seat = u as { user_type: string | null; brokerage_id: string | null; platform_role: string | null } | null
  if (!seat || seat.brokerage_id !== brokerageId || seat.platform_role) return { ok: false, error: "Only a supervising broker of that brokerage can do this." }
  if (!MOBILITY_ADMIN_TYPES.has(String(seat.user_type ?? ""))) return { ok: false, error: "Only a supervising broker (owner, broker, broker admin or admin) can attest for a brokerage." }
  const { resolveRecordGateScope, resolveRecordOffice, recordInScope } = await import("@/lib/kernel/resolve-user-office")
  const gate = await resolveRecordGateScope(svc, { userId: actor.userId, brokerageId })
  if (!gate.ok) return { ok: false, error: "Your office assignment could not be read — this is held until it can." }
  if (gate.scope.kind === "tenant") return { ok: true }
  const office = await resolveRecordOffice(svc, brokerageId, { agentId })
  if (!office.ok) return { ok: false, error: "The agent's office could not be read — this is held until it can." }
  return recordInScope(gate.scope, { locationId: office.locationId, teamId: office.teamId, ownWork: false }) ? { ok: true } : { ok: false, error: "That agent works out of an office outside your assignment." }
}

/** Every fact the decision reads, re-read from the database on every evaluation (never cached from the opener). */
/** The user_invitations statuses that can be PROOF the destination invited the agent (the live CHECK is accepted | expired | failed |
 *  pending | revoked — revoked, expired and failed are never proof). Pending must also be unexpired; accepted must name its user. */
export const DESTINATION_INVITATION_PROOF_STATUSES = ["pending", "accepted"] as const
type UserInvitationRow = { id: string; brokerage_id: string; email: string | null; status: string; expires_at: string | null; accepted_user_id: string | null }
const UI_COLS = "id, brokerage_id, email, status, expires_at, accepted_user_id"
/** PURE. Is this user_invitations row proof, at `nowMs`? */
function isDestinationInvitationProof(row: Pick<UserInvitationRow, "status" | "expires_at" | "accepted_user_id">, nowMs: number): boolean {
  // one rule per proof status, keyed by the constant's own vocabulary (user_invitations.status — never another table's)
  const rule: Record<(typeof DESTINATION_INVITATION_PROOF_STATUSES)[number], () => boolean> = {
    pending: () => !row.expires_at || Date.parse(row.expires_at) > nowMs,
    accepted: () => !!row.accepted_user_id,
  }
  return Object.prototype.hasOwnProperty.call(rule, row.status) ? rule[row.status as keyof typeof rule]() : false
}
/** The case's recorded user-invitation proof (facts.destination_invitation), when it opened on one. */
function recordedUserInvitation(c: DealMobilityCaseRow): { kind: "user_invitation"; id: string } | null {
  const di = (c.facts as Record<string, any> | null)?.destination_invitation
  return di && di.kind === "user_invitation" && typeof di.id === "string" ? { kind: "user_invitation", id: di.id } : null
}

async function gatherMobilityFacts(svc: any, c: DealMobilityCaseRow, nowMs: number = Date.now()): Promise<{ ok: true; facts: DealMobilityFacts; deal: Record<string, any> | null; targetAgentId: string | null } | { ok: false; error: string }> {
  const src = c.source_brokerage_id
  const { data: deal, error: dErr } = await svc.from("transactions").select("*").eq("id", c.source_transaction_id).eq("brokerage_id", src).maybeSingle()
  if (dErr) return { ok: false, error: `the deal could not be read: ${dErr.message}` }
  const d = (deal ?? null) as Record<string, any> | null
  const { isTransactionLive } = await import("@/lib/enrichment/deal-vocabulary")
  const count = async (q: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<number | null> => { const { data, error } = await q; return error ? null : (data ?? []).length }
  const tx = c.source_transaction_id
  const [lines, referrals, deposits, envelopes, docs, escrow, la, bba, seat, sponsor, invitation] = await Promise.all([
    count(svc.from("commission_distributions").select("id").eq("brokerage_id", src).eq("transaction_id", tx).is("paid_at", null).is("voided_at", null)),
    count(svc.from("referrals").select("id").eq("brokerage_id", src).eq("transaction_id", tx).not("status", "in", "(closed,lost)")),
    count(svc.from("deposits").select("id").eq("brokerage_id", src).eq("transaction_id", tx).not("status", "in", "(disbursed,forfeited,returned)")),
    count(svc.from("signature_requests").select("id").eq("brokerage_id", src).eq("transaction_id", tx).in("request_status", ["pending", "sent", "partially_signed"])),
    count(svc.from("transaction_documents").select("id").eq("brokerage_id", src).eq("transaction_id", tx)),
    count(svc.from("transaction_title_escrow").select("id").eq("brokerage_id", src).eq("transaction_id", tx)),
    d?.listing_id ? count(svc.from("listing_agreements").select("id").eq("brokerage_id", src).eq("listing_id", d.listing_id).not("fully_executed_at", "is", null)) : Promise.resolve(0),
    d?.buyer_contact_id ? count(svc.from("buyer_broker_agreements").select("id").eq("brokerage_id", src).eq("buyer_contact_id", d.buyer_contact_id).not("signed_at", "is", null)) : Promise.resolve(0),
    svc.from("agents").select("id").eq("brokerage_id", c.target_brokerage_id).eq("user_id", c.subject_user_id).limit(1),
    count(svc.from("sponsor_conversion_offers").select("id").eq("brokerage_id", src).eq("subject_user_id", c.subject_user_id).in("status", ["offered", "accepted"])),
    c.transfer_request_id ? count(svc.from("brokerage_transfer_requests").select("id").eq("id", c.transfer_request_id).eq("target_brokerage_id", c.target_brokerage_id).eq("source_brokerage_id", src).eq("subject_user_id", c.subject_user_id).in("status", [...OPEN_TRANSFER_STATUSES]))
      : recordedUserInvitation(c) ? (async () => {
        // the user invitation the case opened on, re-read in the DESTINATION: still proof now? (a refused read is null → not open)
        const { data, error } = await svc.from("user_invitations").select(UI_COLS).eq("id", recordedUserInvitation(c)!.id).eq("brokerage_id", c.target_brokerage_id).maybeSingle()
        return error ? null : data && isDestinationInvitationProof(data as UserInvitationRow, nowMs) ? 1 : 0
      })() : Promise.resolve(0),
  ])
  if (seat.error) return { ok: false, error: `the destination seat could not be read: ${seat.error.message}` }
  if (la === null || bba === null || escrow === null || sponsor === null) return { ok: false, error: "the deal's agreements, settlement party or sponsorship could not be read" }
  const targetAgentId = ((seat.data ?? []) as Array<{ id: string }>)[0]?.id ?? null
  const status = String(d?.status ?? "")
  const facts: DealMobilityFacts = {
    path: classifyAgentMovePath({ sourceBrokerageId: src, targetBrokerageId: c.target_brokerage_id, sponsoredSeat: sponsor > 0 }),
    dealLive: !!d && !d.deleted_at && isTransactionLive({ status: d.status, stage: d.stage }),
    underContract: UNDER_CONTRACT_STATUSES.has(status) || !!d?.contract_date,
    executedClientAgreement: la + bba > 0,
    destinationSeat: !!targetAgentId,
    unpaidCommissionLines: lines, openReferrals: referrals, heldDeposits: deposits, openEnvelopes: envelopes, documentsAtSource: docs,
    invitationOpen: (invitation ?? 0) > 0,
    settlementPartyOnFile: escrow > 0,
    formerAttestation: c.attestations?.former ?? null, newAttestation: c.attestations?.new ?? null, clientAuthorization: c.client_authorization ?? null,
  }
  return { ok: true, facts, deal: d, targetAgentId }
}

async function mobilityLedgered<T extends { ok: boolean; error?: string }>(svc: any, ctx: { brokerageId: string; action: string; actorUserId: string; subjectId: string; key: string; riskClass: "LOW_RISK_WRITE" | "FINANCIAL"; detail: Record<string, unknown> }, run: () => Promise<T>, onReplay: (why: string) => T): Promise<T> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<T>({
    brokerageId: ctx.brokerageId, action: ctx.action, actor: { type: "user", userId: ctx.actorUserId },
    subject: { type: "deal_mobility_case", id: ctx.subjectId, ref: ctx.key }, reasonCode: "HUMAN_REQUESTED", idempotencyKey: ctx.key,
    riskClass: ctx.riskClass, systemSource: "deal_mobility", detail: { ...ctx.detail, action_owner: "deal_coordinator" },
  }, run, {
    // A HOLD is not a failure (lane 158L's loop cap counts failures only): a result that names a `hold` (the destination's gate
    // held, or an adoption was refused to a person) settles SKIPPED with that outcome and the reason; "failed" is kept for what
    // actually broke (a write that errored, a refusal that could not be recorded, an archive that did not take).
    settle: (r) => r.ok ? { status: "executed", outcome: ctx.action.split(".").pop() ?? "done", providerRef: ctx.subjectId, error: null }
      : (r as { hold?: string }).hold ? { status: "skipped", outcome: String((r as { hold?: string }).hold), error: r.error ?? null }
      : { status: "failed", outcome: "refused", error: r.error ?? null },
    replay: (claim) => onReplay(claim.kind === "refused" ? claim.error : claim.kind),
  }, { client: svc })
}

async function mobilityBell(svc: any, userId: string, brokerageId: string, caseId: string, title: string, body: string): Promise<boolean> {
  const { error } = await svc.from("notifications").insert({ user_id: userId, brokerage_id: brokerageId, type: "deal_mobility", title: title.slice(0, 200), body: body.slice(0, 480), entity_type: "deal_mobility_case", entity_id: caseId, priority: "high", channel: "in_app", is_read: false })
  return !error
}
async function mobilityAdmins(svc: any, deps: DealMobilityDeps, brokerageId: string, caseId: string, title: string, body: string): Promise<number> {
  try {
    const notify = deps.notifyAdmins ?? (await import("@/lib/notifications/brokerage-admins")).notifyBrokerageAdmins
    return await notify(svc, brokerageId, { type: "deal_mobility", title, body, entityType: "deal_mobility_case", entityId: caseId, priority: "high" })
  } catch { return 0 }
}

export type DealMobilityResult = { ok: true; case: DealMobilityCaseRow; decision: DealMobilityDecision; /** set when the destination's creation gate refused the move */ creationGate?: { allowed: false; refusals: Array<{ requirement: string; message: string }> } } | { ok: false; error: string }

/** OPEN a case for ONE open deal of the former brokerage. The opener is that brokerage's supervising broker (office-scoped)
 *  or the departing agent themself, from a session in the FORMER brokerage. The destination is verified, never trusted. */
export async function openDealMobilityCase(svc: any, input: { actor: DealMobilityActor; transactionId: string; targetBrokerageId: string; subjectUserId?: string | null }, deps: DealMobilityDeps = {}): Promise<DealMobilityResult> {
  const src = input.actor.brokerageId
  if (!UUID_RE.test(String(input.transactionId ?? "")) || !UUID_RE.test(String(input.targetBrokerageId ?? ""))) return { ok: false, error: "Name the deal and the destination brokerage." }
  const { data: deal, error: dErr } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id, status, stage").eq("id", input.transactionId).eq("brokerage_id", src).maybeSingle()
  if (dErr) return { ok: false, error: `Could not read the deal: ${dErr.message}` }
  if (!deal) return { ok: false, error: "That deal is not one of your brokerage's deals." }
  const d = deal as { id: string; agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null }
  const sideIds = [d.agent_id, d.buyer_agent_id, d.seller_agent_id].filter((x): x is string => !!x)
  const { data: sideRows, error: sErr } = sideIds.length ? await svc.from("agents").select("id, user_id").eq("brokerage_id", src).in("id", sideIds) : { data: [], error: null }
  if (sErr) return { ok: false, error: `Could not read the deal's agents: ${sErr.message}` }
  const sides = (sideRows ?? []) as Array<{ id: string; user_id: string | null }>
  const actorIsAgent = sides.find((a) => a.user_id === input.actor.userId) ?? null
  const subjectUserId = actorIsAgent ? input.actor.userId : String(input.subjectUserId ?? "")
  const subjectAgent = sides.find((a) => !!a.user_id && a.user_id === subjectUserId) ?? null
  if (!subjectAgent) return { ok: false, error: "The departing agent must be an agent on this deal." }
  if (!actorIsAgent) { const b = await mobilityBrokerOf(svc, input.actor, src, subjectAgent.id); if (!b.ok) return b }
  const target = await readBrokerage(svc, input.targetBrokerageId)
  if (target.error) return { ok: false, error: `Could not read the destination brokerage: ${target.error}` }
  if (!target.row || target.row.deleted_at || target.row.status !== "active") return { ok: false, error: "The destination brokerage is not an active account on the platform." }
  const { data: sp, error: spErr } = await svc.from("sponsor_conversion_offers").select("id").eq("brokerage_id", src).eq("subject_user_id", subjectUserId).in("status", ["offered", "accepted"]).limit(1)
  if (spErr) return { ok: false, error: `Could not read the sponsorship: ${spErr.message}` }
  const path = classifyAgentMovePath({ sourceBrokerageId: src, targetBrokerageId: target.row.id, sponsoredSeat: (sp ?? []).length > 0 })
  if (path === "team_change") return { ok: false, error: "That is a team change inside your own brokerage: the deal stays where it is and only the team membership changes (Settings → Teams)." }
  if (path === "sponsored_conversion") return { ok: false, error: "This agent's seat is sponsored and their sponsor stopped paying: their deals are decided on the sponsored-conversion offer, not here." }
  // THE INVITATION: the destination is corroborated by a SERVER-SIDE record, never only by the caller's input — an open transfer
  // request (OPEN_TRANSFER_STATUSES, the module's own list) from THAT destination, for THIS agent, out of THIS brokerage. Without one
  // nothing is recorded and the destination is told nothing.
  const { data: inv, error: invErr } = await svc.from("brokerage_transfer_requests").select("id").eq("target_brokerage_id", target.row.id).eq("source_brokerage_id", src).eq("subject_user_id", subjectUserId).in("status", [...OPEN_TRANSFER_STATUSES]).limit(1)
  if (invErr) return { ok: false, error: `Could not check for the destination's invitation: ${invErr.message}` }
  const invitationId = ((inv ?? []) as Array<{ id: string }>)[0]?.id ?? null
  // PROOF (b) (integrator's ruling, third follow-up): the destination's ordinary USER INVITATION of this person — a user_invitations
  // row in the destination for the departing agent's OWN email on file (read from their users row in THIS tenant, never from the
  // caller's input; trimmed, case-insensitive), pending and unexpired or accepted with its user. Revoked / expired / failed, another
  // brokerage's or another email's invitation is not proof. A refused read refuses (fail closed) and says so.
  let userInvitation: { kind: "user_invitation"; id: string; status: string; read_at: string } | null = null
  if (!invitationId) {
    const { data: who, error: whoErr } = await svc.from("users").select("email").eq("id", subjectUserId).eq("brokerage_id", src).maybeSingle()
    if (whoErr) return { ok: false, error: `Could not read the departing agent's email on file (${whoErr.message}) — the case was not opened and that brokerage was not contacted.` }
    const onFile = String((who as { email?: string | null } | null)?.email ?? "").trim().toLowerCase()
    if (onFile) {
      const { data: invs, error: uiErr } = await svc.from("user_invitations").select(UI_COLS).eq("brokerage_id", target.row.id).ilike("email", `%${onFile}%`).in("status", [...DESTINATION_INVITATION_PROOF_STATUSES])
      if (uiErr) return { ok: false, error: `Could not read the destination's invitations (${uiErr.message}) — nothing was recorded and that brokerage was not contacted.` }
      const nowMs = Date.parse(nowIso(deps))
      // the ilike above only NARROWS (a padded or differently-cased stored email still matches; _ and % are wildcards to it):
      // the exact (trimmed, lower-cased) comparison is made here
      const hit = ((invs ?? []) as UserInvitationRow[]).find((r) => r.brokerage_id === target.row!.id && String(r.email ?? "").trim().toLowerCase() === onFile && isDestinationInvitationProof(r, nowMs))
      if (hit) userInvitation = { kind: "user_invitation", id: hit.id, status: hit.status, read_at: nowIso(deps) }
    }
  }
  if (!invitationId && !userInvitation) return { ok: false, error: `${target.row.name ?? "That brokerage"} has not invited this agent: a deal can only follow an agent to a brokerage that has an open transfer request for them or has invited them to join. Nothing was recorded and that brokerage was not contacted.` }
  const { data: existing, error: exErr } = await svc.from(MOBILITY_TABLE).select("id, status").eq("source_transaction_id", d.id).in("status", [...MOBILITY_OPEN]).limit(1)
  if (exErr) return { ok: false, error: `Could not check for an open case: ${exErr.message}` }
  if ((existing ?? []).length) return { ok: false, error: `This deal already has a ${(existing as Array<{ status: string }>)[0].status} mobility case — one case per deal.` }
  const at = nowIso(deps)
  const targetRow = target.row
  return mobilityLedgered<DealMobilityResult>(svc, {
    brokerageId: src, action: "deal.mobility.open", actorUserId: input.actor.userId, subjectId: d.id, key: `deal_mobility:open:${d.id}:${targetRow.id}:${at}`, riskClass: "LOW_RISK_WRITE",
    detail: { target_brokerage_id: targetRow.id, subject_user_id: subjectUserId, path },
  }, async () => {
    const { data: ins, error: insErr } = await svc.from(MOBILITY_TABLE).insert({
      brokerage_id: src, source_brokerage_id: src, target_brokerage_id: targetRow.id, subject_user_id: subjectUserId,
      source_transaction_id: d.id, source_agent_id: subjectAgent.id, target_transaction_id: null, transfer_request_id: invitationId,
      status: "open", decision: "held_for_approval", facts: userInvitation ? { destination_invitation: userInvitation } : null, attestations: {}, client_authorization: null, reasons: [], referrals: [], lineage: null, notices: null,
      created_by_user_id: input.actor.userId, created_at: at, updated_at: at, executed_at: null,
    }).select("*").single()
    if (insErr || !ins) return { ok: false as const, error: `The case was not recorded: ${insErr?.message ?? "no row"}` }
    const row = ins as DealMobilityCaseRow
    const ev = await evaluateDealMobility(svc, row, { userId: input.actor.userId, brokerageId: src }, deps)
    if (!ev.ok) return ev
    await mobilityBell(svc, subjectUserId, src, row.id, "Deal Coordinator: your open deal and your move", `A case was opened for moving your open deal to ${targetRow.name ?? "your new brokerage"}. ${ev.decision.reasons.join(" ")}`)
    await mobilityAdmins(svc, deps, targetRow.id, row.id, "Deal Coordinator: an arriving agent's open deal", "An agent joining you asked to bring an open deal. Your attestation is needed before anything moves.")
    return ev
  }, (why) => ({ ok: false, error: `This case was already opened (${why}).` }))
}

/** The supervising broker of EITHER side attests (side = the actor's SESSION tenant). Never a model: origin must be empty. */
export async function attestDealMobility(svc: any, input: { actor: DealMobilityActor; caseId: string; contractPermitsTransfer: "yes" | "no" | "unknown"; supervisionReleased?: boolean; obligationsAcknowledged?: boolean; statement: string; origin?: string | null }, deps: DealMobilityDeps = {}): Promise<DealMobilityResult> {
  if (input.origin) return { ok: false, error: "An attestation is the supervising broker's own act — a model's or an import's output cannot attest." }
  const read = await readMobilityCase(svc, input.caseId)
  if (read.error) return { ok: false, error: `Could not read the case: ${read.error}` }
  const c = read.row
  if (!c) return { ok: false, error: "Case not found." }
  if (c.status !== "open" && c.status !== "held") return { ok: false, error: `This case is ${c.status} — it cannot be attested again.` }
  const side: "former" | "new" | null = input.actor.brokerageId === c.source_brokerage_id ? "former" : input.actor.brokerageId === c.target_brokerage_id ? "new" : null
  if (!side) return { ok: false, error: "That case belongs to other brokerages." }
  let agentId = c.source_agent_id
  if (side === "new") {
    const { data: a, error: aErr } = await svc.from("agents").select("id").eq("brokerage_id", c.target_brokerage_id).eq("user_id", c.subject_user_id).limit(1)
    if (aErr) return { ok: false, error: `Could not read the agent's new seat: ${aErr.message}` }
    agentId = ((a ?? []) as Array<{ id: string }>)[0]?.id ?? null
  }
  const b = await mobilityBrokerOf(svc, input.actor, side === "former" ? c.source_brokerage_id : c.target_brokerage_id, agentId)
  if (!b.ok) return b
  const statement = String(input.statement ?? "").trim()
  if (statement.length < 8) return { ok: false, error: "Your attestation needs your own statement (a sentence) — it is recorded as evidence." }
  const permits = (["yes", "no", "unknown"] as const).includes(input.contractPermitsTransfer) ? input.contractPermitsTransfer : "unknown"
  const att: DealMobilityAttestation = { side, user_id: input.actor.userId, brokerage_id: input.actor.brokerageId, at: nowIso(deps), method: "session", origin: null, contract_permits_transfer: side === "former" ? permits : "unknown", supervision_released: side === "former" && input.supervisionReleased === true, obligations_acknowledged: side === "former" && input.obligationsAcknowledged === true, statement: statement.slice(0, 1000) }
  const attestations = { ...(c.attestations ?? {}), [side]: att }
  const { data: up, error: upErr } = await svc.from(MOBILITY_TABLE).update({ attestations, updated_at: att.at }).eq("id", c.id).in("status", ["open", "held"]).select("*")
  if (upErr) return { ok: false, error: `The attestation was not recorded: ${upErr.message}` }
  if ((up ?? []).length !== 1) return { ok: false, error: "The case changed underneath you — nothing recorded." }
  return evaluateDealMobility(svc, (up as DealMobilityCaseRow[])[0], input.actor, deps)
}

/** The client's authorization — recorded by a person (either side's supervising broker, or the agent), WITH its evidence reference. */
export async function recordDealMobilityClientAuthorization(svc: any, input: { actor: DealMobilityActor; caseId: string; evidenceRef: string; origin?: string | null }, deps: DealMobilityDeps = {}): Promise<DealMobilityResult> {
  if (input.origin) return { ok: false, error: "A client's authorization is recorded by a person from the client's own signed or written authorization — a model's output is not one." }
  const evidence = String(input.evidenceRef ?? "").trim()
  if (evidence.length < 3) return { ok: false, error: "Name the evidence — the signed authorization or the client's written instruction (a document id or reference)." }
  const read = await readMobilityCase(svc, input.caseId)
  if (read.error) return { ok: false, error: `Could not read the case: ${read.error}` }
  const c = read.row
  if (!c) return { ok: false, error: "Case not found." }
  if (c.status !== "open" && c.status !== "held") return { ok: false, error: `This case is ${c.status}.` }
  const isSubject = input.actor.userId === c.subject_user_id && (input.actor.brokerageId === c.source_brokerage_id || input.actor.brokerageId === c.target_brokerage_id)
  if (!isSubject) {
    const sideTenant = input.actor.brokerageId === c.source_brokerage_id ? c.source_brokerage_id : input.actor.brokerageId === c.target_brokerage_id ? c.target_brokerage_id : null
    if (!sideTenant) return { ok: false, error: "That case belongs to other brokerages." }
    const b = await mobilityBrokerOf(svc, input.actor, sideTenant, sideTenant === c.source_brokerage_id ? c.source_agent_id : null)
    if (!b.ok) return b
  }
  const auth: DealMobilityClientAuthorization = { recorded_by_user_id: input.actor.userId, at: nowIso(deps), method: "session", origin: null, evidence_ref: evidence.slice(0, 300) }
  const { data: up, error: upErr } = await svc.from(MOBILITY_TABLE).update({ client_authorization: auth, updated_at: auth.at }).eq("id", c.id).in("status", ["open", "held"]).select("*")
  if (upErr) return { ok: false, error: `The authorization was not recorded: ${upErr.message}` }
  if ((up ?? []).length !== 1) return { ok: false, error: "The case changed underneath you — nothing recorded." }
  return evaluateDealMobility(svc, (up as DealMobilityCaseRow[])[0], input.actor, deps)
}

/** Re-read every fact, decide, and — when the decision moves the deal — EXECUTE in the same call (routine, authorized, evidenced).
 *  Also the retry door: a held case is re-evaluated once its missing fact is recorded.
 * @proofSeam scripts/wave158-a-guard.ts calls evaluateDealMobility directly on fixture inputs; production caller in this file: openDealMobilityCase, attestDealMobility, recordDealMobilityClientAuthorization (+1 more). */
export async function evaluateDealMobility(svc: any, c: DealMobilityCaseRow, actor: DealMobilityActor, deps: DealMobilityDeps = {}): Promise<DealMobilityResult> {
  if (actor.brokerageId !== c.source_brokerage_id && actor.brokerageId !== c.target_brokerage_id) return { ok: false, error: "That case belongs to other brokerages." }
  if (c.status === "executed" || c.status === "retained") return { ok: true, case: c, decision: { decision: c.decision, reasons: c.reasons ?? [], owner: "deal_coordinator", referrals: c.referrals ?? [] } }
  if (c.status === "reconcile_required") return { ok: false, error: "This case needs reconciling by support before anything else happens to it." }
  const g = await gatherMobilityFacts(svc, c, Date.parse(nowIso(deps)))
  if (!g.ok) return { ok: false, error: `The case is held: ${g.error}.` }
  const dec = decideOpenDealMobility(g.facts)
  const at = nowIso(deps)
  const factSnapshot = { ...g.facts, formerAttestation: !!g.facts.formerAttestation, newAttestation: !!g.facts.newAttestation, clientAuthorization: !!g.facts.clientAuthorization, at }
  if (dec.decision === "held_for_approval" || dec.decision === "retain_at_former_brokerage") {
    const status: DealMobilityStatus = dec.decision === "held_for_approval" ? (c.staged_evidence?.offer_id ? "awaiting_destination_compliance" : "held") : "retained"
    // A case that ends at the former brokerage WITHDRAWS the destination's staged copy (counted); a case that is only held keeps it.
    let staged_evidence = c.staged_evidence ?? null
    if (status === "retained" && staged_evidence?.offer_id) {
      const w = await withdrawStagedEvidence(svc, c.target_brokerage_id, staged_evidence)
      if (!w.ok) return { ok: false, error: `The case was not retained: the destination's copy of the contract could not be withdrawn (${w.error}).` }
      staged_evidence = { ...staged_evidence, withdrawn_at: at, withdrawn: w.removed }
    }
    // the case's OWN recorded keys survive a re-decided hold: the execution key's hold epoch and the invitation proof it opened on
    const prior = (c.facts ?? {}) as Record<string, unknown>
    const kept = Object.fromEntries((["gate_holds", "destination_invitation"] as const).filter((k) => prior[k] !== undefined).map((k) => [k, prior[k]]))
    const { data: up, error } = await svc.from(MOBILITY_TABLE).update({ status, decision: dec.decision, reasons: dec.reasons, referrals: dec.referrals, facts: { ...factSnapshot, ...kept }, staged_evidence, updated_at: at }).eq("id", c.id).in("status", [...MOBILITY_UNDECIDED]).select("*")
    if (error) return { ok: false, error: `The decision was not recorded: ${error.message}` }
    if ((up ?? []).length !== 1) return { ok: false, error: "The case changed underneath you." }
    return { ok: true, case: (up as DealMobilityCaseRow[])[0], decision: dec }
  }
  return executeDealMobility(svc, c, g, dec, actor, deps)
}

/** The retry door, by id: a party to the case (either side's supervising broker, office-scoped, or the departing agent) asks for the
 *  case to be decided again — e.g. once the destination's compliance review has passed on the carried contract. */
export async function reevaluateDealMobilityCase(svc: any, input: { actor: DealMobilityActor; caseId: string }, deps: DealMobilityDeps = {}): Promise<DealMobilityResult> {
  const read = await readMobilityCase(svc, input.caseId)
  if (read.error) return { ok: false, error: `Could not read the case: ${read.error}` }
  const c = read.row
  if (!c) return { ok: false, error: "Case not found." }
  const sideTenant = input.actor.brokerageId === c.source_brokerage_id ? c.source_brokerage_id : input.actor.brokerageId === c.target_brokerage_id ? c.target_brokerage_id : null
  if (!sideTenant) return { ok: false, error: "That case belongs to other brokerages." }
  if (input.actor.userId !== c.subject_user_id) {
    const b = await mobilityBrokerOf(svc, input.actor, sideTenant, sideTenant === c.source_brokerage_id ? c.source_agent_id : null)
    if (!b.ok) return b
  }
  return evaluateDealMobility(svc, c, input.actor, deps)
}

/** The destination's copy of the executed contract, recorded on the case (m1202). Source ids beside every copied id. */
export interface DealMobilityStagedEvidence {
  /** The destination's offer row (NULL when the former deal has no executed contract to carry — the gate then refuses). */
  offer_id: string | null
  source_offer_id: string | null
  source_brokerage_id: string
  document_ids: string[]
  source_document_ids: string[]
  /** Documents of the former brokerage NOT carried, with why (a brokerage-party agreement is the former brokerage's). */
  not_carried: Array<{ source_document_id: string; classification: string | null; why: string }>
  none_reason?: string | null
  staged_at: string
  staged_by_user_id: string
  withdrawn_at?: string | null
  withdrawn?: { documents: number; offers: number } | null
}

/** A brokerage-party agreement is between the client and the FORMER brokerage: never copied, so the destination can neither show
 *  it as its own nor let it satisfy the destination's checklist. A new agreement is executed with the destination. */
const MOBILITY_UNCARRIED_CLASSIFICATIONS: ReadonlySet<string> = new Set(["listing_agreement", "seller_broker_agreement", "commission_agreement", "agency_disclosure"])

/** Remove the destination's staged copy — documents first, then the offer — COUNTED (a delete that matches nothing also resolves). */
async function withdrawStagedEvidence(svc: any, targetBrokerageId: string, st: Pick<DealMobilityStagedEvidence, "offer_id" | "document_ids">): Promise<{ ok: true; removed: { documents: number; offers: number } } | { ok: false; error: string }> {
  let documents = 0
  if (st.document_ids.length) {
    const { data, error } = await svc.from("documents").delete().eq("brokerage_id", targetBrokerageId).in("id", st.document_ids).is("transaction_id", null).select("id")
    if (error) return { ok: false, error: `the copied documents could not be removed: ${error.message}` }
    documents = (data ?? []).length
    if (documents !== st.document_ids.length) return { ok: false, error: `${st.document_ids.length - documents} copied document(s) matched no row (or are already on a deal)` }
  }
  let offers = 0
  if (st.offer_id) {
    const { data, error } = await svc.from("offers").delete().eq("brokerage_id", targetBrokerageId).eq("id", st.offer_id).is("transaction_id", null).select("id")
    if (error) return { ok: false, error: `the copied offer could not be removed: ${error.message}` }
    offers = (data ?? []).length
    if (offers !== 1) return { ok: false, error: "the copied offer matched no row (or is already on a deal)" }
  }
  return { ok: true, removed: { documents, offers } }
}

/** STAGE THE EVIDENCE the destination's creation gate reads INSIDE its own tenant: the former deal's governing executed offer AS
 *  WRITTEN and the documents filed against its accepted sequence (and its executed addenda), each an immutable, lineage-stamped
 *  copy (`metadata.carried_from` names the source brokerage, record and case). What is NEVER copied: any `*_id` (another tenant's
 *  contact, listing, envelope), the compliance stamp (`compliance_passed_at` / `ready_for_compliance_at` — only the DESTINATION's
 *  compliance review may write those; a copied "passed" would be the mover minting its own approval), and the brokerage-party
 *  agreements above. The former brokerage's originals are only READ. A half-made copy is removed again, counted. */
async function stageMobilityEvidence(svc: any, c: DealMobilityCaseRow, targetAgentId: string, actor: DealMobilityActor, deps: DealMobilityDeps): Promise<{ ok: true; staged: DealMobilityStagedEvidence } | { ok: false; error: string }> {
  const at = nowIso(deps)
  const base: DealMobilityStagedEvidence = { offer_id: null, source_offer_id: null, source_brokerage_id: c.source_brokerage_id, document_ids: [], source_document_ids: [], not_carried: [], none_reason: null, staged_at: at, staged_by_user_id: actor.userId }
  const { governingContractTerms, governingOfferPacket } = await import("@/lib/offers/governing-terms")
  const gov = await governingContractTerms(svc, c.source_brokerage_id, { transactionId: c.source_transaction_id })
  if (!gov.ok) return { ok: false, error: `the former deal's executed contract could not be read (${gov.reason})` }
  const govOfferId = gov.governing.governingVersion?.offerId ?? null
  if (!govOfferId) return { ok: true, staged: { ...base, none_reason: "the former deal has no executed contract on file to carry" } }
  const { data: o, error: oErr } = await svc.from("offers").select("*").eq("id", govOfferId).eq("brokerage_id", c.source_brokerage_id).maybeSingle()
  if (oErr) return { ok: false, error: `the executed offer could not be read: ${oErr.message}` }
  if (!o) return { ok: true, staged: { ...base, none_reason: "the former deal's governing offer is not on file" } }
  const packet = await governingOfferPacket(svc, c.source_brokerage_id, govOfferId)
  const sequence = packet.ok ? packet.packet.sequence : [govOfferId]
  const addenda = packet.ok ? packet.packet.addendumDocumentIds : []
  const srcDocs = new Map<string, Record<string, any>>()
  for (const offerId of sequence) {
    const { data, error } = await svc.from("documents").select("*").eq("brokerage_id", c.source_brokerage_id).filter("metadata->>linked_offer_id", "eq", offerId)
    if (error) return { ok: false, error: `the executed contract's documents could not be read: ${error.message}` }
    for (const d of (data ?? []) as Array<Record<string, any>>) srcDocs.set(String(d.id), d)
  }
  if (addenda.length) {
    const { data, error } = await svc.from("documents").select("*").eq("brokerage_id", c.source_brokerage_id).in("id", addenda)
    if (error) return { ok: false, error: `the executed addenda could not be read: ${error.message}` }
    for (const d of (data ?? []) as Array<Record<string, any>>) srcDocs.set(String(d.id), d)
  }
  const carriedFrom = (sourceId: string) => ({ brokerage_id: c.source_brokerage_id, record_id: sourceId, deal_mobility_case_id: c.id, carried_at: at, carried_by_user_id: actor.userId })
  const asWritten = (row: Record<string, any>, drop: ReadonlySet<string>) => { const out: Record<string, unknown> = {}; for (const [k, v] of Object.entries(row)) if (!k.endsWith("_id") && !drop.has(k)) out[k] = v; return out }
  const offerCopy = { ...asWritten(o as Record<string, any>, new Set(["id", "created_at", "updated_at", "compliance_passed_at", "ready_for_compliance_at"])),
    brokerage_id: c.target_brokerage_id, agent_id: targetAgentId, transaction_id: null, parent_offer_id: null, compliance_passed_at: null, ready_for_compliance_at: null,
    metadata: { ...(((o as any).metadata ?? {}) as Record<string, unknown>), carried_from: { ...carriedFrom(govOfferId), offer_id: govOfferId } }, created_at: at, updated_at: at }
  // The destination tenant is restated AT the write: the copy is built a few lines up, and a reader (and the tenant-scope guard) must
  // see which brokerage this insert lands in without tracing the variable.
  const { data: madeO, error: mOErr } = await svc.from("offers").insert({ ...offerCopy, brokerage_id: c.target_brokerage_id }).select("id")
  if (mOErr || !(madeO ?? []).length) return { ok: false, error: `the executed contract could not be copied to the destination (${mOErr?.message ?? "no row"}) — nothing moved` }
  const stagedOfferId = String((madeO as Array<{ id: string }>)[0].id)
  const staged: DealMobilityStagedEvidence = { ...base, offer_id: stagedOfferId, source_offer_id: govOfferId }
  const rows: Record<string, unknown>[] = []
  for (const d of srcDocs.values()) {
    if (MOBILITY_UNCARRIED_CLASSIFICATIONS.has(String(d.classification ?? ""))) { staged.not_carried.push({ source_document_id: String(d.id), classification: d.classification ?? null, why: "a brokerage-party agreement is the former brokerage's — the destination executes its own" }); continue }
    staged.source_document_ids.push(String(d.id))
    rows.push({ ...asWritten(d, new Set(["id", "created_at", "updated_at"])), brokerage_id: c.target_brokerage_id, transaction_id: null,
      metadata: { ...((d.metadata ?? {}) as Record<string, unknown>), linked_offer_id: stagedOfferId, carried_from: { ...carriedFrom(String(d.id)), document_id: String(d.id) } }, created_at: at, updated_at: at })
  }
  if (rows.length) {
    const { data: madeD, error: mDErr } = await svc.from("documents").insert(rows).select("id")
    staged.document_ids = ((madeD ?? []) as Array<{ id: string }>).map((r) => String(r.id))
    if (mDErr || staged.document_ids.length !== rows.length) {
      const w = await withdrawStagedEvidence(svc, c.target_brokerage_id, staged)
      return { ok: false, error: `the executed contract's documents could not be copied (${mDErr?.message ?? `${staged.document_ids.length} of ${rows.length}`}) — ${w.ok ? "the partial copy was removed again; nothing moved" : `AND the partial copy could not be removed (${w.error}) — support must remove offer ${stagedOfferId}`}` }
    }
  }
  return { ok: true, staged }
}

/** EXECUTE. The destination's deal comes into existence ONLY after the ONE creation gate (lib/transactions/transaction-creation-gate.ts
 *  assertTransactionCreationAllowed) allowed it FOR THE DESTINATION TENANT, judging the destination's own copy of the contract against
 *  the destination's own checklist and compliance review. A refusal creates nothing, archives nothing, and is recorded on the case
 *  with the gate's own words so both brokers see why. */
async function executeDealMobility(svc: any, c: DealMobilityCaseRow, g: { facts: DealMobilityFacts; deal: Record<string, any> | null; targetAgentId: string | null }, dec: DealMobilityDecision, actor: DealMobilityActor, deps: DealMobilityDeps): Promise<DealMobilityResult> {
  const d = g.deal
  const targetAgentId = g.targetAgentId
  if (!d || !targetAgentId) return { ok: false, error: "The deal or the agent's new seat is gone — nothing moved." }
  // (0) THE EVIDENCE the gate reads inside the destination: staged once, before any gate run, and kept across retries.
  let staged = c.staged_evidence ?? null
  let cur = c
  if (!staged) {
    const st = await stageMobilityEvidence(svc, c, targetAgentId, actor, deps)
    if (!st.ok) return { ok: false, error: `The move is held: ${st.error}.` }
    staged = st.staged
    const { data: up, error: upErr } = await svc.from(MOBILITY_TABLE).update({ staged_evidence: staged, updated_at: staged.staged_at }).eq("id", c.id).in("status", [...MOBILITY_UNDECIDED]).select("*")
    if (upErr || (up ?? []).length !== 1) {
      const w = await withdrawStagedEvidence(svc, c.target_brokerage_id, staged)
      return { ok: false, error: `The case changed underneath the move (${upErr?.message ?? "matched no row"}) — ${w.ok ? "the destination's copy was removed again; nothing moved" : `AND the destination's copy could not be removed (${w.error})`}.` }
    }
    cur = (up as DealMobilityCaseRow[])[0]
    if (staged.offer_id) await mobilityAdmins(svc, deps, c.target_brokerage_id, c.id, "Deal Coordinator: review an arriving agent's executed contract", `The executed contract for ${String(d.property_address ?? "an arriving agent's deal")} was copied to your brokerage (${staged.document_ids.length} document(s), each naming where it came from). Your compliance review must pass on it before the deal moves; nothing has been archived at the former brokerage.`)
  }
  const sideOf = (): "buyer" | "seller" | "dual" => { const b = d.buyer_agent_id === c.source_agent_id, s = d.seller_agent_id === c.source_agent_id; return b && s ? "dual" : s ? "seller" : "buyer" }
  const caseRef = cur
  const stagedRef = staged
  type Exec = DealMobilityResult | { ok: false; error: string; hold: "gate_held"; heldCase: DealMobilityCaseRow; refusals: Array<{ requirement: string; message: string }> } | { ok: false; error: string; hold: "adoption_refused" }
  // THE EXECUTION KEY: one claim per case per HOLD EPOCH, never per clock reading. `facts.gate_holds` counts the holds the gate
  // recorded on this case (written only by the held branch below). Between two holds every attempt is the SAME key: a real
  // failure repeated unchanged is re-claimed and lane 158L's cap stops it at the third; a hold advances the epoch, so the next
  // attempt (the facts changed, which is why it is tried) is a fresh claim. Why not ONE key for the case's whole life: the
  // ledger counts attempts cumulatively per key (a re-claimed skip counts too), so a case that waited on the destination's review
  // twice would be stopped for good by its FIRST real failure. Why not updated_at (the earlier key): it made the behavior
  // depend on the clock (a new row per attempt under a real clock, one re-claimed row under a frozen one).
  const holdEpoch = Number((cur.facts as Record<string, unknown> | null)?.gate_holds ?? 0) || 0
  const r = await mobilityLedgered<Exec>(svc, {
    brokerageId: c.source_brokerage_id, action: "deal.mobility.execute", actorUserId: actor.userId, subjectId: c.id, key: `deal_mobility:execute:${c.id}:hold${holdEpoch}`, riskClass: "FINANCIAL",
    detail: { decision: dec.decision, source_transaction_id: c.source_transaction_id, target_brokerage_id: c.target_brokerage_id, staged_offer_id: stagedRef.offer_id, referrals: dec.referrals },
  }, async () => {
    const at = nowIso(deps)
    // RECONCILE / ESCALATE: a named terminal state; both brokerages and platform staff told. Never a silent stall.
    const reconcile = async (why: string, targetTx: string | null, title: string, hold?: "adoption_refused") => {
      const { error: recErr } = await svc.from(MOBILITY_TABLE).update({ status: "reconcile_required", ...(targetTx ? { target_transaction_id: targetTx } : {}), reasons: [`RECONCILE: ${why}.`], updated_at: at }).eq("id", c.id).select("id")
      await mobilityAdmins(svc, deps, c.source_brokerage_id, c.id, `Deal Coordinator: ${title}`, `${why}. Do not work either deal until support reconciles it.`)
      await mobilityAdmins(svc, deps, c.target_brokerage_id, c.id, `Deal Coordinator: ${title}`, `${why}. Do not work either deal until support reconciles it.`)
      try { const staff = deps.notifyStaff ?? (async (client: any, n: any) => (await import("@/lib/notifications/platform-staff")).notifyPlatformStaff(client as never, n)); await staff(svc, { type: "deal_mobility_reconcile", title: "Deal move needs reconciling", body: why, entityType: "deal_mobility_case", entityId: c.id, priority: "high" }) } catch { /* the case row carries the state */ }
      const error = `The move needs reconciling: ${why}.${recErr ? ` The case record could not be marked (${recErr.message}).` : ""} Both brokerages and platform support were told.`
      // An adoption REFUSED to a person (and recorded) is a hold; a reconcile whose record failed, or one after a write broke, is a failure.
      return hold && !recErr ? { ok: false as const, error, hold } : { ok: false as const, error }
    }
    // (0) DID THE DESTINATION'S OWN DOOR ALREADY MAKE THE DEAL? Its compliance review (app/actions/buyer-offer/submit-to-compliance.ts)
    //     creates the transaction from the copy itself, through the same gate. Read the copy (destination tenant, this case's lineage).
    let doorTx: string | null = null
    if (stagedRef.offer_id) {
      const { data: cp, error: cpErr } = await svc.from("offers").select("id, brokerage_id, transaction_id, metadata").eq("id", stagedRef.offer_id).eq("brokerage_id", c.target_brokerage_id).maybeSingle()
      if (cpErr) return { ok: false as const, error: `The destination's copy of the contract could not be read (${cpErr.message}) — nothing moved.` }
      // No copy in the destination → nothing to adopt; the gate below re-reads the offer and refuses in its own words (a missing
      // or another tenant's offer is gate_could_not_run), and the case waits — never an adoption, never an insert.
      if (cp && (cp as any).metadata?.carried_from?.deal_mobility_case_id !== c.id) return reconcile(`offer ${stagedRef.offer_id} does not carry this case's lineage — it is not this case's copy`, null, "a deal move points at the wrong contract", "adoption_refused")
      doorTx = cp && (cp as any).transaction_id ? String((cp as any).transaction_id) : null
    }
    // (1) THE ONE GATE, for the DESTINATION tenant, on the destination's own copy. Its full read runs on EVERY path — the adoption
    //     below included: a deal the destination's door made is adopted only when the gate's only objection is that very deal.
    const { assertTransactionCreationAllowed } = await import("@/lib/transactions/transaction-creation-gate")
    const gate = await assertTransactionCreationAllowed(svc, { brokerageId: c.target_brokerage_id, offerId: stagedRef.offer_id, contactIds: [], agentUserId: c.subject_user_id, dealType: sideOf(), stateCode: (d.property_state as string | null) ?? null, door: "deal mobility" })
    let newId: string
    let adopted = false
    let lo: unknown[] | null = null, ld: unknown[] | null = null, loErr: { message: string } | null = null, ldErr: { message: string } | null = null
    if (doorTx) {
      // (1a) ADOPTION — the deal must be IN THE DESTINATION, made FROM THIS COPY and no other, with the copy's compliance passed.
      const { data: tx, error: txErr } = await svc.from("transactions").select("id, brokerage_id, offer_id, status, deleted_at").eq("id", doorTx).maybeSingle()
      if (txErr) return { ok: false as const, error: `The destination's deal ${doorTx} could not be read (${txErr.message}) — nothing moved.` }
      const t = tx as { id: string; brokerage_id: string; offer_id: string | null; deleted_at: string | null } | null
      if (!t || t.deleted_at) return reconcile(`the copy says it became deal ${doorTx}, which does not exist`, null, "a deal move points at a missing deal", "adoption_refused")
      if (t.brokerage_id !== c.target_brokerage_id) return reconcile(`the copy says it became deal ${doorTx}, which belongs to ANOTHER brokerage — never adopted`, null, "a deal move points at another brokerage's deal", "adoption_refused")
      if (t.offer_id !== stagedRef.offer_id) return reconcile(`destination deal ${doorTx} was made from a different offer (${t.offer_id ?? "none"}), not this case's copy ${stagedRef.offer_id} — never adopted`, null, "a deal move points at a deal from another contract", "adoption_refused")
      const objections = gate.refusals.filter((x) => !(x.requirement === "governing_packet" && x.message.includes(doorTx!)))
      if (objections.length) return reconcile(`destination deal ${doorTx} exists but the destination's creation gate does not stand behind it (${objections.map((x) => x.requirement).join(", ")}: ${objections.map((x) => x.message).join(" ")}) — never adopted`, null, "a destination deal exists without a passed compliance review", "adoption_refused")
      newId = t.id
      adopted = true
      // The copied documents follow the deal the door made (counted; a shortfall is SAID, never undone — the deal is the destination's own).
      const r2 = stagedRef.document_ids.length ? await svc.from("documents").update({ transaction_id: newId, updated_at: at }).eq("brokerage_id", c.target_brokerage_id).in("id", stagedRef.document_ids).is("transaction_id", null).select("id") : { data: [], error: null }
      ld = r2.data; ldErr = r2.error
    } else {
      if (!gate.allowed) {
        const status: DealMobilityStatus = stagedRef.offer_id ? "awaiting_destination_compliance" : "held"
        const facts = { ...(caseRef.facts ?? {}), gate_holds: holdEpoch + 1, creation_gate: { allowed: false, requirements: gate.refusals.map((x) => x.requirement), missing_required: gate.detail.missingRequired, unexecuted: gate.detail.unexecuted.map((u) => ({ document_id: u.documentId, label: u.label, missing_signatures: u.missingSignatures, missing_initials: u.missingInitials, unscanned: u.unscanned })), compliance_state: gate.detail.complianceState, checked_at: gate.detail.checkedAt } }
        const reasons = [...gate.refusals.map((x) => x.message), stagedRef.offer_id ? "Nothing was created in the destination and nothing was archived at the former brokerage: the deal moves once the destination's own compliance gate allows it." : "Nothing was created or archived: without an executed contract the destination's compliance gate cannot allow a deal there."]
        const { data: up, error: upErr } = await svc.from(MOBILITY_TABLE).update({ status, decision: dec.decision, reasons, referrals: dec.referrals, facts, updated_at: at }).eq("id", c.id).in("status", [...MOBILITY_UNDECIDED]).select("*")
        if (upErr || (up ?? []).length !== 1) return { ok: false as const, error: `The destination's compliance gate refused the move (${gate.reason}) and the refusal could not be recorded on the case (${upErr?.message ?? "matched no row"}). Nothing moved.` }
        const told = `The deal at ${String(d.property_address ?? "")} has not moved — the destination's compliance gate refused: ${gate.reason}`
        await mobilityAdmins(svc, deps, c.source_brokerage_id, c.id, "Deal Coordinator: a deal move is waiting on the destination's compliance", told)
        await mobilityAdmins(svc, deps, c.target_brokerage_id, c.id, "Deal Coordinator: an arriving deal is waiting on your compliance review", told)
        return { ok: false as const, error: gate.reason, hold: "gate_held" as const, heldCase: (up as DealMobilityCaseRow[])[0], refusals: gate.refusals }
      }
      // (2) THE NEW ACTIVE CASE in the destination — only now: the contract's terms AS WRITTEN, linked to the destination's own reviewed
      //     offer copy; the departing agent's side re-pointed to their own seat there; every other party id is NOT carried. No
      //     commission, CDA or payout row is created.
      const copy: Record<string, unknown> = {}
      for (const k of MOBILITY_COPY_COLUMNS) if (d[k] !== undefined) copy[k] = d[k]
      const mine = (v: unknown) => (v && v === c.source_agent_id ? targetAgentId : null)
      const newRow = { ...copy, brokerage_id: c.target_brokerage_id, offer_id: stagedRef.offer_id, agent_id: targetAgentId, buyer_agent_id: mine(d.buyer_agent_id), seller_agent_id: mine(d.seller_agent_id), coordinator_id: null, created_at: at, updated_at: at }
      // The destination tenant is restated AT the write (as at the offer copy above): a reader and the tenant-scope guard see
      // which brokerage this deal lands in without tracing `newRow`.
      const { data: ins, error: insErr } = await svc.from("transactions").insert({ ...newRow, brokerage_id: c.target_brokerage_id }).select("id")
      if (insErr || !(ins ?? []).length) return { ok: false as const, error: `The new case could not be created in the destination brokerage: ${insErr?.message ?? "no row"} — nothing moved.` }
      newId = String((ins as Array<{ id: string }>)[0].id)
      // (2b) The destination's offer copy and its documents now belong to the new deal (compare-and-set; counted). The offer's
      //      back-pointer is set through its ONE writer's file (lib/transactions/offer-bridge.ts) — never written from here.
      const { setOfferTransactionPointer } = await import("@/lib/transactions/offer-bridge")
      const r1 = stagedRef.offer_id
        ? await setOfferTransactionPointer(svc, { brokerageId: c.target_brokerage_id, offerId: stagedRef.offer_id, transactionId: newId, at })
        : { data: [] as Array<{ id: string }>, error: { message: "the case holds no contract copy to attach" } }
      lo = r1.data; loErr = r1.error
      const r2 = stagedRef.document_ids.length ? await svc.from("documents").update({ transaction_id: newId, updated_at: at }).eq("brokerage_id", c.target_brokerage_id).in("id", stagedRef.document_ids).is("transaction_id", null).select("id") : { data: [], error: null }
      ld = r2.data; ldErr = r2.error
    }
    const linked = adopted || (!loErr && (lo ?? []).length === 1 && !ldErr && (ld ?? []).length === stagedRef.document_ids.length)
    // (3) THE ORIGINAL IS ARCHIVED (never deleted) — compare-and-set on its status, rows counted. Refused or unmatched → ROLLBACK.
    const { data: arch, error: archErr } = linked ? await svc.from("transactions").update({ status: "archived", updated_at: at }).eq("id", c.source_transaction_id).eq("brokerage_id", c.source_brokerage_id).eq("status", d.status).select("id") : { data: [], error: { message: `the destination's contract copy could not be attached to the new case (${loErr?.message ?? ldErr?.message ?? "matched no row"})` } }
    if (archErr || (arch ?? []).length !== 1) {
      // An ADOPTED deal is the destination's own (its door made it): it is never deleted by the mover — two live deals is the named state.
      if (adopted) return reconcile(`the destination's own deal ${newId} was adopted but the original could not be archived (${archErr?.message ?? "matched no row"})`, newId, "a deal move needs reconciling")
      // ROLLBACK WHOLE, every step counted: detach the copy (it stays staged — the destination's compliance review of it is kept),
      // then remove the new case.
      const { clearOfferTransactionPointer } = await import("@/lib/transactions/offer-bridge")
      const { data: uo, error: uoErr } = stagedRef.offer_id
        ? await clearOfferTransactionPointer(svc, { brokerageId: c.target_brokerage_id, offerId: stagedRef.offer_id, transactionId: newId })
        : { data: [] as Array<{ id: string }>, error: null }
      const { data: ud, error: udErr } = stagedRef.document_ids.length ? await svc.from("documents").update({ transaction_id: null }).eq("brokerage_id", c.target_brokerage_id).eq("transaction_id", newId).select("id") : { data: [], error: null }
      const { data: gone, error: delErr } = await svc.from("transactions").delete().eq("id", newId).eq("brokerage_id", c.target_brokerage_id).select("id")
      const detached = !uoErr && (uo ?? []).length === (lo ?? []).length && !udErr && (ud ?? []).length === (ld ?? []).length
      if (detached && !delErr && (gone ?? []).length === 1) return { ok: false as const, error: `The original deal could not be archived (${archErr?.message ?? "it changed underneath"}) — the new case was removed again and the contract copy detached (${(uo ?? []).length} offer, ${(ud ?? []).length} document(s)); nothing moved.` }
      return reconcile(`the original could not be archived (${archErr?.message ?? "matched no row"}) AND the new case ${newId} could not be removed cleanly (delete: ${delErr?.message ?? `${(gone ?? []).length} row(s)`}; copy detached: ${detached ? "yes" : `no — ${uoErr?.message ?? udErr?.message ?? "counts differ"}`})`, newId, "a deal move needs reconciling")
    }
    // (4) LIVE WORK follows a case that moves AS ACTIVE (transfer_as_active): its open tasks are copied to the new case and the
    //     agent's seat there; a split case starts its own checklists in the destination. Counted; a refusal is SAID, not undone.
    let tasksCopied = 0
    const warnings: string[] = []
    if (dec.decision === "transfer_as_active") {
      const { data: open, error: tErr } = await svc.from("tasks").select("title, description, due_date, priority, status").eq("brokerage_id", c.source_brokerage_id).eq("transaction_id", c.source_transaction_id).not("status", "in", `(${TERMINAL_TASK_STATUSES.join(",")})`)
      if (tErr) warnings.push(`open tasks were not copied (${tErr.message})`)
      else if ((open ?? []).length) {
        // Named apart from the staged DOCUMENT `rows` above (they carry `metadata`; `tasks` has no such column): the schema guard
        // resolves an inserted variable by NAME within the file, so one shared name made it read this insert as naming tasks.metadata.
        const taskCopies = (open as Array<Record<string, unknown>>).map((t) => ({ ...t, brokerage_id: c.target_brokerage_id, transaction_id: newId, assigned_to_agent_id: targetAgentId, source: "deal_mobility", created_at: at, updated_at: at }))
        const { data: made, error: mErr } = await svc.from("tasks").insert(taskCopies).select("id")
        if (mErr) warnings.push(`open tasks were not copied (${mErr.message})`)
        else tasksCopied = (made ?? []).length
      }
    }
    // (5) NOTICES through the existing dispatch, each with its receipt. A settlement party on file is never contacted
    //     automatically (no recorded permission) — a task for a person in the destination says so.
    const notices: Record<string, unknown> = { at }
    notices.agent = await mobilityBell(svc, c.subject_user_id, c.target_brokerage_id, c.id, "Deal Coordinator: your deal moved", `Your deal at ${String(d.property_address ?? "the property")} is now an active case in your new brokerage. The former brokerage keeps its original record${g.facts.unpaidCommissionLines ? " and the commission lines it owes" : ""}.`)
    notices.former_admins = await mobilityAdmins(svc, deps, c.source_brokerage_id, c.id, "Deal Coordinator: a departing agent's deal moved", `The deal at ${String(d.property_address ?? "")} was ${dec.decision === "transfer_as_active" ? "transferred" : "split"}: your original is archived with its money, documents and history; your TC and vendors keep only that archived record.`)
    notices.new_admins = await mobilityAdmins(svc, deps, c.target_brokerage_id, c.id, "Deal Coordinator: an arriving agent's deal is now active", `The deal at ${String(d.property_address ?? "")} is a new active case, created after your compliance gate passed on your copy of the executed contract. Assign a transaction coordinator; no commission, CDA or listing agreement was carried — they come from your own signed terms.`)
    if (g.facts.settlementPartyOnFile) {
      const { data: task, error: taskErr } = await svc.from("tasks").insert({ brokerage_id: c.target_brokerage_id, transaction_id: newId, assigned_to_agent_id: targetAgentId, title: "Tell the title company / closing attorney about the change of brokerage", description: "There is no recorded permission to contact the settlement party automatically. Confirm with them, in writing, which brokerage now represents your client.", priority: "high", status: "pending", source: "deal_mobility", auto_generated: true, created_at: at, updated_at: at }).select("id")
      notices.settlement_party_task = taskErr ? `refused: ${taskErr.message}` : ((task ?? []) as Array<{ id: string }>)[0]?.id ?? null
    }
    if (adopted && ldErr) warnings.push(`the copied documents were not attached to the adopted deal (${ldErr.message})`)
    else if (adopted && (ld ?? []).length !== stagedRef.document_ids.length) warnings.push(`${stagedRef.document_ids.length - (ld ?? []).length} copied document(s) were already attached elsewhere and were left as they are`)
    // ADOPTED: the gate's full read ran and its ONLY objection was this very deal ("already became transaction"); the deal was made
    // by the destination's own compliance door, which ran the same gate when it created it.
    const creationGate = adopted
      ? { allowed: "adopted" as const, adopted_transaction_id: newId, made_by: "destination compliance door (createTransactionFromOffer)", only_objection: gate.refusals.map((x) => x.requirement), compliance_evidence: gate.detail.complianceEvidence, execution_evidence: gate.detail.executionEvidence, required_total: gate.detail.requiredTotal, checked_at: gate.detail.checkedAt }
      : { allowed: true, reason: gate.reason, compliance_evidence: gate.detail.complianceEvidence, execution_evidence: gate.detail.executionEvidence, required_total: gate.detail.requiredTotal, checked_at: gate.detail.checkedAt }
    const lineage = { source_transaction_id: c.source_transaction_id, target_transaction_id: newId, source_brokerage_id: c.source_brokerage_id, target_brokerage_id: c.target_brokerage_id, decision: dec.decision, executed_by_user_id: actor.userId, at, adopted, transfer_request_id: c.transfer_request_id ?? null, tasks_copied: tasksCopied, carried_offer_id: stagedRef.offer_id, source_offer_id: stagedRef.source_offer_id, carried_document_ids: stagedRef.document_ids, source_document_ids: stagedRef.source_document_ids, not_carried: stagedRef.not_carried, creation_gate: creationGate, warnings }
    const { data: done, error: doneErr } = await svc.from(MOBILITY_TABLE).update({ status: "executed", decision: dec.decision, target_transaction_id: newId, lineage, reasons: dec.reasons, referrals: dec.referrals, notices, executed_at: at, updated_at: at }).eq("id", c.id).in("status", [...MOBILITY_UNDECIDED]).select("*")
    if (doneErr || (done ?? []).length !== 1) return { ok: false as const, error: `The deal moved (new case ${newId}) but the case record was not updated: ${doneErr?.message ?? "matched no row"} — support must record the lineage.` }
    return { ok: true as const, case: (done as DealMobilityCaseRow[])[0], decision: dec }
  }, (why) => ({ ok: false, error: `This move was already executed (${why}).` }))
  // A gate refusal is a HELD case, not a failed call: the ledger keeps it as refused (evidence), the caller gets the case and the reasons.
  if (!r.ok && "heldCase" in r) return { ok: true, case: r.heldCase, decision: { ...dec, reasons: r.heldCase.reasons ?? [] }, creationGate: { allowed: false, refusals: r.refusals } }
  return r as DealMobilityResult
}

/** Each side reads ONLY its own cases (session tenant); the case row carries no money. */
export async function listDealMobilityCases(svc: any, input: { brokerageId: string; limit?: number }): Promise<{ ok: boolean; error?: string; cases: DealMobilityCaseRow[] }> {
  const limit = Math.min(Math.max(input.limit ?? 25, 1), 100)
  const [a, b] = await Promise.all([
    svc.from(MOBILITY_TABLE).select("*").eq("source_brokerage_id", input.brokerageId).order("created_at", { ascending: false }).limit(limit),
    svc.from(MOBILITY_TABLE).select("*").eq("target_brokerage_id", input.brokerageId).order("created_at", { ascending: false }).limit(limit),
  ])
  const err = a.error ?? b.error
  if (err) return { ok: false, error: err.message, cases: [] }
  return { ok: true, cases: [...(a.data ?? []), ...(b.data ?? [])] as DealMobilityCaseRow[] }
}

// ── WHAT A CASE CAN BE OPENED ON (wave 159 round QZ, lane TD — settings-users) ─────────────────────────────────────────────
// The card asked the owner to type "Deal ID (from the deal's page)" and "The new brokerage's account ID": two raw ids, and no
// screen anywhere gives a person another brokerage's id. The choices are read here and offered as pickers: the departing agent,
// one of their OPEN deals (TRANSACTION_STATUSES_OPEN — a closed or ended deal stays with this brokerage, QZ12), by address and
// client, and the brokerage they are joining. A destination is listed by proof (a) of openDealMobilityCase above: an OPEN transfer
// request (OPEN_TRANSFER_STATUSES) from that brokerage for this agent out of THIS one — a record this brokerage already reads
// (listBrokerageTransferRequests, side "source"). Proof (b), another brokerage's user invitation of the agent's email, is that
// brokerage's own recruiting record and is NOT listed to this one (a competitor's invitations are not this tenant's to read); the
// opener still accepts it. The kernel re-checks every choice when the case opens. READ ONLY; every read is pinned to the source
// tenant except the destination brokerages' names, read only for the requests above; every refused read refuses in words
// (CLAUDE.md §3 — a refusal is never "no choices").

export interface DealMobilityChoice {
  userId: string
  name: string
  deals: Array<{ id: string; label: string }>
  destinations: Array<{ id: string; name: string }>
}

/** "12 Harbor Way, Port Wren — Jane Buyer"; the deal's name when it has no address; never an id. */
export function dealMobilityDealLabel(d: { property_address?: string | null; property_city?: string | null; client_name?: string | null; deal_name?: string | null }): string {
  const addr = [d.property_address, d.property_city].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ")
  const client = String(d.client_name ?? "").trim()
  const head = addr || String(d.deal_name ?? "").trim() || "A deal with no address on file"
  return client ? `${head} — ${client}` : head
}

export async function listDealMobilityChoices(svc: any, input: { brokerageId: string }): Promise<{ ok: true; choices: DealMobilityChoice[] } | { ok: false; error: string }> {
  const src = input.brokerageId
  if (!UUID_RE.test(String(src ?? ""))) return { ok: false, error: "No brokerage." }
  const { data: agentRows, error: aErr } = await svc.from("agents").select("id, user_id").eq("brokerage_id", src)
  if (aErr) return { ok: false, error: `Your agents could not be read (${aErr.message}).` }
  const agents = ((agentRows ?? []) as Array<{ id: string; user_id: string | null }>).filter((a) => !!a.user_id)
  if (!agents.length) return { ok: true, choices: [] }
  const agentIds = agents.map((a) => a.id)
  // A deal names its agent on any of its three sides — the same three openDealMobilityCase reads.
  const dealCols = "id, agent_id, buyer_agent_id, seller_agent_id, status, property_address, property_city, client_name, deal_name"
  const sides = await Promise.all(["agent_id", "buyer_agent_id", "seller_agent_id"].map((col) =>
    svc.from("transactions").select(dealCols).eq("brokerage_id", src).is("deleted_at", null).in("status", [...TRANSACTION_STATUSES_OPEN]).in(col, agentIds)))
  const dealErr = sides.find((r: any) => r.error)?.error
  if (dealErr) return { ok: false, error: `Your open deals could not be read (${dealErr.message}).` }
  const deals = new Map<string, Record<string, any>>()
  for (const r of sides as Array<{ data: Array<Record<string, any>> | null }>) for (const d of r.data ?? []) deals.set(d.id, d)
  const agentUser = new Map(agents.map((a) => [a.id, a.user_id as string]))
  const dealsByUser = new Map<string, Array<{ id: string; label: string }>>()
  for (const d of deals.values()) {
    for (const aid of new Set([d.agent_id, d.buyer_agent_id, d.seller_agent_id].filter(Boolean) as string[])) {
      const uid = agentUser.get(aid)
      if (!uid) continue
      const list = dealsByUser.get(uid) ?? []
      if (!list.some((x) => x.id === d.id)) list.push({ id: d.id, label: dealMobilityDealLabel(d) })
      dealsByUser.set(uid, list)
    }
  }
  const userIds = [...dealsByUser.keys()]
  if (!userIds.length) return { ok: true, choices: [] }
  const { data: people, error: pErr } = await svc.from("users").select("id, first_name, last_name, email").eq("brokerage_id", src).in("id", userIds)
  if (pErr) return { ok: false, error: `Your agents' names could not be read (${pErr.message}).` }
  const person = new Map(((people ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; email?: string | null }>).map((p) => [p.id, p]))
  // Proof (a) only: an open transfer request from the destination for this agent, out of THIS brokerage.
  const { data: reqs, error: rErr } = await svc.from("brokerage_transfer_requests").select("subject_user_id, target_brokerage_id").eq("source_brokerage_id", src).in("subject_user_id", userIds).in("status", [...OPEN_TRANSFER_STATUSES])
  if (rErr) return { ok: false, error: `Transfer requests for your agents could not be read (${rErr.message}).` }
  const destByUser = new Map<string, Set<string>>()
  const addDest = (uid: string, bid: string | null | undefined) => { if (!bid || bid === src) return; const s = destByUser.get(uid) ?? new Set<string>(); s.add(bid); destByUser.set(uid, s) }
  for (const r of (reqs ?? []) as Array<{ subject_user_id: string; target_brokerage_id: string }>) addDest(r.subject_user_id, r.target_brokerage_id)
  const destIds = [...new Set([...destByUser.values()].flatMap((s) => [...s]))]
  const destName = new Map<string, string>()
  if (destIds.length) {
    const { data: bs, error: bErr } = await svc.from("brokerages").select("id, name, status, deleted_at").in("id", destIds)
    if (bErr) return { ok: false, error: `The brokerages asking for your agents could not be read (${bErr.message}).` }
    // Only an active account is a destination openDealMobilityCase accepts.
    for (const b of (bs ?? []) as Array<{ id: string; name: string | null; status: string | null; deleted_at: string | null }>) if (b.status === "active" && !b.deleted_at) destName.set(b.id, String(b.name ?? "").trim() || "A brokerage on the platform")
  }
  const choices: DealMobilityChoice[] = userIds.map((uid) => {
    const p = person.get(uid)
    const name = [p?.first_name, p?.last_name].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ") || String(p?.email ?? "").trim() || "An agent"
    const destinations = [...(destByUser.get(uid) ?? [])].filter((id) => destName.has(id)).map((id) => ({ id, name: destName.get(id) as string })).sort((a, b) => a.name.localeCompare(b.name))
    return { userId: uid, name, deals: (dealsByUser.get(uid) ?? []).sort((a, b) => a.label.localeCompare(b.label)), destinations }
  }).sort((a, b) => a.name.localeCompare(b.name))
  return { ok: true, choices }
}
