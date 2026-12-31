# Wave 160 integration tracker (rebuilt 2026-12-30 after the container change)

**Integration head:** `7bdd21065`. That is the certified 8d8b12aed, plus m1596 (f2995deec), plus the owner award-scale rule.

**Backup:** `keep/` and every lane are snapshotted to `wip/wave159-UNVERIFIED-backup` by `backup.sh`, every 20 minutes and after each lane reports. The log is `logs/backup.log`.

| Lane | Worktree / branch | Builder (resumed) | Rebuild of | Then finishes | State |
|---|---|---|---|---|---|
| ads | lanes/ads, w160-ads | a814afd1a886de3ab | F5 partial + levels + loop partial (392c9bdb4..cf3484966; f5 32/0) | r7 sent: Google/Meta ads half of F5, KW in full, search-terms proposals, r5, r6A, solo-release proof (social publishing moved to lane pub) | building |
| f6 | lanes/f6, w160-f6 | ae1296226cd578721 | rebuilt fb821a74d; review NOT YET (f6r-LANE-REVIEW.md): P1 seller truth sqft×200, annual report stale value, 10DLC double filing, m1603 needed now and rekey to the agent slot, unconfirmed-booking silent expire; P2 funnel gate order, refused creds, booking door any agent, UTC notice, limits, labels, mutations | r5 sent | building |
| pa | lanes/pa, w160-pa | ac84ef15097cb8875 | loops 7be407ebb, r4 80f42c7c7, r5 9eb72a855..de7327942 (pilot 35/0, hold 22/0); r1–r3 mostly lost; self-graded 20/19/15 | r6 sent: real filled PDFs read back, DocuSign contract tests + SHA pin, countered chain + gate once with adverse cases, restore narrowed check, ledger items, screens to 24 | building |
| pb | lanes/pb | a0ea7ba9f111f10e8 | r6 bd4be35b6: 6 renders RENDERED-OPENED (listing 16.87 s -14.7 LUFS, market 17.80 s -14.1 LUFS); self-grade 16/25 and 17/25; blockers: one-property photo set (owner), music (test ElevenLabs) | r7 sent | building |
| lp1 | lanes/lp1 | aa165e5a54715c2e4 | r5 1adca2d48: prior items fixed; NOT YET: P1 email ask over-blocks, platform-number email ask poisons the platform list, widening refused by the live m1347 trigger (reason immutable, unique phone_digits) | r6 sent | building |
| lp2 (+LG) | lanes/lp2, w160-lp2 | a0ff0f94cd390f345 | rebuilt 7e4da741b | reviewed NOT YET (lp2r-LANE-REVIEW.md): held renewal has no release, unreadable record silent, AI triage on deletion with AI off, late-notice floor not told to counsel; r8 sent | building |
| lvc | lanes/lvc | a576054ae4e7548c8 | r6 544d27234 (lv-comms 196/0, prev head 166/28); TX/FL team-name rows back in the law registry; item 2 partial (inbound-record surface for WhatsApp/RCS) | r7 building: post_brief jsonb + logo wiring; ONE review after r7 | building |
| lvl | lanes/lvl | a6ec612af8d48cf68 | r4 b7b94dd0b: 7/8 must-pass; NOT YET: P1 twin/objectives include agent+team spend; P2 false note, agent cost-per-lead view, pause record | r5 sent | building |
| nat | lanes/nat | ae73645e147591710 | r3 86a61fac9 (healing 115/0, r2 code 100/15); open: 37 live enforce rows with no patterns (bare-name blocks, e.g. 'age of the roof', 'source of income') | r4 sent: patterns-only blocking + logo rule OI-W160-13 | building |
| pub | lanes/pub | a9a1aaccf2307f206 | r2 ea1416e93 (pub 77/0, base 15/62); 4 r1-broken guards green again; guard registered in package.json + shards | re-review running | reviewing |
| f7 | lanes/f7 | a9e699b8fd8ed1175 | 5df3c4572: review NOT YET: P1 usage screen/cap/report read usage_counters, not the ledger; P1 duplicate AI events billed twice; P1 partner key plaintext; dev token routed to ADS | r2 sent | building |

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

- Integrator ruling 2026-12-30 (LP2): a renewal notice delivered late moves the charge so the subscriber always gets the full lead time (annual 30 days, monthly 7) from first delivery; service continues during the hold; counsel question 17 states this.
- Integrator ruling 2026-12-30 (LP1): stop detection stops on any clear revocation (FCC "any reasonable means"), never on a third-party instruction, a channel swap or a time preference; truly ambiguous phrasing stops automated texts and calls and files a person-confirm item. The model never asserts a removal; the fixed template does, after the saved write.

## Cross-lane file overlap (2026-12-30) — resolve at integration
- **STOP vocabulary (OI-W160-10):** LP1 OWNS opt-out-utils.ts, opt-out-writer.ts, check-suppression.ts, inbound-record.ts and inbound-optout/route.ts. LVC owns channel attribution on providers/inbound/route.ts, the platform-number STOP record, previous-holder handling and rank checks. LP1 was told to fold in LVC's compatible STOP edits.
- **Law-rule registry and healing:** lp1 + nat. LP1 owns the calling rows; NAT owns the scopes and the healing runner.
- **Contingency deadlines:** f6 + pa. **Lead magnets:** f6 + lvl. **voice-tenancy / twilio-tenancy / BYO card:** lvc + f6. **providers/dispatch.ts:** lvc + f7. **external-activity.ts:** f6 + f7.
- **listing-landing:** lvl + pa. **seller-open-house:** lp2 + pa. **approval-push cron:** lvc + lp1 + pb. **reel-brand:** lvc + pb. **coordinated-posting:** lvc + nat.
- **manager-registry.ts** (9 lanes), **package.json** (8 lanes), **self-heal-ledger.ts**, the maturity generator and the arbitration and open-loop docs: expected; the integrator resolves these, and the generated docs are regenerated.

## Owner-recovered history (2026-12-30)
- Verbatim: keep/notes/OWNER-PASTE-HISTORY-2026-12-30.md. Per-lane checklists: keep/notes/RECOVERED-LANE-CHECKLISTS.md. Pilot B r4 baseline sheets: keep/artifacts/pb/history/.
- Sent: F7 its original scope plus the sender correction (unreadable = stop); the LVC reviewer the lost TX/FL team-name check; LP2, LP1, ADS, LVL, PA and PB their checklists (REBUILT or MISSING per item).
- Pub overlaps: lvc (publish-social-posts cron, coordinated-posting); nat (coordinated-posting).
- Queued: a counsel-wording pre-clearance pass, run by me with the legal skills once LP1 and LP2 freeze their wording (LP2 drafts 01–11 are lost and must be rebuilt first). It does not change LEGAL READY, which stays NOT MET until counsel signs. COMMS-X follows LP1 and carries the Twilio doc facts in its brief.

## OI-W160-12 (owner, 2026-12-30): an agent may pay
This REVERSES the interim hold: the ADS addendum and LVL review finding P1 'agent payer accepted in a brokerage tenant'. ADS and LVL were told. At integration, add OI-W160-12 to WAVE159-OWNER-ITEMS.md with OI-W160-1..11.

## Queued for LVC (send with the LVC review's fixes)
- From the PUB review: lvc's `postingAccountVerdict` is the ONE survivor for "may this seat publish to this account". Add:
  - a brokerage-scope asset needs brokerage-level approval, and a team asset needs that team lead's approval (OI-W160-1);
  - a null author fails closed;
  - a colleague's personal account is refused.
  The cases are PUB's probes P6, P7 and P9 (probes/pubr/).
- Fan-out conflict: a held account must appear in `channels` as "not posted, held", never silently dropped. The select merges to `id, …, scope`.
- At integration: delete PUB's `route.ts:451-461` block, with a tombstone naming lvc's verdict at file:line.

- 2026-12-30: the queued LVC items were SENT with r6. LP1 got 5 STOP items (WhatsApp scope, known-contact dedupe, named-channel precision, a texting-scoped reason, the inbound-optout merge). At integration, take LP1's STOP files; merge `providers/inbound/route.ts` numberKeyedStop by hand.

## Integration merge tasks (NAT and LP1)
- Merge NAT's `split-state-zones.ts` onto LP1's `state-zones.json` + `zonesForState` (one table, §6). Fix the Michigan spelling and tombstone NAT's file.
- `loadTenantJurisdictions`: LP1's two new reads must set NAT's `unread` flag (fail closed).

- 2026-12-30: CONFIRMED gap: no lane writes `ad_campaign_id` into ad links, while LVL reads it (paid-source-owner.ts:49). Assigned to ADS: one destination builder in ad-destination.ts. Live check: contacts.agent_id is nullable; leads has source_page_url and utm_campaign, no metadata column.

## Migration numbers (checked 2026-12-30)
- m1602: LP1, sms_stop reason. Apply, then regenerate check-vocabularies.
- m1603: F6, one live listing appointment (being rekeyed to the agent slot).
- m1604: COLLISION between F6 (home-value provider model) and LP2 (acceptance receipt names the person). At squash, renumber LP2's to m1605 and update every reference to it.

- PUB r2 provider facts: the builder's doc read says X allows 20 photos, Instagram 20 carousel items, and `media.write` is a deprecated alias of `media`. The code keeps the conservative 4, 10 and `media.write` (fail closed: it only refuses posts the provider might accept), each marked "verify before live". Add to the owner items next to the X scope line: verify the caps and scope in each provider's developer console before live.
- PUB to LVC: the holdScheduledPost check path must defer scheduled_for (sent to LVC).

- 2026-12-30 live check: listing_media has 0 rows, and no listing has >=6 entries in listings.photos, so no one-property photo set exists in the demo DB. Owner decision asked.

- 2026-12-30 LIVE DEFECT (pre-existing on main): `social_posts.post_brief` is TEXT, so every PostgREST `post_brief->>key` filter is refused with 42883 "operator does not exist: text ->> unknown". Verified live. Readers: asset-manager-actions.ts:585, agent-delegated-work.ts:217/586/857, coordinated-posting.ts:417. Live table: 3 rows, 0 with a brief. Fix: a migration to jsonb, plus an audit of every reader and writer (string briefs become jsonb strings; check JSON.parse callers). Assign to LVC after r6 (it owns coordinated-posting).
- OI-W160-13 logo rule: NAT r4 builds the gate rule and the census; PB, ADS and PUB consume resolveBrandContext.

- LVC integration steps: add whatsapp_stop and rcs_stop to LP1 STOP_REQUEST_SOURCES (active-representation.ts). In the fan-out, keep PUB r2's channels array and push LVC's held entries into it. Replace PUB's inline 15-minute defer (route.ts:228-229) with holdScheduledPost. Switch sms-inbound.ts:55 to sms_stop after m1602.
- LVC Texas rule source: Cornell LII copy, not the official site. The reading that bans 'realty', 'brokers' and 'real estate' needs counsel; add it to the counsel list.

- Pilot B demo house (fictional, AI-generated on the ElevenLabs TEST account, flow gUAzJPHROig7cUh1UFnr): 3 images done (01 front twilight, 04 great room, 10 aerial) in keep/artifacts/pb/demo-house/raw/. The free plan's DAILY image limit is reached; the remaining 7 (rear pool, entry, kitchen, dining, primary bed, primary bath, office) need tomorrow's reset or a plan upgrade (owner). Music bed (listing) generating, 450 credits. Credits used today: 3 images x 291 + 450.
- Process: write the review file BEFORE sending the fix list (two builders resumed before the file existed).

- 14:45Z: every agent was stopped by the 5-hour usage limit at once (12 parallel). Lean mode is on, with at most 3 agents at a time. Wave 1 resumed: PB (render with 7, owner), F7 r2, LP1 r6 report. Parked, work saved in backup 502d7fe14: ADS, NAT (r4 A committed c2459c9b3, m1606 written), LVL, LVC, PA, and the reviews of F6 r5, LP2 r9 and PUB r2.
- Migration numbers now: m1602 LP1, m1603 F6, m1604 F6, m1605 LP2 (renumber), m1606 NAT phrases.
- LP1 r6 5affe9ef3: lp1 186/0 (1adca2d48: 165/21), suppression-everywhere 36/0. Open: the voice-drop refusal case, inbound opener 'your real estate office'. Focused re-review queued after the LP2 review.
- F7 r2 54c57a798: f7 50/0 (base 2/48), a4 304/0, f2 77/0, outbound-sender 42/0. Open, for the F7 review to judge: only generateAIResponse writes request_id (other AI writers can still bill twice); the DB view v_brokerage_ai_quota still reads usage_counters; the usage screen, quota card and entitlements panel are source checks only; the F7 guard is not in the chain shards. F7 review queued next.
- F6 r5 review: NOT YET. P1: m1603 misses blank-status rows (live: calendar_events.status nullable, no default; the seller page writes no status). r6 sent, lean.
- LP2 r9 review: INTEGRATE with P2s. r10 sent, lean: retry a refused pause plus one corrected email; chunk the ids by 100; labels on 9p/9w/r4 PENDING OWNER RULING (rule: a renewal notice that can only arrive late pauses the renewal at once). Ask the owner before integrating.
- F6 r6 497a5f502: INTEGRATE (f6 121/0; m1603 local Postgres probe refuses every second booking, control re-books after cancel). Migrations m1603 and m1604 to apply at integration.
- LP2 r10 7a720200b: lp2 152/0. PENDING OWNER RULINGS: 9p (a notice that can only arrive late pauses at the first attempt), 9w (an undelivered MONTHLY notice holds the charge too), ai-by-your-side r4 (a platform-lane ticket consults the tenant's AI gate). Quick re-check running.
- LP2 r10: INTEGRATE (re-check: lp2 152/0, probe 8/0). Waiting on the owner's rulings for 9p, 9w and ai-by-your-side r4, then relabel them RULE MOVED BY THE OWNER at integration.
- F7 r2 54c57a798: INTEGRATE (f7 50/0, a4 304/0). Integration item: LIVE check shows v_platform_margin depends on v_brokerage_ai_quota, which still counts usage_counters, so the platform margin view is off the one rail. Write a view migration (after m1606) so v_brokerage_ai_quota reads the AI ledger, de-duplicated by request_id; check v_platform_margin's readers. P2: the fair-use check pages a month of ledger rows on every AI call (latency); a concurrent showing replay can ask the listing agent twice. The ADS dev-token seal is still open.
- LP1 r6 5affe9ef3: INTEGRATE (lp1 186/0, suppression-everywhere 36/0). P2: the voice-drop refusal has no case; the inbound opener with no brokerage name. LVC owes the sms_stop writer (m1602 is a no-op until then); a platform STOP is still recorded as explicit_opt_out, which also blocks email.
- OI-W160-14 decided (owner-delegated): 9p approved; 9w narrowed (hold a monthly charge only on a price/terms change or a trial/promo ending); ai-by-your-side r4 approved. LP2 r11 (9w narrowing plus relabels) runs in the NEXT free slot. Counsel list: the renewal-notice rules for B2B subscribers.
- ADS r7 4747c9fd3: F5 97/0 (base 67/30), KW 17/0, probe-money 18/18. Open: TV has no QR tag, end-card logo or logo hold; video Meta ads don't publish; ctv-campaign.ts:1025 hard-codes passed:true (check fail-closed); screen ~21/25. Review queued next (LP2 r11 took this slot first).
- NAT r5 dd6b82585: healing 121/0, gate 27/0, brand census 28/0 (census derived from calls: 54 modules; 37/37 judged covered; 8 excluded with reasons). FIXTURE MOVED with held controls: wave157-b, e2, qn, k3, y1a. Review r3-r5 queued.
  - Logo-rule paths for other lanes. PB (next round): assistant-faces.ts, persona-variant-post-pass.ts, plan-asset-readiness.ts, render-composition/route.ts, app/v/[slug]/page.tsx. PUB: social-publishing.service.ts, coordinated-posting.ts. ADS: ad-creator.ts is invisible to the census (fix in the ADS review).
  - Open: site, team, agent and listing pages publish without a logo (hold them, owner rule); token-based detection; no route tests for the lead-magnet and video holds; m1606 not applied.
- LP2 r11 0c9a09152: lp2 156/0; OI-W160-14 applied; new renewal receipt on invoice.paid. OWNER ITEM: check Stripe's automatic customer-receipt setting so receipts are not doubled. Not handled: a change in written terms with no price change. Quick re-check running.
- LP2 r11: INTEGRATE (re-check 156/0). P2: no double-delivery case for the receipt; a receipt with no matching row is skipped with no alert.
- Ready to integrate: F6, F7, LP1, LP2. Reviews running: ADS r7, NAT r3-r5. PB rendering. Still parked: LVL r5, LVC r6/r7, PA, PUB review.
- ADS r7 review: NOT YET. P1 fair-housing: the AI brief passed 'Great For Bachelors' and 'away from the inner city crowd'; the publish check scans only primary_text, and editAdPlan is unscanned. P1: the ChatGPT ad has no logo or hold. P2: the approval panel uses the raw brokerage logo; a team lead can edit another team's agent plan; adLoopItems is unscoped; f5:499 scans raw source; f5:529 checks only that the bytes changed. r8 sent.
- NAT r5 review: NOT YET. P1-a: ad creatives are never held for a missing logo, and lib/ads is not in the census (routed to ADS r8 item 4 plus the NAT census). P1-b: the listing plan is held only when the seller opens it, so the agent never sees the hold. The census is token-based, which is a blind spot. P2: the military pattern flags 'veterans day'; the tenant site publishes without a logo; pre-existing: 'active adult community' blocks and a bare 'familial status' blocks outbound. NAT r6 sent.
- NAT r6 re-check: NOT YET (za red from the lane's line moves; the census misses a bare publish with no hold; the read error at marketing-agent-actions.ts:133 is ignored). r7 sent.
- ADS r8 c1eeb7b5e: f5 112/0, probe 19/0, but it blocked ALL medium hits; rejected (see RULINGS). r9 sent: revert, add hard patterns in the survivor list, ChatGPT logo composite, TV script scan, refusal cases. MERGE NOTE: ADS and NAT both edit the national fair-housing pattern list.
- PB r7 renders (4a3866c14): listing 16.9s and market 17.8s, LUFS -14.5/-14.0, demo label on every frame. Integrator viewed them: kitchen and aerial missing; 9:16 has a dark band under the photo; header clutter; the market video is all text and shows 'No prior period on file'; overlap at frames 402-426; the /book and /rsvp QR targets have no page. Self-grade 20 and 17. r8 sent (render quality + QR routes); approval/edit proofs moved to r9.
- ADS r9 re-check: fair housing PASS and all P2s fixed. P1: with no logo, the ChatGPT CSV keeps the bare photo (chatgpt-campaign.ts:299). P2: 'tucked away from the city crowds' is refused. r10 sent.
- ADS 31f6f4100: INTEGRATE (f5 123/0, kw 17/0, persona 97/0; the ChatGPT no-logo image is null; crowd row narrowed; the invented label removed). P3: a no-logo ChatGPT ad with a photo still warns 'verify the image is square'. Counsel: the religious subdivision-name disclaimer path.
- Integration TODO: wave160-f5-guard.ts:157 says 'RULE CHANGED (KW review P1-1)' but its own text says 'no assertion changed; fixtures carry an approved plan', so relabel it FIXTURE MOVED at squash. Before squashing ANY lane, grep each lane diff for labels outside the allowed set (RULE CHANGED, RULE MOVED without BY THE OWNER, and similar).
- NAT r7 2160bd109 re-check: za, census and read-error PASS. P1: the noLogo switch publishes a public_marketing image with no logo. Labels on wb/wj/yb must be RULE MOVED BY THE OWNER (OI-W160-13). P2: a broken logo URL counts as a logo. r8 sent (noLogo allowed only for MLS-clean images).
- LVL r5 5e6054ee3: 155/0 (base 140/13). r6 sent: route by ad_campaign_id whatever the landing page, raising instead of a silent brokerage fallback; filter roi-calculator/ad-manager/deliberation spend reads. Then ONE review.
- LVL r6 89f800868: 161/0 (base 152/9). Routes by tag on any page; unreadable tags raise; roi-calculator and deliberation filtered; ad-manager left unfiltered on purpose. Open: copied-link abuse; four unreviewed reads. Review launched.
- LVL r6 review: NOT YET. P1: a copied tag routes organic leads to an agent (no click id or date check). P1: the autonomous budget shift (ad-manager.ts:557) moves agent-paid budget with no human. P1: in a team-plan tenant, agent-paid spend is visible to other agents. P2: kernel/ads.ts:776 second filter; cross-referral CPL; ad-manager:190 scale proposals; three deleted checks without labels. r7 sent. MERGE NOTE: LVL edits ad-manager.ts:190/557, which ADS also edits.
- NAT r8 a789de645: brand guard 63/0; noLogo allowed only for MLS-clean images; a broken logo fails closed. Red: os-coverage-ledger and wave156-m (checkContentCompliance lost its derived owner). r9: find the cause, no baseline.
- LVL r7 a349a8182: 180/0. Copied tags need a click id and the campaign window; budget shift refused, with a proposal to the payer; privacy fixed. r8: notify the payer; exact label wording; open-loop item reconciling attributed leads against platform clicks (a typed fbclid is the residual). Re-check after.
- LVL r8 2ca554b9a re-check: everything passes except P1: payer-paid budget proposals can only be approved by finance admins (command-center.ts:52), and a broker's approval raises spend on the agent's account. r9 sent (payer-only approval through approval-authority; a broker may only pause).
- NAT r9 97d0aa8ac: ledger green, but the logo check became a plain server fetch of a tenant URL (an SSRF surface, no DNS check). r10: validate by our storage path only; external URLs are held and never fetched.
- PB r9 part 1 bab3d32ca: 116/0; scripts written from the template (the model writer needs a key); splice removed (r8 listing renders invalid); test:video-assembly fixed. Part 2a sent: demo path in the product route (demo tenant only, label forced, unpublishable); richer no-AI template from listing facts (60-70 words). Then the integrator makes the TTS, then the route render.
- NAT r10 58ae69f82: logo validated from the brokerage-assets bucket; external URLs held with no request (brand 67/0, ledger 189/0, 156-m 79/0). LIVE: 2 brokerages and 1 team, 0 logos, so no external logos are stranded. r11: team logo upload (reuse the brand uploader; team lead for own team, admin for the tenant). Then a final review of r8-r11.
- LVL r10 4f6feb3c8: INTEGRATE (193/0). Tiny r11: render the payer's waiting changes above the ads feature gate (P2 dead end); the integrator checks the diff, no further review.
- LVL 5bba44902: INTEGRATE (196/0); the integrator checked the r11 diff (payer proposals read above the gate with session ids only).
- LVC r7 6d7236f32 + 4f98c31c2: 221/0 (base 202/19). m1607 post_brief jsonb (renumbered); sms_stop writer; logo on coordinated posts. Review launched.
  - Integration items:
    - amend LP1's m1602 to also allow whatsapp_stop and rcs_stop, then map them per channel;
    - merge LP1's matching sms_stop lines;
    - apply m1602 BEFORE the code ships, because the fallback writes a permanent explicit_opt_out;
    - check for a double logo;
    - NAT's gate needs teamId (sent to NAT r12).
- OWNER 2026-12-30: lean mode relaxed for the final step (quality first; about 77% of the weekly budget used, renews Sunday).
- PB r9 part 2b 3cf9b686e (134/0): spoken-text step + supplied voiceover path. The integrator generated the TTS: listing 33.07 s, market 20.04 s (SANDBOX). Part 3 sent: outro redesign in the product, listing VO button, renders r9 via the route.
- LEGAL lane started (lanes/legal, w160-legal from LP2 0c9a09152): v2026-12-30 cleared set + 00-CLEARANCE-MEMO (questions, in-product strings, owner variables, residual risks). Integrate after LP2.
- NEXT after PB: a VIDEO-STUDIO lane covering the whole video creation journey (create, script approve, voice, render status, outputs, publish hold), screens scored against 24/25.
- LVC review r7: NOT YET (lvcr7-LANE-REVIEW.md). LIVE check: the unique phone/email indexes exist; CHECK name = platform_suppression_list_reason_check; the m1347 trigger refuses any reason change. r8 sent:
  - m1608 reason may only WIDEN (sms_stop → explicit/litigator/tcpa), and the writer updates on 23505;
  - WhatsApp and RCS STOPs keep sms_stop (scope = all automated texts and calls, conservative per the FCC 2024 revocation rules);
  - double-logo marker; video mime type; simulator error; label nit.
  - INTEGRATION CANARY: after merging NAT and LVC, a social-publishing image post with no logo must be HELD by the REAL gate (NAT's runComplianceGate takes mediaUrls and platforms).
  - Apply order: m1602 → m1607 → m1608, and m1602 before the LVC code ships.
- NAT r12 2bde66b1c: brand 79/0; team-lead brokerage logo only on team/solo tiers; gate team logo. migration-claim red (8 unapplied vs a limit of 7): it clears when the integrator applies migrations; the limit was not raised. Final review sent to ad07313ac65ba4a45.
- LVC r9 544cf5cdd: 238/0; m1608 widening set (sms_stop/federal_dnc/spam_complaint → explicit/litigator/tcpa; terminal), probe 9 widen / 31 refused. Re-check sent to aa3b66eee5cd0c19b.
- NAT final review r8-r12: NOT YET. P1: the MLS regen cron sends noLogo, not mlsClean (route.ts:130). P2-a: a logo path may point at another tenant's folder. P2: the office broker is undriven; fixture wording. r13 sent.
- LVC r9 re-check: INTEGRATE on conditions (apply m1602 → m1607 → m1608; the NAT gate canary with each sender's team logo). Two P2s fixed now, not carried (quality first): one reason-scope map shared by writer, reader and trigger; one logo per picture, including carousels. r10 sent.
- Owner item RESOLVED to an exact step (Context7, Stripe docs: docs.stripe.com/receipts, /invoicing/send-email): Stripe emails a subscription-payment receipt ONLY when Settings > Business > Customer emails > Payments > "Successful payments" is ON.
  - The OS sends its own branded renewal receipt on invoice.paid (LP2 r11, which includes the amount the owner required).
  - OWNER ACTION: turn OFF "Successful payments" there, and leave "Send finalized invoices to customers" (Settings > Billing > automatic) OFF, so a subscriber gets one receipt. Add this to OI-W160 in WAVE159-OWNER-ITEMS.md at integration.
- LVC b311fdffc: INTEGRATE (252/0). The integrator checked the r10-r11 diffs: one reason-scope map; one logo per picture; the carousel logo is verified from our storage before render, and held otherwise.
  - Merge notes:
    - lib/branding/logo-readable.ts was copied from NAT 2bde66b1c; take NAT's r13 version (tenant-scoped path) and keep the call signature (logo, brokerageId);
    - residual: a render-time image error after a readable pre-check would still mark the slide (low; same storage object);
    - real-render canary at integration.
- PROVIDER FACTS (Context7, official docs, read 2026-12-30):
  - X: a post carries up to 4 photos OR 1 GIF OR 1 video (docs.x.com/x-api/posts/create-post). The OAuth2 scope for POST /2/media/upload is media.write (docs.x.com/x-api/media/upload-media). The video cap follows the poster's Premium status: 20 min/8 GB by default, 125 min/16 GB with Premium. A 403 at post create must be handled.
  - Instagram: carousels hold up to 20 items (developers.facebook.com/documentation/instagram-platform/content-publishing), cropped to the first image's aspect ratio (default 1:1). 50 published posts per 24 h per account; a carousel counts as 1.
  - So PUB's X cap of 4 and media.write are correct. The Instagram cap can rise from 10 to 20, and the 50-per-24h limit must be enforced.
- NAT b27cf4300: INTEGRATE. The integrator checked the r13 diff: the cron sends mlsClean; ownsLogoPath limits paths to the tenant's own and own-team folders, platform/ only when there is no tenant, failing closed; brand 87/0 (4 red with the fix reverted). migration-claim clears at apply.
- PA review launched (88e25b4b9), with the DocuSign facts (HMAC headers 1..N on the raw body, retries, the 25 MB payload, the 100-char subject). Running: PB part 3, LEGAL, PUB r2 re-review, PA review.
- PUB r2 re-review: NOT YET (pubr-LANE-REVIEW.md r2 section). r3 sent:
  - Instagram cap 20 with both edges asserted;
  - the 50-per-24h limit deferred with a reason;
  - P1 fan-out truth: every channel judged, and a skipped channel keeps the row scheduled;
  - media kind without a fetch, as ONE helper lib/social/media-kind.ts (LVC's inline coordinated-posting.ts:362 switches to it at integration);
  - Transistor 200 with no status reads unknown;
  - the comments;
  - the time budget;
  - the mixed-aspect warning.
  - Integration items:
    - delete PUB route.ts:469-479 in favour of LVC's postingAccountVerdict, with a tombstone;
    - wire NAT's gate logo hold into the PUB publish cron;
    - the real-gate canary covers BOTH social-publishing.service (LVC) and the PUB publish cron.
- PA review (88e25b4b9): NOT YET (par-LANE-REVIEW.md). LIVE read: transactions status/deal_type vocabularies; the only unique key is one-per-offer; 2 rows, 0 listings with 2 open deals. r7 sent:
  - m1609 partial unique (brokerage_id, listing_id) on the seller/dual side over open statuses, and a 23505 → backup;
  - spouse and homestead joinder (FL, TX, community-property states), as one constant with citations;
  - the counter signer button, refusing when signers are missing;
  - backup activity; multiple webhook secrets; lateness by signedDateTime plus envelope expiration; the name matcher; includeDocuments false (413).
  - At squash: relabel 613d9018d and f9f1d2643 FIXTURE MOVED.
  - Ask LEGAL to confirm the spouse-joinder list.
- PUB r3 fb63e87c1 (pub 91/0, r2 74/17, base 15/76). r3b sent: a disconnected fan-out channel must be judged; deferrals must not spend the 3-attempt cap; mark slide shapes as unchecked; the reaper must not touch released posts. Then re-review with a35af40201e56846e.
- PA r7 9a3d68d73 (pilot 119/0, base 101/17). The integrator checked m1609: it is correct. r7b sent: every counter signer is required via signature-completeness; unknown marital status in a joinder state holds; a setup note on whole-day expiry; screens at 360/768/1280 for an independent 24/25 score.
- PUB r4 341fdedaf (pub 104/0; action-ledger 259/0; one-line kernel change in action-ledger.ts:519, so a skipped/deferred re-claim adds no attempt; the post closes after 96 deferrals). Re-check sent to a35af40201e56846e.
- PUB r4 341fdedaf: INTEGRATE (independent re-check; R1-R34 plus B1-B10 pass). P2 B7 (fan-out close at 96 doesn't notify the author) sent as r4b, along with running wave159-yn-guard. Integration items: the seats verdict (delete route.ts:469-479 block), NAT's logo gate on the publish cron, LVC to lib/social/media-kind.ts.
- PUB r5 b259172cd: INTEGRATE (pub 105/0, yn 13/0, action-ledger 259/0); the integrator checked the fan-out close notification diff.
- INTEGRATION batch 1 started (builder ae243277ac61c914e), worktree lanes/int, branch w160-int, from 7bdd21065. Brief: keep/notes/INT-BRIEF.md. Log: keep/notes/INT-LOG.md.
  - Order: F6, F7 (+ m1610 view file), LP1, LP2 (m1604 renamed m1605), ADS, LVL, NAT, LVC, PUB.
  - Then the canaries C1-C5 in wave160-int-canary-guard.
  - Batch 2 later: PA (m1609), PB, LEGAL (on LP2).
  - Migration numbers found: f6 m1603, m1604; lp2/legal m1604 (collision, renamed m1605); nat m1606; lvc m1607, m1608; pa m1609.
- INT progress: F6 4f292c7a6, F7 47a44d001, LP1 24c940a77, LP2 182937baf (m1605), ADS ac79bceda, m1610 c45a764d9. Stopped at LVL on an ad-spend visibility conflict; the integrator ruled (RULINGS.md, under §5) that spend goes to whoever paid; resumed.
- INTEGRATION FINDING (LIVE): ai_tool_usage.context_json is TEXT and Postgres has no ->> for text. So F7's ai-overage.ts:228 PostgREST select (context_json->>request_id) and m1610's view would both fail live; the in-memory guard is blind to column types. Fix sent to the int builder: contextKey (cost-tracking.ts:332) in JS; pg_input_is_valid plus a ::jsonb cast in m1610; a guard scan with a positive control.
- m1610 BEFORE (LIVE): v_brokerage_ai_quota cols = brokerage_id uuid, brokerage_name text, plan_tier text, token_limit int, soft_threshold numeric, tokens_used int, percent_used int, quota_status text, period_start ts, period_end ts; security_invoker=true; both brokerages tokens_used 0, ok. v_platform_margin reads quota_status and percent_used. ai_tool_usage: 23 rows, 0 this month.
- LIVE DRY RUN (rolled back, readback confirms nothing changed): m1602, m1603, m1604 (F6), LP2's acceptance receipt (m1605), the m1606 precondition (37 patternless rows matched), m1607, the m1608 precondition (after m1602), m1609. All executed. Not yet dry-run: the m1608 function body and the m1606 UPDATE itself (apply runs their own assertions); m1610 waits for the text-column fix. Apply after the int tree settles, in order m1602 → m1610, each with BEFORE/AFTER, then regenerate the vocabulary cache (CHECKs in m1602 and m1604).
- LEGAL d415cee67 (backup 498e7931f): the v2026-12-30 set (12 docs, Document IDs -R2) is served. l 262/0, legal-packets 133/0, subscription-acceptance 53/0, y9 55/0, lp2 156/0.
  - Memo: 196 answers; 35 product strings (apply B-20/21/22 first; B-22 stops activation of a text with blanks); 33 blanks (26 owner, with defaults).
  - Top risks: NY GOL 5-903 certified mail; 47 CFR 64.1200(b)(3) toll-free for prerecorded marketing messages, reconciled as one shared platform line (marketing only), matching OI-W160-7; only FL calling hours verified; IL BIPA schedule vs "keep no clock"; audience-upload opt-out; fair-housing religious names.
  - Label used: "RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording)" on the draft-banner checks, each with a control. NEEDS INDEPENDENT REVIEW before integration, especially: nothing reads as binding before the owner's approval rows.
  - Spouse joinder sent to PA r7b (two triggers, homestead and community property, plus dower; attestation as a fact).
  - Tools: Descrybe needs re-auth; Legal Data Hunter hit its free daily limit (resets 2026-12-31 03:24 UTC; pricing legaldatahunter.com/pricing).
- LEGAL review: NOT YET (legalr-LANE-REVIEW.md). P0: B-22 is not implemented, so a text holding blanks binds once approved. P1: approval is not tied to the promised behaviour (02 annual notices; 03 voice-model destruction, B-31); 'with licensed counsel' strings remain; receipts taken while not binding count after approval. P2: 09 A7 toll-free hold missing; B-14 hardcodes 8 pm; earlier versions not readable in the product; 10 §3 promise unenforced. r2 sent.
- TZC lane (owner 2026-12-30, county calling hours) launched on w160-tzc from int 3dfc6c4d5; sources in dl/tz (49 CFR 71, Census ZCTA-county 2020). LEGAL r2 told: B-14 wording follows the county rule; reconcile with OWNER-PASTE-HISTORY (10 items).
- TZC 189b514aa: 1,170-county table from 49 CFR 71; generated ZIP map 75,595 B; tzc 52/0; lp1 186/0, lv-comms 252/0, law-rule-healing 124/0, milestone-seeder 42/0, tw 196/0. Corrected cases: Goodland 67735 strictest (touches Cheyenne Co.), Ontario 97914 strictest (Malheur split), Culberson Central. PO-box ZIPs now strictest. RED ON INT BASE: wave159-al 258/1 (TR2c task assignees) at 3dfc6c4d5 too; must clear before the chain. Independent review launched.
- TZC review NOT YET (tzc-LANE-REVIEW.md): county table 1,170/1,170 match; 9,895 ZIP pairs 0 less strict; P1 hold wording names the opening zone not the closing zone (call-compliance.ts:80,86,92; guard :126 asserts it); P1 ZIP edit keeps mailing_address_verified (crm.ts:1140); P2s. r2 sent.
- TZC r2 5eff62bc5: tzc 75/0; 17 neighbour guards unchanged; changed-address unverify on 4 writers (crm, capture, contact-creator, enrichment); one zone table (us-states.ts:65). Pre-existing reds at int base: wave159-qm1 74/1 (call door contact id into gate) and wave159-al 258/1. Re-check sent to the reviewer.
- PA r7b 190b776a0: pilot 136/0; counter signers all parties; spouse joinder by memo triggers; transaction-provider-matrix fixed (red since 92a80235f). Screens r7 at 619b0a1a3: 1280 squeezed/clipped, some captures still loading → r8 UI round sent; code re-check sent to reviewer ad6e6.
- PA re-check 190b776a0 NOT YET: P1 modelled marital_status (BatchData demographic, enrichment-column-map.ts:520,791) opens the spouse gate; P2 OH listing with no seller contact has no way out; P2 spouse signature block only when the spouse is a party; P2 AR homestead citation lost. Counter signers PASS; 22 rows match memo; matrix fix real. r8b sent.
- TZC re-check 5eff62bc5: INTEGRATE (11,832 held messages swept, 0 defects; 0 less-strict ZIPs). P2s: lead provider flag carries into a new contact as calling evidence (one rule needed); after-hours tombstone wording about PR. qm1 QZ10 = source-form pin (outbound-call-gates.ts:212-219 passes the values via an ask object since 24c940a77) → int builder to fix as WORDING MOVED with a control.
- TZC r3 de74b9152 REJECTED by integrator: needsCassCheck (mailing-cass-gate.ts:78) skips verified!==true, so converted provider-verified contacts would never be mailed. r4 sent: a flag is evidence for the address written with it (Lob or provider); address write without verdict unverifies; carry keeps flag only with unchanged address.
- TZC r4 e0bc58b9b: tzc 79/0, mailing-cass 22/0, lead-pipeline 152/0, dispatch-recipient-identity 14/0, qm1 74/1 (pre-existing). Gap: resolve-mailing-address.ts can mail a linked lead's older address after a contact edit → r5 sent. Then a re-check of 5eff62bc5..r5 by the reviewer.
- TZC r5 c4fcdc173: tzc 85/0, mailing-cass 22/0, lead-pipeline 152/0, dispatch-recipient-identity 14/0, wave159-sp 237/0, listing-appt-prep 12/0, campaign-bundle-follow-on 60/0. Concern: paid Lob check 'when resolved' — re-check sent (money: only on a real send, metered).
- TZC re-check c4fcdc173 NOT YET: P1 bundle send pays Lob before mail item/opt-out check (campaign-bundle-dispatch.ts:147); P1 converted provider-flag contact never Lob-checked (dispatch check leads-only); P2 pay-before-template (listing-appt-prep:813, marketing-agent-actions:501); P2 no-verdict returns null → campaign-drain fails permanently; P2 no lock. r6 sent: resolver never pays; one paid check at the dispatch gate for leads AND contacts.
- TZC r6 748a07104: resolver never pays; one paid check at dispatch gate for leads and contacts (dispatch.ts:447/:2264); defer distinct (campaign-drain); claim (dispatch.ts:409); tzc-mail 14/0. Open → r7 sent: claim lease expiry; card shows waiting; single-send defers surfaced; check action-evidence-census 41/1 and wave159-xa 57/1 at 3dfc6c4d5.
- TZC r7 898a1b40a: 5-min claim lease takeover; card 'Waiting on address check'; single sends auto-retry ≤5 then escalate; tzc 84/0, tzc-mail 24/0. r8 sent: 'failed' message after a successful re-send. Pre-existing reds at int 3dfc6c4d5 sent to int builder: action-evidence-census 41/1 (8 refusal-blind replay hooks), wave159-xa 57/1 (C9 line pins), plus al TR2c, qm1 QZ10.
- TZC r8 3999ca5a2: same row reads 'Sent after address check'; escalation says nothing mailed + next step; tzc 84/0, tzc-mail 26/0. Re-check c4fcdc173..3999ca5a2 sent.

## 2026-12-30 21:40 — owner paste part 2 reconciled
keep/notes/PART2-RECONCILIATION.md. Five uploaded files byte-identical to the repo. Pre-loss promises present in w160-int except: the
Pilot A backup-offer answer (superseded by the owner's AUC ruling), the provider-comparison folder (lost; #99), AP (#103), and four
"left for later" items (showing alert with no agent email; lead with no agent; concurrent showing step; Meta app review = owner).
TZC re-check at 3999ca5a2: NOT YET (P1 drain 30-day window re-asks weekly; P2 no button on exhausted drain row; P2 auto-retry skips the
caller's checks; P2 transient Lob cost unmetered) → r9 sent to ae8fbc954b8c1b5cb.
- 2026-12-30 OI-W160-15 (owner): "lob can check for mail address or run the enrichment again". Recorded in RULINGS.md. Sent to TZC as
  the r9 addendum: use Lob's corrected address; undeliverable/vacant → one re-enrichment through identifier-guard under an evidence-only
  trigger; transient → Lob retries counted from the first defer; one escalation with "Add the mailing address". Add OI-W160-15 to
  WAVE159-OWNER-ITEMS.md at integration.
- 2026-12-30 owner: "most of these features are written just not wired together". TZC r9 corrected to wire existing pieces; PA, PB,
  LEGAL told to search-then-wire and tag each item. QUEUED (next free agent slot): an UNWIRED-CAPABILITY census — written code whose
  entry is never reached: union/enum values no caller passes (e.g. ContactSignal "address_changed"), exported server actions with no
  UI or agent-tool caller, kernel events with no emitter or no reactor, quick actions not on any surface, crons not in vercel.json /
  cron-dispatch. Strip comments + blankStrings (CLAUDE.md §2), positive control per finder, then one wiring lane per manager.
- 2026-12-30 owner: "Run the census next". Brief written: keep/notes/CENSUS-BRIEF.md (task #112). Survivor found first:
  orphan-export-guard is already the wire list — on main 7bdd21065 category C (referenced nowhere) = 0 (6m59s run);
  baseline = 1,528 proof-only exports in 677 files (lib/kernel 402). New work = one finder MODE for unfired union
  values + the verdict ledger. LAUNCH as a builder on the int head the moment any of INT/TZC/PA/PB/LEGAL finishes.
- 2026-12-30 LEGAL r2 DONE: head db4715171 on w160-legal (local). Reds, both pre-existing: wave159-canaries (m1604 not in
  packet map — LP2's) and orphan-exports (2 files at base → 4 at head). AT INTEGRATION: the builder proposes re-deriving the
  orphan baseline — REFUSE (inflating; these are new proof-only exports = the very unwired class the census counts). Wire each
  new export to its product caller or un-export it. Items tagged per the standing rule (B-22 detector BUILT; clause-map, 30-day
  lead, B-31 destruction via existing revoke doors, receipts WIRED; second annual notice, cancellation email, sample deletion,
  previous versions BUILT; 09 A7 ALREADY WIRED by LP1; 10 §3 TEXT NARROWED). NEXT: independent re-check (reviewer) at the next
  free slot, then squash after LP2.
- CENSUS launched 2026-12-30 on w160-census @3dfc6c4d5 (brief keep/notes/CENSUS-BRIEF.md, task #112).
- VOICEMAIL HOLD WORDING (decided, integrator, under "use your expert advice and the laws"): LP1's
  CAMPAIGN_VOICEMAIL_HELD (int call-disclosures.ts:86) says "or counsel's answer". Federal rule read from eCFR 2026-12-30:
  47 CFR 64.1200(b)(3) — a prerecorded message that is telemarketing, left on voicemail, "must also provide a toll free number"
  reaching the automated opt-out. Owner ruled no toll-free line. So MARKETING voicemail drops stay OFF (correct, keep the hold);
  only the wording changes — no "counsel": e.g. "off: federal rules require a toll-free opt-out number on marketing voicemail
  messages (47 CFR 64.1200(b)(3)); calls and messages to clients about an open deal are not affected". At integration:
  survivor-search the render sites and the lp1 guard pins (lp1 guard :347-349) first; label WORDING MOVED with a control.
  Owner item: adding a toll-free line later turns marketing drops on.
- 2026-12-30 TZC r9 DONE: 7f1c48842 on w160-tzc (SIMULATED). Wired: Lob correction persistence (ALREADY, dispatch.ts ~433),
  printing it (:2336), vacancy (mailing-cass-gate.ts:100, reads dpv_vacant in both Lob locations), re-pull from gate
  (dispatch.ts:476) + returned mail (piece-type.ts:647) via the queue; BUILT one evidence-only rule (identifier-guard.ts:199);
  card → record's Verify action. P1 + P2s fixed. Reds at base only: walk93 75/1, canaries 79/1, qm1 74/1.
  Builder-named gaps to ROUTE (not TZC scope): enrichLeadAction saves nothing and bypasses the purchase guard, as do the other
  rescrape signals (a second buying door — census/wiring lane); recipient rows keep the uncorrected address; only compliance
  correction edits a contact's mailing address. NEXT: independent re-check (reviewer) at the next free slot — queue order:
  TZC re-check, then LEGAL re-check (4 agents running: INT, PA, PB, CENSUS).
- CORRECTION 2026-12-30 (owner ruling above): the LEGAL note "wire each new export … or un-export it" is WITHDRAWN — no
  un-exporting. At integration: each of LEGAL's new proof-only exports gets its product caller (or merges onto a duplicate);
  ALSO re-check the one helper the LEGAL builder already un-exported — find the module that should use it and restore + wire.
  Census, INT, PA, PB told the same (no dismissal; graph budget handled by cut or server-side route; tag WIRED / MERGED /
  CAPACITY NOTE). TZC's "enrichLeadAction saves nothing" goes to the census as a wired-but-hollow row.
- 2026-12-30 CENSUS DONE: 90e48f3af on w160-census (static; doc GENERATED by `UNWIRED_CENSUS_WRITE=1 npm run test:unwired-census`
  = orphan-export-guard --census; verdicts in scripts/unwired-census-verdicts.ts; controls 11/0 incl. address_changed + planted
  member). CORRECTION OF MY CLAIM: the 1,528 baseline is NOT "test-only functions" — only 9 exports are unwired (A+C); the
  real gap is 130 exported unions with 366 never-fired members (of 581 consumed), 337 barrel re-exports nobody imports, 0
  unscheduled crons, 0 unhandled events. Rows 476: WIRE 21 · DUPLICATE 3 · PROOF-HELPER 3 · RULE-REIMPLEMENTED 1 · UNRESOLVED 448
  (mechanical only — need hand-reading; open-tier values may arrive from DB/model).
  GRAPH: int 3dfc6c4d5 proxy-graph-budget 11/2 (proxy.ts 1043/40!, union 5320/5300); main 7bdd21065 13/0 (union 5298) — measured
  by me. Sent to INT as P0 (cut the edge, never raise). Heaviest page 1296/1300 → wiring goes server-side (a)/(c).
  WIRING PLAN (after slots free; each lane re-searches before wiring, tags WIRED/MERGED/CAPACITY):
   W1 data_steward+compliance: rows 1 (ContactSignal — AFTER TZC integrates; paid leg through identifier-guard), 9, 12, 15, 20
   W2 shopping_agent+listing_concierge: rows 2, 4, 5, 14
   W3 asset/campaign/deal: rows 3, 6, 7, 13, 19 (row 8 presentation_narration → with PA/PB, whichever owns the narration path)
   W4 finance/sphere/cron: rows 10, 11, 16-18
   T  hand-read the 448 UNRESOLVED by manager (read-only), promote to WIRE/DUPLICATE/etc.
  Review queue: TZC r9 re-check RUNNING; LEGAL re-check next; census lane itself needs a reviewer before integration.
- 2026-12-30 PA r8/r8b DONE: head 994a1d83c (lanes/pa). Pilot guard 146/0; proxy-graph 13/0 at lane head (5300/5300, no
  headroom); orphan-export red on withSpouseSigner (not un-exported). Captures incomplete. Its pkill -f "^next-server" may have
  killed other lanes' dev servers — told: kill own PID only.
  INTEGRATOR DECISION: addenda/amendments get the spouse signer before approval (withSpouseSigner → addendum signer plan) — an
  amendment to an instrument that needed joinder needs the same signers. ARKANSAS VERIFIED (Exa → Justia/FindLaw/Act 1164 of
  1993, 2026-12-30): § 18-12-403 homestead joinder ("spouse joins … or conveys by separate document, and acknowledges it");
  § 18-12-402 dower/curtesy relinquishment. Acknowledgment = deed/mortgage at closing; the app page is the contract joinder only.
  r9 sent: addendum spouse, two screen defects (true blocker text; wire the existing send door for the dower release), finish
  captures (FL held ×3, countered@1280 deal page, backup, OH re-shoot).
  Running now: INT, PB, TZC (r10), PA (r9). Queue: LEGAL re-check, census review, wiring W1-W4, hand-read T.
- 2026-12-31 PB r10 DONE: 4fa385389 (guard 181/0). Final renders blocked on re-voice (old closings rejected by compliance).
  INTEGRATOR: re-voiced both (SANDBOX ElevenLabs TEST; Lola MQCqYs9QBU817XwwHCTz via creative_list_voices; eleven_v4; 1 take
  each; 592 + 379 = 971 credits; gens B1xCtd65bsObpNJvmkjG 33.96 s, 3PitI3huq2uDiV4FPRVb 19.96 s). Saved narration/
  listing|market.mp3 + .words.json; old kept as *-prev.
  RULING: ad end card keeps the existing 2 s ad bookend rule (media-variant-contract.ts:241) → ONE EndCard, two variants
  (organic 4 s with offer beat; ad 2 s compact: logo, brokerage name, license, EHO; CTA = platform button; brokerage named in
  primary text). r11 sent: final renders, variants, one outro in all reels, remove mid-frame EHO badge, logo not photo
  (no consent), loudness/peak/ducking/swell measured, browser-open the voiceover button, census row 8 only if on its path;
  corrected my "80 test-only video functions" claim.
  Running: INT, TZC r10, PA r9, PB r11. Queue: LEGAL re-check (next slot), census review, W1-W4, T.
- 2026-12-31 TZC r10 DONE: 6d352fff0 (SIMULATED). Probe 35/12 → 42/5 (builder: 4 observe-only, 1 fixture address; 43/4 matched).
  All 11 findings fixed/wired incl. StillWanted → recovery pass; own find: recovery never selected `outcome` (repaired
  addresses never re-sent) — fixed. Mail guard 63/0. Partial compile: 0 in changed files, 27 elsewhere unchecked vs base.
  Re-check sent to the same independent reviewer (base vs head compile of changed files, the two new paths). Running: INT, PA,
  PB, TZC-review. LEGAL re-check still next.
- 2026-12-31 TZC → INTEGRATE at 6d352fff0 (squash onto int after INT settles; 2 P3 follow-ups in tzc-LANE-REVIEW.md). Census
  W1 row 1 (ContactSignal) unblocks after this lands. LEGAL r2 re-check launched (fresh reviewer). Running: INT, PA, PB, LEGAL-rev.
- 2026-12-31 LEGAL re-check → NOT YET (see legalr-LANE-REVIEW.md). LEGAL r3 sent (builder ad605ba72e80ce278): merge int
  4c4a833dc first (LP overlap), fix voice destruction to spare live consent + tenant-scoped delete + retry + idempotent +
  ledger evidence + Simli hook; counsel strings classified (hold → cleared with rule+cite, never claim attorney review;
  true consumer "consult your own attorney" disclaimers kept with reason); memo 00:580 → no toll-free ruling; 02 notices true
  for late/dunning; cancels confirmed at every door; receipt counts only while version active; 10 §3 narrowed; merge the two
  duplicates; restore + wire the un-exported helper.
- 2026-12-31 INT stopped at 4c4a833dc (9 lanes squashed + canaries + fixes; SIMULATED). Proxy cut to leaf lib/usage/period.ts
  (12/1). Still red: union 5320/5300 (CAPACITY NOTE), orphan-exports 11 names/7 files, migration-claim 15>7, 26 reds green on
  main (INT-REDS.txt), qz27 (red on main). RULE MOVED (ai-tools-hub-tenanted-spend → ai_tool_usage ledger, §5) CONFIRMED.
  INT r-next sent: reds first (a2p write error fail-closed; tenant-scope gate only with refusal control), orphan caller search
  per name (no un-export/@proofSeam/@ownerRuled; table for unplaced → integrator rules), union module diff + prescribed cuts
  (never raise), LP1 :86 rewording (WORDING MOVED), migration list for live apply.
  Queue: TZC squash onto int after reds (+2 P3: per-person re-pull key; existing address normalizer for return matching).
  Running: INT, LEGAL, PA, PB (4).
- 2026-12-31 INT r2 at 6d41b5124: 20/27 reds fixed (real: unread marketing piece refuses approval; ad executor pins tenant;
  ad token opened at read; requirePlatformStaff refusal control). a2p and 3 others already read errors. Left: arbitration-sinks
  125/2 (4 new decrypts), wave159-b/-o/-canaries (packets m1602-04, m1607-08, m1610), qz27, vocabulary-snapshot (unapplied
  CHECKs), qb/union 5320. Orphans 11→10. Apply order: m795, m1353 (owner/counsel), m1500 (owner), m1510 (owner; data), m1590,
  m1598, m1599, m1602..m1608, m1610; dry-run m1510, m1606, m1607, m1608, m1610.
  INT r3 sent: union via barrel repoint + duplicate merges (target ≤5300 with TZC); decrypts through readOwnerCredential;
  orphans ruled per name (see RULINGS.md); packets; qz27 truth; TZC squash + 2 P3 + texts on the same state/county hours rows.
- 2026-12-31 OWNER: "use your expereice" for the agreement business terms → drafted
  keep/notes/BUSINESS-TERMS-RECOMMENDATION.md (12 group-C terms + RESPONSE_DAYS; cites FL 501.171(6)(a)/(4)(a) OBSERVED,
  47 USC 227(b)(3), Amex v. Italian Colors). Awaiting owner approval rows; never recorded for the owner.
- 2026-12-31 OWNER: narrator circle / personal video via Context7. Context7 read: Remotion trimAfter deprecated → durationInFrames
  (installed 4.0.521 still types trimAfter: keep); @remotion/media alpha needs WebGL (routes set gl:"swangle"); D-ID /clips
  background, /scenes green-screen only, V4 /expressives background string; "color:false" unconfirmed. PB r12 queued:
  merge 7 compositions onto AvatarPIP, bottom circle (9:16 bottom-left, 1:1/16:9 bottom-right, derived safe area, no overlap
  control), consent-gated personal video, local ffmpeg alpha fixture, no paid calls.
- 2026-12-31 OWNER approved the business terms → LEGAL r3c queued (values into a new version; governing law/venue/seat as
  platform-settings fields; 14-day refund left out; no approval rows written — owner approves in product).
- 2026-12-31 OWNER: adopt Remotion's newer way → PB r13 queued (upgrade to 4.0.553, isolated node_modules). Integration step
  added: one npm ci in main with all lanes idle before type-check.
- 2026-12-31 LEGAL r3d queued (Florida in platform settings; no refund in code; record Stripe refunds via webhook; owner items).
  PB r13b queued (no AWS; retire Lambda doc; no Vercel Sandbox build). New queued lane RENDER-V (see RULINGS.md).
- 2026-12-31 PA r9 at 16ca2578a: pilot 151/0; addendum spouse WIRED; Arkansas §§18-12-402/403 WIRED; blocker hint WIRED; union 5300/5300.
  3 shots only (offer-held-oh@360/768, offer-held-fl@360); 8 missing. Integrator search: completion survivor EXISTS
  (docusign webhook :100-111 → syncAddendumSignatureRequest) — PA's "needs building" corrected to verify/wire.
  Found: scripts/preview/capture.ts:520 box-wide pkill of every lane's next dev (likely cause of dev-server deaths).
  → PA r10 sent: completion paths (docusign + skyslope), scoped kill via pidfile with controls, 8 shots under SCREEN.lock.
  Then: independent review of PA (r9+r10), then screen scoring 24/25.
- 2026-12-31 PB r11–r13b done at 35c3389c2 (unpushed): one EndCard on 20 reels (4 s organic / 2 s ad), loudness −14.2..−14.3
  LUFS, TP −1.7..−2.0 dBTP, music −14..−15 dB under voice; AvatarPIP merges (no overlap at 3 shapes, 8 reels, control bites);
  gl swangle on 4 routes; D-ID transparent bg = false + webm (read from reference by curl); Remotion 4.0.553 in lane only,
  trimAfter ×3 migrated, test:remotion-setup 137/0 with controls; frame diff 483/486 (ComingSoon f464); chromium pack URL 404
  FOUND and fixed (chromium-min 158.0.1 x64); EndCard trace bloat (306 files) found+fixed, trace guard 15/0; Lambda doc retired.
  Open: photos lag narration ~1 cue; f464; no-avatar personal video fallback (capacity note); edited guards need review.
  Integrator: Vercel env list is 403 for this session → OWNER ITEM: check CHROMIUM_PACK_URL isn't pinned to an old pack.
  → PB r14 sent (photo timing fix + check, f464, capacity note, guard-edit list). Then independent review + 24/25 scoring.
- 2026-12-31 LEGAL r3..r3e done at a58147f2b (SIMULATED; nothing pushed/applied/approved). Refund button extended (choose paid
  invoice, credit note, cap, idempotent, reason/step-up/audit); FOUND old refund call could never find a payment under our
  Stripe API version → merged onto stripeRefundInvoiceByCreditNote. Webhook books 6 refund events; packet m1613 BUILT (refund
  ledger). Forum from platform record m1612; N.D. Fla. verified 28 U.S.C. §89(a). m1611 re-acceptance on legal-name change.
  r3c versions 01-R3 / 02-R4 / 06-R3; group-C blanks 0. Not built (as directed): 72-hour incident-notice step → OWNER/OPS
  ITEM (incident runbook). Still red from earlier merges: tenant-scope, arbiter-timing, wave159-b/o, migration-claim,
  orphan-exports (INT r3 scope).
  Owner item OI-LG-1: apply m1613, subscribe webhook to 6 events, Stripe refund receipts on, apply m1612; then integrator sets
  the platform record (Florida / Santa Rosa County).
  → independent reviewer launched on a8ff0f98f..a58147f2b (r2 findings + adverse cases).
- 2026-12-31 PA r10+r11 at 0d3228de6: completion ALREADY WIRED (docusign + skyslope); declined request names the unsigned
  signer (WIRED); capture kill scoped to own pidfile/process group (controls pass); floating AI button restored on dashboards
  (wide-screen gutter; voice panel above it). Shots: only transaction-countered@768 valid. 360 blank + 1280 "Something went
  wrong" were the dev server dying (cgroup OOM, next-server anon-rss 11.2 GB; manifest pageErr "Failed to fetch",
  ERR_CONNECTION_REFUSED) — infrastructure, not code.
  CAPTURE WINDOW RULE: all pending shots (PA r10 ×8, PA r11 AI-button pages, PB stills) run in ONE quiet window with every
  lane idle, under SCREEN.lock, before the SCREEN-ALL tier-1 run. → independent PA reviewer launched on 190b776a0..0d3228de6
  (no dev server).
- 2026-12-31 LEGAL re-check NOT YET (1 P1, 5 P2) → LEGAL r4 sent; PB r15 queued (AI label on stock presenters). New owner item
  OI-LG-2: platform company's exact legal name, entity type, legal-notice email (blanks fail closed until given).
- 2026-12-31 INT r3 done at e502521dd: arbitration-sinks 127/0; wave159-b/-o pass, canaries 80/0; qz27 27/0; TZC merged + P3s +
  text hours (FL, OK applied to texts; TX calls only → integrator ruling: TX applied to texts too, CONSERVATIVE APPLICATION,
  §301.051 coverage of texts unverified — LDH day limit hit, statutes site JS-only). Union 5320 > 5300 (capacity note: no
  honest cut found). Orphans: consentWordingApprovalText WIRED; raiseSpokenOptOutNotRecorded + logo readers MERGED; rulings:
  spokenStopAck WIRE (spoken opt-out path), namedChannels WIRE as evidence (suppression = all marketing channels),
  noticeWhen/chargeNoticeEmail/judgeRenewalCharge → LEGAL. m1596 CONFIRMED LIVE by integrator (schema_migrations
  20261229120349). Still red: proxy-graph-budget, wave156-canaries, wave159-qb (union), orphan-exports, migration-claim.
  → INT r4 sent (single-importer leaf merges to ≤5230; rulings; TX; claim rows; then wait for lane merges).
- 2026-12-31 (after worker restart; all lanes + backups intact, latest backup 8027ab65 at 10:36Z):
  LEGAL r4/r4b at 62483daa9: renewal-failure email BUILT; refunds in withActionLedger; refused refund audited; overdue
    destruction re-checks live grants; §3 TEXT NARROWED; judgeRenewalCharge/chargeNoticeEmail/noticeWhen ALREADY WIRED
    (internal, un-exported). Open → LEGAL r5: Stripe = source of truth for access on period-end cancel; SendGrid double
    day-0; platform legal-record evidence path.
  PA r12 at 09fdf3afc: 5 P1s fixed (pilot 181/0); open P11 name match + reach on other sends → PA r13 (DocuSign Context7:
    terminal envelopes take no recipients → new envelope correct).
  PB r14/r15 at 3451667bd: photo cuts 2 frames before the word (24/24); f464 better + render time flat; AI label on 13
    presenter compositions. → independent review + 24/25 scoring launched.
  INT r4 at 90ea54709: union 5320 → 5248 (budget met; 72 merges); namedChannels evidence; TX texts (SB 140 is 2025 — my
    2023 was wrong). → INT r5: orphan-exports 42 files (no re-baseline; un-export internal; tests via public path; @proofSeam
    only for unreachable state, listed), claims m1605/m1606, wave160-f5 17 reds, then wait.
