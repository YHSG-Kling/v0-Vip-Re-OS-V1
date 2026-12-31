-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- ─────────────────────────────────────────────────────────────────────────────
-- m1610 — THE BROKERAGE AI QUOTA VIEW READS THE AI LEDGER
--
-- Line 1 states this packet's status. Only the integrator applies it.
--
-- Definition replaced: scripts/1054-ai-fair-use-quotas.sql (the only file that creates
-- v_brokerage_ai_quota; no file in supabase/migrations/ does), as altered by
-- supabase/migrations/m999-views-stop-bypassing-rls-and-credential-stores-admit-staff-seats-only.sql
-- (security_invoker = true, anon revoked). Dependent: v_platform_margin
-- (scripts/1055-superadmin-platform-margin-view.sql) reads quota_status and percent_used.
--
-- WHY: the app's used-token number (lib/billing/ai-overage.ts readAITokensUsed) comes from ai_tool_usage, each
-- event once. The view still summed usage_counters, so the platform margin view could say a different number from
-- the invoice. The view now derives it the same way: rows of the current UTC month, one per
-- request_id in context_json; a row with no request_id (or unreadable JSON) counts once by its own id. context_json is TEXT
-- live and text has no ->> operator, so it is cast to jsonb only where pg_input_is_valid says it can be.
--
-- SHAPE UNCHANGED: same columns, order and types (tokens_used stays integer, as usage_counters.value). If a live
-- type differs, CREATE OR REPLACE VIEW refuses and the transaction changes nothing: stop and read the BEFORE types.
-- CREATE OR REPLACE resets view options that are not restated, so security_invoker is restated below. Grants are kept.
-- With security_invoker, a non-service reader now sees only the ai_tool_usage rows RLS shows it (the code reads this
-- view through the service client).
--
-- BEFORE readback (keep the output):
--   SELECT column_name, data_type, ordinal_position FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'v_brokerage_ai_quota' ORDER BY ordinal_position;
--   SELECT table_name, column_name, data_type FROM information_schema.columns
--    WHERE table_schema = 'public' AND (table_name, column_name) IN
--      (('ai_tool_usage','created_at'), ('ai_tool_usage','context_json'), ('ai_tool_usage','tokens_used'), ('usage_counters','value'));
--   SELECT pg_get_viewdef('public.v_brokerage_ai_quota'::regclass, true);
--   SELECT relname, reloptions, relacl FROM pg_class
--    WHERE oid IN ('public.v_brokerage_ai_quota'::regclass, 'public.v_platform_margin'::regclass);
--   SELECT brokerage_id, tokens_used, token_limit, percent_used, quota_status FROM public.v_brokerage_ai_quota ORDER BY brokerage_id;
--   SELECT count(*) FROM public.v_platform_margin;
--
-- AFTER readback:
--   1. The column query, the reloptions/relacl query and the v_platform_margin count return what they did BEFORE.
--   2. The view equals the ledger, counted independently (expect ZERO rows):
--      WITH one AS (
--        SELECT brokerage_id, coalesce(nullif(CASE WHEN pg_input_is_valid(context_json, 'jsonb') THEN (context_json::jsonb)->>'request_id' END, ''), 'row:' || id::text) AS k, min(tokens_used) AS t
--          FROM public.ai_tool_usage
--         WHERE created_at >= (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
--           AND created_at <  ((date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC')
--         GROUP BY 1, 2)
--      SELECT q.brokerage_id, q.tokens_used, coalesce(sum(one.t), 0) AS ledger
--        FROM public.v_brokerage_ai_quota q LEFT JOIN one ON one.brokerage_id = q.brokerage_id
--       GROUP BY q.brokerage_id, q.tokens_used
--      HAVING q.tokens_used <> coalesce(sum(one.t), 0);
--      (a row returned because two rows of one request_id carry different token counts is read by hand)
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

CREATE OR REPLACE VIEW public.v_brokerage_ai_quota WITH (security_invoker = true) AS
WITH period AS (
  SELECT
    date_trunc('month', now() AT TIME ZONE 'UTC')                          AS period_start,
    date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month'     AS period_end
),
one_event AS (
  SELECT DISTINCT ON (u.brokerage_id, COALESCE(NULLIF(CASE WHEN pg_input_is_valid(u.context_json, 'jsonb') THEN (u.context_json::jsonb)->>'request_id' END, ''), 'row:' || u.id::text))
    u.brokerage_id,
    u.tokens_used
  FROM public.ai_tool_usage u, period p
  WHERE u.created_at >= (p.period_start AT TIME ZONE 'UTC')
    AND u.created_at <  (p.period_end   AT TIME ZONE 'UTC')
  ORDER BY u.brokerage_id, COALESCE(NULLIF(CASE WHEN pg_input_is_valid(u.context_json, 'jsonb') THEN (u.context_json::jsonb)->>'request_id' END, ''), 'row:' || u.id::text), u.id
),
used AS (
  SELECT brokerage_id, COALESCE(SUM(tokens_used), 0)::integer AS value
  FROM one_event
  GROUP BY brokerage_id
)
SELECT
  b.id                                                AS brokerage_id,
  b.name                                              AS brokerage_name,
  COALESCE(b.plan_tier, 'solo_agent')                 AS plan_tier,
  COALESCE(pl.limit_value, -1)                        AS token_limit,
  COALESCE(pl.soft_limit_threshold, 0.80)             AS soft_threshold,
  COALESCE(uc.value, 0)                               AS tokens_used,
  CASE
    WHEN COALESCE(pl.limit_value, -1) <= 0 THEN 0
    ELSE LEAST(100, ROUND( (COALESCE(uc.value,0)::numeric / pl.limit_value) * 100 )::int)
  END                                                 AS percent_used,
  CASE
    WHEN COALESCE(pl.limit_value, -1) <= 0 THEN 'unlimited'
    WHEN COALESCE(uc.value,0) >= pl.limit_value THEN 'blocked'
    WHEN COALESCE(uc.value,0) >= FLOOR(pl.limit_value * COALESCE(pl.soft_limit_threshold, 0.80)) THEN 'warning'
    ELSE 'ok'
  END                                                 AS quota_status,
  (SELECT period_start FROM period)                   AS period_start,
  (SELECT period_end   FROM period)                   AS period_end
FROM public.brokerages b
LEFT JOIN public.plan_limits pl
  ON pl.plan_tier = COALESCE(b.plan_tier, 'solo_agent')
  AND pl.metric = 'ai_tokens_monthly'
LEFT JOIN used uc
  ON uc.brokerage_id = b.id;

COMMENT ON VIEW public.v_brokerage_ai_quota IS
  'Per-brokerage AI token quota status for the current UTC month, from the AI ledger (ai_tool_usage), one row per request_id. quota_status: ok | warning | blocked | unlimited.';

COMMIT;
