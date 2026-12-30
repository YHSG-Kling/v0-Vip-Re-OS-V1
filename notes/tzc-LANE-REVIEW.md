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