# Owner paste part 2 (2026-12-30 21:26) — reconciliation against w160-int 3dfc6c4d5

Verbatim: keep/notes/OWNER-PASTE-HISTORY-2026-12-30-PART2.md (83,874 chars). 318 of its 553 long lines were not in part 1.
These are the PRE-LOSS lane reports (F5, KW, F7, F6, legal packet, LP call compliance, billing, deletion, LV-COMMS, route-to-payer,
Pilot A, Pilot B r1–r4). Each promise was probed in the merged tree (git grep on w160-int HEAD, comments/docs/scripts excluded).

## Uploaded files — byte-identical to the repo at 7bdd21065, fcb940be8 and w160-int
docs/architecture/MANAGER-DOMAIN-LOOP-CENSUS.md, lib/listing-presentation/presell-policy.ts, lib/kernel/video.ts,
scripts/wave159-tb-guard.ts, docs/operations/WAVE160-SUCCESSOR-PLAN.md. Nothing was lost in these.

## Present in the merged tree (probe → file)
KW: NEVER_BID portals (ad-plan.ts:44), place names stripped before the fair-housing scan (withoutPlaceNames :50), feature claims only
from the record (:57-104), "{brand} realtor" brand term (:143), edit add/remove/headline (:295), approveAdPlan (:340), search-term
screen (:393), panel app/dashboard/campaigns/ads/ad-plan-panel.tsx, "not measured yet".
F5: lifetime budget (ads-campaign-actions.ts:50,80), one spend-release door + approver reminder (:122-163), podcast published only on
Transistor confirmation, outcome-unknown never re-sent (lib/podcast/transistor-client.ts:30-90).
F7: "Name <address>" sender (lib/providers/outbound-sender.ts:127), noreply@platform.com refused, agent-to-agent showing request.
F6: calendar gate (lib/home-value/calendar-gate.ts), "Reconnect your calendar" (MagnetLibrary.tsx), "under carrier review" label.
LP1: "stop calling"/press 9 (voice turn route), recording-objection detector incl. "not comfortable"/"object to"
(call-disclosures.ts:90-93), AI-voice disclosure, FL three-call row, campaign drops HELD (outbound/route.ts:108).
LP2: usage-through + fixed portion + billing contact (stripe-subscription-ops.ts), retention citations TX 22 TAC/FL 475.5015/CA 10148/
24 CFR 35.92 (lib/platform/tenant-export.ts), appraiser packet uses only the entered contract price (appraisal-defense.ts:250),
reconsideration door, old binders retitled by authorship marker (generated-documents.ts:119, listing-packet-pdf.ts:226).
LVC: STOP to a number with several past tenants owed to each, else a platform stop (providers/inbound/route.ts:126-143), inbound
proof per connection (:148), social supervision revoke (social-publishing.ts:56-69), FL 61J2-10.025 row.
LVL: leads_retrieval + pages_manage_metadata scopes (oauth/[provider]/route.ts), subscribed_apps (ad-lead-intake.ts).
PB: RSVP → open-house sign-up, photo licence records.

## Superseded by a later owner ruling (no gap)
- Pilot A pre-loss answer "backup invitation stays on AUC; hidden if the seller said no backups": REVERSED by the owner — "active under
  contract does not mean that the property is still being shown or accepting back up offers". No column records a seller's
  backup preference (live check 2026-12-30: 0 columns matching %backup%). Nothing to rebuild.

## Lost, already queued
- The provider-comparison folder (VERDICT-TABLE.md, FIX-BATCHES.md, S*-EVIDENCE.md, R*-REVIEW.md, the old INTEGRATION-TRACKER.md)
  under the old scratchpad path: not on disk and never committed. Redo = task #99 after the lanes.
- Lane AP (Meta, ChatGPT, TV on the KW spine): never built before the loss either; task #103.

## Pre-loss "left for later" items — still open, queue for a follow-up
1. In-house listing with no agent email: the showing request alerts no one.
2. A lead with no agent yet: the showing request alerts no one.
3. Two copies of the showing step at the same moment could still book twice.
4. Meta's own app review of the lead permissions (owner action, at launch).
(The partner key and Google Ads developer token were taken by the F7 rebuild: F7 review P1 "partner key plaintext; dev token routed
to ADS".)

## Side sessions (Dec 7) — all accounted for
PR #54, #56, #58, #59, #60 merged; #57 closed unmerged by the owner's ruling; #55 is still "open" on GitHub but its head 80e15e8f8 is
an ancestor of main 7bdd21065 (the content is in).
