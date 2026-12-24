import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * THE ONE PLURAL HELPER (wave 159 round QZ, lane FC — the review read "1 agents", "Check in with 1 contacts", "1 overdue
 * actions"). The noun agrees with the count: singular for exactly 1, else the plural form (`${singular}s` unless an irregular
 * one is given). Pure; safe on the server and in the browser.
 *
 *   pluralNoun(1, "contact")            → "contact"
 *   pluralNoun(2, "reply", "replies")   → "replies"
 *   pluralize(1, "agent")               → "1 agent"
 *   pluralize(1234, "contact")          → "1,234 contacts"
 *   pluralize(0, "overdue action")      → "0 overdue actions"
 *
 * Three files still carry a module-local copy (lib/intelligence/standup-narrative.ts, lib/kernel/intelligence-report.ts,
 * lib/fatigue/fatigue-display.ts — each `const plural = …`); they agree with this one and are the next to merge onto it.
 *
 * MERGED HERE (wave 159 QZ lane FK, import budget — CLAUDE.md §1 case 1, §6): app/dashboard/admin/command-center/words.ts
 * `plural(n, one, many = one + "s")` was a fourth, EXPORTED copy with this signature and, for every finite count, this output
 * (en-US grouped digits and the agreeing noun). Its five callers in the Command Center (autonomy-accuracy-card, exceptions-first-
 * panel, command-center-client, trust-meter, manager-activity-feed) call pluralize below; the file is gone and its scope-by-name
 * helpers live in app/components/layout/plain-label.ts (namedScopeLabel, basisOnce).
 */
export function pluralNoun(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`)
}

/** The count and its agreeing noun, the count grouped for reading ("1,234 contacts"). See pluralNoun. */
export function pluralize(count: number, singular: string, plural?: string): string {
  const shown = Number.isFinite(count) ? new Intl.NumberFormat("en-US").format(count) : String(count)
  return `${shown} ${pluralNoun(count, singular, plural)}`
}

// TOMBSTONE (wave 159, lane 159K3 — CLAUDE.md §1 case 1 / §6): a second label map (`plainLabel(value)`) stood here for one
// commit. MERGED onto the survivor app/components/layout/plain-label.ts:67 plainLabel(map, value, fallback) — its statuses,
// STAGE_LABEL, PARTY_ROLE_LABEL, WORDS_ONLY and the kept acronyms now live there (vendor categories: lib/kernel VENDOR_CATEGORY_LABELS).
