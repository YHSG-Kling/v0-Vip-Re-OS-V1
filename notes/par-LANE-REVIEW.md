# Pilot A review (88e25b4b9): NOT YET

**Verdict: NOT YET.** I checked the code myself, ran the four guards, and ran my own probe at `/tmp/claude-0/s/693151051605/scratchpad/probes/par/probe-par.ts` (log in `probe.log` beside it). All probe and guard evidence is SIMULATED; I opened no rendered screens.

**Must-pass**
1. **Signers: FAIL.**
   - Passes for co-buyer and co-seller: a named person who is not a signer holds the send (`lib/esign/dispatch-packet.ts:193-210`), and a blank co-buyer signature block holds the deal (guard).
   - Fails for a spouse: there is no spouse or homestead rule anywhere.
   - Fails for the seller-counter signer: the in-app "Record counter" button (`app/components/offer/offer-agent-actions.tsx:152-158`) never sends signer names, and `record-seller-signed-counter.ts:145` then quietly records nothing.
2. **Webhook: PASS.** My probe covered no secret set, a re-serialised body, an empty header, a valid key in header -10, events out of order, and two retries arriving at once. Each was refused or kept nothing twice.
3. **Stored copy: PASS.** The SHA-256 is pinned to the bytes fetched from DocuSign, and a tampered copy is refused with a 500. The file is not read back on the first save.
4. **Money: PASS.** Price and closing date come from the final counter. Probe P4a/P4b: a paper price or date that differs from the record is refused.
5. **One deal: PASS.** The database index `transactions_one_per_offer_uq` (m1001:19-21) holds. Probe P5a made one deal from two simultaneous creates; the control without the index made two. Another brokerage sees nothing (P5e).
6. **Countered chain: PASS.** The deal is the original plus each signed counter plus the final acceptance, in order. A superseded counter is refused, and a missing signer is named. A late completion forms no contract (`finalize-packet.ts:300`). Caveat: DocuSign itself still lets the person sign, because no envelope expiration is set.
7. **Backups: FAIL.** Probe P5c: two different signed offers on one listing, created at the same moment, made **2 live deals**. The one-deal-per-listing rule is only a read (`transaction-creation-gate.ts:821`); nothing in the database enforces it. Done one after the other, the second is refused (P5d). Invitations are correct: the seller's yes plus Active Under Contract.
8. **Status: PASS (SIMULATED render).** Only the owning agent, finance admins, the TC and compliance can open the page (`page.tsx:141-145`), so no financials reach a contact, lender or vendor.
9. **Labels: PASS.** Commit 138b773e6 is a real lowering: the export is now used at `offers/[offerId]/page.tsx:10`. The RULE MOVED change keeps both halves of its control.

**Findings**
- **P1 (OBSERVED, P5c):** a second live deal can open on one listing.
  - Expected: one stands and the other is held as a backup.
  - Fix: a partial unique index on `(brokerage_id, listing_id)` over deals in escrow.
- **P1 (OBSERVED):** the spouse signer is not modelled. A non-titled homestead spouse goes unenforced.
- **P1 (OBSERVED):** the seller-counter signer is not recorded on the main in-app path, and nothing says so.
- **P2 (OBSERVED, `submit-to-compliance.ts:921-957`):** a backup offer gets the "Offer accepted — under contract" activity before it is moved into the backup position.
- **P2 (OBSERVED):** only one webhook secret can be configured, so rotating keys needs care.
- **P2 (OBSERVED):** a late signature is judged by when the notice arrived, not when the person signed.
- **P2 (OBSERVED):** the name matcher blocks "Morgan, Aisha" and "Aisha and Sam Morgan". It fails safe, but blocks good sends.
- **P2 (OBSERVED):** commits 613d9018d and f9f1d2643 change preview fixtures without the FIXTURE MOVED label.
- **P2 (INFERENCE):** if Connect is set to include documents (payloads can exceed 25 MB), the platform's request-body limit refuses them and Connect retries.

**Guard totals (all rc=0)**

| Guard | Earlier | Now | Note |
|---|---|---|---|
| Pilot A | 85 | 94 | The guard was rebuilt, so the check set differs |
| Signed-packet (I took this to be the F4 guard) | 35 | 49 | — |
| Form wizard | 51 | 112 | Script unchanged in this lane; I did not run it on the base |
| Outside offer | 120 | 118 | Base 7bdd21065 also gives 118, so the drop came before this lane |

**Not checked:** DocuSign sandbox tab placement, the live database, and any screenshots.

## Re-check at 190b776a0: NOT YET

**Verdict: NOT YET.** I re-checked at 190b776a0 against base 9a3d68d73 without reading the builder's report. The counter-signer and spouse rules match the legal memo, but a new P1 sits under the spouse rule. All evidence is SIMULATED.

**Must-pass**
1. **Counter signers: PASS.** A counter missing a co-seller or co-buyer is refused at each of the four doors you named (`record-seller-signed-counter.ts:109`, `submit-for-signature.ts:170`, gate `:756`, `signature-completeness.ts:256`), and the missing person is named. The guard's section 8a passes.
2. **Spouse joinder: PASS on the memo, with the P1 below.**
   - All 22 rows match the memo on trigger, citation and verified flag (my probe R11, with a planted-difference control).
   - Every case you listed comes out right: FL and TX held, CA separate property sends, OH with a statement refused, unlisted state imposes nothing, unknown status held. The listing agreement is never held.
   - Dower: an unmarried Ohio seller is not held forever. Recording "not married" fills an unknown status as "single" on the seller's contact, and the next send goes through (probes R1, R2). Your reading is right; the builder's sentence just describes how it gets there. The guard checks the status is written but never drives the next send; my probe did.
3. **Earlier P1s.**
   - Counter signer recorded: **fixed.** The server now refuses a counter with no signer names.
   - One live listing-side deal: **fixed in code, still open live.** The offer bridge holds the loser as a backup on the database refusal, but m1609 says "WRITTEN, NOT APPLIED". Until the integrator applies it, my earlier two-deal race still happens.
4. **Matrix guard fix: a real fix.** The searched text was updated to the new four-argument call, and the call still has to come before the provider is chosen, so the assertion is not weaker. It had been red from 92a80235f, which includes the HEAD of my first review.

**Findings**
- **P1 (OBSERVED):** a modelled marital status opens the spouse gate. `contacts.marital_status` is written by data enrichment from BatchData's demographic dataset (`enrichment-column-map.ts:520-521,791`). The enrichment panel itself calls this a "modeled estimate". The spouse gate reads that column as fact. So a modelled "single" on a Florida homestead seller sends with no spouse and no recorded fact, who or when. Expected: only a person's recorded fact counts.
- **P2 (INFERENCE):** an Ohio listing with no seller contact record is held with no way out, because the "not married" fact needs a contact to write to.
- **P2 (INFERENCE):** a blank spouse signature block on the counter paper is not required unless the spouse was recorded as a seller party.
- **P2 (OBSERVED):** Arkansas is stored as dower only. That is stricter than homestead, so it is safe, but the homestead citation is lost.

**Guard lines**

| Guard | Before | Now |
|---|---|---|
| Pilot A | 94 | 136 passed, 0 failed |
| transaction-provider-matrix | red | 61 passed, 0 failed |
| My probe (spouse rule, memo table) | — | 13 passed, 0 failed |

Files are in /tmp/claude-0/s/693151051605/scratchpad/probes/par:
- probe-r7.ts
- pilot-r7.log
- matrix-r7.log
## Re-check at 0d3228de6 (fresh independent reviewer, 2026-12-31): NOT YET
P1: unknown/misspelled state = "no rule" (signature-completeness.ts:194-196, addendum-signature-request.ts:302); accepted-as-
written original offer skips spouse (gate :759 → counterSignerGap :281); spouse send reuses the original envelope / new one only
in metadata → completion dead-lettered (submit-for-signature.ts:353, esign-execution-loop.ts:181-188); spouse send no seat/
status/recipient check (:171, :332); spouse page 12/25 (raw tokens, no signature line, OH term mismatch).
P2: kill fix checks cwd not cmdline (own-dev-server.ts:532, probe K1); gutter 56px vs 76px; expired/failed addenda don't name
unsigned on screen; held offer Submit enabled + "accepted — under contract" written before gate (:951); alert-matcher.ts:49
treats AUC as current (owner ruling). P3: guard D dropped mic check (:306); control 7c never sends.
Budget cuts were moves only. m1609 still unapplied (integrator). → PA r12 sent.
