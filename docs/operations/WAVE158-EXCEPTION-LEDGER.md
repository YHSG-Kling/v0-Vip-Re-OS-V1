# Wave 158 exception ledger: the Wave 157 open items (T59)

Lane 158M, 2026-12-03. This answers the owner's ruling "finish all blindspots and open wave issues" for the 22 items in
`docs/operations/WAVE157-FINAL-REPORT.md` §9, appendix C and appendix F.

**How to read it.** Each item has one disposition.

- **closed** names the code at `file:line`, the exact code SHA, a positive proof and an adversarial proof, the tenant/role
  context, the receipt the code leaves, and any remaining external dependency.
- **owner-held** names the exact owner action.
- **intentional no-action** names the policy.
- **NOT RUN** means a live step nobody ran. It is never counted as passed.
- **partly closed — follow-up in progress** is used where the coordinator recorded that a follow-up is under way. No row
  carries it now: #4 and #16 were closed when 158F's follow-up (`dd0715ab6`) landed, and the guard derives which word is
  true from the tree, so a row cannot say "closed" while a surface is still off the calculator.

Every proof below is **simulated** (the in-memory client, stubbed providers). No live database, paid provider, real send or
real gift order was used.

**Where the proofs are.** "Guard" means `scripts/wave158-m-guard.ts` (WAVE158_M_PASS). Items owned by other lanes cite their
report under `scratchpad/wave158/reports/` and their guard. This lane re-checked the cited code on its tree at
`85200c617` (merged), or at the cited commit when that lane was not yet merged.

Lane 158M's code SHAs:
- `a4b627428`: items #9, #13 and T51.
- `58a4d8133`: item #18 and the guard.

## Summary

| Item | Priority | Disposition | Owner / lane | Proof |
|---|---|---|---|---|
| #1 | P0 | closed (at the transfer door) | 158A `57ad7e4ac` | test:wave158-a §H |
| #2 | P0 | NOT RUN — owner-held | owner | none; a manual live E2E was not run |
| #3 | P0 | closed for the gate; provider deletion owner-held | 158G `4a1351edd` | test:wave158-g §A/§B |
| #4 | P1 | closed | 158F `884706b15`, follow-up `dd0715ab6` | test:wave158-f §E (FU1–FU7) |
| #5 | P1 | closed | 158H `03f00a9c2` | 158H guard (`efdbaa74c`) |
| #6 | P0 | owner-held (interim hold proven) | owner + 158M | guard §T47/T48; test:wave157-o1 §L |
| #7 | P1 | owner-held (contract test in place) | owner + 158M | guard §#7 |
| #8 | P0 | closed | 158J `4d6041e42` | test:wave158-j |
| #9 | P1 | closed | 158M `a4b627428` | guard §#9 |
| #10 | P0 | closed | 158A `57ad7e4ac` | test:wave158-a §A/§I |
| #11 | P0 | NOT RUN — owner-held | owner | none; credentialed E2E was not run |
| #12 | P1 | closed (stated rule) | 158A `ea2524fe8` | test:wave158-a §E |
| #13 | P1 | closed | 158M `a4b627428` | guard §T51/#13 |
| #14 | P1 | closed | 158A `57ad7e4ac` | test:wave157-e §157X1 |
| #15 | P1 | closed | 158G `4a1351edd` | test:wave158-g §B |
| #16 | P2 | closed | 158F `35be6d873`, follow-up `dd0715ab6` | test:wave158-f §C |
| #17 | P2 | owner-held (manual workflow stays) | owner | guard §T50 |
| #18 | P2 | closed | 158M `58a4d8133` | guard §#18; scripts/guard-chain-resume-guard.ts |
| #19 | P1 | closed (re-proven by the guards that own the rows) | 157E / 157J / 157N `37d3bb83f` | test:wave157-e, -j, -n |
| #20 | P1 | closed (C8, C9, C10, C15, C19, C21 each re-checked on current source) | 158M / 158A / 158F / 158H `a4b627428` | guard §C9, §T51 (C8) |
| #21 | P0 | owner-held | owner | none; dated live readbacks are needed |
| #22 | P1 | closed (verified ancestors, controls re-run) | 157 integrator `a3fba5d85` | guard §#22 |

---

### #1 Agent transfer breaks the old brokerage's commission obligation

**P0 · closed (at the transfer door) · 158A**

- **Root cause:** The transfer door moved the agent while the workspace still owed unpaid commission lines.
- **User consequence:** The old brokerage's money owed could be orphaned by a move.
- **Code:** `lib/kernel/brokerage-transfer.ts:923`. The verification check `source_commission_obligations` holds the move
  while an unpaid line exists, and the Finance Manager is told.
- **SHA:** `57ad7e4ac` (on this tree via `85200c617`).
- **Positive proof:** Once the line is paid, the adoption completes (test:wave158-a §H control).
- **Adversarial proof:** With an unpaid line, the adoption stalls at verification (§H). It is red at base (158A: 11/15 at base).
- **Tenant / role:** The source tenant's finance roles. Money never crosses tenants.
- **Receipt:** The verification check row, plus the `commission_obligations_pending` touch to `finance_manager`.
- **External dependency:** None.
- **Owner decision needed:** None. The member mover `assignUserToBrokerage` is unchanged, and test:wave157-f still prints its
  FINDING. The owner may later decide whether that admin-only mover gets the same check.

### #2 Approved manual live E2E

**P0 · NOT RUN — owner-held**

- **Root cause:** The manual `e2e` workflow needs live secrets, seed/cleanup safety and a certified SHA. No lane may run it.
- **User consequence:** No live end-to-end evidence exists. Every flow is proven in simulation only.
- **Exact owner action:** At the newly certified SHA, run the manual `e2e` workflow:
  - with the database credentials;
  - with serial live halves (`max-parallel: 1`);
  - with a provider call budget of zero where planned.

  Then record the run id in the owner sheet.
- **Owner decision needed:** Authorize the run and its seed/cleanup scope. This item is **NOT RUN**, and nothing here says it
  passed.

### #3 AI ISA phone cloned voice consent unchecked

**P0 · closed for the gate; provider deletion owner-held · 158G**

- **Root cause:** The phone answer builders spoke a cloned voice without reading the consent record.
- **User consequence:** A voice could be spoken without its owner's live consent.
- **Code:** `lib/voice/conversation-relay.ts:139` `gatedPhoneVoiceAttrs`, called from both Twilio answer builders.
- **SHA:** `4a1351edd`.
- **Positive proof:** With live consent for this use, the voice speaks (158G §A).
- **Adversarial proof:** Without consent, consent for another use, or consent in another tenant, the call is refused before the
  provider is called: synthesizeSpeech ×10 refusals, 0 calls (158G §B).
- **Tenant / role:** The voice owner's session; the scope is the tenant (`consentRowInScope`, `lib/did/voice-consent.ts:57`).
- **Receipt:** The `agent_voice_consents` row (m1125).
- **External dependency:** owner-held: "provider-side deletion of a revoked voice is NOT implemented (no endpoint verified); revocation writes a task for a person".
- **Owner decision needed:** Confirm the ElevenLabs voice-deletion endpoint under the contract, so a person can stop doing it
  by hand.

### #4 Arbitrary closing-cost defaults / model-authored deductions

**P1 · closed · 158F**

- **Root cause:** Several net-sheet surfaces filled unknown costs with hardcoded rates and a payoff of 0.
- **User consequence:** A seller could read an estimate as their net.
- **Code:** `lib/offers/net-sheet-calc.ts:825` `buildSellerNetOptions` is the one producer of a seller's net figure. The
  pre-listing, offer, calculator and equity surfaces moved onto it in `884706b15`. The three surfaces that were still open
  moved in the follow-up: the CMA net-sheet tab (`app/dashboard/listings/[id]/cma/tabs/net-sheet-tab.tsx`),
  `app/actions/seller-cma.ts:684` and the portal calculator (`app/components/portal/NetSheetCalculator.tsx:72`).
- **SHA:** `884706b15`, follow-up `dd0715ab6`.
- **Positive proof:** test:wave158-f §E: a payoff typed as 0 is honoured, and the executed agreement's rate prices the deal
  once.
- **Adversarial proof:** test:wave158-f §E: a blank payoff is `not_provided` and the headline says the figure is BEFORE the
  payoff; no surface keeps a band midpoint, a default closing-cost percent or `mortgagePayoff ?? 0` (stripped source, with
  a positive control).
- **Tenant / role:** The deal's own tenant; the seller reads their own figures, the agent their own deal's.
- **Receipt:** The saved net sheet stores the person's quote or null, never a filled-in default.
- **External dependency:** None. Three offer-comparison calculators outside these surfaces (`computeNetProceeds`,
  `lib/kernel/offer-net-sheet.ts`, `calcNetToSeller`) are still separate; they are named in the 158F report as not done.
- **Owner decision needed:** None.

### #5 Postal pre-listing letter has no stored artifact

**P1 · closed · 158H**

- **Root cause:** A mailed letter left no byte-exact record of what was mailed, and no honest delivery state.
- **User consequence:** No one could prove what a homeowner received.
- **Code:** `03f00a9c2:lib/listing-presentation/presell-policy.ts:364`. The delivery status is `accepted_by_provider` or
  `refused`, with `delivered: false`. Delivery is recorded only from a carrier scan.
- **SHA:** `03f00a9c2`, merged into this branch at `0fcae68a6`; the cited line was re-read on the merged tree.
- **Positive proof:** 158H guard (`efdbaa74c`): the record stores the exact bytes' sha256, size, version, releaser and basis.
- **Adversarial proof:** 158H guard: a refused order reads `refused`, never "delivered".
- **Tenant / role:** The listing's tenant, and the agent who released the letter.
- **Receipt:** The artifact record (sha256) plus the delivery record. C21 is the same item.
- **External dependency:** The Lob contract and its carrier scan events.
- **Owner decision needed:** None in code. The postal provider contract is under #21.

### #6 The e-sign adapter cannot prove initials

**P0 · owner-held (interim hold proven) · owner + 158M**

- **Root cause:** None of the six real adapters reports initial-field counts. Their APIs were not verified to expose them under
  the tenant's contract.
- **User consequence:** An addendum could look fully executed while its initials were never confirmed.
- **Interim behaviour (proven):**
  - The completion reads initials only from the provider's own count (`lib/esign/addendum-signature-request.ts:1481`).
  - When the count is absent, it records `initials_attestation: "signatures_only"` (`:1551`), and the packet HOLDS with "the
    e-sign provider confirmed signatures but not initials — a reviewer confirms the initials".
- **Guard §T47/T48:**
  - None of the 6 real adapters (authentisign, brokermint, docusign, dotloop, formsimplicity, skyslope) sets
    `initialsRequired` / `initialsCompleted`.
  - A positive control shows the finder sees a count.
  - The driven allow / hold decision is test:wave157-o1 §L.
- **Exact owner action:** Name the contracted e-sign provider, and confirm in writing that its API exposes per-recipient
  initial-field counts. The adapter can then set them.
- **Owner decision needed:** Which provider, and its contract right.

### #7 Live IDX saved-property payload unverified

**P1 · owner-held (contract test in place) · owner + 158M**

- **Root cause:** The documentation gives no example body for `GET /leads/property/{leadID}`.
- **User consequence:** An unexpected payload could have been read as "no activity".
- **Code:** `lib/idxbroker-client.ts:172` and the lines that follow. Any unrecognised shape is `unavailable` with a reason (a
  capped retry), never "no activity".
- **Guard §#7:**
  - Five unknown shapes give `unavailable`, and two shared leads give `refused`.
  - Positive control: the documented shape is read, with its MLS id and its own timestamp.
- **Exact owner action:** Authorize one credentialed read on a tenant's IDX Broker account, and file the response body. The
  shape can then be pinned.
- **Owner decision needed:** Which tenant account, and the permission to read it.

### #8 Outbound gate does not read privacy acceptance

**P0 · closed · 158J**

- **Root cause:** `enforceTCPACompliance` read one boolean that any phone grant set.
- **User consequence:** A withdrawal recorded through the privacy notice did not stop texts and calls.
- **Code:** `lib/communication/tcpa-gate.ts:289` (the WAVE 158 block inside `enforceTCPACompliance`, `:139`). It reads the
  contact decision through `readPromotionalContactDecision`.
- **SHA:** `4d6041e42`.
- **Positive proof:** A consented contact is not blocked (158J T44 controls).
- **Adversarial proof:** With `tcpa_consent` revoked, the text and the call are refused, and `opt_out_channels: ['all']` refuses
  every channel. An unreadable store refuses (158J).
- **Tenant / role:** The contact's tenant, taken from the gate input or the contact row.
- **Receipt:** The TCPA log row (`writeLog`).
- **External dependency:** Counsel-approved notice wording (m1291 template row).
- **Owner decision needed:** Approve the notice wording version.

### #9 Buyer cancellation only recorded as an activity / in-app

**P1 · closed · 158M**

- **Root cause:** The buyer's own cancel request told the agent and the brokerage in-app, but never told the buyer it was
  received.
- **User consequence:** A consumer had no acknowledgement and could believe the agreement was already cancelled.
- **Code:**
  - `lib/buyer-broker/gate.ts:258` `acknowledgeBuyerAgreementCancelRequest`, called at `:234`.
  - It sends one transactional e-mail through `dispatchEmail` (governed egress: suppression, consent, ledger cycle
    `bba_cancel_request_ack:<request>`).
  - The receipt goes on the request's activity row (`metadata.consumer_notice`, rows counted).
  - The agreement status is never changed.
- **SHA:** `a4b627428`.
- **Positive proof:** Guard §#9: one e-mail to the buyer's own address, the receipt recorded, and the agent and oversight told.
- **Adversarial proof:** Guard §#9:
  - the agreement status is unchanged;
  - a second request while one is open sends nothing;
  - another tenant's agreement is refused with nothing sent;
  - with no e-mail on file, the notice is `not_sent` with its reason and is still recorded;
  - when the sender refuses, the notice is `not_sent` with that reason.
- **Tenant / role:** The session's tenant and the buyer's own `contacts.id`.
- **Receipt:** `activities.metadata.consumer_notice`, plus the dispatch ledger row.
- **External dependency:** A live e-mail provider (not run here).
- **Owner decision needed:** None. Only the agent or the brokerage cancels, under the agreement's terms.

### #10 Admin / broker_admin wrongly refused by the contact gate

**P0 · closed · 158A**

- **Root cause:** `admin` and `broker_admin` were not in the gate's roster.
- **User consequence:** Office staff could not act on their own office's contacts.
- **Code:** `lib/auth/contact-access.ts:120` `assertCanActOnContact`, judged by office scope.
- **SHA:** `57ad7e4ac`.
- **Positive proof:** admin and broker_admin are admitted in their own office (test:wave158-a §A).
- **Adversarial proof:** The same roles are refused in another office (§A), and the gate fails closed (§I).
- **Tenant / role:** Office-scoped tenant admins. compliance_officer is tenant-wide (a documented exception).
- **Receipt:** The gate refusal says why, in words.
- **External dependency:** None.
- **Owner decision needed:** None. C19 is the same item.

### #11 Live unique key / FK / RLS never verified for new writes

**P0 · NOT RUN — owner-held**

- **Root cause:** No lane holds live credentials, and the integrator applies migrations.
- **User consequence:** A constraint or policy could differ live from what the simulation assumes.
- **Exact owner action:** Once the security readback is green, run the credentialed E2E halves, and read back the unique keys,
  FKs and RLS on the tables written this wave (live SQL readback, dated).
- **Owner decision needed:** Authorize it. This item is **NOT RUN**, and nothing here says it passed.

### #12 Former brokerage commission rows not readable after a transfer

**P1 · closed (stated rule) · 158A**

- **Root cause:** The question was whether the old tenant's rows follow the agent.
- **User consequence:** There was a risk of sharing across tenants without authorization.
- **Code:** `lib/kernel/brokerage-transfer.ts` §6 deal mobility. The original deal and every line stay in the former tenant;
  the new case carries none. The anchor is `lib/kernel/brokerage-transfer.ts:923` in the same verification set.
- **SHA:** `ea2524fe8`.
- **Positive proof:** The former tenant still reads its lines (158A §E).
- **Adversarial proof:** The new case carries no commission line (§E).
- **Tenant / role:** Former tenant finance, and the new tenant.
- **Receipt:** The mobility case row (m1201).
- **External dependency:** Counsel's retention rule.
- **Owner decision needed:** Confirm the retention period.

### #13 A gift expense refused on its first booking is not reconciled

**P1 · closed · 158M**

- **Root cause:** A refused first booking was only reported ("book it by hand"), and nothing re-tried it. A hand-booked line
  plus any later retry would have been counted twice.
- **User consequence:** The books could miss a gift's cost, or count it twice.
- **Code:**
  - `lib/gifting/closing-gift-handoff.ts:624` `reconcileClosingGiftExpense` re-books under the SAME idempotency key
    `closing-gift-expense:<gift>`.
  - It holds for review (one `closing_gift_expense_review` task, ledgered once) when:
    - the earlier outcome is unknown or in flight;
    - the key's loop stopped (158L cap);
    - a same-amount client-gift line names no gift.
  - `:676` `sweepUnbookedClosingGiftExpenses` runs from `app/api/cron/closing-orchestration/route.ts:54`, and a refused scan
    is recorded as an incomplete run.
  - The task message now says "NOT YET BOOKED … do not book it by hand".
- **SHA:** `a4b627428`.
- **Positive proof:** Guard §T51/#13:
  - The refused first booking leaves 0 lines, the key failed, and the task says NOT YET BOOKED.
  - The sweep re-books it to 1 line naming the gift, and the key is executed.
  - Control: a same-amount line naming another gift does not block this gift's line.
- **Adversarial proof:** Guard:
  - a second sweep or reconcile books nothing more;
  - an unknown outcome, a stopped loop or a hand-booked line is held for review and nothing is booked;
  - another tenant gets `not_bookable` and nothing is written;
  - a gift awaiting approval gets `not_bookable`.
- **Tenant / role:** finance_manager (the books). The review task rides the deal desk.
- **Receipt:** The `agent_action_ledger` key `closing-gift-expense:<gift>`, plus `closing-gift-expense-review:<gift>`.
- **External dependency:** None.
- **Owner decision needed:** None.

### #14 A failed sponsor conversion could strand a seat

**P1 · closed · 158A**

- **Root cause:** A conversion that failed after the seat left the sponsor named no recovery state.
- **User consequence:** A person could be left with no seat and no one told.
- **Code:** `lib/kernel/sponsor-conversion.ts:80` `SPONSOR_SEAT_RECONCILE_STATE`, with the `seat_reconcile` touch to
  finance_manager.
- **SHA:** `57ad7e4ac`.
- **Positive proof:** test:wave157-e §157X1: the positive control.
- **Adversarial proof:** test:wave157-e §157X1: the unplaced seat is written on the offer and both audiences are told. It is red
  at base (119/1).
- **Tenant / role:** The sponsor tenant and the person.
- **Receipt:** The offer row's reconcile state.
- **External dependency:** Stripe (simulated).
- **Owner decision needed:** None.

### #15 Voice consent scope differs between status and speech

**P1 · closed · 158G**

- **Root cause:** The gate filtered by voice only, while the status card filtered by brokerage.
- **User consequence:** The card could say consented while the gate refused, or the other way round.
- **Code:** `lib/did/voice-consent.ts:57` `consentRowInScope`. The gate (`:116`) and the card read the same rows through the same
  tenant predicate.
- **SHA:** `4a1351edd`.
- **Positive proof:** The card and the gate agree for the right tenant (158G §B).
- **Adversarial proof:** A row from another tenant is in scope for neither (158G §B).
- **Tenant / role:** The voice owner.
- **Receipt:** `agent_voice_consents`.
- **External dependency:** owner-held: "provider-side deletion of a revoked voice is NOT implemented (no endpoint verified); revocation writes a task for a person".
- **Owner decision needed:** The same as #3.

### #16 Closing statement document types spelled in three places

**P2 · closed · 158F**

- **Root cause:** Three spellings of the final-statement types existed, so readers missed `final_closing_disclosure`.
- **User consequence:** A closing statement could go unrecognised.
- **Code:** `lib/transactions/cda-closing-policy.ts:411` `FINAL_STATEMENT_DOC_TYPES` and `:413`
  `CLOSING_STATEMENT_DOC_TYPES` are the one vocabulary. Four readers derive from them.
- **SHA:** `35be6d873`. The net-sheet follow-up this row waited on is #4's, `dd0715ab6`: the CMA net-sheet tab,
  `seller-cma.ts` and the portal calculator are on the one calculator.
- **Positive proof:** test:wave158-f §C: the one vocabulary's final family includes the `final_closing_disclosure` the CDA
  and title portals write.
- **Adversarial proof:** test:wave158-f §C: no reader keeps its own list of the types (stripped source).
- **Tenant / role:** The deal's tenant; the coordinator and finance desk who read the statement.
- **Receipt:** The document row's own type, read through the one vocabulary.
- **External dependency:** None.
- **Owner decision needed:** None.

### #17 The gift-provider webhook has no route

**P2 · owner-held (manual workflow stays)**

- **Root cause:** No gift provider is contracted. `lib/gifting/gift-provider.ts:51` `giftProviderFor` returns null by design,
  so there is no sender to verify a webhook from.
- **User consequence:** None in practice. Every budgeted gift is held `provider_not_connected`, and a person buys it and records
  the purchase (guard §T50 drives the REAL transport).
- **Policy:** No unauthenticated route is built for a provider that does not exist. `recordGiftProviderEvent` is the ready seam
  (idempotent per event, one refund per gift).
- **Exact owner action:** Contract a gift provider and supply its webhook signing scheme. A verified route is then added in front
  of `recordGiftProviderEvent`.
- **Owner decision needed:** Which provider, if any.

### #18 The full chain cannot resume and runs long

**P2 · closed · 158M**

- **Root cause:** A failure at step 900 of ~1,060 meant re-running everything, or hand-copying the tail of the chain.
- **User consequence:** Developers lost hours, and hand-copied tails drift.
- **Code:** `scripts/guard-chain-resume.ts:59` `planRun` and `:92` `summarize`.
  - Steps come from `scripts.guard` via `chainSteps`.
  - Each exit is recorded.
  - `resume` is refused when HEAD, the chain or the tree changed.
  - The last line is `GUARD_RESUME_EXIT=… complete=…`, never `GUARD_EXIT`.
- **SHA:** `58a4d8133`.
- **Positive proof:**
  - scripts/guard-chain-resume-guard.ts (23/0): resume restarts at the failed step; `complete=true` only when every step's
    latest exit is 0.
  - It loads the real 1,062-step chain.
- **Adversarial proof:** The guard shows each of these is refused or marked incomplete:
  - an unknown or repeated step;
  - a moved HEAD;
  - a changed chain or tree;
  - no record;
  - an exec that throws (a failure);
  - a stale or partial record (not complete).
- **Tenant / role:** Developer and integrator tooling. No tenant data.
- **Receipt:** The state file under `os.tmpdir()/guard-chain-resume/`.
- **External dependency:** The integrator registers it in package.json. The lane may not edit that file.
- **Owner decision needed:** None. `npm run guard` with `GUARD_EXIT` stays the only pre-push signal.

### #19 Appendix C rows not fully supported by lane reports

**P1 · closed (re-proven by the guards that own the rows)**

- **Root cause:** The 157E report held only round 3. W157-10, -11, -13 and -33 were assigned to `test:wave157-e`, W157-25 to
  `test:wave157-j`, and W157-54 and -55 to `test:wave157-n`, but their positives and negatives were not in the report.
- **User consequence:** A green row could not be traced to evidence.
- **Code:** The guards themselves, at certified SHA `37d3bb83f` (the last all-steps run). They are re-run on this tree; the
  counts are in the 158M report.
- **Positive proof:** For example, W157-10 POSITIVE (`scripts/wave157-e-guard.ts:274`): "the payer's cancellation issues one
  offer to each of its 10 agents".
- **Adversarial proof:** For example:
  - W157-10 NEGATIVE: "the cancellation created NO subscription and opened NO checkout";
  - W157-54 (`scripts/wave157-n-guard.ts:498`): the recipient is the client, never the settlement agent;
  - W157-25: `scripts/wave157-j-guard.ts` §F.
- **Tenant / role:** As each row states.
- **Receipt:** The guard output quoted in reports/158M.md.
- **External dependency:** Stripe and live sends are simulated.
- **Owner decision needed:** None.

### #20 Appendix F conflicts (C8, C9, C10, C15, C19, C21)

**P1 · closed (each re-checked on current source)**

- **Root cause:** Lanes disagreed in their reports.
- **User consequence:** Double receipts, stale approval rows, an unlabeled sample, and an import ceiling that went unmeasured.
- **C8, gift decline double receipts:** one receipt per decline.
  - `app/actions/closing-gift-policy.ts:261` writes `closing-gift-decline:<tenant>:<gift>` for a review item.
  - The attested-purchase branch writes only `closing-gift-purchase-declined:`.
  - Guard: declining twice gives ONE decline row; the attested decline gives ONE decision row and no review-decline row.
  - SHA `a4b627428` (the guard at `58a4d8133`).
- **C9, stale OWNER_HELD markers:** the tombstone is at `lib/kernel/approval-tiers.ts:93`.
  - Stripped of comments, no code names `orchestrator_event:transaction.closing_soon`.
  - Positive control: the raw tombstone is found.
- **C10, unlabeled sample net sheet:** 158F labels it "Est. proceeds*", and a chart over mixed commission bases is refused
  (`884706b15`).
- **C15, import ceiling crossing:** `test:proxy-graph-budget` was measured once on this tree. The figures are in the report.
  No budget was raised.
- **C19:** the same as #10.
- **C21:** the same as #5.
- **Positive proof:** The guard's C9 and C8 positive controls.
- **Adversarial proof:** The guard's C9 and C8 negatives.
- **Tenant / role:** Gift approver or principal (C8).
- **Receipt:** `agent_action_ledger`.
- **External dependency:** None.
- **Owner decision needed:** None.

### #21 Storage / media RLS, deal-table owner SQL, seed identities, provider contracts, hosting, counsel text

**P0 · owner-held**

- **Root cause:** These need live readbacks and signatures. A SQL file is not an applied policy.
- **User consequence:** Customer material must not be stored in the buckets reported open.
- **Exact owner action:**
  - Apply OWNER-SQL and read back RLS on two tenants, positive and negative, dated.
  - Link or archive the four orphan portal seed identities.
  - Sign the provider contracts.
  - Stand up a preview behind access.
  - Obtain counsel-approved regulatory text.
- **Owner decision needed:** Each of the above. None of it is labelled implemented here.

### #22 Wave 157 status-code / fixture findings

**P1 · closed (verified ancestors, controls re-run)**

- **Root cause:** Several rules matched a status code as three digits anywhere, so ids and timestamps misclassified errors.
- **User consequence:** Spurious "unknown" outcomes, dropped retries, and stopped pooled pulls.
- **Code:**
  - `lib/kernel/action-ledger.ts:266` `isTimeoutLike` (`39b1bb723`).
  - `lib/errors/error-classifier.ts:176` (`a3fba5d85`).
  - `lib/lead-pipeline/pooled-pull.ts:458` (`a3fba5d85`).
  - `lib/remotion/render-failure-census.ts:292` (`a3fba5d85`).
  - The QR canary (`9f3c7e1e5`).
  - `scripts/figure-absence.ts`.

  All are ancestors of this branch.
- **Positive proof:** Guard §#22: "HTTP 504" and "(504)" are timeouts, and a real 403 is not retried.
- **Adversarial proof:** Guard §#22:
  - An id containing 504, "job 1504" and "5040" are not timeouts.
  - A message quoting an id containing 403 stays retryable.
  - Old-pattern controls show the previous rules misread both.
- **Tenant / role:** None.
- **Receipt:** The guards action-ledger, spend-backpressure, automation-errors, video-pipeline-truth and qr-registry, re-run
  (counts in the report).
- **External dependency:** None.
- **Owner decision needed:** None.
