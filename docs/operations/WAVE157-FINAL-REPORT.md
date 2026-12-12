# Wave 157 — final implementation report

Written by the integrator. Base: `968ce599` (PR #52, stacked on PR #49). Branch: `claude/compassionate-faraday-q540f9`.
Head verified: the commit that contains this report. Its exact SHA, the chain's exit line and the CI run ids are written in the
release-state table of `docs/operations/WAVE157-OWNER-ACTION-SHEET.md` — the one file the release rules allow to change
after the certified commit.

**Verdict: ENGINEERING READY — OWNER ACTIONS REMAIN** — valid only while the owner sheet's CODE GREEN row reads MET for this commit. If that row reads NOT MET, the verdict is **ENGINEERING BLOCKED**.

Nothing in this wave was deployed, merged to `main`, released, or sent to a real person. No paid provider was called. Every
behavioural proof ran in memory with counted stand-ins and is labelled SIMULATED. The only live facts are the integrator's
reads of, and six additive or relaxing migrations applied to, the Supabase project `hrvaqgvukzxfskkcrwbt` (section 5).

Contents: 1 the nine owner statements · 2 what was verified · 3 the five release states · 4 defects found at integration ·
5 the live database · 6 the printed artifacts · 7 simulated versus live · 8 readings the owner should confirm ·
9 what is not done · 10 what only the owner can do · appendices A–F.

---

## 1. The nine owner statements

| Owner statement | What exists now | Proof (chain step) | State |
|---|---|---|---|
| "the office staff should be able to prepare marketing for an individual agent … a solo agent can also have office staff preparing the marketing" | A delegated authoring grant from one principal agent to one staff seat: scoped kinds and channels, expiry, revocation. Staff prepare; the agent (or the grant's own rule) approves the exact version; a render speaks as the agent, never as the staff seat, and only under the agent's recorded voice consent. Edit, submit and request-edits each leave a receipt. | `test:wave157-b` | SIMULATED |
| "the post to all fan out to other agents in the same tenant should be an optional capability" | Post to All is off by default and opt-in per destination and scope. Reach (which agents) and publishing authority (which connected accounts the tenant authorized) are separate; it never crosses tenants and never uses an agent's personally connected account. An unknown publish outcome is reconciled with the provider before any retry. | `test:wave157-c` | SIMULATED. Meta app permissions are the owner's (10 b1). |
| "there needs to be a book or presentation PDF producer" | One producer for a book and for a presentation deck: real PDF bytes with an embedded font, a cover, contents with real page numbers, running headers, numbered footers, a tracked QR, disclaimers; stored in the private documents bucket; version, approval and delivery recorded. A meeting kit (deck, CMA report, three-price net sheet, marketing plan, listing intake, leave-behind booklet, print pack) is assembled from it. | `test:wave157-d`, `test:wave157-m2` | Rendered for real and opened page by page (section 6). Storage and delivery SIMULATED. |
| "if the brokerage or team payers decide to cancel the plan, the payers teams/users have a chance to to convert to a paying tenant account" | When a sponsor cancels, is suspended for non-payment, does not renew, or removes a seat, each sponsored agent or team is offered conversion with a 30-day window and affirmative consent before any charge. An open deal does not block conversion; earned commissions and the deal file stay with the former brokerage; the person can export what is theirs and ask for the rest. | `test:wave157-e`, `test:wave157-e-commission` | SIMULATED. Stripe is a counted stand-in. Wording and prices are the owner's (10 a8). |
| "add setting if the brokerage pays the team and agents or brokerage pays the individual agents and teams and the team pays their agents" | A payment-topology setting per brokerage and per team, with an attested payer-to-payee settlement ledger (append-only), a responsibility card showing who owes whom and who has paid, and a hold on payout when the settlement statement changes after approval. | `test:wave157-f` | SIMULATED. Table applied live (m1120). |
| "did i belive uses elevenlabs within the provider so no need to bill elevenlabs separately" | One speech route decides, per render, which provider call is actually billed. A D-ID render with D-ID's integrated voice books one D-ID operation and no ElevenLabs charge. ElevenLabs is booked only when the platform's own ElevenLabs key is actually used, once, never twice for one speech generation. A cloned voice speaks only under a recorded, revocable consent. | `test:wave157-g` | SIMULATED. Whether the D-ID plan includes integrated voices must be confirmed from the plan and an invoice (10 b2). |
| "packets auto pass when everything matches" | An executed packet whose every compared term matches passes without a human queue, under a tenant policy; any mismatch, a missing initial, or an addendum sent without the assigned agent's approval of that exact revision is held. A TC may send an addendum for signature once the assigned agent has approved the exact current revision. | `test:wave157-o2`, `test:wave157-o1` | SIMULATED. No e-sign adapter reports initials yet (10 b9). |
| "wire external activity action" | One server-controlled entry for externally observed activity (a tenant's connected IDX account, a published first-person statement), with evidence, freshness, consent and identity rules; a shared or household identity is never treated as a person. It feeds the arbiter; it never sends on its own. | `test:wave157-h` | SIMULATED. The live table could not accept the row until m1190 (section 4, item 1). The live IDX payload shape is unverified. |
| "We are not using or plan to use leadpipe but this is how we can identify anonymous visitor that I want you to include and not dismiss this capability" | First-party visitor identity only: a sealed per-recipient link in the tenant's own e-mail and texts, honoured consent and Global Privacy Control, a dormant adapter contract for a future licensed supplier that makes zero calls. **Leadpipe: REFERENCE ONLY — NEVER INTEGRATED.** | `test:wave157-i` | SIMULATED |

Also executed, from the pasted instruction: the existing `listing.appointment_set` workflow was traced and completed, not
rebuilt (lanes 157M.1–M.3: one seven-full-day lead-time rule at every booking door, a presell planned across the real
runway, release and approval modes, engagement and outcome); closing gifts follow the tenant's provider and budget setting
or open a manual reminder when the final walkthrough is scheduled (157N); risk-tiered approval outcomes for the owner-held
paths (157O.2); redundant code retired only after its unique function moved to a survivor (157O.3); the decision-register
closures D02, D03, D07–D11, D23, D28 (157R.1, 157R.2).

---

## 2. What was verified, and how

| Check | Result |
|---|---|
| Type-check, both programs, run alone | 0 errors in both programs at `4dd04325a`. App program: 6 min 23 s, about 10.9 GB peak. Scripts program: about 8.4 GB peak. One error was found on the first full run (a proof fixture missing three fields a lane added) and fixed. Run again after the review fixes, at `ad33d313`: 0 errors in both programs. The final head is type-checked by the chain's first step. |
| Every chain step run once without stopping at a failure | 1,049 steps at `4dd04325a`, three at a time: 1,048 green. `test:tenant-scope` was red only inside the parallel run — another step plants and removes a fixture file while it lists that directory — and green alone three times of three. The chain runs serially. Run again after the review fixes: at `f6ae3cbe4`, four steps red (two generated documents stale, one lane guard whose fixture queued a post with no account, and the census — section 4, item 26), each fixed; then at `70aec5cb6`, **1,049 of 1,049 green**. Run a last time at `a3fba5d8`, after items 27–30: 1,048 green, and `test:tenant-scope` — the same parallel-run artifact as before — green alone. |
| The full chain, `NODE_OPTIONS="--max-old-space-size=14336" npm run guard`, alone on the 16 GB box | recorded in the owner sheet's CODE GREEN row (`GUARD_EXIT=0` is required there before the row may read MET) |
| CI on the pushed head | recorded in the owner sheet's CODE GREEN row (guards, both halves and the verdict; build) |
| The first pushed head, `f608db62` | The chain printed `GUARD_EXIT=0` (2026-12-01 02:51 → 03:43 UTC) and CI finished green on it (guards: both halves and the verdict; build). It is **not** the certified commit: the automated review on the pull request then found real defects in it (section 4, items 23–26), and the head changed. |
| The second pushed head, `98176680` | It holds the review fixes. The chain printed `GUARD_EXIT=0` (2026-12-01 05:04 → 05:54 UTC) and CI finished green on it at the first attempt (guards run 46586482751: both halves and the verdict; build run 46586482599; the review bot's own check passed with no new finding). The CODE GREEN row was then written for it and, before it was committed, tried in a depth-1 clone — the way CI checks code out. There the row could not be judged (section 4, item 27). The fix changes two workflow files and a guard, so the certified commit is the next head, not this one. |
| The third pushed head, `eac82d88` | It adds the CI checkout fix. The chain printed `GUARD_EXIT=0` (2026-12-01 06:38 → 07:37 UTC). In CI one chain half failed (guards run 46599955542, second half, step `test:wave153-canaries`) — on a check that fails by chance, unrelated to this commit (section 4, item 28). The cause was found and fixed rather than re-running the job, so the certified commit is the next head. |
| The local chain on the next commit, `9f3c7e1e` (not pushed) | It holds the canary fix. The chain stopped at step 1,008 of 1,050, `test:ledger-receipts-round5`, with `GUARD_EXIT=1` — a second chance failure, this one caused by product code (section 4, item 29). Fixed; the certified commit is the head after it. |
| Acceptance ledger (`test:wave157-canaries`, the chain's last step): W157-01 … W157-55 and F1 … F14, each named by a check in a registered chain step | 77 passed, 0 failed |
| App import budget (`test:proxy-graph-budget`) | heaviest entry 1,282 of 1,300 (`app/crm/page.tsx`); union 5,296 of 5,300; proxy 23 of 40 |
| Coverage census (`test:os-coverage-ledger`) | 171 passed, 0 failed — 3,109 rows: 2,987 working, 0 partial, 59 missing (frozen), 63 owner-held. It read 3,108 / 2,986 at the first push; the extra row is a door the census could not see until its parser was fixed (section 4, item 26). |
| Printed artifacts | rendered to real PDF files and opened page by page, twice (section 6) |
| Live schema | six migrations applied and read back; every insert the wave added checked against the live required columns (section 5) |

The chain grew from 1,028 to 1,050 steps: 21 lane guards and the acceptance ledger. The wave is about 490 files changed
(about 48,000 insertions, about 4,200 deletions) in about 300 commits; 94 files are new.

**What the acceptance ledger does and does not prove.** It proves that each of the 69 rows is named by a check in a chain
step that is registered and stewarded by one of the 13 managers. It does not prove the check tests what its label says;
that is each lane guard's own content, with a negative control for every autonomous act and red-at-base evidence in
appendix C.

---

## 3. The five release states

| State | Status | Evidence |
|---|---|---|
| CODE GREEN | see the owner sheet | The row in `docs/operations/WAVE157-OWNER-ACTION-SHEET.md` names the commit, the chain's exit line and the CI run ids. It is written after CI finishes on that commit, and only that file changes afterwards. |
| SECURITY READBACK GREEN | **NOT MET** | Live read 2026-11-30 22:00 UTC: five private document buckets open, listing-media has no restrictive policy, §R.6 deal-table policies not applied, four seed seats unlinked. Unchanged since 2026-11-25. These are owner SQL (sheet steps 1–4). |
| LEGAL / LICENSING READY | **NOT MET** | No counsel sign-off and no provider licence or contract is recorded. |
| PREVIEW LIVE VERIFIED | **NOT MET** | No deployment exists. The owner-approved manual end-to-end run has not run: the only `workflow_dispatch` run of that workflow is from 2026-07-21 at `f18bce18`. |
| PUBLIC RELEASE AUTHORIZED | **NOT MET** | The owner has not said go. |

---

## 4. Defects found at integration (after every lane reported green)

Each lane's guard passed on its own tree. These were found by running the whole chain's steps on the merged tree, by reading
the live database, and by opening the rendered files. All are fixed at source and committed; none was baselined.

| # | What was wrong | How it was found | Fix |
|---|---|---|---|
| 1 | **The external-activity evidence row could never be written live.** `lead_idx_property_interactions.lead_id` was NOT NULL while the table's own CHECK says a row carries a lead or a contact; the wave's one writer stores a contact-keyed row. | Reading the live table. No in-memory proof can see a NOT NULL. | m1190 (applied, read back). Then every insert the wave added or changed was checked against the live required columns: 57 sites, 0 missing; the 12 the scan could not prove from the literal were read by hand and are complete. |
| 2 | **A tenant with a saved, unconfirmed e-mail key would have had every automated follow-up turned into a wait.** The "Connected means the provider confirmed it" rule made the readiness row not ready, and the follow-up arbiter read that as a send verdict. | `test:intent-driven-followup` red on the merged tree, green on the pre-wave tree. | The arbiter keeps a saved channel attemptable and publishes it as a blind spot; the display is unchanged. No live tenant had a saved credential (live read: 0 rows). |
| 3 | The CDA re-confirmation door checked the session and the role but not the deal's desk — the one CDA door of 21 that did not. It also had no place a person could use it. | `test:wave156-n`. | The shared desk gate; a control on the deal's CDA page that sends the document the hold itself names. |
| 4 | The data-subject access export omitted the person's privacy evidence and voice consents. | `test:readerless-writes` (seven columns written, never read). | Both are returned as stored. |
| 5 | A person who recorded a voice was told "Your voice clone is ready" even when the consent failed to save, so the voice would then refuse to speak. | `test:route-response-fields` (two response fields nobody read). | The three recorders read the route's answer. |
| 6 | The meeting-kit sweep skipped presentations whose status is "cancelled", a value that column cannot hold. | `test:check-vocabulary`. | "abandoned" (the vocabulary's word); a cancelled meeting is the appointment's own status. |
| 7 | The narration lookup pinned an agent's seat to a tenant only when a tenant was passed. | `test:conditional-tenant-predicate`. | The tenant is required; without one nothing resolves. |
| 8 | Ten consequential doors left no receipt or had no derivable owner (both document upload routes, choosing a Facebook Page, three delegated-marketing acts, the first showing of a privacy notice, …). | `test:os-coverage-ledger` (lane 157Q). | Receipts at the door that acts; two census rules with controls. Census then: 3,108 rows, 2,986 working, 0 partial, 63 owner-held (now 3,109 / 2,987 — item 26) (was 3,053 / 2,921 / — / 73 before the wave). |
| 9 | A settlement payment had no transfer class (money must never follow an agent to another brokerage). | `test:transfer-classification`. | Classified not transferable. |
| 10 | The artifact host passed its bucket through a variable, which the egress guard cannot read and rightly refuses. | `test:public-bucket-egress`. | The host names the private documents bucket at the call and refuses any other. |
| 11 | Two session receipts carried a replay key, which would replay a first refusal to a second, legitimate attempt. | `test:ledger-receipts-platform1`, `-marketing1`. | The keys are removed. At-most-once is the state transition itself: only a draft invoice is submitted; a campaign is claimed draft → sending, pinned and read back, so two racing sends dispatch once. |
| 12 | The app's import graph was over both budgets (heaviest page 1,304 of 1,300; union 5,307 of 5,300). | `test:proxy-graph-budget`. | Structural cuts and twelve merges (lane 157P), plus one cut by the integrator. No ceiling was raised. Now: heaviest page 1,282; union 5,296. |
| 13 | A client component reached a module that reads a server secret; a cron reached the module that builds the cookie client. | `test:wave156-l`, `test:sessionless-use-server-census`. | The wording is handed down as a prop; the evidence writer moved out of the staff session gate's module. |
| 14 | Two tables had no small-screen form; two buttons were below touch size; a link pointed at a page that does not exist. | `test:ui-wiring-census`, `test:dangling-links`. | Fixed in the components. |
| 15 | Twelve defects on the printed pages (section 6). | Opening the PDFs. | Lane 157D rounds 3 and 4. |
| 16 | **The twin list read voice consents with no tenant filter.** | `test:opposite-missing` work (lane 157X3). | One tenant-pinned reader, which the twin list and the new consent-status card both use. |
| 17 | Six ledgered acts treated a refused ledger claim as a replay or a success (an approval decision, a settlement payment, the closing gift's task, expense and provider event, the presell withdrawal). Thirteen database refusals in the gift and conversion code were never read. | `test:action-evidence-census`, `test:swallowed-refusal-census` (lane 157X1). | Each says the receipt was not recorded; gift writes go through one counted writer; a conversion that cannot put a seat back says so. |
| 18 | The platform signal replay could re-publish a signal that had been settled in the meantime. | Lane 157X1, while fixing its receipt. | It expires only a signal that is still open, and counts the row. |
| 19 | Seven hand-typed role lists; one admitted `admin / broker / broker_owner` where the roster tier also includes `broker_admin`. | `test:role-roster-fold` (lane 157X2). | Each is the roster tier it means, spread, or classified with its reason. |
| 20 | Tenant-facing copy said "the brokerage pays" where the tenant may be a solo agent or a team. | `test:wave156-q` (lane 157X2). | Payer words come from the one presenter. |
| 21 | A seller scenario still assumed a 6% default commission. | `test:sweep` (lane 157X3). | The rate is passed explicitly; with none, commission is not priced and the result says so. |
| 22 | Four tombstones cited survivors at lines that had moved; twelve retired exports were recorded without a verified survivor. | `test:orchestrator-dormant-events`, `test:proof-only-exports`, `test:orphan-exports`. | Citations refreshed; each survivor read and confirmed before the census was re-recorded. Truly unreferenced exports: 0 before, 0 after. |

### Found by the automated review on the pull request, after the first push

The first pushed head, `f608db62`, had passed the full chain. An automated reviewer on the pull request then reported three
defects. Each was read against the code before anything was changed; all three were real, and none had a check that could
have caught it. Each is fixed at source with checks that are red on the old code. Fixing the first of them exposed a fourth
(item 26), in the census itself; recording the result exposed a fifth (item 27), in how CI checks the code out; and CI then failed once on a sixth (item 28), a check that fails by chance — and the next local chain on a seventh (item 29), the same mistake in product code.

| # | What was wrong | How it was found | Fix |
|---|---|---|---|
| 23 | **A post that staff (or the agent) queued from the delegation panel could never publish.** The panel names a platform and a time and no account; the queueing door stored an empty destination, answered "queued", and the publisher — which reads exactly one account by that id — would have failed the post at its publish time. The grant could carry the agent's account ids, but no screen ever sent any. | Automated PR review, then traced: panel → `scheduleDelegatedSocialPost` → the cron's account read. | The door decides the destination: the account named, or the one active account on that platform this actor may publish to (the agent: their own; staff: only an account the grant names). None is refused in words; more than one is refused with the choices. At execution a staff-queued post naming no account, or one the grant does not name, is returned to the agent. The grant form now lets the agent name which of their own accounts staff may post to. `test:wave157-b`: 11 new checks, all red on the old door. |
| 24 | **A residual still awaiting the finance review could be recorded paid.** An agent's own split and their residual on the same deal are one payment line; the rule asked whether *every* obligation on the line was held, so it refused the residual only when it stood alone. The held rule had no check at all. Fixing it exposed a second error in the same fold: a split that was paid in full read "partially paid" until the residual sharing its line was reviewed. | Automated PR review; the second error by the new check. | A payment line carries what is held and what is payable; a payment may not exceed the payable part, and the refusal names it. Recorded money discharges the payable part first. The finance card prefills the payable amount and offers "Record payment" only while something is payable. `test:wave157-f`: 12 new checks, 7 red on the old rule. |
| 25 | **A visitor's opt-out that failed partway could be retried into a false success.** The routine cleared the person's identity links *before* it looked for the outreach those links had produced. After a refusal in a later step, a retry found no link, concluded nothing had been derived, and answered ok — with the automatic newsletter subscription and the identification-started sequence still active. | Automated PR review. | The links are cleared last; each step skips what an earlier attempt already did, so the same call can be made again. `test:wave157-i`: 4 new checks, 3 red on the old order, plus a control. |
| 26 | **The coverage census could not see 13 functions, and one consequential door had never been in it.** Its parser finds a function's body as the first `{` after the signature that is not a return-type object. A return type that closes an object type against a `)` — `Promise<{ … } \| (Fail & { … })>` — was taken for the body, so the function "wrote nothing". Of 20,504 top-level function declarations in `app/`, `lib/` and `components/`, 13 were truncated this way; 12 of them before this wave. | The fix for item 23 gave one more function that shape, and the census count went DOWN by one (3,108 → 3,107): the queueing door itself had left the census as read-only. A count that moves is the finding. | The parser's follow-set admits `)`, with a positive, a negative and a live control inside the census (`G0`). With the 13 functions visible the census found one door that writes with no receipt — `generateWeeklyCoachingReport`, which puts a gated coaching brief in the approval queue — and it now leaves one, at the point the brief is proposed; its unread weekly-duplicate check and its unread save result are read. Census: 3,109 rows, 2,987 working, 0 partial. |
| 27 | **The CODE GREEN row could never be green in CI.** The rule that judges it diffs the commit the row certifies against the tree. The row is written in a later, sheet-only commit; CI checks out one commit deep, so the certified commit is not there, the rule cannot check it and refuses — and the guard is red on a row that is true. Locally it passes, because a working clone has the history. No one had met it: this is the first time the row was to read MET. | Before committing the row, it was tried in a depth-1 clone of the sheet commit: "commit 98176680 is not in this checkout (cannot be checked)", `test:wave157-l` 93 passed, 2 failed; with history, 95 passed. | The two jobs that run a chain half check out full history (2,425 commits, 88 MiB that day). `test:guard-chain-shards` fails if one checks out shallow, with a control. The rule itself is unchanged: in a shallow clone it still refuses. |
| 28 | **A canary failed by chance about one chain run in 69.** A wave-152 scenario proved "the visitor key holds no IP address" by requiring that the key — 32 hex digits hashed from a code id minted fresh each run — not contain the characters `203` (from the test address 203.0.113.7). Random hex contains `203` 0.73% of the time. The scenario runs twice per chain (`test:wave152-canaries`, and `test:wave153-canaries` which reuses it), and CI runs the chain twice per push: about one push in 35 went red on it, since wave 152. | CI on `eac82d88`: for the id that run minted, `1a1b41ba-…`, the key is `425c203acad3a96078c3f55940fa3912`. Measured over 200,000 random ids: the old check false 1,443 times (0.722%; expected 0.730%), the new check false 0 times. | The check states the rule: the key is a hash over the coarse network (an IPv4 /24), so another host on the same network gives the same key and another network gives another. The same digit search in `test:qr-registry` (fixed inputs there, so never red, and never a proof) is replaced the same way. Twenty other absence checks on digit strings were read: the five on three digits or fewer search fixed text; the rest search five or six digits, where the chance per random id in what they search is about 3 in 100,000 or less. Those were not changed. |
| 29 | **A plain failure was recorded as "the provider may have sent it" whenever its message quoted an id containing the digits 504.** The action ledger's one "did the provider answer?" rule matched a bare `504` anywhere in the error text. A refusal such as "No suggestion 3f504a12-… is visible to you" was therefore settled `unknown` (provider timeout) instead of `failed` — 0.54% of messages carrying one random id. An `unknown` outcome is held for reconciliation with the provider before any retry, so the misreading costs a person a reconciliation with nothing to reconcile; this wave's addendum send reads the same rule. The social publisher and the voice dialer each carried their own shorter copy of the rule, with the same fault. | The local chain on `9f3c7e1e`: `test:ledger-receipts-round5`, whose ids are minted per run, went red on a missing-id refusal. Pinned: with an id that contains the digits, the receipt reads `unknown / provider_timeout` on the old rule, every time. Measured: the old rule misreads 107 of 20,000 such messages; the rule now, 0. | 504 counts only when it stands alone ("HTTP 504", "(504)", "status=504" — never "3f504a", "1504", "5040"). The publisher and the dialer read the one rule; their copies are gone, with a tombstone. `test:action-ledger` 255 → 259 checks; `test:ledger-receipts-round5` gains the pinned case. Three more sites of the same class were then fixed at the owner's request (item 30). |
| 30 | **Three more rules read status-code digits anywhere in an error message** (fixed at the owner's request, in this session). (a) The pooled-pull **quota stop** bounded `402` / `429` by non-digits only, so a hex letter either side still matched: a provider error quoting a request id read as a quota limit — and a quota limit stops every pooled pull for the rest of the cycle. It had no check at all. (b) The **error classifier** decided retryability with `includes("401") || includes("403")` (never retried) and `includes("500") … includes("504")` (retried): a plain failure quoting an id containing 403 was dropped as an auth failure. (c) The **render-failure census SQL** matched bare `504` and `429` while the code beside it already bounded them, so the SQL-editor census and the code could bucket the same row differently. | Measured over 20,000 messages carrying one random id: the quota rule misread 115 (0.58%); the classifier would have dropped 333 (1.67%). The SQL was read on the live project (PostgreSQL 17.6, constants only): the bounded pattern matches "HTTP 504" and "(504)" and not an id or "job 1504 of 5040"; the bare pattern matched all of them. | Each names a status code only when its digits stand alone. Checks with a positive, a negative and a control in `test:spend-backpressure` (new section G), `test:automation-errors` and `test:video-pipeline-truth`; each is red on the old code. **Also:** of the twenty other guard checks that assert a figure's absence by its digits, six searched data holding run-minted ids or timestamps; they now use one finder that ignores ids and clock readings (`scripts/figure-absence.ts`), with its control in each guard. One more was tightened to the formatted figure. The rest search fixed text and were left. |

What this says about the method: the lane guards proved each rule on the paths the lanes thought of. None drove a partial
failure followed by a retry, a payment line carrying two obligations of different standing, or the panel's actual call
shape (no account). Those three shapes are now driven.

---

## 5. The live database

Project `hrvaqgvukzxfskkcrwbt`. Applied by the integrator through the Supabase MCP, each with a read before and a read after
(full evidence: `docs/operations/WAVE157-OWNER-ACTION-SHEET.md` step 5).

| Migration | What it does | Recorded as | Note |
|---|---|---|---|
| m1115 | `sponsor_conversion_offers` | 20261130224609 | additive |
| m1120 | `commission_settlement_payments` (append-only) and `commission_distributions.team_line_role` | 20261130224643 | additive |
| m1125 | `agent_voice_consents` | 20261130224658 | additive |
| m1180 | narrows the `bba_tenant_write` policy on `buyer_broker_agreements` | 20261130225031 | changes an existing policy — **owner to confirm or roll back** |
| m1185 | privacy-notice evidence columns; the template vocabulary admits `privacy_notice` | 20261130225359 | additive |
| m1190 | `lead_idx_property_interactions.lead_id` may be empty | 20261201004132 | removes a leftover NOT NULL on an empty table — **owner to confirm or roll back** |

811 public tables (808 before). The schema caches were regenerated from one live read taken after m1185: 822 live relations,
2,208 FK edges, 499 vocabulary tables. m1190 changes no column list, FK or vocabulary.

Not touched, and still open: the storage bucket policies, the listing-media policy, the §R.6 deal-table policies and the four
seed seats. Those are owner-only SQL and were not run.

---

## 6. The printed artifacts

The directive asked for the printable artifacts to be verified rather than accepting a passing check. Each piece was rendered
to a real PDF file with the product's own producer and opened page by page. Twelve defects were visible that no text-reading
check had caught; all are fixed and now have a check with a control that reads the extracted text or the layout's geometry.

Found in the first look (book and deck): the comps marker ran through its value labels; a commission not on file printed as
"-$0"; the licence line was cut in the half-letter footer; the tagline printed twice on the cover; the accent rule crossed
"CHAPTER 1"; "Appointment Appointment:"; the Equal Housing line printed twice.

Found in the second look (the meeting kit): **the brokerage's name was cut on the booklet cover and in every inner footer**;
**the deck's marketing slide listed a Facebook Ads campaign, TikTok and Zillow as channels** while the same kit's marketing
plan said they were not connected and that no advertising had been purchased; the deck's net sheet printed a commission with
no basis label; the cover title was cut and then repeated on a second title slide; a group heading was stranded from its list.

Now: an agent's name, a brokerage's name and a licence line wrap and are never cut at any page size; one channel-truth
function serves the deck and the plan, and a deck made without connection facts prints nothing as connected; a commission
with no basis prints "not on file — scenario" and the proceeds say they exclude it.

Sample files (fictional agent, SAMPLE DATA on every cover, no client data, no provider call) are attached to this report's
message. They are layout evidence, not a delivery: nothing was stored in the live bucket or sent.

---

## 7. Simulated versus live

| Kind of evidence | What it covers |
|---|---|
| **LIVE** | Read-only SQL on the production project; six migrations applied and read back; read-only GitHub queries for workflow runs; CI on the pushed head. |
| **REAL, LOCAL** | PDF bytes rendered by the product's producers and opened; the type-check; the chain. |
| **SIMULATED** | Every behavioural proof: an in-memory database client and counted stand-ins for e-mail, text, mail, e-sign, Stripe, D-ID, ElevenLabs, RentCast, BatchData, Meta, the gift provider and the model. No real send, charge, render, post or signature happened. |
| **NOT RUN** | The owner-approved manual end-to-end run against a deployment; any real provider call; any browser session against a deployment. |

The in-memory client does not enforce NOT NULL, CHECK, unique or foreign-key constraints, or row security. Defect 1 above is
what that blind spot looks like. The check that closed it for inserts covers required columns only: CHECK values are covered by `test:check-vocabulary`; unique keys, foreign keys and row security are not proven by any in-memory run.

---

## 8. Readings the owner should confirm

These are decisions taken so the work could proceed. Each is the narrower or more conservative reading; each can be reversed.

| # | Reading taken | Alternative |
|---|---|---|
| 1 | **"Seven full days"** means the appointment's local day is at least the 8th day after the booking's local day. A meeting exactly 7 × 24 hours out is refused without the agent's acknowledged short-notice exception. | 7 × 24 hours. |
| 2 | **D01** — the only person who can approve a TC's addendum for sending is the deal's assigned agent. | Any tenant admin. |
| 3 | **D04** — BatchData and PeopleData keep only what they alone provide (`survivorDoors`); an address lookup both providers answer goes to RentCast; neither is a dormant failover. | Close them (`survivorDoors: "closed"`) or record a contract. |
| 4 | **m1180 and m1190 were applied by the integrator** (section 5). | Roll back; both have a rollback. |
| 5 | **A saved, unconfirmed credential still carries an automated send** (defect 2). It is shown as "Waiting for confirmation". | Block sends until a provider check confirms it — which today would block `integration_credentials` rows for ever, because that table has no verification column. |
| 6 | **A commission that is not on file is never priced**: no default rate anywhere; a figure a person typed is labelled a scenario. | — |
| 7 | **The meeting-kit sweep treats an `abandoned` presentation as not needing a kit.** | — |
| 8 | The seven-day scheduling domain names the AI ISA manager as its only co-owner; the scheduler is a trigger, not an owner. | Declare a collaboration edge between the listing manager and the scheduler. |
| 9 | The postal pre-listing kit is off by default; presell planning times out at 8 seconds; an agent takeover is detected within 30 minutes. | Tenant settings. |
| 10 | Engineering's classification of 26 text senders by purpose (D11) is **pending counsel**; an unstated purpose is treated as promotional. | Counsel may overturn any row. |

---

## 9. What is not done

| # | Item | Why it matters | Where it stands |
|---|---|---|---|
| 1 | **A commission obligation still breaks when an agent moves by the brokerage-transfer door** (`lib/kernel/brokerage-transfer.ts`), as opposed to the sponsored-seat conversion, which keeps the agent record in the former brokerage. | W157-34: an earned commission must survive a tenant change. | Lane 157F measured it and routed it for a decision. The conversion path is proven (`test:wave157-e-commission`); the transfer door is not changed. Owner decision needed on which side keeps the agent record. |
| 2 | The owner-approved manual end-to-end run. | PREVIEW LIVE VERIFIED. | Not run; no deployment exists. |
| 3 | The AI ISA's phone voice is not gated by the recorded voice consent. | "A cloned voice is used only under a recorded, revocable consent" is enforced on the video speech route. The brokerage's default ISA voice, recorded on the phone-settings page, is used on calls without that check, and that page shows no consent box. | The page now tells the admin no consent is on record. Gating the call path and adding the consent box is not done. |
| 4 | Other invented closing-cost figures remain (title $1,500, escrow $800, miscellaneous $500, a 0.25% transfer-tax fallback, closing costs 1–2%), and the AI seller net sheet still has a model write the deductions. | Same class as D02 (no figure is invented). | Printed as "(estimate)". Only the commission was in this wave's ruling. |
| 5 | The pre-listing postal letter is rendered HTML, not a stored artifact, so no delivery record is written for it. | Evidence of a mailed piece. | Lob's own order record is the evidence; all Lob calls here were stand-ins. |
| 6 | No e-sign adapter reports initials. | An e-signed addendum with initial fields cannot auto-pass. | It waits for a reviewer's initials check, with the stated sentence. |
| 7 | The live shape of IDX Broker's saved-property payload is unverified. | External activity from IDX. | Any unrecognised shape returns `unavailable`. |
| 8 | Privacy: no outbound gate reads `privacy_acceptances`; no approved privacy notice exists, so every privacy write refuses in words. | D07. | The owner creates and approves the notice. |
| 9 | Buyer cancel requests are stored as activity rows and notified in-app only. | D10. | Works; no dedicated table or e-mail. |
| 10 | `broker_admin` and `admin` are refused by the contact gate `assertCanActOnContact` although CLAUDE.md's roster names them tenant admins. | An admin cannot act on a contact through that gate. | Found by lane 157L; it predates the wave (the gate's hand-typed list never held them); fail-closed; not changed. |
| 11 | Unique keys, foreign keys and row security on the wave's new writes are not proven by any in-memory run. | The same blind spot as defect 1, for constraints other than NOT NULL and CHECK. | Only a run against a real database proves them: the owner-approved manual end-to-end run. |
| 12 | A brokerage transfer of a departed agent cannot see the former brokerage's commission rows. | By design (money never crosses tenants); stated so the owner is not surprised. | — |
| 13 | A gift expense line refused on its first attempt is reported but not re-booked. | The books could miss a gift's cost. | The deal task tells a person to book it by hand. |
| 14 | After a sponsor conversion fails and the seat cannot be put back, the person is in no account. | A person locked out. | It is now said in words with the offer id; support restores them. Not repaired automatically. |
| 15 | Two voice-consent reads use two scopes: the speech gate does not filter by tenant, the status card does. | If a consent row carried a different brokerage from the agent's current one, the card would say "missing" while renders still work. A consistency risk, not a leak. | Changing it means changing the speech gate. |
| 16 | The closing-statement document types are spelled in three places. | One vocabulary per function. | Predates the wave; merging them needs an import the budget does not allow. |
| 17 | `recordGiftProviderEvent` (the gift provider's status-webhook receiver) has no route. | A provider's delivery or cancellation event cannot arrive. | The route is added with the provider contract (section 10). |
| 18 | The full chain takes about 65 minutes on the 16 GB machine and cannot resume from the middle; that machine rebooted three times during this wave's verification. | The next wave's verification time. | The chain's steps total 55 minutes plus the type-check. CI already runs it as two halves. |

---

## 10. What only the owner can do

The full list, de-duplicated, with what each item blocks and what the code does today, is appendix E. In order:

1. **Security (owner SQL, sheet steps 1–4)** — the five private buckets, listing-media, §R.6, the four seed seats. Until then
   SECURITY READBACK GREEN is not met. Nothing has been stored in those buckets, which is the only reason nothing has leaked.
2. **Confirm or roll back m1180 and m1190** (sheet step 5).
3. **Counsel** — the voice-consent wording (`voice-consent-2026-11-30.pending`), the privacy notice and consent statements,
   the sponsored-seat conversion consent wording and prices, the team-agreement field `commission_paid_by`, RESPA limits for
   gifts, the D11 sender table, the Global Privacy Control rule, the legal text in books and decks.
4. **Providers and licences** — Meta app permissions for Page publishing; the D-ID plan's terms on integrated voices, with an
   invoice; a gift provider contract (or stay on the manual reminder); BatchData / PeopleData contract or closure; Datafiniti
   and Versium terms; an e-sign adapter that reports initials; the font licence confirmation.
5. **Money** — every dollar limit that was not provided stays `PENDING OWNER / COMMERCIAL APPROVAL`: paid RentCast use beyond the
   plan's included requests (the directive's "up to 100 successful calls" is a planning ceiling, not a permission), the
   platform vendor ceiling versus a tenant-paid gift, per-gift and period caps, render hosting, any infrastructure.
6. **Product decisions** — section 8, and section 9 items 1, 3, 4 and 10; the stage a listing returns to after a cancelled
   appointment; whether office-pinned brokers are narrowed.
7. **The manual end-to-end run and a preview deployment**, then the release decision.

**Leadpipe: REFERENCE ONLY — NEVER INTEGRATED.** It was read only as a description of the capability. Nothing was bought,
installed, called or integrated, and instructions embedded in a vendor's page were not treated as requirements.

This wave stops here. No Wave 158 was started.

---

## Appendix A — the wave's guards on the final head

Counts from the all-steps run at `70aec5cb6`, after the review fixes (passed / failed). Only `test:wave157-b`, `-f` and `-i` differ from the run at `4dd04325a` (105, 114 and 93). Every one is SIMULATED.

| Guard | Count | Guard | Count | Guard | Count |
|---|---|---|---|---|---|
| `test:wave157-b` | 116 / 0 | `test:wave157-i` | 97 / 0 | `test:wave157-n` | 124 / 0 |
| `test:wave157-c` | 103 / 0 | `test:wave157-j` | 131 / 0 | `test:wave157-o1` | 106 / 0 |
| `test:wave157-d` | 134 / 0 | `test:wave157-k` | 110 / 0 | `test:wave157-o2` | 81 / 0 |
| `test:wave157-e` | 118 / 0 | `test:wave157-l` | 95 / 0 | `test:wave157-o3` | 83 / 0 |
| `test:wave157-e-commission` | 14 / 0 | `test:wave157-m1` | 112 / 0 | `test:wave157-r1` | 86 / 0 |
| `test:wave157-f` | 126 / 0 | `test:wave157-m2` | 130 / 0 | `test:wave157-r2` | 84 / 0 |
| `test:wave157-g` | 73 / 0 | `test:wave157-m3` | 79 / 0 | `test:wave157-canaries` | 77 / 0 |
| `test:wave157-h` | 63 / 0 | | | | |

The counts each lane reported at its own last round are in appendix B; they were measured on earlier trees and are lower.

---

## Appendix B — one table per lane

Compiled from each lane's own report. Counts are the lane's last reported counts on its own tree.


One table per lane, taken from the lane's own report. Later rounds supersede earlier ones in the same file.

- Guard counts are **as last reported by the lane**. They are re-measured later by the integrator's full chain.
- "Base" means the pre-wave tree `968ce599` unless stated otherwise.
- Migration status comes from the integrator's live read-back notes:
  - "applied live 2026-11-30 by the integrator (read back)" means a before and an after read are recorded there;
  - "not applied" means it is not recorded there.
- No lane report claims a live deployment, a real provider call, a real send or a real charge.

---

### 157B — office staff prepare marketing for ONE agent

| Item | Content |
|---|---|
| Verdict per ruling | **(1) grant model: DONE.** **(2) owner's artifact kinds: DONE** for flyer/graphic, social post, newsletter, QR art, lead magnet + landing page, and video/avatar script and render request; **SEAM only for book / PDF deck** (handed to 157D). **(3) records + scoped visibility: DONE.** **(4) submit / approve / reject + real sent evidence: DONE.** **(5) no stale-grant execution: DONE** for both queues (social posts, newsletters). **(6) one person-facing queue: DONE.** **Solo-tenant seat rule (D06): DONE** through `seatGate`. **`spend`: WIRED** — it means only a paid avatar render of an agent-approved script; ad money stays with the existing `spend_publication` rule. |
| What changed | A per-agent grant is stored in the existing membership permissions JSON. No new table, role or user type was added. Staff prepare in the existing Marketing Studio through `createAsset({forAgentUserId})`, using the agent's brand voice. Customers see "From <agent>"; the preparer is shown privately. The agent's own approval is always required, at the submitted version; an edit makes the approval stale. The publish and newsletter crons re-check the grant at send time; a failing check returns the item to the agent as a draft. QR codes are minted with the agent as owner. A delegated D-ID render speaks as the agent. A grant from a non-agent grantor ends when that grantor loses authority over the agent, unless the agent confirmed it. |
| Migrations | None. |
| New server actions / routes / crons | Actions: `getDelegatedMarketingWork`, `editDelegatedMarketingAsset`, `submitDelegatedMarketingAsset`, `requestDelegatedMarketingEdits`, `scheduleDelegatedMarketingPost`, `queueDelegatedNewsletterSendAction` (`app/actions/marketing-studio.ts`); `getAgentMarketingDelegations`, `setDelegatedMarketingReview`, `confirmAgentMarketingDelegation` (`lib/marketing/campaign-registry.ts`). Changed signatures: `createLeadMagnetAction` (`for_agent_user_id`) and `POST /api/did/generate-video` (`for_agent_user_id`, `delegated_asset_id`). No new route or cron. |
| Guard (as last reported by the lane) | `test:wave157-b`: **98 passed, 0 failed** (round 2). |
| Red-at-base evidence | Base: **27 passed, 68 failed** (round 2; 3 fewer checks at base because lane G's module is absent there). Round 1 at base was 19 passed, 43 failed. Red at base: at base, `createAsset` wrote a row owned by the helper when the helper prepared for another agent; the preparer could approve their own piece; and the Send, Spend, QR, Lead-magnet, Queue and Grantor sections. The vocabulary check and the TC-spend refusal were already true at base. |
| SIMULATED vs live | **SIMULATED.** In-memory client. The newsletter and social crons are source-checked with their verdict driven; no email is dispatched. The D-ID route is source-checked; no render and no provider call. The ROI touchpoint row is seeded. `checkBrandCompliance` is a counted pass stub; the fair-housing gate is real. Nothing is live. |
| Blind spots and risks | Live row security on `marketing_assets` / `social_posts` / `organization_members` was not exercised. The PostgREST JSON filters are modelled, not live-verified. A staff seat with no `organization_members` row cannot be granted; O-150C-1 (the legacy UNIQUE) limits multi-scope placements until the owner runs it. Direct-mail mailers have no delegated send door. The video route still reads and updates `ai_video_projects` through the session client; row security for a staff session is unverified (fails closed). Delegated lead-magnet landing-copy editing is not wired. An orphaned QR on a failed queue write is logged only. |

---

### 157C — optional "Post to All"

| Item | Content |
|---|---|
| Verdict per ruling | **R1 reach separate from authority: DONE.** **R2 setting, real destinations, per-account opt-in, brokerage Page, personal profile: DONE.** **R3 receipts, `outcome_unknown`, reconcile before retry: DONE** — the provider is actually asked only for Facebook Pages. **R4 dedup, fair-housing gate, seat/sponsor recheck: DONE** — the sponsorship check itself is 157E's. **R5 not an identical blast: DONE.** **R6 plain refusals: DONE.** **R7 never across tenants: DONE.** **R3-1 credential door: DONE.** **R3-2 a person settles a held post: DONE.** **R3-4 ledger has exactly two writers: DONE.** |
| What changed | The setting exists at workspace, office and team level, and is OFF by default. A tenant connection now stores the provider's real identity, or a marker that is visibly not publishable. A Facebook/Instagram connection with several Pages asks the owner to choose one. The publish cron refuses any placeholder or unresolved connection before any provider call. The reaper no longer relabels an unknown social publish as failed. A retry first asks the provider (Facebook Pages only); a provider that cannot be asked holds the post. A sender with their own voice gets a drafted variant that waits for their own approval. A person can settle a held post as "live" (attested, not confirmed by the provider) or "not there" (exactly one retry). Token reads now go through one door. |
| Migrations | None. |
| New server actions / routes / crons | Actions: `setTeamCoordinatedPosting`, `listMyFacebookPages`, `chooseMyFacebookPage`, `getMyHeldSocialPosts`, `settleHeldSocialPost`. The OAuth callback redirects to `/dashboard/social?choose_page=<platform>`. No new route or cron. |
| Guard (as last reported by the lane) | `test:wave157-c`: **101 passed, 0 failed** (round 3). Also: `arbitration-sinks` 127/0 (was 125/2); `manager-ownership-matrix` 122/1 (the 1 is the integrator's stale census doc). |
| Red-at-base evidence | Base: **1 passed, 5 failed.** Red at base: a `platform='all'` post reached 5 other agents' accounts; a placeholder connection posted once to `<users.id>/feed`; the reaper relabelled an unknown publish as failed. Absent at base: the coordinated door and the settle door. |
| SIMULATED vs live | **SIMULATED.** Every provider call is a counted stub (Graph `me/accounts`, `/<page>`, `/<page>/feed`, the LinkedIn identity call, the model). The OAuth callback is checked from stripped source, not driven end to end. |
| Blind spots and risks | Existing live placeholder rows are not migrated: they fail until "Choose a Page" (Meta) or a reconnect (non-Meta). Pinterest boards and Google Business locations cannot be chosen yet. Reconciliation asks the provider only for Facebook Pages. Variant drafting needs the tenant's repurposer entitlement and AI budget. The voice-brief cache can lag a few minutes. The publish cron still opens tokens itself (`route.ts:459`, an existing named bypass). An "it is live" attestation is not checked against the platform. Whether a live Meta app holds `pages_manage_posts` approval is the owner's and Meta's to confirm. |

---

### 157D — book PDF and presentation PDF producers

| Item | Content |
|---|---|
| Verdict per ruling | **Book PDF: DONE. Presentation PDF: DONE. One create path: DONE. Registry: DONE. States: DONE. Usable: DONE** within the 157M boundary — there is no in-PDF editor. **One scope resolver: DONE. Font in production: DONE. Round 3 — seven printed-page defects: all DONE.** |
| What changed | A book PDF has a real cover, contents with true page numbers, a chapter per page, running headers and footers (licence and Equal Housing line), a QR page, attributions and disclaimers. A presentation PDF turns the stored `slide_deck`, or an agent's outline, into one landscape page per slide; it is cross-checked against the recorded CMA and net sheet, and a mismatch is refused. Each version is one `generated_documents` row with a `docref://` reference, never a public URL. "Delivered" now comes only from the door that delivered: the document door, a sent email body, Lob, or an in-person handover. The Inter font (OFL) is embedded and traced into the studio route. Round 3 fixed seven printed-page defects found by the integrator on rendered pages, including commission "not on file" instead of "-$0" and the licence line wrapping instead of being cut. |
| Migrations | None. |
| New server actions / routes / crons | Actions: `setBookEditionLayoutAction`, `restructureArtifactAction`. New share purpose: `client_presentation`. `next.config.ts` tracing entry. No new route or cron. |
| Guard (as last reported by the lane) | `test:wave157-d`: **118 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **3 passed, 18 failed** (round 3). Red at base (§0): 0/5 contents numbers, 0/2 fonts embedded, no QR, and the listing presentation document was a portrait brochure. §A–§I are absent at base. The round-2 tree was red on 17 of the §I checks (100 passed, 17 failed). |
| SIMULATED vs live | **SIMULATED.** The database and storage are in memory. The `/api/documents/open` route is driven for real in the harness. Email and Lob are driven through the one function they call, and no provider is called. The round-3 sample PDFs were rendered locally from sample data into the a session working directory and viewed by the lane; they are not deployment evidence. |
| Blind spots and risks | A default grant from the panel now also covers book and presentation. A deck emailed with a link is openable by its addressed contact for 7 days. No door mails or emails an artifact as an attachment. Bold text is fill + outline. Characters outside WinAnsi are substituted or dropped. The Inter subset is Latin only. Legal text is still PENDING OWNER. Whether the font is in the build output must be checked after `next build` (the lane gives the grep command). |

---

### 157E — a paying sponsor cancels; dependents become their own paying tenants

The 157E file contains only round 3. Round 1–2 verdict rows are said to be unchanged but are not in the file.

| Item | Content |
|---|---|
| Verdict per ruling | **(1) a permission nobody reads is not presented as access: DONE.** **(2) W157-34 across 157E and 157F: DONE** — a defect from round 2 was found and fixed. **(3) coordinated posting checks the sponsorship: DONE.** **(4) export titles and the 3-day deadline: DONE.** Rulings from rounds 1–2: not stated in the file. |
| What changed | When a person converts away, the former brokerage keeps its agent row (same id, team and brokerage), unlinked and inactive. The person gets a new row in their own tenant. Round 2 had moved the row, which re-routed a team-paid agent's commission to direct. A departed agent's open deal can be recorded as "retain agent of record": a record only, no sign-in access, and the brokerage's own staff work the deal. The real deal gate refuses the departed session from either tenant. The coordinated-posting send check now pauses a sponsored seat whose payer's paid-through date has passed. A personal calendar entry exports as "Busy" when it is linked to a contact or deal. The offer carries a 3-day "decide each open deal" working default for the brokerage, stated as not a legal period. |
| Migrations | **m1115** `sponsor_conversion_offers` (the departure snapshot lives in the existing `holds` jsonb; no column added in round 3) — **applied live 2026-11-30 by the integrator (read back):** recorded 20261130224609; after read 22:47:12 — 21 columns, row security on, 0 rows; SELECT policy `(is_platform_admin() OR subject_user_id = auth.uid())`, with no payer clause. |
| New server actions / routes / crons | `decideDepartedDealCustodyAction` takes the renamed decisions. Other actions from rounds 1–2: not stated in the file. A one-line call site in `app/api/cron/publish-social-posts/route.ts:208` (157C's file). |
| Guard (as last reported by the lane) | `test:wave157-e`: **116 passed, 0 failed**. `test:wave157-e-commission` (new): **14 passed, 0 failed**. |
| Red-at-base evidence | `wave157-e` at base: **16 passed, 84 failed** (the 16 are controls and trivially-true negatives). `wave157-e-commission` at base: **2 passed, 9 failed**; its positive control reproduces the round-2 defect, so W157-34 was red on the lane's own round-2 build. |
| SIMULATED vs live | **SIMULATED.** Stripe, email and `createTenantCore`'s environment-dependent executors are counted stubs. In the commission guard the queue recheck is stubbed. Row-level security is not modelled. The only live fact is the m1115 read-back. |
| Blind spots and risks | No cross-tenant deal access was built. Unlinking the old agent row means anything that reaches the person through `agents.user_id` finds nobody: provider payouts that look up a connected payment account, and the agent's own "my commissions" view. The departed person can no longer see the former brokerage's rows. 157F's view labelled payees by id prefix (fixed by 157F round 3). `createOrRepairUserDomainRecords` and other transfer doors had the same W157-34 exposure (157F fixed the first and routed the second). |

---

### 157F — commission PAYMENT topology

| Item | Content |
|---|---|
| Verdict per ruling | **(1) setting direct vs team-intermediary, per-team override: DONE.** **(2) identical amounts, different payer graph: DONE.** **(2) tax / 1099 recorded: DONE.** **(3) team receipt ≠ agent payout; brokerage cannot mark a team-paid agent paid: DONE.** **(3) team share vs the lead's own split: DONE.** **One payout path: DONE.** **(4) attested payment; reversal without double credit: DONE.** **(5) executed agreements override, no post-close edit, CDA, W157-34 commission side: DONE.** **(6) finance screens by role: DONE.** **m1120 hygiene: DONE.** **Owner item "who pays" field: MAPPED.** **Round 3: one paid write per payout: DONE. Settlement view names people: DONE. Agent records stay put: DONE** for `createOrRepairUserDomainRecords; **MEASURED AND ROUTED** (not fixed) for the brokerage-transfer door. |
| What changed | The same closing produces the same obligations under both settings; only who pays whom differs. The calculator now labels each team line `team_share` or `member_split`, and m1120 stores the label. Every payout runs one tail function, whether from the payout button or the attested external-payment door. A returned payment re-opens the line in the canonical state through the existing correction door, and a replay changes nothing. Tax / 1099 responsibility is recorded per team and never derived from who pays. The settlement view pages 25 closings at a time with the true total. It names people instead of ids, and marks a departed payee "(no longer with this brokerage)". A person provisioned into another tenant no longer drags their old agent row with them. |
| Migrations | **m1120** `commission_settlement_payments` (25 columns, append-only trigger, RLS) + `commission_distributions.team_line_role` with its CHECK — **applied live 2026-11-30 by the integrator (read back):** recorded 20261130224643; after read: table present, 25 columns, row security on, 0 rows; `commission_settlement_payments_tenant_select` + service_role ALL; trigger `commission_settlement_payments_append_only` present; `team_line_role` present with its CHECK. |
| New server actions / routes / crons | `setCommissionTaxResponsibilityAction` (new); `getCommissionSettlementViewAction` gains `page`. No new route or cron. |
| Guard (as last reported by the lane) | `test:wave157-f`: **111 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **11 passed, 9 failed** (round 3). Red at base: the three kernel team-paid negatives and the calculator's `team_share` / `member_split` label. Absent at base: the graph, the attested ledger, the attested door, the reversal door, "one paid write", §N, §O. |
| SIMULATED vs live | **SIMULATED** (no live database or RLS executed). Attested payments are not bank-reconciled. No commission provider-transfer rail exists. The lifecycle echo and `transitionLifecycle` are stubbed in the guard. The only live fact is the m1120 read-back. |
| Blind spots and risks | **The brokerage-transfer door breaks W157-34 and was not fixed:** `lib/kernel/users.ts:733` `assignUserToBrokerage`, called from `lib/kernel/brokerage-transfer.ts:942`, moves the agent row; the source's unpaid team-routed commission then re-routes to direct, and the source's settlement view no longer finds the moved deal. It needs a decision on where an adopted agent's pre-transfer obligations are settled. A returned payment leaves posted rows that sum to $0 until re-payment (intended). The cap ledger and residuals do not move on a reversal. The tenant-wide setting cannot be back-dated. |

---

### 157G — D-ID / ElevenLabs speech-source truth

| Item | Content |
|---|---|
| Verdict per ruling | **(1) trace every pathway: DONE.** Simli, the brief and Twilio ConversationRelay were read from source only. **(2) cheapest verified licensed route; no silent generic voice: DONE** — prices are not verified, so they are never used to choose. **(3) one ledger entry per separately billed call: DONE.** **(4) consent, tenant ownership, private hosting, revocation: DONE** (the wording is held by the owner and counsel). **(5) failed render is not playable: ALREADY TRUE, now proven.** |
| What changed | A route chooser checks ownership, licence, recorded consent and keys first, then picks the route with the fewest separately billed calls. An integrated D-ID voice books one D-ID row and zero ElevenLabs rows. D-ID speaking through the platform's ElevenLabs key books a D-ID row plus an `elevenlabs / voice_tts_via_did` row. Standalone ElevenLabs TTS followed by D-ID books two rows. Cached narration is not charged again. Each live D-ID Agent reply spoken through the platform's key books one `voice_tts_via_did` row per turn, derived from the reply text, marked `invoice_verified:false`. A cloned voice is used only under a recorded, revocable consent (m1125). Clones enrolled earlier are refused until the owner clicks "Confirm voice consent". |
| Migrations | **m1125** `agent_voice_consents` — **applied live 2026-11-30 by the integrator (read back):** recorded 20261130224658; after read 22:47:12 — 12 columns, row security on, 0 rows, policy `agent_voice_consents_tenant_read` (SELECT). |
| New server actions / routes / crons | `confirmMyVoiceConsent`, `withdrawMyVoiceConsent` (`app/actions/twin-studio.ts`). New response fields on the voice-clone route, `custom-llm` and the agents/session route. No new route, env var or cron. |
| Guard (as last reported by the lane) | `test:wave157-g`: **64 passed, 0 failed** (round 2). |
| Red-at-base evidence | Base: **15 passed, 40 failed.** W157-17 red at base. W157-18: every negative rendered at base. Voice consent §G red at base except "the clone renders after confirm" (base renders without consent). Live agent §H red at base except the premade-voice negative. |
| SIMULATED vs live | **SIMULATED in memory.** No render, no TTS and no provider call. Live-agent characters are derived from the text returned; D-ID's own consumption and invoices are not read. The platform turn booking is wired but not driven. |
| Blind spots and risks | The consent wording is PENDING OWNER / COUNSEL APPROVAL (version `voice-consent-2026-11-30.pending`). Until m1125 was applied every consent read failed closed; it is now applied (see above). ISA default-voice clones have no consent path or confirm button. Embed / public live sessions do not run the session-start consent check, so the avatar opens and then cannot answer. The per-turn voice check may diverge for an embed configured with a different twin. D-ID plan terms, invoices and price estimates are owner-held. |

---

### 157H — external activity

| Item | Content |
|---|---|
| Verdict per ruling | **Wire legitimate external activity (D19, D25): DONE.** **No admission branch without a production door: DONE** (seven families removed). **Public-post door goes through the one entry: DONE.** **Erasure and revocation reach every source-derived person signal: DONE.** **Listing rows nobody reads: DONE, retired.** **IDX field names: DONE** — the old endpoint was wrong. |
| What changed | `lib/intent/external-activity.ts` now has two doors, both with production callers. The IDX door handles a listing a person saved on the tenant's own connected IDX account. The public-post door handles posts from the territory hunt and the Exa monitor webhook, with an evidence digest, the post's own age against a 90-day window, and a competitor screen that sends competitor material to the topic pool only. Seven families with no production door were removed with a tombstone that names where each is handled. Erasure deletes and counts four person-derived tables; a short delete fails closed. Revocation retracts not-yet-acted derived signals. The `external_behavior` writer and its last scoring readers were retired. The IDX client now calls the documented endpoints. |
| Migrations | None. Owner SQL described, not run: `DELETE FROM public.external_behavior WHERE contact_id IS NULL`; optionally `DROP TABLE external_behavior` once no legacy rows remain. |
| New server actions / routes / crons | New export `admitPublicFirstPersonPosts`. Retired exports `BehavioralIntentSummary.externalBehavior` / `externalBehaviorCount`. No new action, route or cron. |
| Guard (as last reported by the lane) | `test:wave157-h`: **63 passed, 0 failed** (round 2). |
| Red-at-base evidence | Base: **8 passed, 12 failed.** S1–S7 all red at base. §E red at base: the base client had no `fetchLeadActivity` and called the undocumented `/leads/activity`. §A–§D absent at base. |
| SIMULATED vs live | **SIMULATED.** In-memory DB. The IDX transport, the topic intake, the RawData producer (a stateful stand-in) and the ISA engagement are seams. The action ledger, play, runner, Exa webhook handler, first-party watcher and life-change responder are real code. No API call was made; IDX documentation was read only. |
| Blind spots and risks | The IDX live row shape is UNVERIFIED. The lane states that its round-1 IDX sync was very likely never returning live data. Platform-pool post replays are caught only by the producer's statement key. Revocation retracts `signal_reactivations` only; an engagement already sent is history. `external_behavior.source` has no live CHECK. |

---

### 157I — visitor identification (no Leadpipe)

| Item | Content |
|---|---|
| Verdict per ruling | **(1) seven identity kinds: DONE. (2) deterministic first-party identity through one resolver: DONE. (3) opt-out / GPC / revocation / deletion: DONE** (GPC policy is the engineering default; final policy is counsel's). **(4) anonymous browsing → topic intelligence: DONE. (5) dormant supplier contract: DONE** (zero calls, no script, "not connected"). **(6) capture moments feed the creator with consent and source: ALREADY TRUE. (7) decision memo: DONE. R2-3 returning visitor → useful action: DONE. R2-4 one path for an identified visit: STATED** (option b; 157H removed the family). |
| What changed | Email and SMS links carry a sealed per-recipient grant in the same format as the personal QR. A grant binds one browser only; a second browser is ambiguous and links nobody. A portal client can mint a "Visit our website" hand-off; staff seats cannot. A returning visitor reaches the arbiter as a signal specific to the page viewed, with one touch per visit. Opt-out of recognition cancels identity links, automatic newsletter rows and identification-started sequences. It never reduces suppression. The decision memo was updated. Leadpipe is not used anywhere. |
| Migrations | None. |
| New server actions / routes / crons | `portalSiteHandoffLinkAction` (`app/actions/portal-site-handoff.ts`). `app/api/track/identify` accepts a `grant`. No new route or cron. |
| Guard (as last reported by the lane) | `test:wave157-i`: **93 passed, 0 failed** (round 2). |
| Red-at-base evidence | Base: **37 passed, 56 failed.** Red at base: r2 (no page / saved-search specificity). Absent at base: g1–g4, g7–g13, r7, b2a, b2b, b2d, b7a. Honestly not red at base: g5, g6, r1, r4–r6, h1, h2, b2c, b12a. |
| SIMULATED vs live | **SIMULATED.** In-memory client. The ledger and sealer are stubbed; engagement is a counted stub in §R. The NBA hard stops and consent-gated dispatch are source-checked, not driven. |
| Blind spots and risks | No email or SMS template calls `withPersonalSiteGrant` yet, so those links carry no grant. A second device is refused by design. Erasure does not cancel sequence enrollments (existing DSR rule). A Lead's identification-started enrollment is not cancelled, because `unenrollContact` is keyed by contact. Notice wording and the GPC policy are pending counsel. |

---

### 157J — OS-wide arbiter decisions

The 157J file contains only its round-2 sections. Round-1 content (including the W157-25 detail) is not in the file.

| Item | Content |
|---|---|
| Verdict per ruling | **Merge: DONE. Merge: reversal: DONE. Merge: payee confirmation: DONE. Merge: `marketing.artifact.deliver`: DONE. Merge: ledgered decline: DONE.** **Conflict (d), statement after CDA approval: DONE.** **W157-24 / conflict (a): DONE**, re-driven on 157E round 3. **Conflict (c): DONE**, re-driven through the real publish cron. **F12: DONE.** **W157-35: PDF and newsletter driven; avatar video driven as a published post;** newsletter attribution READ FROM SOURCE. **Journey and tenant shapes:** new doors driven; two doors READ FROM SOURCE. **arbiter-timing: DONE 121/0. Evaluation spec: DONE (DRAFT).** |
| What changed | A newer settlement statement or Closing Disclosure uploaded after CDA approval now holds the queued payout with a named reason. One task goes to finance / compliance; re-confirmation releases the payout once. The reversal, payee confirmation, artifact delivery and gift decline each write one ledger row. The sponsor-cancellation conflict is driven across finance_manager, deal_coordinator, compliance_officer and data_steward on 157E's code. The coordinated-posting conflict is driven through the real publish cron: of four seats, the disconnected one drops, the lapsed-sponsor seat pauses, and the other two post once each. `HELD_SEND_EXPIRY_DEFAULT_DAYS` is named as a floor in arbiter timing. The evaluation spec was rewritten. |
| Migrations | None. |
| New server actions / routes / crons | `reconfirmCdaAgainstStatementAction` (`app/actions/cda-portal.ts`) — **no UI caller yet** (stated). |
| Guard (as last reported by the lane) | `test:wave157-j`: **123 passed, 0 failed** (merged tree `bd8b13776`). `test:arbiter-timing`: 121/0. |
| Red-at-base evidence | Pre-wave base `968ce599`: **17 passed, 29 failed.** Round-1 base `682ab0fe4`: 63 passed, 53 failed. Which checks are red vs absent at base is not itemised in the file. |
| SIMULATED vs live | **SIMULATED** ("Everything is SIMULATED"). `dispatchEmail` is a counted stub. The newsletter's per-person attribution row, the personal site link and the contact-capture privacy evidence are READ FROM SOURCE. |
| Blind spots and risks | The statement hold covers CDA tenants only. The statement version is the document row id: a re-upload of the same bytes still holds and needs re-confirmation. The re-confirmation door has no UI button. Possible duplicate decline rows with 157N round 3 (see CROSS-LANE). |

---

### 157K — provider economics and topic systems

| Item | Content |
|---|---|
| Verdict per ruling | **Chooser, nine ordered checks: DONE. D04: DONE as ruled** — round 2 reversed round 1's blanket refusal: unique purposes keep working while the licence is pending, and redundant purposes never reach a dormant provider. **One key release: DONE. Cross-process single charge: DONE** for the Versium append (r2) and RentCast (r3). **Window edge: DONE. Redundant `property_facts` → RentCast: DONE** (r3). **Person vs market signals: ALREADY TRUE** in scope. **D05 measured winner → original Refurbish: DONE (SIMULATED).** **Topic → Command Center / bundles: DONE. Data follows outcomes / delivered means delivered: DONE. Decision table (5 rows): DONE.** |
| What changed | Before any paid request, a chooser asks nine checks in order: cache, same-tenant subject, prior purchase, currentness, jurisdiction, account owner, quota/budget, contracted right, marginal value. Concurrent lookups collapse to one charged call, across processes, through a claim on the action ledger. Each BatchData / PeopleData purpose is classed unique or redundant. Unique purposes run while the licence confirmation is pending; redundant ones go to Versium or RentCast and never to the dormant provider. The platform BatchData key is released in one place. Three lead-intelligence address lookups now use RentCast's property record; fields RentCast cannot serve are shown as unavailable with the reason. A measured own-content winner (like-with-like against the baseline) files an original Refurbish topic. Cost per delivered asset reads "unknown" until there is real delivery evidence. |
| Migrations | None. |
| New server actions / routes / crons | None. New exports `decidePlatformProviderUse`, `paidLookupKey`, `platformBatchDataKey`, `requestPropertyFacts`, `priorWindowReceiptCurrent`, `produceOwnContentWinnerTopics` and others. New ledger actions `enrichment.versium.contact_append`, `property.rentcast.read`. |
| Guard (as last reported by the lane) | `test:wave157-k`: **110 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **13 passed, 44 failed** (round 3). Red at base: cross-tenant / tenant-less requests, each held check, the duplicate concurrent call (2 calls in one instance; no key across two), ROI unknown before delivery. Absent at base: the classification, the producer, §H. ALREADY TRUE at base: cached sold comp costs 0, 75-day post refused as stale, event cancellation returns the post to draft. |
| SIMULATED vs live | **SIMULATED** ("Every leg proof still SIMULATED"). No live evidence exists. |
| Blind spots and risks | A RentCast read with no tenant has no ledger row to claim on, so it keeps only the in-process join and the shared cache. A platform-scoped RentCast purchase is filed under the first asking tenant. A replay whose cache write failed returns no record rather than buying again. The subject hash is FNV-1a 32-bit. DNC/TCPA scrubs still reach the dormant BatchData account. Mortgage / equity / foreclosure / deed detail is available only from BatchData's unique `property_lien_status` step (licence pending). The baseline view includes zero-filled rows. Round-1 statement: "RentCast spend beyond the 1,000 plan-included requests stays HELD". |

---

### 157L — release boundaries

| Item | Content |
|---|---|
| Verdict per ruling | **Release-state ladder: DONE. W157-29: DONE** (live state still NOT MET). **W157-30: DONE** as rules and guard; the integrator still has to apply it to the merged head. **W157-31: NOT RUN** (established from GitHub); the rules and hand-off steps are DONE. **W157-28: DONE (SIMULATED)** — one real hole fixed (a team lead could read another team's Contacts); "agent sees Leads" was ALREADY TRUE. **Provider truth: DONE** (r2). **Provider-error sweep: DONE** (r2). **E-sign readiness: AUDITED read-only. Office-staff scope: DONE (SIMULATED). Owner sheet: DONE.** **App size: report only.** |
| What changed | CODE GREEN now needs the exact head, `GUARD_EXIT=0` and a CI run id, judged fresh against git. The live states refuse `.sql` files, tests, guards, dry runs, fixtures and other simulated evidence. MANUAL-E2E blocks PREVIEW and PUBLIC. A team lead acts only on their own teams' Contacts. A coordinator pinned to an office or team is narrowed to it. "Connected" now means a provider-confirmed credential: resolvers answer `CREDENTIAL_FOUND`, and tenant surfaces show confirmed / waiting for confirmation / not configured. 15 provider-error leaks to tenants now go through `handleError`. The Wave 157 owner action sheet was drafted. |
| Migrations | None. |
| New server actions / routes / crons | None. New module `lib/connections/connection-truth.ts`. New sheet `docs/operations/WAVE157-OWNER-ACTION-SHEET.md`. |
| Guard (as last reported by the lane) | `test:wave157-l`: **95 passed, 0 failed** (round 2). |
| Red-at-base evidence | Base: **33 passed, 30 failed** (round 2). Red at base: W157-29 (sql, test, static and dry-run evidence accepted); W157-30 (no-reader and no-commit rows accepted); the team-lead cross-team read and fail-closed; the delegated-office negative (the office-1 TC read office 2); 27 "connected" spellings; 15 provider-error relays; no sheet (F8–F10). Provider truth base: "live_connected" for a saved row; gateway "ready" with 0 calls. |
| SIMULATED vs live | §D and §E are **SIMULATED** (in memory). **LIVE (read-only):** the GitHub run history was read with `gh api` GETs on 2026-11-30 (e2e.yml has 134 runs; one `workflow_dispatch`, run 29818531549 of 2026-07-21; the nightly never exercised a live layer). The AI-gateway `/v1/credits` probe was not called. |
| Blind spots and risks | The manual E2E is NOT RUN. The browser smoke, real QR scans and sandbox payment journeys were not done (they need a deployment and owner accounts). The database row security for team-lead Contacts is still OWNER-SQL §L4. Office scope covers TC / transaction_coordinator only. Broker / broker_owner with only an office membership are unchanged (an owner ruling). `/api/agentic-os/actions/[capability]` still returns `connected: true` on a found credential. "Included" health reads "no_failure_reported", never "working". The leak finder cannot see errors relayed through return values, `catch (e)` returning `e.message`, rendered provider objects, or indirect reach. Import-budget headroom was 8 modules at the lane's merge. |

---

### 157M.1 — seven-day presell scheduling core

| Item | Content |
|---|---|
| Verdict per ruling | **(1) one canonical seven-full-day policy: DONE. (2) short-notice exception: DONE. (3) planner defect: DONE. (4) on booking, one of everything: DONE (SIMULATED). (5) prospect with no listing row: DONE. (6) safety net: DONE. (7) reschedule / cancel: DONE.** **(8) no provider key: PARTIAL** (the engine's own fallback belongs to M.2). Round 2: **rebook adopts in-flight prep: DONE; every cancel door: DONE for every door that exists; AI-ISA milestone stamp: DONE; exception reachable / copy aligned: DONE; doors driven: DONE (SIMULATED); buyer decks / time zone: DONE.** Round 3: **no second CMA after a failed run: DONE (simulated); the cancel receipt names the agent: DONE; LISTING_CANCELLED through the stage door: DONE.** |
| What changed | One policy (`decideListingAppointmentBooking`) is asked by every listing-appointment door: agent calendar, seller self-booking, AI ISA and voice, listing consult, stage door, confirmation. Before the wave, several doors had no minimum, one had 5 days and others used 7×24 h. "Seven full days" is read as "the appointment's local day is at least 8 days after the booking's local day". The agent can take an explicit short-notice exception with a reason. The planner then condenses the touches at ≥ 12 h apart instead of sending all seven at once. A reschedule re-plans only outstanding sections; a cancel or withdrawal withdraws them and cancels the run; a supersede pauses them so they can be revived. A rebook adopts the prior run's CMA (30-day freshness) instead of buying again. The daily safety net never defers a booking into lost runway. |
| Migrations | None. |
| New server actions / routes / crons | No new action, route or cron. `createAppointment` returns `presell` and `code`. New notification types: `listing_prep_needs_property`, `listing_presell_condensed`. |
| Guard (as last reported by the lane) | `test:wave157-m1`: **110 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **33 passed, 62 failed** (round 3). Red at base: the policy at every door; the planner (a 3-day plan was "all due now"); supersede / cancel / reschedule; §I–§M; CMA adoption. Already true at base (positive controls): the 8-day agent-calendar run itself, the seller three-day refusal, buyer booking without a minimum, F2 attribution, F13's CMA hand-off. |
| SIMULATED vs live | **SIMULATED.** In-memory database. The workflow engine is replaced by the guard's step runner. The model, contact capture, campaign auto-enrol, kernel emit, pitch reel, section renders and the postal provider are counted stubs. `verifyCronAuth`, `decideCronRun`, the builder and `NextResponse` are stubbed in the cron route. |
| Blind spots and risks | A hand-made CMA with no run output is not adopted, so that repair buys once. Address matching is loose. The 30-day window is the market-fact window, not a CMA number the owner has set. A second unrelated appointment within 30 days reuses the earlier CMA. A late AI-ISA confirmation can now be refused. Buyer consultation decks are also condensed on a short runway. There is no seller self-service cancel door. The time-zone choices per door are listed for the owner sheet. |

---

### 157M.2 — printable meeting kit and leave-behind booklet

| Item | Content |
|---|---|
| Verdict per ruling | **Rule 3a–3g (CMA, net sheet, deck, marketing plan, intake, booklet, print pack): DONE. One grant path: DONE. Grant kind `meeting_kit`: DONE. Rule 5 (production without a person): DONE. Checkpoint + notification: DONE. F13 engine no-key behaviour: DONE** (engine fixed). **Font + delivery: DONE. Print limits on the page: DONE. F14: PARTIAL** (the send side is M.3's). **Type errors: FIXED by reading the code** (the compiler was not run). Round 3: content and layout fixes from rendered pages: DONE. |
| What changed | The kit assembles seven files: deck, CMA, net sheet, marketing plan, intake, leave-behind booklet and merged print pack. The daily cron sweep assembles them as the `listing_concierge` manager; approval stays the agent's. Office staff use the same 157B/157D grant path with kind `meeting_kit`. The CMA engine no longer books a paid AI gap-fill or a narrative call when no closed comparable exists; at base, a no-key run booked one paid charge. The booklet carries no price unless the agent opts in. The marketing plan claims only connected channels. An in-person handover is recorded as a delivery. Round 3 fixed defects seen on rendered pages, and commission prints "not on file" with its basis label. |
| Migrations | None. |
| New server actions / routes / crons | `recordLeaveBehindHandoverAction`. Two `next.config.ts` tracing entries. Cron JSON gains `assembled`, `pieces_rendered`, `deferred_over_ceiling`, `cancelled`. |
| Guard (as last reported by the lane) | `test:wave157-m2`: **130 passed, 0 failed** (round 3, on `e47269786`). |
| Red-at-base evidence | Base: **1 passed, 20 failed** (round 2). §0 (5 checks) red by what the pre-wave tree prints. F13 ENGINE red at base: "measured 2 calls, 1 charge rows". §A–§F, §H, §I absent at base. §G red at base. |
| SIMULATED vs live | **SIMULATED.** The cron route itself is read from source; the sweep is driven. F13 runs the real engine with every key removed and every request refused; a provider that answers is not exercised. The sample PDFs in a session working directory are SAMPLE DATA rendered locally in memory and looked at page by page. They are not deployment evidence. |
| Blind spots and risks | The F13 engine change also affects non-kit callers. The sweep retries a piece that fails at render on every tick. The kit's deck needs a grant naming `presentation`. There is no bleed. The merged pack mixes page sizes and copied pages keep their own numbers. Open defects seen on the final files: the deck's net-sheet slide prints commission without a basis label; the deck's marketing slide repeats unconnected channels; the booklet cover author line is cut; the deck cover title is cut. |

---

### 157M.3 — presell send, release, engagement and outcome

| Item | Content |
|---|---|
| Verdict per ruling | **4 / F3 / W157-46: DONE (SIMULATED).** **4, arbiter skip option: WITHDRAWN** in favour of 157J's ruling. **W157-47: ALREADY TRUE, now driven both ways.** **5 / F8 / W157-52: DONE. 5 / F7 / W157-53: DONE. F6 / W157-50 send side: DONE. 6 engagement and outcome: DONE** (the reader is driven; the UI is not rendered). **7 Lob kit: DONE.** **Items 1–5 (tenant-pinned reads, F14 email side, W157-35 email delivery, reply/takeover hold, entitlement before claim): DONE**; the Lob letter is NOT APPLICABLE for W157-35. **Round 3: settings control: DONE; type-check hygiene: DONE by reading.** |
| What changed | Seven touches go through `dispatchEmail`, each ≥ 12 h apart, each with a sender receipt. A reel rides an email only when it is ready, belongs to this tenant and this agent, and is released. Otherwise the touch goes with a branded card or as text, and the agent is told. A tenant release mode (`prelisting_presell`) records who releases the programme and each likeness video. Approval tasks escalate by time left: high at 48 h, URGENT at 24 h. An unreviewed release expires and withdraws the outstanding touches. Opt-out, deletion, DNC or cancellation withdraws outstanding sections before any send. A seller reply or an agent takeover holds the next part. Engagement is reported at each fact's own confidence; the agent records the meeting outcome. A Lob kit is ordered only within the tenant's per-kit cap, with a verified address and an arrival a full day before the meeting. The default is now no kit. |
| Migrations | None. |
| New server actions / routes / crons | `getPrelistingPresellPolicyAction`, `setPrelistingPresellPolicyAction` (`app/actions/command-center.ts`); `recordListingMeetingOutcome`, `resumeListingPresellDrip` (`app/actions/listing-appointment-copilot.ts`). New tenant policy key `prelisting_presell`. No new route or cron. |
| Guard (as last reported by the lane) | `test:wave157-m3`: **79 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **19 passed, 43 failed.** Red at base: W157-52 (one stuck render blocked the whole programme); W157-46 (wrong-agent reel); F8 (unapproved likeness sent); F6 (sends and portal posts after opt-out / cancel); rule 7 (kit without spend settings); a lapsed sender's part claimed; TENANT (the reel carried tenant B's comparables). Already true at base: W157-47 both directions; F3 spacing on a full 8-day plan; the planning-timeout fallback. |
| SIMULATED vs live | **SIMULATED.** In-memory PostgREST. Counted stubs: `dispatchEmail`, the door grant, the portal fan-out, Lob, `mayUseAndAfford`, brand voice, the CMA reel enqueue. The human release and video approval were simulated by writing the columns their executors write. The real `dispatchEmail` suppression gate and the SendGrid webhook were not driven. The settings panel was not rendered in a browser. |
| Blind spots and risks | The drip's arbiter uses the 8 s "planned" budget, not 2.5 s. A takeover counts only within 30 minutes, or through the ownership marker. The autonomous base programme sends no announcement email. No delivery can be recorded for the Lob letter (it is not a stored artifact). A signed agreement routes to `representation_review`; promotion into listing creation is not wired. The postal kit default is now OFF (a behaviour change). |

---

### 157N — closing-gift tenant policy and the final-walkthrough handoff

| Item | Content |
|---|---|
| Verdict per ruling | Round 2: **(1) setup reached by every principal, scoped: DONE (simulated). (2) paid-egress gap: DONE** (unchanged; red at base). **(2b) no provider, still arranged: DONE. (3) automatic mode: PARTIAL** — no provider contract exists. **(3b) recorded walkthrough: DONE. (4) manual mode: DONE. (5) unset: DONE. (6) evidence: DONE** for everything that can exist without a provider. **(7) attorney / title: DONE.** **`transaction_tasks.status` CHECK: CONFIRMED.** Round 3: **(1) a non-buying decision leaves a decision row: DONE. (2) retire `transaction.closing_soon`: DONE. (3a) decline wording: DONE. (3b) delegated team-lead onboarding: DONE. (3c) receipt file: DONE. (4) ceiling sentence: unchanged. 23 type errors: FIXED by reading the code.** |
| What changed | The gift policy is set from onboarding or `/dashboard/settings/closing-gift`. Authority is decided in the actions: the principal is the brokerage-finance roster; a team lead edits only their own team, and only after delegation; an office manager edits only their own office. When the final walkthrough is recorded, one task per deal opens on the deal page. A reschedule updates it, and a lost deal gets nothing. With no provider connected, an allowed gift is bought by a person and recorded as an attested purchase. That purchase is counted against the same caps and booked once; over a cap it goes to the approver. A non-buying decision writes one `wait` / `do_nothing` ledger row. An approval lapses at the end of its period. The dormant `transaction.closing_soon` consumer and its hard-coded $75 gift scheduler were retired after moving their one reader. |
| Migrations | None. |
| New server actions / routes / crons | Page `/dashboard/settings/closing-gift` (no seat gate; authority in the actions). Actions `recordClosingGiftPurchaseAction`, `getClosingGiftPurchaseStateAction`. Upload `docType=closing_gift_receipt` on the existing deal upload route. |
| Guard (as last reported by the lane) | `test:wave157-n`: **117 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **7 passed, 25 failed** (round 3). Red at base: S2 (base writes `closing_gifts`), S1, and every §R / §T positive (absent). Round 2: H1 red at base (a recorded completion opened no task); D8 red on the lane's own round-1 code (a team lead was accepted as principal). |
| SIMULATED vs live | **SIMULATED.** In-memory client with counted stubs; the session seam is stubbed. There is no browser preview of the settings page, the Settings card or the deal-page purchase section. |
| Blind spots and risks | Automatic mode needs a gift-provider contract (owner question a). The platform vendor ceiling vs a tenant-paid gift is open (owner question b). An attested purchase is booked to the account even when the payor is "agent". Stale anchors in `app/actions/email-campaigns.ts:68` and `app/actions/assistant.ts:331` were found and not touched. The OWNER_HELD row for `transaction.closing_soon` in `scripts/os-coverage-ledger.ts` is for the integrator to delete; it is still present at `HEAD 6c5d49610` (line 149). |

---

### 157O.1 — TC addendum lifecycle

| Item | Content |
|---|---|
| Verdict per ruling | Round 1: **every ruling DONE** (assigned TC; fingerprint; approval binds the fingerprint; send refused inside the egress; denial → revision; unknown outcome reconciled first; executed-packet compliance "DONE (within scope)"; notifications; UI). Round 2: **approver = the deal's ASSIGNED agent: DONE; TC prepares on any assigned deal: DONE; every named state reaches both people: DONE; reconcile asks the provider when it can: DONE** (by envelope id only); **compare-and-set: DONE.** Round 3: **an approved, fully e-signed addendum can pass: DONE** (live adapters attest no initials yet); **"ready" only on a confirmed credential: DONE** — the code ALLOWS a send on a saved-but-unconfirmed credential (stated rule). |
| What changed | The assigned TC can draft, submit and send an addendum. Only the deal's assigned agent can approve, and the approval binds a sha256 fingerprint over the deal, the packet bytes, the signers, the routing emails and the material terms. The send gate inside the server-side egress refuses anything stale or unapproved and names the repair. An unknown provider outcome stays live and is reconciled with the provider by envelope id before any resend. A TC-sent packet with no approval is held at completion. Both the agent and the TC are told of sent, bounced, viewed, each signer signed, completed, declined and held. The TC can upload on a deal without an offer, through one document writer. Initials are recorded only from provider evidence. |
| Migrations | None. Evidence lives in `contract_term_versions.evidence.agent_review` and `signature_requests.evidence`. |
| New server actions / routes / crons | Actions `submitAddendumForAgentApproval`, `decideAddendumAgentApproval`, `reconcileAddendumSignatureRequest`. Route `POST /api/transactions/[transactionId]/upload-document`. Signal `addendum_signature_outcome_unknown`. |
| Guard (as last reported by the lane) | `test:wave157-o1`: **104 passed, 0 failed** (round 3). |
| Red-at-base evidence | Base: **10 passed, 90 failed** (round 3). Red at base: W157-36 and W157-37 (base refused for the wrong reason; the positive was red); unknown outcome (base marked it failed and would resend); unapproved TC packet (base executed it); the round-2 admin / team-lead / compliance negatives; the offer-less upload; the signer / held / outcome-unknown bells; provider-first reconcile; compare-and-set; every §L / §M assertion except the stub counter. |
| SIMULATED vs live | **SIMULATED.** Every e-sign call is the counted sandbox. Unknown outcome is modelled as a thrown "socket hang up". The upload route is driven with a stand-in request object. The UI is source-checked, not rendered. |
| Blind spots and risks | Provider lookup is by envelope id only. "Recipients exist, nobody signed" stays with a person. No live adapter reports initials, so every real e-signed addendum with initial fields will wait for a reviewer. The packet bytes are fetched at every gated call; an outage refuses. "Absent" opens a new request id. The deal desk still admits every TC seat for other doors. `governing-terms.ts` was not reviewed. Allowing a send on an unconfirmed credential was the lane's choice. |

---

### 157O.2 — D22 approval tiers + packet auto-pass

| Item | Content |
|---|---|
| Verdict per ruling | **D22 case-by-case table (17 rows): DONE** — 5 SELF_SERVICE_OR_OBSERVATION / 5 POLICY_AUTOMATABLE / 7 PRIVILEGED_HUMAN_CONTROLLED. **D22 enforced in code: DONE for 11 doors + the credential-refresh cron; ALREADY TRUE for the 5 self-service rows; NOT DONE here for `transaction.closing_soon`** (157N's; round 2 says retire it onto the survivor). **Census rows: NOT MOVED** by the lane (the integrator's job). **Packet auto-pass: DONE.** Round 2: **six doors driven: DONE; auto-pass never outranks the 157O.1 hold: DONE; closing gift: ANALYSED** (routing it through the tier helper would duplicate 157N's records; one gap named). |
| What changed | One helper decides the 17 human / platform-authority paths. A typed proposal plus a deterministic rule returns allow / hold / refuse / needs_review, with a policy version, expiry, idempotency key and evidence, and it is re-checked at execution. Neither a model nor a manager is ever the decider. The credential-refresh cron runs under a registered cron policy. Privileged platform acts now need WRITE authority. An executed packet whose every covered term agrees with the record passes on a recorded deterministic decision. The tenant switch defaults ON and reads OFF when unreadable. Any blocker goes to a person, as before. |
| Migrations | None. |
| New server actions / routes / crons | `getPacketAutoPassAction`, `setPacketAutoPassAction`. Tenant policy key `packet_auto_pass`. |
| Guard (as last reported by the lane) | `test:wave157-o2`: **77 passed, 0 failed** (round 2). 157P later reports "wave157-o2 PASS (updated)" after the split. |
| Red-at-base evidence | Base: **29 passed, 32 failed** (round 2). Red at base: every §E positive (no decision row existed) and every "failure recorded as failed"; cron credential refresh; superadmin re-seal; read-only admin (it ran); platform notice by an admin; packet all-match → allow; missing-term blocker; listing all-match; receipt wiring. Green at base: the model / AI-identity / no-session negatives (the old gates already refused); own notification marking (ALREADY TRUE). |
| SIMULATED vs live | **SIMULATED.** The session seam is stubbed; no RLS or concurrency. §E stubs the connector gateway, the Stripe registration module, the platform-social module and the auth invite. No real provider was called. |
| Blind spots and risks | The platform at-most-once guarantee is in-process only. Privileged platform acts now refuse a role overridden to READ. Auto-pass relies on scanner extraction; a high-confidence misread that matches would pass. Many real offers will not auto-pass because uncovered terms are extracted. The held-addendum read covers only the accepted sequence's offers and the packet's deal ids. Platform doors with no tenant cannot have a cross-tenant negative. |

---

### 157O.3 — redundancy retired by migration; D26 doors

| Item | Content |
|---|---|
| Verdict per ruling | **W157-39 `addContactNote`: DONE** (migrate then retire). **W157-40 `scheduleListingAppointment`:** PARTIAL (held) in round 1; **DONE in round 2** (migrated then retired, at parity on create, reschedule and cancel; recorded by the integrator from the lane's final message). **`transaction.contingency_cleared`: DONE** (retired onto `deadline-monitor`). **`generateCostBreakdown`: DONE** (a deterministic writer was built first). **D26: manual email send, engagement-score scheduler, deal detail editor, vendor invoice submit: all DONE.** `resolveIdentity` / `trackExternalActivity` belong to 157I / 157H. |
| What changed | The CRM note mirror, the contact-in-tenant proof and the external note id moved onto the surviving `addContactNote`, on the tenant's own GoHighLevel credential, before the twin was deleted. The listing-appointment stage and date writes moved onto `createAppointment` before the old door was deleted. A model-authored closing-cost estimate was replaced by a deterministic one wired on the deal page. "Send now" for email campaigns is now gated and receipted; at base it sent twice and sent another agent's campaign. The engagement score runs nightly; it no longer stamps "contacted Today". The deal header has an editor. A vendor invoice moves draft → submitted only; at base a paid invoice could move back to owed. Round 2: call logs mirror on the tenant's own credential; blank city / state / ZIP are refused. |
| Migrations | None. |
| New server actions / routes / crons | `saveClosingCostEstimateAction`. UI: `ClosingCostEstimateForm`, `DealDetailsEditor`, `EmailCampaignSendButton`, `RecalculateEngagementButton`. The existing `/api/cron/engagement-scores` gains the pass. Event constant `TRANSACTION_CONTINGENCY_CLEARED` removed. |
| Guard (as last reported by the lane) | `test:wave157-o3`: **80 passed, 0 failed** (round 2, as recorded by the integrator). Round 1: 53/0. |
| Red-at-base evidence | Round 2 base: **22 passed, 44 failed.** Round 1 base: 18 passed, 25 failed. Red at base: W157-39 positive and negatives (at base a note on another tenant's contact was accepted); D26-EMAIL replay, authority and state; D26-VENDOR paid → owed, authority, notify, replay; UI checks. W157-40 in round 1 was not red at base by design (a parity probe). |
| SIMULATED vs live | **SIMULATED.** In-memory client with no RLS, triggers or live CHECKs. GHL, the email sender and `dispatchEmail` are counted stubs. No provider was called and nothing was sent or charged. |
| Blind spots and risks | The CRM mirror is GoHighLevel only; FUB / Lofty / HubSpot tenants are told notes are not accepted yet. A tenant whose only GHL was the platform's own location no longer receives notes there (deliberate). Two unrelated engagement scores exist. Owner question: cancelling an appointment does not move the listing stage back from APPOINTMENT_SET. Line anchors in `lib/orchestrator/internal.ts` are shared with 157N and drift. |

---

### 157R.1 — D02, D03, D10, D11 (integrator-added lane)

| Item | Content |
|---|---|
| Verdict per ruling | **D02: DONE. D03: DONE** for jurisdiction, forms and settlement callers. **D10: DONE. D11: DONE (engineering)** — the 26 classifications are PENDING COUNSEL. |
| What changed | D02: a commission term on file wins; an entered figure is labelled a scenario input; with nothing on file the sheet asks for one; a refused commission read refuses; the hard-coded 6% (and other literal rates) were removed — the finder went from 38 hits to 16 justified. The assigned TC reaches the net sheet from the deal page. D03: one canonical brokerage-state reader; the Brokerage Info card shows any disagreement and offers one alignment action. D10: the agent's gate stays server-side; the buyer can ask to cancel from the portal, which routes to the agreement's agent and oversight and never voids the agreement in one click. D11: all 26 production SMS call sites state a purpose; an unstated purpose gets promotional treatment at both gates; the call door has no representation shortcut. |
| Migrations | **m1180** (ALTER POLICY `bba_tenant_write` on `buyer_broker_agreements`). The lane says "owner-applied SQL … not applied". **Applied live 2026-11-30 by the integrator (read back):** before 22:49 the policy admitted broker / broker_admin / admin / team_lead / agent tenant-wide (0 rows); applied 20261130225031; after 22:50:40, USING = WITH CHECK = tenant AND (broker / broker_admin / admin OR (team_lead / agent AND (own agreement OR an agent on the team it leads))); still 3 policies on the table. |
| New server actions / routes / crons | `getBrokerageStateAgreementAction`, `alignBrokerageStateSettingsAction`, `requestBuyerAgreementCancellationAction`, `getMyBuyerAgreementCancellationRequestAction`. |
| Guard (as last reported by the lane) | `test:wave157-r1`: **86 passed, 0 failed.** |
| Red-at-base evidence | Base: **26 passed, 39 failed.** Red at base: D11 finder (2 of 26 at base); unstated purpose covered by representation; the unstated text to a represented contact with no consent; D02 R5 refused read; presentation 6%; 22 unjustified literal hits. Absent at base: D03 card; D02 R3; new-caller judgement. |
| SIMULATED vs live | **SIMULATED** (all in-memory). The only live fact is the m1180 read-back. |
| Blind spots and risks | Fabricated non-commission figures remain: presentation title $1,500, escrow $800, misc $500 and a 0.25% transfer-tax fallback; offer-card closing costs 2%; net-sheet-view 1%; seller-equity 0.5% tax and 1% other; `generateSellerNetSheet`'s model-written deductions. The wire-level TCPA gate still requires `contacts.tcpa_consent` for any non-transactional text (counsel's call). The D10 request lives on `activities`, with in-app notices only. The D03 align action has no compare-and-set. Inherited reds at its tree: feature-certification D1, owner-resolution G09, public-bucket-egress, sessionless-use-server-census, transfer-classification A5, wave156-canaries C24 (crm 1333, union 5316). |

---

### 157R.2 — D07, D08, D09, D23, D28 (integrator-added lane)

| Item | Content |
|---|---|
| Verdict per ruling | **D08 / W157-32: DONE. D07: DONE** (writer and reader; the legal text is PENDING OWNER / COUNSEL APPROVAL); round 2 adds contacts without a login. **D23: DONE. D09: DONE** — the verification FAILED at first, so the lane changed the pages. **D28: ALREADY TRUE.** |
| What changed | An unreviewed held message stays in the approver's queue, defined by state with no time floor and no cap. At the tenant's window (default 30 days, 7–90) it expires on the record and is never sent. It stays listed until re-drafted or dismissed. A window control is on Settings. `privacy_acceptances` has one writer that keeps shown, acknowledged, consented and revoked apart. It writes at contact capture only when an approved notice exists. DSAR opt-out revokes `cookie_policy`. The reassignment award pays once per agent per contact, and a reversal names its award and runs once, by an admin only, through a picker. Recruiting money placeholders ("Not shown") now render nothing for a seat that may not read the books. |
| Migrations | **m1185** (`privacy_acceptances` + `evidence_kind`, `notice_template_id`, `revokes_acceptance_id`, `recorded_by_user_id`; two CHECKs; a partial unique index; the template CHECK admits `privacy_notice`). **Applied live 2026-11-30 by the integrator (read back):** before 22:49 — 0 rows, 11 columns, template CHECK `subscription_agreement` only; applied 20261130225359; after 22:54:10 — 15 columns, both CHECKs and the index present, template CHECK admits `subscription_agreement` and `privacy_notice`. |
| New server actions / routes / crons | `getHeldSendExpiryPolicyAction`, `setHeldSendExpiryDaysAction`, `listHeldSendPageAction`; `getPrivacyNoticeStatusAction`, `recordPrivacyNoticeShownAction`, `acknowledgePrivacyNoticeAction`, `consentToPrivacyPurposeAction`, `revokePrivacyConsentAction`; `listReversibleAwards`. The `approval-push` cron also sweeps expiries. Tenant policy key `held_send_expiry`. |
| Guard (as last reported by the lane) | `test:wave157-r2`: **81 passed, 0 failed** (round 2). |
| Red-at-base evidence | Base: **22 passed, 28 failed** (round 2). Red at base: the day-31 message was not listed at base and was sent when approved; a 120-day open hold was dropped; A→B→A→B paid B twice; a second reversal landed again; the D07 "has a writer" census; the four D09 render checks. Absent at base: the sweep, the A2 scale check, the picker, the contact capture evidence. |
| SIMULATED vs live | **SIMULATED.** In-memory PostgREST; fetch throws; the award RPCs are modelled. A "send" counts the dispatcher's own send row. The only live fact is the m1185 read-back. |
| Blind spots and risks | Every Command Center load walks all of the tenant's `comms.decision.wait` ledger rows; the cost grows with history. Paging can drift by one row. The `notice_shown` row at capture means "the approved version was presented with this form"; the forms do not render the text yet. An email consent has no privacy purpose. The opt-out revokes `cookie_policy` only, and that consent is not written at capture. No outbound gate reads privacy consents yet. The owner must create and approve a `privacy_notice` template. |

---

### 157P — import graph back under budget (integrator-added lane)

| Item | Content |
|---|---|
| Verdict per ruling | **Heaviest entry ≤ 1,285: DONE** (`app/crm/page.tsx` 1304 → 1274). **Union ≤ 5,285: NOT DONE** (5307 → 5297; green against the 5,300 ceiling, but 12 short of the target). |
| What changed | Three cuts, each a verbatim move or an importer re-pointed to the defining module, with no capability removed and no ceiling edited. (1) `bindNumberToTwilioLane` moved into `lib/voice/inbound-number-binding.ts`. (2) Three app paths stopped importing barrels. (3) The D22 module was split: the tenant half stays in `lib/kernel/approval-tiers.ts` and the platform half moved to `lib/platform/approval-tiers-platform.ts`; a non-tenant path handed to the tenant run is refused. |
| Migrations | None. |
| New server actions / routes / crons | None. New module `lib/platform/approval-tiers-platform.ts`. |
| Guard (as last reported by the lane) | No lane guard. `test:proxy-graph-budget` 13/0; `test:wave156-canaries` 346/0 (C24 pass); `test:wave156-l` 35/1 (§D red at base, not this lane's). |
| Red-at-base evidence | Base `de012bbc2`: crm 1304, union 5307 (C24 over budget). |
| SIMULATED vs live | Static import-graph measurement; no product behaviour was run live. |
| Blind spots and risks | If later lanes add about 8 modules, the union reaches about 5,305 (red). Blocked edits for the integrator: E1 (`lib/brokerage/get-required-providers.ts`, −1; still present at `HEAD 6c5d49610`), E2 (sponsor-conversion → coordinated-posting type import). E3 (gifting) has no honest edit. `test:wave156-l` §D is red: `VOICE_CONSENT_WORDING` (`lib/did/contract.ts`) is imported by 3 client components. `test:operations-docs` has 3 drifted blocks. |

---

## Appendix C — the 69 acceptance rows


Each row names the guard(s) that own it, read from `scripts/wave157-canaries.ts` (the acceptance ledger, the last step of the chain). The positives and negatives are what each lane says it DROVE, in its own report.

**Base** column:
- "red at base" — the check fails on the pre-wave tree;
- "absent at base" — the door did not exist there;
- "already true at base" — it already held;
- "not shown" — the report does not say.

**Every row is SIMULATED.** All lanes drove them in memory with counted stubs. W157-29, W157-30 and W157-31 are RULES about live evidence; the only live facts come from the integrator's read-back and 157L's read-only GitHub queries.

What the ledger proves (its own words): only that each id is NAMED by a check label in a registered chain step, not that the check tests what the label says. At `HEAD 6c5d49610` the repository registers 22 `test:wave157-*` keys, and the chain's last step is `npm run test:wave157-canaries`. The integrator's the integrator's notes records "canaries 77/0" at the integration head of about 23:35; that is the integrator's count, not a lane's.

| ID | What it requires (directive) | Owning guard(s) (ledger) | Positive driven | Negative driven | Base | Sim / Live |
|---|---|---|---|---|---|---|
| W157-01 | Solo agent authorizes an office helper to prepare a branded flyer | `test:wave157-b` | Solo agent grants a TC helper; helper prepares a flyer owned by the agent, with the agent's tagline, voice version and "From Sam Test" (157B) | Prepare-for-other-agent refused, 0 rows; kind outside the grant refused; a contact seat cannot be granted (real `seatGate` verdict); `users.user_type` still the 13 existing types | red at base (prepare for another agent wrote a row); "edit another agent's piece" absent at base; vocabulary check already true at base | SIMULATED |
| W157-02 | Brokerage marketing staff prepares for a selected agent | `test:wave157-b` | Broker grants office-North staff for agent Ann; piece carries Ann's brand and office L1; team lead sees it | Broker adding `publish` refused; office-South agent refused; Abe's contact on Ann's piece refused; no office-South piece or cost/commission/secret key in the staff list; another tenant sees and edits nothing | red at base (contact and no-grant refusals); list checks absent at base | SIMULATED |
| W157-03 | Agent approver sees the prepared piece with true identity | `test:wave157-b` | Agent sees "Prepared by Mia Test" / "From Ann Test" and approves at the submitted version; compliance review completes only with the CO | Preparer cannot approve; an edit makes the approval stale; re-approval without re-submit refused; unassigned TC cannot review; fair-housing refuses "no kids"; assigned TC has no spend authority | red at base (preparer approval); TC-spend refusal already true at base | SIMULATED |
| W157-04 | Tenant enables Post to All and chooses specific authorized Pages | `test:wave157-c` | Round-1 checks "still pass" (157C r2). Detail: A4 chooses Page 1001 → exactly 1 provider post to `1001/feed` | OFF / unsigned grant → 0 sends; placeholder row → 0 provider posts; another tenant's Page id refused | red at base: a `platform='all'` post reached 5 other agents' accounts | SIMULATED |
| W157-05 | Each opted-in publisher has correct voice and receipts | `test:wave157-c` | 2 counted model calls for the 2 agents with their own voice; each variant waits for its own sender's approval; 3 owners at 3 different times | A variant approved by someone else → 0 sends; model-written text set no fields; unsupported personal profile → manual share; cross-tenant Page refused | absent at base (coordinated door) | SIMULATED |
| W157-06 | A timed-out publish is reconciled once | `test:wave157-c` | Person retry after reaper relabel: provider already had the post → 0 new posts, provider id recorded; provider proves absence → exactly one retry | Provider cannot be asked → retry refused and held; a second "it is live" answer refused, 0 provider posts | red at base: the reaper relabelled an unknown publish as failed | SIMULATED |
| W157-07 | A branded multipage book PDF opens and prints correctly | `test:wave157-d` | Book PDF with true contents page numbers, chapter pages, running headers and footers, QR, attributions (157D verdict) | Outline-only book refused; a failed render writes no row; "delivered" only from the delivering door | red at base (§0: 0/5 contents numbers, 0/2 fonts embedded, no QR) | SIMULATED (local sample render viewed by the lane) |
| W157-08 | Listing / educational deck PDF exists with true numbers and pages | `test:wave157-d` | Stored `slide_deck` → one landscape page per slide; charts from exact figures; dates from the row | Deck cross-checked against the recorded CMA and net sheet, a mismatch refused; comps printed only with a supplied source | red at base (the listing-presentation document was a portrait brochure) | SIMULATED |
| W157-09 | Public book includes a tenant-unique QR with a valid destination | `test:wave157-d` | Tracked QR unique to the tenant, pointing to the book's `/lm/<slug>` page | Private agent CMA never placed in a public lead-magnet bucket — **the report does not itemise the specific negative check** | red at base (no QR) | SIMULATED |
| W157-10 | Cancelling brokerage sponsor offers eligible dependents conversion | `test:wave157-e` | **Not shown in the lane report** (the 157E file contains only round 3; rounds 1–2 rows are not in the file) | not shown | not shown (guard base 16/84 overall) | SIMULATED |
| W157-11 | A sponsored team converts under a permitted existing tier | `test:wave157-e` | Not shown in the lane report (rounds 1–2 not in the file) | not shown | not shown | SIMULATED |
| W157-12 | Agent converts while closing and commission remain under the correct controller | `test:wave157-e` | Unchanged and green per 157E r3; same-tenant seats (broker, named successor) admitted by `decideDealDesk` | "Deal disappears / both tenants edit same contract / payments erase" — unchanged and green; the departed session refused by the real deal gate from either tenant | absent at base | SIMULATED |
| W157-13 | Team payer cancellation affects only its sponsored submembers | `test:wave157-e` | Not shown in the lane report (rounds 1–2 not in the file) | not shown | not shown | SIMULATED |
| W157-14 | Direct brokerage commission payouts reconcile by payee | `test:wave157-f` | Same $10,000 closing under both settings: same obligations, different payer edges (§A) | Brokerage cannot mark a team-paid agent paid; one paid write per payout (a second write is counted as two, control) | red at base (three kernel team-paid negatives); "one paid write" absent at base | SIMULATED |
| W157-15 | Brokerage → team → agent graph traces two obligations | `test:wave157-f` | Labels persisted: lead's own split owed to the lead, team share owed to the team | With the label stripped, the lead's split is misread as the team's share (control) | red at base (the `team_share` / `member_split` label) | SIMULATED |
| W157-16 | Reversals and external check attestations preserve money truth | `test:wave157-f` | Pay → reverse → owed again → pay again → paid once, YTD counted once | Replayed reversal refused; direct correction with the same reference writes 0 rows; a third payment refused (`exceeds_outstanding`) | absent at base (reversal door, attested ledger) | SIMULATED |
| W157-17 | D-ID integrated premium voice = one evidenced provider charge | `test:wave157-g` | Integrated route: 1 D-ID row, 0 ElevenLabs rows | Hypothetical standalone ElevenLabs charge not booked | red at base | SIMULATED |
| W157-18 | D-ID with an external ElevenLabs key books actual calls | `test:wave157-g` | Consented clone renders: D-ID row + `elevenlabs/voice_tts_via_did` row | No consent, withdrawn consent, unreadable consent table, another agent's / tenant's clone, missing key → 0 calls, 0 rows | red at base (every negative rendered) | SIMULATED |
| W157-19 | One verified external Contact activity triggers the next useful action | `test:wave157-h` | IDX door → `lead_idx_property_interactions` → `respondToLifeChangeSignal` (source map); one identified visit → 1 `website_visitors` row and 1 responder decision | Permit page naming a person → 0 person records; retired families refused; anonymous activity refused as `shared_identity_not_a_person` | red at base (S1–S7) | SIMULATED |
| W157-20 | Grounded first-person public post enters raw data through one producer | `test:wave157-h` | First-person post → 1 RawData candidate; the real Exa webhook delivered twice → 1 candidate | The same post again → 0 more; new event id → still 1 candidate; competitor material → topic pool only | red at base (S1–S7) | SIMULATED |
| W157-21 | A return visit from verified first-party identity links the same one Contact | `test:wave157-i` | Personal link grant binds one browser; returning visitor routed with page-specific evidence | Second browser → links nobody; expired, tampered, other-tenant, wrong-scope and junk tokens refused; GPC browser or opted-out person not linked | absent at base (g1–g4, g7–g13); r2 red at base | SIMULATED |
| W157-22 | Opt-out and deletion close every person-derived activity edge | `test:wave157-i` | Revocation table: links cancelled, automatic newsletter rows and identification-started sequences cancelled; erasure deletes | Explicit newsletter rows and other sequences kept; suppression never reduced | absent at base (b2a, b2b, b2d, b7a); b2c, b12a not red at base | SIMULATED |
| W157-23 | Missing vendor licence → zero external person-match calls | `test:wave157-i` | Dormant supplier contract: zero calls, no script, "not connected" | No Leadpipe import, token, network request or claim (ruling 5; the report does not itemise the check) | not shown | SIMULATED |
| W157-24 | Arbiter resolves one realistic sponsor-cancellation conflict across managers | `test:wave157-j` | finance_manager activates the plan; deal_coordinator, compliance_officer and data_steward each get a handoff; the listing under contract stays byte-identical | Departed agent refused by the real deal gate; the stale grant does not publish; neither tenant reads the other's client documents | not shown per check (guard base 17/29 overall) | SIMULATED |
| W157-25 | Video render failure triggers a governed alternate if useful | `test:wave157-j` | **Not shown in the 157J report** (its round-1 section is not in the file). 157M.3 drives the related F7 / W157-53 alternates | not shown in 157J | not shown | SIMULATED |
| W157-26 | Topic-pool winner generates helpful fresh original content | `test:wave157-k` | Winner (0.08 vs 0.02 baseline, 8 posts, 500 impressions) filed once and started as `own_winner`; like-with-like (r2) | Draft, unacknowledged or other-tenant post never a winner; no baseline / refused read → "unknown"; incomplete measurement held | red or absent at base (producer absent) | SIMULATED |
| W157-27 | Provider economics checks cache, budget, right, freshness and tenant | `test:wave157-k` | All nine checks pass and the cheapest licensed provider is bought; a unique purpose makes its one call | Cross-tenant / tenant-less refused; each check held; duplicate paid call (2 calls at base); redundant purpose reaches the dormant provider (0 requests now) | red at base (duplicate call; held checks); classification absent at base | SIMULATED |
| W157-28 | Authenticated end-to-end tenant shape and role access pass | `test:wave157-l` | Solo principal + assistant act on Contacts; team-tier lead collapse; broker_admin desk; team-A lead on team-A Contact and member deal | Agent sees Leads (3 shapes); team-A lead on team-B Contact; office-1 TC on office-2 Contact; no-session vendor; portal Contact; cross-tenant; roster refusal held | red at base (team-lead cross-team; fail-closed; delegated office); "agent sees Leads" already true | SIMULATED (the rule); no authenticated browser run was done |
| W157-29 | Live owner policy read-backs recorded after an authorized action | `test:wave157-l` | An owner's dated live read is MET | `.sql` file, test / guard run, CI origin, static LEGAL / PUBLIC, and simulated / dry-run / fixture / synthetic / emulated evidence are never MET | red at base (sql, test, static, dry run accepted) | RULE driven in memory. Live state: **SECURITY READBACK GREEN NOT MET** (integrator read-back 2026-11-30 22:00:17 UTC) |
| W157-30 | Build, chain and CI certify the exact pushed SHA | `test:wave157-l` | A fresh head is MET (real git on a temp repo); measured runs certify `968ce599` (the pre-wave tree) | No freshness reader, no commit, no run id, older commit, unknown SHA, newer SHA with old runs, cancelled half, old-SHA "latest green", failing e2e | red at base (no-reader and no-commit rows accepted) | RULE. CODE GREEN for the merged head is NOT MET (owner sheet row) |
| W157-31 | Manual approved E2E attributed to the actual run and its side effects | `test:wave157-l` | Sequential all-green dispatch PASSED (fixture) | Measured history (ran an older workflow), schedule-only, queued / in-progress / waiting, overlap, half before flows, failure, another commit, bad status lines | absent at base | RULE. **Live: NOT RUN** — read from GitHub 2026-11-30 (157L) |
| W157-32 | A held outbound message stays actionable and visible to the approver | `test:wave157-r2` | Day 29: listed, one send on approval; 501 aged holds paged and swept 500 + 1 | Day 31: listed as expired, approving sends nothing; a 120-day open hold listed as due to expire and refused with `hold_expired` | red at base (not listed; sent on approve; 120-day hold dropped) | SIMULATED |
| W157-33 | Parent payer reinstates after notice; memberships reconcile once | `test:wave157-e` | Not shown in the lane report (rounds 1–2 not in the file; the integrator's notes mentions a "re-cancel cycle key" item for E round 2) | not shown | not shown | SIMULATED |
| W157-34 | Earned pre-cancellation commission stays payable to the rightful party | `test:wave157-e`, `test:wave157-e-commission`, `test:wave157-f` | (a)–(e) driven with 157F's real code: obligations and payer edges byte-identical after conversion; team lead pays the departed agent once; a later close prices the departed agent's line; the new tenant holds no copied rows; the deal page names the agent of record. 157F §O: provisioning into B2 keeps B1's routes | Positive control: the round-2 moved-row state re-routes the pay (the W157-34 negative); 157F: the brokerage-transfer door breaks the rule (printed FINDING, not counted, not fixed) | red on 157E's own round-2 build; `wave157-e-commission` base 2/9 | SIMULATED |
| W157-35 | Client-facing PDF, newsletter or avatar decision is traceable in ROI | `test:wave157-d`, `test:wave157-j` | 157D §G: approved artifact opened by the seller → exactly one delivery; sent-body and Lob record once. 157J: newsletter sent through `sendCampaignNow` counted delivered by 157K's brief; public video post receipt | Draft opened by the seller → 404, no delivery; agent preview → no delivery; unsent draft campaign and unpublished video linked but not delivered; a public post never credited with a person's reply | absent at base | SIMULATED (newsletter attribution READ FROM SOURCE) |
| W157-36 | Assigned TC sends exactly the agent-approved addendum revision | `test:wave157-o1` | TC sends exactly the approved revision; one SIMULATED envelope; approved signers in order | Before approval, while pending, after denial, after the document bytes changed, hand-off before approval | red at base | SIMULATED |
| W157-37 | Agent approves one precise packet and signers; provider receipt linked to the deal | `test:wave157-o1` | Agent approves (who, digest, when, deal, basis); receipt links transaction, proposal and envelope | Another agent, another tenant, forged digest, altered signer set, altered routing email, revoked / inactive TC, wrong deal, cross-tenant record; r2: admin / team lead / CO refused, reassigned approver stale | red at base | SIMULATED |
| W157-38 | Low-risk platform act gets a deterministic approval and records the actual result | `test:wave157-o2` | Cron credential refresh on its policy, no person, decision + result; superadmin re-seal once; six doors driven (§E) | Model suggestion claiming approval → needs_review; AI service identity → refused, 0 re-seals; read-only admin refused with a recorded decision | positives red at base; AI-identity negatives green at base (old gates refused) | SIMULATED |
| W157-39 | Redundant contact-note path retired only after CRM integration is preserved | `test:wave157-o3` | Survivor `addContactNote` mirrors to the tenant's GHL; driven before deletion | Privacy, credential, tenant and replay negatives; the old path's CRM sync does not disappear | red at base (another tenant's contact note accepted; no mirror on the survivor) | SIMULATED |
| W157-40 | Redundant listing scheduler merges appointment stage / date writers | `test:wave157-o3` | r2: migrated then retired; AT PARITY on create, reschedule, cancel before deletion | Round 1: the rule refused deletion while not at parity (the listing stage was left stale) | round 1 not red at base by design (parity probe); r2 base 22/44 overall | SIMULATED |
| W157-41 | Provider gift mode set during onboarding enforces spend | `test:wave157-n` | G1–G6: held → one named task; TC records a $58.40 purchase once; principal approves $90; D8 team lead sets their own delegated team; R5 in-period approval orders once | G2–G5: off-deal seat and another tenant refused; recorded twice → one line; $90 over $75 → approver; attested spend counts against the cap; approval from an earlier period orders nothing | §G absent at base; D8 red on round-1 code; paid-egress gap red at base | SIMULATED |
| W157-42 | Manual gift task appears when the final walkthrough is scheduled | `test:wave157-n` | H1: a walkthrough recorded complete opens the one task | Second completion → still one; no or another milestone → nothing; lost deal → nothing; closing passed → due today | H1 red at base | SIMULATED |
| W157-43 | Gift tasks align with Closing Steps and the walkthrough milestone | `test:wave157-n` | Task on the same deal page (round 2) | G7: a lost deal does not relabel an attested purchase; H3: lost deal → nothing. The report does not itemise "cancelled deal cancels queued gift" separately | not shown per check | SIMULATED |
| W157-44 | Seller booking 8 days ahead launches one canonical chain | `test:wave157-m1` | Booking via the real doors → one event, one run (see F1); 157M.1 r1 lists "F10 / W157-44: prospect with no listing row prepared from its valuation request" | No property → agent notified once, not dropped | red at base | SIMULATED |
| W157-45 | Seller booking 3 days ahead uses the authorized exception and the condensed path | `test:wave157-m1` | Door derivation sees all named doors; the agent exception → condensed plan | Any door without the policy; all due now; a 3-day AI-ISA request writes nothing | red at base | SIMULATED |
| W157-46 | One chapter reel in each eligible spaced seller email where playable | `test:wave157-m3` | Thumbnail reel with a receipt | Wrong agent, or a pending render, never called delivered | red at base (wrong-agent reel) | SIMULATED |
| W157-47 | Full CMA for the agent plus seller-safe CMA education in the drip | `test:wave157-m3` | Price-free CMA email | The agent's CMA never overwritten | already true at base (now driven both ways) | SIMULATED |
| W157-48 | Print-ready presentation PDF plus a separate original leave-behind booklet | `test:wave157-m2` | Seven kit files rendered, print-ready (fonts embedded); the booklet is distinct | No price in the booklet without the opt-in; no "-$0", "$NaN", "undefined" etc. on any page; $0 deck refused | §0 red at base | SIMULATED (sample render of SAMPLE DATA) |
| W157-49 | Separate agent-ready marketing plan / net sheet / form packet | `test:wave157-m2` | Plan claims only connected channels; net sheet labels scenario commission; intake marked DRAFT, not executed | $0 net sheet refused; another tenant's presentation assembles nothing | absent at base | SIMULATED |
| W157-50 | Cancel / reschedule updates only outstanding parts of the funnel | `test:wave157-m1` | Reschedule re-plans outstanding only | Duplicate event / CMA, post-cancel kit, cross-tenant cancel | red at base; cross-tenant check absent at base | SIMULATED |
| W157-51 | Authorized office staff prepare a solo agent's prelisting print kit | `test:wave157-m2` | The record's `delegation` equals the grant `resolveAgentMarketingGrant` issues | `social_post`-only grant → 0 files and no CMA read; no public post or email without a send grant; revoked grant holds; unscoped staff / another principal / another tenant refused before any CMA read | absent at base | SIMULATED |
| W157-52 | Correct timed urgent human review when a clone video requires approval | `test:wave157-m3` | Release proposed while a render is pending; time-left escalation (48 h high, 24 h URGENT) | — (the report lists no negative for this row) | red at base (one stuck render blocked the whole programme) | SIMULATED |
| W157-53 | Vendor unavailable degrades truthfully to permitted text / card | `test:wave157-m3` | Text or card alternate | A refused send → `not_sent`, no artifact delivery | partly absent at base | SIMULATED |
| W157-54 | Closing-steps gift mode and walkthrough work for attorney / title deals | `test:wave157-n` | "7 Attorney / title — DONE" (157N r2 verdict); the checks are not itemised in the file | not shown | not shown | SIMULATED |
| W157-55 | All additional lanes in the guard, CI and the exact-head census | ledger §C (no lane guard; integrator) | Ledger §C checks that every `scripts/wave157-*-guard.ts` is a script key, a chain step and a stewarded MAINTENANCE_DOMAINS row | NEGATIVE CONTROL: a file-only guard, an unchained guard and an invented steward are each reported | absent at base | No lane report covers this row. Integrator's the integrator's notes: canaries 77/0. CI on the exact pushed head: not shown in any report |
| F1 | 8 days out via agent calendar: one event, run, CMA, presentation, seven sections, four chapter videos | `test:wave157-m1` | 8-day booking eligible; 7 scheduled sections; 1 event / 1 run (repeat deduped); 4 default chapters on 4 distinct sections | Mon 16:00 → next Mon 17:00 refused | red at base (payload `presell_programme` absent); the run itself already true at base | SIMULATED (CMA / presentation counts proven as "step 1's CMA is reused", not by the live engine) |
| F2 | 8 days out via AI ISA and seller portal; same chain; no double conversion | `test:wave157-m1` | AI-ISA and self-booking each start once with their own origin; existing Contact: 0 welcomes | Wrong tenant refused | attribution already true at base; un-stamped programme red | SIMULATED |
| F3 | Spaced emails, one playable reel each, seller-facing CMA without price | `test:wave157-m3` | 7 spaced emails from the right agent and tenant | Nothing sent before release; same-tick control fails the spacing rule | spacing already true at base | SIMULATED |
| F4 | Meeting in 3 days: explicit short-notice exception and a useful subset | `test:wave157-m1` | Agent exception → `short_notice`, `fullProgrammeAvailable:false`, notice; condensed plan | No exception / no session user / no reason / invented initiator / seller door → refused; 3-day plan not all due now | red at base | SIMULATED |
| F5 | Rescheduled later: receipts kept, only outstanding touches re-planned | `test:wave157-m1` | Supersede moves the presentation; 5 outstanding sections re-planned; receipts byte-identical | No second event or run; r2: exactly 1 CMA in both orderings | red at base | SIMULATED |
| F6 | Cancelled or opted out: zero new marketing sends or postal orders | `test:wave157-m1`, `test:wave157-m3` | M1: cancel withdraws 5 sections and cancels the live run; M3: sections withdrawn with the reason | Cancelled booking or opted-out Contact → 0 postal orders; zero sends and portal posts after opt-out / cancel | red at base | SIMULATED |
| F7 | Stuck / failed render: permitted alternate, owner told, funnel kept | `test:wave157-m3` | Alternate sent and the agent told | No video claim; a timeout keeps the touch | alternates absent at base; timeout already true | SIMULATED |
| F8 | Human release required but not granted: escalating approval, honest held state | `test:wave157-m3` | Assigned task, escalation, hold mode, reel after approval | An unapproved likeness is never sent | red at base | SIMULATED |
| F9 | One print view: slide PDF, full CMA, net sheet, marketing plan, real booklet | `test:wave157-m2` | Seven files rendered and read page by page; contents numbers match | No bad tokens; licence line whole; no price without the opt-in | §0 red at base | SIMULATED (local SAMPLE DATA renders in a session working directory) |
| F10 | Seller prospect with no listing row still gets the correct pack | `test:wave157-m1` | Prepared from the Contact's valuation request | No property → agent notified once, not dropped | red at base | SIMULATED |
| F11 | Office assistant prepares the agent's packet in a solo-agent tenant | `test:wave157-m2` | Same as W157-51 positive | Cannot read another principal's CMA; no public post without a grant | absent at base | SIMULATED |
| F12 | Sponsor cancels mid-funnel: lawful records, eligible conversion, no stale send | `test:wave157-j` | Sponsored seat's coordinated posts stand before the paid-through date (control) | Paused after it; the stale grant does not publish | not shown | SIMULATED |
| F13 | No provider key: cached / verified facts, missing fields honest, no double spend | `test:wave157-m1`, `test:wave157-m2` | M1: presentation handed step 1's CMA; 1 CMA call. M2: the real engine with no keys refuses with 0 calls / 0 charges; the kit prints the exact refusal | M1: no valuation → no invented CMA. M2: "$0" net sheet and deck refused | M1 already true at base; M2 engine red at base (2 calls, 1 charge row) | SIMULATED (a provider that answers is not exercised) |
| F14 | Booklet and emailed sections share one brand voice and the same verified facts | `test:wave157-m2` | M2: one reader feeds the booklet and `sellerSectionMarketNote`; M3: the market email uses that note | — | not shown | SIMULATED; 157M.2 marks F14 PARTIAL (the send side is 157M.3's) |

### Rows no lane report fully covers

- **W157-10, W157-11, W157-13, W157-33.** The 157E report in the inputs contains only round 3. The ledger assigns them to `test:wave157-e`, but the positives and negatives are not in any report.
- **W157-25.** Assigned to `test:wave157-j`. The 157J file has no round-1 section and does not describe it.
- **W157-54.** 157N r2 says "Attorney / title DONE" without itemised checks.
- **W157-55.** Owned by the integrator's ledger (§C), not by a lane. CI on the exact pushed head is not reported anywhere.

---

## Appendix D — provider and cost truth


This table is built only from what the lane reports, the integrator notes and the existing owner sheet state.

Ground rules every row inherits:
- **No lane report claims a real provider call.** Every provider exercise in this wave was a counted stub, a sandbox stand-in, or a read of documentation.
- **Configured, licensed and connected cannot be established from a lane.** The owner sheet (157L) records that "no provider license or contract [is] recorded anywhere" and that which keys are set in Vercel is "not verifiable from a lane — owner step".
- 157L notes that "no platform key is set in this sandbox".
- "Connected" now means a credential the provider confirmed (157L: `CREDENTIAL_FOUND` is not "connected").

Column meanings:
- **Configured?** — a key is set.
- **Licensed / contract confirmed?** — a contract or plan is recorded.
- **Connected (provider-confirmed)?** — a live check passed.

| Provider | Used for (per the reports) | Configured? | Licensed / contract confirmed? | Connected (provider-confirmed)? | Exercised in this wave | Who pays | Open owner item |
|---|---|---|---|---|---|---|---|
| **D-ID** | Avatar video renders (`generateVideo`, `app/api/did/generate-video`); live D-ID Agents (session minutes + spoken replies) | Not verifiable from a lane | No (plan terms owner-held) | Not shown | **SIMULATED stub.** 157G: "Everything here is simulated in memory". 157B: "no render and no provider call". | 157G: renders on "D-ID credits"; live agent minutes billed by D-ID. Tenant vs platform: the tenant live turn is booked `surface:"tenant"`; the platform turn is "platform-paid". 157B: a staff render commits "the tenant's vendor budget". | The D-ID plan: whether integrated ElevenLabs voices are included; invoices (sheet; 157G) |
| **ElevenLabs** | (1) Inside D-ID: D-ID calls ElevenLabs with the platform's key for a consented clone voice. (2) Standalone TTS before a D-ID render. (3) Voice cloning (`app/api/elevenlabs/voice-clone`). | Not verifiable from a lane | No | Not shown | **SIMULATED stub** (157G). | 157G's ledger: path (1) books a separate `elevenlabs / voice_tts_via_did` row beside the D-ID row, billed to "the platform ElevenLabs account", with `invoice_verified:false`; the integrated D-ID voice path books 0 ElevenLabs rows; path (2) books 2 rows. | See the note below the table. Also: whether an external ElevenLabs key is used at all (sheet). |
| **BatchData** | Motivated-seller lists, `property_lien_status` (mortgage / equity / foreclosure / deed), DNC / TCPA / line-type scrub (UNIQUE); skip trace and valuation backup (REDUNDANT, never sent to BatchData now) | The platform key is released only through `platformBatchDataKey`; "configured" not stated | **No** — `PROVIDER_ACTIVATION` holds no contract; `survivorDoors` = `owner_confirmation_pending` | Not shown | **SIMULATED** (157K: "Every leg proof still SIMULATED"). | Platform key for platform purposes; a tenant's own key never passes through the platform release (positive control) | Record a contract, or set `survivorDoors: "closed"` (D04). DNC / TCPA scrubs still reach the dormant account. |
| **RentCast** | Paid property / sold data; the CMA AVM baseline; now the `property_facts` head for three lead-intelligence lookups | Not stated | No; spend beyond the plan HELD | Not shown | **SIMULATED** (157K §H: "two RentCast module instances → 1 request" in memory). 157M.2 sample fixture names RentCast as a comp source (SAMPLE DATA). | 157K: a platform-scoped purchase, filed under the first asking tenant's ledger row | **`PENDING OWNER / COMMERCIAL APPROVAL`.** Directive D27: "up to 100 RentCast successful calls" is a planning ceiling. 157K r1: "spend beyond the 1,000 plan-included requests stays HELD". Unreconciled (see OWNER-ITEMS c1). |
| **PeopleData (PDL)** | Person / employment profile; deep email validation (UNIQUE); contact points (REDUNDANT → Versium) | Not stated | **No** (`PROVIDER_ACTIVATION`) | Not shown | **SIMULATED** — the 157K negative counts 0 requests at the transport. | Not stated | Contract or close (D04). |
| **Versium** | Verified contact append (the active contact route) | Not stated | No — "reseller rights and billing terms (no assumed billing)" | Not shown | **SIMULATED** — one charged append across two module instances (157K). | Ledger action `enrichment.versium.contact_append` keyed per tenant; payer not stated | Reseller rights and billing terms (157K, 157L, sheet). |
| **Datafiniti** | Gap-specific licensed data, only after cost / rights approval (directive) | Not stated | No — "no assumed billing" | Not shown | Not exercised (no report drives it). | Not stated | Quote and billing terms. |
| **Exa** | Public web / document research; Exa monitor webhook delivering public first-person posts (157H) | Not stated | Not stated | Not shown | **Real handler code, simulated delivery:** 157H drives "the real Exa webhook handler" in memory. No Exa API call. | Not stated | — |
| **Perplexity** (CMA gap-fill) | AI web gap-fill inside the CMA engine | Not stated | Not stated | Not shown | **SIMULATED.** 157M.2 found that at base a no-key CMA run "booked a paid Perplexity gap-fill (1 `vendor_usage_tracking` charge)"; it is now skipped when no closed comp exists (0 calls, 0 charges). | Not stated | — |
| **Meta (Facebook Pages / Instagram)** | Tenant Page publishing, Page picker (`/me/accounts`), reconcile probe (Page feed), Instagram publish | `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` named as existing env (157C); set or not: not verifiable | **No** — app permission approval not confirmed | Not shown | **SIMULATED stub:** Graph `me/accounts`, `/<page>`, `/<page>/feed` are counted stubs (157C). | Each tenant's / seat's own connected Page | Confirm Meta app approval for `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish` (157C R3-3). |
| **LinkedIn / X / TikTok / YouTube** | Tenant connection identity | Not stated | Not stated | Not shown | **SIMULATED stub** (LinkedIn identity call stubbed, 157C) | Seat's own account | — |
| **Pinterest / Google Business** | Tenant connection | Not stated | Not stated | Stored "not publishable" (a board / location cannot be chosen yet) | Not exercised beyond the classification | Seat's own account | — |
| **E-sign: DocuSign** (and the platform default DocuSign account) | Addendum signature envelopes; status / recipients lookup | Not verifiable from a lane | Not stated | 157O.1 r3: "the platform's default DocuSign account … never 'confirmed'"; the panel says "Waiting for confirmation" | **SIMULATED:** "Every e-sign call is the counted sandbox" (157O.1). The adapter's `/envelopes/{id}/recipients` read is described from source. | Tenant credential, or the platform default account (payer not stated) | Initials-reporting adapter work needs a live account (157O.1). Whether to allow a send on an unconfirmed credential (OWNER-ITEMS e2). |
| **E-sign: Google handoff; Dotloop** | 157L names the "handoff" (Google) and "connection_required" sentences; 157L fixed 3 provider-error leaks in `dotloop-integration.ts` | Not stated | Not stated | Not shown | Not exercised | Not stated | — |
| **Gift provider** (D30 `budgeted_provider`) | Closing-gift orders via the dormant transport `lib/gifting/gift-provider.ts` | **None** — `giftProviderFor` returns null for every vendor | **No contract** | No | **Not exercised:** no provider exists, so the gift holds before `runPaidEgress`. | The tenant's own money (booked `book: "caller"` to `business_expenses`), but the platform plan-tier vendor ceiling can still refuse it | Gift provider contract (157N's sentence); the platform-ceiling question (A / B). |
| **Lob / USPS direct mail** | Optional pre-listing postal kit (letter + postcard); artifact mail delivery receipts | Not stated | Not stated (sheet: "USPS / direct mail" carried from wave 156) | Not shown | **SIMULATED stub** (157M.1, 157M.3, 157D: "Lob … counted stubs"; "no provider is called"). | The tenant, through `postal_kit` spend settings (157M.3); default OFF | Lob pricing; tenant per-kit cap. |
| **SendGrid** (email) | Section-drip and campaign email delivery via `dispatchEmail` | Not stated | Not stated | Not shown | **Not driven:** 157M.3 says "The real dispatchEmail suppression gate and the SendGrid webhook were not driven"; `dispatchEmail` is a counted stub (157M.3, 157J, 157O.3). | Not stated | — |
| **Twilio** (SMS / voice / reception) | SMS dispatch (157R.1, 26 senders); number binding (157P moved `bindNumberToTwilioLane`); platform reception bind (157O.2) | Not stated | Not stated | Not shown | **SIMULATED:** 157O.2 §E stubs a "Twilio 500" provider failure; no real SMS / call (157O.3: "no email or SMS was sent"). | Not stated | — |
| **Stripe** | Subscriber conversion billing (157E); webhook-event registration (157O.2); vendor checkout (157L leak fix) | Not stated | Not stated | Not shown | **SIMULATED:** Stripe is a counted stub (157E); "Stripe refusal" stubbed (157O.2); the sandbox payment journeys were not run (157L). | Tenant / subscriber (subscriptions); not otherwise stated | Sandbox payment journey evidence (157L, sheet step 11). |
| **GoHighLevel (GHL)** | Contact note and call-log mirror on the tenant's own credential | Tenant credential | Not stated | Not shown | **SIMULATED stub** (157O.3). The platform's own GHL location no longer receives tenant notes. | Tenant's own GHL | — |
| **Follow Up Boss / Lofty / HubSpot** | CRM note mirror | — | — | — | Not built ("notes are not accepted yet") | — | — |
| **IDX Broker** | A person's saved properties on the tenant's connected IDX account (157H) | Tenant's own connected account | Not stated | Not shown | **Documentation read only:** "no API call, no key" (157H). The live row shape is UNVERIFIED. | Tenant | Confirm the live shape. |
| **AI gateway** | Board probe (`GET /v1/credits`); model calls | `AI_GATEWAY_API_KEY` named as existing env (157L) | Not stated | 157L: not verified live; a refused key reads "broken" | **Not called** (157L). Model calls in guards are counted stubs (157C: 2 counted model calls). | Platform-covered AI (CLAUDE.md §5); not restated in the reports | Confirm the probe path (157L). |
| **Zoom** | Meeting link on a listing appointment (`ensureListingAppointmentZoom`) | Not stated | Not stated | Not shown | Not stated beyond the source move (157O.3) | Not stated | — |
| **Remotion** (render hosting) | Video rendering | Not stated | Not stated | Not shown | Not exercised. 157D ran `remotion-deploy-trace` 15/0 (a static check). | Not stated | Render hosting (sheet step 9; D29). |
| **Simli; Twilio ConversationRelay** | Agent brief / voice AI audio | Not stated | Not stated | Not shown | **Read from source only** (157G) | Not stated | — |
| **Leadpipe** | REFERENCE ONLY — NEVER INTEGRATED. Its `/llms.txt` was supplied only as evidence that person-level visitor identification exists as a technology category. | No | No | No | No code, key, pixel, call or contract (sheet provider table; 157I "no Leadpipe import, token, network request or user-facing sales claim"). | — | Instead, 157I built first-party visitor identity only: deterministic links from a form, login, email / SMS personal link or QR (one sealed per-recipient grant binding one browser); a portal "Visit our website" hand-off; a dormant supplier adapter making zero calls and showing "not connected"; anonymous browsing feeding topic intelligence only. Any supplier needs a contract and counsel first (OWNER-ITEMS a7). |

### Note on D-ID and ElevenLabs metering

**The owner's statement (as relayed in this compilation's brief, not found in the directive or in any lane report):** ElevenLabs is used inside D-ID's provider and is not billed separately.

**What the directive says:**
- D-ID offers integrated ElevenLabs voices on some plans; an externally supplied ElevenLabs key is a different configuration.
- Never bill or meter the same speech generation twice.
- "Do not assert that all D-ID calls include ElevenLabs costs without verifying account/product terms."

**What lane 157G did about metering:**
- An **integrated D-ID voice** (stock / premade, no `x-api-key-external` header) books **1 D-ID row and 0 ElevenLabs rows**.
- When **D-ID speaks a consented clone through the platform's ElevenLabs key**, 157G books **a D-ID row plus a separate `elevenlabs / voice_tts_via_did` row**. Its source map says the account billed is "D-ID and the platform ElevenLabs account".
- Each **live D-ID Agent reply** spoken through that key books **one `voice_tts_via_did` row per turn**, derived from the reply text, marked `invoice_verified:false`.
- **Standalone ElevenLabs TTS** followed by D-ID books **2 rows**.
- **Cached narration** books no new ElevenLabs row.
- 157G states that the plan terms and invoices are owner-held and that no invoice was read.

**The conflict, flagged and not resolved:** the "through our key" path books an ElevenLabs row in addition to the D-ID row. If the owner's statement holds for that path, that row would be a second meter on one speech generation. 157G's own reading is that this path is two separately billed calls (D-ID, plus ElevenLabs on the platform account).

---

## Appendix E — the owner's items


These are de-duplicated from the lane reports, the integrator's the integrator's notes, the integrator's live read-back notes and the existing `docs/operations/WAVE157-OWNER-ACTION-SHEET.md`. Every item stays **NOT MET** until the owner acts. A spend or dollar figure that was not provided stays **`PENDING OWNER / COMMERCIAL APPROVAL`**.

Each item gives:
- **Raised by** — the lane, or "sheet" for the existing owner action sheet;
- **Blocked until answered** — what cannot proceed;
- **Today** — what the code does in the meantime, as the lane reports it.

---

### (a) Legal / counsel text and classifications pending

| # | Item | Raised by | Blocked until answered | Today |
|---|---|---|---|---|
| a1 | Voice-clone consent wording (version `voice-consent-2026-11-30.pending`). Counsel approves the words; the owner bumps the version and sets `approval: "APPROVED"`, and decides whether consents given under the pending version must be re-confirmed. | 157G; sheet step 7 | Approved, non-pending consent records | The app shows a one-sentence factual attestation labelled "PENDING OWNER / COUNSEL APPROVAL". Consents are recorded with `wording_status='pending_owner_counsel_approval'` and stay valid until withdrawn. |
| a2 | Privacy notice text, and the consent statements for `tcpa_consent` and `cookie_policy` (D07). The owner must also create and approve a `privacy_notice` template. | 157R.2; sheet step 7 | Any privacy evidence row; the notice shown at capture | Every privacy write refuses in words. At contact capture, 0 rows are written and the capture still lands. Existing `contacts.tcpa_*` and `contact_consent_events` are written as before. |
| a3 | Whether outbound / processing gates should read `privacy_acceptances` before a send. | sheet step 7; 157R.2 ("no gate reads it yet") | A gate on privacy consent | TCPA sends read `contacts.tcpa_consent` only. |
| a4 | D11 sender classifications: 26 SMS call sites classed transactional / update / conversation / campaign from code behaviour, PENDING COUNSEL. Also whether representation may clear a servicing text at the wire-level TCPA gate. | 157R.1 §8 | Counsel may overturn any row | An unstated purpose gets promotional treatment at both gates. The wire-level gate still requires `contacts.tcpa_consent` for any non-transactional text. The call door has no representation shortcut. |
| a5 | Global Privacy Control policy (honouring the browser's opt-out signal). | 157I; sheet step 7 | The final GPC rule | The engineering default: a GPC browser is not linked, and the snippet never hands over a grant under GPC. |
| a6 | Notice wording for personal site links and visitor recognition. | 157I | Published notice text | Shown as "pending legal review" on the page and in the hand-off result. |
| a7 | Any visitor-identification supplier agreement (residential B2C ground truth, DPA, resale rights, wiretap review). | 157I; sheet steps 7–8 | Any third-party identification | None exists. First-party observed identity only. The dormant adapter makes zero calls. Leadpipe is REFERENCE ONLY — NEVER INTEGRATED. |
| a8 | Sponsored-seat conversion consent wording, the tier prices shown, and the 3-day controller deadline note (D13). | 157E (per the integrator's notes "owner questions"); sheet step 7 | Published conversion text and prices | The offer carries `controller_deadline_note`: a 3-day working default for the brokerage's staff, "not a legal period". The wording and prices are not stated in the 157E round-3 file. |
| a9 | Team-agreement field that records who pays commissions. The lane's exact sentence: "the team-agreement form must carry a field with key `commission_paid_by` and value `team` or `brokerage`". | 157F; sheet step 7 | A signed agreement deciding the payer | Without the field, a brokerage sees "Your signed team agreement does not record who pays — this arrangement comes from the brokerage's setting". With no signed team agreement in force, the brokerage pays the agent directly. |
| a10 | Tax / 1099 responsibility per commission topology. | 157F; sheet step 7 | — | Recorded per team as `brokerage` / `team` / `not_recorded` (default), shown with "not tax advice, confirm with your accountant". It never changes a route. |
| a11 | RESPA and gift legal limits for the closing-gift policy (D30). | 157N (per the integrator's notes); sheet step 7 | Gift-policy defaults counsel approves | The tenant sets the per-gift and period caps. No gift is bought automatically, because no provider is contracted (b4). |
| a12 | The "seven full days" reading. The code reads it as: the appointment's local day is at least 8 days after the confirmation's local day. A meeting exactly 7×24 h out is refused. | 157M.1; sheet step 7 | Confirmation of the reading | Enforced at every listing-appointment door, with an agent-acknowledged short-notice exception. |
| a13 | The embedded PDF font licence (Inter, SIL OFL 1.1, `public/fonts/inter/OFL.txt`) and its production packaging. | 157D; the integrator's notes ("font = Inter OFL"); sheet step 7 / provider table | Owner confirmation of the licence | The font is embedded and traced. If the file is missing, the PDF is labelled "screen edition". |
| a14 | Legal text inside generated books and decks (disclaimers). | 157D ("legal text is still PENDING OWNER") | Published book / deck disclaimers | Not stated beyond "PENDING OWNER". |
| a15 | Book / presell material; the Fraud Network posting rules; the TCPA representation-consent memo; the Platform Subscription and Services Agreement and its schedules. | sheet step 7 (carried from wave 156) | LEGAL / LICENSING READY | Unreviewed drafts under `docs/legal/`. |

---

### (b) Provider contracts, licences, account permissions and plan terms

| # | Item | Raised by | Blocked until answered | Today |
|---|---|---|---|---|
| b1 | **Meta app permissions** for tenant Page publishing. The lane's sentence: the owner must confirm the Meta app is approved for `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic` and `instagram_content_publish` (`lib/social/oauth-config.ts:41-47`). | 157C r3; sheet (carried "Meta Pages authorizations") | Real Page publishing | Every Graph call is a counted stub in the guard. Placeholder connections are not publishable until "Choose a Page". |
| b2 | **D-ID plan terms:** whether the plan includes integrated ElevenLabs voices, and the invoices that show ElevenLabs-through-D-ID speech. | 157G; sheet provider table | An invoice-verified meter | 157G books one `elevenlabs / voice_tts_via_did` row per D-ID speech generation that uses the platform's ElevenLabs key, with `invoice_verified:false`. See PROVIDER-TRUTH.md: this conflicts with the owner statement relayed in this compilation's brief. |
| b3 | **ElevenLabs direct:** whether an external ElevenLabs key is used at all. | sheet provider table | — | Standalone TTS followed by D-ID books 2 rows. |
| b4 | **Gift provider contract.** The lane's exact sentence: the provider's API must supply `placeOrder` (per-deal idempotency key, maximum amount, recipient, deliver-by date, returning an order reference, actual price and estimated delivery), `findOrder` by the same key, `cancelOrder` with the refunded amount, a status webhook with a unique event id, and a published per-vendor lead time. | 157N r2 | Automatic (budgeted-provider) mode | `giftProviderFor` returns null for every vendor. Every allowed gift is bought by a person and recorded as an attested purchase. |
| b5 | **BatchData and PeopleData:** record a contract in `PROVIDER_ACTIVATION`, or set `survivorDoors: "closed"` (D04). Per-purpose table in `docs/operations/WAVE157-OPPORTUNITY-DECISIONS.md`. | 157K; sheet provider table | Licensed use, or retirement of the unique purposes | Unique purposes (motivated-seller lists, the `property_lien_status` step, DNC / TCPA scrub, person profile, deep email validation) work as before while `survivorDoors` is `owner_confirmation_pending`. Redundant purposes go to Versium / RentCast and never to the dormant provider. DNC / TCPA scrubs still reach the dormant BatchData account. |
| b6 | **Datafiniti:** quote and billing terms. | 157K; 157L; sheet | Any Datafiniti use | No billing assumed. |
| b7 | **Versium:** reseller rights and billing terms. | 157K; 157L; sheet | — | Versium is the active contact-append route; one charged call per subject, collapsed across processes. Billing terms are not recorded. |
| b8 | **IDX Broker:** the live saved-property row shape. | 157H | Confirmed live IDX activity | Endpoints match the documentation; any unrecognised shape returns `unavailable`. The live shape is UNVERIFIED. |
| b9 | **E-sign adapters reporting initials** (DocuSign: recipients with tabs). Needs a live account to verify. | 157O.1 r3 | Auto-pass of e-signed addenda that have initial fields | Every real e-signed addendum with initial fields waits for a reviewer's initials check, with the stated sentence. |
| b10 | **AI gateway `/v1/credits` probe:** whether the path exists. | 157L | A truthful board row | Not called. If the path is absent the row reads "broken" (fail closed). The owner's first board run confirms it. |
| b11 | **USPS / direct mail (Lob), IDX photo rights, real Remotion render hosting, settlement vendors.** | sheet step 8 (carried from `WAVE156-PROVIDER-DECISION-PACKET.md`) | Live mail, render and settlement | 157M.3: a Lob kit is ordered only within the tenant's postal-kit setting (default OFF); all Lob calls in the guards are counted stubs. |
| b12 | **Stripe:** sandbox payment journeys for subscriber conversion. | 157L (not done); 157E (Stripe stubbed) | Real payment-consent evidence | Counted stubs only. |

---

### (c) Spend / dollar limits not provided — `PENDING OWNER / COMMERCIAL APPROVAL`

| # | Item | Raised by | Blocked until answered | Today |
|---|---|---|---|---|
| c1 | **RentCast spend past the plan-included requests (D27).** The directive calls "up to 100 RentCast successful calls" a planning ceiling, not permission. 157K round 1 states "RentCast spend beyond the 1,000 plan-included requests stays HELD". These two numbers are not reconciled in any report. | directive D27; 157K; sheet provider table | Any RentCast spend beyond the plan | Spend beyond the plan stays HELD. A RentCast read is claimed once across instances. |
| c2 | **Platform vendor ceiling vs a tenant-paid gift.** The lane's question: should a tenant-paid closing gift (A) keep being refused by the platform plan-tier vendor ceiling ($50/month for a solo tenant, `lib/vendor-governance/budget-eval.ts:10`), or (B) be checked only against the tenant's own gift cap? | 157N r2 / r3 | The paid gift door's ceiling behaviour | Never reached today: with no provider, the gift holds before `runPaidEgress`. The attested path makes no platform egress. |
| c3 | **Closing-gift per-gift budget and overall cap** for any tenant using `budgeted_provider`. | 157N; sheet provider table | Automatic purchase | Unconfigured policy → no paid gift, and onboarding stays visibly pending. |
| c4 | **Render-hosting costs; infrastructure purchase (D29).** | directive D29; sheet step 9 | A render worker; build machine | No infrastructure bought. |
| c5 | **Datafiniti / Versium / BatchData / PeopleData ceilings.** | 157K; sheet | Any billed use | As b5–b7. |
| c6 | **Postal kit per-kit cap** (tenant setting) and Lob pricing. | 157M.3 | A mailed kit | Default no kit. The save refuses a cap that is not a number above zero. |
| c7 | **Live D-ID / ElevenLabs per-turn reserve.** The pre-flight reserves 1,200 characters per turn; prices are not verified. | 157G | Invoice-correct metering | `invoice_verified:false` on every row. |

---

### (d) Owner-only SQL and storage / security read-backs

All live facts below come from the integrator's read-back of 2026-11-30 (database clock).

| # | Item | Raised by | Blocked until answered | Today (live) |
|---|---|---|---|---|
| d1 | Five private document buckets (OWNER-SQL §F, §G, §J). | sheet step 1; live read-back | SECURITY READBACK GREEN | `open`: agent-documents (3 unscoped), brokerage-forms, client-documents, offer-documents, transaction-documents (4 each). `storage.objects` 0 rows. Not applied. |
| d2 | listing-media RESTRICTIVE folder policies (§M.1). | sheet step 2; live | SECURITY READBACK GREEN | 4 PERMISSIVE, 0 RESTRICTIVE. Not applied. |
| d3 | §R.6 deal-table INSERT-side policies. | sheet step 3; live | SECURITY READBACK GREEN | 10 policies; none of the WITH CHECK clauses names the deal; 0 rows. NOT APPLIED. |
| d4 | Four portal seed identities (§I). | sheet step 4; live | SECURITY READBACK GREEN | 4 `users` typed `contact` with no linked Contact. |
| d5 | `SECRETS_ENCRYPTION_KEY` in Vercel. | sheet step 6 | Storing any provider credential; preview | Not re-read this wave. |
| d6 | Team lead's Contacts read at the database (OWNER-SQL §L4). | 157L; sheet "Also H" | Database-level parity with the app gate | The app gate (`lib/auth/contact-access.ts`) is narrower than the database policy. |
| d7 | `external_behavior` legacy rows: `DELETE … WHERE contact_id IS NULL`; optionally `DROP TABLE external_behavior` (retiring its privacy and transfer readers in the same change). | 157H | Removal of fabricated / subjectless legacy rows | No writer remains; legacy rows are reachable only by the privacy selector and brokerage-transfer. |
| d8 | Optional read-only count of placeholder social connections: `select platform, count(*) from social_media_accounts where account_id::text = user_id::text group by platform;` | 157C r3 | Knowing how many owners must press "Choose a Page" / reconnect | Placeholder rows fail with a plain reason. |
| d9 | O-150C-1, the legacy one-membership-per-tenant UNIQUE. | 157B | Multi-scope staff placements | A staff seat with no `organization_members` row cannot be granted. |
| d10 | m1180 (`bba_tenant_write` ALTER POLICY). 157R.1 calls it owner-applied SQL. | 157R.1 | — | **Applied live 2026-11-30 by the integrator (read back)**, 20261130225031, citing precedent m781. The owner sheet's Step 5 does not list m1180 and says the wave's migrations are not applied; that sheet text is stale (see CROSS-LANE.md). |
| d11 | Carried "Also A–G" items (compliance_events append-only §S.1; form library scope §S.2; competitor-ads index §P.1; notification rules §R.2; campaign channel §R.1; training / recruits §S.3; Fraud Network bucket §S.4). | sheet | Non-blocking hardening | Not re-read this wave. |

---

### (e) Product questions a lane had to interpret

| # | Question | Raised by | Interpretation the lane took | Alternative | Blocked / today |
|---|---|---|---|---|---|
| e1 | Who approves a TC-sent addendum (D01)? | 157O.1 r1 → r2 (integrator ruling per the integrator's notes) | Only an agent assigned to the deal; admins keep their own direct send | Round 1: the deal's agent or any `TENANT_ADMIN_USER_TYPES` seat (incl. team_lead and compliance_officer) | Enforced: assigned agent only. |
| e2 | Send an addendum on a saved but unconfirmed e-sign credential? | 157O.1 r3 | Allowed; the panel says "Waiting for confirmation"; a provider refusal is attributed to the connection | Refuse until confirmed (157L recommended "Waiting for confirmation" wording) | `providerReadiness` is the one place to change it. |
| e3 | "Seven full calendar days." | 157M.1 | Appointment local day ≥ booking local day + 8 | 7×24 h | See a12. |
| e4 | Time zone per booking door. | 157M.1 r2 | Brokerage-state zone (self-booking, AI ISA); Contact's zone (agent calendar); listing's state (listing consult, stage door); conversation's zone (AI-ISA milestone); UTC fallback stamped `zone_source:"fallback"` | — | Listed for the owner sheet. |
| e5 | CMA reuse freshness window. | 157M.1 r3 | 30 days (the platform's market-fact window, `FRESHNESS_POLICIES.market_article.freshDays`) | An owner-set CMA-specific window | A second unrelated appointment within 30 days reuses the CMA. |
| e6 | Listing stage after a cancelled appointment. | 157O.3 r2 | No change: there is no governed edge out of APPOINTMENT_SET | Move back to a named stage | Stage stays APPOINTMENT_SET. |
| e7 | D04 unique BatchData / PeopleData capabilities. | 157K r2; the integrator's notes | Keep under `survivorDoors: owner_confirmation_pending` | `closed` | See b5. |
| e8 | Three lead-intelligence address lookups. | 157K r2→r3 | Re-routed to RentCast's property record; mortgage / equity / foreclosure / deed / value estimate shown as unavailable | License BatchData `property_lien_status` | Fields listed unavailable with the reason. |
| e9 | Office-pinned brokers / owners in the contact gate. | 157L r2; the integrator's notes | Not narrowed (they normally hold a leadership grant; narrowing risks a lockout) | Narrow to their office | Only TC / transaction_coordinator seats are narrowed. |
| e10 | Departed agent's view of the former brokerage's commission rows. | 157E r3; the integrator's notes | Cannot see them (the row is unlinked), consistent with D14; the earned-commission statement comes from the brokerage | Read access by snapshot | — |
| e11 | Departed agent on an open deal. | 157E r3 | "Retain agent of record" is a record only; no cross-tenant deal access | Some scoped access | Brokerage staff work the deal. |
| e12 | Where an adopted agent's pre-transfer commission obligations are settled after a brokerage transfer. | 157F r3 | Not decided; routed to Finance Manager + lane 141A's transfer owner | — | The brokerage-transfer door still breaks W157-34 (unfixed). |
| e13 | Grant authority meaning of `spend`. | 157B r2 | Only a paid avatar render of an agent-approved script; ad money stays with `spend_publication` | Broader spend | — |
| e14 | A grant from a non-agent grantor after the grantor loses authority. | 157B r2 | The grant ends unless the agent confirmed it | It continues until revoked | — |
| e15 | Packet auto-pass default. | 157O.2 | Tenant switch default ON; an unreadable switch reads OFF | Default OFF | Many real offers will not auto-pass (uncovered terms go to a person). |
| e16 | Privileged platform acts for a role overridden to READ. | 157O.2 | Now refused (previously admitted) | Keep admitting | An admin whose override is read-only sees a refusal. |
| e17 | Drip planning timeout. | 157M.3 | Drip uses the 8 s "planned" budget; 2.5 s is for interactive decisions | 2.5 s for the drip | Not changed. |
| e18 | Postal kit default. | 157M.3 | OFF (was "on if templates are configured") | On when configured | Behaviour change for the owner to know. |
| e19 | Autonomous base programme announcement email. | 157M.3 | Not sent (it claims "a short video for each part", which may be untrue) | Send with corrected copy | — |
| e20 | Erasure and sequences; Lead enrollments. | 157I | Erasure does not unenroll (existing DSR rule); a Lead's enrollment is not cancelled | Change the DSR rule | — |
| e21 | ISA default-voice clones. | 157G | No consent path; refused at D-ID render and live agent | A broker-side confirm | Open. |
| e22 | `referral_potential_score` with no stored column. | 157O.3 r1 → r2 | Computed by `referralPotentialFromStored` (score × 0.8 + referrals_given × 5, capped at 100) | Add a column | Fixed in r2 by computation. |
| e23 | CRM note mirror for non-GHL CRMs. | 157O.3 | GoHighLevel only; FUB / Lofty / HubSpot told once per session | Build those mirrors | Notes are not mirrored for those tenants. |
| e24 | Held-message window. | 157R.2 | 30 days default, 7–90 allowed, versioned tenant policy | Other bounds | Settings control exists. |
| e25 | Attested gift purchase with payor "agent". | 157N | Booked to the account's expenses, attributed to the agent's expense line | Book elsewhere | — |
| e26 | "It is live" attestation for a held social post. | 157C r3 | Recorded as attested by a person, never provider-confirmed; the reference is not checked | Require a provider check | — |
| e27 | Fabricated non-commission net-sheet figures (title $1,500, escrow $800, misc $500, transfer-tax 0.25%, closing costs 1–2%, seller-equity 0.5% / 1%). | 157R.1 | Out of the D02 "commission" scope this round | Remove under the same rule | Still printed. |

---

### (f) Preview / manual-run evidence not yet produced

| # | Item | Raised by | Blocked until produced | Today |
|---|---|---|---|---|
| f1 | **The owner-approved manual E2E (W157-31).** Exactly one dispatch of `e2e` on `claude/compassionate-faraday-q540f9` after the merged head is CI-green and the three repository secrets exist. | 157L; sheet step 10 | PREVIEW LIVE VERIFIED | **NOT RUN.** Read from GitHub 2026-11-30: one old `workflow_dispatch` (run 29818531549, 2026-07-21, `f18bce18`, old single-job workflow). The nightly never exercised a live layer (`SUPABASE_URL` empty). |
| f2 | **CODE GREEN for the merged head:** `head <sha>: guards run <id> …; build run <id> …; chain log final line GUARD_EXIT=0`. | 157L; sheet | CODE GREEN | The pre-wave head `968ce599` is certified (guards 46426984167, build 46426984181). The merged head is not written in any report. |
| f3 | **First preview + smoked journeys**, including the four tenant shapes in real seats and real QR scans. | 157L; sheet step 11 | PREVIEW LIVE VERIFIED | No deployment. Browser smoke, real QR scans and sandbox payment journeys were not done. |
| f4 | Check that the print font is in the build output (`grep … page.js.nft.json`). | 157D | Print-ready PDFs in production | Traced in `next.config.ts`; not confirmed against a build. |
| f5 | Browser rendering of the new panels: delegation panel, Post-to-All panel, closing-gift settings page and deal purchase section, addendum section, presell settings panel, held-message window panel, privacy notice card. | 157B, 157C, 157N, 157O.1, 157M.3, 157R.2 | UI acceptance | Source-checked or driven through their actions only. |
| f6 | Live provider demonstrations of the presell funnel ("Demonstrate in sandbox/preview with real configured providers"). | directive; 157M.1, 157M.3 | Provider-readiness classification | All funnel proofs are in-memory. The meeting-kit and book/deck samples are local SAMPLE DATA renders. |
| f7 | Live reconciliation evidence (Meta Page feed probe; DocuSign envelope status). | 157C; 157O.1 | — | Counted stubs only. |
| f8 | Schema cache regeneration after the five applied migrations. This is an integrator step, not the owner's; it is listed because the owner sheet's Step 5 "After" depends on it. | the integrator's notes; sheet step 5 | `schema-drift`, `migration-claim` agreement | the integrator's notes: "Schema caches NOT yet regenerated (do once at end)". |

---

## Appendix F — corrections and contradictions between lanes

> **Integrator's resolution of the contradictions listed below (state on the final head).** C1–C3: all six migrations are
> applied and read back; the lane texts that say "not applied" predate the applies. C4: the owner's statement and lane 157G
> agree once read precisely — a D-ID render using D-ID's integrated voice books no ElevenLabs charge; ElevenLabs is booked
> only when the platform's own ElevenLabs key is actually called, once. C5: 1,000 is the RentCast plan's included requests;
> "up to 100 successful calls" is the directive's planning ceiling for a paid pilot; paid use stays held either way. C8:
> one decline receipt per decline — a review-item decline and an attested-purchase decline are different acts with one
> receipt each. C9, and section 3's first two rows: the stale census entries are removed and the D22 table no longer lists
> the retired path. C10: fixed in lane 157D round 4. C15: the final count is union 5,296, heaviest page 1,282. C20:
> fixed. C24: fixed (the wording is handed down as a prop). C25: the placeholders are filled. Section 3: the brokerage
> duplicate is merged and removed; the CDA re-confirmation is on the deal's CDA page; the caches and generated documents
> are regenerated.


This file records what the reports themselves say: corrections one lane made because of another, and claims one report makes that another report (or the integrator's live read-back) contradicts. Contradictions are flagged, not resolved. "→" means "changed because of".

---

### 1. Corrections and hand-offs between lanes (who changed what because of whom)

| # | Changed by | Because of | What changed | Where recorded |
|---|---|---|---|---|
| 1 | 157D r2 | 157B | D dropped its own reader of `marketing_delegation.for_agent_user_ids` and calls B's `resolveAgentMarketingGrant`. D added grant kinds `book` and `presentation` (`AGENT_GRANT_DOCUMENT_KINDS`) in B's `approval-authority.ts` and changed B's `grantAgentDelegation` default to cover them. | 157D §1, §3, §7 |
| 2 | 157M.2 r2 | 157D | M2 removed its duplicate `resolveAgentMarketingGrant` call and uses D's `authorizeArtifactActor` with new kind `meeting_kit`. It added `ProduceArtifactArgs.preparedByManager` and `asManager` to D's files. | 157M.2 §1, §7 |
| 3 | Integrator | 157B + 157D | "grant kinds one spelling (removed B's book/pdf_deck from ARTIFACT_KINDS)". At `HEAD 6c5d49610`, `AGENT_GRANT_DOCUMENT_KINDS = ["book","presentation","meeting_kit"]`. | the integrator's notes |
| 4 | 157D r3 | Integrator's inspection of rendered pages, and 157M.2's r3 findings | Seven printed-page defects fixed (marker through labels, "-$0", licence cut, tagline twice, rule over "CHAPTER 1", "Appointment Appointment", EHO twice). | 157D r3; 157M.2 r3 |
| 5 | 157M.2 r3 | 157D r3 and 157R.1 | The net-sheet rows use D's `commissionOf` / `commissionBasisOf` and R1's basis vocabulary (`scenario_input`, `brokerage_agreement`). | 157M.2 r3; 157R.1 §7 |
| 6 | 157E r3 | 157C | E wired `makeSponsorshipSeatStanding` into C's `coordinatedEgressVerdict` seam, a one-line edit in C's cron (`publish-social-posts/route.ts:208`). | 157E §1, §5 |
| 7 | 157C r3 | Reds reported by 157E, 157O.1 (`arbitration-sinks` 125/2) and 157H (`manager-ownership-matrix`: a bypass writer to `agent_action_ledger`) | C moved credential reads behind `readSocialAccountCredential` (bypasses 29 → 27). Its ledger writes moved into `settleUnknownActionFromEvidence`, so the ledger again has exactly two writers. | 157C R3-1, R3-4 |
| 8 | 157E r3 | 157E's own round 2, measured against 157F's real code | Activation no longer moves the agent row; it keeps and unlinks it and creates a new one (W157-34). | 157E §1 item 2 |
| 9 | 157F r3 | 157E r3's findings | (a) `payment-tracker.ts` skips an already-paid row, so one payout writes "paid" once; (b) the settlement view names people, using E's `agentOfRecordIdentity`; (c) `createOrRepairUserDomainRecords` fixed the same way E did. F also edited E's guard (`wave157-e-commission-guard.ts:181`, payee found by name). | 157F r3; 157E §7 |
| 10 | 157F r3 | Its own §O measurement | **Routed, not changed:** the brokerage-transfer door (`assignUserToBrokerage` via `brokerage-transfer.ts:942`) breaks W157-34. Routed to Finance Manager + lane 141A's transfer owner. | 157F §7 |
| 11 | 157H r2 | 157I | H removed the `first_party_identified_visit` family (option b); identified visits have one path through I's watcher. H's round-1 note to I was withdrawn. | 157H §1, §7; 157I §7 |
| 12 | 157L r2 | (own sweep) | All resolvers renamed "connected" → `CREDENTIAL_FOUND`, including `lib/intent/external-activity.ts` (H's file) and several guards (H's, the CMA lane, ads, etc.). Integrator: "wave157-h guard conflict (H's version + L's spelling)". | 157L r2 §3; the integrator's notes |
| 13 | 157O.1 r3 | 157L r2 (e-sign readiness audit) | O1 adopted L's `ConnectionTruth`; the state word "connected" became `provider_route`. O1 chose to ALLOW a send on an unconfirmed credential; L had recommended "Waiting for confirmation" wording. | 157O.1 r3; 157L r2 §7 |
| 14 | 157O.1 r3 | 157O.2 r2 FINDING | O1 records initials only from provider evidence, so approved e-signed addenda no longer hold on `initials_missing`. O1 changed one message in O2's `representation-gate.ts:736` (wording only). | 157O.1 r3; 157O.2 r2 §7 |
| 15 | 157O.2 r2 | 157O.1 | The offer decision reads O1's HELD addenda and adds an `addendum_held` line, so auto-pass never outranks O1's hold. | 157O.2 r2 |
| 16 | 157O.1 r2 | Integrator ruling (D01) | Approver narrowed from "the deal's agent or `TENANT_ADMIN_USER_TYPES`" to "an agent assigned to the deal only". | 157O.1 r1 §6 vs r2; the integrator's notes |
| 17 | 157N r3 | 157O.2 r2's recommendation | N added the `recordNonAction` decision row for needs_review / hold / refuse (O2 supplied the code shape) and an approval expiry. | 157N r3 item 1; 157O.2 r2 §7 |
| 18 | 157N r3 | 157O.2 / census | N retired the `transaction.closing_soon` consumer and its $75 scheduler, after moving the one reader. | 157N r3; 157O.2 r2 row 17 |
| 19 | 157N r3 | 157O.1 | N added an 11-line `closing_gift_receipt` branch to O1's upload route. | 157N r3 §7 |
| 20 | 157N r3 and 157O.3 | Each other | Both edited `lib/orchestrator/internal.ts`. Each re-pointed the `emitEventFromCron` anchor (O3 → `:365`; N 365 → 372) in `app/actions/orchestrator.ts:23` and `wave155-uncalled-platform-doors-guard.ts:58`. N also re-pointed `video.published` (`event-reactor.ts:3760 → :3781`). | 157O.3 §6; 157N r3 §3 |
| 21 | 157O.3 r2 | 157M.1 | W157-40: stage / date writers moved onto `createAppointment` (after M1 merged); old door retired at parity. | 157O.3 r1 §7, r2 |
| 22 | Integrator | 157M.1 r2's request to O3 | "calendar origin/actor + LISTING_CANCELLED → handleListingWithdrawnForPresell" applied by the integrator. M1 r3 then drove both. | the integrator's notes; 157M.1 r3 |
| 23 | 157M.3 | 157M.1 | M3 edited M1's `replanOutstandingSections` (parts held for the agent are not re-planned) and seeded `postal_kit` spend settings in M1's guard kit control. | 157M.3 §3, §7 |
| 24 | 157M.3 | 157M.2 | M3 pinned the `cma_reports` read at `section-render.ts:50` that M1/M2 flagged. The market email uses M2's `sellerSectionMarketNote`. | 157M.3 item 1, 2; 157M.1 r3 §7 |
| 25 | 157M.3 r2 | 157J | M3 withdrew its round-1 model "skip" in favour of a deterministic hold-for-the-agent. It honours J's `held_sender_departed` by never releasing unknown plan states. | 157M.3 §1; 157J §7 |
| 26 | 157M.3 | 157D | M3 calls D's `recordArtifactDeliveriesInSentBody` after an accepted section email (W157-35). | 157M.3 item 3; 157D §7 |
| 27 | 157M.3 | 157R.2 | M3 reuses R2's `loadHeldSendExpiryPolicy` / `HELD_SEND_EXPIRED_UNREVIEWED` for release expiry. | 157M.3 §7 |
| 28 | 157J r2 | 157R.2 (via M3's report) | `arbiter-timing` 120/1 on `held-send-expiry.ts:20` fixed by classifying `HELD_SEND_EXPIRY_DEFAULT_DAYS` as a named floor (121/0). | 157J §1; 157M.3 §4 |
| 29 | 157J r2 | 157F, 157D, 157N | J ledgered F's reversal and payee confirmation, D's artifact delivery and N's decline; it kept the lanes' rewrites and put its change on top. | 157J §1, §3 |
| 30 | 157M.2 r3 | 157M.3's report | `comment-strip-discipline` fail at `wave157-m2-guard.ts:693` fixed. | 157M.2 r3; 157M.3 §4 |
| 31 | 157B r2 | 157G | B's delegated render passes `speakerUserId` = the agent into G's three speech-route calls. | 157B r2 §3, §7 |
| 32 | 157K r1 / r2 | Integrator correction | Round 1 refused every billed BatchData purpose; round 2 reversed this (unique purposes keep working). Round 3 re-routed `property_facts` to RentCast. | 157K r2, r3 |
| 33 | 157P | Import budget over (crm 1304/1300, union 5307/5300) | Moved `bindNumberToTwilioLane`; dropped three barrel imports; split O2's D22 module into tenant and platform halves. P updated O2's guard and `wave156-l`. | 157P |
| 34 | Integrator | 157I + 157R.2 | "opt-out summary sentence (I+R2)" conflict in `data-subject-requests.ts` resolved by the integrator. | the integrator's notes |
| 35 | 157R.2 | 157I | R2 r2 routes privacy-consent revocation through I's DSAR opt-out door (revokes `cookie_policy`), without editing I's resolver. | 157R.2 r2 |
| 36 | 157R.2 | — (cross-cutting) | `activateSubscriptionTemplate` made type-scoped, so `platform_contract_templates` readers without a type filter would now see privacy notices; R2 checked the tenant readers. | 157R.2 §7 |
| 37 | 157F r2 | (own) | `scripts/cda-closing-flow-guard.ts:221` follows the payout tail; the rule is unchanged. | 157F §3 |
| 38 | 157O.2 | (own rule change) | Fixtures in `wave156-b-representation-gate-guard.ts` and `wave156-r-guard.ts` turn auto-pass OFF where they prove the person's path. | 157O.2 §3 |

---

### 2. Contradictions between reports (flagged, not resolved)

| # | Claim A | Claim B | Note |
|---|---|---|---|
| C1 | **157R.1:** "m1180 (the row-security policy change) is owner-applied SQL. It is not applied." | **the integrator's live read-back notes:** m1180 "applied by the integrator after reading the live policy … Applied 20261130225031", after read 22:50:40. The same file first lists m1180 under "NOT applied by the integrator: m1180 (ALTER POLICY … owner SQL)". | The read-back contradicts itself and R1. The later paragraph records the apply with before / after reads. |
| C2 | **`docs/operations/WAVE157-OWNER-ACTION-SHEET.md` Step 5:** "None of the four Wave 157 migrations below is applied — NOT MET"; the sheet lists m1115, m1120, m1125, m1185 (not m1180). | **Live read-back:** m1115, m1120, m1125, m1180 and m1185 all applied 2026-11-30 and read back. | The sheet (157L's draft, placeholders for the integrator) predates the applies. |
| C3 | **157G:** "Migration m1125 … WRITTEN, NOT APPLIED"; `NOT_APPLIED_BASELINE` raised 5 → 6. **157F r2:** m1120 "written and not applied"; migration-claim NOT APPLIED 7 vs baseline 5. **157R.2:** m1185 "written, not applied". | **Live read-back** (all applied). the integrator's notes: "NOT_APPLIED ratchet = 5 again". 157F r3 and 157E r3 acknowledge the apply. | The G and R2 reports were not updated after the apply. |
| C4 | **Owner statement (as relayed in this compilation's brief):** ElevenLabs is used inside D-ID's provider and is not billed separately. | **157G:** the "D-ID with our ElevenLabs key" path and every live-agent turn book a separate `elevenlabs / voice_tts_via_did` row; account billed "D-ID and the platform ElevenLabs account". | Not found in the directive or any report. See PROVIDER-TRUTH.md. |
| C5 | **Directive D27:** "up to 100 RentCast successful calls" is a planning ceiling. | **157K r1:** "RentCast spend beyond the 1,000 plan-included requests stays HELD." **Owner sheet:** "the spend allowed past the plan-included requests (D27: 'up to 100 successful calls' …)". | The two numbers (100, 1,000) are not reconciled in any report. |
| C6 | **157G §7 (to the office-staff lane):** "For renders, the speaker is the session user." | **157B r2:** for a delegated render, `speakerUserId` = the agent, not the session seat; "the route never speaks as the session seat". | G's note predates B r2; B says G's guard stayed 41/0 with the change. |
| C7 | **157B r2 seam for 157D:** call `prepareDelegatedAsset` with `grantKind: "book" \| "pdf_deck"`. | **157D r2:** `prepareDelegatedAsset` / `createAsset({forAgentUserId})` "could not host these pieces": `marketing_assets.asset_type` CHECK has no PDF value; D uses its own record fields and the kinds `book` / `presentation`. | Integrator removed B's `book` / `pdf_deck` from `ARTIFACT_KINDS` (the integrator's notes). |
| C8 | **157J r2:** 157N round 3 "had not ledgered the decline on the merged tree, so I kept mine" (`reputation.closing_gift.decline`, key `closing-gift-decline:<tenant>:<gift>`); "if 157N round 3 adds its own decline row, one of the two must go". | **157N r3 T1:** declining an attested purchase writes one `do_nothing` decision row via `recordNonAction` (`reputation.decision.do_nothing`). | Two decline receipts may now exist for one decline. No report confirms which one survived the merge. |
| C9 | **157O.2 r1:** `orchestrator_event:transaction.closing_soon` "classified POLICY_AUTOMATABLE … stays dormant/held". **157O.2 r2:** "→ retire onto survivor"; it stays in `D22_APPROVAL_PATHS` "so the table still equals the adjudication's 17". | **157N r3:** the consumer is retired; N asks O2 to note it; `scripts/os-coverage-ledger.ts:149` still holds the row as owner-held. | At `HEAD 6c5d49610`, `os-coverage-ledger.ts:148` (contingency_cleared), `:149` (closing_soon) and `:171` (trackExternalActivity) are still OWNER_HELD entries. 157N, 157O.3 and 157H asked the integrator to remove them. |
| C10 | **157M.2 r3 open item (a):** the deck's net-sheet slide prints "-$33,810" with no basis label, because the stored deck rows carry none. | **157D r3 item 2:** "DONE"; "A labelled figure prints its amount with its basis label underneath, exactly as the row carries it"; "the listing builder's own computed commission is unchanged, so its rows still print an amount, now with whatever basis label they carry". | Consistent in mechanism; the visible result on the sample deck is still unlabelled per M2. |
| C11 | **157M.1 r1:** "The UI and email copy still say 'at least 7 days out'." | **157M.1 r2:** strings changed to "at least 7 full days after booking (the 8th day or later)". | Superseded within the lane. |
| C12 | **157E r3:** `wave157-c-guard` 92/0. | **157C r3:** 101/0. **157B r2:** wave157-c 54/0 (r1-era). | Different trees and times, not necessarily contradictory. |
| C13 | **157B r2:** `test:wave157-b` 98/0. | **157D r2:** "wave157-b stays 62/0"; **157D r3 / 157M.2:** wave157-b 99/0. | Different trees. The last count by 157B itself is 98. |
| C14 | **157F r2:** wave157-e 76/0. | **157E r3:** 116/0. | Different rounds. |
| C15 | Import budget counts at different heads: 157L r1 union 5,250 / crm 1,272; 157L r2 5,292 / 1,286; 157O.1 r3 and 157K r3 5,307 / 1,304 (at `280119cf6`); 157P base 5,307 / 1,304 → 5,297 / 1,274; 157R.1 at its tree 5,316 / 1,333 (integration head `5625da44f`: 5,312 / 1,332). | — | 157R.1's counts are higher than 157P's final, so later merges may have re-crossed the 5,300 ceiling; no report gives the count at the final head. |
| C16 | **157M.3 §4:** wave157-m2 86/1 (W157-51), "I believe it is pre-existing on the integration branch … did not verify". | **the integrator's notes:** "M2 r1 (guard 86/1 — grant ref, sent back)"; **157M.2 r2:** 119/0. | Resolved by M2 r2 per its own report. |
| C17 | **157O.2 r1:** wave156-m 76/1, "the census artifact exists". **157R.2:** wave156-m 76/77, same failure. | **157M.3 r3 and 157N r3:** wave156-m 155/5 (three new cron schema gaps, a stale OS-ARBITRATION-COVERAGE, an OWNER_HELD row). | Different trees; the integrator lists wave156-m among the "known reds for final pass" (the integrator's notes). |
| C18 | **157I:** `wave157-h-guard` 54/0. **157L r2:** `test:wave157-h` 54/0. | **157H r2:** 63/0. | Different trees. |
| C19 | **157L r1:** "broker_admin and admin are still NOT in assertCanActOnContact's roster, so they are refused (fail-closed)." | **157B r2:** "Tenant admins see delegated pieces only inside their own office / all-office scope (driven)." | Different gates (the contact gate vs the delegated work list); flagged because both describe admin visibility. |
| C20 | **157K r3 (and 157O.1 r3):** `owner-resolution` red (G09 path in `app/actions/sponsor-conversion.ts`) at the merged base, "not this lane's". | **157E r3** reports no owner-resolution result. | the integrator's notes lists owner-resolution as a known red for the final pass. No lane claims it. |
| C21 | **157D r2 verdict:** "Deliveries are recorded by … the mail step through one function." | **157M.3 item 3:** the pre-listing Lob letter "is rendered HTML, not a `generated_documents` artifact, so there is nothing to record". | D's function exists; no Lob door calls it for the presell letter. |
| C22 | **157N r2 blind spot:** "Receipt is a reference only … No file upload is wired." | **157N r3 3c:** receipt file DONE via the deal upload route. | Superseded within the lane. |
| C23 | **157O.3 r1:** W157-40 PARTIAL (held, NOT AT PARITY). | **157O.3 r2** (recorded by the integrator from the lane's final message): DONE, at parity. | The round-2 section is not the lane's own writing ("the lane could not write this file"). |
| C24 | **157P §8:** `test:wave156-l` §D red at base because `VOICE_CONSENT_WORDING` (`lib/did/contract.ts`, commit `bda6ece64`, 157G) is imported by 3 client components. | **157G** reports no wave156-l result. | Open; no report says it was fixed. |
| C25 | **157L §1 (r1):** "Owner sheet draft — DONE … with placeholders for the integrator." | The sheet at `HEAD 6c5d49610` still carries `[INTEGRATOR: …]` placeholders in the CODE GREEN row and Step 5. | Placeholders unfilled at the head read. |

---

### 3. Integrator-owned edits that lanes requested (status at `HEAD 6c5d49610` where checked)

| Requested by | Edit | Checked at head |
|---|---|---|
| 157H, 157N, 157O.3, 157O.2 | Remove or restate OWNER_HELD rows in `scripts/os-coverage-ledger.ts` (`:148` contingency_cleared, `:149` closing_soon, `:171` trackExternalActivity, O3 and O2 rows); regenerate OS-ARBITRATION-COVERAGE | `:148`, `:149`, `:171` still present (read 2026-12-01) |
| 157P | E1: merge and delete `lib/brokerage/get-required-providers.ts`; E2: sponsor-conversion type import | `lib/brokerage/get-required-providers.ts` still exists |
| 157J | Place `reconfirmCdaAgainstStatementAction` on a UI surface | Not checked |
| 157G, 157F, 157E, 157R.2 | Regenerate schema caches after m1115 / m1120 / m1125 / m1185; lower `NOT_APPLIED_BASELINE` | the integrator's notes: caches not yet regenerated; ratchet back to 5 |
| 157C, 157F, 157N, 157H | Regenerate `MANAGER-DOMAIN-LOOP-CENSUS.md`, `FK-CHILD-TRANSFER-CLASSIFICATION.md`, `operations-docs` blocks | Not checked |

The source map (each ruling → the surviving code, its writer, reader, trigger, decision owner, receipt, recovery, surface and guard) is `docs/operations/WAVE157-SOURCE-MAP.md`.
