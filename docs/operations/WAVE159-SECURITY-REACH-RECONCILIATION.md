# Wave 159 — security reach reconciliation

**Status: FILLED by lane 159O2 (PASS 2) on 2026-12-07**, from the lane ledgers in the integrator's report folder, the census ledger in `scripts/seat-gate-census-ledger.json` and `WAVE159-LIVE-SECURITY-READBACK.md`. Evidence word: PASS—CODE where a lane's guard drove the repair; OWNER-HELD where only an owner SQL packet can close it. Lane 159O2 re-ran ONE of the checks quoted here (the seat-gate census, section 1) and re-read none of the others; it made no live read. Nothing here says a database packet has run: every packet is NOT APPLIED (`WAVE159-OWNER-ACTION-SHEET.md` step 6).

## 1. The census and its denominator

**1a. The permission audit census (the 381 candidates).** The pre-wave audit read 1346 rows (331 files); 381 rows were CANDIDATES, a door whose reach rule might be wider than the owner's rulings OC-1 to OC-13 (`audit/deliver/candidates.tsv`, with its `stats.json`). Reconciliation by file and door name against the repair-lane ledgers (lanes 159A0b, A1, A2, A3, A4, F1 to F5, X2, X3): **377 of 381 candidates carry a ledger disposition; 4 do not** (`lib/documents/receipt-intake.ts` kind; `lib/documents/receipt-intake.ts` metadata; `lib/kernel/approval-queue-aggregator.ts` marketingCascade (:846) inside cascade(); first gate site :875 is requirePublishApprover on the 'acv' arm; `lib/kernel/financial.ts` trimmed (markCommissionDisputed); their files appear in other ledger rows under another door label, so they are NOT PROVEN closed, not known open).

| How the 377 matched candidates read | Candidates |
|---|---|
| closed in code only | 359 |
| closed in code plus a cross-lane note | 7 |
| other mix: cross-lane | 7 |
| other mix: false positive | 1 |
| other mix: cross-lane/false positive | 1 |
| other mix: closed in code/open | 1 |
| other mix: other | 1 |

**1b. The seat-gate census (lane 159R3, `scripts/seat-gate-census.ts`).** It counts every `"use server"` export and session-reading route handler and asks whether a role or reach decision stands in front of the first write, send or spend.
- At 159R3's cut the denominator was 3,327 doors and 548 were findings (540 open, 8 adjudicated).
- Lane 159F6 added one staff-seat floor to the shared sign-in helpers: its own ledger swapped 272 doors, left 165 OPEN with a suggested owner, and put 71 in a second pass.
- Quoted today from the census run in this lane (one run, 3 GB cap): `SEAT-GATE CENSUS — 27 passed, 0 failed · denominator 3329 · 254 findings (245 open, 9 adjudicated, 0 new) · 16 (f) reads`. The ledger file reads 245 OPEN and 9 ADJUDICATED findings.
- **Direction of the count.** The findings went DOWN (548 to 254) because doors were repaired, and the denominator went UP by 2 (3,327 to 3,329) because lanes added doors. The 294 fewer findings are F6's swaps plus the integrator's prunes after the F2 and F3 repairs (commits `4696c46de`, `af7ed5770`); the split between them is not itemised here.
- **What the census does not say.** It asks whether a seat is checked, not whether it is the RIGHT seat (a gate too wide for the act is invisible to it), and its sampled error rate is 3.3% false positives and 10% false negatives (159R3's own hand-read sample). An agent confined to their own records is the per-door reach work of lanes F1 to F5, not the floor.

## 2. The 12 confirmed defects

The twelve items of the pre-wave audit's section 7.1, repaired by lane 159A0b (`159A0b.md`, ledger of 38 rows: 34 FIXED, 2 FALSE POSITIVE, 2 CROSS-LANE). Evidence word PASS—CODE (lane 159A0b's guard `test:wave159-a0b`; its report records driven refusals on this tree that the base code admitted, for example A0B-22a and A0B-22c). Lane 159O2 did not re-run it.

| Item | File and door | Disposition |
|---|---|---|
| §7.1-1 | `app/actions/command-center.ts` approveAgentAction / rejectAgentAction | FIXED |
| §7.1-2 | `app/actions/cda-portal.ts` uploadFinalCdAction | FIXED |
| §7.1-3 | `app/actions/vendor-marketplace.ts` flagVendorReview | FIXED |
| §7.1-4 | `app/actions/multi-persona.ts` calculateAgentBilling | FIXED |
| §7.1-5 | `app/actions/ai-isa-settings.ts` getAIISASettings | FIXED |
| §7.1-6 | `—` brokerage net | CROSS-LANE; the brokerage-net read is lane 159A1's ledger |
| §7.1-7 | `app/api/approvals/approve/route.ts (+ reject, counter, pending) → lib/kernel/approval-queue-aggregator.ts` cascade / aggregatePendingApprovals | FIXED |
| §7.1-8 | `lib/kernel/approval-sources.ts` approveContentSource :398 / rejectContentSource :438 | FIXED |
| §7.1-9 | `app/actions/seller-decision-governance.ts` evaluateListingCMAQuality, validateListingNetSheetValidity (overrideBy; `app/actions/seller-listing/execution-engine.ts` activateMLS, approveMedia, activateComingSoon, approveOpenHouseMarketi | FIXED |
| §7.1-10 | `lib/kernel/tenancy-principal.ts` tenancy principal | FIXED |
| §7.1-11 | `app/actions/seller-offers.ts` listing offers read/reject/analyse/mark-seen | FIXED |
| §7.1-12 | `app/api/internal/voice-command/route.ts` voice-command intents ignore authority_check; `lib/buyer-search/search-engine.ts` searchPropertiesCore contact read; `lib/kernel/voice-delegation.ts` voice follow-up / tour / equity contact read … | FIXED |

## 3. Rows closed in code, with their positive and denied proofs

Each lane guard drives a positive case (the right seat still works) and a denied case (the wrong seat is refused, in tenant A and tenant B), and lane 159A4's ledger records a failing-old-code control for 146 of its rows. The proofs live in the guard named in the last column; this document does not copy them.

| Lane | Ledger rows | Closed in code | Cross-lane | Open | Owner-held | False positive | Other | Guard |
|---|---|---|---|---|---|---|---|---|
| 159A0b | 38 | 34 | 2 | 0 | 0 | 2 | 0 | `test:wave159-a0b` |
| 159A1 | 92 | 92 | 0 | 0 | 0 | 0 | 0 | `test:wave159-a1` |
| 159A2 | 128 | 113 | 10 | 2 | 2 | 0 | 1 | `test:wave159-a2` |
| 159A3 | 93 | 81 | 12 | 0 | 0 | 0 | 0 | `test:wave159-a3` |
| 159A4 | 164 | 161 | 2 | 0 | 1 | 0 | 0 | `test:wave159-a4` |
| 159F1 | 21 | 21 | 0 | 0 | 0 | 0 | 0 | `test:wave159-f1` |
| 159F2 | 35 | 23 | 5 | 5 | 2 | 0 | 0 | `test:wave159-f2` |
| 159F3 | 20 | 18 | 0 | 1 | 0 | 1 | 0 | `test:wave159-f3` |
| 159F4 | 19 | 13 | 0 | 6 | 0 | 0 | 0 | `test:wave159-f4` |
| 159F5 | 24 | 18 | 2 | 2 | 1 | 1 | 0 | `test:wave159-f5` |
| 159X2 | 16 | 13 | 0 | 2 | 1 | 0 | 0 | no registered guard key at this head |
| 159X3 | 13 | 11 | 1 | 1 | 0 | 0 | 0 | `test:wave159-x3` |

The 663 ledger rows above are the repair lanes' own dispositions of doors; they are not the same set as the 381 candidates (a lane also repaired doors the review found later).

**Review pass 1 (lane 159R, findings R-01 to R-12).**

| Finding | Severity | What was wrong | Where it is closed | Evidence |
|---|---|---|---|---|
| R-01 | P0 | a signed-in seat rewrites its own `users` row (platform role, type, tenant) | owner SQL packet m1373 (OI-SEC-1); the app cannot close a database path | OWNER-HELD, NOT APPLIED |
| R-02 | P0 | an agent rewrites their own split, fees, team and office | owner SQL packet m1374 (OI-SEC-2) | OWNER-HELD, NOT APPLIED |
| R-03 | P0 | the whisper bridge dials past the do-not-call and opt-out checks | lane 159E1, commit `0f1a59417`: the bridge judges the consumer before any leg rings and writes one action-ledger row per attempt | PASS—CODE (lane guard) |
| R-04 | P0 | a user-set phone number lets the bridge ring a third party with an artificial voice | lane 159E1, same commit; R-01 (m1373) closes the database half | PASS—CODE; database half OWNER-HELD |
| R-05 | P1 | coordinator and office-broker contact policies wider than OC-5 and OC-2 | code doors narrowed by lanes 159A0 and 159A2; database half is packet m1375 (OI-SEC-3, needs m1349 first) | PASS—CODE; database half OWNER-HELD |
| R-06 | P1 | a charged enrichment no-match could be bought again on retry (a blind guard) | lane 159T, commits `734f6af0b`, `5a4b10f64`, `da4b4c24c`: a charged no-match is bought once, with a receipt | PASS—CODE (lane guard) |
| R-07 | P1 latent | the whisper URL carried a platform-wide shared secret in its query string | lane 159E1: a signed per-call token (5 minutes) replaces it, with no shared-secret fallback; tombstone at `lib/voice/warm-transfer.ts` line 47 | PASS—CODE (lane guard) |
| R-08 | P2 | `test:wave159-b` red because Packet 11 (m1355) had no section | lane 159B wrote Packet 11 in `WAVE159-OWNER-SQL-PACKETS.md` | PASS—CODE for the section; the guard result is the integrator's chain |
| R-09 | P2 | a non-multi-location tenant made any roster seat tenant-wide by seat type alone | no lane report names a change to `lib/kernel/resolve-user-office.ts` for it; combined with R-01 the escalation is closed by m1373 | NOT PROVEN in code; see the exception ledger |
| R-10 | P2 | `test:wave159-a3` had no unattributed-call fixture (a blind guard) | lane 159A3: RC-4 to RC-9 added; the reviewer's mutation is caught | PASS—CODE (lane guard) |
| R-11 | P1 | one model tool call could accept or counter an offer | lane 159A3, commit `ed0eb0526`: a voice decision is held, read back, then only recorded (register OI-A3-1) | PASS—CODE (lane guard) |
| R-12 | P2 | a re-run of the week could revive a revoked audio brief link | lane 159A0b, commit `d3211142c`: a revoked or expired link stays dead after a re-run | PASS—CODE (lane guard) |

**Review pass 2 (lanes R2-A to R2-E, read-only).** Each slice read the doors changed or added since pass 1.

| Slice | Doors read | OK | Findings | Lane |
|---|---|---|---|---|
| R2-A | 315 | 265 | 50 | review lane R2-A (read-only) |
| R2-B | 208 | 175 | 32 | review lane R2-B (read-only) |
| R2-C | 170 | 130 | 40 | review lane R2-C (read-only) |
| R2-D | 228 | 192 | 36 | review lane R2-D (read-only) |
| R2-E | 90 | 51 | 39 | review lane R2-E (read-only) |

Findings by id, and what closed each:

| Finding | Slice | First door in the review ledger | Closed by | 
|---|---|---|---|
| R2A-01 | A | app/actions/cda-portal.ts :: sendCdaToTitleAction@1564 | 159A2, commit `0816bfe20` (the CDA send to title); owner question OI-A2-1 |
| R2A-02 | A | app/actions/financial-kernel.ts :: createCommissionRecordAction@590 | owner SQL packet m1378 (NOT APPLIED); code half by the lane named in the register |
| R2A-03 | A | app/actions/brokerage-fees.ts :: createFeeType@94 | 159F1 FIXED x6 |
| R2A-04 | A | app/actions/vendor-payments.ts :: initiateVendorPayout@736 | 159F1 FIXED; 159F1 REFACTORED (same rule, wording kept); 159F1 FIXED (no figure in refusal) |
| R2A-05 | A | app/actions/seller-listing/execution-engine.ts :: scheduleListingAppointment@303 | 159F2 FIXED x4 |
| R2A-06 | A | app/actions/seller-listing/listing-agreement-amendment.ts :: recordListingAgreementAmendme | 159F2 FIXED x6; 159F2 OWNER-HELD; 159F2 OPEN; 159F2 CROSS-LANE (159A1) x2; 159F2 CROSS-LANE (159E1); 159F2 CROSS-LANE (159A2) |
| R2A-07 | A | app/actions/buyer-broker-agreements.ts :: createBBADraftAction@134 | 159F2 FIXED; 159F2 FIXED |
| R2A-08 | A | app/actions/transactions.ts :: addCommission@894 | owner SQL packet m1383 (NOT APPLIED); code half by the lane named in the register |
| R2A-09 | A | app/actions/financials.ts :: generateAIForecast@40 | 159F1 FIXED; 159F1 FIXED; 159F1 FIXED |
| R2A-10 | A | app/actions/referrals/referral-appreciation.ts :: linkReferrerContactAction@124 | 159F1 FIXED; 159F1 FIXED |
| R2A-11 | A | app/actions/cda-portal.ts :: manualOverrideCdaAction@1515 | owner question OI-Q-1 (compliance override of the money gate); unchanged until answered |
| R2A-12 | A | app/actions/seller-decision-governance.ts :: logSellerDecisionTransition@424 | 159F1 FIXED; 159F1 FIXED; 159F1 FIXED (refusal shown) |
| R2A-13 | A | app/actions/cda-portal.ts :: sendCdaToTitleAction@1564 | owner SQL packet m1380 (NOT APPLIED); code half by the lane named in the register |
| R2A-14 | A | agent_fee_charges policies | owner SQL packet m1381 (NOT APPLIED) |
| R2A-15 | A | app/actions/cda-portal.ts :: sendCdaToTitleAction@1564 | owner SQL packet m1382 (NOT APPLIED); code half by the lane named in the register |
| R2B-02 | B | app/actions/contacts/update-channel-controls.ts :: updateChannelControls | not named in any repair or leftover ledger: NOT PROVEN closed in code (exception ledger section 2) |
| R2B-03 | B | app/actions/inbox.ts :: sendInboxMessage | 159F3 FIXED; 159F3 FALSE POSITIVE |
| R2B-04 | B | app/dashboard/stale/actions.ts :: loadStaleQueue | 159F3 FIXED |
| R2B-05 | B | app/actions/admin/team-members.ts :: addTeamMember | 159F3 FIXED |
| R2B-06 | B | app/actions/lead-import/import-actions.ts :: createImportRecord | 159T, commit `6b8e9b4ef` |
| R2B-07 | B | app/actions/contacts.ts :: createContact | 159T, commit `a34cc54b7` |
| R2B-08 | B | app/actions/contact-enrichment.ts :: checkContactLifeChanges | 159F3 FIXED |
| R2B-09 | B | app/actions/lead-intelligence.ts :: scrapeSocialSignalsWithZenRows | 159F3 FIXED |
| R2B-10 | B | app/actions/kernel-bridges.ts :: generateNetSheetPdf | 159F3 FIXED |
| R2C-01 | C | app/actions/public/tos-acceptance.ts :: recordTosAcceptanceAction | 159F4 FIXED |
| R2C-02 | C | app/api/did/custom-llm/route.ts :: POST | 159F4 FIXED |
| R2C-03 | C | app/api/embed/session/route.ts :: POST | 159F4 FIXED |
| R2C-04 | C | app/api/internal/voice-tts/route.ts :: POST | 159F4 FIXED |
| R2C-05 | C | app/actions/ai-isa/initiate-engagement.ts :: initiateAIISAEngagement | 159F3 FIXED |
| R2C-06 | C | app/actions/ai-identity.ts :: generateIdentityPreview | 159F3 FIXED |
| R2C-07 | C | app/actions/tenant-sso.ts :: configureSsoAction | 159F4 FIXED |
| R2C-08 | C | app/actions/embed-widgets.ts :: createEmbed | 159F4 FIXED |
| R2C-09 | C | app/actions/ai-isa/engage-contact.ts :: engageContact | 159F3 FIXED |
| R2C-10 | C | app/actions/superadmin/platform-growth.ts :: listPlatformProspectsAction | not named in any repair or leftover ledger: NOT PROVEN closed in code (exception ledger section 2) |
| R2C-11 | C | app/actions/auth/signup-brokerage.ts :: signupBrokerageAction | 159F4 OPEN |
| R2C-12 | C | app/actions/isa-phone-numbers.ts :: createIsaPhoneNumber | 159F4 FIXED (collision only) |
| R2C-13 | C | app/actions/onboarding/agent-onboarding-actions.ts :: completeMyOnboardingStep | 159F4 OPEN |
| R2C-14 | C | app/api/internal/voice-command/route.ts :: POST | 159F4 FIXED (verifyCronAuth only) |
| R2C-15 | C | app/actions/settings/manage-notification-rules.ts :: editRule | 159F4 FIXED |
| R2C-16 | C | app/actions/public/tos-acceptance.ts :: listTosAcceptancesAction | 159F4 FIXED |
| R2C-17 | C | app/actions/phone-provisioning.ts :: getPhoneAllowanceStatusAction | 159F4 FIXED |
| R2C-18 | C | app/api/internal/voice-command/route.ts :: POST | not named in any repair or leftover ledger: NOT PROVEN closed in code (exception ledger section 2) |
| R2C-19 | C | app/actions/ai-identity.ts :: generateAssistantFaceOptionsAction | 159F3 FIXED |
| R2D-01 | D | app/actions/tcpa-compliance.ts :: recordContactConsentAction | 159E1, commit `0f1a59417` |
| R2D-02 | D | app/actions/email-campaigns.ts :: deleteEmailCampaign | owner SQL packet m1385 (NOT APPLIED); code half by the lane named in the register |
| R2D-03 | D | app/actions/scrape-social-media.ts :: scrapeSocialMedia | 159F5 FIXED; 159F5 FIXED; 159F5 FIXED |
| R2D-04 | D | app/actions/reputation-kernel.ts :: sendThankYouNoteAction | 159F5 FIXED |
| R2D-05 | D | app/actions/video-generation.ts :: generateVideoScript | 159F5 FIXED; 159F5 FALSE POSITIVE |
| R2D-06 | D | app/dashboard/marketing/content-intel/topic-actions.ts :: stageTopicTvSpotAction | 159F5 FIXED; 159F5 FIXED; 159F5 OPEN |
| R2D-07 | D | app/actions/lead-magnets-actions.ts :: cloneLeadMagnetAction | 159F5 FIXED |
| R2E-01 | E | app/actions/vendor-contact-access.ts :: listVendorAssignedContactsAction | owner SQL packet m1376 (NOT APPLIED); code half by the lane named in the register |
| R2E-02 | E | app/actions/seller-showings.ts :: getListingShowings | owner SQL packet m1377 (NOT APPLIED); code half by the lane named in the register |
| R2E-03 | E | vendor_contact_assignments policy | owner SQL packet m1384 (NOT APPLIED) |
| R2E-04 | E | app/actions/listings.ts :: getListings | owner SQL packet m1388 (NOT APPLIED): Part A is safe to run first; Part B waits for the session-client census in Packet — m1388 (54 sites in 29 files; the buyer portal's `select("*")` moved to named public columns in review repair ZRA A1). Not closed in code |
| R2E-05 | E | app/actions/listing-lifecycle.ts :: advanceListingStage | 159F2 FIXED; 159F2 FIXED |
| R2E-06 | E | app/actions/vendor-contact-access.ts :: setVendorAccessLevelAction | not named in any repair or leftover ledger: NOT PROVEN closed in code (exception ledger section 2) |
| R2E-07 | E | app/actions/buyer-property-search.ts :: searchPropertiesWithNaturalLanguage | 159F3 FIXED |
| R2E-08 | E | app/actions/seller-cma.ts :: triggerAICompScoring | not named in any repair or leftover ledger: NOT PROVEN closed in code (exception ledger section 2) |
| R2E-09 | E | app/actions/cma-presentation/net-sheet-calculator.ts :: generateNetSheetExplanation | 159F3 FIXED |
| R2E-10 | E | app/actions/cma-presentation/net-sheet-calculator.ts :: shareNetSheetToPortal | 159F3 FIXED |
| R2E-11 | E | app/actions/calendar/calendar-sync-actions.ts :: syncEventToProvider | 159F2 FIXED; 159F2 FIXED; 159F2 OWNER-HELD |
| R2E-12 | E | app/actions/ai-showing-management.ts :: getTours | 159F2 FIXED; 159F2 OPEN |
| R2E-13 | E | app/actions/ai-showing-management.ts :: aiSendShowingConfirmation | 159F2 OPEN; 159F2 OPEN |
| R2E-14 | E | app/actions/buyer-fatigue.ts :: setContactFatigueWeights | 159F2 FIXED; 159F2 FIXED; 159F2 OPEN |
| R2E-15 | E | app/actions/seller-cma.ts :: loadCMAPageData | owner SQL packet m1386 (NOT APPLIED); code half by the lane named in the register |
| R2E-16 | E | app/actions/seller-showings.ts :: syncShowingTimeShowings | 159F2 FIXED |

## 4. Rows that wait on the database (the owner SQL in the action sheet)

No code change can close a policy, grant or function that the database itself holds open. These wait on an owner SQL packet that is written and NOT APPLIED; each has its status line, BEFORE, AFTER (positive and negative) and ROLLBACK on `WAVE159-OWNER-ACTION-SHEET.md` step 6, and its register row (OI-SEC-1 to OI-SEC-24) in `WAVE159-OWNER-ITEMS.md`.

| Database hole | Packet | Register row |
|---|---|---|
| a user rewrites their own role, tenant, office or platform-staff marker | m1373 | OI-SEC-1 |
| an agent rewrites their own split, fees, team and office | m1374 | OI-SEC-2 |
| contact reach by seat type instead of assignment and office | m1375 (after m1349) | OI-SEC-3 |
| a vendor row is changed or deleted by any seat of the tenant | m1376 | OI-SEC-4, OI-SEC-14 |
| showing and open-house rows can leave their tenant | m1377 | OI-SEC-5 |
| an agent's cap counter is writable by the agent | m1378 | OI-SEC-6 |
| a closing disbursement form is approved by its own agent | m1380 | OI-SEC-7 |
| who gets paid on a deal is writable by any staff seat | m1382 | OI-SEC-8 |
| an agent marks their own fee paid | m1381 | OI-SEC-9 |
| commission lines written around finance | m1383 | OI-SEC-10, OI-SEC-22 |
| a vendor grant to any contact by any agent | m1384 | OI-SEC-11 |
| any seat approves or deletes any campaign | m1385 | OI-SEC-12 |
| a vendor or client login reads commission terms and showing data | m1386 | OI-SEC-13 |
| a voice profile written by someone other than its agent | m1387 | OI-SEC-16 |
| every agent reads every listing's private terms; a coordinator reads the whole tenant | m1388 | OI-SEC-25 |
| 24 stored secret columns readable by a signed-in browser | m1369 | OI-SEC-17 |
| the lead-score function open to every role | m1370 | OI-SEC-19 |
| an invitation row seats someone above its inviter | m1371 | OI-SEC-20 |
| a stop or consent flag written from a browser | m1379 | OI-A0-2 |
| 387 tables with no role check, 173 admitting a row with no tenant, 80 consent columns writable | no packet for nine tables | OI-SEC-21 |
| the staff-seat function admits `support` | no packet | OI-SEC-24 |
| the document access log has no tenant column | no packet | OI-SEC-23 |
| a team lead writes an agent's commission plan | no packet | OI-SEC-15 |

## 5. Rows still open

- **Seat-gate census:** 245 OPEN findings, each with a suggested lane in the ledger (shrink-only chain step; none can grow). Register OI-SEC-18 and OI-F6-1.
- **Leftover ledger rows still OPEN or OWNER-HELD** (from the F2 to F5, X2 and X3 ledgers): R2A-06 (`decideDealDesk` admits the compliance officer through the stage tier), R2E-12 (`getTours` and `getAIShowingInsights` read a caller-chosen agent), R2E-13 (`aiSendShowingConfirmation` and `sendOpenHouseInvites` record "sent" with no dispatch), R2E-14 (`setContactFatigueWeights`), R2E-10b (net-sheet figures on the portal come from the caller), R2C-11, R2C-12b, R2C-13, R2C-14b, R2C-08b and R2C-07b (existing embed and sign-on rows without proof), R2D-06 and R2D-P2e, X2-06b and X2-12b. Each is in `WAVE159-EXCEPTION-LEDGER.md` section 2.
- **Not named in any repair ledger** (NOT PROVEN closed in code): the ids marked so in the table of section 3.
- **R-09** (a non-multi-location tenant makes a roster seat tenant-wide by type alone): no lane report names it; m1373 closes the escalation route but not the rule.
- **Owner questions** that change who may do what are the OI-Q and OI-F rows of the register.

## 6. Blind spots

- Section 1a joins two lists by file and door NAME. A door renamed or split between the audit and a ledger reads as unmatched; a door matched by name may have a different line. The join says a disposition exists, not that it is right.
- Ledger verdict words differ by lane; they were bucketed by their first word (FIXED, CROSS-LANE, OPEN and so on). A "FIXED" is the lane's own claim, backed by its guard; lane 159O2 did not re-run the guards.
- The review lanes read a sample of doors; "OK" is a statement about the doors read, not the whole tree. Review pass 2 listed hypotheses it could not prove (marked HYPOTHESIS in its ledgers); they are not counted as findings.
- The database facts are lane 159B's read-only reads of 2026-12-07; the database may have changed since. Two-tenant checks with real sessions have NOT been run (register OI-10): every two-tenant proof in this document is simulated in a lane guard.
- The census counts session-only doors in front of a sink. Doors that reach a sink through two hops, or a gate that is present but too wide, are invisible to it.
