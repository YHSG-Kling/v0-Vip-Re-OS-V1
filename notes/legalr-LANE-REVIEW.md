# LEGAL review (d415cee67): NOT YET

**Verdict: NOT YET.** The cleared wording and the version plumbing are sound, but the code still does not do B-22 (refuse a text that holds an owner blank). The draft banner was the only thing stopping an approval row from being recorded on these texts, and this lane removed it.

**Must-pass**
1. **Nothing binds early: PASS.** I drove this with `/tmp/claude-0/s/693151051605/scratchpad/probes/legalr/probe1.ts` (SIMULATED).
   - Production with no approval rows: no documents offered, and the gate refuses ("Self-serve sign-up is paused… Nothing was created or charged").
   - Preview: 10 documents offered, each labeled not binding.
   - With exact rows: only the two typed documents bind (02, 03), and sign-up stays paused.
2. **Blanks never ship: FAIL (P0, OBSERVED).** I gave the served 02 text (`[[REFUND_POLICY]]`, `[[EFFECTIVE_DATE]]`, `[[PLATFORM_NOTICE_EMAIL]]`) an exact approved row.
   - `templateActivationRefusal` returns `null` (`lib/legal/subscription-agreement.ts:113-126`).
   - `legalDocumentBinding` returns `binding:true` (`:589`).
   - A one-blank specimen is also admitted. The generator has no blank rule.
3. **Labels: FAIL.**
   - The owner's words support every banner removal, and none of the moved checks makes a text binding.
   - The banner controls work. With a banner planted in 03, wave159-l went to 260 passed, 2 failed, and subscription-acceptance D10 went red. With the clearance line moved off line 1 of the index, it failed closed at 240 passed, 18 failed.
   - L9 FIXTURE MOVED is now exact and derived; G3 STRICTER only adds a check.
   - No planted-blank control exists. J2 RULE MOVED now asserts that blank-holding texts bind.
4. **Version integrity: PASS.**
   - The generator `--check` prints "UP TO DATE — 12 documents", and the fingerprint join verifies.
   - IDs SUB-00 to SUB-12 end -R2.
   - The published record keeps all 13 earlier entries, and the v2026-12-07 folder is unchanged.
   - An old receipt still parses, raises no conflict, and is not re-prompted in production.
5. **Law spot-check (INFERENCE where noted).**
   - 64.1200(b)(3) supports the toll-free wording.
   - GOL §5-903 is stated honestly; whether it covers SaaS is unsettled (INFERENCE).
   - 24 CFR 100.75(c)(3) supports the targeting line, and ZIP is refused at `lib/ads/connectors/ad-payload.ts:246`.
   - The CCPA 10/45-day and deletion SLA answers match OI-W160-6.
   - The STOP scope matches OI-W160-10.
   - Over-promises are listed below.
6. **Product strings.** The locations for B-10, B-14, B-20, B-21 and B-22 all exist. B-20, B-21 and B-22 must land before the first approval, and so must B-01 to B-04 (before 02) and B-31 (before 03).

**Findings**
- **P1 OBSERVED.** 02 and 03 are the only documents an approval can bind today, and both promise behaviour that is not built:
  - 02 promises two annual notices and a yearly reminder; the code sends one at 30 days (`lib/billing/stripe-subscription-ops.ts:395`).
  - 03 promises 30-day / 3-year destruction of voice models; there is no destruction task (B-31).
  - Nothing ties approval to those fixes.
- **P1 OBSERVED.** Public strings still say "with licensed counsel" (`app/legal/page.tsx:102,115,118,123`; `subscription-agreement.ts:663,687`). B-20's list also misses `:102` and `:123`.
- **P1 OBSERVED/INFERENCE.** Receipts recorded while a version is not binding still count after approval: the probe re-prompts no one, against `platform_privacy_notice` when there are no receipts. This matters where preview writes to the production database (INFERENCE). B-22 closes it in practice; storing the binding state on the receipt is the robust fix.
- **P2 OBSERVED.** 09 A7 says marketing voice messages are held until the toll-free line exists. I found no such hold in `lib/voicedrop` or `lib/voice`.
- **P2.** B-14 hardcodes 8 p.m. nationally, which goes against OI-W160-11's "federal floor plus state rows".
- **P2.** Earlier texts cannot be read in the product, only from the repo (`page.tsx:59-61`). This predates the lane.
- **P2 INFERENCE.** 10 §3 promises "never shows AI-generated people", but it has no clause-map row and I found no enforcement.

**To integrate:** land B-22 in `templateApprovalRefusal`, `legalDocumentBinding` and the generator, with a planted-blank control in the guard. Then land B-20 and B-21.

**Guard lines (unmutated)**
- `test:wave159-l`: "262 passed, 0 failed", EXIT=0
- `test:legal-packets`: "RESULT: 133 passed, 0 failed", EXIT=0
- `test:subscription-acceptance`: "RESULT: 53 passed, 0 failed", EXIT=0
- `test:wave160-lp2`: "RESULT: 156 passed, 0 failed", EXIT=0

The guard logs and the mutated copy of the tree are in `/tmp/claude-0/s/693151051605/scratchpad/probes/legalr/`.
## Re-check of r2 at db4715171 (fresh independent reviewer, 2026-12-31): NOT YET
Probes: /tmp/claude-0/s/693151051605/scratchpad/probes/legalr2/ (b31, billing, b22, counsel-grep.mts). SIMULATED.
P1: (1) voice-destruction sweep (voice-consent.ts:1351) takes staff evidence rows → revokeClonedVoiceEverywhere (:928)
withdraws every live row + provider delete (:975): a person's live grant destroyed (b31 P1; control clean). (2) public
"counsel" strings: ConsentBoxes:131, dsar-form:32, privacy/request/page:49, net-sheet-calc:1107, tos-reacceptance-banner:65,
transaction-compliance-tab:171, tenant-export:71 (lp2 6x pins it).
P2: provider delete not tenant-scoped; provider failure marked done; late annual renewal 1 notice (02 promises 2) and dunning
skips + staff not told (stripe-subscription-ops:1255/1259/1548); staff/portal cancels unconfirmed (brokerage-management:1263);
receipt between approval and activation counts (subscription-agreement:703/496); 10 §3 "no AI people" false
(video-staging:913, assistant-options:67); memo 00:580 still requires toll-free.
P3: revoked_by person; ledger lacks provider result; Simli face hook never called; PDF-only template unscanned (:152);
report() dup openPromiseSentences; planSecondAnnualNotice dup planLifecycleReminder (:447).
HOLDS: blanks never bind; pre-approval receipt never counts; nothing binds today; B-14 not hardcoded; previous versions
readable; 09 A7 hold in int (string :86 to reword). 14 guards green; none catches P1-1.

## Re-check of r3–r3e at a58147f2b (fresh independent reviewer, 2026-12-31): NOT YET
P1 marketing capability writes binding legal fields (platform-brand.ts:44, product-brand.ts:167); approval binds unfilled text
(subscription-agreement.ts:896) — probe /tmp/claude-0/s/693151051605/scratchpad/probes/legalr3/brand-probe.mts.
P2 staff cancel → two emails, different dates (brokerage-management.ts:1319 vs route.ts:466); counsel wording at
net-sheet-calc.ts:958 + visitor-tracking/page.tsx:404; A→B→A rename can't re-sign (m1611 unique on name) + banner to every
seat, never clears (tos-reacceptance-banner.tsx:51); PLATFORM_NOTICE_EMAIL / PLATFORM_ENTITY_TYPE_AND_STATE have no store.
P3 migration-claim 18/10; refused refund no audit + no withActionLedger; overdue destruction (voice-consent.ts:1661) no live-
grant re-check; stock presenters unlabeled (custom-video.ts:145, director-reel-render) → PB r15.
r2 findings: 6 fixed, 3 partly (renewal payment failure silent; cancellation confirmations; §3).
Holds: refund cap/idempotency/tenant/non-platform refusal/one-row booking/one exception/no auto refund/blanks never bind/
fail-closed templates/forum from record/no approval or activation in code/no 14-day. Guard edits: none weakened.
→ LEGAL r4 sent (all P1/P2/P3 except the presenter label → PB r15).
