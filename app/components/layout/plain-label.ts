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
}

/** PURE — the English for one stored value: the map's words, else a manager's name, else a capitalised sentence of the
 *  key's words; `fallback` when there is no value at all. */
export function plainLabel(map: Readonly<Record<string, string>>, value: string | null | undefined, fallback = "Not recorded"): string {
  if (value === null || value === undefined || String(value).trim() === "") return fallback
  const v = String(value)
  if (map[v]) return map[v]
  // Some stores keep the same vocabulary in capitals (improvement_proposals.status PROPOSED / APPROVED): one spelling, one label.
  if (map[v.toLowerCase()]) return map[v.toLowerCase()]
  if (v in MANAGERS) return MANAGERS[v as keyof typeof MANAGERS].label
  const words = v.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : fallback
}
