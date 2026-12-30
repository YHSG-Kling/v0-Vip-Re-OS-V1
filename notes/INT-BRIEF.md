# Wave 160 integration, batch 1 (integrator's brief, 2026-12-30)

Worktree: `/tmp/claude-0/s/693151051605/scratchpad/lanes/int`, branch `w160-int`, base `7bdd21065` (main HEAD).
Lanes are read-only worktrees under `/tmp/claude-0/s/693151051605/scratchpad/lanes/<lane>`. Every lane head below has passed independent review.

## Rules
- Bring each lane in as ONE squashed commit, in the order below. Use `git merge --squash <lane head sha>`, resolve, then commit.
  - The commit message is written fresh: "Wave 160 <LANE>: <outcome in one line>", a short body, any label notes, and then exactly these two trailer lines:
    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01GdDuXsLVyoQdZMvF46GBZk
    ```
  - Drop the builders' own trailers. No model names anywhere else.
- Before each squash, grep the lane's diff for test-move labels. Only these are allowed, each with a control:
  - `RULE MOVED BY THE OWNER (<ruling>)`;
  - `WORDING MOVED`;
  - `FIXTURE MOVED`;
  - "stricter assertion".

  Relabel anything else using the lane's own wording, and list every relabel in the commit body. Known cases:
  - `scripts/wave160-f5-guard.ts:157` (ADS) says "RULE CHANGED (KW review P1-1)" → FIXTURE MOVED (its text says no assertion changed);
  - LP2's 9p, 9w and ai-by-your-side r4 labels → `RULE MOVED BY THE OWNER (OI-W160-14, owner-delegated ruling, 2026-12-30)`.
- Never weaken an assertion, raise a baseline, delete a test, or mark red as green. Where two lanes assert different things, the owner rulings in `keep/notes/RULINGS.md` decide. If they don't, STOP and report the conflict.
- Hand-written shared files (`lib/kernel/manager-registry.ts`, `lib/kernel/self-heal-ledger.ts`, `package.json`, the guard shards) are a UNION of both sides. Never pick one side.
- Generated docs and caches (`docs/generated/*`, the route manifest, `OS-ARBITRATION-COVERAGE.md`, `os-arbitration-gap-groups.json`, `CAPABILITY-SURFACE-AUDIT.md`, the retrospective maturity doc) are REGENERATED with their own generator after the merge, never hand-merged.
  - Leave the schema caches (`schema-snapshot.ts`, `schema-fk-map.ts`, `check-vocabularies.ts`, `live-tables.ts`) alone. The integrator regenerates them from the live database after applying the migrations.
- Never apply a migration, touch any database, push, run `npm run guard`, or run `npm run type-check`. Use only `/tmp/claude-0/s/693151051605/scratchpad/run-tsx.sh` for tests, with `NODE_OPTIONS=--max-old-space-size=4096`. Never grep recursively from the repo root.
- Checkpoint: after each lane, append ONE line to `/tmp/claude-0/s/693151051605/scratchpad/keep/notes/INT-LOG.md`: lane, commit, conflicts resolved, guard lines. Then run `/tmp/claude-0/s/693151051605/scratchpad/backup.sh`. If you are cut off, the next run resumes from that log.

## Order, heads, and the items for each lane
1. **F6** `497a5f502`: migrations m1603 and m1604 (keep both numbers).
2. **F7** `54c57a798`.
   - Register the F7 guard in `package.json` and in `scripts/guard-chain-shards.ts` (each step once; `test:guard-chain-shards` must pass).
   - Write a NEW migration, `supabase/migrations/m1610-the-brokerage-ai-quota-view-reads-the-ai-ledger.sql`, only as a file:
     - recreate `v_brokerage_ai_quota` so it reads the AI cost ledger (`ai_tool_usage`), de-duplicated by `request_id` (a row with a null request_id counts once by its own id), instead of `usage_counters`;
     - keep every column name and type it exposes today, because `v_platform_margin` depends on it. Read the current definition from the latest migration that creates it, and say which one;
     - use `CREATE OR REPLACE VIEW` with the same column list; if that isn't possible, drop and recreate both views in one transaction;
     - its header must hold the exact BEFORE/AFTER readback SQL.
3. **LP1** `5affe9ef3`: m1602. LP1 OWNS the STOP files: `opt-out-utils.ts`, `opt-out-writer.ts`, `check-suppression.ts`, `inbound-record.ts`, `inbound-optout/route.ts`.
4. **LP2** `0c9a09152`: its migration `m1604-an-acceptance-receipt-names-the-signed-in-person.sql` collides with F6's m1604. Rename it to **m1605**, and update every reference to it, including guards and docs.
5. **ADS** `31f6f4100`: the f5-guard relabel above. ADS and NAT both touch `lib/compliance-rules/fair-housing-patterns.ts` (take the union; ruling: only HARD rows refuse).
6. **LVL** `5bba44902`: `lib/ads/ad-manager.ts` (or wherever) is shared with ADS, so take the union. Payer rules: OI-W160-3 and OI-W160-12.
7. **NAT** `b27cf4300`: m1606. NAT owns the law-rule scopes and the healing runner; LP1 owns the calling rows in `law-rule-registry.ts`.
8. **LVC** `b311fdffc`: m1607 and m1608.
   - `lib/branding/logo-readable.ts`: take NAT's version, keeping the signature `(logo, brokerageId)`.
   - STOP: LP1's files win. Merge `app/api/providers/inbound/route.ts` numberKeyedStop by hand. A WhatsApp or RCS STOP records reason `sms_stop` (ruling OI-W160-10). The source label may name the channel; if LP1's `STOP_REQUEST_SOURCES` (`active-representation.ts`) needs whatsapp/rcs entries for that, add them.
   - Switch `lib/voice/sms-inbound.ts` (around :55) to `sms_stop`.
   - In `lib/social/coordinated-posting.ts` (shared with NAT and PUB), take the union.
9. **PUB** `b259172cd`:
   - **Seats**: delete PUB's own posting-account block in `app/api/cron/publish-social-posts/route.ts` (about :451-479; find it by what it does). The cron then uses LVC's `postingAccountVerdict` (`lib/social/coordinated-posting.ts`). Leave a tombstone naming the survivor at file:line.
   - Replace PUB's inline 15-minute defer (about route.ts:228-229) with LVC's `holdScheduledPost`.
   - In the fan-out, keep PUB's channels array, and push LVC's held entries into it.
   - Switch LVC's inline media-kind order (lvc `coordinated-posting.ts` ~:362) to PUB's `lib/social/media-kind.ts`. Leave a tombstone.
   - **Logo at publish**: the publish cron must call NAT's `runComplianceGate` (`lib/kernel/marketing/real-estate-compliance-gate.ts`), passing `platforms`, `mediaUrls`, `teamId` and `pieceAgentUserId`, so a visual post with no readable team or brokerage logo is HELD with the gate's reason. Never fake it.

## After all nine
- Regenerate every generated doc, then run each lane's own guard on the merged tree. These are the reviewed lines; report a regression with its output:
  - f6 121/0; f7 50/0; lp1 186/0; lp2 156/0; f5 123/0; kw 17/0; lvl 196/0; brand 87/0; law-rule-healing 124/0; os-coverage-ledger 189/0; lvc 252/0; pub 105/0; action-ledger 259/0; suppression-everywhere 36/0; `test:guard-chain-shards`.
  - Also run `migration-claim`, which should show exactly the unapplied migration files m1602–m1610; state its count.
- **Cross-lane canaries**: write them in a new `scripts/wave160-int-canary-guard.ts`, register it in the chain, and give each a failing control:
  - C1: a social-publishing image post with no logo is HELD by the real NAT gate, on BOTH paths (LVC `social-publishing.service` and the PUB publish cron);
  - C2: a team's post uses that team's logo; a sender on another team uses theirs;
  - C3: a CarouselSlide render with no readable logo is held before render (LVC route);
  - C4: a texted STOP writes `sms_stop`, then a full opt-out widens it to `explicit_opt_out`, and email is blocked only after the widening;
  - C5: a post routed to another seat's account is refused by `postingAccountVerdict` on the PUB cron path.
- Report under 400 words:
  - each commit;
  - conflicts and how each was resolved;
  - relabels;
  - guard lines;
  - the m1610 source;
  - anything you stopped on.

## STANDING RULE (owner, 2026-12-30): search before every brief
"you are not checking code before engineering. most of these features are wirtten just not wired together"
Before writing ANY builder brief or design: grep the survivors myself (functions, actions, signal/union values, quick actions,
crons, components), name each at file:line in the brief, and ask the builder to WIRE them. Builders tag every item ALREADY WIRED /
WIRED BY THIS CHANGE / BUILT (why nothing existed) / TEXT NARROWED. Sent to TZC, PA, PB, LEGAL 2026-12-30.
The loop census (docs/architecture/MANAGER-DOMAIN-LOOP-CENSUS.md) is reachability-based per domain: a file reachable through one
caller reads "loop-complete" even when a branch (e.g. ContactSignal "address_changed") is never fired. It cannot see this class.
