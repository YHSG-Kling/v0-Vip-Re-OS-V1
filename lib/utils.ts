import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// TOMBSTONE (wave 159, lane 159K3 — CLAUDE.md §1 case 1 / §6): a second label map (`plainLabel(value)`) stood here for one
// commit. MERGED onto the survivor app/components/layout/plain-label.ts:67 plainLabel(map, value, fallback) — its statuses,
// STAGE_LABEL, PARTY_ROLE_LABEL, VENDOR_CATEGORY_LABEL, WORDS_ONLY and the kept acronyms now live there.
