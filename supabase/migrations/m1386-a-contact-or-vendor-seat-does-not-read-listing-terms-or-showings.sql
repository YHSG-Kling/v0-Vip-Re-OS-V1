-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216030541 m1386_a_contact_or_vendor_seat_does_not_read_listing_terms_or_showings; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §18). — Wave 159
--
-- m1386 — A CONTACT OR VENDOR SEAT DOES NOT READ LISTING COMMISSION TERMS OR SHOWING DATA THAT IS NOT ITS OWN (R2E-15).
--
-- WHO RUNS IT: the OWNER, in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt, after reading
-- docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1386". No lane and no integrator applies it. The showings and
-- open-house tables themselves (showings, open_house_attendees, showing_feedback_requests, open_house_events) are lane 159B's
-- m1377 and are NOT touched here.
--
-- WHAT IS TRUE TODAY. LIVE READ 2026-12-07T21:20:19Z (pg_policies), 21:20:34Z (is_tenant_staff_seat body), 21:20:56Z (table
-- grants, triggers), 21:21:14Z (row counts), 21:25:42Z (fingerprints), 21:27:12Z (columns), 21:27:41Z (contacts
-- contact_read_self), 21:28:01Z (seat counts); lane 159B2.
--   - On listing_agreements, showing_requests, showing_feedback, showing_analytics, calendar_sync_logs and
--     calendar_sync_mappings, <t>_tenant_select, <t>_tenant_update (USING and WITH CHECK) and <t>_tenant_delete are all
--     exactly (brokerage_id = current_user_brokerage_id()) — no seat. Only <t>_tenant_insert adds is_tenant_staff_seat().
--   - So a VENDOR or CONTACT seat of the tenant reads every listing agreement's commission terms (listing_commission_rate,
--     commission_flat_amount, adjustments — "a vendor sees no financials but its own", CLAUDE.md §5), every showing request
--     (buyer-agent name, e-mail, phone) and all feedback — and can UPDATE or DELETE them.
--   - All six tables: 0 rows. Seats: 4 contact, 4 vendor; 0 contact seats are linked to a contact (contacts.contact_user_id).
--   - Fingerprints (all 24 are listed in the packets document; the six _tenant_insert policies are NOT changed).
--
-- WHAT THIS CHANGES (every policy keeps its name, command and roles; no row moves; no grant changes):
--   - <t>_tenant_update (USING and WITH CHECK) and <t>_tenant_delete on all six: (brokerage_id = current_user_brokerage_id())
--     AND is_tenant_staff_seat(). A contact or vendor seat writes none of these tables (none does today; see RISK).
--   - <t>_tenant_select on calendar_sync_logs and calendar_sync_mappings: tenant AND is_tenant_staff_seat().
--   - <t>_tenant_select on the four listing / showing tables: tenant AND (is_tenant_staff_seat() OR the contact seat's OWN row):
--       - listing_agreements: the seller's own agreement (seller_contact_id is the caller's contact) — their own terms;
--       - showing_requests: the buyer's own request (contact_id is the caller's contact) — app/portal/[contactId]/showings,
--         properties, calendar and calendar.ics read exactly these on the caller's session — or a request on the seller's own
--         listing;
--       - showing_feedback: feedback on a request for the seller's own listing (app/portal/[contactId]/listing);
--       - showing_analytics: the seller's own listing.
--     "The caller's contact" is the same rule as the live contacts policy contact_read_self: contacts.contact_user_id =
--     auth.uid(). "The seller's own listing" is a listing_agreements row naming the caller's contact as seller, read under the
--     new listing_agreements policy (contacts cannot read the listings table at all). A vendor seat gets no arm.
--
-- BEFORE readback (STOP if any value differs):
--   SELECT tablename, policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
--    WHERE schemaname = 'public' AND tablename IN ('listing_agreements','showing_requests','showing_feedback','showing_analytics',
--      'calendar_sync_logs','calendar_sync_mappings') ORDER BY 1, 2;                    -- the 24 fingerprints in the document
--   SELECT (SELECT count(*) FROM public.listing_agreements) + (SELECT count(*) FROM public.showing_requests)
--        + (SELECT count(*) FROM public.showing_feedback) + (SELECT count(*) FROM public.showing_analytics)
--        + (SELECT count(*) FROM public.calendar_sync_logs) + (SELECT count(*) FROM public.calendar_sync_mappings);   -- 0
-- AFTER readback:
--   - POSITIVE: the six _tenant_insert fingerprints are unchanged; every changed policy names is_tenant_staff_seat(); in a
--     non-production branch an agent of the tenant reads, updates and deletes a showing request and reads the listing
--     agreement; a LINKED buyer contact seat reads its own showing request; a linked seller reads its own agreement.
--   - NEGATIVE: signed in as a vendor seat of the tenant, GET /rest/v1/listing_agreements?select=listing_commission_rate
--     returns [] and GET /rest/v1/showing_requests returns []; signed in as a contact seat, another buyer's showing request
--     is not returned, and PATCH /rest/v1/showing_requests?id=eq.<own request> {"status":"cancelled"} returns [].
-- ROLLBACK (exact; restores the 2026-12-07 text — every changed policy back to the tenant-only predicate):
--   BEGIN;
--   ALTER POLICY listing_agreements_tenant_select ON public.listing_agreements USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY listing_agreements_tenant_update ON public.listing_agreements USING ((brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY listing_agreements_tenant_delete ON public.listing_agreements USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_requests_tenant_select ON public.showing_requests USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_requests_tenant_update ON public.showing_requests USING ((brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_requests_tenant_delete ON public.showing_requests USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_feedback_tenant_select ON public.showing_feedback USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_feedback_tenant_update ON public.showing_feedback USING ((brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_feedback_tenant_delete ON public.showing_feedback USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_analytics_tenant_select ON public.showing_analytics USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_analytics_tenant_update ON public.showing_analytics USING ((brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY showing_analytics_tenant_delete ON public.showing_analytics USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY calendar_sync_logs_tenant_select ON public.calendar_sync_logs USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY calendar_sync_logs_tenant_update ON public.calendar_sync_logs USING ((brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY calendar_sync_logs_tenant_delete ON public.calendar_sync_logs USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY calendar_sync_mappings_tenant_select ON public.calendar_sync_mappings USING ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY calendar_sync_mappings_tenant_update ON public.calendar_sync_mappings USING ((brokerage_id = current_user_brokerage_id())) WITH CHECK ((brokerage_id = current_user_brokerage_id()));
--   ALTER POLICY calendar_sync_mappings_tenant_delete ON public.calendar_sync_mappings USING ((brokerage_id = current_user_brokerage_id()));
--   COMMIT;
--
-- RISK: 0 rows in all six tables. Session-client code (stripped source, lane 159B2):
--   - Writers: 36 write sites on the six tables; 21 on the caller's session client. Every UPDATE/DELETE among them runs behind a
--     dashboard (staff) page: app/actions/seller-showings.ts, app/actions/showings.ts cancelShowing (caller:
--     app/components/dashboard/listings/showings/confirmed-showings-list.tsx), lib/kernel/calendar-sync.ts. The inserts keep
--     their unchanged policy. The public feedback-token route and the ShowingTime / self-book / outside-agent doors use the
--     service client.
--   - Readers on a contact's session: the buyer portal pages read showing_requests filtered by contact_id — kept by the own-row
--     arm once the seat is linked. TODAY's 4 contact seats are unlinked (R-6 links them), so before R-6 they read no showing
--     request of their own; the tables are empty, so nothing visible is lost. app/actions/portal-seller.ts reads the agreement
--     terms on the SERVICE client after its own gate and is unaffected.

BEGIN;

ALTER POLICY listing_agreements_tenant_select ON public.listing_agreements
  USING (brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR seller_contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid())));
ALTER POLICY listing_agreements_tenant_update ON public.listing_agreements
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat())
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY listing_agreements_tenant_delete ON public.listing_agreements
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());

ALTER POLICY showing_requests_tenant_select ON public.showing_requests
  USING (brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid()) OR listing_id IN (SELECT la.listing_id FROM public.listing_agreements la WHERE la.seller_contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid()))));
ALTER POLICY showing_requests_tenant_update ON public.showing_requests
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat())
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY showing_requests_tenant_delete ON public.showing_requests
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());

ALTER POLICY showing_feedback_tenant_select ON public.showing_feedback
  USING (brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR request_id IN (SELECT sr.id FROM public.showing_requests sr WHERE sr.listing_id IN (SELECT la.listing_id FROM public.listing_agreements la WHERE la.seller_contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid())))));
ALTER POLICY showing_feedback_tenant_update ON public.showing_feedback
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat())
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY showing_feedback_tenant_delete ON public.showing_feedback
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());

ALTER POLICY showing_analytics_tenant_select ON public.showing_analytics
  USING (brokerage_id = current_user_brokerage_id() AND (is_tenant_staff_seat() OR listing_id IN (SELECT la.listing_id FROM public.listing_agreements la WHERE la.seller_contact_id IN (SELECT c.id FROM public.contacts c WHERE c.contact_user_id = auth.uid()))));
ALTER POLICY showing_analytics_tenant_update ON public.showing_analytics
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat())
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY showing_analytics_tenant_delete ON public.showing_analytics
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());

ALTER POLICY calendar_sync_logs_tenant_select ON public.calendar_sync_logs
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY calendar_sync_logs_tenant_update ON public.calendar_sync_logs
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat())
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY calendar_sync_logs_tenant_delete ON public.calendar_sync_logs
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());

ALTER POLICY calendar_sync_mappings_tenant_select ON public.calendar_sync_mappings
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY calendar_sync_mappings_tenant_update ON public.calendar_sync_mappings
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat())
  WITH CHECK (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());
ALTER POLICY calendar_sync_mappings_tenant_delete ON public.calendar_sync_mappings
  USING (brokerage_id = current_user_brokerage_id() AND is_tenant_staff_seat());

COMMIT;
