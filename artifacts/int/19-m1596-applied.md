# 19-m1596-applied: transcription, not a new database read
Written 2026-12-30 by the wave-160 INT lane from the integrator's record in commit f2995deec and the file's line 1. The lane read no database.
The sha256 of the SQL sent at apply was not recorded.

file sha256 before stamp: 5edda516a3ecd6fb276492a2cf90b69c7d2dcb680e3c7e73cc53c62c37c67544

m1596 applied live: no AI seat may approve a support grant

The owner's instruction of 2026-12-29 ("Apply m1596"). The live BEFORE state read back exactly as
the packet's Step 0 pins: function md5 853f76c0…, SECURITY DEFINER, both m1401 triggers enabled
and unchanged, 0 support-grant rows, 0 sessions. Applied through the Supabase MCP, ledger
20261229120349. AFTER: md5 7f294543… (the body proven 2026-12-23). One rolled-back probe block
on the applied rule: a human approval is accepted; the AI ISA's approval, break-glass and review
are refused, and so is a human named as a tenant's AI ISA; the machine's write_refused row still
passes; a NULL author, a self-approval and an UPDATE are still refused. Afterwards 0 probe rows.

- The packet's line 1 is the integrator's stamp. test:wave159-au's head check was pinned to the
  NOT APPLIED header, a waypoint. RULE MOVED BY THE OWNER: it now asks the packet register's
  two-state rule and needs the stamp to name its ledger row. A new control proves near-miss heads
  are still refused. 45 → 46 passed.
- test:migration-claim ratchet 9 → 7. m1600 left the list on 2026-12-27 and the number was not
  lowered then; m1596 leaves it today. All seven remaining files are named.
- Gate N25: the residual F1 is closed live. N25 stays PARTIAL because the code proof is SIMULATED,
  the probes are rolled back and no live end-to-end support session has been run. Its owner
  action is gone. The ledger is regenerated.
- Owner sheet, SQL-packets doc and the architecture census record the apply. The CODE GREEN row
  reads NOT MET again: this commit changes code after fcb940be8.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GdDuXsLVyoQdZMvF46GBZk

-- OWNER APPROVED AND APPLIED 2026-12-29 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator on the owner's instruction of 2026-12-29 ("Apply m1596"), after the live BEFORE state read back exactly as Step 0 pins (function md5 853f76c0c48ee235ea968784927c2aee, SECURITY DEFINER, search_path public, pg_temp; both m1401 triggers enabled and unchanged; 0 support-grant rows; 0 support sessions; 2 ai_isa_system seats, 1 human staff) — ledger 20261229120349 m1596_no_ai_seat_may_approve_a_support_grant; AFTER readback: function md5 7f29454376d2b6047c59a643261eba7c (the body proven 2026-12-23), the AI-seat rule present, both triggers enabled; one rolled-back live probe block read human approve ACCEPTED, AI approve / break-glass / review REFUSED, a human named as a tenant's AI ISA REFUSED, AI write_refused ACCEPTED, NULL author / self-approval / UPDATE still REFUSED by m1401's rules; afterwards 0 support-grant rows and 0 sessions. — Wave 159
