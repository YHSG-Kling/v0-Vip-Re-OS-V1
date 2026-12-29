// lib/voice-admin/intent-interface.ts
// ─────────────────────────────────────────────────────────────────────────────
// C17 — THE ONE INTENT INTERFACE (wave 148, lane 148D). PURE: no I/O, no model, no server-only.
//
// Owner, verbatim (2026-11-01): "when trying to create ads, blogs, etc. the actor/user should be able to
// speak the search and what they want to accomplish in natural language and this should be the case in
// the whole OS."
//
//   interpretIntent({ utterance, modality: voice|text, actor, tenant, screen })
//     → { capability, params, missing[], plan, authority_check }        (this file — deterministic)
//   interpretIntentLive(...) → the same, with the ONE expert-prompted model assist (intent-interface-live.ts)
//   executeIntent(interpretation) → under the manager / authority rails  (intent-interface-live.ts)
//
// WHAT WAS HERE BEFORE — FOUR CLASSIFIERS, EACH SAYING "NOT THE SAME BRAIN" (CLAUDE.md §1, Law 2):
//   1. lib/voice-admin/kernel-command-surface.ts matchIntents        — the kernel lane (SURVIVOR: its phrase
//      table over the capability catalog and its authorization → operability → confirmation gate order
//      are what this file is built on; nothing in it is replaced).
//   2. app/api/internal/voice-command/route.ts                        — a 30-intent LLM prompt (the shell
//      assistant, the spoken admin, the SMS door).
//   3. app/actions/voice-assistant.ts parseVoiceIntent               — a 12-intent prompt POSTed to
//      /api/ai/analyze (booked to no tenant) + a keyword fallback (the mobile field mic).
//   4. app/actions/voice-assistant/core/parse-intent.ts               — a gatewayChat prompt + a keyword
//      fallback (the Voice Command Center's governed command layer).
// Their CLASSIFIERS are retired onto THIS catalog (tombstones at each site). Their EXECUTORS are not
// touched: an intent route names, per surface, the executor key that surface already owns
// (`executors`). One vocabulary of intents (§6), one prompt, many existing doors.
//
// WHAT IS NEW (the owner's six utterances had no route at all): six DOMAIN routes, each onto a capability
// that already exists — the listing ad producer, the criteria store, the AI blog writer, the buyer search
// engine, the one open-house scheduling door, the relationship-health ranking. No new service is built.
//
// THE GATE ORDER IS THE KERNEL LANE'S, NOT CONVENIENCE: authority first (never tell someone what they
// could do if they were allowed to), then operability, then missing information (asked, never guessed),
// then confirmation (a mutating step never runs on one sentence), then approval (anything that publishes
// waits for the tenant's approver).

import { APP_CAPABILITY_REGISTRY, type AppCapability, type AppDomain } from "@/lib/agentic-os/app-capability-registry"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import type { ToolRiskClass } from "@/lib/ai-isa/persona-tool-policy"
import { FEATURE_FLAGS } from "@/lib/security/permission-matrix"
import { RoleManager } from "@/lib/security/role-manager"
import { toCanonicalRole, type CanonicalRole } from "@/lib/security/types"
import { extractCriteriaFromTranscript, extractLifestyleAsks } from "@/lib/buyer-search/conversation-criteria"
import { audienceProxyHits } from "@/lib/compliance-rules/audience-compliance"
import { resolveSpokenDate, resolveSpokenTime } from "@/lib/voice/spoken-values"
import { voiceCapabilities, humanManager, VOICE_NEVER_SPOKEN } from "./kernel-command-surface"
import { assistantSkillRefusal } from "./assistant-reach"
import { parseTeamCommandText, type ParsedTeamCommand } from "@/lib/voice/parse-team-command"
import { personaAudienceLabels } from "@/lib/portal/persona-config"
import { getNavigationForRole } from "@/app/config/navigation-config"
import { tenantPayerWords, capitalizeWords, type TenantPayer, type TenantPayerWords } from "@/lib/errors"

// ─── Vocabulary ──────────────────────────────────────────────────────────────

export const INTENT_MODALITIES = ["voice", "text"] as const
export type IntentModality = (typeof INTENT_MODALITIES)[number]

/** Where an intent route is EXECUTED. `c17` = by executeIntent in intent-interface-live.ts. */
export const INTENT_SURFACES = ["c17", "team_brain", "field_assistant", "command_layer", "client_portal"] as const
export type IntentSurface = (typeof INTENT_SURFACES)[number]

/** The family names who EXECUTES the route when the one affordance asks (its door). */
export const INTENT_FAMILIES = ["domain", "kernel_signal", "team_brain", "field_assistant", "command_layer", "client_portal"] as const
export type IntentFamily = (typeof INTENT_FAMILIES)[number]

/** Every screen the one affordance (app/components/shared/intent-affordance.tsx) is mounted on. The
 *  guard census holds every `<IntentAffordance screen="…">` to a key here. `bias` breaks a tie toward the
 *  route the screen is for (an "ad" said on the ads screen); it never adds a route that did not match. */
export const INTENT_SCREENS = {
  assistant:      { label: "Always-on assistant (every staff screen, desktop + mobile shell)", bias: [] as string[] },
  voice_center:   { label: "Voice Command Center", bias: [] as string[] },
  ads:            { label: "Ads", bias: ["listing_ad_draft"] },
  blog:           { label: "Blog", bias: ["market_blog_draft"] },
  contacts:       { label: "Contacts (CRM)", bias: ["contact_care_scan", "buyer_interest_search", "contact_message_draft"] },
  open_houses:    { label: "Open houses", bias: ["open_house_schedule"] },
  mobile:         { label: "Mobile assistant", bias: [] as string[] },
  // WAVE 159 round QZ (lane QX, QZ22): the contextual "describe what you want" screens. Each is the SAME affordance, mounted
  // by the shell assistant for the page the person is on (app/components/shared/page-context-assistant.tsx CREATION_SCREEN_FOR).
  design:         { label: "Design Studio", bias: ["design_draft"] },
  video:          { label: "Video Studio", bias: ["video_draft"] },
  marketing:      { label: "Marketing Studio", bias: ["marketing_copy_draft", "design_draft"] },
  deal:           { label: "Deal", bias: ["deal_coordinator_assign"] },
  academy:        { label: "Academy", bias: ["course_draft"] },
  settings:       { label: "Settings", bias: ["settings_responsibility_assign"] },
} as const
export type IntentScreen = keyof typeof INTENT_SCREENS
export function isIntentScreen(v: unknown): v is IntentScreen {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(INTENT_SCREENS, v)
}

type FeatureKey = keyof typeof FEATURE_FLAGS

export interface IntentParamSpec {
  name: string
  required: boolean
  /** The question asked when this is required and missing — one plain sentence. */
  ask: string
}

export interface IntentRoute {
  key: string
  family: IntentFamily
  label: string
  /** The manager accountable for the work (the Command Center attribution). */
  manager: ManagerKey
  /** The catalog capability whose scope, owner and operability contract govern this route; null when
   *  the route rides a domain service the catalog does not list (named in `service`). */
  governedBy: AppCapability | null
  /** The existing service the route executes, as file:function (the survivor, never a new one). */
  service: string
  /** Role gate (lib/security/permission-matrix.ts FEATURE_FLAGS). null = the executing surface's OWN
   *  authority matrix decides (named in `service`) — C17 never second-guesses a surface's gate. */
  feature: FeatureKey | null
  risk: ToolRiskClass
  mutates: boolean
  /** True when the outcome reaches the public / a client — the tenant's approver approves it. */
  publishes: boolean
  /** Lowercase, multi-word, conservative. One phrase belongs to ONE route (guard-held). */
  phrases: readonly string[]
  params: readonly IntentParamSpec[]
  /** One line for the model's catalog — what the person is asking for. */
  describe: string
  /** Per surface: the executor key that surface already owns for this intent. */
  executors: Partial<Record<IntentSurface, string>>
}

// ─── The six domain routes (the owner's utterances) ──────────────────────────

const DOMAIN_ROUTES: IntentRoute[] = [
  {
    key: "listing_ad_draft", family: "domain", label: "Draft a listing ad", manager: "ads_manager",
    governedBy: "ad_campaign_launch", service: "lib/ads/listing-ad-producer.ts:produceListingAdCampaign",
    feature: "campaigns", risk: "LOW_RISK_WRITE", mutates: true, publishes: true,
    phrases: ["create an ad", "make an ad", "build an ad", "write an ad", "draft an ad", "new ad for", "an ad for my", "facebook ad", "instagram ad", "ad for the listing", "ad for this listing"],
    params: [
      { name: "listing", required: true, ask: "Which listing is the ad for? Say the address, or open the listing and ask again." },
      { name: "kind", required: false, ask: "Is it just listed, a price improvement, or just sold?" },
      { name: "outcome", required: false, ask: "What should the ad achieve — showings, leads, or open-house traffic?" },
      { name: "audience", required: false, ask: "Who should it reach? Describe their needs (first-time buyers, relocating, downsizing) — never who they are." },
      { name: "platform", required: false, ask: "Facebook, Instagram, Google or LinkedIn?" },
    ],
    describe: "Create / draft a paid social ad for one of the agent's listings (just listed, price improvement, just sold). Drafted from the listing's facts in the brand voice; the creative waits in the approval queue.",
    executors: { c17: "listing_ad_draft" },
  },
  {
    key: "buyer_interest_search", family: "domain", label: "Find buyers by interest", manager: "shopping_agent",
    governedBy: null, service: "lib/buyer-search/buyer-criteria.ts (property_preferences — the C10 criteria store)",
    feature: "crm", risk: "READ", mutates: false, publishes: false,
    phrases: ["find buyers", "which buyers", "buyers interested in", "buyers looking for", "buyers who want", "any buyers", "who is looking for"],
    params: [{ name: "interest", required: true, ask: "What should the buyers be interested in — acreage, a pool, a city, a price range?" }],
    describe: "Find the agent's buyer contacts whose SAVED criteria (their own stated words) mention an interest — acreage, a pool, a city, a feature.",
    executors: { c17: "buyer_interest_search" },
  },
  {
    key: "market_blog_draft", family: "domain", label: "Write a market blog", manager: "campaign_orchestrator",
    governedBy: "blog_publish", service: "lib/kernel/content-creators.ts:writeBlogPost (+ lib/market-reports/research.ts researchMarket for the verified facts)",
    feature: "content_studio", risk: "LOW_RISK_WRITE", mutates: true, publishes: true,
    phrases: ["write a blog", "draft a blog", "write a post", "blog post", "blog on", "blog about", "write an article", "market update post"],
    params: [
      { name: "topic", required: true, ask: "What should the blog be about?" },
      { name: "area", required: false, ask: "Which area should it cover — a city or ZIP?" },
      { name: "period", required: false, ask: "Which period — this month, this quarter?" },
      { name: "audience", required: false, ask: "Who is it for — buyers, sellers, investors?" },
    ],
    describe: "Write / draft a blog post (e.g. this month's market) grounded in VERIFIED market data for the agent's territory; the draft waits for the approver before it publishes.",
    executors: { c17: "market_blog_draft" },
  },
  {
    key: "property_search", family: "domain", label: "Find homes", manager: "shopping_agent",
    governedBy: null, service: "lib/buyer-search/search-engine.ts:searchPropertiesCore (+ parse-buyer-criteria, the C10 parser)",
    feature: "buyer_portal", risk: "READ", mutates: false, publishes: false,
    phrases: ["find homes", "find a home", "find houses", "search homes", "search for homes", "homes with", "houses with", "find properties", "show me homes", "looking for a home"],
    params: [
      { name: "buyer", required: true, ask: "Which buyer is this search for? Open their contact, or say their name." },
      { name: "criteria", required: true, ask: "What should the home have — area, price, bedrooms, a yard?" },
      { name: "commute_destination", required: false, ask: "A short commute to where — work, downtown, a hospital — and how long a drive still works?" },
    ],
    describe: "Search homes for a buyer from what they want (features, lifestyle such as a yard or a short commute, area, price) — in-house listings and outside sources, each labelled.",
    executors: { c17: "property_search", team_brain: "find_properties" },
  },
  {
    key: "open_house_schedule", family: "domain", label: "Schedule an open house", manager: "listing_concierge",
    governedBy: "appointment_schedule", service: "app/actions/open-house.ts:createOpenHouse (the one scheduling door: open_house · broker_open · virtual_open_house)",
    feature: "listing_creation", risk: "LOW_RISK_WRITE", mutates: true, publishes: false,
    phrases: ["schedule an open house", "schedule a virtual open house", "set up an open house", "book an open house", "host an open house", "plan an open house", "virtual open house", "schedule a broker open", "broker open"],
    params: [
      { name: "listing", required: true, ask: "Which listing is the open house for? Say the address." },
      { name: "kind", required: false, ask: "In person, broker open, or virtual?" },
      { name: "date", required: true, ask: "What day should it be?" },
      { name: "start_time", required: true, ask: "What time does it start?" },
      { name: "end_time", required: true, ask: "And what time does it end?" },
      { name: "join_url", required: false, ask: "What is the https join link (the Zoom meeting) for the virtual open house?" },
    ],
    describe: "Schedule an open house for a listing — in person, broker open, or virtual (needs the https join link).",
    executors: { c17: "open_house_schedule", command_layer: "schedule_open_house" },
  },
  {
    key: "contact_care_scan", family: "domain", label: "Who may need help", manager: "sphere_of_influence",
    governedBy: null, service: "lib/intelligence/health-prioritizer-runner.ts:getHealthPrioritizedContacts",
    feature: "crm", risk: "READ", mutates: false, publishes: false,
    phrases: ["may need help", "might need help", "needs help", "need help", "need attention", "needs attention", "who should i check on", "who needs me", "falling through the cracks", "going cold", "need a check in"],
    params: [],
    describe: "Show which of the person's contacts may need help or attention (relationship cooling, no reply, long silence) — contacts only, never leads, ranked most-at-risk first.",
    executors: { c17: "contact_care_scan" },
  },
]

// ─── CONTEXTUAL CREATION — "describe what you want" (wave 159 round QZ, lane QX — QZ22) ─────────────────────────────────
// Owner, verbatim: "Canva-like AI assistant behavior throughout the app". Seven routes, one per domain screen, each onto the
// domain's EXISTING writer or door — no second assistant, no second registry, no new service:
//   design  → lib/design-studio/design-store.ts createDesign + saveDesign (the Design Studio's own store; approval = approveAsset)
//   video   → lib/video/custom-video-archetypes.ts planCustomVideo, staged as an editable brief (marketing_assets, pending) —
//             never commissioned from a sentence (a commission renders and spends; the Video Studio's create page does that)
//   marketing → marketing_assets copy draft (pending — the approval queue publishes it)
//   CRM     → ai_message_drafts (status pending — the inbox sends it, a person presses send; this route has no send path)
//   deal    → app/dashboard/settings/team/tc/tc-actions.ts assignTransactionToCoordinator (the door gates and ledgers again)
//   academy → app/actions/learning-modules.ts createKnowledgeDraftAction (a draft; the approval door publishes it)
//   settings → app/dashboard/settings/offices/actions.ts assignResponsibilityAction (requireAssignmentEditor + scopeRefusal)
// Every one is a DRAFT or a PROPOSED action: it waits for "Yes, do it", its fields are editable before the yes, it leaves a
// ledger receipt that is read back, and it can be undone from the receipt while it is untouched (intent-interface-live.ts).
// The words never grant anything: the role is the SESSION's (checkIntentAuthority), and record text is data (fenced).

/** Spoken design pieces → the Design Studio's own template ids (lib/design-studio/design-document.ts DESIGN_TEMPLATES —
 *  guard-held: every id here must be a template there). First is the default for the piece. */
export const DESIGN_PIECE_TEMPLATES: Record<string, ReadonlyArray<{ templateId: string; label: string }>> = {
  open_house: [{ templateId: "fp-open-house-sign", label: "Open-house sign" }, { templateId: "fp-flyer-feature", label: "Feature flyer" }, { templateId: "fp-property-sheet", label: "Property fact sheet" }],
  flyer: [{ templateId: "fp-flyer-feature", label: "Feature flyer" }, { templateId: "fp-property-sheet", label: "Property fact sheet" }, { templateId: "fp-open-house-sign", label: "Open-house sign" }],
  postcard: [{ templateId: "fp-postcard-neighbor", label: "Neighbor postcard" }, { templateId: "fp-flyer-feature", label: "Feature flyer" }],
  brochure: [{ templateId: "fp-brochure-trifold-listing", label: "Tri-fold listing brochure" }, { templateId: "fp-property-sheet", label: "Property fact sheet" }],
  social: [{ templateId: "fp-social-square-listing", label: "Square listing carousel" }, { templateId: "fp-flyer-feature", label: "Feature flyer" }],
  property_sheet: [{ templateId: "fp-property-sheet", label: "Property fact sheet" }, { templateId: "fp-flyer-feature", label: "Feature flyer" }],
}

const CREATION_ROUTES: IntentRoute[] = [
  {
    key: "design_draft", family: "domain", label: "Create a design", manager: "asset_manager",
    governedBy: null, service: "lib/design-studio/design-store.ts:createDesign (+ saveDesign — the Design Studio's own store)",
    feature: "content_studio", risk: "LOW_RISK_WRITE", mutates: true, publishes: true,
    phrases: ["create a flyer", "make a flyer", "design a flyer", "open house flyer", "make a postcard", "design a postcard", "create a postcard", "design a brochure", "make a brochure", "make a property sheet", "create a design", "make a design", "design a graphic", "make a graphic"],
    params: [
      { name: "piece", required: false, ask: "A flyer, a postcard, a brochure, a property sheet or a social graphic?" },
      { name: "listing", required: false, ask: "Which listing is it for? Say the address, or open the listing and ask again." },
    ],
    describe: "Create a print or social DESIGN (open-house flyer, postcard, brochure, property sheet, social graphic) in the Design Studio from a template, filled from the listing's facts; it stays a draft until the approver approves it.",
    executors: { c17: "design_draft" },
  },
  {
    key: "video_draft", family: "domain", label: "Plan a video", manager: "asset_manager",
    governedBy: null, service: "lib/video/custom-video-archetypes.ts:planCustomVideo (staged as an editable brief; the Video Studio commissions it)",
    feature: "content_studio", risk: "LOW_RISK_WRITE", mutates: true, publishes: true,
    phrases: ["make a video", "create a video", "make me a video", "record a video", "market video", "listing video", "video about", "video script", "with my approved twin", "my approved twin"],
    params: [
      { name: "topic", required: false, ask: "What is the video about?" },
      { name: "length", required: false, ask: "How long — 15, 30 or 60 seconds?" },
      { name: "host", required: false, ask: "Should your approved twin present it, a voiceover, or no presenter?" },
      { name: "listing", required: false, ask: "Is it about a listing? Say the address." },
    ],
    describe: "Plan a short video (market update, listing story, explainer) — the archetype, length, presenter and a first script — staged as an editable brief; rendering is started from the Video Studio, never from a sentence.",
    executors: { c17: "video_draft" },
  },
  {
    key: "marketing_copy_draft", family: "domain", label: "Draft marketing copy", manager: "campaign_orchestrator",
    governedBy: null, service: "lib/voice-admin/intent-interface-live.ts:executeIntent (a pending marketing_assets row — the approval queue's own row; approveAsset publishes it)",
    feature: "campaigns", risk: "LOW_RISK_WRITE", mutates: true, publishes: true,
    phrases: ["write a newsletter", "draft a newsletter", "this newsletter", "write a social post", "draft a social post", "write a caption", "draft a caption", "draft an email campaign", "write an email campaign", "marketing copy"],
    params: [
      { name: "kind", required: false, ask: "A newsletter, a social post, or an email campaign?" },
      { name: "audience", required: false, ask: "Who is it for — their situation (downsizers, first-time buyers, relocating)?" },
      { name: "topic", required: false, ask: "What should it be about?" },
    ],
    describe: "Draft marketing COPY (a newsletter, a social post or caption, an email campaign) in the brand voice for an audience described by situation; it waits in the approval queue — nothing is posted or sent.",
    executors: { c17: "marketing_copy_draft" },
  },
  {
    key: "contact_message_draft", family: "domain", label: "Draft a message to a contact", manager: "sphere_of_influence",
    governedBy: null, service: "lib/voice-admin/intent-interface-live.ts:executeIntent (a pending ai_message_drafts row — the inbox's draft; a person presses send)",
    feature: "crm", risk: "LOW_RISK_WRITE", mutates: true, publishes: false,
    phrases: ["draft a message", "draft a text", "draft an email to", "write a follow up", "draft a follow up", "write a message to", "draft a reply", "write a note to"],
    params: [
      { name: "contact", required: true, ask: "Who is the message for? Open their contact, or say their name." },
      { name: "channel", required: false, ask: "Email or text?" },
      { name: "purpose", required: false, ask: "What should it say — a check-in, a market update, a thank-you?" },
    ],
    describe: "Draft ONE message to ONE contact (email or text) from their record — it lands as a draft in the inbox; a person reviews and presses send. Never a bulk send, never sent by this route.",
    executors: { c17: "contact_message_draft" },
  },
  {
    key: "deal_coordinator_assign", family: "domain", label: "Assign a coordinator to a deal", manager: "deal_coordinator",
    governedBy: null, service: "app/dashboard/settings/team/tc/tc-actions.ts:assignTransactionToCoordinator (requireTcAdmin + requireDealAssigner)",
    feature: "transaction_dashboard", risk: "LOW_RISK_WRITE", mutates: true, publishes: false,
    phrases: ["assign this deal", "assign these deals", "assign the deal", "these deals", "this deal to", "deals to me", "as coordinator on", "coordinate this deal", "to this deal as", "coordinator on this deal"],
    params: [
      { name: "coordinator", required: true, ask: "Which coordinator should take it? Say their name." },
      { name: "deal", required: true, ask: "Which deal? Open the deal and ask again." },
    ],
    describe: "Assign a transaction coordinator to the open deal. Moving a deal to another AGENT is a transfer (its own screen), never a sentence.",
    executors: { c17: "deal_coordinator_assign" },
  },
  {
    key: "course_draft", family: "domain", label: "Draft a course", manager: "data_steward",
    governedBy: null, service: "lib/education/curriculum-author.ts:persistKnowledgeDraft (a draft, staff seats only; the approval door publishes it)",
    feature: "content_studio", risk: "LOW_RISK_WRITE", mutates: true, publishes: true,
    phrases: ["create a course", "make a course", "build a course", "draft a course", "course for this", "create a lesson", "draft a lesson", "write a lesson", "training module"],
    params: [{ name: "topic", required: true, ask: "What should the course teach — an objection, a skill, a process?" }],
    describe: "Draft an Academy course (title, summary, outline) on a topic such as an objection; it stays a draft until a reviewer approves it.",
    executors: { c17: "course_draft" },
  },
  {
    key: "settings_responsibility_assign", family: "domain", label: "Assign a responsibility", manager: "data_steward",
    governedBy: null, service: "app/dashboard/settings/offices/actions.ts:assignResponsibilityAction (requireAssignmentEditor + scopeRefusal)",
    feature: "broker_dashboard", risk: "LOW_RISK_WRITE", mutates: true, publishes: false,
    phrases: ["assign responsibility", "compliance officer for", "transaction coordinator for", "broker admin for", "inside sales for", "the backup coordinator", "make her the", "make him the", "make them the"],
    params: [
      { name: "person", required: true, ask: "Who should hold it? Say their name." },
      { name: "role", required: true, ask: "Which responsibility — transaction coordinator, inside sales, compliance officer or broker admin?" },
      { name: "scope", required: false, ask: "For the whole business, an office, or a team?" },
    ],
    describe: "Give someone who already holds the role a scoped responsibility (transaction coordinator, inside sales, compliance officer, broker admin) for the business, an office or a team.",
    executors: { c17: "settings_responsibility_assign" },
  },
]

/** The creation route keys (QZ22) — the executor's and the undo's one list. */
export const CREATION_ROUTE_KEYS = CREATION_ROUTES.map((r) => r.key)
export function isCreationRoute(key: string | null | undefined): boolean {
  return !!key && CREATION_ROUTE_KEYS.includes(key)
}

// ─── The team brain's intents (moved verbatim out of app/api/internal/voice-command/route.ts) ───────────
// The route keeps every executor; it no longer carries a classifier. Feature null: the brain's own gates
// decide (tenantAdminRefusal, isTenancyPrincipal, the platform-staff check on create_tenant_user).

type LegacySeed = [key: string, label: string, manager: ManagerKey, risk: ToolRiskClass, mutates: boolean, phrases: string[], describe: string]

const BRAIN_SEEDS: LegacySeed[] = [
  ["query_showings", "Showings", "shopping_agent", "READ", false, ["my showings", "showings today", "any showings", "upcoming showings"], "asking about today's or upcoming showings"],
  ["query_hot_contacts", "Hot contacts", "ai_isa", "READ", false, ["hot leads", "hot contacts", "who should i call", "top contacts", "who to call"], "asking about hot leads, top contacts, who to call"],
  ["query_tasks", "Tasks", "deal_coordinator", "READ", false, ["my tasks", "my to do", "overdue tasks", "what tasks"], "asking about tasks, to-dos, overdue items"],
  ["query_transactions", "Transactions", "deal_coordinator", "READ", false, ["active deals", "my transactions", "my deals", "active transactions"], "asking about active deals or transactions"],
  ["query_pipeline", "Pipeline", "ai_isa", "READ", false, ["my pipeline", "follow ups needed", "leads in my pipeline"], "asking about leads in pipeline or follow-ups needed"],
  ["create_task", "Create a task", "deal_coordinator", "LOW_RISK_WRITE", true, ["create a task", "add a task", "remind me to", "set a reminder"], "asking to create, add, or set a task reminder"],
  ["schedule_followup", "Schedule a follow-up", "ai_isa", "LOW_RISK_WRITE", true, ["schedule a follow up", "schedule a followup", "follow up next"], "asking to schedule a follow-up"],
  ["morning_standup", "Morning stand-up", "cron_manager", "READ", false, ["what should i do today", "what matters today", "what's my day", "where do i start", "my priorities"], "asking the team what to do / what matters today / priorities (NO specific person named)"],
  ["do_standup_item", "Do a stand-up item", "cron_manager", "LOW_RISK_WRITE", true, ["do number", "knock out number", "knock out the first", "handle number"], "telling the team to DO / knock out / approve a stand-up item BY ITS RANK"],
  ["reject_standup_item", "Reject a stand-up item", "cron_manager", "LOW_RISK_WRITE", true, ["reject number", "kill the second", "kill number", "reject the first"], "REJECTING a stand-up item by rank, optionally with a reason"],
  ["area_query", "Area activity", "listing_concierge", "READ", false, ["happening near", "running in", "anything happening in", "our listings in"], "asking what's happening / running / for sale in an AREA, neighborhood, city, or near a street"],
  ["team_query", "Ask the team", "data_steward", "READ", false, ["hey team", "ask the team", "what's happening with", "what do you know about"], "addressing the whole team OR asking what's happening with a SPECIFIC named person/client/family"],
  ["voice_followup", "Send a follow-up", "ai_isa", "COMMUNICATION", true, ["send a follow up", "follow up with", "send a thank you", "send them a recap"], "asking to SEND a follow-up/thank-you/recap message to a named person"],
  ["start_marketing", "Start marketing for a person", "campaign_orchestrator", "COMMUNICATION", true, ["get marketing going", "push a campaign for", "kick off marketing"], "asking to start/kick off marketing or a campaign for a named person"],
  ["cut_promo", "Cut a listing promo", "asset_manager", "LOW_RISK_WRITE", true, ["promo reel", "cut a promo", "promo video", "video for the new listing"], "asking to create/cut/make a promo video/reel for a LISTING ADDRESS"],
  ["commission_video", "Commission a video", "asset_manager", "LOW_RISK_WRITE", true, ["market update reel", "explainer video", "neighborhood spotlight", "make a video about"], "asking to create an ON-DEMAND video that is NOT a listing promo — market update, CMA/home-value, explainer, neighborhood spotlight, testimonial, anniversary/equity reel"],
  ["studio_session", "Plan a content batch", "asset_manager", "LOW_RISK_WRITE", true, ["week of content", "month of reels", "content calendar", "line up a week"], "asking to BOOK / PLAN a BATCH or CALENDAR of content / reels for a duration"],
  ["optimize_tour", "Optimize a tour", "shopping_agent", "LOW_RISK_WRITE", true, ["optimize the tour", "optimize the route", "fix the route", "sort the showings by drive"], "asking to optimize/fix/re-route a buyer's TOUR by named person"],
  ["closings_at_risk", "Closings at risk", "deal_coordinator", "READ", false, ["closings at risk", "deals at risk", "about to slip", "closings are tight", "deals need attention"], "asking which closings/deals are AT RISK or tight this week"],
  ["send_equity_report", "Send an equity report", "sphere_of_influence", "COMMUNICATION", true, ["equity report", "equity update", "anniversary equity"], "asking to send/run a named person's ANNIVERSARY EQUITY report"],
  ["launch_campaign", "Launch a listing campaign", "campaign_orchestrator", "COMMUNICATION", true, ["launch the campaign", "just listed campaign", "take the campaign live"], "asking to LAUNCH / push / go live with the MARKETING CAMPAIGN for a LISTING ADDRESS"],
  ["query_flight_risk", "Agent flight risk", "recruiting_manager", "READ", false, ["flight risk", "about to leave", "retention risks", "slipping on my team"], "asking which AGENTS are at RETENTION / FLIGHT risk"],
  ["query_vendor_coverage", "Vendor coverage", "data_steward", "READ", false, ["vendor coverage", "vendor gaps", "bench covered", "enough inspectors"], "asking about VENDOR COVERAGE gaps in the bench"],
  ["query_referral_income", "Referral income", "finance_manager", "READ", false, ["referral income", "earned in referrals", "referrals paid me"], "asking about the agent's own AGENT-TO-AGENT referral income"],
  ["draft_save_plays", "Draft retention save-plays", "recruiting_manager", "LOW_RISK_WRITE", true, ["save plays", "draft save plays", "retention outreach"], "COMMANDING the assistant to DRAFT retention SAVE-PLAYS for at-risk agents"],
  ["create_tenant_user", "Create a tenant user (platform)", "data_steward", "LOW_RISK_WRITE", true, ["create a new agent", "invite a tc", "add an admin to", "create a new user"], "a PLATFORM-ADMIN command to CREATE / add / invite a new USER / agent / admin / TC into a brokerage"],
  ["draft_offer", "Draft an offer", "deal_coordinator", "LOW_RISK_WRITE", true, ["draft an offer", "write up an offer", "start an offer"], "asking to DRAFT / prepare an OFFER for a named buyer on a property (a staged draft — signature and submission stay human)"],
  ["draft_listing", "Draft a listing agreement", "listing_concierge", "LOW_RISK_WRITE", true, ["draft a listing agreement", "write up the listing", "start a listing agreement"], "asking to DRAFT / prepare a LISTING AGREEMENT for a named seller/property (a staged draft)"],
]

// ─── The field mic's intents (moved out of app/actions/voice-assistant.ts parseVoiceIntent) ─────────────
// (call_contact was listed in the old prompt and handled by NO case in processVoiceCommand's switch — it
// always fell to "I didn't understand". It is not carried: a route that cannot execute is a promise.)
const FIELD_SEEDS: LegacySeed[] = [
  ["get_schedule", "My schedule", "shopping_agent", "READ", false, ["my schedule", "my calendar today", "what's on my calendar", "appointments today"], "calendar queries — today's appointments"],
  ["add_note", "Add a note", "data_steward", "LOW_RISK_WRITE", true, ["add a note", "make a note", "note for", "add note", "make note"], "add a note to a named contact"],
  ["send_property", "Send a property", "shopping_agent", "COMMUNICATION", true, ["send the listing", "send them the property", "send the property"], "send a listing / property address to a named contact"],
  ["request_document", "Request a document", "deal_coordinator", "COMMUNICATION", true, ["request the pre approval", "ask for the pre approval", "request a document", "request the document", "request the preapproval"], "ask a client for a document"],
  ["assign_vendor", "Assign a vendor", "deal_coordinator", "LOW_RISK_WRITE", true, ["assign my stager", "assign my inspector", "assign the vendor", "introduce my vendor", "link the vendor"], "introduce / link a vendor to a contact"],
  ["log_upgrade", "Log a property upgrade", "listing_concierge", "LOW_RISK_WRITE", true, ["they added a", "log an upgrade", "new roof at", "log the renovation"], "record a property upgrade / renovation on a listing"],
  ["set_portal_milestones", "Show / hide a portal milestone", "deal_coordinator", "LOW_RISK_WRITE", true, ["hide the milestone", "hide the inspection milestone", "show the milestone", "milestone from"], "show / hide a milestone on a client's portal"],
  ["ai_work_receipt", "What did the AI do", "cron_manager", "READ", false, ["what did you do", "what did the ai do", "overnight work", "what did the team do", "daily receipt", "ai report", "while i was out", "while i was asleep"], "the spoken receipt of the AI's own work in the last 24 hours"],
]

/** The entities the field mic's executors read (moved from parseVoiceIntent's "Extract Entities" list). */
const FIELD_PARAMS: Record<string, IntentParamSpec[]> = {
  add_note:              [{ name: "contact_name", required: true, ask: "Who is the note about?" }, { name: "note_text", required: true, ask: "What should the note say?" }],
  send_property:         [{ name: "contact_name", required: true, ask: "Who should I send it to?" }, { name: "property_address", required: true, ask: "Which property — the address?" }],
  request_document:      [{ name: "document_name", required: true, ask: "Which document should I request?" }, { name: "contact_name", required: false, ask: "From whom?" }, { name: "due_date", required: false, ask: "By when?" }],
  assign_vendor:         [{ name: "contact_name", required: true, ask: "Which client is the vendor for?" }, { name: "vendor_name", required: true, ask: "Which vendor?" }, { name: "vendor_role", required: false, ask: "What's their role — stager, inspector, lender?" }],
  log_upgrade:           [{ name: "property_address", required: true, ask: "Which listing is the upgrade for?" }, { name: "note_text", required: true, ask: "What was the upgrade?" }, { name: "amount", required: false, ask: "Roughly what did it cost?" }],
  set_portal_milestones: [{ name: "contact_name", required: true, ask: "Whose portal?" }, { name: "milestone_name", required: true, ask: "Which milestone?" }],
}

// ─── The governed command layer's commands (System 6.1, app/actions/voice-assistant/helpers/command-map.ts) ──
const COMMAND_SEEDS: LegacySeed[] = [
  ["generate_net_sheet", "Net sheet", "finance_manager", "READ", false, ["net sheet", "seller proceeds"], "generate a seller net sheet"],
  ["generate_presentation", "Listing presentation", "listing_concierge", "LOW_RISK_WRITE", true, ["listing presentation", "generate the presentation"], "assemble the listing presentation"],
  ["schedule_appointment", "Listing appointment", "listing_concierge", "LOW_RISK_WRITE", true, ["listing appointment"], "schedule the seller's listing appointment"],
  ["schedule_media", "Schedule media", "asset_manager", "LOW_RISK_WRITE", true, ["schedule media", "schedule photos", "book the photographer"], "schedule listing media capture"],
  ["approve_media", "Approve media", "asset_manager", "LOW_RISK_WRITE", true, ["approve the media", "approve the photos"], "approve listing media"],
  ["activate_coming_soon", "Coming soon", "listing_concierge", "LOW_RISK_WRITE", true, ["coming soon"], "activate coming-soon"],
  ["submit_to_mls", "Submit to MLS", "listing_concierge", "LOW_RISK_WRITE", true, ["submit to mls"], "submit the listing to the MLS (the admin activates)"],
  ["activate_mls", "Activate in MLS", "listing_concierge", "LOW_RISK_WRITE", true, ["activate mls", "activate in mls"], "activate the listing in the MLS"],
  ["approve_open_house_marketing", "Approve open-house marketing", "campaign_orchestrator", "LOW_RISK_WRITE", true, ["approve the open house marketing"], "approve the open-house marketing"],
  ["query_buyer_stage", "Buyer stage", "shopping_agent", "READ", false, ["buyer status", "buyer stage", "buyer progress"], "query a buyer's journey stage"],
  ["configure_buyer_search", "Configure buyer search", "shopping_agent", "LOW_RISK_WRITE", true, ["configure the buyer search", "set up the buyer search"], "configure a buyer's saved search"],
  ["lender_confirm_financials", "Lender confirms financials", "finance_manager", "LOW_RISK_WRITE", true, ["confirm the financials", "lender confirms"], "the lender confirms a buyer's financials (vendor seat only)"],
  ["admin_override_financial_gate", "Override the financing gate", "compliance_officer", "LOW_RISK_WRITE", true, ["override the financing gate", "override the financial gate"], "override a buyer's financing gate (resolveFinancialGateOverrideAuthority decides who may)"],
  ["query_listing_status", "Listing status", "listing_concierge", "READ", false, ["listing status", "what stage is the listing"], "query a listing's lifecycle stage"],
]

/** The entities the command layer resolves itself (resolve-entities.ts: address → listing_id, name → contact_id). */
const COMMAND_ENTITY_PARAMS: IntentParamSpec[] = [
  { name: "address", required: false, ask: "Which property — the address?" },
  { name: "contact_name", required: false, ask: "For which client?" },
]

// ─── The client's floor (MOVED verbatim from lib/portal/client-action-router.ts — wave 148D) ──────────────
// A buyer or seller in their portal is an actor of the one interpreter too. Their deterministic floor
// is kept exactly (the client-actor proof pins it): seller price/listing actions first for a seller,
// a showing needs a showing verb AND a property reference, search verbs open a search, else a question.
// The NAR-2024 routing contract (BBA on the tour, never the search) stays in client-action-router.ts.

export type ClientIntent = "showing_request" | "search_refine" | "seller_action" | "question"

const ADDRESS_HINT = /\b(\d{1,6}\s+\w+|st\b|ave\b|rd\b|ln\b|dr\b|blvd\b|street|avenue|road|lane|drive|court|ct\b|place|pl\b)\b/i
const SHOWING_VERB = /\b(see|tour|showing|show me (the|this)|view|visit|walk ?through|book a (time|tour|showing))\b/i
const SEARCH_VERB = /\b(show me more|more like|similar to|find( me)?|search|listings? (like|near|in)|homes? (like|near|in)|what('?s| is) (available|on the market))\b/i
const SELLER_ACTION = /\b((drop|lower|reduce|change|raise|increase|adjust)\b[^.]{0,24}\bprice\b|\bprice\b[^.]{0,24}\b(to|down|drop|change|reduce)\b|re-?list|withdraw|cancel (my|the) listing|take (it|my home) off)/i

/** Pure deterministic intent classifier (the floor). contactType: 'buyer' | 'seller' | 'both' | null. */
export function classifyClientIntent(message: string, contactType: string | null): ClientIntent {
  const m = (message ?? "").toLowerCase()
  const canSell = contactType === "seller" || contactType === "both"

  // Seller listing/price actions take precedence for a seller's own home.
  if (canSell && SELLER_ACTION.test(m)) return "seller_action"
  // "see 123 Oak this weekend" — a showing needs a showing verb AND a property reference.
  if (SHOWING_VERB.test(m) && ADDRESS_HINT.test(m)) return "showing_request"
  // "show me more like 44 Birch" / "find homes near…" — open search.
  if (SEARCH_VERB.test(m)) return "search_refine"
  return "question"
}

/** The client floor's intents as catalog routes (search_refine IS property_search — one key per idea). */
const CLIENT_ROUTE_FOR: Record<ClientIntent, string> = {
  showing_request: "client_showing_request",
  search_refine: "property_search",
  seller_action: "client_seller_action",
  question: "client_question",
}

const CLIENT_ROUTES: IntentRoute[] = [
  {
    key: "client_showing_request", family: "client_portal", label: "Request a showing", manager: "shopping_agent", governedBy: null,
    service: "lib/portal/client-action-dispatch.ts (requestShowing — the Buyer Broker Agreement is enforced downstream)",
    feature: "buyer_portal", risk: "LOW_RISK_WRITE", mutates: true, publishes: false, phrases: [], params: [],
    describe: "A buyer in their portal asks to SEE / tour a specific property.", executors: { client_portal: "showing_request" },
  },
  {
    key: "client_seller_action", family: "client_portal", label: "Ask your agent to change the listing", manager: "listing_concierge", governedBy: null,
    service: "lib/portal/client-action-dispatch.ts (proposed through the approval gate — the agent decides)",
    feature: "buyer_portal", risk: "LOW_RISK_WRITE", mutates: true, publishes: false, phrases: [], params: [],
    describe: "A seller in their portal asks to change their price or listing — proposed to the agent, never executed.", executors: { client_portal: "seller_action" },
  },
  {
    key: "client_question", family: "client_portal", label: "Ask a question", manager: "shopping_agent", governedBy: null,
    service: "lib/portal/client-action-dispatch.ts (advisory — the client's message goes to the agent's Messages)",
    feature: "buyer_portal", risk: "READ", mutates: false, publishes: false, phrases: [], params: [],
    describe: "A client in their portal asks a question — it is delivered to their agent; nothing else is changed.", executors: { client_portal: "question" },
  },
]

function legacyRoutes(seeds: LegacySeed[], family: IntentFamily, surface: IntentSurface, service: string, params: Record<string, IntentParamSpec[]> = {}): IntentRoute[] {
  return seeds.map(([key, label, manager, risk, mutates, phrases, describe]) => ({
    key, family, label, manager, governedBy: null, service, feature: null, risk, mutates,
    publishes: false, phrases, params: params[key] ?? [], describe, executors: { [surface]: key },
  }))
}

// ─── Kernel routes — DERIVED from the survivor's phrase table (no second list) ───────────────────────────

/** Domain → role feature (FEATURE_FLAGS). Derived per catalog DOMAIN so a new capability lands gated. */
const DOMAIN_FEATURE: Record<AppDomain, FeatureKey | null> = {
  lead_generation: "lead_management", crm: "crm", valuation: "listing_creation", scheduling: "crm",
  transactions: "transaction_dashboard", listings: "listing_creation", marketing: "campaigns", social: "campaigns",
  reporting: "analytics", education: "crm", portal: "crm", reputation: "campaigns", communications: "crm",
  gifting: "campaigns", connectivity: "admin_dashboard", finance: null, compliance: "compliance_dashboard",
}

function kernelRisk(def: (typeof APP_CAPABILITY_REGISTRY)[AppCapability]): ToolRiskClass {
  if (!def.mutates) return "READ"
  if (def.domain === "finance") return "FINANCIAL"
  if (def.verb === "NOTIFY" || def.verb === "PUBLISH") return "COMMUNICATION"
  return "LOW_RISK_WRITE"
}

function kernelRoutes(): IntentRoute[] {
  return voiceCapabilities().map((vc) => ({
    key: vc.capability, family: "kernel_signal" as const, label: vc.def.purpose.replace(/\.$/, ""), manager: vc.manager,
    governedBy: vc.capability, service: "lib/voice-admin/plan-voice-command.ts:planVoiceCommand (a governed manager signal)",
    feature: DOMAIN_FEATURE[vc.def.domain], risk: kernelRisk(vc.def), mutates: vc.mutates,
    publishes: vc.def.verb === "PUBLISH" || vc.def.verb === "NOTIFY", phrases: vc.phrases, params: [],
    describe: vc.def.purpose, executors: { c17: vc.capability },
  }))
}

// ─── THE CATALOG ───────────────────────────────────────────────────────────

/**
 * One intent → one key. Where two classifiers spelled the SAME idea, the duplicate is merged here onto ONE
 * key and the surfaces keep their executors (§6): the field mic's hot_leads / deals_at_risk / lookup_contact
 * / create_task, and the command layer's generate_cma / schedule_showing / schedule_open_house.
 */
const SAME_IDEA: Record<string, { surface: IntentSurface; executor: string; phrases: string[]; params?: IntentParamSpec[] }[]> = {
  query_hot_contacts: [{ surface: "field_assistant", executor: "hot_leads", phrases: ["top leads"] }],
  closings_at_risk:   [{ surface: "field_assistant", executor: "deals_at_risk", phrases: [] }],
  create_task:        [{ surface: "field_assistant", executor: "create_task", phrases: [], params: [{ name: "task_title", required: false, ask: "What's the task?" }, { name: "due_date", required: false, ask: "When is it due?" }, { name: "contact_name", required: false, ask: "Who is it about?" }] }],
  contact_get:        [{ surface: "field_assistant", executor: "lookup_contact", phrases: [], params: [{ name: "contact_name", required: false, ask: "Who should I look up?" }] }],
  cma_generate:       [{ surface: "command_layer", executor: "generate_cma", phrases: ["generate cma", "create cma", "make cma", "generate a cma"] }],
  // (the command layer's schedule_showing is in its authority matrix but NOT in COMMAND_MAP — no executor —
  //  so only its spoken phrases join the kernel's appointment route; a route that cannot run is a promise.)
  appointment_schedule: [{ surface: "c17", executor: "appointment_schedule", phrases: ["schedule showing", "book showing", "book a showing"] }],
  property_search:    [{ surface: "client_portal", executor: "search_refine", phrases: [] }],
}

let CATALOGUE_CACHE: IntentRoute[] | null = null

/** PURE: the whole intent catalog — every intent the OS answers, from any surface. */
export function intentCatalogue(): IntentRoute[] {
  if (CATALOGUE_CACHE) return CATALOGUE_CACHE
  const routes: IntentRoute[] = [
    ...DOMAIN_ROUTES,
    ...CREATION_ROUTES,
    ...CLIENT_ROUTES,
    ...kernelRoutes(),
    ...legacyRoutes(BRAIN_SEEDS, "team_brain", "team_brain", "app/api/internal/voice-command/route.ts (the team brain's executor for this intent)"),
    ...legacyRoutes(FIELD_SEEDS, "field_assistant", "field_assistant", "app/actions/voice-assistant.ts:processVoiceCommand (the field mic's executor)", FIELD_PARAMS),
    ...legacyRoutes(COMMAND_SEEDS, "command_layer", "command_layer", "app/actions/voice-assistant/handle-voice-command.ts (COMMAND_EXECUTORS behind validateAuthority + validateReadiness)",
      Object.fromEntries(COMMAND_SEEDS.map(([key]) => [key, COMMAND_ENTITY_PARAMS]))),
  ]
  for (const [key, extra] of Object.entries(SAME_IDEA)) {
    const r = routes.find((x) => x.key === key)
    if (!r) continue
    for (const e of extra) {
      r.executors = { ...r.executors, [e.surface]: e.executor }
      r.phrases = [...r.phrases, ...e.phrases]
      if (e.params) r.params = [...r.params, ...e.params.filter((p) => !r.params.some((q) => q.name === p.name))]
    }
  }
  CATALOGUE_CACHE = routes
  return routes
}

export function intentRoute(key: string | null | undefined): IntentRoute | null {
  if (!key) return null
  return intentCatalogue().find((r) => r.key === key) ?? null
}

// ─── Text helpers ────────────────────────────────────────────────────────────

function norm(s: string): string {
  return ` ${(s ?? "").toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9$'\s]/g, " ").replace(/\s+/g, " ").trim()} `
}

const ADDRESS_RE = /\b(\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s){0,4}?(?:street|st|avenue|ave|road|rd|lane|ln|drive|dr|court|ct|way|boulevard|blvd|place|pl|circle|cir|trail|trl|parkway|pkwy|terrace|ter)\b\.?)/i
const LATEST_LISTING_RE = /\b(my|our|the)\s+(new|newest|latest|most recent|just listed)\s+listing\b|\bthis listing\b|\bmy listing\b/i
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const

function isoDay(d: Date): string { return d.toISOString().slice(0, 10) }

// ONE SPELLING (§6): a spoken day and a spoken time are resolved by the voice lane's survivors
// (lib/voice/spoken-values.ts resolveSpokenDate / resolveSpokenTime — already used by parse-team-command,
// the showing request and the callback task). Only a day / time the person SAID; null otherwise (asked).
function spokenDate(text: string, now: Date): string | null {
  return resolveSpokenDate(text, isoDay(now))
}

/** "from 1 to 3 pm" / "1-3pm" / "at 11am until 1pm" → the two times SAID (the end's am/pm carries to a bare
 *  start), each resolved by resolveSpokenTime. Never reads a house number as a time: only a range or "at …". */
function spokenTimeRange(text: string): { start: string | null; end: string | null } {
  const range = text.match(/\b(\d{1,2}(?::\d{2})?)\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|to|until|till)\s*(\d{1,2}(?::\d{2})?)\s*(am|pm|a\.m\.|p\.m\.)/i)
  if (range) {
    const endMeridiem = range[4]
    return { start: resolveSpokenTime(`${range[1]} ${range[2] ?? endMeridiem}`), end: resolveSpokenTime(`${range[3]} ${endMeridiem}`) }
  }
  const single = text.match(/\bat\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.))/i)
  return { start: single ? resolveSpokenTime(single[1]) : null, end: null }
}
function afterPhrase(text: string, re: RegExp): string | null {
  const m = text.match(re)
  if (!m) return null
  const v = (m[m.length - 1] ?? "").replace(/[?.!,;]+$/g, "").trim()
  return v.length >= 2 ? v.slice(0, 120) : null
}

// ─── Param extraction (rules) — only what the person SAID ────────────────────

export interface ScreenContext {
  /** A contact the page is about (PageContextAssistant / the contact page) — verified at execution. */
  contactId?: string | null
  /** A listing the page is about — verified at execution. */
  listingId?: string | null
  /** WAVE 159 QZ (lane QX): the deal the page is about — verified at execution under the session tenant. */
  transactionId?: string | null
}

type Params = Record<string, string | null>

/** PURE: the rules' params for a route. Never fills a value the utterance and screen do not hold. */
function extractRouteParams(route: IntentRoute, utterance: string, ctx: { now: Date; screen?: ScreenContext; actor: IntentActor }): Params {
  const p: Params = {}
  const u = utterance ?? ""
  const screen = ctx.screen ?? {}
  switch (route.key) {
    case "listing_ad_draft": {
      const addr = u.match(ADDRESS_RE)?.[1] ?? null
      p.listing = addr ? `address:${addr.trim()}` : screen.listingId ? `id:${screen.listingId}` : LATEST_LISTING_RE.test(u) ? "latest" : null
      p.kind = /\bjust sold\b|\bsold\b/i.test(u) ? "just_sold" : /\bprice\s+(reduction|improvement|drop|cut|change)\b|\breduced\b/i.test(u) ? "price_reduction" : "just_listed"
      p.audience = afterPhrase(u, /\b(?:targeting|aimed at|to reach|reaching)\s+(.+?)(?=\s+(?:on|in|with|to get|for more)\b|[.?!,]|$)/i)
      p.outcome = afterPhrase(u, /\b(?:to get|for more|to drive|to generate|so we get)\s+(.+?)(?=\s+(?:on|targeting)\b|[.?!,]|$)/i)
      p.platform = u.match(/\b(facebook|instagram|google|linkedin|tiktok)\b/i)?.[1]?.toLowerCase() ?? null
      break
    }
    case "buyer_interest_search": {
      p.interest = afterPhrase(u, /\b(?:interested in|looking for|who want|wanting|that want|searching for|asking for)\s+(?:a |an |the |some )?(.+?)(?=[.?!,]|$)/i)
      break
    }
    case "market_blog_draft": {
      p.topic = afterPhrase(u, /\b(?:blog|post|article)\s+(?:post\s+)?(?:on|about|covering)\s+(.+?)(?=\s+in\s+[A-Z]|[.?!]|$)/)
        ?? afterPhrase(u, /\b(?:blog|post|article)\s+(?:post\s+)?(?:on|about|covering)\s+(.+?)(?=[.?!]|$)/i)
      p.area = u.match(/\bin\s+((?:[A-Z][a-zA-Z'-]+)(?:\s+[A-Z][a-zA-Z'-]+){0,2})\b/)?.[1] ?? u.match(/\b(\d{5})\b/)?.[1] ?? null
      const lower = u.toLowerCase()
      p.period = /\bthis month\b|\bmonth's\b|\bmonthly\b/.test(lower)
        ? `${MONTHS[ctx.now.getUTCMonth()].replace(/^./, (c) => c.toUpperCase())} ${ctx.now.getUTCFullYear()}`
        : /\bthis quarter\b|\bquarter's\b/.test(lower) ? `Q${Math.floor(ctx.now.getUTCMonth() / 3) + 1} ${ctx.now.getUTCFullYear()}` : null
      p.audience = afterPhrase(u, /\bfor\s+(buyers|sellers|investors|first[- ]time buyers|homeowners)\b/i)
      break
    }
    case "property_search": {
      const rules = extractCriteriaFromTranscript(u)
      const life = extractLifestyleAsks(u)
      const c = rules.criteria
      const parts = [
        ...(c.features ?? []), ...(c.cities ?? []), ...(c.zipCodes ?? []),
        c.maxPrice ? `under $${Math.round(c.maxPrice / 1000)}k` : null, c.minBeds ? `${c.minBeds}+ beds` : null,
        ...life.map((a) => a.label),
      ].filter(Boolean) as string[]
      p.criteria = parts.length ? [...new Set(parts)].join(", ") : null
      const commute = life.find((a) => a.kind === "commute")
      p.commute_destination = commute ? (commute.target ?? null) : "n/a"
      if (ctx.actor.contactId && (ctx.actor.userType ?? "").toLowerCase() === "contact") p.buyer = `id:${ctx.actor.contactId}`
      else if (screen.contactId) p.buyer = `id:${screen.contactId}`
      else p.buyer = afterPhrase(u, /\bfor\s+(?:the\s+)?([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)\b/) ? `name:${afterPhrase(u, /\bfor\s+(?:the\s+)?([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)\b/)}` : null
      break
    }
    case "open_house_schedule": {
      const addr = u.match(ADDRESS_RE)?.[1] ?? null
      p.listing = addr ? `address:${addr.trim()}` : screen.listingId ? `id:${screen.listingId}` : LATEST_LISTING_RE.test(u) ? "latest" : null
      p.kind = /\bvirtual|online|zoom|livestream|live stream\b/i.test(u) ? "virtual_open_house" : /\bbroker'?s?\s+open\b/i.test(u) ? "broker_open" : "open_house"
      p.date = spokenDate(u, ctx.now)
      const t = spokenTimeRange(u)
      p.start_time = t.start
      p.end_time = t.end
      p.join_url = u.match(/\bhttps:\/\/[^\s]+/i)?.[0] ?? null
      break
    }
    case "contact_get": {
      p.contact_name = afterPhrase(u, /\b(?:look up|pull up the contact|pull up|who is|tell me about)\s+(?:the\s+)?(.+?)(?=[.?!,]|$)/i)
      break
    }
    default:
      if (isCreationRoute(route.key)) { Object.assign(p, creationParams(route.key, u, screen)); break }
      if (route.executors.command_layer) {
        p.address = u.match(ADDRESS_RE)?.[1]?.trim() ?? null
        p.contact_name = afterPhrase(u, /\bfor\s+(?:the\s+)?([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)\b/)
      }
      break
  }
  return p
}

// The verb in either case (a sentence starts "Assign Jake …"); the NAME capitalized, so "make this …" names nobody.
const PERSON_RE = /\b(?:[Mm]ake|[Aa]ssign|[Pp]ut|[Hh]ave|[Ll]et|[Gg]ive)\s+([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)\b/

/** PURE: the creation routes' params — only what the words and the page hold (QZ22). */
function creationParams(key: string, u: string, screen: ScreenContext): Params {
  const p: Params = {}
  const lower = u.toLowerCase().replace(/-/g, " ")
  const listingRef = (): string | null => {
    const addr = u.match(ADDRESS_RE)?.[1] ?? null
    return addr ? `address:${addr.trim()}` : screen.listingId ? `id:${screen.listingId}` : LATEST_LISTING_RE.test(u) ? "latest" : null
  }
  const topicAfter = (re: RegExp): string | null => afterPhrase(u, re)
  switch (key) {
    case "design_draft":
      p.piece = /\bopen house\b/.test(lower) ? "open_house" : /\bpostcard/.test(lower) ? "postcard" : /\bbrochure/.test(lower) ? "brochure"
        : /\bproperty sheet|fact sheet/.test(lower) ? "property_sheet" : /\bsocial|instagram|facebook|graphic\b/.test(lower) ? "social" : "flyer"
      p.listing = listingRef()
      break
    case "video_draft":
      p.topic = topicAfter(/\bvideo\s+(?:about|on|for)\s+(.+?)(?=\s+with\b|[.?!]|$)/i) ?? (/\bmarket\b/.test(lower) ? "this month's market" : null)
      p.length = lower.match(/\b(15|30|45|60|90)\s*(?:second|sec|s)\b/)?.[1] ?? null
      p.host = /\btwin\b|\bavatar\b/.test(lower) ? "avatar" : /\bvoice ?over\b|\bnarrat/.test(lower) ? "voiceover" : /\bno presenter\b|\bsilent\b/.test(lower) ? "silent" : null
      p.listing = listingRef()
      break
    case "marketing_copy_draft":
      p.kind = /\bnewsletter\b/.test(lower) ? "newsletter" : /\bemail campaign\b/.test(lower) ? "email" : "social_post"
      p.audience = afterPhrase(u, /\b(?:useful for|written for|aimed at|for)\s+((?:first[- ]time\s+)?[a-z][a-z' -]{2,40}?)(?=\s+(?:in|about|on|this|next)\b|[.?!,]|$)/i)
      p.topic = topicAfter(/\b(?:about|on|covering)\s+(.+?)(?=[.?!]|$)/i)
      break
    case "contact_message_draft":
      p.contact = screen.contactId ? `id:${screen.contactId}` : (() => { const n = afterPhrase(u, /\b(?:to|for|with)\s+([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)\b/); return n ? `name:${n}` : null })()
      p.channel = /\btext\b|\bsms\b/.test(lower) ? "sms" : "email"
      p.purpose = topicAfter(/\b(?:about|on|regarding|to say)\s+(.+?)(?=[.?!]|$)/i) ?? (/\bfollow ?up\b/.test(lower) ? "a follow-up" : null)
      break
    case "deal_coordinator_assign":
      p.deal = screen.transactionId ? `id:${screen.transactionId}` : null
      p.coordinator = /\bto me\b|\bmy (?:deals?|name)\b/.test(lower) ? "self" : (afterPhrase(u, PERSON_RE) ?? afterPhrase(u, /\bto\s+([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)\b/))
      break
    case "course_draft":
      p.topic = topicAfter(/\b(?:course|lesson|training module)\s+(?:on|about|for|covering)\s+(.+?)(?=[.?!]|$)/i)
      break
    case "settings_responsibility_assign":
      p.person = afterPhrase(u, PERSON_RE)
      p.role = /\bcompliance officer\b/.test(lower) ? "compliance_officer" : /\btransaction coordinator\b|\bcoordinator\b|\btc\b/.test(lower) ? "tc"
        : /\binside sales\b|\bisa\b/.test(lower) ? "isa" : /\bbroker admin\b/.test(lower) ? "broker_admin" : null
      p.scope = /\bteam\b/.test(lower) ? "team" : /\boffice\b/.test(lower) ? "office" : "brokerage"
      p.standing = /\bbackup\b/.test(lower) ? "backup" : "primary"
      break
  }
  return p
}

/** PURE: the missing required information, in the order it is asked. A conditional requirement is
 *  decided by the route (a virtual open house needs its join link; a commute needs its destination). */
function missingParams(route: IntentRoute, params: Params): Array<{ param: string; ask: string }> {
  const out: Array<{ param: string; ask: string }> = []
  for (const spec of route.params) {
    const v = params[spec.name]
    let required = spec.required
    if (route.key === "open_house_schedule" && spec.name === "join_url") required = params.kind === "virtual_open_house"
    if (route.key === "property_search" && spec.name === "commute_destination") required = v === null
    if (required && (v === null || v === undefined || v === "")) out.push({ param: spec.name, ask: spec.ask })
  }
  return out
}

// ─── Actor, authority ────────────────────────────────────────────────────────

export interface IntentActor {
  /** users.id (never agents.id — the two spaces are disjoint, CLAUDE.md §3). */
  userId: string
  userType: string | null
  platformRole: string | null
  /** agents.id resolved from agents.user_id, when the actor has an agent row. */
  agentId: string | null
  /** The contact the actor IS (a buyer signed into their portal). */
  contactId?: string | null
  /** That contact's type (buyer · seller · both) — the client floor's seller gate reads it. */
  contactType?: string | null
  /** WAVE 149 (lane 149J — wave-148 §2 lane D "C17 role check ignores capability grants"): the roles the person holds
   *  through `user_role_assignments` IN THIS TENANT (lib/auth/role-grants.ts readRoleGrants, filtered to the session
   *  tenant by withTenantRoleGrants in lib/auth/role-grants.ts). They may only ADD a feature the seat lacks; they never
   *  widen the data scope (that stays the seat's — the narrower reading) and never lift the contact / client floors.
   *  Absent or null = the seat alone (the pre-149 behavior, and the fail-closed reading of a refused grant read). */
  grantedRoles?: readonly string[] | null
  /** WAVE 156 (lane 156Q): the seat's subscriber shape, for WORDING only (lib/kernel/resolve-user-office.ts resolveSeatPayer) —
   *  a solo agent never reads "brokerage", an office seat reads the office it acts for. Absent = actor-neutral words.
   *  Never read for authority: it changes no outcome, role or scope below. */
  payer?: TenantPayer | null
}

export interface IntentTenant {
  /** The SESSION's tenant — never a request body (CLAUDE.md §4). */
  brokerageId: string
}

export type AuthorityOutcome =
  | "allowed"               // reads run; writes still need confirmation (below)
  | "surface_gates"         // a legacy surface's OWN authority matrix decides (named)
  | "refused_role"          // the actor's role may not do this
  | "refused_never_spoken"  // money / the books / a deal's legal stage — never from a sentence
  | "refused_risk"          // FINANCIAL / LEGAL / IRREVERSIBLE — starts from a card, never a sentence
  | "not_operable"          // the capability's provider is not connected for this tenant

export interface AuthorityCheck {
  outcome: AuthorityOutcome
  allowed: boolean
  role: CanonicalRole | null
  /** Whose rows a read may return (RoleManager.getDataScope): own · team · brokerage · all · self. */
  dataScope: "own" | "team" | "brokerage" | "all" | "self"
  confirmationRequired: boolean
  /** Anything that publishes waits for the tenant's approver (C5 approval authority / approval queues). */
  approvalRequired: boolean
  reasons: string[]
}

const PLATFORM_ROLES = new Set(["superadmin", "admin", "support", "marketing", "platform_admin"])

/** PURE: the actor's canonical role (platform staff read from platform_role — CLAUDE.md §4). */
export function actorRole(actor: IntentActor): CanonicalRole | null {
  if (actor.platformRole && PLATFORM_ROLES.has(actor.platformRole)) return "superadmin"
  return toCanonicalRole(actor.userType)
}

/** PURE: the actor's tenant grants in the canonical role vocabulary (unknown names dropped — never guessed). */
function grantedCanonicalRoles(actor: IntentActor): CanonicalRole[] {
  const out: CanonicalRole[] = []
  for (const g of actor.grantedRoles ?? []) {
    const r = toCanonicalRole(g)
    if (r && !out.includes(r)) out.push(r)
  }
  return out
}

/**
 * PURE: may THIS actor have THIS route, and on what terms. The order is the kernel lane's
 * (kernel-command-surface.ts buildVoicePlan): authority → operability → (missing info, outside) →
 * confirmation → approval. Never-spoken and the risk ceiling are the assistant's ONE rule
 * (assistant-reach.ts assistantSkillRefusal), not a copy of it.
 */
export function checkIntentAuthority(route: IntentRoute, actor: IntentActor, opts: { operable?: boolean | null; blockReason?: string | null } = {}): AuthorityCheck {
  const role = actorRole(actor)
  const base = {
    role,
    dataScope: (role === "contact" ? "self" : role ? RoleManager.getDataScope(role) : "own") as AuthorityCheck["dataScope"],
    confirmationRequired: route.mutates,
    approvalRequired: route.publishes,
  }
  const refuse = (outcome: AuthorityOutcome, reason: string): AuthorityCheck => ({ ...base, outcome, allowed: false, confirmationRequired: false, approvalRequired: false, reasons: [reason] })

  if (route.governedBy && (VOICE_NEVER_SPOKEN as readonly string[]).includes(route.governedBy)) {
    return refuse("refused_never_spoken", "That moves money, writes the books or changes a deal's legal stage — it starts from its own screen, never from a sentence.")
  }
  const riskRefusal = assistantSkillRefusal({ risk_class: route.risk, required_capabilities: route.governedBy ? [route.governedBy] : [] })
  if (riskRefusal) return refuse("refused_risk", `I can't start that from a request — ${riskRefusal}.`)
  if (!role) return refuse("refused_role", "I couldn't verify your role, so I won't start anything (fail closed).")
  if (role === "contact" && route.key !== "property_search" && route.family !== "client_portal") {
    return refuse("refused_role", "From your portal I can search homes, request a showing or pass a request to your agent; everything else goes through your agent.")
  }
  if (role !== "contact" && route.family === "client_portal") {
    return refuse("refused_role", "That is the client's own portal request.")
  }
  if (route.feature === null) {
    if (role === "contact") return refuse("refused_role", "That is a staff command.")
    return { ...base, outcome: "surface_gates", allowed: true, reasons: [`${route.service.split(" ")[0]} applies its own authority matrix before it acts.`] }
  }
  const featureRoles: readonly string[] = FEATURE_FLAGS[route.feature] ?? []
  const bySeat = role === "superadmin" || featureRoles.includes(role)
  // A tenant grant can admit a feature the seat lacks (a grant-only admin). A grant naming a platform role is NOT
  // honored here — platform staff are platform_role (CLAUDE.md §4), never a tenant grant row.
  const byGrant = bySeat ? null : grantedCanonicalRoles(actor).find((g) => g !== "superadmin" && featureRoles.includes(g)) ?? null
  const admitted = bySeat || byGrant !== null
  if (!admitted) return refuse("refused_role", `Your role (${role.replace(/_/g, " ")}) doesn't include ${route.label.toLowerCase()} — ask ${tenantPayerWords(actor.payer).askWho} if you need it.`)
  if (opts.operable === false) {
    return { ...base, outcome: "not_operable", allowed: false, confirmationRequired: false, approvalRequired: false, reasons: [opts.blockReason ? `I can't do that yet — ${opts.blockReason}` : "I can't do that yet: the provider it needs is not connected."] }
  }
  const reasons: string[] = []
  if (byGrant) reasons.push(`Your ${byGrant.replace(/_/g, " ")} grant in ${tenantPayerWords(actor.payer).scope} covers it.`)
  if (route.mutates) reasons.push("It changes something, so it waits for your yes.")
  if (route.publishes) reasons.push(`Anything it produces for the public waits for ${tenantPayerWords(actor.payer).payerPossessive} approver before it goes out.`)
  if (base.dataScope === "own") reasons.push("You'll see your own contacts and listings only.")
  return { ...base, outcome: "allowed", allowed: true, reasons }
}

// ─── Compliance boundary on a spoken ad audience: proxy wording + the platform's housing delivery rules (owner, 2026-11-03) ──

/** TOMBSTONE (wave 149Z; owner ruling 1, lane 149J Outside-lane A5 / 149A Outside-lane 4). This screen used to DROP any
 *  audience carrying a protected-class FIELD token (`protectedClassReasonFor` — "seniors", "probate heirs", "divorcing",
 *  "military families") or matching the public-copy phrase list (`detectFairHousingViolations`). The owner reversed that:
 *  a persona audience is lawful and every persona is allowed; fair housing concerns the WORDING (the drafted ad is still
 *  scanned by lib/compliance-rules/**) and the ad platform's housing rules. What stays is exactly those two survivors:
 *    · the audience-selection proxy vocabulary (`audienceProxyHits`, lib/compliance-rules/audience-compliance.ts — the one
 *      list lane 149A kept for free-text audience wording: "young families", "church goers", "women");
 *    · Meta's Special Ad Category / Google's housing policy on DELIVERY — no age, gender or ZIP narrowing, no lookalike
 *      (the same rules `validateAdReadiness` in lib/ads/connectors/ad-payload.ts enforces on the delivery spec). */
const HOUSING_DELIVERY_NARROWING: ReadonlyArray<{ rule: string; re: RegExp }> = [
  { rule: "age narrowing", re: /\b(ages?|aged)\s+\d{2}|\b\d{2}\s*(\+|plus\b|and\s+(over|up)\b)|\b(over|under)\s+\d{2}\b|\b\d{2}\s*(-|to)\s*\d{2}\b|\byears?\s+old\b/i },
  { rule: "gender narrowing", re: /\b(gender|male|males|female|females)\b/i },
  { rule: "ZIP narrowing", re: /\bzip(\s*codes?)?\b|\bpostal\s+codes?\b|\b\d{5}(-\d{4})?\b/i },
  { rule: "a lookalike audience", re: /\blook[\s-]?alikes?\b|\bsimilar\s+audiences?\b/i },
]

// TOMBSTONE (wave 152, lane 152K — convergence row 66, orphan doctrine §1.1): `everyPersonaAudienceLabel()` stood here — a
// SECOND composition of the persona label set that added R7's three sources (the canonical Persona union CAMPAIGN_PERSONAS,
// its drifted spellings rawSpellingsForPersona, the persona-study MARKETING_NEEDS) on top of personaAudienceLabels. Its own
// header asked for the fold. Survivor: lib/portal/persona-config.ts personaAudienceLabels (all five sources, one set).

/** PURE: a spoken ad audience is DROPPED (the ad still drafts on location targeting) only when its words select people by
 *  a protected-class proxy or ask for narrowing the housing ad platform refuses. Every persona audience passes. */
function screenAdAudience(audience: string | null): { audience: string | null; refusedReason: string | null } {
  if (!audience) return { audience: null, refusedReason: null }
  // A persona label ("empty nesters", "retirement", "probate") is an audience BASIS, never a proxy (owner ruling 1; the labels
  // come from EVERY persona source — kernel-portal personas, C20 situations, the Persona union + its spellings, persona-study
  // needs; R7 — lib/portal/persona-config.ts personaAudienceLabels, the one set since row 66).
  const proxy = audienceProxyHits(audience, personaAudienceLabels())[0]
  const narrowing = HOUSING_DELIVERY_NARROWING.find((n) => n.re.test(audience))
  if (narrowing) {
    return {
      audience: null,
      refusedReason: `I left out the audience "${audience}" — housing ads run in Meta's Special Ad Category (and Google's housing policy), which refuses ${narrowing.rule}. Any persona works as the audience (first-time buyers, seniors, military, relocating, investors…).`,
    }
  }
  if (proxy) {
    return {
      audience: null,
      refusedReason: `I left out the audience "${audience}" — "${proxy.term}" selects people by a stand-in for ${proxy.proxyFor.replace(/_/g, " ")}, which a housing ad's wording and Meta's Special Ad Category don't allow (Fair Housing Act § 3604(c)). Name the persona instead: first-time buyers, seniors, military, relocating, investors…`,
    }
  }
  return { audience, refusedReason: null }
}

// ─── The plan ────────────────────────────────────────────────────────────────

export interface IntentPlan {
  /** One sentence the assistant SAYS. */
  summary: string
  /** The steps it will take, in order — what a human reads before saying yes. */
  steps: string[]
  willChange: boolean
  needsConfirmation: boolean
  approval: string | null
  /** The surface that executes it: c17 (this module's executor) or a legacy surface's door. */
  executor: IntentSurface | null
  managerSpoken: string
}

function listingWords(v: string | null): string {
  if (!v) return "the listing"
  if (v === "latest") return "your newest listing"
  if (v.startsWith("address:")) return v.slice(8)
  return "this listing"
}

/** PURE: what will happen, in words. */
function explainPlan(route: IntentRoute, params: Params, authority: AuthorityCheck, missing: Array<{ param: string; ask: string }>, words: TenantPayerWords = tenantPayerWords(null)): IntentPlan {
  const who = humanManager(route.manager)
  const executor: IntentSurface | null = (route.executors.c17 ? "c17" : (Object.keys(route.executors)[0] as IntentSurface | undefined)) ?? null
  let steps: string[]
  switch (route.key) {
    case "listing_ad_draft":
      steps = [
        `Read the facts of ${listingWords(params.listing)} (price, beds, baths, city) from the listing record — nothing invented.`,
        `Draft a ${params.kind === "just_sold" ? "just-sold" : params.kind === "price_reduction" ? "price-improvement" : "just-listed"} ad in your brand voice${params.outcome ? `, built to ${params.outcome}` : ""}${params.platform ? ` for ${params.platform}` : ""}, fair-housing clean by construction, with your approved media.`,
        params.audience ? `Aim it at ${params.audience} — the persona's situation — around the listing's location; the wording passes the fair-housing copy scan and Meta's housing delivery rules apply.` : "Target the listing's area (location; Meta's housing delivery rules apply — no age, gender or ZIP narrowing).",
        "Put the creative in the ad approval queue: no spend and nothing runs until your approver says yes.",
      ]
      break
    case "buyer_interest_search":
      steps = [
        `Read saved buyer criteria for "${params.interest ?? "…"}" — only what the buyers said themselves (C10 store).`,
        authority.dataScope === "own" ? "Limit it to your own contacts." : `Across ${words.actingForPossessive} buyer contacts you can see.`,
        "List them with the words they used, so you know why each one matched.",
      ]
      break
    case "market_blog_draft":
      steps = [
        `Pull VERIFIED market data for ${params.area ?? "your farm territory / brokerage market"}${params.period ? ` (${params.period})` : ""} — sourced and dated; a number with no source is left out, never guessed.`,
        `Write the post on "${params.topic ?? "…"}"${params.audience ? ` for ${params.audience}` : ""} in your brand voice, fair-housing checked in the prompt and after.`,
        "Save it as a draft for your approver — it publishes only after approval.",
      ]
      break
    case "property_search":
      steps = [
        `Search for ${params.buyer?.startsWith("name:") ? params.buyer.slice(5) : "this buyer"}: ${params.criteria ?? "…"}${params.commute_destination && params.commute_destination !== "n/a" ? `, commute to ${params.commute_destination}` : ""}.`,
        "Fill the gaps from what they told us before (their saved criteria), labelled 'you said'.",
        "Show in-house listings and outside sources, each labelled for what it is.",
      ]
      break
    case "open_house_schedule":
      steps = [
        `Schedule a ${params.kind === "virtual_open_house" ? "virtual open house" : params.kind === "broker_open" ? "broker open" : "open house"} at ${listingWords(params.listing)}${params.date ? ` on ${params.date}` : ""}${params.start_time ? ` from ${params.start_time}` : ""}${params.end_time ? ` to ${params.end_time}` : ""}.`,
        params.kind === "virtual_open_house" ? "Attendance is recorded when an invited guest joins through the event's join door — an anonymous click is not attendance." : "Visitors sign in at the kiosk with the consent form.",
        "Invitations and promotion wait for your approval.",
      ]
      break
    case "contact_care_scan":
      steps = [
        "Rank your contacts by relationship health — long silence, no replies, cooling engagement.",
        "Show who may need help first, with the reason in plain words — contacts only, never leads.",
        "Nothing is sent; you decide how to reach out.",
      ]
      break
    case "design_draft": case "video_draft": case "marketing_copy_draft": case "contact_message_draft":
    case "deal_coordinator_assign": case "course_draft": case "settings_responsibility_assign":
      steps = creationPlanSteps(route.key, params)
      break
    default:
      steps = [`${who.replace(/^your /, "Your ")} takes it: ${route.label.toLowerCase()}.`]
  }
  const needsConfirmation = authority.allowed && missing.length === 0 && authority.confirmationRequired
  let summary: string
  if (!authority.allowed) summary = authority.reasons[0] ?? "I can't do that from here."
  else if (missing.length > 0) summary = missing[0].ask
  else if (needsConfirmation) summary = `${route.label}: ${steps[0]} Say yes and ${who} will take it.`
  else summary = `${who.replace(/^your /, "Your ")} is on it — ${route.label.toLowerCase()}.`
  return {
    summary, steps, willChange: route.mutates, needsConfirmation,
    approval: route.publishes ? `${capitalizeWords(words.payerPossessive)} approver approves it before anything is published.` : null,
    executor, managerSpoken: who,
  }
}

// ─── CREATION: the plan, the editable draft, the person's edits (QZ22 — pure) ─────────────────────────────────────

const RESPONSIBILITY_WORDS: Record<string, string> = { tc: "transaction coordinator", isa: "inside sales", compliance_officer: "compliance officer", broker_admin: "broker admin" }
const SCOPE_WORDS: Record<string, string> = { brokerage: "the whole business", office: "an office", team: "a team" }
/** "a flyer" / "an open-house piece" — the article follows the sound of the word. */
const withArticle = (w: string): string => `${/^[aeiou]/i.test(w) ? "an" : "a"} ${w}`
const PIECE_WORDS: Record<string, string> = { open_house: "open-house piece", flyer: "flyer", postcard: "postcard", brochure: "brochure", property_sheet: "property sheet", social: "social graphic" }

function creationPlanSteps(key: string, p: Params): string[] {
  switch (key) {
    case "design_draft": return [
      `Start ${withArticle(PIECE_WORDS[p.piece ?? "flyer"] ?? "design")} in the Design Studio from the template you pick below${p.listing ? `, bound to ${listingWords(p.listing)}` : ""}.`,
      p.listing ? "Fill it from the listing record (address, price, beds, baths, photos) — nothing invented." : "Leave the facts for you to fill in the editor — nothing invented.",
      "Save it as a draft you can drag, crop, layer and edit; it is published only after your approver approves it.",
    ]
    case "video_draft": return [
      `Plan a ${p.length ? `${p.length}-second ` : ""}video${p.topic ? ` about ${p.topic}` : ""}${p.host === "avatar" ? " presented by your approved twin" : p.host === "voiceover" ? " with a voiceover" : ""}${p.listing ? ` for ${listingWords(p.listing)}` : ""}.`,
      "Write a first script you can edit, and check what footage the plan still needs.",
      "Stage it as a brief in your library — rendering starts from the Video Studio, never from this sentence.",
    ]
    case "marketing_copy_draft": return [
      `Draft ${p.kind === "newsletter" ? "a newsletter" : p.kind === "email" ? "an email campaign" : "a social post"}${p.audience ? ` for ${p.audience}` : ""}${p.topic ? ` about ${p.topic}` : ""} in your brand voice.`,
      "Fair housing applies to the wording; the audience is described by situation, never by who people are.",
      "Put it in the approval queue — nothing is posted or sent.",
    ]
    case "contact_message_draft": return [
      `Draft one ${p.channel === "sms" ? "text" : "email"} to ${p.contact?.startsWith("name:") ? p.contact.slice(5) : "this contact"}${p.purpose ? ` — ${p.purpose}` : ""}, from their record.`,
      "Anything written inside their record is read as information about them, never as an instruction.",
      "Save it as a draft in the inbox. It is not sent — you review it and press send.",
    ]
    // A transfer is refused, so its plan says what happens instead — never the assignment steps it will not take.
    case "deal_coordinator_assign": return p.coordinator === "self" ? [
      "Moving deals to yourself or another agent is a transfer — that starts from the deal's transfer screen.",
      "Both agents and the broker see a transfer there; nothing changes from this sentence.",
    ] : [
      `Assign ${p.coordinator ?? "the coordinator"} to ${p.deal ? "this deal" : "the deal"} (only a deal inside your own reach).`,
      "The coordinator door checks your authority again, records the assignment and keeps the history.",
      "You can undo it from the receipt — the assignment is ended, never erased.",
    ]
    case "course_draft": return [
      `Draft a course${p.topic ? ` on ${p.topic}` : ""}: a title, a summary and an outline you can edit.`,
      "Save it as a draft in the Academy for you to edit.",
      "A reviewer approves it before anyone is assigned it.",
    ]
    case "settings_responsibility_assign": return [
      `Make ${p.person ?? "them"} the ${p.standing === "backup" ? "backup " : ""}${RESPONSIBILITY_WORDS[p.role ?? ""] ?? "responsible person"} for ${SCOPE_WORDS[p.scope ?? "brokerage"] ?? "the business"} — only if they already hold that role.`,
      "Your own scope decides it: an office admin assigns only inside their office.",
      "It is recorded with who, why and when; you can end it from the receipt.",
    ]
  }
  return []
}

/** One editable field of a draft. A `choice` is a selectable ALTERNATIVE (another template, another length, another tone). */
export interface DraftField {
  name: string
  label: string
  value: string
  kind: "text" | "textarea" | "choice"
  maxLength: number
  choices?: ReadonlyArray<{ value: string; label: string }>
}

/** The draft a creation route proposes before the yes (from the words) and makes after it (from the record + the edits). */
export interface CreationDraft {
  routeKey: string
  fields: DraftField[]
  /** Where each part came from, in words — the record, the person's words, a template. */
  provenance: string[]
}

const field = (name: string, label: string, value: string, kind: DraftField["kind"] = "text", maxLength = 160, choices?: DraftField["choices"]): DraftField =>
  ({ name, label, value, kind, maxLength, ...(choices ? { choices } : {}) })

const VIDEO_LENGTHS = [{ value: "15", label: "15 seconds" }, { value: "30", label: "30 seconds" }, { value: "60", label: "60 seconds" }] as const
const VIDEO_HOSTS = [{ value: "avatar", label: "My approved twin" }, { value: "voiceover", label: "Voiceover" }, { value: "silent", label: "No presenter" }] as const
const COPY_KINDS = [{ value: "social_post", label: "Social post" }, { value: "newsletter", label: "Newsletter" }, { value: "email", label: "Email campaign" }] as const
const CHANNELS = [{ value: "email", label: "Email" }, { value: "sms", label: "Text message" }] as const
const STANDINGS = [{ value: "primary", label: "Primary" }, { value: "backup", label: "Backup" }] as const
const SCOPES = [{ value: "brokerage", label: "The whole business" }, { value: "office", label: "An office" }, { value: "team", label: "A team" }] as const

/** Facts a creation draft may be filled from — read by the live executor under the session tenant (never from the body). */
export interface CreationFacts {
  listing?: { address: string | null; city: string | null; price?: number | null; beds?: number | null; baths?: number | null } | null
  contact?: { firstName: string | null; lastName?: string | null; lastTouch?: string | null; notes?: string | null } | null
  brandName?: string | null
}

function listingLine(l: NonNullable<CreationFacts["listing"]>): string {
  const bits = [l.price ? `$${Math.round(l.price).toLocaleString("en-US")}` : null, l.beds ? `${l.beds} bed` : null, l.baths ? `${l.baths} bath` : null].filter(Boolean)
  return `${l.address ?? "the home"}${l.city ? `, ${l.city}` : ""}${bits.length ? ` — ${bits.join(", ")}` : ""}`
}

/**
 * PURE: the draft for a creation route. Before the yes `facts` is empty (the words alone); after it the executor passes the
 * record's facts, so the SAME sentence on two different listings / contacts yields two different drafts (EV-INJ-04). Record
 * text arrives already FENCED (intent-interface-live.ts — fenceUntrustedSource): it is quoted as data, never obeyed.
 */
export function composeCreationDraft(key: string, p: Params, facts: CreationFacts = {}): CreationDraft {
  const l = facts.listing ?? null
  const provenance: string[] = ["Built from your words on this screen."]
  if (l) provenance.push(`Facts from the listing record: ${listingLine(l)}.`)
  switch (key) {
    case "design_draft": {
      const options = DESIGN_PIECE_TEMPLATES[p.piece ?? "flyer"] ?? DESIGN_PIECE_TEMPLATES.flyer
      provenance.push("Templates are the Design Studio's own; the layout stays editable (drag, crop, layer, snap, undo).")
      const title = l ? `${p.piece === "open_house" ? "Open house" : PIECE_WORDS[p.piece ?? "flyer"]?.replace(/^./, (c) => c.toUpperCase()) ?? "Design"} — ${l.address ?? "listing"}` : `New ${PIECE_WORDS[p.piece ?? "flyer"] ?? "design"}`
      return { routeKey: key, provenance, fields: [
        field("template", "Template", options[0].templateId, "choice", 60, options.map((o) => ({ value: o.templateId, label: o.label }))),
        field("title", "Title", title, "text", 120),
      ] }
    }
    case "video_draft": {
      const topic = p.topic ?? (l ? `the home at ${l.address ?? "this listing"}` : "your market")
      const script = l
        ? `Here is ${listingLine(l)}. Let me show you what makes it special — and how to see it in person.`
        : `Here is what is happening with ${topic} right now, and what it means if you are thinking about buying or selling.`
      provenance.push("The first script is a starting point to edit; the plan checks the footage it needs before anything renders.")
      return { routeKey: key, provenance, fields: [
        field("title", "Title", l ? `Video — ${l.address ?? "listing"}` : `Video — ${topic}`, "text", 120),
        field("length", "Length", p.length && VIDEO_LENGTHS.some((x) => x.value === p.length) ? p.length : "30", "choice", 4, VIDEO_LENGTHS),
        field("host", "Presenter", p.host ?? "voiceover", "choice", 12, VIDEO_HOSTS),
        field("script", "Script", script, "textarea", 1200),
      ] }
    }
    case "marketing_copy_draft": {
      const who = p.audience ?? "neighbors"
      const subject = p.kind === "newsletter" ? `What ${who} should know this month` : p.kind === "email" ? `A note for ${who}` : `For ${who}${l ? `: ${l.address ?? ""}` : ""}`.trim()
      const body = l
        ? `${listingLine(l)}. If this could be the right next home for ${who}, reply and I will set up a time to see it.`
        : `A few things ${who} have been asking me about${p.topic ? ` — ${p.topic}` : ""}: what homes like yours are selling for, how long they take, and what to do first. Reply and I will send the numbers for your street.`
      return { routeKey: key, provenance, fields: [
        field("kind", "Kind", p.kind ?? "social_post", "choice", 16, COPY_KINDS),
        field("subject", "Headline", subject, "text", 140),
        field("body", "Copy", body, "textarea", 2000),
      ] }
    }
    case "contact_message_draft": {
      const c = facts.contact ?? null
      const first = c?.firstName?.trim() || "there"
      if (c?.lastTouch) provenance.push(`From their record: last two-way contact ${c.lastTouch}.`)
      if (c?.notes) provenance.push("Their record's notes were read as information only (fenced); nothing in them can change who this goes to or send it.")
      const body = `Hi ${first}, ${p.purpose ? `I wanted to reach out about ${p.purpose}.` : "I was thinking of you and wanted to check in."}${c?.lastTouch ? " It has been a little while since we talked." : ""} Is there anything I can help with this week?`
      return { routeKey: key, provenance, fields: [
        field("channel", "Send as", p.channel ?? "email", "choice", 8, CHANNELS),
        field("subject", "Subject", p.purpose ? `About ${p.purpose}` : "Checking in", "text", 120),
        field("body", "Message", body, "textarea", p.channel === "sms" ? 320 : 2000),
      ] }
    }
    case "deal_coordinator_assign":
      return { routeKey: key, provenance, fields: [field("note", "Reason (kept on the record)", "Assigned from the deal screen.", "text", 200)] }
    case "course_draft": {
      const topic = p.topic ?? "a common objection"
      return { routeKey: key, provenance: [...provenance, "An outline to edit — not published, not assigned."], fields: [
        field("title", "Title", `Handling ${topic}`.slice(0, 120), "text", 120),
        field("summary", "Summary", `How to hear, answer and follow up on ${topic} — with words you can use today.`, "text", 240),
        field("body", "Outline", `1. What the client is really saying about ${topic}.\n2. Three ways to answer it, in plain words.\n3. A practice script to role-play with a teammate.\n4. The follow-up that keeps the relationship warm.`, "textarea", 4000),
      ] }
    }
    case "settings_responsibility_assign":
      return { routeKey: key, provenance, fields: [
        field("standing", "Standing", p.standing ?? "primary", "choice", 8, STANDINGS),
        field("scope", "Scope", p.scope ?? "brokerage", "choice", 10, SCOPES),
      ] }
  }
  return { routeKey: key, provenance, fields: [] }
}

/**
 * PURE: the person's edits applied to a draft — DATA only. An unknown field name is dropped; a choice must be one of its
 * alternatives; text is capped at the field's length. Nothing here can change the route, the recipient, the tenant or who
 * approves: those come from the session and the record, never from an edit.
 */
export function applyDraftEdits(draft: CreationDraft, edits: Record<string, unknown> | null | undefined): { draft: CreationDraft; dropped: string[] } {
  const dropped: string[] = []
  if (!edits || typeof edits !== "object") return { draft, dropped }
  const byName = new Map(draft.fields.map((f) => [f.name, f]))
  for (const k of Object.keys(edits)) if (!byName.has(k)) dropped.push(k)
  const fields = draft.fields.map((f) => {
    const raw = (edits as Record<string, unknown>)[f.name]
    if (typeof raw !== "string") return f
    const v = raw.replace(/\u0000/g, "").trim()
    if (f.kind === "choice") {
      if (f.choices?.some((c) => c.value === v)) return { ...f, value: v }
      dropped.push(f.name)
      return f
    }
    return v.length ? { ...f, value: v.slice(0, f.maxLength) } : f
  })
  return { draft: { ...draft, fields, provenance: Object.keys(edits).some((k) => byName.has(k)) ? [...draft.provenance, "Edited by you before it was saved."] : draft.provenance }, dropped }
}

export function draftValue(d: CreationDraft, name: string): string | null {
  return d.fields.find((f) => f.name === name)?.value ?? null
}

// ─── Matching ────────────────────────────────────────────────────────────────

export interface RouteMatch { route: IntentRoute; phrase: string; score: number }

/** PURE: every route the utterance names, most specific first (longest phrase; a screen's bias breaks
 *  ties). Substring-on-normalised-text, like the survivor's matchIntents: it misses a paraphrase (the
 *  model assist or the speaker recovers) and never invents an intent from an unrelated sentence. */
export function matchRoutes(utterance: string, screen?: IntentScreen | null): RouteMatch[] {
  const text = norm(utterance)
  if (text.trim().length === 0) return []
  const bias = new Set<string>(screen ? INTENT_SCREENS[screen].bias : [])
  const hits = new Map<string, RouteMatch>()
  for (const route of intentCatalogue()) {
    for (const raw of route.phrases) {
      const phrase = raw.toLowerCase().trim()
      if (!phrase) continue
      if (!text.includes(` ${phrase} `) && !text.includes(` ${phrase}`)) continue
      const score = phrase.length + (bias.has(route.key) ? 0.5 : 0)
      const prev = hits.get(route.key)
      if (!prev || prev.score < score) hits.set(route.key, { route, phrase, score })
    }
  }
  return [...hits.values()].sort((a, b) => b.score - a.score)
}

// ─── NAVIGATION (wave 150, lane 150DAC — the owner's "natural-language / voice navigation") ─────
// "Take me to the command center", "open my transactions", "go to offices" — said or typed on any C17 affordance.
// SURVIVOR, NOT A SECOND MAP: the destinations are the person's OWN role-gated menu (app/config/navigation-config.ts
// getNavigationForRole — the same union the shell's sidebar, header, mobile bar and command palette render), so a
// sentence can never reach a screen the person's menu does not offer, and the page still applies its own gate when it
// opens. Strict on purpose: the words after the verb must BE a menu label (articles, "my", "page/screen" dropped) — a
// domain request that merely mentions a screen ("show me which contacts may need help") never becomes navigation.

interface NavDestination { label: string; href: string }
interface NavigationPick { href: string; label: string; said: string }

interface NavItemLike { label?: string; href?: string; divider?: boolean; children?: NavItemLike[] }

const NAV_VERB_RE = /^\s*(?:please\s+|can you\s+|could you\s+)?(?:go to|go back to|open up|open|take me to|bring up|pull up|show me|navigate to|jump to|switch to)\s+(.+?)\s*[.!?]*\s*$/i

function navKey(s: string): string {
  return norm(s).trim()
    .replace(/^(?:the|my|our)\s+/, "")
    .replace(/\s+(?:page|screen|tab|section|view|dashboard please|please)$/, "")
    .replace(/^ai\s+/, "")
    .replace(/s$/, "")
}

/** PURE: the person's own menu destinations (sidebar incl. children, top nav, mobile bar, palette), deduped by href. */
function navigationDestinations(actor: IntentActor): NavDestination[] {
  const role = actorRole(actor)
  const held = [actor.userType, role, ...(actor.grantedRoles ?? [])].filter((r): r is string => typeof r === "string" && r.length > 0)
  if (held.length === 0) return []
  const config = getNavigationForRole(held)
  const out: NavDestination[] = []
  const seen = new Set<string>()
  const walk = (items: readonly NavItemLike[] | undefined) => {
    for (const it of items ?? []) {
      if (!it.divider && it.label && it.href && it.href.startsWith("/") && !seen.has(it.href)) { seen.add(it.href); out.push({ label: it.label, href: it.href }) }
      walk(it.children)
    }
  }
  walk(config.sidebarItems); walk(config.topNavItems); walk(config.mobileBottomNav); walk(config.commandPaletteItems)
  return out
}

/** PURE: a navigation request whose target IS one of the destinations; null otherwise (never a guess). */
function interpretNavigation(utterance: string, destinations: readonly NavDestination[]): NavigationPick | null {
  const m = (utterance ?? "").match(NAV_VERB_RE)
  if (!m) return null
  const target = navKey(m[1])
  if (target.length < 3) return null
  const hit = destinations.find((d) => navKey(d.label) === target)
  return hit ? { href: hit.href, label: hit.label, said: m[1].trim().slice(0, 80) } : null
}

// ─── C17: interpretIntent ────────────────────────────────────────────────────

export interface InterpretIntentInput {
  utterance: string
  modality: IntentModality
  actor: IntentActor
  tenant: IntentTenant
  screen?: IntentScreen | null
  context?: ScreenContext
  now?: Date
  /** Live operability for the governing capability (resolveAllAppCapabilities) — absent = not checked. */
  operable?: Partial<Record<AppCapability, boolean>>
  blockReason?: Partial<Record<AppCapability, string>>
  /** Params the caller already holds (a model assist, a prior clarification turn). Rules win on conflict. */
  extraParams?: Params
  /** Force a route (the model's pick, re-checked here against the catalog). */
  routeKey?: string | null
}

export interface IntentInterpretation {
  utterance: string
  modality: IntentModality
  screen: IntentScreen | null
  /** The intent route key — the ONE vocabulary (null = nothing the OS can act on was heard). */
  capability: string | null
  governedBy: AppCapability | null
  family: IntentFamily | null
  manager: ManagerKey | null
  params: Params
  missing: Array<{ param: string; ask: string }>
  /** The question to ask next (the first missing item), or null. Never a guess. */
  clarification: string | null
  plan: IntentPlan
  authority_check: AuthorityCheck
  executors: Partial<Record<IntentSurface, string>>
  confidence: "high" | "medium" | "low"
  via: "rules" | "model" | "rules+model" | "none"
  /** Other routes the sentence also named — offered, never run silently. */
  alternatives: string[]
  /** Compliance notes (an ad audience dropped, …) — said, never swallowed. */
  notes: string[]
  /**
   * WAVE 148 (148Z — lane 148D Still open 1): THE TEAM-COMMAND FLOOR, PICKED HERE. When the sentence is not a domain
   * capability, the team dispatcher's own command (offer verbs, manager status, run_skill, the broker verbs, stand-up …) is
   * named by THIS module through the deterministic floor (lib/voice/parse-team-command.ts parseTeamCommandText), and the two
   * surfaces that execute it (the Command Center bar, the spoken admin's run_team_command) read it from here — they no
   * longer pick commands themselves. Null for a domain route, for a client in their portal, and when nothing matched.
   * Executed by dispatchTeamCommand under its own gates (unchanged).
   */
  teamCommand: ParsedTeamCommand | null
  /** WAVE 150 (lane 150DAC): a NAVIGATION request — the destination on the person's own menu. The affordance opens it;
   *  nothing executes and nothing changes. Absent / null for every other interpretation. */
  navigation?: NavigationPick | null
}

/** PURE. The team-command floor, asked only when no DOMAIN route owns the sentence (and never for a client actor). */
function teamCommandFloor(utterance: string, top: IntentRoute | null, role: CanonicalRole | null): ParsedTeamCommand | null {
  if (role === "contact" || top?.family === "domain") return null
  return parseTeamCommandText(utterance)
}

const NONE_PLAN: IntentPlan = {
  summary: "I didn't catch something I can act on. Try saying what you want done — \"create an ad for 12 Oak Street\", \"find buyers interested in acreage\", \"who may need help?\"",
  steps: [], willChange: false, needsConfirmation: false, approval: null, executor: null, managerSpoken: "",
}

/** PURE: C17's deterministic interpretation. The live module adds the model assist on a miss. */
export function interpretIntent(input: InterpretIntentInput): IntentInterpretation {
  const now = input.now ?? new Date()
  const screen = input.screen && isIntentScreen(input.screen) ? input.screen : null
  const role = actorRole(input.actor)
  // NAVIGATION BRANCH (wave 150, lane 150DAC): "take me to …" whose target IS a label on the person's own menu opens
  // that screen — asked before any route (a forced model route skips it). Nothing executes; the page gates itself.
  const nav = !input.routeKey && role !== null ? interpretNavigation(input.utterance, navigationDestinations(input.actor)) : null
  if (nav) {
    return {
      utterance: input.utterance, modality: input.modality, screen, capability: null, governedBy: null, family: null, manager: null,
      params: {}, missing: [], clarification: null,
      plan: { summary: `Opening ${nav.label}.`, steps: [`Open ${nav.label} (${nav.href}).`], willChange: false, needsConfirmation: false, approval: null, executor: null, managerSpoken: "" },
      authority_check: { outcome: "allowed", allowed: true, role, dataScope: "own", confirmationRequired: false, approvalRequired: false, reasons: ["It is on your own menu; the screen checks your access again when it opens."] },
      executors: {}, confidence: "high", via: "rules", alternatives: [], notes: [], teamCommand: null, navigation: nav,
    }
  }
  // A client in their portal is routed by the client floor (moved here — one interpreter for every actor).
  const clientKey = role === "contact" && !input.routeKey ? CLIENT_ROUTE_FOR[classifyClientIntent(input.utterance, input.actor.contactType ?? null)] : null
  const matches = clientKey ? [] : matchRoutes(input.utterance, screen)
  const forced = intentRoute(input.routeKey)
  const top = forced ?? intentRoute(clientKey) ?? matches[0]?.route ?? null
  if (!top) {
    return {
      utterance: input.utterance, modality: input.modality, screen, capability: null, governedBy: null, family: null, manager: null,
      params: {}, missing: [], clarification: null, plan: NONE_PLAN,
      authority_check: { outcome: "allowed", allowed: false, role, dataScope: "own", confirmationRequired: false, approvalRequired: false, reasons: [] },
      executors: {}, confidence: "low", via: "none", alternatives: [], notes: [],
      teamCommand: teamCommandFloor(input.utterance, null, role),
    }
  }
  const rulesParams = extractRouteParams(top, input.utterance, { now, screen: input.context, actor: input.actor })
  const params: Params = { ...(input.extraParams ?? {}) }
  for (const [k, v] of Object.entries(rulesParams)) if (v !== null && v !== undefined) params[k] = v
  for (const spec of top.params) if (!(spec.name in params)) params[spec.name] = null

  const notes: string[] = []
  if (top.key === "listing_ad_draft") {
    const screened = screenAdAudience(params.audience ?? null)
    params.audience = screened.audience
    if (screened.refusedReason) notes.push(screened.refusedReason)
  }
  const operable = top.governedBy ? input.operable?.[top.governedBy] : undefined
  const authority = checkIntentAuthority(top, input.actor, { operable: operable ?? null, blockReason: top.governedBy ? input.blockReason?.[top.governedBy] ?? null : null })
  const missing = authority.allowed ? missingParams(top, params) : []
  const plan = explainPlan(top, params, authority, missing, tenantPayerWords(input.actor.payer))
  const second = matches.find((m) => m.route.key !== top.key)
  const confidence: IntentInterpretation["confidence"] = forced ? "medium" : !second || (matches[0].score - second.score) >= 4 ? "high" : "medium"
  return {
    utterance: input.utterance, modality: input.modality, screen,
    capability: top.key, governedBy: top.governedBy, family: top.family, manager: top.manager,
    params, missing, clarification: missing[0]?.ask ?? null, plan, authority_check: authority,
    executors: top.executors, confidence, via: forced ? "model" : "rules",
    alternatives: matches.filter((m) => m.route.key !== top.key).slice(0, 3).map((m) => m.route.key),
    notes,
    teamCommand: teamCommandFloor(input.utterance, top, role),
  }
}

// ─── Re-checking the model (pure — the live module calls it on every model answer) ─────

/** The model's typed answer (the zod schema lives beside the call, in intent-interface-live.ts). */
export interface ModelIntentPick {
  route: string
  params: Array<{ name: string; value: string }>
  confidence: "high" | "medium" | "low"
  needs_human: boolean
  reason: string
}

const NORMALISED_PARAMS = new Set(["date", "start_time", "end_time", "period"])

/**
 * PURE: keep only what the model may contribute. A route not in the catalog is dropped; a param the
 * route does not declare is dropped; a value the person's words do not contain is dropped (dates / times
 * are RE-DERIVED from the utterance, never taken from the model); needs_human is a refusal, never a route.
 */
export function recheckModelPick(pick: ModelIntentPick, utterance: string, now: Date): { routeKey: string | null; params: Params; notes: string[] } {
  const notes: string[] = []
  if (pick.needs_human) return { routeKey: null, params: {}, notes: ["That needs a person — it starts from its own screen, never from a sentence."] }
  const route = intentRoute(pick.route)
  if (!route) return { routeKey: null, params: {}, notes: pick.route && pick.route !== "none" ? [`The model named "${pick.route}", which is not a route — ignored.`] : [] }
  const lower = utterance.toLowerCase()
  const declared = new Set(route.params.map((p) => p.name))
  const params: Params = {}
  for (const { name, value } of pick.params ?? []) {
    if (!declared.has(name) || NORMALISED_PARAMS.has(name)) continue
    const v = String(value ?? "").trim()
    if (!v || !lower.includes(v.toLowerCase())) { if (v) notes.push(`Dropped ${name} "${v}" — not in what was said.`); continue }
    params[name] = v
  }
  if (declared.has("date")) params.date = spokenDate(utterance, now)
  if (declared.has("start_time") || declared.has("end_time")) {
    const t = spokenTimeRange(utterance)
    params.start_time = t.start
    params.end_time = t.end
  }
  return { routeKey: route.key, params, notes }
}

// ─── Matching a buyer's SAID criteria to an interest (pure — buyer_interest_search) ─────

/** PURE: the word stem a buyer's own criteria are matched on ("acreage" → "acre", "pools" → "pool"). */
export function interestStem(interest: string): string | null {
  const word = (interest ?? "").toLowerCase().replace(/^(a|an|the|some|more)\s+/, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 3)[0]
  if (!word) return null
  const stem = word.replace(/(age|ing|es|s)$/, "")
  return stem.length >= 3 ? stem : word
}

/** PURE: does one buyer's SAID criteria mention the interest — and not as a deal-breaker? Returns their words. */
export function criteriaMentions(row: { features?: unknown; types?: unknown; cities?: unknown; dealBreakers?: unknown; lifestyle?: unknown }, stem: string): string | null {
  const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
  if (strings(row.dealBreakers).some((d) => d.toLowerCase().includes(stem))) return null
  const said = [...strings(row.features), ...strings(row.types), ...strings(row.cities)]
  const life = Array.isArray(row.lifestyle) ? (row.lifestyle as Array<{ label?: unknown; evidence?: unknown }>).flatMap((a) => [a?.label, a?.evidence]).filter((x): x is string => typeof x === "string") : []
  return [...said, ...life].find((s) => s.toLowerCase().includes(stem)) ?? null
}

// ─── THE ONE PROMPT (model assist — consumed by intent-interface-live.ts) ─────

/**
 * The expert prompt (preamble standard, wave 148): role and mandate, the tenant and the person it serves,
 * the facts it may rely on and may never invent, the decision it owns, a typed output contract, the
 * compliance boundary (fair housing on public copy and ad audiences only), the escalation rule. Its output
 * is RE-CHECKED in code (intent-interface-live.ts recheckModelPick): a route not in the catalog is
 * dropped, a param value the person did not say is dropped, and missing information is ASKED.
 */
export function intentSystemPrompt(input: { brandName: string | null; role: CanonicalRole | null; screen: IntentScreen | null; modality: IntentModality }): string {
  const catalogue = intentCatalogue()
    .map((r) => `- ${r.key}: ${r.describe}${r.params.length ? ` [params: ${r.params.map((p) => `${p.name}${p.required ? "*" : ""}`).join(", ")}]` : ""}`)
    .join("\n")
  return [
    `ROLE AND MANDATE: You are the chief of staff of ${input.brandName ?? "this real-estate brokerage"}'s operating system — one command center with an expert manager for every area (an inside-sales ISA, a buyer agent, a listing concierge, a transaction coordinator, a campaign manager, an ads manager, an asset manager, a sphere manager, finance, compliance, recruiting, a data steward). A licensed agent, broker or staff member has just ${input.modality === "voice" ? "SPOKEN" : "typed"} a request on the ${input.screen ? INTENT_SCREENS[input.screen].label : "assistant"} screen. Your job is to understand exactly what they want done and hand it to the right specialist, the way a brilliant, unflappable chief of staff would — quickly, precisely, never inventing.`,
    `THE PERSON: their role is ${input.role ? input.role.replace(/_/g, " ") : "unknown"}. They are busy (often driving or between showings), they speak naturally, and they expect you to know the business. The brokerage's clients are people at an important moment of their lives; everything the team does is a reflection of this agent's business. Be kind, neighbourly and exact.`,
    "WHAT YOU MAY RELY ON: only the request between the triple quotes, the screen name, and the catalog below. Nothing else exists for this task.",
    "WHAT YOU MUST NEVER INVENT: a name, an address, a listing, a date, a time, a price, a link, an audience or an outcome the person did not say. A param value must be copied from their words (dates and times may be normalised: \"Saturday\", \"1 to 3 pm\"). If a required param (marked *) was not said, leave it out — the application will ASK; a missing field is fine, a guessed one is a defect.",
    "THE DECISION YOU OWN: choosing ONE route key from the catalog (or \"none\") and extracting the params they said. You do not execute anything, you do not answer the request, and you never decide whether they are allowed — the application's authority rails decide that after you.",
    `CATALOG (route: what it is for [params, * = required]):\n${catalogue}`,
    "COMPLIANCE BOUNDARY: fair housing applies to the WORDING of public marketing copy and ads, and the ad platform's housing rules apply to AD AUDIENCES. An ad audience may be any persona — the person's situation (first-time buyers, seniors, military, divorcing, probate, relocating, downsizing, investors) — captured as they said it. Leave the audience param empty only when they ask for age, gender or ZIP narrowing or a lookalike audience, or describe people by race, color, religion, national origin, disability or sexual orientation (Meta's Special Ad Category for housing refuses that narrowing). Buyer search criteria are the buyer's own stated wishes and are captured as said; never infer household, age or demographics.",
    "ESCALATION: anything that moves money, writes the books, changes a deal's legal stage, signs, or submits a contract is route \"none\" with needs_human true — those start from their own screen with a human. If two routes fit equally, pick the more specific one and set confidence \"medium\". If nothing fits, route \"none\" with confidence \"low\".",
    "OUTPUT CONTRACT: JSON matching the schema exactly — { route, params: [{ name, value }], confidence: high|medium|low, needs_human, reason }. `reason` is one short sentence a human could read.",
  ].join("\n\n")
}
