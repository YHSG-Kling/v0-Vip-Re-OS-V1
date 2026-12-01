# Wave 157 — D22 approval tiers for the "human or platform authority" paths

Lane 157O.2, 2026-11-30. Owner ruling D22 (amended): risk-tiered, governed AI approval outcomes. The rows are exactly the rows
`docs/architecture/WAVE156-OWNER-HELD-ADJUDICATION.md` recommended as **human/platform authority**. The code that enforces this table
is `lib/kernel/approval-tiers.ts` (`D22_APPROVAL_PATHS`, policy `d22_approval_tiers@1`); `scripts/wave157-o2-guard.ts` §A holds the
code table, this table and the adjudication's set equal (derived, never retyped).

## How a decision works

- **The decision is pure** (`decideApprovalTier`): no model, no I/O. It returns `allow` / `refuse` / `hold` / `needs_review` with the
  policy ref, the verified scope, the authority required and the authority seen, the AI suggestion (recorded) and its claims (recorded
  as `claimsIgnored`, never read), the decision time, an expiry and an idempotency key.
- **The initiator is built by the door from its own gate** — a session user with the capability / access the gate answered, a scheduler
  that passed `verifyCronAuth`, or a model / manager (a proposal, never authority). Nothing in a request body can name the initiator.
- **Re-checked at execution** (`recheckApprovalDecision`): the authority is re-read (`requirePlatformCapability`, the principal check);
  an expired decision, a revoked or read-only grant, or a different path / tenant / subject / initiator refuses.
- **Recorded on the existing arbiter.** Platform acts (no tenant — a tenant is never invented): a `d22.approval.decided` and a
  `d22.approval.executed` row in `superadmin_audit_log` through `recordPlatformEvidence`, read on `/dashboard/superadmin/audit`; a platform
  decision is consumed inside the one call that made it, and a second execution of the same decision is refused (claimed in process —
  the audit log is deliberately not read back there, see the lane report). Tenant acts: an approval-plane decision row on `agent_action_ledger`, and the execution
  through `withActionLedger` carrying it as an `ArbiterDecisionRef`, so the existing sink re-checks tenant, office and expiry, and the
  ledger's unique idempotency key makes it at-most-once.
- **Classes.** `SELF_SERVICE_OR_OBSERVATION`: automatic on the verified session subject. `POLICY_AUTOMATABLE`: a person holding the
  authority, or a registered automation policy within its per-run budget — no second human review; a model alone starts nothing.
  `PRIVILEGED_HUMAN_CONTROLLED`: only the verified session of a person holding the named authority (platform capability with WRITE, or
  the tenancy principal); a model or a manager is escalated (`needs_review`), a policy is refused.

## The rows

| row | class | caller | initiating actor | risk / impact | typed proposal or AI suggestion | deterministic allow / hold / refuse rule | required real authority | optional human sign-off | receipt | read-back |
|---|---|---|---|---|---|---|---|---|---|---|
| `server_action:app/actions/notifications.ts#markNotificationRead` | **SELF_SERVICE_OR_OBSERVATION** | the bell / notifications page | the signed-in seat | own row only; reversible | none | the update is pinned `.eq("user_id", ctx.userId)`; zero rows = refused ("not found"); a read-only act-as grant is refused by `resolveWriteContext` | the session subject | none | `notifications.read_at` on the row | the bell (`getNotifications`) |
| `server_action:app/actions/notifications.ts#markAllRead` | **SELF_SERVICE_OR_OBSERVATION** | the notifications page | the signed-in seat | own rows only; reversible | none | pinned to `user_id = session`; read-only act-as refused | the session subject | none | `notifications.read_at` | the bell |
| `server_action:app/actions/workflows.ts#logUserActivity` | **SELF_SERVICE_OR_OBSERVATION** | `app/components/layout/app-shell.tsx` (session start) | the signed-in seat | one own audit row | none | only the verb `session_started`; `user_id` from the session; a refused insert reads false | the session subject | none | `audit_log` row | the audit trail readers |
| `server_action:app/actions/twin-scenario.ts#simulateTwinScenario` | **SELF_SERVICE_OR_OBSERVATION** | the twin scenario surface | the tenant admin | none — a simulation; writes only its own evidence row | the lever set (the projection is recomputed server-side) | tenant from the session; tenant-admin roster; entitlement; evidence `skipped / simulated_no_action` | tenant admin (session) | none | `agent_action_ledger` `twin.scenario.simulate` | the scenario view / flight recorder |
| `server_action:app/actions/superadmin/provider-posture.ts#getFullProviderPostureAction` | **SELF_SERVICE_OR_OBSERVATION** | the staff provider console | platform staff (`providers`) | read-only sweep, zero vendor calls | none | `requirePlatformCapability("providers")`; DB + env reads only | staff `providers` (read) | none | `superadmin_audit_log` `provider_posture.full_registry_swept` | `/dashboard/superadmin/audit` |
| `server_action:app/actions/superadmin/ai-ops.ts#runCredentialRefreshAction` | **POLICY_AUTOMATABLE** | the AI-ops "Refresh now" button; the credential-refresh cron | platform staff (`ai_ops`, write) or the scheduler (`CRON_SECRET`) | refreshes expiring OAuth tokens in place; reversible; provider-gated; encrypted on write | a model may recommend a refresh — it starts nothing | cron: registered policy `platform:credential_refresh_cron` (verified by `verifyCronAuth`), ≤ 1,500 rows/run (the sweep's own bound) → allow, no person; over budget / unregistered policy / a model → hold | staff `ai_ops` write, or the registered cron policy | none (no second review) | `d22.approval.decided` + `d22.approval.executed` (actual counts) | `/dashboard/superadmin/audit`; the rotation panel |
| `server_action:app/actions/superadmin/ai-ops.ts#replaySignalAction` | **POLICY_AUTOMATABLE** | the AI-ops dead-letter list | platform staff (`ai_ops`, write) | re-publishes ONE open signal; bounded retry | a model may recommend the replay | only an `open` signal; staff `ai_ops` write → allow; a model → hold (no policy registered for model initiation) | staff `ai_ops` write | none | `d22.approval.*` + `ai_ops.signal_replayed` | `/dashboard/superadmin/audit`; `manager_signals` |
| `server_action:app/actions/admin/create-subscriber.ts#retrySubscriberInvite` | **POLICY_AUTOMATABLE** | the subscriber provisioning screen | platform staff (`tenants`, write) | resends a magic link to a seat that already exists on that brokerage | none | target check: the address is already a user of THAT brokerage with a user type; staff `tenants` write → allow; a model → hold | staff `tenants` write | none | `d22.approval.*` + `subscriber.invite.resent` | brokerage audit list (`brokerage-management.ts`) |
| `http:/api/admin/system/providers/test` | **POLICY_AUTOMATABLE** | the staff providers page | platform staff (superadmin session) | a free credential probe; the one billed check refuses itself | none | `requireSuperadminAuth`; provider in the probe table; staff `providers` write → allow (it previously left no record) | staff `providers` | none | `d22.approval.*` | `/dashboard/superadmin/audit` |
| `server_action:app/actions/superadmin/secret-migration.ts#resealLegacyPlaintextSecretsAction` | **PRIVILEGED_HUMAN_CONTROLLED** | the sentinel console | platform staff (`sentinel`, write) | rewrites stored secrets platform-wide | AI may detect plaintext and propose a re-seal | staff `sentinel` WRITE in their own session → allow; read-only → refuse; a model / manager → needs_review (escalated); a policy → refuse | staff `sentinel` write | — (the act IS the human decision) | `d22.approval.*` + `legacy_plaintext_secrets_resealed` (counts only) | `/dashboard/superadmin/audit` |
| `server_action:app/actions/superadmin/platform-announcements.ts#postPlatformAnnouncementAction` | **PRIVILEGED_HUMAN_CONTROLLED** | the staff home composer | platform staff (`announcements`, write) | a platform-wide notice to every staffer | AI may draft copy | staff `announcements` WRITE → allow; a model → needs_review; a policy → refuse | staff `announcements` write | — | `d22.approval.*` + `platform_announcement.posted` | the staff bell; `/dashboard/superadmin/audit` |
| `server_action:app/actions/superadmin/stripe-webhook-events.ts#registerStripeWebhookEventsAction` | **PRIVILEGED_HUMAN_CONTROLLED** | the launch checklist | platform staff (`providers`, write) | changes the platform's Stripe endpoint | AI may detect drift (the dry run) | staff `providers` WRITE → allow; a model → needs_review | staff `providers` write | — | `d22.approval.*` + `stripe_webhook.events_registered` | `/dashboard/superadmin/audit` |
| `server_action:app/actions/superadmin/platform-reception.ts#bindPlatformReceptionAction` | **PRIVILEGED_HUMAN_CONTROLLED** | the reception console | platform staff (`providers`, write) | re-points the platform's own phone line (provider config) | none | staff `providers` WRITE → allow; a model → needs_review | staff `providers` write | — | `d22.approval.*` + `platform_reception.bound` | `/dashboard/superadmin/audit` |
| `server_action:app/actions/superadmin/platform-social.ts#startPlatformSocialConnectAction` | **PRIVILEGED_HUMAN_CONTROLLED** | the growth console | platform staff (`marketing`, write) | starts an OAuth connection of a platform social account | none | staff `marketing` WRITE → allow; a model → needs_review | staff `marketing` write | — | `d22.approval.*` + `platform_social.connect_started` | `/dashboard/superadmin/audit` |
| `server_action:app/actions/admin/manager-evals.ts#overrideDeliberationWinner` | **PRIVILEGED_HUMAN_CONTROLLED** | the manager-trust governance page | the broker / admin (tenant) | overrides the managers' argued winner (a governance override) | the deliberation record | tenant from the session; broker/admin principal → allow; another tenant → refuse; a model / manager → needs_review | the tenancy principal | — | ledger approval-plane decision + `governance.deliberation.override` carrying it; the override on the referral payload | the manager-trust page; flight recorder |
| `server_action:app/actions/communications.ts#notifyBrokerageAgentsAction` | **PRIVILEGED_HUMAN_CONTROLLED** | the team announcement composer; the voice assistant (for the verified speaker) | the tenancy principal | an announcement to the whole roster | `draftTeamAnnouncementAction` returns AI copy to the composer only | `isTenancyPrincipal` re-read at execution → allow; another tenant → refuse; a model → needs_review | the tenancy principal | — | ledger approval-plane decision + `tenant.announcement.post`; the notifications rows | the agents' bells; flight recorder |

**Retired row (lane 157X2, 2026-12-01).** `orchestrator_event:transaction.closing_soon` (POLICY_AUTOMATABLE) is no longer a path: lane
157N retired its dormant consumer under owner ruling D30 (tombstone at `lib/orchestrator/internal.ts:285`), and lane 157Q took it off
the adjudication's owner-held set (`docs/architecture/WAVE156-OWNER-HELD-ADJUDICATION.md:150`). The closing-gift spend it stood for is
decided where it now happens — `lib/gifting/closing-gift-handoff.ts:240` `onFinalWalkthroughScheduled` →
`lib/gifting/closing-gift-handoff.ts:338` `requestPolicyGiftOrder`, which decides through `lib/gifting/closing-gift-policy.ts`
`decidePolicyGiftOrder` (standing approval within caps → allow on the tenant policy ref; otherwise review / refuse) and leaves its
evidence on `runPaidEgress`. No door ever ran under the retired key (`runTenantUnderApprovalTier` had no caller for it), so its row in
`D22_APPROVAL_PATHS` (`lib/kernel/approval-tiers.ts`) goes with it.

## Census rows (for the integrator — see the lane report's REGISTRATIONS)

The census (`scripts/os-coverage-ledger.ts`) holds these rows as owner-held because it can derive no **registered manager** owner. The
owner's D22 ruling answers the held question: the decision owner of a privileged or self-service act is the verified person (or, for a
registered automation, the deterministic policy) — a manager name is not authority. This document does not change the census.
