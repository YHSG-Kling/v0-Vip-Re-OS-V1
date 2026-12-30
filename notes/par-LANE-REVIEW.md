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