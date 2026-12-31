F6 | 4f292c7a6 | squash of 497a5f502, no conflicts, no relabels | f6 121/0
F7 | 47a44d001 | squash of 54c57a798; conflict: maturity doc (regenerate at end); F6+F7 chain registration; 2 relabels | f7 50/0, f6 121/0; maturity citations drifted (re-pin at end)
LP1 | 24c940a77 | squash of 5affe9ef3; conflicts: package.json (union), coverage/gap-groups/open-loop docs (regen at end) | lp1 186/0, f6 121/0, f7 50/0
LP2 | 182937baf | squash of 0c9a09152; conflict: package.json (union); m1604->m1605; relabels 9p, 9w, r4 | lp2 156/0, lp1 186/0, f6 121/0, f7 50/0
ADS | ac79bceda | squash of 31f6f4100, no conflicts; f5+kw added to chain; 2 relabels | f5 123/0, kw 17/0, f6 121/0, f7 50/0, lp1 186/0, lp2 156/0
F7 m1610 | c45a764d9 | separate commit (view SQL; source scripts/1054 + m999), written not applied
LVL | c6239f619 | squash of 5bba44902; conflicts: ad-manager, ads.ts, bell, package.json; ad-spend ruling applied | lv-leads 199/0, f5 123/0, kw 17/0, autonomous-budgeting 85/0, lp2 156/0, f7 50/0. TODO after PUB: context_json fix (ai-overage.ts:228, m1610, guard)
NAT | 4d92b9154 | squash of b27cf4300; conflicts: healing loader, e2+yrb fixtures, maturity script, SQL packets, docs; fixes: calling rows not communications coverage, f6 logo fixture | law-rule-healing 124/0, brand-cascade PASS, lp1 186/0, lp2 156/0, f5 123/0, f6 122/0, f7 50/0, lv-leads 199/0, e2 PASS, yrb 51/0
LVC | 88664b569 | squash of b311fdffc; conflicts: STOP files (LP1 wins), inbound routes, suppression list, coordinated-posting, registry, config doors, docs; fixes: chain script flag, b0, ad-plan ledger rows | lv-comms 252/0, lp1 186/0, lp2 156/0, f5 123/0, kw 17/0, lv-leads 199/0, f6 122/0, f7 50/0, b0 34/0, action-ledger 259/0, suppression 36/0, law-rule 124/0; os-coverage 187/2 (stale docs, regen at end)
PUB | bfcbd28b2 | squash of b259172cd; conflicts: publish cron, package.json; cron now runs the marketing gate (logo hold), media-kind unified | pub 105/0, lv-comms 252/0, b0 34/0, action-ledger 259/0
CTX | 9de913813 | context_json TEXT fix (ai-overage, m1610, guard) | f7 52/0 (red 48/4 before), lp2 156/0, f6 122/0, action-ledger 259/0
DOCS | 6919c6a9d | generators rerun; maturity re-pinned | maturity 48/0, os-coverage 189/0, ui-surface 24/0, operations-docs 56/0, open-loop 0 problems
CANARY | 3dfc6c4d5 | wave160-int-canary C1-C5 registered | 19/0
2026-12-31T00:45:21Z INT fixes 4c4a833dc: merge defects fixed; STOPPED with reds left: union 5320>5300, orphan-exports, migration-claim, 26 guards red since 3dfc6c4d5 (list: scratchpad/reds7.txt)
2026-12-31T01:52:17Z INT round 2 at 6d41b5124: reds 26->5 causes left (packets, credentials census ruling, vocab cache, union 5320, m1596 header); orphans 10 for ruling; voicemail text done
- 2026-12-31 INT r2: df33cf4e8 packets+qz27; a65311d74 TZC squash + P3s + text-hours (union 5320, SIMULATED).

## r4 (2026-12-31)
- 9011152c3: union 5320 -> 5248 by folding single-importer modules (budget 5300 green; target 5230 NOT met). Exports kept.
- next commit: opt-out named-channel evidence; TX hours on marketing texts; m1596 readback; own claim rows (13; found 15).
- Red: orphan-exports (42 files), migration-claim (15 > 13), wave160-f5 (17 failed, also at e502521dd).
- Waiting for LEGAL, PA, PB merges from the integrator. Not merged.
