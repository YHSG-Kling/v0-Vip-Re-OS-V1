# PUB review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** The publisher's truth rule holds. Seats/levels, held posts and one podcast regression block integration.

**Evidence: SIMULATED.** Gateway and Meta client faked, in-memory database, no network, no live posts. I could not check the provider docs online (no Context7 or web), so the doc judgements below are from memory.

**Must-pass**
1. **X:** PASS. A failed upload sends no tweet (guard §1; b0 §B).
2. **Instagram:** PASS. Video goes as a REELS container, is polled, and ERROR, EXPIRED or a timeout refuses.
3. **Facebook:** PASS. Text goes to /feed, a photo to /photos, a video to /videos. Video is detected by file extension only: an extension-less video URL went to /photos (probe P5, P2).
4. **LinkedIn:** PASS. Media is registered and uploaded first; a missing URN refuses.
5. **Carousels:** FAIL on caps. `publisher.ts:636` lets X take 20 photos (X allows 4): P1 uploaded 5 and posted. `:634` lets Instagram take 20 (docs say 10, INFERENCE): P3 sent 11. The provider then refuses honestly (P2). Mixed media and per-item failures are handled.
6. **TikTok, Google Business, Transistor:** PASS.
7. **Doc citations:** PASS. I spot-checked Instagram content-publishing, TikTok direct-post (including the docs' own spelling `publicaly_available_post_id`) and LinkedIn multi-image, and all are plausible. Exception: the X scope at `oauth-config.ts:64` is `"media"`; X's scope is `media.write` as I recall it (INFERENCE, P1). If X rejects an unknown scope, every new X connection breaks, text posts included. `wave160-pub-guard.ts:207` pins the wrong literal.
8. **Per-channel results:** PASS. Probe P10: "posted to facebook, linkedin. Not posted: twitter (reason)", status `failed`.
9. **Idempotency:** PASS for the cron (claim, ledger, a lost flip replays: P14). Superadmin double-post is **P2, not P1**: it is a person clicking, on the platform's own channels, with no tenant data and no money, and the error text already says "do NOT publish again". It needs a claim on the draft before the provider call (`platform-social.ts:234` publishes; the flip comes after at `:272`).
10. **Seats and levels:** FAIL (P1, OBSERVED). This was already true at base; the lane narrowed it but wrote the remainder into a rule.
    - P6: an agent's self-approved post published to the broker's Facebook Page with no brokerage approval.
    - P7: an agent published to another team lead's Page.
    - P9: a post with no author published to a colleague's personal account, because the check is skipped when `post.user_id` is null (`route.ts:455`).
    - The tenant does come from the session: PASS.
11. **Cron:** bounded retries PASS; an unreadable read returns 500 (P13), PASS; ledgered PASS. Held posts: FAIL in this lane alone. Non-final coordinated holds and unverified-seat skips stay `scheduled` every tick, at the head of a cross-tenant LIMIT 20. Lane lvc's `holdScheduledPost` bounds the coordinated ones.
12. **Fixtures:** FAIL on the label (P2). Both moves are labelled "CAPABILITY MOVED" (`wave160-b0-guard.ts:104`, `artifact-production-guard.ts:72`), which is not one of the allowed labels. Controls are kept.

**Findings**
- **P1, OBSERVED, regression.** In `distribute-podcast-episodes/route.ts` the query now takes scheduled episodes (`:94`), applies `.limit(10)` across all tenants (`:99`), and only then skips the ones not yet due (`:119`). Ten future-scheduled episodes starve every tenant. P15: processed=0 at HEAD, 1 at base. Expected: filter `scheduled_at <= now` in SQL.
- **P1:** the seats and levels failure above. Expected: publishing to a brokerage or team asset needs approval from that level (OI-W160-1), and a null author fails closed.
- **P1, INFERENCE:** the X scope.
- **P2, OBSERVED:** a channel whose outcome is unknown is listed under "Not posted:" (P11, `route.ts:424`). The reconciler also skips `platform=all` posts, so that channel is never resolved (P12).
- **P2, OBSERVED:** a replay after a lost status flip writes a second published receipt (P14: receipts=2).
- **P2, INFERENCE:** default polling (18 × 10 s per step) against `maxDuration` 300 can kill a post mid-publish and leave it stuck in `publishing`.
- **P2:** `test:wave160-pub` is missing from `package.json`, so the guard is not in the chain.

**Cross-lane hunk ownership** (lvc has more cron and coordinated-posting hunks than listed here)
- **Account-ownership check in the cron:** lvc owns it. Its `postingAccountVerdict` covers what PUB's block at `route.ts:451-461` does, plus null authors, brokerage scope, supervisor holds and the YouTube door. Drop PUB's block with a tombstone (two rules for one question is a CLAUDE.md §6 defect) and move PUB's colleague-account case onto lvc's verdict. Neither version requires brokerage approval for `scope==="brokerage"`; lvc should add it.
- **Fan-out:** PUB owns the per-channel results; lvc owns holds. Conflict: lvc silently drops held accounts, so a post to three accounts with one held would read "published". Each held account must go into `channels` as not posted. The select must merge to `id, …, scope`.
- **Reconciler hunks in `coordinated-posting.ts` (~681–768):** PUB owns them. They do not overlap lvc's or nat's (~475–516) hunks.

**Guard runs**
- `wave160-pub-guard`: 51 passed, 0 failed. At base: 8 passed, 43 failed, so it goes red.
- `wave160-b0`: 34 passed, 0 failed.
- `artifact-production`: 74 passed, 0 failed.
- `action-ledger`: 259 passed, 0 failed.

The probe is at `/tmp/claude-0/s/693151051605/scratchpad/probes/pubr/probe.ts`, with its output beside it in `probe.out`.

## r2 re-review (ea1416e93): NOT YET

**Verdict: NOT YET.** I found one new false success, and three must-pass items still fail against today's provider facts.

**Evidence: SIMULATED.** The gateway and Meta client were faked, the database was in memory, and nothing went to the network. My probe is `/tmp/claude-0/s/693151051605/scratchpad/probes/pubr2/rv-probe.ts`, with its output in `rv-probe.out` beside it (cases R1–R30).

**Must-pass**
1. **Caps: FAIL.**
   - X passes: 6 photos are refused before any call (R1). A GIF or video with photos is refused with no upload (R2–R4). A 403 at post create leaves the post `failed` with no receipt (R5, R28).
   - Instagram fails: the cap is 10 (`publisher.ts:688`), so 12 and 20 items are refused (R7, R9); 21 is refused correctly (R8). The lane guard pins the wrong cap (`wave160-pub-guard.ts:308-310`).
   - The 50-per-24h limit is neither enforced nor held: a 51st post went out (R26), and no limit is ever read (R10).
2. **Truth: FAIL.**
   - These hold: the REELS poll (ERROR refuses, IN_PROGRESS defers, no id or no answer reads unknown; R11–R14) and Transistor (draft reads unknown, an unanswered create is never re-created, a duplicate replays; R15, R17, R18).
   - **New P1 (OBSERVED, R29):** a "post to every platform" row where Facebook posted, X had no answer and LinkedIn and Instagram were never reached because the run ran out of time. The reconciler then found the X post and set the row to `published` with no error. `settleFanOutRow` (`coordinated-posting.ts:810`) sees only ledger and log rows, and the skipped channels (`route.ts:372`) have neither. Expected: `scheduled`, naming both channels.
3. **Seats: FAIL in the lane.** R21–R23 are unchanged from r1: posts went out on the broker's Page, another team lead's Page, and (with no author) a colleague's personal account. The cause is `route.ts:469-479`. LVC's `postingAccountVerdict` (lvc `coordinated-posting.ts:1143-1182`) covers all three; the integrator must delete PUB's block. The once-only claim passes: two overlapping ticks made one post (R26 in the probe output).
4. **Video detection: FAIL.** The fix fetches one byte from the file (`publisher.ts:267`) and overwrites any stored kind (`:169`). With the kind marked as video, a CDN that answers octet-stream gets the post refused (R19), and so does a URL that refuses the range request (R20).
5. **Podcast regression: PASS.** Due episodes are filtered in the query (`distribute-podcast-episodes/route.ts:97-98`); the guard's §10 case and my R30 each processed 1.
6. **Logo: FAIL in the lane.** PUB adds no logo check, and `checkBrandCompliance` only searches the text for "competitor_logo" (`brand-compliance.ts:246`). NAT's diff gates draft creation, not this cron (INFERENCE). All PUB keeps is the brokerage disclosures on posts.
7. **Labels: PASS.** These read FIXTURE MOVED (`artifact-production-guard.ts:72`, `wave160-b0-guard.ts:104`) and WORDING MOVED with a control (`podcast-episode-audio-guard.ts:133-136`). The X scope check is stricter. No baseline was raised.

**Other findings**
- **P2, OBSERVED:** a Transistor publish that answers 200 with no status counts as published (`transistor-client.ts:104`, R16).
- **P2, OBSERVED:** two code comments contradict today's facts. `oauth-config.ts:34-36` calls `media.write` deprecated, and `publisher.ts:679` says X allows 20 photos.
- **P2, INFERENCE:** the deadline starts after three sweeps (`route.ts:156`), and downloads and uploads (60 s each) never check it. The 300 s limit can still kill a claimed post and leave it stuck in `publishing`.
- **P2, INFERENCE:** nothing checks image dimensions, so a mixed-ratio carousel is cropped by Instagram yet reported as a plain success.
- **Fixed from r1 (each driven by the lane guard; I re-drove only the first in my probe):** an unknown channel now reads "checking" rather than "Not posted"; a replay writes one receipt; held seats are bounded; the guard is registered; the staff publish takes a claim first; the X scope is `media.write`.

**Guard:** `wave160-pub-guard: 77 passed, 0 failed — SIMULATED` (output in `/tmp/claude-0/s/693151051605/scratchpad/probes/pubr2/rv-pub-guard.out`). It goes green while pinning the Instagram cap at 10.

## r4 re-check (341fdedaf): INTEGRATE

**Verdict: INTEGRATE.** Every must-pass item that failed at r2 now passes at `341fdedaf`. I found one new P2. Evidence is SIMULATED: my own probes, the provider faked, an in-memory database.

**Must-pass, re-run** (the R-numbers moved because I added cases; output is in `rv-probe-r4.out`):
- **X caps: PASS.** Over 4 photos, any mix with a GIF or video, and a 403 at post create are all refused, and none reads as posted (R1–R6, R32).
- **Instagram cap: PASS.** 20 items post, 12 post, 21 are refused before any request (R7–R9).
- **50 per 24 h: PASS.** Instagram's own quota is read before anything is built. At 50 used the post is deferred about an hour and no ledger row is written. An unreadable quota is not sent (R10, R30, R31).
- **Fan-out truth: PASS.** The r2 false success (R33 here) now stays `scheduled` naming LinkedIn and Instagram. The next tick sends only LinkedIn (B4).
- **Media kind without a fetch: PASS.** An unknown file is held with 0 fetches. A record saying "video" wins over a CDN that says octet-stream. Another tenant's record is ignored, and a refused storage or record read is held (R19–R23).
- **Transistor 200 with no status: PASS.** It now reads unknown (R16).
- **Podcast queue: PASS** (R34).

**Additions** (output in `rv-probe-r4b.out`):
- **Disconnected channels: PASS.** Only the unsent channel is named; a confirmed channel that is disconnected still counts as sent. Reconnecting sends only LinkedIn, and a later tick sends nothing (B1–B3).
- **Deferrals: PASS.** Two 429s and then 403s give sends 1,1,1,0, so refusals stop at three and the row is marked `loop_stopped` (B5).
- **Kernel line `action-ledger.ts:519`: PASS.** I searched `lib/` and `app/` for every ledger settle that writes `skipped` with outcome `deferred`, including the computed outcomes in 11 files. Only `publisher.ts:206` does. Blind spot: rows written by triggers or RPCs in the live database. The action-ledger guard: 259 passed, 0 failed.
- **Slide shapes: PASS.** Missing dimensions put a note on the post and its receipt, and the author is told (B8).
- **Reaper: PASS.** A post released by the time budget stays `scheduled` and is not reaped; a post hung in `publishing` for 2 hours is reaped (B9, B10).

**New finding**
- **P2, OBSERVED (B7):** a "post to every platform" row closes after 96 deferrals with no notification to the author; single posts do notify (B6). Its note also says "Still to send: twitter … Closed after 96 tries." The fan-out close at `route.ts:465-485` needs the same `tellAuthor` call. The coordinator's line on this ("the author is told") holds only for single posts.

**Integration items, confirmed as the only gaps:**
- **Seats:** R25–R27 still publish on the broker's Page, another team lead's Page and, with no author, a colleague's account.
- **Logo:** r3 and r4 add nothing on logos.
- **LVC media kind:** LVC's `lib/social` holds no `classifyMediaUrl`. I did not check further.

I did not run `wave159-yn-guard`, which this round also touched.

**Guard:** `wave160-pub-guard: 104 passed, 0 failed — SIMULATED`.

Files are in `/tmp/claude-0/s/693151051605/scratchpad/probes/pubr2/`:
- rv-probe-r4.ts
- rv-probe-r4.out
- rv-probe-r4b.ts
- rv-probe-r4b.out
- rv-r4-action-ledger.out
- rv-r4-pub-guard.out