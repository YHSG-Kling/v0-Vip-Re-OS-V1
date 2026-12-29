// THE SHELL'S DISPLAY VOCABULARY (wave 159, lane 159K1 — COPY-AUDIT rows: "render the stored value through a label map, never
// the key"). Every screen the shell frames shows stored statuses, priorities, channels and severities; this is the ONE place
// their English lives, so two screens cannot spell the same value two ways (CLAUDE.md §6). A value a map does not know reads
// as a capitalised sentence of its words — never the raw key, never blank — and a registered manager key reads as the
// manager's English name (lib/kernel/manager-registry.ts MANAGERS). Pure: no I/O, safe on the server and in the browser.

import { MANAGERS } from "@/lib/kernel/manager-registry"

export const PRIORITY_LABEL: Readonly<Record<string, string>> = {
  urgent: "Urgent", critical: "Critical", high: "High", medium: "Medium", normal: "Normal", low: "Low",
}

export const SEVERITY_LABEL: Readonly<Record<string, string>> = {
  critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "For your information", warning: "Warning", error: "Error",
}

export const CHANNEL_LABEL: Readonly<Record<string, string>> = { // THE ONE channel vocabulary — lib/marketing/content-catalog.ts CATALOG_CHANNEL_LABEL derives from it (159K2, CLAUDE.md §6)
  email: "Email", sms: "Text message", text: "Text message", mms: "Picture message", voice: "Phone call", call: "Phone call", voice_call: "Phone call", website: "Website",
  in_app: "In-app message", in_app_task: "Task", portal: "Client portal", push: "Push notification", direct_mail: "Direct mail", print_mail: "Direct mail", postcard: "Postcard",
  social: "Social media", whatsapp: "WhatsApp", voicemail: "Voicemail", ringless_voicemail: "Ringless voicemail", podcast_feed: "Podcast feed", paid_ads: "Paid ads",
}

export const STATUS_LABEL: Readonly<Record<string, string>> = {
  pending: "Waiting", proposed: "Proposed", queued: "Queued", scheduled: "Scheduled", draft: "Draft", in_progress: "In progress",
  running: "Running", active: "Active", open: "Open", approved: "Approved", rejected: "Declined", declined: "Declined",
  executed: "Done", completed: "Completed", done: "Done", sent: "Sent", delivered: "Delivered", failed: "Failed", error: "Failed",
  cancelled: "Cancelled", canceled: "Cancelled", expired: "Expired", held: "Held", blocked: "Blocked", skipped: "Skipped",
  closed: "Closed", closed_won: "Closed — won", closed_lost: "Closed — lost", under_contract: "Under contract", pending_sale: "Pending sale",
  dismissed: "Dismissed", accepted: "Accepted", withdrawn: "Withdrawn", on_hold: "On hold", new: "New", unknown: "Not recorded",
  // wave 159 (159K3): the offer / vendor-assignment / milestone statuses the contact portal prints
  submitted: "Submitted", countered: "Countered", confirmed: "Confirmed", overdue: "Overdue",
}

// ── wave 159 (lane 159K3, COPY-AUDIT rows on the contact portal and the compliance tab) — MERGED HERE from a second label map
// that briefly stood in lib/utils.ts (CLAUDE.md §1 case 1 / §6: one vocabulary per function; this file is the survivor).

/** transactions.stage — and the milestone names that share its words. */
export const STAGE_LABEL: Readonly<Record<string, string>> = {
  under_contract: "Under contract", inspection: "Inspection", appraisal: "Appraisal", financing_pending: "Waiting on financing",
  closing_prep: "Getting ready to close", closing: "Closing", closed: "Closed", lost: "Did not close",
}

/** transaction_participants.party_role and the closing team. */
export const PARTY_ROLE_LABEL: Readonly<Record<string, string>> = {
  buyer: "Buyer", seller: "Seller", buyer_attorney: "Buyer's attorney", seller_attorney: "Seller's attorney", lender_attorney: "Lender's attorney",
  settlement_attorney: "Settlement attorney", escrow_company: "Escrow company", title_company: "Title company",
  other_settlement_entity: "Settlement company", lender: "Lender", transaction_coordinator: "Transaction coordinator",
  buyer_agent: "Buyer's agent", seller_agent: "Seller's agent", listing_agent: "Listing agent", agent: "Agent",
}

// TOMBSTONE (wave 159 round QZ, lane FL — CLAUDE.md §1 case 1 / §6): VENDOR_CATEGORY_LABEL (8 of 40 vendors.category keys)
// stood here beside a complete map that spelled the same keys differently ("Title" vs "Title Company"). MERGED onto the survivor
// lib/kernel/vendor-categories.ts:84 VENDOR_CATEGORY_LABELS (its sentence-case words moved there, so the portal
// still reads "Pest control" and now reads "Title company" for `title` rather than "Title"); read it through
// plainLabel(VENDOR_CATEGORY_LABELS, category). Do not re-add a vendor-category map here.

/** marketing_campaigns.campaign_type — the WORDS only (159K2 follow-up 3). This map never decides what can be CHOSEN: the
 *  pickers take their options from the live CHECK in the generated cache (scripts/check-vocabularies.ts), the same array the
 *  campaign door enforces (lib/kernel/marketing.ts MARKETING_CAMPAIGN_TYPES). A stored value outside it (a legacy row) still
 *  reads as its own words, shown read-only, never offered. */
export const CAMPAIGN_TYPE_LABEL: Readonly<Record<string, string>> = {
  ad: "Ad", direct_mail: "Direct mail", listing_bundle: "Listing bundle", newsletter: "Newsletter", omni: "Multi-channel",
  podcast: "Podcast", seo: "Search (SEO)", social: "Social media", video: "Video",
}

/** A map with no entries: the value is written as words (a sentence of its own words, acronyms kept). */
export const WORDS_ONLY: Readonly<Record<string, string>> = Object.freeze({})

/** Words that keep their capitals when a key is written out as a sentence. */
const KEEP_CAPS: Readonly<Record<string, string>> = {
  hoa: "HOA", hvac: "HVAC", "3d": "3D", ai: "AI", tc: "TC", isa: "ISA", mls: "MLS", cda: "CDA", trid: "TRID", va: "VA", fha: "FHA", usda: "USDA", pmi: "PMI",
}

/** PURE — the English for one stored value: the map's words, else a manager's name, else a capitalised sentence of the
 *  key's words (acronyms kept); `fallback` when there is no value at all. */
export function plainLabel(map: Readonly<Record<string, string>>, value: string | null | undefined, fallback = "Not recorded"): string {
  if (value === null || value === undefined || String(value).trim() === "") return fallback
  const v = String(value)
  if (map[v]) return map[v]
  // Some stores keep the same vocabulary in capitals (improvement_proposals.status PROPOSED / APPROVED): one spelling, one label.
  if (map[v.toLowerCase()]) return map[v.toLowerCase()]
  if (v in MANAGERS) return MANAGERS[v as keyof typeof MANAGERS].label
  const words = v.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  if (!words) return fallback
  const out = words.split(" ").map((w) => KEEP_CAPS[w] ?? w).join(" ")
  return out.charAt(0).toUpperCase() + out.slice(1)
}

// ─── Scope basis, in words (wave 159 round QZ, lane QU0) ──────────────────────────────────────────────────────────────────
// The round-Z review: the Command Center's "Showing:" line printed the hierarchy's own basis lines verbatim — "office admin
// pinned to 0000c101-0000-…; leads team 0000c201-…". The resolver keeps ids in its basis (the proofs assert them); the screen
// prints this sentence instead: each id becomes the office's or team's NAME from `names`, an id with no name becomes "an
// office" / "a team" / "a record", and a line that cites the rulebook (a parenthesis naming CLAUDE.md) loses the parenthesis.
// A UUID can never leave this function.

const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

const SCOPE_BASIS_WORDS: ReadonlyArray<readonly [RegExp, (name: string | null) => string]> = [
  [/^tenant leadership grant$/i, () => "leadership of the whole brokerage"],
  [/^owner of record\b/i, () => "owner of the brokerage"],
  [/^single-office tenant admin\b/i, () => "admin of a single-office brokerage"],
  [/^office leadership grant (\S+)$/i, (n) => `office leadership of ${n ?? "an office"}`],
  [/^managing broker of (\S+)$/i, (n) => `managing broker of ${n ?? "an office"}`],
  [/^office admin pinned to (\S+)$/i, (n) => `office admin at ${n ?? "an office"}`],
  [/^leads team (\S+)$/i, (n) => `leads ${n ?? "a team"}`],
  [/^team leadership grant (\S+)$/i, (n) => `team leadership of ${n ?? "a team"}`],
  [/^own work$/i, () => "your own work"],
]

/** PURE — the hierarchy's basis lines as a person reads them: ids replaced by names (never printed), duplicates dropped. */
export function plainScopeBasis(lines: readonly string[] | null | undefined, names: Readonly<Record<string, string>> = {}): string[] {
  const out: string[] = []
  for (const raw of lines ?? []) {
    const line = String(raw ?? "").replace(/\s*\([^)]*CLAUDE\.md[^)]*\)/g, "").trim()
    if (!line) continue
    let said: string | null = null
    for (const [re, words] of SCOPE_BASIS_WORDS) {
      const m = line.match(re)
      if (!m) continue
      const id = m[1] ?? null
      said = words(id ? (names[id] ?? names[id.toLowerCase()] ?? null) : null)
      break
    }
    if (said === null) said = line.replace(UUID_IN_TEXT, (id) => names[id] ?? names[id.toLowerCase()] ?? "a record")
    // Belt and braces: a name that itself looked like an id, or a pattern this map does not know, still cannot print one.
    said = said.replace(UUID_IN_TEXT, "a record")
    if (!out.includes(said)) out.push(said)
  }
  return out
}

// ─── The scope, by NAME ─────────────────────────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/dashboard/admin/command-center/words.ts (wave 159 QZ lane FK, import budget) — the Command Center's
// scope-by-name helpers (lane FA), byte-for-byte, beside plainScopeBasis above: the page (app/dashboard/admin/command-center/
// page.tsx) already read this module for the basis lines, so the pill, the Viewing select and the "Showing:" line now read their
// words from the same place. That file's `plural` was a copy of THE ONE PLURAL HELPER and merged onto lib/utils.ts pluralize.
//
// (lane FA:) The reviewer read "One office" / "My team" in the scope pill and the Viewing select of an office broker and a team
// lead whose office and team have names. The header chip keeps the shell's one scope vocabulary (lib/kernel/egress-scope.ts
// describeScope — app/config/navigation-config.ts scopeWords, lane FC's); the Command Center's own pill, select and "Showing:"
// line say the NAME, once. An id with no name falls back to the vocabulary's words — a UUID is never printed.

const officeWords = (name: string) => (/\boffice\b/i.test(name) ? name : `${name} office`)
const teamWords = (name: string) => (/\bteam\b/i.test(name) ? name : `${name} team`)
const listed = (names: readonly string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`

/**
 * PURE — the scope this view shows, by name: "Harbor Office", "Coastline Collective team", "North office and South office",
 * "Dana Reyes's work". `fallback` (the scope vocabulary's own words) when any id in it has no name, or the scope is the whole
 * brokerage.
 */
export function namedScopeLabel(
  scope: { kind: "brokerage" | "location" | "team" | "agent"; officeIds: readonly string[]; teamIds: readonly string[]; agentName?: string | null },
  names: Readonly<Record<string, string>>,
  fallback: string,
): string {
  const named = (ids: readonly string[], words: (n: string) => string) => {
    const out = ids.map((id) => String(names[id] ?? "").trim())
    return ids.length > 0 && out.every(Boolean) ? listed(out.map(words)) : null
  }
  if (scope.kind === "location") return named(scope.officeIds, officeWords) ?? fallback
  if (scope.kind === "team") return named(scope.teamIds, teamWords) ?? fallback
  if (scope.kind === "agent") return scope.agentName?.trim() ? `${scope.agentName.trim()}'s work` : fallback
  return fallback
}

/** plainScopeBasis's words, as the reason the VIEWER holds the scope: [pattern, strength (lower is stronger), words — `own` when the
 *  office or team named is the one the "Showing:" label already names]. */
const SHOWING_REASON: ReadonlyArray<readonly [RegExp, number, (name: string | null, own: boolean) => string]> = [
  [/^owner of the brokerage$/i, 0, () => "you own the brokerage"],
  [/^leadership of the whole brokerage$/i, 1, () => "you lead the whole brokerage"],
  [/^admin of a single-office brokerage$/i, 2, () => "you are the admin of a single-office brokerage"],
  [/^managing broker of (.+)$/i, 3, (n, own) => (own ? "you are its managing broker" : `you are managing broker of ${n}`)],
  [/^office admin at (.+)$/i, 4, (n, own) => (own ? "you are its office admin" : `you are office admin at ${n}`)],
  [/^leads (.+)$/i, 5, (n, own) => (own ? "you lead it" : `you lead ${n}`)],
  [/^office leadership of (.+)$/i, 6, (n, own) => (own ? "you hold its office leadership" : `you hold office leadership of ${n}`)],
  [/^team leadership of (.+)$/i, 7, (n, own) => (own ? "you hold its team leadership" : `you hold team leadership of ${n}`)],
  [/^your own work$/i, 8, () => "your own work"],
]

/**
 * PURE — the "Showing:" line's reasons, in plain words, with the scope's own name said ONCE (the reviewer read the team's name in
 * the label and twice more in the reasons). Wave 159 round QZ pass 8, lane VE — the review, office broker: the box read
 * "Showing: Harbor Office — office leadership of this office; managing broker of this office", the fourth telling of the office
 * scope on the page, in the hierarchy's own words. It now says, in the second person, the STRONGEST reason the hierarchy recorded
 * for each office or team ("Showing: Harbor Office — you are its managing broker"; a team lead: "— you lead it"), from the same
 * basis lines (plainScopeBasis's words, ids already names). "its" / "it" only when the label names that one office or team; with
 * several, each is named. A line this map has no words for is kept as it reads, with a name the label carries said "this office" /
 * "this team", as before; reasons that then read alike collapse to one.
 */
export function basisOnce(words: readonly string[], labelNames: readonly string[], kind: "office" | "team"): string[] {
  const only = labelNames.filter((n) => n.trim()).length === 1 ? labelNames.find((n) => n.trim())!.trim() : null
  const best = new Map<string, { rank: number; said: string }>()
  for (const w of words) {
    let key = w, rank = 9, said = w
    const rule = SHOWING_REASON.find(([re]) => re.test(w))
    if (rule) {
      const name = (w.match(rule[0])?.[1] ?? "").trim() || null
      key = name ?? "the brokerage"
      rank = rule[1]
      said = rule[2](name, !!name && name === only)
    } else {
      for (const n of labelNames) if (n.trim()) said = said.split(n).join(`this ${kind}`)
      key = said
    }
    const prev = best.get(key)
    if (!prev || rank < prev.rank) best.set(key, { rank, said })
  }
  const out: string[] = []
  for (const { said } of [...best.values()].sort((a, b) => a.rank - b.rank)) if (!out.includes(said)) out.push(said)
  return out
}
