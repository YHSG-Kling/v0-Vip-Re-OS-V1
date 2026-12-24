-- APPLIED LIVE 2026-12-03 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) (wave 158, lane 158E) — applied by the integrator and AWAITING OWNER ACCEPTANCE (additive: one new table with its CHECKs, indexes and row security; the read policy was narrowed to tenant staff before applying; read back: 14 columns, row security on, 0 rows, 5 CHECKs, 4 indexes, 2 policies). Before it was applied every writer below resolved
-- the refusal (42P01) and said so — a booking is never undone by a missing intake table.
--
-- m1241 — ONE SELLER INTAKE PER SELLER, ASKED AT BOOKING, EVERY ANSWER WITH ITS PROVENANCE (owner ruling 2026-12-03: "when making
-- this listing appointment, one of the questions should be asked if the seller could tell what upgrades they did why owning the
-- property and any other questions that could help personalize the presentation and/or cma").
--
-- Before this, nothing asked a booked seller anything: the only upgrade store is property_upgrades, which is LISTING-keyed
-- (listing_id), and a listing-appointment prospect has no listing row yet — so a seller who booked through the home-value page,
-- the agent's calendar, the AI ISA or a staff door had no place for "we replaced the roof in 2021" to land, and the CMA/builder
-- (lib/cma/seller-upgrades.ts loadSellerUpgradesForListing) could only ever read an empty list for them.
--
-- WRITER: lib/cma/seller-upgrades.ts — openSellerIntakeForBooking (called by the ONE trigger every booking door already calls,
-- lib/workflow-orchestrator/chains/listing-appt-prep.ts fireListingAppointmentSetForBooking), recordSellerIntakeAnswers (seller
-- by bearer token, agent/staff by session — the tenant is the ROW's, never a body's), deferSellerIntake ("I'll send this later").
-- READERS: lib/cma/seller-upgrades.ts loadSellerStatedUpgrades (CMA + presentation builder), the chain's enroll_drip step (the
-- seller-prep chapter), the agent's appointment desk (app/actions/listing-appointment-copilot.ts).
--
-- answers jsonb: { <question_key>: { value, said_by: 'seller'|'agent'|'staff'|'ai_isa', said_by_user_id, door, at,
--                  history: [ { value, said_by, said_by_user_id, door, at } ... ] } }   — an agent edit keeps the seller's words.
-- requests jsonb: [ { calendar_event_id, door, at } ... ] — every booking/door that asked (one row per seller, one entry per ask).
-- seller_token_hash: sha256 hex of the seller's bearer link token (the token itself is never stored).
--
-- Tenant column / row security: brokerage_id NOT NULL, RLS on; tenant staff of the same brokerage may read; writes are the
-- service role's (every writer gates the actor first, then uses the service client — CLAUDE.md §4). No statement needs the
-- owner's privileged role beyond the integrator's normal migration role.
-- Rollback: DROP TABLE public.seller_intakes; (owner SQL — destructive; the answers are seller-provided facts).

CREATE TABLE IF NOT EXISTS public.seller_intakes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id       uuid NOT NULL REFERENCES public.brokerages(id) ON DELETE CASCADE,
  contact_id         uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  calendar_event_id  uuid NULL REFERENCES public.calendar_events(id) ON DELETE SET NULL,
  listing_id         uuid NULL REFERENCES public.listings(id) ON DELETE SET NULL,
  agent_user_id      uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'requested',
  opened_door        text NOT NULL,
  answers            jsonb NOT NULL DEFAULT '{}'::jsonb,
  requests           jsonb NOT NULL DEFAULT '[]'::jsonb,
  seller_token_hash  text NULL,
  deferred_at        timestamptz NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_intakes_status_check CHECK (status IN ('requested', 'deferred', 'partial', 'complete', 'closed')),
  CONSTRAINT seller_intakes_opened_door_check CHECK (opened_door IN ('seller_self_booking', 'agent_calendar', 'ai_isa', 'staff', 'portal', 'cron_safety_net')),
  CONSTRAINT seller_intakes_token_hash_check CHECK (seller_token_hash IS NULL OR seller_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT seller_intakes_answers_object_check CHECK (jsonb_typeof(answers) = 'object'),
  CONSTRAINT seller_intakes_requests_array_check CHECK (jsonb_typeof(requests) = 'array')
);

-- One OPEN intake per seller per tenant: a second booking (any door, a reschedule) re-uses it rather than asking again.
CREATE UNIQUE INDEX IF NOT EXISTS seller_intakes_one_open_per_contact
  ON public.seller_intakes (brokerage_id, contact_id) WHERE status <> 'closed';
CREATE UNIQUE INDEX IF NOT EXISTS seller_intakes_token_hash_key
  ON public.seller_intakes (seller_token_hash) WHERE seller_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS seller_intakes_calendar_event_idx ON public.seller_intakes (calendar_event_id);

ALTER TABLE public.seller_intakes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seller_intakes_tenant_select ON public.seller_intakes;
-- NARROWED BY THE INTEGRATOR BEFORE APPLYING (wave 158): the header says "tenant STAFF of the same brokerage may read", but the
-- first draft admitted every seat whose brokerage matched — a client or vendor seat could have read another seller's answers
-- (their timing, their biggest worry) straight through the API. is_tenant_staff_seat() (m530) is the existing staff test.
CREATE POLICY seller_intakes_tenant_select ON public.seller_intakes FOR SELECT TO authenticated
  USING (brokerage_id = public.current_user_brokerage_id() AND public.is_tenant_staff_seat());

DROP POLICY IF EXISTS service_role_seller_intakes ON public.seller_intakes;
CREATE POLICY service_role_seller_intakes ON public.seller_intakes FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMENT ON TABLE public.seller_intakes IS
  'Wave 158E: the ONE seller intake asked at/after a listing-appointment booking (every door). Voluntary; every answer carries who said it, when and through which door; agent edits keep history. Writer: lib/cma/seller-upgrades.ts.';
