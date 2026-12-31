# TZC review (189b514aa): NOT YET

**Verdict: NOT YET.** The zone decisions are correct. Must-pass 7 fails on a hold message that this lane introduced. Everything below is SIMULATED (pure readers) or read directly from the Census and CFR files.

**Must-pass**
1. **County table: PASS.** I checked all 1,170 counties in the 15 states against my own reading of §§ 71.5, 71.7, 71.9 and 71.12: the counties on each state's second clock, the county counts and the split set. There were 0 differences. Two are unresolved but err strict: Dunn (ND) is marked split although the text runs the line along the Little Missouri and Missouri rivers, and the text alone can't settle the part of Franklin (FL) west of the Apalachicola.
2. **Never less strict: PASS.** I recomputed all 9,895 state-ZCTA pairs: 6,399 in one county, 3,207 in several counties on one clock, 289 straddling. There were 0 less strict, 0 wrong zone, 0 missing and 0 needlessly strict. Two planted defects were both caught.
3. **Fallbacks: PASS.** I drove 22 cases. Every listed fallback, plus a ZIP from another state, takes all zones; NY, OH and CA are unchanged. No production caller passes a county (`call-compliance.ts:65,83`, `milestone-service.ts:301`).
4. **Time arithmetic: PASS.** I drove 46 edge cases on 03-07/08 and 10-31/11-01 in Chicago, Denver, Phoenix and Indianapolis, plus Florida's 8 p.m. end and Texas's Sunday noon start.
5. **One source: PASS for this lane.** The old file is deleted, with tombstones at `law-rule-registry.ts:31` and `milestone-service.ts:279`. A third table predates this lane: `lib/fatigue/after-hours.ts:34` copies `call-compliance.ts:39`, and `cda-closing-policy.ts:592` reads it (P2).
6. **Generator: PASS.** `--check --source` rebuilds the file byte for byte, and moving one ZIP fails `--check` (exit 1). CI runs it without the Census file, so a recomputed digest passes (exit 0). That check proves the file is unchanged since its digest was written, not that it came from the Census file.
7. **What the person sees: FAIL.** On evening holds the message names the wrong zone and contradicts itself:
   - Kentucky, no county: "…earliest-closing zone in Kentucky applies (it is 8:30 p.m. Central now; texting window 8am-9pm)"
   - Pensacola with an Eastern zone on the record: "Escambia County, FL is on Central time (it is 8:30 p.m. Central now…)"
   - Florida PO box: "7:30 p.m. Central now; calling window 8am-8pm"

**Findings**
- **P1, OBSERVED.** The cause of item 7 is `call-compliance.ts:80,86,92`: it builds the reason and the "now" time from the zone that opens last instead of the zone that closed (`firstOut.tz`). The tzc guard at line 126 asserts the faulty wording as expected.
- **P1, OBSERVED from code, not driven.** A ZIP corrected after verification keeps `mailing_address_verified=true`: `crm.ts:1140` writes the update without resetting the flag. The ZIP now decides in 15 states, so a verified 42001 contact corrected to 40202 is called on Eastern time while the person is still in Paducah.
- **P2, OBSERVED.** "ZIP X reaches two time zones" is said for every ZIP in a split county. It is false for Adak (99546) and for Arizona, which has one zone; the second clock there is the Navajo Nation's daylight time.
- **P2, OBSERVED.** The ledger row for an allowed send (`tcpa-gate.ts:501`) records no county, ZIP or map digest.
- **P2, OBSERVED.** "42001xyz" is accepted as 42001 (`law-rule-registry.ts:76`).
- **P2, INFERENCE.** A ZCTA is not a USPS ZIP: addresses in census blocks assigned to another ZCTA are invisible. The HUD–USPS ZIP–county crosswalk would close this.

**Guards, one run each, all exit 0**
| Guard | Passed | Failed |
|---|---|---|
| wave160-tzc | 52 | 0 |
| wave160-lp1 | 186 | 0 |
| wave160-lv-comms | 252 | 0 |
| law-rule-healing | 124 | 0 |
| milestone-seeder-consolidation | 42 | 0 |
| wave159-tw | 196 | 0 |

**Not checked:** the live database, the boundary maps behind the two unresolved counties, and a real send.

Probes are in /tmp/claude-0/s/693151051605/scratchpad/probes/tzcr/:
- counties.py
- zips.py
- drive.ts
- words2.ts
- m2_forged_digest.json

## Re-check at 5eff62bc5: INTEGRATE

**Verdict: INTEGRATE.** The two fixes that mattered are both in: every hold message now names one zone that is closed at that moment, and a changed mailing address loses its verified flag. Everything below is SIMULATED.

**Re-checked**
1. **Must-pass 7 now passes.** I swept 11,832 held messages: 15 profiles, call and text, 8 days including both DST days, every 15 minutes. Each message names one closed zone and states the real local hour there, and the send is allowed at the "held until" time but not 15 minutes before it. There were 0 defects; the only 8 flagged were my probe misreading a zone name. The earlier probe (`words2.ts`) and edge cases are clean, and my fallback and DST probe still passes 73/0.
2. **Re-verify holds for contacts.** These writers now unverify on a changed address:
   - `crm.ts:1193`, which also unverifies when it can't read the old row
   - the merge in `contact-capture.ts:966`
   - the link in `contact-creator.ts:898`
   - contact enrichment at `enrichment-orchestrator.ts:1187`

   Contact enrichment unverifying on a change, even when the provider says verified, is right. It breaks nothing: the direct-mail check re-verifies at send, and mailing-cass passes.
3. **One table: PASS.** The survivor at `us-states.ts:65` matches the old calling-window table (51 of 51). The table after-hours derives from it matches the old copy (52 of 52 with Puerto Rico), so the CDA deadline zone is unchanged for every state.
4. **The P2s are fixed.**
   - "42001xyz" and "42001-12" now take every zone.
   - Allowed sends now log the state, ZIP, county, deciding zone and map digest.
   - The Adak and Navajo wording is accurate.
   - The recorded Census SHA-256 matches my download, `--source` rebuilds the file byte for byte, and the `--check` wording is honest.
   - The ZIP map is still never less strict: 0 cases across 9,895 ZIPs.
5. **qm1 is not a defect in the call path.** Its QZ10 check looks for the call-door source written one particular way. `outbound-call-gates.ts:212-219` passes the same five values through an `ask` object since commit 24c940a77, and qm1's own runtime test of a call to the second line (lines 764-767) passes. The check is pinned to an old form of the code, which CLAUDE.md §2 warns against.

**Findings**
- **P2, OBSERVED.** The builder's "provider flag, mail only" is not true. A lead's provider flag (`enrichment-orchestrator.ts:1086`) carries into a new contact at `contact-creator.ts:537` and becomes calling evidence. The same flag is refused on a contact whose address changed. It is never stale, because the address and flag are written together, but the two paths need one rule.
- **P2, OBSERVED.** The tombstone in `after-hours.ts:35-37` says keeping Puerto Rico leaves "the calling window's answer" unchanged. The calling window has no Puerto Rico row; it is the CDA and fatigue answer that is unchanged.

**Guards, one run each**
| Guard | Result |
|---|---|
| wave160-tzc | 75 passed, 0 failed |
| wave160-lp1 | 186 passed, 0 failed |
| wave160-lv-comms | 252 passed, 0 failed |
| agent-fatigue | 84 passed, 0 failed |
| mailing-cass | 22 passed, 0 failed |
| cda-effective-terms | 78 passed, 0 failed |
| wave159-qm1 | 74 passed, 1 failed (exit 1), the QZ10 check above, also failing at base |

The sweep probe is /tmp/claude-0/s/693151051605/scratchpad/probes/tzcr/sweep2.ts and the ZIP-map re-check is /tmp/claude-0/s/693151051605/scratchpad/probes/tzcr/zips2.py.

## Re-check at c4fcdc173: NOT YET

**Verdict: NOT YET.** Two P1s, one on money and one on the new rule. Everything below is SIMULATED.

**P1, OBSERVED (code read).** `app/actions/campaign-bundle-dispatch.ts:147` calls the resolver on every bundle send. That happens before anything checks for a mail item or the contact's mail opt-out. So an email-only bundle, or a contact who opted out of mail, pays for a Lob check and nothing is mailed.

**P1, OBSERVED (driven).** A converted contact carrying a provider flag is never Lob-checked. The resolver skips Lob when the flag is already true (0 calls in my probe), and dispatch's Lob check runs only for leads. The tzc guard asserts the predicate `needsCassCheck`, not an actual send.

**P2, OBSERVED.** `listing-appt-prep.ts:813` and `marketing-agent-actions.ts:501` pay before their Lob template check, then skip the send when no template exists.

**P2, OBSERVED.** A missing key or a transient Lob failure returns null, the same answer as "no address". `campaign-drain.ts` then fails an approved campaign for good instead of deferring it.

**P2, INFERENCE.** Nothing locks a contact during verification, so two sends at once to the same unverified contact would each buy a check.

**These callers are fine:** `agent-client-messages:420`, `campaign-drain:80`, the lifecycle reactor at `:323`, farm mail at `:256` (the dry run returns before it), and the bundle follow-on at `:1040`. Every paid check that gets a verdict is metered.

**Idempotency, driven:**
- Deliverable: one Lob call, stamped as Lob-verified, and 0 calls on the next resolve.
- Undeliverable: held and not bought again.
- No verdict (missing key or transient failure): held, nothing stamped.

**No regression.** The ZIP map is still never less strict, and the held-message sweep (11,832 messages) shows only my probe's 8 known misreads.

**Guards, one run each, all exit 0**
| Guard | Passed | Failed |
|---|---|---|
| wave160-tzc | 85 | 0 |
| mailing-cass | 22 | 0 |
| lead-pipeline | 152 | 0 |
| dispatch-recipient-identity | 14 | 0 |
| wave159-sp | 237 | 0 |
| listing-appt-prep | 12 | 0 |
| campaign-bundle-follow-on | 60 | 0 |

The resolver probe is /tmp/claude-0/s/693151051605/scratchpad/probes/tzcr/resolver.ts.
## Re-check at 3999ca5a2 (diff c4fcdc173..3999ca5a2), reviewer a36978cdf201c3a27 — NOT YET (SIMULATED)
Fixed, driven: resolver never pays; one paid check is the last gate (dispatch.ts:2274) after opt-out/budget/free gates; bundle,
opt-out, template cases cost 0; provider-flagged lead 1 then 0; unverified lead refused at 0; undeliverable refused; every paid
check metered; unmatched caller address checked once; the eight send cases agree; single-send retry stops at 5 or 72 h; escalation
names address + provider key.
- P1 OBSERVED (driven): campaign-drain.ts counts waits only in a 30-day window; the drain is weekly, so waits at days 0/7/14/21/28
  leave 4 in window at day 35 → asks again (5→6 checks) and escalates again every week. Fix: count since approval, or mark the
  piece exhausted.
- P2 OBSERVED (code): exhausted drain-held campaign card says "press Send to retry", but "Send via Lob" shows only for status
  "approved" (campaigns-tab.tsx:309) and drain rows stay "planning" → no button.
- P2 OBSERVED (code): the automatic single-send retry skips the original caller's own checks (cancelled appointment pre-listing kit,
  a bundle turned off) → could still mail within 72 h.
- P2 OBSERVED (code): a transient Lob failure returns a cost that is never metered (old lead gate same).
No regression: ZIP map never less strict; held-message sweep only the probe's 8 known misreads.
Guards (one run each, exit 0): tzc 84/0, tzc-mail 26/0, mailing-cass 22/0, lead-pipeline 152/0, dispatch-recipient-identity 14/0,
wave159-sp 237/0, listing-appt-prep 12/0, campaign-bundle-follow-on 60/0. Probe: $S/probes/tzcr/mailprobe.ts

## Re-check of r9 at 7f1c48842 (independent reviewer, 2026-12-30): NOT YET
Probe probes/tzcr9/probe.ts 35/12. P1: direct-mail.ts:238 TS2353 (type-check red); same-address re-pull erases Lob's "no"
(enrichment-orchestrator.ts:139/142 never selects verified/source → mailing-cass-gate.ts:44 rule dead; guard hands a full row).
P2: drain bound skipped for Lob-verified (6 escalations/10 wk), address change never releases a rested row, double recovery
item, contact→lead address never re-pulled, address_line2 dropped, late return from old address voids the corrected one,
deliverable_unnecessary_unit/unknown buy a re-pull. P3: duplicate webhook → 2 re-pulls; tenant from contact row; StillWanted
has no product caller. Guards head: tzc 84/0, tzc-mail 52/0, mailing-cass 22/0, lead-pipeline 152/0, dri 14/0, wave159-sp
237/0, cbfo 60/0; orphan-exports red identically at base (8 files, none TZC); walk93 75/1, qm1 74/1 base=head; canaries 35/35.
r10 sent to the builder 2026-12-30.

## Re-check of r10 at 6d352fff0 (independent reviewer, 2026-12-31): INTEGRATE
probe-r10.ts (5 observe cases converted, fake DB returns only selected columns): 55/2, both P3. Type: same rooted program
base vs head, 34 errors each, none new (one message reorders union members). Recovery re-sends once (12 passes + concurrent
add nothing); positive control proves the `outcome` projection bug was real. 2-3 simultaneous webhooks → one re-pull.
Guards: tzc 84/0, tzc-mail 63/0, mailing-cass 22/0, lead-pipeline 152/0, dri 14/0, wave159-sp 237/0, cbfo 60/0.
P3 (integration follow-ups): two DIFFERENT returned pieces for one person at once queue 2 re-pulls (ledger key per piece,
piece-type.ts:658; the purchase guard still bounds buying); "1 RIVER ST" vs "1 River Street" plain string compare
(piece-type.ts:641-651) — survivor-search the existing address normalizer and wire it.
