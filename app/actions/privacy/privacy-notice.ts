"use server"

/**
 * app/actions/privacy/privacy-notice.ts — WAVE 157 (lane 157R.2, owner ruling D07): the signed-in person's OWN privacy-notice evidence.
 *
 * Every export is a public endpoint (CLAUDE.md §4), so each one: the SUBJECT and the TENANT come from the session (requireCaller —
 * never a body value; nobody records evidence for someone else here), then the service client, then the one writer / reader in
 * lib/privacy/privacy-notice-evidence.ts (which keeps shown ≠ acknowledged ≠ consented ≠ revoked, takes the notice version and its
 * hash from the server's read of the approved template, and refuses while the text is PENDING OWNER / COUNSEL APPROVAL).
 * Acknowledgment, consent and revocation leave an action-ledger receipt (riskClass LEGAL).
 */
import { headers } from "next/headers"
import { createServiceClient } from "@/lib/supabase/service"
import type { PrivacyPolicyType } from "@/lib/privacy/privacy-notice-evidence"

async function sessionSubject(): Promise<{ ok: true; userId: string; brokerageId: string } | { ok: false; error: string }> {
  const { requireCaller } = await import("@/lib/auth/require-caller")
  const c = await requireCaller()
  return c.ok ? { ok: true, userId: c.userId, brokerageId: c.brokerageId } : { ok: false, error: c.error }
}

async function requestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const h = await headers()
    return { ip: h.get("x-forwarded-for") ?? h.get("x-real-ip"), userAgent: h.get("user-agent") }
  } catch { return { ip: null, userAgent: null } }
}

/** The person's privacy card: the active notice version (or PENDING), shown vs acknowledged, and each consent purpose's standing. */
export async function getPrivacyNoticeStatusAction() {
  const s = await sessionSubject()
  if (!s.ok) return { ok: false as const, error: s.error }
  const P = await import("@/lib/privacy/privacy-notice-evidence")
  const status = await P.privacyNoticeStatus(createServiceClient(), s)
  if ("error" in status) return { ok: false as const, error: status.error }
  return { ok: true as const, ...status, pendingLabel: P.PRIVACY_NOTICE_PENDING_LABEL }
}

/** Record that the ACTIVE approved notice was shown to the signed-in person (the surface calls this when it renders the notice). */
export async function recordPrivacyNoticeShownAction(input: { policyType?: PrivacyPolicyType } = {}) {
  const s = await sessionSubject()
  if (!s.ok) return { ok: false as const, error: s.error }
  const { recordPrivacyNoticeEvidence } = await import("@/lib/privacy/privacy-notice-evidence")
  return recordPrivacyNoticeEvidence(createServiceClient(), s, { kind: "notice_shown", policyType: input.policyType ?? "privacy_policy", ...(await requestMeta()) })
}

/** The person acknowledges the version they were shown. Never consent. */
export async function acknowledgePrivacyNoticeAction(input: { policyType?: PrivacyPolicyType } = {}) {
  return ledgered("privacy.notice.acknowledge", { kind: "acknowledged", policyType: input.policyType ?? "privacy_policy" })
}

/** The person gives an affirmative, purpose-specific consent (texts/calls or cookies) under the version they were shown. */
export async function consentToPrivacyPurposeAction(input: { policyType: PrivacyPolicyType; affirmative: boolean }) {
  return ledgered("privacy.consent.give", { kind: "consented", policyType: input?.policyType, affirmative: input?.affirmative === true })
}

/** The person withdraws ONE of their own consents. Always possible, whatever the notice's state. */
export async function revokePrivacyConsentAction(input: { acceptanceId: string }) {
  return ledgered("privacy.consent.revoke", { kind: "revoked", revokesAcceptanceId: String(input?.acceptanceId ?? "") })
}

type EvidenceBody =
  | { kind: "acknowledged"; policyType: PrivacyPolicyType }
  | { kind: "consented"; policyType: PrivacyPolicyType; affirmative: boolean }
  | { kind: "revoked"; revokesAcceptanceId: string }

/** Module-private: the session gate, then the writer, under one action-ledger receipt (who, what, which version, what happened). */
async function ledgered(action: string, body: EvidenceBody): Promise<{ ok: true; id: string; already: boolean; kind: string } | { ok: false; error: string }> {
  const s = await sessionSubject()
  if (!s.ok) return { ok: false, error: s.error }
  const svc = createServiceClient()
  const { recordPrivacyNoticeEvidence } = await import("@/lib/privacy/privacy-notice-evidence")
  const meta = await requestMeta()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction({
    brokerageId: s.brokerageId, action, actor: { type: "user", userId: s.userId }, subject: { type: "user", id: s.userId },
    riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { evidence_kind: body.kind, policy_type: "policyType" in body ? body.policyType : null, revokes: "revokesAcceptanceId" in body ? body.revokesAcceptanceId : null },
  }, () => recordPrivacyNoticeEvidence(svc, s, { ...body, ...meta }))
  return "ok" in lr ? (lr as { ok: true; id: string; already: boolean; kind: string } | { ok: false; error: string }) : { ok: false, error: (lr as { error?: string }).error ?? "This was not recorded — please try again." }
}
