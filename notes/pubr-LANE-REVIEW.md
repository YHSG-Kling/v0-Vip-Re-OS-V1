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