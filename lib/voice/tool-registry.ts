import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { CONTACT_STATUSES } from "@/lib/contact-promotion/qualification"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
/**
 * Voice tool registry — single source of truth for which tools the voice
 * cockpit (ElevenLabs Conv AI + browser STT in internal-ai-assistant.tsx)
 * can invoke, what authority each requires, and which compliance gates
 * MUST fire before dispatch.
 *
 * Why this file exists:
 *   - Audit found tools hardcoded across /api/agent-assistant/tool-call,
 *     handle-voice-command.ts, voice-assistant-panel.tsx, and ElevenLabs
 *     Conv AI registration. Adding a 7th tool requires touching all 4
 *     surfaces and remembering every gate. That's a future-bug factory.
 *   - This registry collapses all four into one declarative table. Each
 *     dispatch path imports `voiceTools` and reads the gates it needs
 *     to enforce. Adding a tool = one row here + one dispatch function.
 *
 * The registry is purely declarative — no functions, no side effects.
 * Dispatchers (route handlers) read the metadata and apply the gates.
 */

export type ComplianceGate =
  | "active_bba"        // requireActiveBBA — NAR 2024 Buyer Broker Agreement
  | "tcpa_outbound"     // enforceTCPACompliance — DNC + consent + quiet hours + RND
  | "evaluate_outbound" // kernel evaluateOutbound — brand voice + Them-First + fair housing
  | "ai_fair_use"       // checkAIFairUse — per-tenant token quota (already wired in generateAIResponse)
  | "dnc_check"         // Direct DNC check (subset of TCPA — used for non-phone channels)
  | "service_role"      // Action runs with service client and skips RLS — must validate brokerage_id manually
  | "entity_owner"      // Caller's brokerage must OWN the target entity (listing/contact) — the dispatcher
                        //   loads the row and checks brokerage_id before the tool runs. Ports Stack A's
                        //   validateListingAccess/validateContactAccess into the canonical dispatch path so a
                        //   voice session can never read/act on another brokerage's entity by id.
  | "assigned_party"    // Caller is a vendor/lender USER who must be ASSIGNED to the target contact — the
                        //   dispatcher resolves user_role_assignments.vendor_id and requires an ACTIVE,
                        //   unexpired vendor_contact_assignment (with the needed scope) before the tool runs.
                        //   The cross-brokerage-boundary version of entity_owner: the brokerage owns the
                        //   contact, the vendor only reaches it through an assignment. (lib/vendor/assignment-access)

export type ToolAuthority =
  | "agent"             // The acting agent only — strictest scope
  | "agent_or_isa"      // Agent or assigned ISA may act
  | "tenant_staff"      // Any agent/admin/team_lead in the brokerage
  | "admin"             // Broker / broker_admin / admin / superadmin
  | "vendor"            // Vendor / lender platform users (user_type 'vendor'|'lender'). Reachability
                        //   only — the PER-CONTACT grant is enforced by the assigned_party gate, never
                        //   by role alone. A vendor can never touch a contact they aren't assigned to.
  | "financial_staff"  // Deal-handling + oversight staff who may READ and CONFIRM a buyer's financial
                        //   verification: agent / broker / broker_admin / admin / superadmin /
                        //   compliance_officer / tc. Distinct from the lender lane (a lender is the
                        //   authoritative confirmer via the assigned_party gate) — this is the
                        //   brokerage's own staff, always paired with the entity_owner gate so a
                        //   staff member only reaches THEIR brokerage's contacts. Excludes isa/team_lead.
  | "any_authenticated" // Read-only utilities (lookup_contact, get_schedule)

export interface VoiceTool {
  name: string
  category: "lookup" | "draft" | "send" | "schedule" | "stage" | "report"
  authority: ToolAuthority
  /** Gates that MUST fire BEFORE the tool dispatches. Order matters — first failure short-circuits. */
  gates: ComplianceGate[]
  /** When true, the tool writes outbound content visible to a CRM contact. */
  is_outbound: boolean
  /** When true, the tool can initiate a phone/SMS via Twilio/VAPI/Telnyx. */
  is_telco_initiating: boolean
  /** When true, the tool stages or submits a NAR-regulated artifact (offer / BBA / showing). */
  is_nar_regulated: boolean
  /** Human-readable summary for ops / docs. */
  description: string
  /**
   * WAVE 159 (lane 159A3, review R-11 — owner rule: a model never performs a legal or money act on its own). Marks the
   * DEAL-DECISION group: an accept / counter / reject / withdraw of a purchase offer. Every member is held at the tool boundary
   * (app/api/agent-assistant/tool-call/route.ts governSpokenConfirm) — the first call resolves the exact offer and reads it back;
   * only a second call carrying that hold's own token, same session and seat, inside the window, goes on — and what it does is
   * RECORD the speaker's decision (lib/voice/deal-decision.ts). The binding transition stays on its human click. The group is
   * read per call (isDealDecisionTool), never restated as a list of names.
   */
  deal_decision?: true
}

/**
 * Canonical registry. Add new voice tools HERE first; the dispatchers
 * read this declaration to know which gates to enforce.
 */
export const voiceTools: Record<string, VoiceTool> = {
  // ── Lookups (read-only, no gates beyond auth) ─────────────────────────────
  lookup_contact: {
    name: "lookup_contact",
    category: "lookup",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Search contacts by name / email / phone within the brokerage.",
  },
  get_today_schedule: {
    name: "get_today_schedule",
    category: "lookup",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Return today's calendar events + appointments for the agent.",
  },
  get_active_listings: {
    name: "get_active_listings",
    category: "lookup",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "List active + coming_soon listings owned by the agent.",
  },
  get_pending_offers: {
    name: "get_pending_offers",
    category: "lookup",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "List pending / countered / submitted offers owned by the agent.",
  },
  get_transactions_in_progress: {
    name: "get_transactions_in_progress",
    category: "report",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "List active transactions with stage + estimated close date.",
  },

  // ── Send (outbound — content gates required) ──────────────────────────────
  send_portal_message: {
    name: "send_portal_message",
    category: "send",
    authority: "agent_or_isa",
    gates: ["evaluate_outbound"],
    is_outbound: true,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Send a portal message to a contact. Runs brand voice + Them-First + fair housing.",
  },

  // ── Stage (NAR-regulated artifacts — BBA gate where required) ────────────
  // These are contract-drafting tools tied to a CRM contact. They are NOT
  // subject to ai_fair_use (a brokerage-level token-quota guard); the kernel
  // BBA gate is the only thing that should block contract drafting.
  stage_offer_packet: {
    name: "stage_offer_packet",
    category: "stage",
    authority: "agent",
    gates: [],  // Soft-checked inside the handler. Offer DRAFTING is permitted
                // without an active BBA so the agent doesn't have to redo the
                // call; the document carries requires_bba_first metadata.
                // Submit-for-signature (Commit L) is the HARD gate that
                // refuses dispatch until BBA is signed.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    description: "Stage a filled offer packet from voice intake. If no active BBA exists, AI must ALSO call stage_bba_packet in the same call to capture BBA terms — offer can't dispatch until BBA is signed.",
  },
  stage_bba_packet: {
    name: "stage_bba_packet",
    category: "stage",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    description: "Stage a Buyer Broker Agreement (NAR 2024 mandatory artifact) from voice intake. Captures agreement type, commission terms, scope, expiration. Companion to stage_offer_packet — when both are staged, dispatch_transaction_packet sends them together in one e-sign envelope.",
  },
  read_form_status: {
    name: "read_form_status",
    category: "lookup",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Read a staged packet's fill status field-by-field. AI uses this to walk unfilled fields aloud to the agent so they can answer in real time instead of staging incomplete and reopening later.",
  },
  next_unfilled_field: {
    name: "next_unfilled_field",
    category: "lookup",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Get the next required-but-unfilled field on a staged offer or listing packet with its label, hint, type, and suggested_default. The AI reads the hint to the agent, then calls fill_form_field with the answer (or 'default').",
  },
  fill_form_field: {
    name: "fill_form_field",
    category: "stage",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    description: "Fill a single field on a staged offer or listing packet. Pass value='default' to apply the field's suggested_default (e.g. closingDate='+45d'; commission fields have no default — the agent states them). Only the contact's assigned agent (or broker/admin) can edit; refuses once the packet is pending_signature or beyond.",
  },
  dispatch_transaction_packet: {
    name: "dispatch_transaction_packet",
    category: "send",
    authority: "agent",
    gates: [],
    is_outbound: true,
    is_telco_initiating: false,
    is_nar_regulated: true,
    description: "Dispatch a staged BBA + offer (or either alone) to the buyer as ONE e-sign envelope via the agent's configured provider. Buyer signs both in sequence in the same packet. Agent normally reviews via emailed link first, then says 'send Jane's offer for signature' — pass contact_id alone and the tool auto-resolves the most recent draft BBA + staged offer for that contact. Optionally pass explicit bba_id / offer_document_id to bypass auto-resolution, or auto_resolve:false to require explicit IDs.",
  },
  stage_listing_packet: {
    name: "stage_listing_packet",
    category: "stage",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    description: "Stage a listing-agreement packet from voice intake. Voice → conversation → intake → forms → email agent with review link.",
  },
  // ── THE DEAL-DECISION GROUP (deal_decision: true) — accept / reject / counter / withdraw of a purchase offer.
  //    WAVE 159 (lane 159A3, review R-11): each used to run its kernel transition on ONE model tool call, picking the offer by
  //    a fuzzy name/address match. Now: the tool boundary HOLDS every member (governSpokenConfirm); the first call resolves the
  //    exact offer and reads it back; a second call with that hold's token RECORDS the speaker's decision
  //    (lib/voice/deal-decision.ts). The binding transition — which marks a deal under contract and notifies the parties
  //    (accept), or copies the other side's agent (counter, reject), or fans out to the clients' portals (withdraw) — runs only
  //    on its human click. The guard behind each: tenant + reach over the offer's agent + inbound-only + not-a-counter + open.
  accept_offer: {
    name: "accept_offer",
    category: "stage",
    authority: "agent",
    gates: ["service_role"],  // Backend validates brokerage_id + reach over the offer's agent (lib/voice/deal-decision.ts
                              // mirrors the approvals-queue loadInboundOfferForDecision guard). It RECORDS the decision;
                              // the canonical acceptOfferConditionally runs only on the compliance-bridge click.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    deal_decision: true,
    description: "Record the speaker's decision to accept an inbound offer on one of our listings. The first call reads the exact offer back (buyer, property, price) and returns a confirm_token; call again with that confirm_token after the speaker says confirm. Nothing about the offer changes by voice: the acceptance itself is the Accept click on the offer, which runs the compliance gate, opens the deal and notifies the parties.",
  },
  reject_offer: {
    name: "reject_offer",
    category: "stage",
    authority: "agent",
    gates: ["service_role"],  // Same mirrored guard as accept_offer; RECORDS the decision — kernel rejectOffer (which copies the
                              // other side's agent) runs only on the offer-workspace / approvals-queue click.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    deal_decision: true,
    description: "Record the speaker's decision to reject an inbound offer (optional spoken reason). The first call reads the exact offer back and returns a confirm_token; call again with it after the speaker confirms. The rejection itself is the Reject click on the offer.",
  },
  counter_offer: {
    name: "counter_offer",
    category: "stage",
    authority: "agent",
    gates: ["service_role"],  // Same mirrored guard as reject_offer; an explicit spoken price is REQUIRED (never invents terms).
                              // RECORDS the decision and its terms — kernel issueCounterOffer runs only on the slide-over click.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    deal_decision: true,
    description: "Record the speaker's decision to counter an inbound offer at an explicit price. The first call reads back the exact offer and the counter terms and returns a confirm_token; call again with it after the speaker confirms — a changed price needs a new read-back. The counter itself is sent from the offer's Counter click.",
  },
  withdraw_offer: {
    name: "withdraw_offer",
    category: "stage",
    authority: "agent",
    gates: ["service_role"],  // Backend guard: tenant + reach over the offer's agent + still-open status. RECORDS the decision —
                              // kernel withdrawOffer runs only on the offer-workspace withdraw click.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    deal_decision: true,
    description: "Record the speaker's decision to withdraw a still-open offer (optional spoken reason). The first call reads the exact offer back and returns a confirm_token; call again with it after the speaker confirms. The withdrawal itself is the Withdraw click on the offer. Counters are excluded from fuzzy matching.",
  },
  stage_showing: {
    name: "stage_showing",
    category: "schedule",
    authority: "agent",
    gates: ["active_bba"],    // Enforced INSIDE the canonical requestShowing action
                              // (requireActiveBBA, fails closed) — the voice lane
                              // (lib/voice/showing-request.ts) cannot bypass it.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: true,
    description: "Schedule a showing for a buyer contact by voice — 'schedule a showing for Maria at 44 Birch on Saturday at 2'. Runs the canonical requestShowing chain (showing_requests insert + agent/listing/seller notifications) behind contact ownership; the NAR-2024 BBA gate inside the action is absolute.",
  },

  // ── Activity tracking (no compliance gates) ───────────────────────────────
  create_task: {
    name: "create_task",
    category: "lookup",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Create a follow-up task or to-do for the agent.",
  },
  log_activity: {
    name: "log_activity",
    category: "lookup",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Log an activity row (call notes, observation, etc.).",
  },

  // ── Reports ───────────────────────────────────────────────────────────────
  get_income_truth: {
    name: "get_income_truth",
    category: "report",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Spoken summary of agent's gap to income goal + this week's ranked actions.",
  },
  get_morning_briefing: {
    name: "get_morning_briefing",
    category: "report",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Compose the agent's top-priority action queue into a spoken briefing. Pulls from 6 sources (portal_event / deal_health / listing_health / lifetime_npv / negotiation_strategy / income_gap) via composeAgentActionQueue. The voice cockpit calls this on session start to open with 'three things to act on today' so the AI feels proactive instead of order-taking.",
  },

  // ── Team coordination (the bullpen — read-only, no gates beyond auth) ──────
  // Fan a question across the whole AI manager bench and read back ONE
  // manager-attributed spoken answer. The spoken admin's differentiator: talk
  // to your AI team like a human team. Backends in lib/kernel/{team-query,
  // area-query,morning-standup}; dispatched via lib/voice/team-commands.ts.
  team_query: {
    name: "team_query",
    category: "report",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Ask the whole team what it knows about a person — 'Hey team, what do you know about the Hendersons?'. Every manager (AI ISA, Shopping Agent, Deal Coordinator, Asset Manager, Ads Manager, Data Steward) answers with ONLY what its own tables know; honest when empty; recommends silence on a withdrawn contact.",
  },
  area_query: {
    name: "area_query",
    category: "report",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Ask the marketing bench what's happening near a place — 'anything happening near 44 Birch?'. Reports active listings (Listing Concierge), reusable promo reels ready/rendering (Asset Manager), and live ads targeting the area (Ads Manager). Read-only, honest when nothing's running.",
  },
  morning_standup: {
    name: "morning_standup",
    category: "report",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "The team's ranked top-3 for the day — 'what should I do today?'. Fire drills first (most expensive to ignore), then aging approvals past the 4h SLA, then the single warmest cooling lead. One spoken ranked answer, read-only, honest when the day is clear.",
  },
  whos_slipping: {
    name: "whos_slipping",
    category: "report",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Who needs you first today — 'who's slipping?'. Reads the lifetime relationship-health work list (most-at-risk first) plus what the AI team plans to send today and what the gates held. Agent-scoped, read-only.",
  },
  explain_touches: {
    name: "explain_touches",
    category: "report",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Why a contact got (or didn't get) recent touches — 'why did the Hendersons get that?'. Reads the decision receipts: every send, every skip/block WITH its reason, opens/replies, and which manager + intent produced each. Pass contact_id or person_query. Read-only.",
  },

  // ── On-demand education (someone always there helping) ─────────────────────
  ask_guidance: {
    name: "ask_guidance",
    category: "report",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Answer the agent's how-do-I question from the tenant's PUBLISHED curriculum (grounded — never invented steps), pointing to the academy module; an unanswerable question is logged so the curriculum author writes the missing lesson. 'How do I set up my voice twin?'",
  },

  // ── Document kernel (the deal-file proposals, spoken) ──────────────────────
  // Same cores as the Command Center feed buttons (lib/documents/
  // kernel-review-core.ts) — two front-ends, one resolution path, no drift.
  kernel_proposals: {
    name: "kernel_proposals",
    category: "report",
    authority: "agent",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "List the document kernel's open proposals waiting on a human — deadline conflicts from scanned paperwork, stage-advance candidates — numbered for spoken resolution. 'Hey team, anything waiting on me?'",
  },
  kernel_resolve: {
    name: "kernel_resolve",
    category: "stage",
    authority: "agent",
    gates: [],  // Deadline adopt/keep writes the existing rail with provenance; a stage
                // approve drives the SAME advanceStage engine (state machine + milestones +
                // compliance gates hold). Autonomy-grant proposals REFUSE by voice — broker
                // policy is decided on the dashboard.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Resolve a kernel proposal by rank — 'approve number one' / 'decline number two'. Pass ordinal + decision (approve|decline). Re-lists live so the rank is never stale; every resolution lands in policy_decisions.",
  },

  // ── Team coordination (acting verbs — the team DOES what you say) ──────────
  // Each delegates to a backend that enforces its OWN gate; nothing sends autonomously.
  standup_action: {
    name: "standup_action",
    category: "send",
    authority: "agent",
    gates: [],  // Re-derives the stand-up live; each item routes to its rail (approval→gate as the
                // agent; reengage→follow-up through the gate; fire is NEVER auto-resolved).
    is_outbound: true,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Act on a ranked stand-up item — 'knock out number two'. Pass ordinal (1/2/3). Routes to the item's rail: an approval is approved AS the agent through the gate, a cooling lead gets a follow-up, a fire drill is never auto-resolved (human judgment).",
  },
  voice_followup: {
    name: "voice_followup",
    category: "send",
    authority: "agent_or_isa",
    gates: ["evaluate_outbound"],  // Brand voice + Them-First + fair housing; proposal→approval re-checks consent.
    is_outbound: true,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Send a follow-up to a contact — 'send the Hendersons a follow-up saying …'. Proposal → approved AS the speaking agent through the gate → consent re-checked → sent. Pass contact_id or person_query, and optional dictation (carried verbatim). Nothing sends until approved.",
  },
  start_marketing: {
    name: "start_marketing",
    category: "send",
    authority: "agent_or_isa",
    gates: [],  // Enrollment itself; EACH campaign step clears its own compliance gate before it touches the contact.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Enroll a contact in the best active campaign sequence — 'start marketing for the Hendersons'. Pass contact_id or person_query. Each sequence step clears its own compliance gate before it sends.",
  },
  cut_promo: {
    name: "cut_promo",
    category: "draft",
    authority: "agent",
    gates: [],  // Fair Housing pre-flight + cooldown debounce inside the rail; social drafts human-approved.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Cut a promo reel for a listing — 'cut a promo reel for 44 Birch'. Manual trigger on the canonical Remotion + D-ID + ElevenLabs rail (Fair Housing pre-flight, cooldown debounce). Social drafts still land for human approval. Pass address_query.",
  },

  // ── Buyer search (read-only — the agent searches FOR a buyer, by voice) ────
  find_properties: {
    name: "find_properties",
    category: "lookup",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Search inventory + the market for a buyer by voice — 'find the Hendersons a 3-bed under 500k in Austin'. Resolves the buyer by name or contact_id, runs the natural-language match across our listings + RentCast/IDX (Fair-Housing-sanitized; external results are display-only, no MLS facts stored), and reads back the top matches. Read-only.",
  },

  // ── Round 36 broker lane (corrected round 37) — principal/manager-gated acting
  //    verbs. Each backend (lib/voice/broker-commands.ts) re-checks its role guard
  //    server-side AND the canonical function re-runs its own gate.
  //    NOTE: the round-36 promote_lead (raw→lead by voice) is REMOVED — raw leads
  //    can't be manually moved to leads (owner round 37); the automatic pipeline
  //    is the only door. convert_lead below is the honest replacement. ──
  convert_lead: {
    name: "convert_lead",
    category: "stage",
    authority: "admin",       // LEADS POLICY (round 33): brokerage principals + platform
                              // only — never agent-speakable. The backend re-checks the
                              // lead-desk role set from the DB.
    gates: ["service_role"],  // Engine 2 (evaluateAndAssignLead) re-runs the canonical
                              // qualification gate server-side: unqualified leads are
                              // REFUSED (owner round 37: leads convert once qualified).
    is_outbound: false,       // Conversion NEVER contacts the lead — pipeline step only.
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Convert an already-QUALIFIED lead into a contact by voice — broker/admin only. Rides Engine 2 (evaluateAndAssignLead): refuses unqualified leads server-side, assigns per the admin's assignment rules, converts through the canonical lossless contact creator, and notifies the receiving agent in-app. Raw leads are never speakable — the automatic pipeline is the only raw→lead door.",
  },
  reassign_contact: {
    name: "reassign_contact",
    category: "stage",
    authority: "admin",       // Broker/manager or tenancy principal — a regular agent can
                              // never take another agent's contact (same rule as the CRM).
    gates: ["service_role"],  // Canonical reassignContactAction re-runs requireReassignAuthority
                              // through the injected client; tenancy pinned on every move.
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Reassign one contact (and their open work — leads, in-flight deal roles, open tasks, active alerts) to another active agent by voice — 'reassign Maria Lopez to Bob Chen'. Same per-entity move set as the CRM action, lifecycle_events audit, receiving agent notified in-app.",
  },
  broadcast_announcement: {
    name: "broadcast_announcement",
    category: "send",
    authority: "admin",       // Tenancy principal only (broker/admin; team lead scoped to
                              // their own team by the canonical action).
    gates: ["service_role"],  // Canonical notifyBrokerageAgentsAction re-runs the principal
                              // gate through the injected client.
    is_outbound: false,       // IN-APP ONLY — notifications rows to STAFF; never a CRM
                              // contact, never email/SMS/voice. No egress gates apply
                              // because nothing leaves the platform.
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Post one internal announcement to every active agent/staff member's in-app feed by voice — 'announce to the team: the office closes at noon Friday'. Principal-gated; team leads are always scoped to their own team; ledgered in lifecycle_events. In-app only — never email or SMS.",
  },

  // -- Studio Session (batch content calendar commissioning) -----------------
  book_studio_session: {
    name: "book_studio_session",
    category: "stage",
    authority: "agent",
    gates: ["evaluate_outbound"],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Commission a GATED content calendar batch in one spoken command: plans N reels (which formats, which listings/topics, which dates) and stages them via the Video Director at pending_review. Nothing auto-publishes — every reel awaits human approval in the Content Studio. Example: 'book me a week of content', 'schedule a month of reels'.",
  },

  // ── Phase 2 of the voice-admin consolidation: register the tools the canonical
  //    dispatcher (agent-assistant/tool-call runTool) already handled but which
  //    were NOT in this registry — so authorityAllows now gates them too (they
  //    dispatched UNGATED before). Authorities are set to the full staff set that
  //    reaches them today (no lockout), while blocking non-staff. Reads are
  //    any_authenticated (matching the other lookups); the CRM write + content
  //    staging require staff. Staging drafts land at pending_review — the approval
  //    pipeline runs the outbound compliance gates downstream, so no gate fires at
  //    the voice boundary. ──
  get_contact_details: {
    name: "get_contact_details",
    category: "lookup",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Read a single contact's full CRM detail (stage, tags, recent touch, owner) by voice — 'tell me about Sarah Chen'. Read-only.",
  },
  get_recent_messages: {
    name: "get_recent_messages",
    category: "lookup",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Read the recent message history for a contact by voice — 'what did we last say to the Garcias?'. Read-only.",
  },
  update_contact_status: {
    name: "update_contact_status",
    category: "lookup",
    authority: "agent_or_isa",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    // Wording DERIVES from CONTACT_STATUSES (lib/contact-promotion/
    // qualification.ts) so the registry cannot re-drift onto values the
    // dispatcher's canonicalContactStatus gate refuses. The old text coached
    // 'move Sarah to under contract' — a DEAL fact (transactions/buyer_stage),
    // not a contacts.status member.
    description: `Change a contact's lifecycle status by voice — 'mark Sarah inactive'. Valid values are the canonical contacts.status vocabulary (${CONTACT_STATUSES.join(", ")}); the dispatcher refuses anything else. Internal CRM state change; nothing leaves the platform.`,
  },
  stage_newsletter_draft: {
    name: "stage_newsletter_draft",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage an email newsletter DRAFT at pending_review by voice — it enters the content-approval queue; nothing sends until a human approves it there.",
  },
  stage_email_campaign: {
    name: "stage_email_campaign",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage an email campaign DRAFT at pending_review by voice — enters the approval queue; nothing sends until approved.",
  },
  stage_blog_draft: {
    name: "stage_blog_draft",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage a blog post DRAFT (publish_status draft) by voice — enters the approval queue; nothing publishes until approved.",
  },
  stage_podcast_episode: {
    name: "stage_podcast_episode",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage a podcast episode at pending_review by voice — enters the approval queue; the distributor ships only after approval.",
  },
  stage_video_project: {
    name: "stage_video_project",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage an AI video project at pending_review by voice — enters the approval queue; nothing publishes until approved.",
  },
  stage_direct_mail_campaign: {
    name: "stage_direct_mail_campaign",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage a direct-mail campaign (status planning) by voice — enters the approval queue; nothing prints/mails until approved.",
  },
  stage_ad_campaign: {
    name: "stage_ad_campaign",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage a paid-ad campaign draft by voice — the creative enters review; nothing spends until a human approves it.",
  },
  stage_open_house: {
    name: "stage_open_house",
    category: "stage",
    authority: "tenant_staff",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Stage an open-house event + its marketing by voice — enters review; promotion awaits human approval.",
  },

  // ── Phase 4 of the voice-admin consolidation: the FIRST Stack A commands folded
  //    into the canonical dispatcher. Read-only status queries, gated by
  //    entity_owner (the dispatcher verifies the session's brokerage owns the
  //    listing/contact before the read — porting Stack A's entity-access check, so
  //    a voice session can't read another brokerage's entity by id). ──
  query_listing_status: {
    name: "query_listing_status",
    category: "lookup",
    authority: "agent",
    gates: ["entity_owner"],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Read a listing's current lifecycle stage by voice — 'what stage is 44 Birch at?'. Read-only; the listing must belong to your brokerage.",
  },
  query_buyer_stage: {
    name: "query_buyer_stage",
    category: "lookup",
    authority: "agent",
    gates: ["entity_owner"],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Read a buyer contact's journey stage by voice — 'where are the Hendersons in their buyer journey?'. Read-only; the contact must belong to your brokerage.",
  },

  // ── Vendor / lender lane — the FIRST cross-party voice tool. A lender is a
  //    vendor-USER role, not a contact; they reach a buyer only through an active
  //    vendor_contact_assignment. authority 'vendor' gates reachability to
  //    vendor/lender users; the assigned_party gate enforces the per-contact grant
  //    (financial scope). Because it flips a financial-readiness gate, the
  //    dispatcher requires an explicit spoken CONFIRM before it executes
  //    (human-in-the-loop) — nothing changes state on the first utterance. ──
  lender_confirm_financials: {
    name: "lender_confirm_financials",
    category: "stage",
    authority: "vendor",
    gates: ["assigned_party"],
    is_outbound: false,       // Internal financial-verification state change — nothing leaves the platform.
    is_telco_initiating: false,
    is_nar_regulated: true,   // Financing verification is a regulated deal artifact.
    description: "Lender confirms a buyer's financial verification by voice — 'confirm the Hendersons' pre-approval for 480k'. Authority 'vendor' (lender/vendor users only); the assigned_party gate requires an ACTIVE vendor_contact_assignment to that contact with financial scope. Flips the financing gate, so the dispatcher requires an explicit spoken confirm first — nothing changes on the first utterance.",
  },

  // ── Staff financial lane — the brokerage's OWN deal-handling + oversight staff
  //    (agent/broker/admin/superadmin/compliance/tc) read AND record a buyer's
  //    financial verification for THEIR OWN contacts. Distinct from the lender
  //    lane above: authority 'financial_staff' + the entity_owner gate (their
  //    brokerage owns the contact). The read is a status lookup; the confirm
  //    flips the financing gate, so like the lender path it requires an explicit
  //    spoken confirm first (human-in-the-loop). ──
  get_buyer_financials: {
    name: "get_buyer_financials",
    category: "report",
    authority: "financial_staff",
    gates: ["entity_owner"],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Read a buyer's financial-verification status by voice — 'is the Hendersons' financing verified?'. Returns pre-approval / proof-of-funds / verification status + amount + expiry. Read-only; authority 'financial_staff' (agent/broker/admin/superadmin/compliance/tc) + entity_owner (the contact must belong to your brokerage).",
  },
  confirm_buyer_financials: {
    name: "confirm_buyer_financials",
    category: "stage",
    authority: "financial_staff",
    gates: ["entity_owner"],
    is_outbound: false,       // Internal financial-verification state change — nothing leaves the platform.
    is_telco_initiating: false,
    is_nar_regulated: true,   // Financing verification is a regulated deal artifact.
    description: "Staff records a buyer's financial verification by voice — 'mark the Hendersons pre-approved for 480k from the pre-approval letter'. For the brokerage's OWN staff (authority 'financial_staff') on THEIR contacts (entity_owner gate) — the agent/TC/compliance path that does NOT require an assigned lender (verifiedBy 'agent', source 'manual'). Flips the financing gate, so the dispatcher requires an explicit spoken confirm first.",
  },

  // ── The free-text bridge — REGISTERED so the route's role gate can see it. ──
  //    run_team_command was dispatched (tool-call route), registered with
  //    ElevenLabs (lib/elevenlabs/conv-ai.ts) and mapped speakable
  //    (lib/voice/command-coverage.ts) but had NO row here — and the route only
  //    ran authorityAllows for tools it could find in this registry, so the one
  //    tool that can reach every team command bypassed the per-intent role gate
  //    entirely. The downstream backends re-check their own guards (broker
  //    commands, deal decisions); this row gives the bridge the same first gate
  //    every other tool has. is_outbound because a parsed voice_followup sends —
  //    gated per parsed command (GATE_DELEGATED in lib/voice/voice-coverage.ts).
  run_team_command: {
    name: "run_team_command",
    category: "stage",
    authority: "agent",
    gates: [],
    is_outbound: true,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "Free-text bridge: parseTeamCommandText → dispatchTeamCommand (the same parser + dispatcher as the text command bar). Each parsed command dispatches to its own registered tool's backend, which enforces that tool's gate; ambiguous text asks for a rephrase instead of mis-routing.",
  },

  // ── The whole team, 24/7 (wave 138E — lib/voice-admin/assistant-reach.ts) ──
  //    Each backend re-checks the tenant-admin roster ITSELF (resolveTenantAdmin) — the
  //    run_team_command bridge reaches these without this row's authority check.
  // WAVE 159 RESUME (lane 159A0b — owner ruling OC-8, 2026-12-07): the board is open to every seat the voice assistant
  // serves (the voice session is the voice-access gate — app/actions/voice-access.ts), and the backend cuts it to the
  // speaker's reach with the ONE list rule. It was "admin" (tenant-admin roster) and the backend then demanded tenant-wide
  // reach, so an office broker, a team lead and an agent lost it. A read ("report"), so any_authenticated is allowed by
  // lib/voice/voice-coverage.ts (only an ACTING tool may not be).
  manager_status: {
    name: "manager_status",
    category: "report",
    authority: "any_authenticated",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "'What is the ads manager working on — and why?' One manager's open delegations (pendingDelegationsFor) and its latest completed work WITH the rationale (loadManagerActivity), plus what you may ask it; no manager named → the whole bench's open work. Cut to the speaker's reach (lib/auth/agent-work-oversight.ts): the owner hears the whole tenant, an office broker their office, a team lead their team, an agent their own; a seat that oversees nobody's work is refused. Read-only.",
  },
  broker_objective: {
    name: "broker_objective",
    category: "stage",
    authority: "admin",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "'Objective: grow listings 10% in <territory> under $2,000 a month.' The SAME kernel path as the Missions card (submitBrokerObjective): an investigation report, an APPROVAL_REQUIRED proposal, or proposed child missions across the managers — nothing runs until a human approves. Tenant-admin only.",
  },
  run_skill: {
    name: "run_skill",
    category: "stage",
    authority: "admin",
    gates: [],
    is_outbound: false,
    is_telco_initiating: false,
    is_nar_regulated: false,
    description: "'Run skill anniversary note and gift for the Hendersons.' REQUESTS a built-in or tenant-enabled skill through runSkill (entitlement, metering, the owner's authority rung, withActionLedger, one delegation per capability a human accepts). Financial / legal / irreversible skills and money-moving capabilities are refused by voice. Tenant-admin only.",
  },
}

/**
 * THE MANAGER EACH ASSISTANT TOOL ACTS FOR (wave 138E). One answer, read by the voice bus
 * (lib/voice/voice-bus.ts ownerManagerForVoiceAction — its switch moved here) and by the
 * assistant reach matrix (lib/voice-admin/assistant-reach.ts). Bench-wide tools (team_query,
 * morning_standup, manager_status …) are deliberately ABSENT — attributing a bench answer to
 * one manager would be dishonest; the custom-teammate attribution keeps its own six
 * (lib/kernel/ai-teammates.ts TEAM_COMMAND_MANAGER — the proof holds the two disjoint).
 */
export const VOICE_TOOL_MANAGER = {
  create_task: "deal_coordinator",          // tasks / ops
  log_activity: "ai_isa",                   // contact engagement / CRM touch
  send_portal_message: "campaign_orchestrator", // client message gate owner
  accept_offer: "deal_coordinator",         // deal decision — the deal file's owner announces it
  reject_offer: "deal_coordinator",
  counter_offer: "deal_coordinator",
  withdraw_offer: "deal_coordinator",
  convert_lead: "ai_isa",                   // lead pipeline — qualified lead → contact
  reassign_contact: "data_steward",         // book-of-record move
  broadcast_announcement: "data_steward",   // principal comms, kept on the record
  stage_showing: "shopping_agent",          // buyer-side scheduling
  stage_offer_packet: "shopping_agent",
  stage_bba_packet: "shopping_agent",
  query_buyer_stage: "shopping_agent",
  stage_listing_packet: "listing_concierge",
  query_listing_status: "listing_concierge",
  dispatch_transaction_packet: "deal_coordinator",
  get_transactions_in_progress: "deal_coordinator",
  stage_newsletter_draft: "campaign_orchestrator",
  stage_email_campaign: "campaign_orchestrator",
  stage_blog_draft: "campaign_orchestrator",
  stage_podcast_episode: "campaign_orchestrator",
  stage_direct_mail_campaign: "campaign_orchestrator",
  stage_open_house: "campaign_orchestrator",
  stage_video_project: "asset_manager",
  book_studio_session: "asset_manager",
  stage_ad_campaign: "ads_manager",
  get_income_truth: "finance_manager",
  get_buyer_financials: "shopping_agent",   // buyer journey (pre-approval is the Shopping Agent's handoff)
  confirm_buyer_financials: "shopping_agent",
  // WAVE 154 (lane 154A3 — coverage-ledger gap rows 16–17): CONSEQUENTIAL tools (they write or send) had no owner here. Each
  // takes the owner of the existing entry that does the same thing, so one action has one answer (CLAUDE.md §6):
  lender_confirm_financials: "shopping_agent", // the lender's side of confirm_buyer_financials — the same financing gate
  update_contact_status: "ai_isa",             // contact engagement / CRM touch, as log_activity
  // WAVE 155 (155R7 request 3, applied by 155S1): its only writes are chat_sessions / chat_messages — the question log of the
  // on-demand educator, which TABLE_MANAGER already gives to data_steward (lib/kernel/manager-registry.ts). One owner, fixed.
  ask_guidance: "data_steward",
  // voice_followup, start_marketing and cut_promo are NOT listed here: they are team commands and already have their one owner in
  // lib/kernel/ai-teammates.ts TEAM_COMMAND_MANAGER (the two tables are disjoint by rule — test:voice-kernel-surface RM8; the one
  // resolver reads this table first, then that one: lib/voice-admin/assistant-reach.ts toolOwner). A second answer here would
  // give one tool two managers.
  // Still deliberately unattributed (bench-wide or multi-manager by construction, see above): run_skill (each skill's
  // delegation names its own capability manager), run_team_command (TEAM_COMMAND_MANAGER keeps its own six), kernel_resolve /
  // kernel_proposals / standup_action / broker_objective (the bench's exception and objective rails), fill_form_field /
  // next_unfilled_field / read_form_status (the form's own packet owner decides), and the bench reads.
  // WAVE 155 (155R7): those decided per call are named, with the fact each resolves, in VOICE_TOOL_PER_CALL_OWNER below.
} as const satisfies Readonly<Record<string, ManagerKey>>

/**
 * WAVE 155 (lane 155R7) — THE TOOLS WHOSE OWNER IS DECIDED PER CALL. The ruling above stands: none of these gets a fixed
 * VOICE_TOOL_MANAGER row, because the manager that acts differs call to call. Each names the fact its handler ALREADY
 * resolves at run time, and voiceToolOwnerForCall turns that fact into the one manager for THAT call (or null — never a
 * guess). The handler returns it as `ownerManager`, so the per-call audit row (agent_assistant_tool_calls.tool_output)
 * carries it; scripts/os-coverage-ledger.ts credits a tool here only when its handler path really calls the resolver.
 *   skill        — run_skill: the requested skill's declared manager_owner (lib/kernel/skill-marketplace.ts resolveRunnableSkill);
 *                  runSkill's own ledger row already carries it as policy `authority_level:<manager_owner>`.
 *   mission      — broker_objective: the mission it created, missions.owner_manager (lib/kernel/broker-objectives.ts
 *                  submitBrokerObjective → resolveOwnership), read back by the Missions card.
 *   standup_item — standup_action: the acted stand-up item's manager (lib/kernel/morning-standup.ts StandupItem.manager).
 *   team_command — run_team_command: the parsed command's OWN owner (this table, then VOICE_TOOL_MANAGER, then the
 *                  team-command table); a bench read it routes to has none, and acts on nothing.
 *   form_packet  — fill_form_field: "the form's own packet owner decides" — the document's mode → the packet tool that
 *                  stages it (FORM_MODE_PACKET_TOOL) → that tool's VOICE_TOOL_MANAGER row.
 */
export const VOICE_TOOL_PER_CALL_OWNER = {
  run_skill: "skill",
  broker_objective: "mission",
  standup_action: "standup_item",
  run_team_command: "team_command",
  fill_form_field: "form_packet",
} as const satisfies Readonly<Record<string, "skill" | "mission" | "standup_item" | "team_command" | "form_packet">>

/** The packet tool that stages each fillable form mode (app/api/agent-assistant/tool-call/route.ts inferModeFromDocumentType). */
export const FORM_MODE_PACKET_TOOL = {
  offer: "stage_offer_packet",
  listing: "stage_listing_packet",
  bba: "stage_bba_packet",
} as const satisfies Readonly<Record<string, keyof typeof VOICE_TOOL_MANAGER>>

/**
 * PURE — the one manager accountable for THIS call of `tool`, from the fact its handler resolved (`resolved.manager` for
 * skill / mission / standup_item / team_command, `resolved.formMode` for form_packet). A fixed VOICE_TOOL_MANAGER row wins.
 * Fails closed: a key that is not in `registry` (pass MANAGERS — this module takes no value import of the manager
 * registry), an unknown form mode, or a tool not listed in either table resolves to null.
 */
export function voiceToolOwnerForCall(
  tool: string,
  resolved: { manager?: string | null; formMode?: string | null },
  registry: Readonly<Record<string, unknown>>,
): ManagerKey | null {
  const known = (k: string | null | undefined): ManagerKey | null => (k && Object.prototype.hasOwnProperty.call(registry, k) ? (k as ManagerKey) : null)
  const fixed = (VOICE_TOOL_MANAGER as Readonly<Record<string, string>>)[tool]
  if (fixed) return known(fixed)
  const kind = (VOICE_TOOL_PER_CALL_OWNER as Readonly<Record<string, string>>)[tool]
  if (!kind) return null
  if (kind === "form_packet") {
    const packet = resolved.formMode ? (FORM_MODE_PACKET_TOOL as Readonly<Record<string, string>>)[resolved.formMode] : undefined
    return packet ? known((VOICE_TOOL_MANAGER as Readonly<Record<string, string>>)[packet]) : null
  }
  return known(resolved.manager)
}

/**
 * Lookup helper — returns the registry entry or undefined.
 * Dispatchers should reject calls for unknown tool names.
 */
export function getVoiceTool(name: string): VoiceTool | undefined {
  return voiceTools[name]
}

/**
 * WAVE 159 (lane 159A3, R-11): is this tool a member of the DEAL-DECISION group (an accept / counter / reject / withdraw of a
 * purchase offer)? Read from the registry row PER CALL, so the hold at the tool boundary and every guard derive the group from
 * one place and never restate four names.
 */
export function isDealDecisionTool(name: string): boolean {
  return voiceTools[name]?.deal_decision === true
}

/**
 * Returns the list of compliance gates a tool MUST pass. Empty array means
 * read-only / no gates beyond authority.
 */
export function gatesFor(name: string): ComplianceGate[] {
  return voiceTools[name]?.gates ?? []
}

/**
 * Returns whether a tool is allowed for the given user_type.
 */
export function authorityAllows(toolName: string, userType: string): boolean {
  const tool = voiceTools[toolName]
  if (!tool) return false
  switch (tool.authority) {
    case "any_authenticated": return true
    // SCOPE LADDERS (kept inline — each tier admits a different non-admin mix, so
    // they must not collapse into one predicate). 'superadmin' removed from every
    // tier: tested against users.user_type, where 0 live rows store it (platform
    // staff carry platform_role). 'broker_owner' added: storable, owns the
    // brokerage, and was wrongly refused tools its own broker seat can use.
    case "agent":             return ["agent", "broker", "broker_owner", "broker_admin", "admin", "team_lead"].includes(userType)
    case "agent_or_isa":      return ["agent", "isa", "team_lead", "broker", "broker_owner", "broker_admin", "admin"].includes(userType)
    case "tenant_staff":      return ["agent", "isa", "tc", "team_lead", "broker", "broker_owner", "broker_admin", "admin"].includes(userType)
    case "admin":             return isAdminOrBroker({ user_type: userType })
    case "vendor":            return ["vendor", "lender", "title"].includes(userType)  // reachability only — assigned_party gate enforces the per-contact grant
    case "financial_staff":   return ["agent", "broker", "broker_owner", "broker_admin", "admin", "compliance_officer", "tc", "transaction_coordinator"].includes(userType)  // entity_owner gate enforces brokerage ownership
    default:                  return false
  }
}
