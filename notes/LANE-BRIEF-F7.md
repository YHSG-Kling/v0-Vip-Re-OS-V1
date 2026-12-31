# Lane F7 brief (redefined 2026-12-30)

The original F7 scope was lost in the container change. No surviving builder knows what it covered. The integrator rebuilt the scope from two sources:
- the verified-and-reported defects in `docs/operations/WAVE160-SUCCESSOR-PLAN.md` §"Findings" that no other lane owns;
- the levels evaluation, which routed "F7 gets the sender fallback".

## Setup
- **Worktree:** `/tmp/claude-0/s/693151051605/scratchpad/lanes/f7`
- **Branch:** `w160-f7` at `7bdd21065`
- **Read first:** `keep/notes/REBUILD-COMMON.md` for the working rules (locks, commit per item, `backup.sh`, never push/guard/type-check, reply format). Ignore its "rebuild" part, because this lane is new. Then read `RULINGS.md`, `AUTONOMY-LOOP-RULES.md` and CLAUDE.md.
- **Method:** verify first. For each item, read the code and prove the defect with a probe that is red at `7bdd21065`. If it is not real, write "NOT REAL" with file:line and move on. Never fix a defect you have not reproduced.

## File boundary (other lanes own these)
- **lib/ads/**:** lane ads.
- **lib/social/publisher.ts and the social connectors:** lane pub.
- **app/actions/home-value.ts:** lane f6.
- **FormWizard and the transaction screens:** lane pa. Before item 2, check `git -C ../pa diff --stat 7bdd21065`.
- **lib/compliance-rules/**:** lane nat.
- **call-compliance and tcpa-gate:** lane lp1.

## Items, in order

### 1. Email sender fallback across levels (money-adjacent, legal)
When the OS sends email for an agent, a team or a brokerage, choose the most specific VERIFIED sender: agent, then team, then brokerage, then platform.
- Never put an unverified domain in From.
- On fallback, the From name says who it is for. Reply-To goes to the person it speaks for.
- The commercial-email footer (CAN-SPAM: accurate header, postal address, opt-out) comes from the level that sent the mail.
- Survivors: find the existing email sender resolver and the per-tenant domain-auth state. Extend them; never build a second one.
- Cases:
  - agent verified;
  - only brokerage verified;
  - nothing verified;
  - a verification revoked mid-campaign;
  - a wrong-tenant sender id in the request, which is refused because the tenant comes from the session.

### 2. The CDA approval email carries the signed document
`app/actions/cda-portal.ts:2016-2025`: the emailed approved CDA has no signed-PDF attachment or link, while the portal path carries one.
- Add a short-lived signed link, or an attachment, scoped to the recipient.
- Never send a public URL.
- If the signed PDF cannot be read, the email says so and an exception is filed. It never sends without the PDF.

### 3. Cap rate default
A second investor-goal store defaults the cap rate to 6.
- Find both stores.
- Merge onto the survivor (§1 orphan doctrine), and leave a tombstone.
- There must be no invented default. Unknown reads "not set".

### 4. First-time-buyer journey forms don't save
Reproduce. Fix the save, and read the error (supabase-js resolves refusals).

### 5. Coaching writes up to 10 receipts per page view
Make it one receipt per view, idempotent on (user, item, view).

### 6. external_activity (IDX behaviour) has only a manual caller
- If a provider integration exists, schedule the sync through `lib/kernel/cron-dispatch.ts`. That means no second scheduler, an idempotent key, and fail-closed with an exception when the provider is unreachable.
- If no provider is configured, show "not connected" honestly and do nothing else.

### 7. provider_economics: cost per usable person
`acquisition-economics.ts:116` always returns `usablePersons: null`.
- Compute usable persons with the repo's existing usable-person definition (find it; do not invent one).
- Unknown stays null and labelled. It is never 0.

### 8. AI usage on one rail (MONEY: a wrong number is a wrong invoice)
Overage reads `usage_counters`, while `meter_readings` is rebuilt by delete-then-insert.
- Prove or disprove that the two can disagree.
- `ai_tool_usage` is the cost ledger, and it feeds `meter_readings.ai_tokens` and the overage projection (CLAUDE.md §5). Make overage and invoice read ONE derivation.
- Make the rebuild atomic or upsert-based, so a reader mid-rebuild never sees zero.
- Add a tie-out test: usage in equals the metered amount out, for one tenant and one period, including a duplicate event.

### 9. Maturity rows (docs, last)
- Fix the five stale maturity notes listed in the plan (§"Stale maturity notes").
- Add rows for the about 40 unrowed capabilities (§4 of the findings) to the maturity GENERATOR, never by hand-editing the generated doc.
- Each row is honest: evidence label, survivor file:line and the open gaps.

## Proof
- Evidence is SIMULATED, plus the deterministic must-pass checks for items 1, 2 and 8.
- Each item gets a case that is red at `7bdd21065` and green at head, with a positive control.
- Add your guard as `scripts/wave160-f7-guard.ts`. Report its line, but do not register it in `package.json`.

## Reply
Under 200 words: one line per item (REAL or NOT REAL, SHA, file:line), the guard lines, and the open-loop items.
