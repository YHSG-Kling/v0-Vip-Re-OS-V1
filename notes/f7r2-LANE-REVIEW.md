# F7 r2 review (2026-12-30), verdict INTEGRATE

**Verdict: NOT YET.** One money must-pass fails: the AI usage counter does not tie out to the meter. Everything else holds or is a P2, and the fix is small and bounded.

**Must-pass checks** (SIMULATED, driven unless marked)
1. **Sender**
   - Unreadable record stops the send: PASS. My probe made `brokerages`, `users`, `teams`, `tenant_custom_domains` and the SendGrid domain list unreadable in turn; each stopped with `sender_unreadable` and sent nothing. The guard covers `global_settings` and `platform_credentials`.
   - Fallback only after a clean read: PASS.
   - Agent sender only when asked: PASS. Without `senderUserId` the brokerage address goes out even when the agent has a credential (probe control); the agent-owned row is never taken as the brokerage's (guard R4). The dispatcher asks only through `dispatch.ts:1152`.
   - Wrong-tenant id refused: PASS for another tenant's user and team. A user from another tenant who holds a `platform_role` is not refused, but is never used as the sender.
   - Footer from the sending level: NOT VERIFIED (source-read only). The footer is built before the sender is chosen (`dispatch.ts:1056-1109` against `:1152`), so it is always the brokerage's. That is legally the conservative reading.
2. **Secrets**
   - Saved sealed, readers decrypt: PASS. I searched for readers of each newly sealed key and found none missing. The save itself is checked only by a regex in the guard.
   - Older plaintext rows still read: PASS.
   - Partner key left plaintext: not honest, see finding 3.
3. **Showing step**: PASS on all six points.
   - A re-run books once and emails once.
   - Two runs at once give one booking and one email: the row id is derived from the step and the ledger key blocks the second email. That the live ledger has a unique key is INFERENCE.
   - Tenant predicate: at base, the step booked another brokerage's listing; at HEAD it refuses.
   - The request names the agent, replies to them and states the listing's time zone.
   - The listing agent's own email suppression stops the email (probe); the buyer's do-not-call does not block it.
   - Every alert link opens a real route, with a control.
4. **No-agent alerts**: PASS for the sequence step (driven). The portal and public doors are checked by source only.
5. **CDA email**: PASS. Nothing goes to title without a readable document, and the hold files an exception. The link is sealed, tied to the tenant and document, lasts 7 days and opens a 5-minute storage URL. It is a bearer link, not tied to the recipient's identity.
6. **"NOT REAL" calls**: both confirmed.
   - Cap rate: the second store was already tombstoned before this lane (`smart-insights.ts:52-57`). The `capRate >= 6` at `:447` is a recommendation band, not a stored default.
   - Usable persons: `null` is labelled "not measured" (`acquisition-economics.ts:116,199`). The definition needs a blinded match check that nothing runs, so computing it would invent the number.
7. **AI usage rail**: meter equals invoice PASS, and meters are rewritten in place with no gap PASS. One rail: **FAIL**, finding 1.
8. **Labels**: PASS. Each moved fixture is labelled, and the outbound-sender guard gained a control. The f2 mutation now targets the AI ledger read, which is what its scale case drives. At base the guard is 2 passed, 39 failed, as reported.

**Findings**
1. **P1, OBSERVED (money).** The tenant's usage screen (`app/actions/usage-overview.ts:120`), the fair-use cap (`lib/usage/check-cap.ts:102`) and the platform usage report still read `usage_counters`. The invoice now reads `ai_tool_usage`, and the counter's read-then-write (`lib/usage.ts:39-56`) loses concurrent increments. The guard's own fixture shows a counter of 1,240 against 1,740 billed. Expected: all four read `readAITokenLedger`, or the increment is made atomic, plus a test that the screen equals the invoice.
2. **P1, OBSERVED (no double charge), already present at base.** A duplicate event is billed twice. The guard's tie-out passes with both copies counted (`wave160-f7-guard.ts:231-242`). Every ledger row already carries `context_json.request_id` (`lib/ai/cost-tracking.ts:241`), but nothing removes duplicates on it.
3. **P1, OBSERVED (secrets).** The partner key and the Google Ads developer token are still plaintext in `config`, which the a4 guard's own report says a signed-in browser can still read. The fixture should move: the a4 guard should set a test encryption key and assert that the stored value decrypts to the key (control: a plaintext row goes red). The developer token's reader is in `lib/ads/`, so that half goes to lane ads.
4. **P2, OBSERVED.** The F7 guard needs `--conditions=react-server`. With plain `npx tsx` the process crashes with no result line.
5. **P2, INFERENCE.** If ShowingTime is configured and the first run failed both ShowingTime and the email, the re-run returns "sent / already_booked" and nobody was asked (`schedule-showing.ts`, the `integrationApiKey && replay` branch).
6. **P2, OBSERVED.** The request time is "now plus N days" at whatever time the cron runs (my probe printed "7:34 AM CST"). That is not a professional showing request.
7. **P2, OBSERVED.** `lib/showings/dispatchers.ts` swallows the "unreadable" reason (`.catch(() => null)`). It falls to a draft, so nothing unsafe is sent.

**Guard lines**
| Guard | Result |
|---|---|
| wave160-f7 at HEAD | 41 passed, 0 failed |
| wave160-f7 at base | 2 passed, 39 failed |
| My probe | 14 passed, 0 failed |
| a4 | `WAVE159_A4_PASS` |
| outbound-sender | 42 passed, 0 failed |
| e2 | 95 passed, 0 failed |
| yrb | 51 passed, 0 failed |
| f2 | 77 passed, 0 failed |
| a2 | 102 passed, 0 failed |
| maturity (za) | 48 passed, 0 failed |
| cron-dispatch | 35 passed, 0 failed |
| dispatch-recipient-identity | 14 passed, 0 failed |

**Evidence label:** SIMULATED (in-memory database and a fake SendGrid). Nothing was run as SANDBOX or LIVE. The production SendGrid domain list is unchecked; if it authenticates only the platform's domain, every tenant email will now leave from the platform address under the tenant's name.

Files are in /tmp/claude-0/s/693151051605/scratchpad/probes/f7r/:
- probe-f7r.ts
- f7-guard-rs.log
- the base tree at base/