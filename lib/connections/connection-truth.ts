// lib/connections/connection-truth.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE VOCABULARY FOR "IS THIS PROVIDER CONNECTED?" (wave 157, lane 157L — provider truth; CLAUDE.md §6).
//
// Two different questions were being answered with one word:
//
//   1. ROUTING — "is there a stored credential I can call the provider with?" The credential resolvers
//      (lib/integrations/connection-manager.ts, lib/connections/resolve-scoped.ts, lib/property/rentcast-eligibility.ts,
//      lib/providers/{groundtruth-ads,stackadapt-ads,openai-ads,vibe}.ts, lib/intent/external-activity.ts) answer it.
//      Their positive answer is CREDENTIAL_FOUND — never "connected": a row that exists says nothing about whether the
//      provider accepted it, and a word that reads like health must not be renderable from it.
//   2. HEALTH, AS A PERSON READS IT — "did the provider confirm this connection?" ConnectionTruth answers it, three-way:
//        confirmed          the provider accepted it (an OAuth grant completed, or a connection test passed)
//        saved_unconfirmed  a credential is saved but no provider check has confirmed it ("Waiting for confirmation")
//        not_configured     nothing usable is saved (none, inactive, or the provider REFUSED the last check)
//      Every tenant surface that says "Connected" derives it from connectionTruthOfCredential below — one rule.
//
// Pure; no I/O.

/** The resolvers' positive answer: a stored credential exists (routing only — never rendered as "connected"). */
export const CREDENTIAL_FOUND = "credential_found" as const
export type CredentialFound = typeof CREDENTIAL_FOUND

export type ConnectionTruth = "confirmed" | "saved_unconfirmed" | "not_configured"

/** The words a person reads for each truth. "Connected" appears ONLY for a confirmed connection. */
export const CONNECTION_TRUTH_LABEL: Readonly<Record<ConnectionTruth, string>> = Object.freeze({
  confirmed: "Connected",
  saved_unconfirmed: "Waiting for confirmation",
  not_configured: "Not connected",
})

/** The verification facts the four credential stores carry (whichever the row has). */
export interface CredentialVerificationFacts {
  /** absent / null / false = not active. A row read with `.eq("is_active", true)` may pass true. */
  is_active?: boolean | null
  /** platform_credentials.test_status — 'pass' written by the OAuth callback and the connection test; 'pending' on save. */
  test_status?: string | null
  /** agent_api_credentials.is_verified. */
  is_verified?: boolean | null
  /** brokerage_integrations.status — 'connected' is written only after a token exchange or a passed test; 'error' on a refusal. */
  status?: string | null
}

/**
 * PURE — the ONE rule. A row that is missing or inactive is not_configured; a row whose last provider check FAILED
 * (test_status 'fail', integration status 'error') is not_configured (nothing usable is saved — its own panel says what
 * to do); a row a provider CONFIRMED (test_status 'pass', is_verified true, integration status 'connected') is confirmed;
 * any other active row — a key typed in, a check pending or never run (integration_credentials has no verification
 * column at all) — is saved_unconfirmed.
 */
export function connectionTruthOfCredential(row: CredentialVerificationFacts | null | undefined): ConnectionTruth {
  if (!row || row.is_active === false) return "not_configured"
  if (row.test_status === "fail" || row.status === "error" || row.status === "not_configured") return "not_configured"
  if (row.test_status === "pass" || row.is_verified === true || row.status === "connected") return "confirmed"
  return "saved_unconfirmed"
}
