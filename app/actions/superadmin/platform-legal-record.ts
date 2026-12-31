"use server"

// app/actions/superadmin/platform-legal-record.ts
// ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE PLATFORM LEGAL RECORD'S OWN DOOR (legal r4, P1). The company's registered name, its entity type and state, the notice
// address and email, the state it is organized in, the county of its main office and the federal court fill the platform's
// fields in every platform agreement (lib/legal/subscription-agreement.ts loadPlatformLegalFieldValues). So only the highest
// platform authority changes them: a superadmin (lib/auth/platform-guard.ts requireSuperadmin — platform_role 'superadmin', the
// gate the owner's ruling names "total control"), on a session that signed in recently or holds a second factor
// (requirePlatformStepUp). Marketing staff, who keep the brand kit, cannot (app/actions/superadmin/platform-brand.ts refuses).
//
// EVIDENCE (law 5). The change is recorded BEFORE it is written — who, the old value and the new value of every key that
// changes — and a change whose evidence is refused is not written (fail closed). agent_action_ledger.brokerage_id is NOT NULL
// (m687), and the record belongs to no brokerage, so the record of it is the platform's evidence door
// (lib/platform/platform-evidence.ts recordPlatformEvidence → superadmin_audit_log), the same door the platform approval tier
// records its decisions and receipts through; a tenant is never invented to make a ledger row fit.
//
// WHAT A CHANGE DOES TO APPROVED TERMS. Every approval records the fingerprint of its text filled with the platform's values
// (platform_contract_templates.platform_values_sha256, written by approveSubscriptionTemplate). A changed value makes another
// fingerprint, so every approved version that names the changed field stops binding — no one can accept it — until the owner
// approves it again in the product. Writing the same value again changes no fingerprint and nothing stops binding.

import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import { requireSuperadmin, requirePlatformStepUp } from "@/lib/auth/platform-guard"
import {
  loadPlatformLegalRecord, nextPlatformLegalRecord, platformLegalRecordChanges, PLATFORM_LEGAL_RECORD_KEYS, PLATFORM_LEGAL_RECORD_STAMP,
  type PlatformLegalRecord,
} from "@/lib/platform/platform-legal-record"

export async function getPlatformLegalRecordAction(): Promise<{ ok: true; record: PlatformLegalRecord; updatedAt: string | null } | { ok: false; error: string }> {
  const gate = await requireSuperadmin()
  if (!gate.ok) return { ok: false, error: gate.error }
  const read = await loadPlatformLegalRecord(createServiceClient())
  if (!read.ok) return { ok: false, error: read.error }
  return { ok: true, record: read.record, updatedAt: read.updatedAt }
}

export type SetPlatformLegalRecordResult =
  | { ok: true; record: PlatformLegalRecord; changed: Array<{ key: keyof PlatformLegalRecord; from: string | null; to: string | null }>; updatedAt: string | null }
  | { ok: false; error: string }

/** Change the platform legal record. `change` names only the keys to change (null or "" clears one); `readAt` is the record's own
 *  last-change time the screen read (null before its first change) — a record changed by someone else since then is not overwritten. */
export async function setPlatformLegalRecordAction(input: { change: Partial<Record<keyof PlatformLegalRecord, string | null>>; readAt: string | null }): Promise<SetPlatformLegalRecordResult> {
  const gate = await requireSuperadmin()
  if (!gate.ok) return { ok: false, error: gate.error }
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  // Only the record's own keys are read from the request; anything else in it is ignored.
  const change: Partial<Record<keyof PlatformLegalRecord, string | null>> = {}
  for (const k of PLATFORM_LEGAL_RECORD_KEYS) {
    const v = (input?.change as Record<string, unknown> | undefined)?.[k]
    if (v === null || typeof v === "string") change[k] = v
  }
  const svc = createServiceClient()
  const current = await loadPlatformLegalRecord(svc)
  if (!current.ok) return { ok: false, error: `${current.error} Nothing was changed.` }
  if ((input?.readAt ?? null) !== current.updatedAt) return { ok: false, error: "The legal record changed since this page read it. Reload and make the change again. Nothing was changed." }
  const next = nextPlatformLegalRecord(current.record, change)
  if (!next.ok) return { ok: false, error: next.error }
  const changed = platformLegalRecordChanges(current.record, next.record)
  // The same values again: nothing is written, no fingerprint moves, nothing stops binding.
  if (!changed.length) return { ok: true, record: current.record, changed: [], updatedAt: current.updatedAt }
  if (!current.rowId) return { ok: false, error: "The platform settings record does not exist yet, so the legal record has nowhere to be kept. Nothing was changed." }

  const { recordPlatformEvidence } = await import("@/lib/platform/platform-evidence")
  const evidence = { before: current.record, after: next.record, changed, step_up: stepUp.basis, read_at: current.updatedAt }
  const intent = await recordPlatformEvidence({ actorUserId: gate.userId, actorEmail: gate.email, action: "platform_legal_record.change", targetType: "platform_legal_record", targetId: current.rowId, details: evidence }, { client: svc })
  if (!intent.ok) return { ok: false, error: `The change could not be recorded (${intent.error}), so it was not made. Nothing was changed.` }

  const now = new Date().toISOString()
  // Compare-and-set on the record's own stamp as it was read: a change made by someone else in between is never overwritten, and
  // a brand save (which stamps only the settings row) never blocks a legal change.
  const stampCol = `legal_record->>${PLATFORM_LEGAL_RECORD_STAMP}`
  const base = svc.from("platform_settings").update({ legal_record: { ...next.record, [PLATFORM_LEGAL_RECORD_STAMP]: now }, updated_at: now }).eq("id", current.rowId)
  const { data, error } = await (current.updatedAt === null ? base.is(stampCol, null) : base.eq(stampCol, current.updatedAt)).select("id")
  if (error) return { ok: false, error: `The legal record was not saved: ${error.message}. Nothing was changed.` }
  if (!Array.isArray(data) || data.length !== 1) return { ok: false, error: "The legal record changed while this change was being saved. Reload and make the change again. Nothing was changed." }
  const receipt = await recordPlatformEvidence({ actorUserId: gate.userId, actorEmail: gate.email, action: "platform_legal_record.updated", targetType: "platform_legal_record", targetId: current.rowId, details: { ...evidence, written_at: now } }, { client: svc })
  if (!receipt.ok) console.error(`[platform legal record] the change was saved but its receipt was refused: ${receipt.error}`)
  revalidatePath("/legal"); revalidatePath("/dashboard/superadmin/contracts")
  return { ok: true, record: next.record, changed, updatedAt: now }
}
