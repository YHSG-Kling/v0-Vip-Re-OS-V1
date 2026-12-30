# Wave 160 integration tracker (rebuilt 2026-12-30 after the container change)

**Integration head:** `7bdd21065`. That is the certified 8d8b12aed, plus m1596 (f2995deec), plus the owner award-scale rule.

**Backup:** `keep/` and every lane are snapshotted to `wip/wave159-UNVERIFIED-backup` by `backup.sh`, every 20 minutes and after each lane reports. The log is `logs/backup.log`.

| Lane | Worktree / branch | Builder (resumed) | Rebuild of | Then finishes | State |
|---|---|---|---|---|---|
| ads | lanes/ads, w160-ads | a814afd1a886de3ab | F5 + KW + levels + r5 | r6 A (N1–N7, screen 24, probe-money 18/18) + B (post-launch loop) | rebuilding |
| f6 | lanes/f6, w160-f6 | ae1296226cd578721 | r1–r4 + both loops + m1603 file + A2P 10-number cap | the three questions the r4 review raised | rebuilding |
| pa | lanes/pa, w160-pa | ac84ef15097cb8875 | r1–r4 + deadline loops | r5 (no AUC showings, screens 24, signed-deal actions, transaction screen, AI-off) | rebuilding |
| pb | lanes/pb, w160-pb | a0ea7ba9f111f10e8 | r1–r4 (partial) | r5 partial a4c6014a3..90006ac2a (pilot-b 32/0; self-graded 17 and 15 of 25); narration made (keep/artifacts/pb/narration, Lola v4, TEST); r6 sent: audio sync, real market producer, one coherent property, AI-off fail closed, render never dead-ends, one approval path, lost proofs, award art direction |
| lp1 | lanes/lp1, w160-lp1 | aa165e5a54715c2e4 | r1–r4 + held-drop + STOP + state rows + refused-write | built 83dff11c5 (lp1 73/0, was ~166; base 11/61); OI-01 held campaigns no release, OI-02 voicemail wording counsel, OI-03 copilot refused | review running |
| lp2 (+LG) | lanes/lp2, w160-lp2 | a0ff0f94cd390f345 | LG packet + r1–r7 | built 7e4da741b (lp2 87/0, base 17/70); LG partial (drafts 01–11 not rebuilt); OL-01 bounce, OL-02 manual deletion + no holidays, OL-03 state renewal law | review running |
| lvc | lanes/lvc, w160-lvc | a576054ae4e7548c8 | r1–r4 | r5 (review fixes + STOP vocabulary + hold loop) | rebuilding |
| lvl | lanes/lvl, w160-lvl | a6ec612af8d48cf68 | r1–r2 | r3 + idle paid-lead re-route loop | rebuilding |
| nat | lanes/nat, w160-nat | ae73645e147591710 | — (restarted) | NAT-1 brief | r1 9e3cb548e reviewed NOT YET (nat1r1-LANE-REVIEW.md): P1 A platform door admits support, B wrong state on violations, C advisory holds every post (ruled: advisory only), D split-state deadlines late; P2 E Sentinel list → exception-center, G Gate 4 state classes, H research order, CA defaults; r2 sent |
| f7 | — | none (agent id lost) | ? old df082ad5a; scope unknown ("sender fallback" came from the levels evaluation) | — | asked ads and lp2 what it held |

## After each builder reports
An independent `vipos-outcome-reviewer` reviews the lane against `RULINGS.md`, `AUTONOMY-LOOP-RULES.md` and the review questions in `RECOVERED-PROMPTS.md`. The reviewer checks first the items the builder could not rebuild faithfully.

## Later lanes
- AP, on the ads spine, after the ads review.
- COMMS-X, after LP1. `COMMS-PLAN.md` must be rewritten from the summary; it was lost.
- NAT-2: seed 42 states plus DC, and add per-state advertising, auto-renewal and telemarketer registration rows.
- The provider-comparison verdict table (task #99). The assessor outputs were lost.

## Integration
1. Squash each lane with the trailer.
2. Resolve conflicts in the registry and dispatch files.
3. Apply m1603 with a BEFORE/AFTER readback.
4. Register the new guards in the chain and in the shards.
5. Add the MAINTENANCE_DOMAINS rows and the open-loop ledger items. Widening the ledger guard and autonomous-budgeting-guard needs a positive control.
6. Regenerate the docs.
7. Add the OI-W160-1..11 rows.
8. Set row 37 to NOT MET.
9. Run the focused guards, then the full chain alone (GUARD_EXIT=0).
10. Back up and push to PR #52.
11. Check CI and the build.
12. Make the sheet-only CODE GREEN commit.

## Live database leftovers
Fictional `wave160-pilot` rows written by the lost lanes may still exist. Count them and clean them up before the end-state recapture.

- Integrator ruling 2026-12-30 (§6): "no state rule on file" is an ADVISORY shown on the draft and to the approver; it never holds a post by itself. Federal classes still apply; a real state-class hit escalates; an unreadable read refuses.
- Integrator ruling 2026-12-30: in a two-zone state with no county zone on file, a deadline uses the zone where it arrives earliest, labelled; never late.
