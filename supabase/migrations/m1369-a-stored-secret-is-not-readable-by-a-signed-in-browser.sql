-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15, after test:wave159-qr §B read 0 SESSION readers of a secret column on the integration head — ledger 20261216145025 m1369_a_stored_secret_is_not_readable_by_a_signed_in_browser; Part 2 (config) stays HELD and was not sent; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 08-m1472-m1369-applied.md). — Wave 159
-- m1369 — a stored secret is not readable by a signed-in browser (lane 159A4). Owner section: docs/operations/WAVE159-OWNER-SQL-PACKETS.md
-- "Packet 11 — m1369".
--
-- WHO RUNS IT: the owner, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, as `postgres` (the owner of all nine
-- tables, and the grantor of the grants revoked here). No lane, agent or integrator runs it.
--
-- WHY
--   `anon` and `authenticated` hold TABLE-level SELECT on nine tables that store provider secrets. Row security decides WHICH
--   ROWS a seat reads; it never decides WHICH COLUMNS. So any seat a table's SELECT policy admits can ask PostgREST for a secret
--   column straight from the browser (`?select=api_key`), and the one server-side masker (maskStaffSecret,
--   lib/platform/staff-action-gate.ts:176) never sees that request. On global_settings the SELECT policy admits every seat in the
--   brokerage. The service role (server code, after its own gate) is the only reader that needs these columns.
--
-- HOW — a column REVOKE cannot narrow a table grant
--   A table-level SELECT grant covers every column, and `REVOKE SELECT (col)` does not carve a column out of it (it removes only
--   a column-level grant, of which there are none today). So, per table:
--     1. REVOKE SELECT ON TABLE … FROM anon, authenticated  (also clears any column-level SELECT those roles hold)
--     2. GRANT SELECT (<every column except the secret ones>) ON TABLE … TO anon, authenticated
--   INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER grants are not touched. service_role and postgres are not touched.
--   Consequences the owner accepts by running it:
--     - `select("*")` (and `.select()` with no argument) by anon/authenticated on these nine tables is refused 42501 "permission
--       denied for table …". Census: 0 such session or browser callers today (the 6 `*` reads all use the service client).
--     - A filter, ORDER BY or upsert (ON CONFLICT DO UPDATE SET col = EXCLUDED.col) that names a secret column is refused 42501
--       for anon/authenticated. Plain INSERT, and UPDATE without RETURNING the secret, still work.
--     - A column ADDED to one of these tables later is NOT readable by anon/authenticated until a GRANT SELECT (col) names it.
--   The session-client code that stops working is listed, per column, in the owner section ("Code waiting on this packet —
--   session-client readers that stop working"). Run this only after those doors are moved to the service path, or accept them.
--
-- NOT IN THIS PACKET (held, Part 2): `config` jsonb on platform_credentials and agent_api_credentials can carry a provider key
--   (e.g. the IDX partner key, a Twilio auth token). A column privilege cannot hide one jsonb key, so `config` stays readable here;
--   the server masks it on display (redactConfigSecrets, app/actions/settings/integrations.ts). The held statement is below,
--   commented out, and is NOT part of this packet.
--
-- EVIDENCE (lane 159A4 live reads; read-only catalog SELECTs and counts; no value read)
--   2026-12-07T21:23Z  has_table_privilege SELECT true for anon, authenticated and service_role on all nine; row security on for
--                      all nine; 0 columns with their own ACL; SELECT grantees postgres, anon, authenticated, service_role.
--   2026-12-07T21:24Z  information_schema column names per table equal scripts/schema-snapshot.ts (167 columns, 24 secret).
--   2026-12-07T21:25Z  0 views and 0 public functions reference these tables' secret columns.
--   2026-12-07T21:27Z  all nine tables hold 0 rows (nothing is exposed today; the grant is latent).
--   2026-12-07T21:44Z–21:45Z the owner section's three BEFORE queries, run exactly as written there: owner and grantor
--                      postgres on all nine; every live column named by this file and none absent; 24 | 24 | 24 | 24 | 143 | 143 | 143 | 9.
--
-- DRY RUN: not possible from a lane (DDL). The BEFORE readback in the owner section proves every column named below exists and
-- that no live column is left unnamed (a new column makes it STOP).

BEGIN;

-- 1. agent_api_credentials — secret: access_token, api_key, api_secret, refresh_token
REVOKE SELECT ON TABLE public.agent_api_credentials FROM anon, authenticated;
GRANT SELECT (agent_id, brokerage_id, config, created_at, error_message, id, is_active, is_verified, last_verified_at, service_name,
  service_type, token_expires_at, updated_at) ON TABLE public.agent_api_credentials TO anon, authenticated;

-- 2. brokerage_settings — secret: dotloop_access_token, esign_api_key, ghl_api_key, google_calendar_token, idx_api_key
REVOKE SELECT ON TABLE public.brokerage_settings FROM anon, authenticated;
GRANT SELECT (active_listing_sources, brokerage_id, created_at, esign_provider, id, live_agent_face_provider_order,
  review_request_delay_days, settings, social_accounts, updated_at) ON TABLE public.brokerage_settings TO anon, authenticated;

-- 3. global_settings — secret: airtable_api_key (retired, still live until m771), ghl_api_key, smtp_password
REVOKE SELECT ON TABLE public.global_settings FROM anon, authenticated;
GRANT SELECT (additional_settings, agent_notification_enabled, app_logo_url, app_name, brokerage_id, buyer_notification_enabled,
  created_at, created_by_user_id, currency_symbol, date_format, email_notifications_enabled, fiscal_year_start, font_family,
  from_email, from_name, id, primary_color, push_notifications_enabled, secondary_color, seller_notification_enabled,
  sms_notifications_enabled, smtp_host, smtp_port, smtp_username, timezone, updated_at) ON TABLE public.global_settings TO anon, authenticated;

-- 4. integration_credentials — secret: api_key, api_secret
REVOKE SELECT ON TABLE public.integration_credentials FROM anon, authenticated;
GRANT SELECT (brokerage_id, created_at, id, is_active, provider_name, updated_at, webhook_url)
  ON TABLE public.integration_credentials TO anon, authenticated;

-- 5. platform_credentials — secret: access_token, api_key, refresh_token
REVOKE SELECT ON TABLE public.platform_credentials FROM anon, authenticated;
GRANT SELECT (account_id, account_name, agent_user_id, api_url, brokerage_id, config, created_at, id, is_active, last_synced_at,
  last_tested_at, owner_id, owner_type, platform, scope, sync_error, test_status, token_expires_at, updated_at)
  ON TABLE public.platform_credentials TO anon, authenticated;

-- 6. provider_monitors — secret: webhook_secret_ciphertext (secret_env holds an environment variable NAME, not a secret)
REVOKE SELECT ON TABLE public.provider_monitors FROM anon, authenticated;
GRANT SELECT (brokerage_id, cadence, created_at, created_by_user_id, deliveries, id, last_delivery_at, last_delivery_event_id,
  market_id, play_key, provider, provider_monitor_id, search, secret_env, status, updated_at, webhook_path)
  ON TABLE public.provider_monitors TO anon, authenticated;

-- 7. social_media_accounts — secret: access_token, refresh_token
REVOKE SELECT ON TABLE public.social_media_accounts FROM anon, authenticated;
GRANT SELECT (account_id, account_name, agent_id, brokerage_id, created_at, id, is_active, platform, scope, token_expires_at,
  updated_at, user_id) ON TABLE public.social_media_accounts TO anon, authenticated;

-- 8. tenant_webhook_subscriptions — secret: previous_secret, secret
REVOKE SELECT ON TABLE public.tenant_webhook_subscriptions FROM anon, authenticated;
GRANT SELECT (active, brokerage_id, consecutive_failures, created_at, created_by, description, disabled_at, disabled_reason, events,
  failure_count, id, last_failure_at, last_success_at, previous_secret_expires_at, secret_rotated_at, updated_at, url)
  ON TABLE public.tenant_webhook_subscriptions TO anon, authenticated;

-- 9. vendor_marketplace_profiles — secret: api_key, api_key_encrypted
REVOKE SELECT ON TABLE public.vendor_marketplace_profiles FROM anon, authenticated;
GRANT SELECT (api_endpoint, category, company_name, created_at, default_revenue_share_percent, description, id, logo_url,
  payout_method, revenue_share_percent, status, stripe_account_id, stripe_customer_id, stripe_onboarding_complete,
  stripe_subscription_id, subscription_status, subscription_tier, support_email, support_phone, updated_at, user_id, website)
  ON TABLE public.vendor_marketplace_profiles TO anon, authenticated;

COMMIT;

-- PART 2 — HELD, NOT PART OF THIS PACKET. Taking `config` away from the browser would also take it from the session readers
-- named in the owner section (getMaskedCredentials, getPlatformCredentials, the provider test route). Shown so the owner sees the
-- shape; do not run it with this packet:
--   REVOKE SELECT ON TABLE public.platform_credentials FROM anon, authenticated;
--   GRANT SELECT (<the Part 1 list for platform_credentials, minus config>) ON TABLE public.platform_credentials TO anon, authenticated;
--   (and the same for agent_api_credentials)

-- ROLLBACK (exact inverse; a table-level REVOKE also clears the column-level grants made above, then the table grant returns):
--   BEGIN;
--   REVOKE SELECT ON TABLE public.agent_api_credentials        FROM anon, authenticated;  GRANT SELECT ON TABLE public.agent_api_credentials        TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.brokerage_settings           FROM anon, authenticated;  GRANT SELECT ON TABLE public.brokerage_settings           TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.global_settings              FROM anon, authenticated;  GRANT SELECT ON TABLE public.global_settings              TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.integration_credentials      FROM anon, authenticated;  GRANT SELECT ON TABLE public.integration_credentials      TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.platform_credentials         FROM anon, authenticated;  GRANT SELECT ON TABLE public.platform_credentials         TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.provider_monitors            FROM anon, authenticated;  GRANT SELECT ON TABLE public.provider_monitors            TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.social_media_accounts        FROM anon, authenticated;  GRANT SELECT ON TABLE public.social_media_accounts        TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.tenant_webhook_subscriptions FROM anon, authenticated;  GRANT SELECT ON TABLE public.tenant_webhook_subscriptions TO anon, authenticated;
--   REVOKE SELECT ON TABLE public.vendor_marketplace_profiles  FROM anon, authenticated;  GRANT SELECT ON TABLE public.vendor_marketplace_profiles  TO anon, authenticated;
--   COMMIT;
-- After the rollback, the owner section's AFTER readback returns the BEFORE numbers again.
