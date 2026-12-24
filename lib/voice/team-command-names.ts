// lib/voice/team-command-names.ts
//
// PURE catalog of the team-coordination command names — the single source of truth for
// "which commands the dispatcher routes", importable by client/test code WITHOUT pulling in
// the server-only dispatcher (lib/voice/team-commands.ts re-exports these). Keeps the NL parser
// + its simulator able to assert "the parser only emits a real, dispatchable command" with no
// server-only import and no drift.

/** The read-only bullpen commands. ask_guidance is the on-demand educator —
 *  "how do I…?" answered from the published curriculum, gaps logged so the
 *  library grows from real questions. */
export const TEAM_QUERY_COMMANDS = new Set<string>(["team_query", "area_query", "morning_standup", "ask_guidance", "quarterly_review",
  // WAVE 159 RESUME (owner ruling OC-8): the managers' board is a read for every voice seat, cut to its reach — moved here from
  // BROKER_COMMANDS below.
  "manager_status"])

/** The ACTING commands — each delegates to a backend that enforces its own gate.
 *  kernel_proposals/kernel_resolve are the document kernel's spoken loop: list the
 *  open amber proposals, resolve one by rank — the SAME cores the feed buttons use.
 *  Round 36 closed the rest of the deal-decision family (reject/counter/withdraw
 *  ride the SAME kernel transitions via client-param overloads) plus the spoken
 *  showing request (canonical requestShowing, BBA gate inside, fails closed). */
export const TEAM_ACTION_COMMANDS = new Set<string>([
  "standup_action", "voice_followup", "start_marketing", "cut_promo", "kernel_proposals", "kernel_resolve",
  "accept_offer", "reject_offer", "counter_offer", "withdraw_offer", "stage_showing",
])

/** Read-only buyer commands — search inventory + the market for a buyer. */
export const BUYER_COMMANDS = new Set<string>(["find_properties"])

/** BROKER-LANE commands (round 36, corrected round 37) — principal/manager-gated
 *  backends (lib/voice/broker-commands.ts); each re-checks its role guard
 *  server-side AND the canonical function re-runs its own gate. Leads policy:
 *  raw→lead promotion is NEVER speakable (raw leads move only via the automatic
 *  pipeline — owner round 37); convert_lead converts an already-QUALIFIED lead
 *  to a contact via Engine 2, whose gate refuses unqualified leads. Broker-only,
 *  never agent-speakable. Broadcast is in-app only. */
export const BROKER_COMMANDS = new Set<string>(["convert_lead", "reassign_contact", "broadcast_announcement",
  // Wave 138E — the whole team, 24/7 (lib/voice-admin/assistant-reach.ts): give the OS a brokerage objective, request a
  // skill. Tenant-admin roster, re-checked in the backend. (manager_status moved to TEAM_QUERY_COMMANDS — owner ruling OC-8.)
  "broker_objective", "run_skill"])

/** All team-coordination commands the dispatcher routes (read-only + acting + buyer + broker). */
export const TEAM_COMMANDS = new Set<string>([...TEAM_QUERY_COMMANDS, ...TEAM_ACTION_COMMANDS, ...BUYER_COMMANDS, ...BROKER_COMMANDS])

export function isTeamCommand(name: string): boolean {
  return TEAM_COMMANDS.has(name)
}
