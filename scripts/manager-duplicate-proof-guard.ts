#!/usr/bin/env tsx
/**
 * scripts/manager-duplicate-proof-guard.ts — test:manager-duplicate-proofs (wave 146, lane 146G; owner ruling 15:
 * "Duplicate actions that don't have a provable survivor shouldn't be retired until there is proof they aren't
 * beneficial").
 *
 * THE CENSUS (re-derived every run, never pinned): every name exported as a function by MORE THAN ONE module under
 * app/actions/** ("use server" doors), read from STRIPPED source; importers resolved module-aware across runtime
 * code (named, barrel, dynamic `await import`, `import(...).x`, namespace) — the method of lanes 144I / 145I.
 * THE LEDGER (DUPLICATE_ACTION_LEDGER below): one row per name, the proof of what was done with it.
 *   L1 every CURRENT duplicate name has a row — a new duplicate cannot appear unrecorded;
 *   L2 a name whose row says RETIRED is not a duplicate again (a deleted twin is not back);
 *   L3 every retired TWIN carries the eight steps (file/function → intended behaviour → candidate survivor → proof the
 *      survivor covers it → callers migrated → unique behaviour preserved → retired with a tombstone → guards re-run),
 *      no longer exports the name, and leaves a TOMBSTONE COMMENT (not a string) naming `survivor file:line` where that
 *      file exports the name on exactly that line (LAW 1's tombstone-survivor rule, derived);
 *   L4 every KEPT row names its class and its dependency; a `both_wired` row must still have ≥ 2 wired sides, so a side
 *      that lost its importers is re-triaged instead of sitting here mislabelled;
 *   L5 a kept name that stopped being a duplicate is printed BURNED (the row is stale — remove it), never failed:
 *      the rule is "every duplicate has a proof", not "these 36 names exist" (no waypoint pin).
 * POSITIVE CONTROLS: an unrecorded synthetic name is caught (L1); a twin that still exports is caught (L3); a tombstone
 * naming the wrong line is caught; a tombstone inside a string literal is not accepted as a tombstone.
 * BLIND SPOTS (published): name-level, app/actions only (a duplicate under lib/** or with a different name is not
 * seen); an action reached only through a string-keyed registry ("send-message": sendMessage) reads as unimported —
 * those are classed self_used by hand; importers counted from runtime code only (scripts excluded) for L4.
 */
import { readFileSync, existsSync } from "node:fs"
import { join, dirname, resolve, relative } from "node:path"
import { stripComments } from "./strip-comments"
import { walkTs, runtimeFiles } from "./runtime-roots"

let pass = 0, fail = 0
const fails: string[] = []
const check = (name: string, cond: unknown, detail?: string) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) } else { fail++; fails.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
const ROOT = process.cwd()

// ── THE LEDGER ──────────────────────────────────────────────────────────────────────────────────
type KeptClass = "both_wired" | "homonym" | "self_used" | "lane_domain" | "money_legal" | "owner_decision"
interface RetiredTwin {
  /** The deleted twin's module. */
  twin: string
  /** `file:line` of the survivor's export — the tombstone names exactly this. */
  survivor: string
  /** The survivor's FUNCTION name when it is not the retired name (wave 155: a duplicate that retires onto a differently named door
   *  — a text scan, a route handler — is still a retirement with proof). The export on the survivor line must be THIS name. */
  survivorName?: string
  steps: { file_function: string; intended_behaviour: string; candidate_survivor: string; survivor_covers: string; callers_migrated: string; unique_behaviour: string; retired_with_tombstone: string; guards_rerun: string }
}
interface LedgerRow {
  verdict: "kept" | "retired"
  /** kept: why it stays. */
  class?: KeptClass
  dependency?: string
  /** The candidate survivor if one exists, else null. */
  survivor?: string | null
  retiredTwins?: RetiredTwin[]
}

const RERUN = "test:manager-duplicate-proofs, test:no-orphan-actions, test:use-server-exports, test:sessionless-use-server-census and every proof naming the touched file, run one at a time (lane 146G notes)"
/** @proofSeam the census is held to this ledger; lane 146G's notes carry the same rows as a table. */
export const DUPLICATE_ACTION_LEDGER: Readonly<Record<string, LedgerRow>> = {
  // RETIRED (wave 157, lane 157O.3 — owner D25 "merge-before-retire" answered the 144I owner decision: notes still sync, on the
  // canonical writer). The communications.ts namesake's CRM mirror was merged onto lib/crm/sync.ts syncContactNoteToCRM, called by
  // the survivor, BEFORE the twin was deleted; scripts/wave157-o3-guard.ts W157-39 drives it.
  addContactNote: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/communications.ts", survivor: "app/actions/contacts.ts:654",
    steps: {
      file_function: "app/actions/communications.ts:391 addContactNote({ contactId, note, category }) (wave-157 base 968ce599)",
      intended_behaviour: "pin a note to a contact and mirror it to the external CRM (GoHighLevel)",
      candidate_survivor: "app/actions/contacts.ts:654 addContactNote — the canonical contact_notes writer the CRM note box (app/crm/page.tsx) and the voice assistant call",
      survivor_covers: "the same contact_notes row (with author_user_id and is_private the twin never wrote), the contact proven in the session tenant, and the CRM mirror through lib/crm/sync.ts syncContactNoteToCRM on the tenant's own GHL credential with one receipt per note",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate; the survivor's two callers now carry the mirror",
      unique_behaviour: "MERGED FIRST: the GHL mirror (syncContactToGHL + addGHLContactNote), the contact-in-tenant proof, the external ids returned. NOT merged: the PLATFORM env credential (a tenant's notes went to the product's own GHL location — now the tenant's own connection only), mirroring a private note, and the unused `category` (no column)",
      retired_with_tombstone: "communications.ts — tombstone names app/actions/contacts.ts:654",
      guards_rerun: RERUN + " — wave 157 lane 157O.3: scripts/wave157-o3-guard.ts W157-39 (the survivor's mirror driven, its disappearance caught)",
    } }] },
  // RETIRED (wave 159 round QZ, integration after lane YN; OI-P7-3 "one approver list at every door"). Was: kept, lane_domain —
  // "both wired — listing-media.ts (listing social panel) and social-media-automation.ts (command center, social dashboard)".
  approveSocialPost: { verdict: "retired", retiredTwins: [{
    // FIXTURE MOVED (wave 160 lane LV-COMMS): the survivor's export line 415 → 416 (the fail-closed compliance refusal above it).
    twin: "app/actions/listing-media.ts", survivor: "app/actions/social-media-automation.ts:416",
    steps: {
      file_function: "app/actions/listing-media.ts approveSocialPost(postId) — the listing media panel's Approve on a social post",
      intended_behaviour: "a person approves a pending social post so it can be scheduled and published",
      candidate_survivor: "app/actions/social-media-automation.ts:416 approveSocialPost — the social dashboard's, Command Center's and Campaign Center's approve door",
      survivor_covers: "machine refusal, session tenant, the approver authority (requirePublishApprover, contract C5), the pending-only write counted to one row, scheduling of a draft, the author's notification, and the action ledger",
      callers_migrated: "one caller: app/dashboard/listings/[id]/media/components/social-panel.tsx now imports approveSocialPost from social-media-automation; same { success, error } result",
      unique_behaviour: "none — the twin's machine refusal and tenant gate are already on the survivor; its receipt action listing.social_post.approve is replaced by the survivor's ledgered decision. NOT kept on purpose: its any-seat admission and its write by id alone",
      retired_with_tombstone: "listing-media.ts — tombstone names app/actions/social-media-automation.ts:416",
      guards_rerun: RERUN + " — scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule for this twin too",
    } }] },
  // checkCompliance — RECORDED AS RETIRED (wave 155 convergence). Lane 155R29 removed the row once the name stopped being a duplicate
  // and left this history in a comment; the wave-146 governance canary reads VERDICTS from this ledger's data, never from comments,
  // so a retirement with proof is recorded as one. Only link-to-video.ts checkCompliance (the video-script review) exports the name now.
  checkCompliance: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/ai-content-generation.tsx", survivor: "app/actions/compliance-monitoring.ts:141", survivorName: "scanContentCompliance",
    steps: {
      file_function: "app/actions/ai-content-generation.tsx:2021 checkCompliance({ contentId, content, contentType }) (wave-155 base 6e562189)",
      intended_behaviour: "scan a piece of generated content for fair-housing language and record the verdict on the content row",
      candidate_survivor: "app/actions/compliance-monitoring.ts:141 scanContentCompliance — the scanner the product calls (app/components/compliance/FairHousingScanner.tsx:31)",
      survivor_covers: "the same fair-housing scan, run on the content the caller is entitled to and recorded through the compliance monitor",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "NOT merged, on purpose: the twin set compliance_approved from CALLER-SUPPLIED text rather than the stored content, on an RLS-only client with its result unread — a verdict a caller could clear by sending clean text",
      retired_with_tombstone: "ai-content-generation.tsx — tombstone names app/actions/compliance-monitoring.ts:141",
      guards_rerun: RERUN + " — wave 155 lane 155R29: scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule",
    } }] },
  checkInAttendee: { verdict: "retired", retiredTwins: [{
    // PIN MOVED 2026-12-26 (integrator): :661 → :662. Lane YB's 962687800 added one line above checkInAttendee in seller-open-house.ts; the function and the tombstone that names it are unchanged.
    twin: "app/actions/open-house-automation.ts", survivor: "app/actions/seller-open-house.ts:662",
    steps: {
      file_function: "app/actions/open-house-automation.ts:1651 checkInAttendee (wave-146 base bf67aa63)",
      intended_behaviour: "record an open-house attendee check-in against the event's brokerage",
      candidate_survivor: "app/actions/seller-open-house.ts:662 checkInAttendee — the kiosk check-in the event-day tab calls",
      survivor_covers: "same open_house_attendees insert with the event-derived brokerage and the (event, email) dedupe, plus: refuses a completed / cancelled event, REQUIRES TCPA consent, records it on contact_consent_events, emits OPEN_HOUSE_ATTENDEE_CAPTURED",
      callers_migrated: "the twin had 0 importers (named / dynamic / namespace / barrel, runtime and scripts) and no string-keyed mention — nothing to migrate",
      unique_behaviour: "two behaviours only, both deliberately NOT merged: tcpa_consent defaulted to TRUE when optInFollowUp was omitted (consent without an affirmative act — the survivor refuses it) and an interest level stamped at sign-in (the survivor leaves it NULL by design; the follow-up path scores interest). mapInterestLevelText stays (recordVisitor uses it)",
      retired_with_tombstone: "open-house-automation.ts DIGITAL CHECK-IN block — tombstone names app/actions/seller-open-house.ts:662",
      guards_rerun: RERUN,
    } }] },
  completeMilestone: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/transactions.ts", survivor: "lib/transactions/milestone-service.ts:334",
    steps: {
      file_function: "app/actions/transactions.ts completeMilestone(milestoneId, completedBy?, notes?) (wave-155 base 6e562189, :181) → TransactionService.completeMilestone",
      intended_behaviour: "mark one deal milestone completed (status, completed_at, completed_by, notes) and log it on the deal's timeline",
      candidate_survivor: "lib/transactions/milestone-service.ts:334 completeMilestone — what the deal page reaches through app/actions/transaction-milestones.ts:48 completeMilestoneAction (← transaction-detail-client.tsx:830)",
      survivor_covers: "the same completion, pinned to brokerage + deal (the twin keyed a bare milestone id), with the deadline mirror, the lifecycle row and the portal fan-out the twin never had",
      callers_migrated: "the twin had 0 importers (named / dynamic / namespace / barrel, runtime and scripts) — nothing to migrate; the kept-row reason (converging three doors is a deal-domain change) does not apply to retiring an UNWIRED twin",
      unique_behaviour: "the optional completion note — MERGED onto the survivor first (CompleteMilestoneParams.notes + completeMilestoneAction notes). NOT merged: a body-supplied completedBy (an attestation; the survivor stamps the session user)",
      retired_with_tombstone: "app/actions/transactions.ts LANE 155R28 block — tombstone names lib/transactions/milestone-service.ts:334 (copilot.ts's twin is lane 155R29's decision)",
      guards_rerun: RERUN,
    } }] },
  completeTask: { verdict: "kept", class: "homonym", survivor: null, dependency: "journey-tasks.ts:79 completes a CONTACT PORTAL journey task (client_portal_activity + client_documents; 0 importers — its caller is the portal journey, lane 146C's app/portal/**); tasks.ts:364 completes a staff task row (tasks; 1 importer). Different tables, different audiences." },
  // connectSocialAccount — RECORDED AS RETIRED (wave 155 convergence; see checkCompliance above for why a comment was not enough).
  // BOTH twins are gone; no module exports the name now. The survivor is a route handler, so it is named by survivorName.
  connectSocialAccount: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/social-media-automation.ts", survivor: "app/api/social/oauth/[platform]/route.ts:122", survivorName: "GET",
    steps: {
      file_function: "app/actions/social-media-automation.ts:114 connectSocialAccount(params) (wave-155 base 6e562189)",
      intended_behaviour: "store a connected social account (platform, tokens, owner) so the tenant can publish to it",
      candidate_survivor: "app/api/social/oauth/[platform]/route.ts:122 GET — the OAuth callback the profile page starts (app/dashboard/profile/profile-settings-client.tsx:234)",
      survivor_covers: "the provider's own authorization exchange, encrypted token columns, the tenant from the connecting user, the granted scope",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "MERGED onto the survivor at convergence: the twin stamped agent_id, which the survivor did not and two readers filter on (the callback now resolves the connecting user's agents row in the same tenant). NOT merged: storing a caller-PASTED access token",
      retired_with_tombstone: "social-media-automation.ts — tombstone names app/api/social/oauth/[platform]/route.ts:122",
      guards_rerun: RERUN + " — wave 155 lane 155R29 guard §A (no call site, tombstone) and §C (the callback stamps agent_id, with controls)",
    } }, {
    twin: "app/actions/social-publishing.ts", survivor: "app/api/social/oauth/[platform]/route.ts:122", survivorName: "GET",
    steps: {
      file_function: "app/actions/social-publishing.ts:152 connectSocialAccount(params) (wave-155 base 6e562189)",
      intended_behaviour: "upsert a connected social account from tokens handed to it by the caller",
      candidate_survivor: "app/api/social/oauth/[platform]/route.ts:122 GET — the same OAuth callback (profile-settings-client.tsx:234)",
      survivor_covers: "the same row on the live unique (brokerage_id, platform, account_id), written from the provider's exchange instead of the request body",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "none preserved, on purpose: its only difference was accepting an access token from the caller, which is the defect",
      retired_with_tombstone: "social-publishing.ts — tombstone names app/api/social/oauth/[platform]/route.ts:122",
      guards_rerun: RERUN + " — wave 155 lane 155R29 guard §A holds the no-call-site + tombstone rule for both twins",
    } }] },
  createOpenHouseEvent: { verdict: "kept", class: "both_wired", survivor: null, dependency: "open-house-automation.ts:1090 (acquisition open-house card) and seller-open-house.ts:589 (seller listing marketing tab) — two surfaces; consolidation is a product decision (listing_concierge)." },
  deleteSocialPost: { verdict: "kept", class: "both_wired", survivor: null, dependency: "two implementations, both wired: listing-media.ts:433 (listing media page; hard delete with receipt) and social-media-automation.ts:1308 (social dashboard; cancels, keeps publish logs). The third, social-publishing.ts, had no importer and was retired onto social-media-automation.ts (wave 155, lane 155R29 — its per-user rule merged first; tombstone in that file)." },
  disconnectProvider: { verdict: "kept", class: "both_wired", survivor: null, dependency: "accounting-sync.ts:89 and connections/connection-center.ts:397 are both imported by the accounting provider card (and the connection center); accounting books are Finance's (consequential) — converge with finance_manager, not here." },
  disconnectSocialAccount: { verdict: "retired", retiredTwins: [{
    // FIXTURE MOVED (wave 160 lane LV-COMMS): the survivors' export lines moved (a compliance-check refusal and the supervision helpers above them).
    twin: "app/actions/social-media-automation.ts", survivor: "app/actions/social-publishing.ts:258",
    steps: {
      file_function: "app/actions/social-media-automation.ts:217 disconnectSocialAccount(accountId) (wave-155 base 6e562189)",
      intended_behaviour: "deactivate one connected social account (is_active = false)",
      candidate_survivor: "app/actions/social-publishing.ts:258 disconnectSocialAccount — the profile page's disconnect (profile-settings-client.tsx:13 import, :245 call)",
      survivor_covers: "session gate (resolveCaller), the caller's own account only, a receipt (social.account.disconnect), and now the tenant pin and a counted update",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "MERGED first: the uuid check; the survivor also gained the tenant pin and the counted update (a zero-row disconnect throws) — the twin reported success on zero rows",
      retired_with_tombstone: "social-media-automation.ts — tombstone names app/actions/social-publishing.ts:258",
      guards_rerun: RERUN + " — wave 155 lane 155R29: its own guard scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule",
    } }] },
  executeAITool: { verdict: "kept", class: "self_used", survivor: "app/actions/ai-tools-hub.ts:96", dependency: "workflows.ts:32 is called by executeWorkflow in its own file (:975); the workflow runner must move to the hub's tenanted-spend door first (campaign_orchestrator)." },
  executeWorkflow: { verdict: "kept", class: "both_wired", survivor: null, dependency: "multi-persona.ts:584 (admin automations) and workflows.ts:973 (content studio) — both wired surfaces." },
  generateBlogPost: { verdict: "kept", class: "self_used", survivor: "app/actions/blog.ts:69", dependency: "ai-content-generation.tsx:1434 is called by bulkGenerateContent in its own file (:2766); bulk generation must call blog.ts's writer first (blog-writer-merge rail)." },
  generateVideoScript: { verdict: "kept", class: "both_wired", survivor: null, dependency: "three wired doors: link-to-video.ts:87 (content studio), video/generate-script.ts:143 (video create), video-generation.ts:1260 (agent superpowers, video assistant)." },
  getClosingChecklist: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/transactions.ts", survivor: "app/actions/ai-closing-workflow.ts:233",
    steps: {
      file_function: "app/actions/transactions.ts getClosingChecklist(transactionId) (wave-155 base 6e562189, :211) → TransactionService.getClosingChecklist",
      intended_behaviour: "read a deal's closing_checklist_items in sequence order",
      candidate_survivor: "app/actions/ai-closing-workflow.ts:233 getClosingChecklist — imported by app/crm/components/closing-workflow-tab.tsx:25 and called at :167",
      survivor_covers: "the same table and order, behind the closing workflow's own gate; the twin was a bare id read on the caller's client with no tenant check",
      callers_migrated: "the twin had 0 importers (named / dynamic / namespace / barrel, runtime and scripts) — nothing to migrate",
      unique_behaviour: "none — a read with no extra field, filter or side effect; the kept-row reason (a consequential domain) concerns writes, and this twin wrote nothing",
      retired_with_tombstone: "app/actions/transactions.ts LANE 155R28 block — tombstone names app/actions/ai-closing-workflow.ts:233",
      guards_rerun: RERUN,
    } }] },
  getContactDocuments: { verdict: "kept", class: "homonym", survivor: null, dependency: "both unwired; they read DIFFERENT tables (documents.ts says so beside its copy) — no survivor covers both; routing, not retirement." },
  getContentCalendar: { verdict: "kept", class: "homonym", survivor: null, dependency: "ai-content-generation.tsx:2217 is the only reader of content_calendar (written by generateContentPlan in the same file); content-studio.ts:283 reads content_ideas. Retiring the first would leave content_calendar readerless (orphan doctrine: wire the reader)." },
  getDocumentFolders: { verdict: "kept", class: "homonym", survivor: null, dependency: "documents.ts:1375 counts virtual category folders over a contact's client_documents; dotloop-integration.ts:1036 lists document_folders rows for the tenant. Different questions." },
  getNeighborhoodData: { verdict: "kept", class: "self_used", survivor: null, dependency: "ai-content-generation.tsx:2871 is called by enhancedGenerateListingDescription (:3082); listing-landing.ts:260 serves the public listing page." },
  getShowingRequests: { verdict: "kept", class: "both_wired", survivor: null, dependency: "seller-showings.ts:335 (listing showings page) and smart-insights.ts:750 (portal showings manager) — seller vs buyer audiences." },
  getSocialAccounts: { verdict: "kept", class: "both_wired", survivor: null, dependency: "listing-media.ts:290 (listing media page) and social-publishing.ts:114 (profile page); social-publishing is lane 146E's domain." },
  getSocialPosts: { verdict: "kept", class: "lane_domain", survivor: null, dependency: "listing-media.ts:280 is wired; social-publishing.ts:225 is not — lane 146E's domain." },
  getVendorRecommendations: { verdict: "kept", class: "homonym", survivor: null, dependency: "ai-vendor-management.ts:102 is a per-JOB AI matcher (unwired; the partners panel note records why it was unhooked); marketing-package-automation.ts:319 is a transaction's bench read (wired). Different functions; the matcher's caller is the vendor booking flow." },
  getVideoProjects: { verdict: "kept", class: "homonym", survivor: null, dependency: "three distinct reads remain: listing-media.ts:233 (one listing's projects; 2 importers), podcast-generation.ts:909 (finished videos for the snippet / podcast wizards; 2 importers), video/create-video-project.ts:490 (the tenant's projects, optional agent; survivor of the retired listing-video twin).",
    retiredTwins: [{
      twin: "app/actions/listing-video.ts", survivor: "app/actions/video/create-video-project.ts:490",
      steps: {
        file_function: "app/actions/listing-video.ts:413 getVideoProjects(agentId) (wave-146 base bf67aa63)",
        intended_behaviour: "list an agent's ai_video_projects, newest first",
        candidate_survivor: "app/actions/video/create-video-project.ts:490 getVideoProjects(_brokerageId, agentId)",
        survivor_covers: "the same read of ai_video_projects with the same agent filter and order, plus requireCaller, the SESSION brokerage predicate and a 50-row bound",
        callers_migrated: "the twin had 0 importers and no string-keyed runtime mention (scripts/video-repurpose-wiring-simulator.ts pins the SURVIVOR's export) — nothing to migrate",
        unique_behaviour: "none worth keeping: no session gate, no tenant predicate (a caller-supplied agent id), unbounded result",
        retired_with_tombstone: "listing-video.ts GET VIDEO PROJECTS block — tombstone names app/actions/video/create-video-project.ts:490",
        guards_rerun: RERUN,
      } }] },
  getVideoQueue: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/video-generation.ts", survivor: "app/actions/link-to-video.ts:514",
    steps: {
      file_function: "app/actions/video-generation.ts:631 getVideoQueue(_agentId) (wave-146 base bf67aa63)",
      intended_behaviour: "read the caller's video generation queue",
      candidate_survivor: "app/actions/link-to-video.ts:514 getVideoQueue — the content studio's queue reader",
      survivor_covers: "session-gated, tenant-scoped read of video_generation_queue (brokerage + its teams) with the project's rendered file embedded",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "none: after its auth gate it always returned [] (its own note: the queue has no agent_id column)",
      retired_with_tombstone: "video-generation.ts — tombstone names app/actions/link-to-video.ts:514",
      guards_rerun: RERUN,
    } }] },
  getVideoTemplates: { verdict: "kept", class: "both_wired", survivor: null, dependency: "listing-media.ts:243 (listing media page) and video-generation.ts:447 (video templates page)." },
  markAllRead: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/notification-actions.ts", survivor: "app/actions/notifications.ts:115",
    steps: {
      file_function: "app/actions/notification-actions.ts:17 markAllRead (+ :6 markOneRead) at wave-155 base 76fa3d53",
      intended_behaviour: "mark the signed-in seat's own notifications read from the /notifications page",
      candidate_survivor: "app/actions/notifications.ts:115 markAllRead (and :84 markNotificationRead) — the notification bell's doors",
      survivor_covers: "same notifications update on the seat's own rows, plus: the act-as write seam (resolveWriteContext — a read_only impersonation grant is refused) and a zero-row single mark is a refusal, not a success",
      callers_migrated: "app/notifications/page.tsx — the twin's only importer — now calls the survivors (inline form actions); no script or string-keyed mention",
      unique_behaviour: "none worth keeping: the twin threw on Unauthorized (the survivor returns a refusal) and filtered is_read=false on the single mark (the survivor counts the row instead). Its kernel helpers lib/kernel/notification-center.ts markNotificationRead / markAllNotificationsRead lost their only caller and are retired with tombstones",
      retired_with_tombstone: "the emptied file app/actions/notification-actions.ts is DELETED (an action file imported by nothing is an orphan); its tombstone lives on the survivor app/actions/notifications.ts and names the deleted path (lane 155R20 + integrator, wave 155)",
      guards_rerun: RERUN,
    } }] },
  recordSellerResponse: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/buyer-offer/track-offer-lifecycle.ts", survivor: "app/actions/buyer-offer/record-seller-response.ts:122",
    steps: {
      file_function: "app/actions/buyer-offer/track-offer-lifecycle.ts:401 recordSellerResponse(offerId, response) (wave-155 base 6e562189)",
      intended_behaviour: "record the seller's ACCEPTED / REJECTED / COUNTERED answer on a pending offer as its lifecycle activity",
      candidate_survivor: "app/actions/buyer-offer/record-seller-response.ts:122 recordSellerResponse — the offer surface's (offer-agent-actions.tsx:31 import, :100 call; seller-offers.ts:190)",
      survivor_covers: "session caller, the offer's tenant, the buyer-signature attestation and the one compliance gate before any acceptance, the same buyer.offer.<response> event",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "none worth keeping: its 'difference' was the missing gate — it filed buyer.offer.accepted from PENDING past compliance-gate.ts and past the signature attestation, and getOfferLifecycleState (convert-to-transaction's gate) reads that row",
      retired_with_tombstone: "track-offer-lifecycle.ts — tombstone names app/actions/buyer-offer/record-seller-response.ts:122",
      guards_rerun: RERUN + " — wave 155 lane 155R29: its own guard scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule" + "; test:offer-gate-enforcement (its writer list restated to the rule)",
    } }] },
  requestShowing: { verdict: "kept", class: "both_wired", survivor: null, dependency: "showings.ts:20 (7 importers incl. portal client-action dispatch and voice) and smart-insights.ts:714 (3 portal / CRM importers)." },
  saveProperty: { verdict: "kept", class: "both_wired", survivor: null, dependency: "idx-search.ts:217 (property search / detail pages) and smart-insights.ts:843 (portal property detail)." },
  scheduleContent: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/ai-content-generation.tsx", survivor: "app/actions/content-studio.ts:337",
    steps: {
      file_function: "app/actions/ai-content-generation.tsx:2280 scheduleContent({ contentId, scheduledDate, … }) (wave-155 base 6e562189)",
      intended_behaviour: "put a piece of content on the content calendar for a date and platform",
      candidate_survivor: "app/actions/content-studio.ts:337 scheduleContent — the calendar booking the product runs (workflows.ts \"publish-content\" ← content-studio-client.tsx:381)",
      survivor_covers: "session gate (requireCaller), session tenant, a receipt (content.calendar.schedule), the live campaign_calendar the studio reads",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "not merged: the content_id link onto content_calendar — no caller asks for it and content_calendar has no live reader (getContentCalendar in that file has no importer); the earlier 'different tables' reason held only while a reader was expected",
      retired_with_tombstone: "ai-content-generation.tsx — tombstone names app/actions/content-studio.ts:337",
      guards_rerun: RERUN + " — wave 155 lane 155R29: its own guard scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule",
    } }] },
  // RETIRED (wave 157, lane 157O.3 — owner D25, W157-40): the listing-lifecycle.ts namesake retired onto createAppointment after
  // scripts/wave157-o3-guard.ts §40 read AT PARITY (create / reschedule / cancel). seller-listing/execution-engine.ts keeps the name
  // (the voice stage hop) — no longer a duplicate.
  scheduleListingAppointment: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/listing-lifecycle.ts", survivor: "app/actions/ai-calendar-management.ts:97", survivorName: "createAppointment",
    steps: {
      file_function: "app/actions/listing-lifecycle.ts:40 scheduleListingAppointment({ listing_id, contact_id, appointment_date, appointment_time, notes, meeting_mode }) (wave-157 integration head)",
      intended_behaviour: "book a seller's listing appointment on a listing, move the listing to APPOINTMENT_SET with its time and calendar link, optionally on Zoom, and start the listing prep",
      candidate_survivor: "app/actions/ai-calendar-management.ts:97 createAppointment — the agent calendar and the listing-consultation scheduler call it",
      survivor_covers: "the same booking under 157M.1's one lead-time policy, the listing and contact proven in the tenant, the agent and listing on the row, Zoom, the listing's gated stage / appointment_at / appointment_event_id (lib/application/listing-lifecycle.ts recordListingAppointmentOnListing), one listing.appointment.schedule receipt, the prep start — and a reschedule / cancel keeping the listing in step",
      callers_migrated: "the twin had 0 importers — nothing to migrate",
      unique_behaviour: "MERGED FIRST: tenant proof of listing + contact, agent_user_id, Zoom, the listing writes, the receipt. NOT merged: the prep origin label listing_consult (the same chain runs as agent_calendar)",
      retired_with_tombstone: "listing-lifecycle.ts — tombstone names app/actions/ai-calendar-management.ts:97",
      guards_rerun: RERUN + " — wave 157 lane 157O.3: scripts/wave157-o3-guard.ts §40, scripts/wave155-uncalled-platform-doors-guard.ts §B5",
    } }] },
  // scheduleOpenHouse — RECORDED AS RETIRED (wave 155 convergence; see checkCompliance above). Only
  // seller-listing/execution-engine.ts (voice) exports the name now.
  scheduleOpenHouse: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/open-house-automation.ts", survivor: "app/actions/open-house.ts:93", survivorName: "createOpenHouse",
    steps: {
      file_function: "app/actions/open-house-automation.ts:27 scheduleOpenHouse(params) (wave-155 base 6e562189)",
      intended_behaviour: "create an open house for a listing from the acquisition surface",
      candidate_survivor: "app/actions/open-house.ts:93 createOpenHouse — the door the open-houses screen calls (open-houses-client.tsx:986)",
      survivor_covers: "the same insert with the session gate, the tenant pin and the receipt; the twin was a pure adapter that forwarded to it",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "none: an adapter with no behaviour of its own (it renamed arguments and called createOpenHouse)",
      retired_with_tombstone: "open-house-automation.ts — tombstone names app/actions/open-house.ts:93",
      guards_rerun: RERUN + " — wave 155 lane 155R29: scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule",
    } }] },
  sendMessage: { verdict: "retired", retiredTwins: [{
    twin: "app/actions/workflows.ts", survivor: "app/actions/ai-communication-hub.ts:54",
    steps: {
      file_function: "app/actions/workflows.ts:513 sendMessage(contactId, message, channel) (wave-155 base 6e562189)",
      intended_behaviour: "the workflow tool table's \"send-message\" step: send a message to a contact on a channel",
      candidate_survivor: "app/actions/ai-communication-hub.ts:54 sendMessage — the conversation send (communications-os-client.tsx:15 import), named as this row's survivor since wave 146",
      survivor_covers: "session gate (requireCaller), the conversation AND the contact proven in the caller's tenant, the message + thread counters",
      callers_migrated: "the only reference was the \"send-message\" entry of executeAITool's table, which no caller dispatched — it now routes to the survivor (the earlier ruling: the step must route through the comms hub first)",
      unique_behaviour: "MERGED into the table entry: resolving the contact's thread (ensureConversationForContact) when the step names no conversation, on the session tenant. Dropped: the arity-broken direct reference (it put the input object in contactId)",
      retired_with_tombstone: "workflows.ts — tombstone names app/actions/ai-communication-hub.ts:54",
      guards_rerun: RERUN + " — wave 155 lane 155R29: its own guard scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule",
    } }] },
  submitVendorInvoice: { verdict: "kept", class: "money_legal", survivor: null, dependency: "vendor-payments.ts submitVendorInvoice flips an existing invoice draft → submitted (wave 157: wired on the vendor charges / bills panels for drafts, leadership or the raising agent, draft only); multi-persona.ts:1967 creates an invoice from a booking (vendor bookings panel). Different money operations — Finance." },
  unsaveProperty: { verdict: "kept", class: "both_wired", survivor: null, dependency: "idx-search.ts:340 (persona properties dashboard) and smart-insights.ts:888 (portal property detail)." },
  // PIN MOVED (wave 159 round QZ pass 11, lane YN): the survivor's export line :1361 → :1371 (lane YN's pending guard on
  // approveSocialPost, above it); same file, name and tombstone.
  // PIN MOVED again (round QZ, integration after lane YN): :1371 → :1391 — rejectSocialPost, above it, now asks the approver
  // authority and holds its write to a pending post. Same file, name and tombstone.
  updateSocialPost: { verdict: "retired", retiredTwins: [{
    // FIXTURE MOVED (wave 160 lane LV-COMMS): the survivor export line 1391 → 1392 (the same one-line shift above it).
    twin: "app/actions/social-publishing.ts", survivor: "app/actions/social-media-automation.ts:1392",
    steps: {
      file_function: "app/actions/social-publishing.ts:308 updateSocialPost(postId, params) (wave-155 base 6e562189)",
      intended_behaviour: "edit a draft / scheduled social post's content, media, schedule or platform",
      candidate_survivor: "app/actions/social-media-automation.ts:1392 updateSocialPost — the post composer's edit (post-composer-dialog.tsx:61 import, :355 call)",
      survivor_covers: "session gate (requireBrokerage), only draft / scheduled posts, a receipt (social.post.update), and now the tenant pin and the own-post rule",
      callers_migrated: "the twin had 0 importers and no string-keyed mention — nothing to migrate",
      unique_behaviour: "MERGED first: the per-user rule (an ordinary agent edits only their own post) and the tenant pin. NOT merged on purpose: the caller-supplied status (an author could move a post past review; approvers are compliance, TC, team lead, admin)",
      retired_with_tombstone: "social-publishing.ts — tombstone names app/actions/social-media-automation.ts:1392",
      guards_rerun: RERUN + " — wave 155 lane 155R29: its own guard scripts/wave155-uncalled-platform-doors-guard.ts holds the no-call-site + tombstone rule",
    } }] },
}
const KEPT_CLASSES: readonly KeptClass[] = ["both_wired", "homonym", "self_used", "lane_domain", "money_legal", "owner_decision"]

// ── THE CENSUS ──────────────────────────────────────────────────────────────────────────────────
const rel = (p: string) => relative(ROOT, resolve(ROOT, p)).split("\\").join("/")
const runtime = runtimeFiles(".").map(rel)
const src = new Map<string, string>()
const read = (f: string) => { let s = src.get(f); if (s === undefined) { s = stripComments(readFileSync(join(ROOT, f), "utf8")); src.set(f, s) } return s }
function resolveSpec(from: string, spec: string, known: Set<string>): string | null {
  let base: string
  if (spec.startsWith("@/")) base = spec.slice(2)
  else if (spec.startsWith(".")) base = rel(join(dirname(from), spec))
  else return null
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) if (known.has(c)) return c
  return null
}
/** target file → name → importer files (runtime only). */
function importerMap(files: readonly string[]): Map<string, Map<string, Set<string>>> {
  const known = new Set(files)
  const out = new Map<string, Map<string, Set<string>>>()
  const add = (t: string, n: string, by: string) => { const m = out.get(t) ?? new Map(); out.set(t, m); const s = m.get(n) ?? new Set(); m.set(n, s); s.add(by) }
  for (const f of files) {
    const s = read(f)
    if (!/import|export\s*\{/.test(s)) continue
    for (const m of s.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) { const t = resolveSpec(f, m[2], known); if (t) for (const n of m[1].split(",").map((x) => x.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, "")).filter(Boolean)) add(t, n, f) }
    for (const m of s.matchAll(/export\s+\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) { const t = resolveSpec(f, m[2], known); if (t) for (const n of m[1].split(",").map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) add(t, n, f) }
    for (const m of s.matchAll(/(?:const|let)\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']\s*\)/g)) { const t = resolveSpec(f, m[2], known); if (t) for (const n of m[1].split(",").map((x) => x.trim().split(/\s*:\s*/)[0]).filter(Boolean)) add(t, n, f) }
    for (const m of s.matchAll(/import\(\s*["']([^"']+)["']\s*\)\s*\)?\s*\.\s*([A-Za-z0-9_]+)/g)) { const t = resolveSpec(f, m[1], known); if (t) add(t, m[2], f) }
    for (const m of s.matchAll(/import\s+\*\s+as\s+([A-Za-z0-9_]+)\s+from\s*["']([^"']+)["']/g)) { const t = resolveSpec(f, m[2], known); if (t) for (const u of s.matchAll(new RegExp(`\\b${m[1]}\\.([A-Za-z0-9_]+)`, "g"))) add(t, u[1], f) }
  }
  return out
}
const exportsFn = (text: string, name: string) => new RegExp(`export\\s+(?:async\\s+)?function\\s+${name}\\b|export\\s+const\\s+${name}\\s*=`).test(text)
/** name → modules exporting it as a function (stripped source). */
function census(files: readonly string[], textOf: (f: string) => string): Map<string, string[]> {
  const by = new Map<string, string[]>()
  for (const f of files) for (const m of textOf(f).matchAll(/export\s+async\s+function\s+(\w+)/g)) by.set(m[1], [...(by.get(m[1]) ?? []), f])
  return new Map([...by].filter(([, v]) => v.length > 1))
}
/** L3 for one twin over the given texts. */
function twinProblems(name: string, t: RetiredTwin, rawOf: (f: string) => string | null): string[] {
  const out: string[] = []
  const twinRaw = rawOf(t.twin)
  const [survivorFile] = [t.survivor.slice(0, t.survivor.lastIndexOf(":"))]
  if (twinRaw === null) {
    // THE WHOLE TWIN FILE IS GONE (wave 155). That is the strongest "twin gone" there is — a deleted file exports nothing — and
    // an emptied action file kept only to hold a comment is itself an orphan file (test:no-orphan-actions). The tombstone then
    // lives on the SURVIVOR and must name the deleted twin's path, in a comment: a deleted file with no tombstone anywhere is a
    // capability that vanished without a record.
    const survivorRaw = rawOf(survivorFile)
    if (survivorRaw === null) return [`${t.twin} does not exist and neither does its survivor ${survivorFile}`]
    if (!/TOMBSTONE/.test(survivorRaw) || !survivorRaw.includes(t.twin)) out.push(`${t.twin} is deleted and ${survivorFile} carries no TOMBSTONE naming it`)
    else if (stripComments(survivorRaw).includes(t.twin)) out.push(`${survivorFile} names ${t.twin} in CODE (a string), not in a tombstone comment`)
  } else {
    const twinStripped = stripComments(twinRaw)
    if (exportsFn(twinStripped, name)) out.push(`${t.twin} still exports ${name}`)
    if (!twinRaw.includes(t.survivor)) out.push(`${t.twin} has no tombstone naming ${t.survivor}`)
    else if (twinStripped.includes(t.survivor)) out.push(`${t.twin} names ${t.survivor} in CODE (a string), not in a tombstone comment`)
    if (!/TOMBSTONE/.test(twinRaw)) out.push(`${t.twin} carries no TOMBSTONE marker`)
  }
  const [sf, sl] = [t.survivor.slice(0, t.survivor.lastIndexOf(":")), Number(t.survivor.slice(t.survivor.lastIndexOf(":") + 1))]
  const survRaw = rawOf(sf)
  if (survRaw === null) out.push(`survivor ${sf} does not exist`)
  else {
    const line = survRaw.split("\n")[sl - 1] ?? ""
    const survivorFn = t.survivorName ?? name
    if (!/^[A-Za-z_$][\w$]*$/.test(survivorFn) || !new RegExp(`export\\s+(?:async\\s+)?function\\s+${survivorFn}\\b`).test(line)) out.push(`survivor ${t.survivor} is not where ${survivorFn} is exported (line reads: ${line.trim().slice(0, 80)})`)
  }
  const missingSteps = Object.entries(t.steps).filter(([, v]) => typeof v !== "string" || v.trim().length < 20).map(([k]) => k)
  if (missingSteps.length || Object.keys(t.steps).length !== 8) out.push(`eight-step proof incomplete (${missingSteps.join(", ") || `${Object.keys(t.steps).length} steps`})`)
  return out
}

function main() {
  console.log("\nmanager-duplicate-proof-guard — wave 146G, owner ruling 15\n")
  const actionFiles = walkTs(join(ROOT, "app/actions")).map(rel).sort()
  const dups = census(actionFiles, read)
  const ledgerNames = Object.keys(DUPLICATE_ACTION_LEDGER)
  console.log(`census: ${dups.size} names exported by > 1 action module (denominator: ${actionFiles.length} files under app/actions, stripped); ledger: ${ledgerNames.length} rows\n`)

  console.log("L1 — every current duplicate has a proof row")
  const unrecorded = [...dups.keys()].filter((n) => !DUPLICATE_ACTION_LEDGER[n])
  check(`L1 every one of the ${dups.size} duplicate names (derived) has a ledger row`, unrecorded.length === 0, unrecorded.join(", "))
  const synth = new Map(dups); synth.set("__plantedDuplicate", ["app/actions/a.ts", "app/actions/b.ts"])
  check("L1 positive control: a planted unrecorded duplicate is caught", [...synth.keys()].some((n) => !DUPLICATE_ACTION_LEDGER[n]))

  console.log("\nL2/L3 — a retirement carries its proof, its twin is gone, its tombstone names the survivor")
  const rawOf = (f: string) => existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : null
  for (const [name, row] of Object.entries(DUPLICATE_ACTION_LEDGER)) {
    if (row.verdict === "retired") check(`L2 ${name}: retired — not a duplicate again`, !dups.has(name), (dups.get(name) ?? []).join(", "))
    for (const t of row.retiredTwins ?? []) {
      const p = twinProblems(name, t, rawOf)
      check(`L3 ${name} @ ${t.twin} → ${t.survivor}: eight steps, twin gone, tombstone comment names the survivor's export line`, p.length === 0, p.join("; "))
    }
  }
  const ctlTwin: RetiredTwin = { twin: "app/actions/x.ts", survivor: "app/actions/y.ts:3", steps: { file_function: "x".repeat(25), intended_behaviour: "x".repeat(25), candidate_survivor: "x".repeat(25), survivor_covers: "x".repeat(25), callers_migrated: "x".repeat(25), unique_behaviour: "x".repeat(25), retired_with_tombstone: "x".repeat(25), guards_rerun: "x".repeat(25) } }
  const yFile = "\"use server\"\n\nexport async function doIt() { return 1 }\n"
  const fixture = (xFile: string) => (f: string) => f === "app/actions/x.ts" ? xFile : f === "app/actions/y.ts" ? yFile : null
  check("L3 control: a well-formed retirement passes the same check", twinProblems("doIt", ctlTwin, fixture("// TOMBSTONE: doIt DELETED → survivor\n// app/actions/y.ts:3 doIt\nexport async function other() {}\n")).length === 0, twinProblems("doIt", ctlTwin, fixture("// TOMBSTONE: doIt DELETED → survivor\n// app/actions/y.ts:3 doIt\nexport async function other() {}\n")).join("; "))
  check("L3 positive control: a twin that still exports the name is caught", twinProblems("doIt", ctlTwin, fixture("// TOMBSTONE → app/actions/y.ts:3\nexport async function doIt() {}\n")).some((p) => /still exports/.test(p)))
  const survivorWith = (tomb: string) => (f: string) => f === "app/actions/x.ts" ? null : f === "app/actions/y.ts" ? `// line 1\n${tomb}\nexport async function doIt() {}\n` : null
  check("L3 control: a twin whose FILE is deleted passes when the survivor carries a tombstone naming the deleted path", twinProblems("doIt", ctlTwin, survivorWith("// TOMBSTONE: app/actions/x.ts doIt DELETED → this file")).length === 0, twinProblems("doIt", ctlTwin, survivorWith("// TOMBSTONE: app/actions/x.ts doIt DELETED → this file")).join("; "))
  check("L3 positive control: a deleted twin with NO tombstone on its survivor is caught", twinProblems("doIt", ctlTwin, survivorWith("// nothing recorded here")).some((p) => /carries no TOMBSTONE naming it/.test(p)))
  check("L3 positive control: a tombstone naming the wrong line is caught", twinProblems("doIt", { ...ctlTwin, survivor: "app/actions/y.ts:1" }, fixture("// TOMBSTONE → app/actions/y.ts:1\n")).some((p) => /is not where/.test(p)))
  // survivorName (wave 155): a retirement onto a DIFFERENTLY NAMED door is accepted only when the export on the survivor's line is that name.
  const otherName = (f: string) => f === "app/actions/x.ts" ? "// TOMBSTONE: doIt DELETED → survivor\n// app/actions/y.ts:3 doTheSame\nexport async function unrelated() {}\n" : f === "app/actions/y.ts" ? "\"use server\"\n\nexport async function doTheSame() { return 1 }\n" : null
  check("L3 control: a twin retired onto a differently named survivor passes when survivorName names the export on that line", twinProblems("doIt", { ...ctlTwin, survivorName: "doTheSame" }, otherName).length === 0, twinProblems("doIt", { ...ctlTwin, survivorName: "doTheSame" }, otherName).join("; "))
  check("L3 positive control: without survivorName the same retirement is caught, and a survivorName the line does not export is caught",
    twinProblems("doIt", ctlTwin, otherName).some((p) => /is not where doIt is exported/.test(p)) && twinProblems("doIt", { ...ctlTwin, survivorName: "somethingElse" }, otherName).some((p) => /is not where somethingElse is exported/.test(p)) && twinProblems("doIt", { ...ctlTwin, survivorName: ".*" }, otherName).some((p) => /is not where/.test(p)))
  check("L3 positive control: a 'tombstone' inside a string literal is not a tombstone", twinProblems("doIt", ctlTwin, fixture("const note = \"TOMBSTONE app/actions/y.ts:3\"\n")).some((p) => /in CODE/.test(p)))

  console.log("\nL4/L5 — a kept duplicate names its class and its dependency")
  const imp = importerMap(runtime)
  const wiredSides = (name: string) => (dups.get(name) ?? []).filter((f) => (imp.get(f)?.get(name)?.size ?? 0) > 0)
  const burned: string[] = []
  for (const [name, row] of Object.entries(DUPLICATE_ACTION_LEDGER)) {
    if (row.verdict !== "kept") continue
    if (!dups.has(name)) { burned.push(name); continue }
    const okClass = !!row.class && KEPT_CLASSES.includes(row.class) && (row.dependency ?? "").length >= 30
    const wired = row.class === "both_wired" ? wiredSides(name) : null
    check(`L4 ${name}: kept — ${row.class}${wired ? ` (${wired.length} wired sides)` : ""}`, okClass && (wired === null || wired.length >= 2), wired && wired.length < 2 ? `only ${wired.join(", ") || "none"} still wired — re-triage` : row.dependency)
  }
  console.log(`  ${burned.length ? `BURNED (no longer duplicates — remove the row): ${burned.join(", ")}` : "BURNED: none"}`)

  const retiredTwins = Object.values(DUPLICATE_ACTION_LEDGER).flatMap((r) => r.retiredTwins ?? []).length
  const kept = Object.values(DUPLICATE_ACTION_LEDGER).filter((r) => r.verdict === "kept").length
  const byClass = KEPT_CLASSES.map((c) => `${c} ${Object.values(DUPLICATE_ACTION_LEDGER).filter((r) => r.verdict === "kept" && r.class === c).length}`).join(" · ")
  console.log(`\ncoverage: ${dups.size} current duplicate names · ${kept} kept (${byClass}) · ${retiredTwins} twins retired with proof`)
  console.log(`\nRESULT: ${pass} passed, ${fail} failed`)
  if (fail) { console.log(`❌ MANAGER_DUPLICATE_PROOFS_FAIL — ${fails.join(" | ")}`); process.exit(1) }
  console.log("✅ MANAGER_DUPLICATE_PROOFS_PASS — every duplicate action has a proof row; every retirement carries its eight steps and a tombstone naming a live survivor")
}

main()
