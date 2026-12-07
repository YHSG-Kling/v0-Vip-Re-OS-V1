# Environment inventory (wave 143, lane 143H)

Every environment variable name this repository reads, declares or documents — which system it belongs to, what it is for, whether it is required, who owns it, how a human obtains it and how it is verified. **Names only. No value appears in this file, in `.env.example` or in the curated data behind it, and none was read to produce it.**

This page is a *derived* document. Its census block is regenerated from the code by `scripts/operations-docs-guard.ts --write` and the guard fails when the committed block no longer equals what the code produces, so a new `process.env.X` (or a new `clientIdEnv:` / `envKey:` / `secretEnv:` declaration) cannot land without a row here. The curated half — purpose, system, requirement — lives once in `scripts/operations-docs-data.ts`. The earlier survivors it extends and does not replace: `.env.example` (the documented sources), `scripts/env-var-parity.ts` (the read census, extended in wave 143 to read computed-key declarations), `lib/platform/launch-checklist.ts` (the in-product presence map and the launch tier), `docs/SERVICE-SECRETS.md` (what each shared secret opens) and `docs/architecture/PRODUCTION-ARCHITECTURE.md` §8 (the fail-closed table).

## How to read it

| Requirement | Meaning |
|---|---|
| **REQUIRED** | The platform cannot honestly onboard a paying tenant without it (launch-blocking), or a gate fails closed. |
| **DEGRADED** | Launch is possible; the capability lane runs in its honest absent/fallback mode without it. |
| **OPTIONAL** | A nice-to-have, an override, or a feature flag with a code default. |
| **PROVIDED** | Set by Vercel or Node; nothing to type in. |
| **DEV-ONLY** | Must be **unset in Production**; the code hard-gates it off there and the guard proves each gate. |
| **RETIRED** · **ALIAS** · **UNUSED** · **UNIMPLEMENTED** | Inert, a deprecated second spelling (set the survivor), declared but never obtained, or a lane that refuses honestly. |
| **CI/TOOLING** | Read by workflows, scripts or seed tooling, never by the deployed app. |

*Scope:* `server secret` is never sent to a browser; `public (browser bundle, build-time)` is inlined into the client bundle when the app is **built** (changing it needs a new build); `public by design` is a key that is safe to expose because every row it reaches is RLS-bound. *Tenancy* comes from `lib/providers/tenancy-matrix.ts`; a name with no row there is a platform-owned key. Tenant credentials (Twilio subaccounts, a tenant's Stripe or DocuSign account, OAuth tokens) are **never** environment variables — they are AES-256-GCM rows protected by `SECRETS_ENCRYPTION_KEY`.

## Owner commands that read presence without reading values

```
vercel env ls production            # names + target environments only; values are not printed
vercel env ls preview
```

In-product (presence only, no value ever carried into the result): **Superadmin → Connectors → Launch checklist** (`app/dashboard/superadmin/connectors/page.tsx:202`, `lib/platform/launch-checklist.ts`), and the live-probe board `app/actions/superadmin/go-live-readiness.ts` (a wrong key looks "configured" until the vendor rejects it — that board is what proves a key works).

<!-- GENERATED:env-inventory:BEGIN -->

<!-- GENERATED:env-inventory:END -->

## Findings this inventory surfaced (wave 143, lane 143H)

| # | Finding | Status |
|---|---|---|
| E-1 | **Twelve names declared in code had no documented source — ten of them are really read.** `XERO_CLIENT_ID/SECRET`, `PINTEREST_APP_ID/SECRET`, `TIKTOK_CLIENT_KEY/SECRET`, `TWITTER_CLIENT_ID/SECRET` are read through a computed key (`process.env[cfg.clientIdEnv]`) and `STRIPE_WEBHOOK_SECRET` / `STRIPE_VENDOR_WEBHOOK_SECRET` through `PLATFORM_WEBHOOK_ENV`; the `process.env.X` census could not see any of them. The other two (`GOOGLE_AI_API_KEY`, `PDL_API_KEY`) are declared by a registry / a settings table and read by nothing. | **Fixed:** `scripts/env-var-parity.ts` now reads declaration lines (`clientIdEnv`, `clientSecretEnv`, `envKey`, `env_key`, `secretEnv`, `envVars`, `*_ENV` tables); all twelve are documented in `.env.example` (the two unread ones classified UNUSED / ALIAS). Undocumented count moved 0 → 12 → 0 (the first move is the finder seeing what it was blind to; the 8 OAuth names were seen by the first form of the arm, the 2 Stripe secrets by the `*_ENV`-table form). |
| E-2 | **`D_ID_API_KEY` — a name nothing reads.** `CONNECTOR_REGISTRY.d_id.envKey` said `D_ID_API_KEY`; every client, the probe, the tenancy matrix, the launch checklist and `.env.example` say `DID_API_KEY`. The adapter declaration and the provider-posture env map (both derived from the registry) therefore named a variable an operator would never set. | **Fixed:** `lib/agentic-os/connector-registry.ts` (one spelling, `DID_API_KEY`); the guard's *declared-but-never-obtained* finder has a positive control built on exactly this shape. |
| E-3 | **The shared Dotloop env account is gone but two surfaces still named it.** `lib/kernel/provider-adapters.ts` declared `DOTLOOP_API_KEY` as the Dotloop credential; `.env.example` listed it without saying so; `app/actions/services-config.ts:42` shows a "connected / not configured" badge from it. | **Fixed:** the adapter declares no env credential; `.env.example` says RETIRED — DO NOT SET. **Outside lane:** the badge (`services-config.ts:42`) will read "not configured" forever for a tenant-owned integration. |
| E-4 | **`PDL_API_KEY` is a second spelling nothing reads** (`PEOPLEDATA_API_KEY` is the name the client reads). The settings page tests the wrong one, so People Data Labs shows "not configured" while the real key is set. `APIFY_API_KEY` is a third Apify spelling read only by the admin provider-test route. | **Documented as ALIAS.** **Outside lane:** `app/actions/services-config.ts:50`, `app/api/admin/system/providers/test/route.ts:49` (exact changes in the lane notes). |
| E-5 | **Two sender-identity defaults are literals** (`noreply@vipre.io`, `platform.com`). If the variables are unset, mail goes from a domain that may not be SendGrid-authenticated. | **Marked DEGRADED** and called out in the activation checklist; the literal defaults are another lane's code. |
| E-6 | **A retired model snapshot is a code default.** `DOCUMENT_AUDIT_VISION_FALLBACK_MODEL` defaults to `anthropic/claude-3-5-sonnet-20241022`. | **Unresolved:** verify it resolves in the AI Gateway catalog (no gateway credential exists here to test). Activation checklist §4. |
| E-7 | **Dev-only bypasses exist and are gated.** `NEXT_PUBLIC_DEMO_MODE`/`_PASSWORD`, `INBOUND_SKIP_SIG_VERIFY`, `ALLOW_PROD_MAINTENANCE_ROUTES`. | **Proved** by guard check A (each is gated off in production in its own source). The rule for the owner is simply: leave all four unset in Production. |
