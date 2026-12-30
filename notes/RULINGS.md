# Wave 160: owner rulings and binding rules

Rebuilt 2026-12-30 after the container change. Every builder and reviewer reads this file. Quotes are the owner's words.

## Scale and end state
- **Award scale, owner 2026-12-29:** "there is nothing "standard" about this os that has no comparison in the market today so a video rating shouldn't be "standard" as an end goal."
  - 3 = market standard, 4 = beats the market, 5 = award-level.
  - The floor is 22/25 with none below 4. The target is 24/25, and every 4 names what would make it a 5.
- **End state, owner 2026-12-29:** "after all legal is cleared including the wording which was held for counsel, tests are complete, scored and the end goal of "award winning" features and functionality is achieved; redo the screenshots aw well, scoring, etc. and those tests goals are over achieved".
- **ElevenLabs:** the connected account is TEST-ONLY. Production goes through the platform or tenant key via `lib/providers/elevenlabs`.

## Database and sandbox
- **Live demo data:** "running against the live database is acceptable for all lanes since we are not live yet." The live database is project `hrvaqgvukzxfskkcrwbt`.
  - Lanes have no database credentials. The integrator runs SQL.
  - Lanes write migrations; only the integrator applies them.
- **Fictional rows** are tagged `wave160-pilot` and cleaned up with counts.
- "demo data never confers consent."
- **Sandbox only.** No paid calls, live posts, ad spend, outreach, legal approval or public release.
- **Local proofs for now** (owner 2026-12-28). DocuSign, Stripe, Twilio, Meta and Google ads, and D-ID keys are owner items. Without them, the proof is local contract tests and real local files.

## Rulings on ads, money and leads
- **Ads must not burden the agent:** AI does the work, a person approves.
  - "add a screen for Google ad keywords but this should not be a burden on the user to figure this out, ai comes up with this so that the ad has the best outcome"
  - "the same should apply for meta ads targeting and copy and any other ads such as chatgpt and tv"
- **Levels:** "for ads, etc can be from a brokerage, team leader or an agent level. this should be evaluated for the different functionality in the os"
- **OI-W160-1:** launch authority follows whose account and money a campaign uses.
  - The payer contract is `ad_campaigns.targeting_config.payer = {owner_type, owner_id, credential_id}`.
  - Release matrix: the agent releases agent-paid spend; a broker-class seat releases brokerage-paid spend; the lead of THAT team releases team-paid spend.
- **OI-W160-2:** "Route to who paid". A paid lead goes to whoever paid for the campaign.
- **OI-W160-3:** "Brokerage pays all unless the tenant is team or solo agent". Inside a brokerage tenant, team-paid applies only when the team chose it.
- **OI-W160-4:** "metered subscriptions should still get an email with the amount".
- **OI-W160-5:** "the user shouldn't be able to create a home value lead magnet until they connect their calendar".
- **OI-W160-6:** account deletion follows real-estate record law and the ElevenLabs model.
  - Owner: "Keep no clock". Retention never deletes automatically.
  - A deletion request still gets an SLA: acknowledge within 2 business days; complete or explain within 30 days.
- **Renewal notice:** 7 days before a monthly charge and 30 days before an annual one. An annual notice still undelivered 3 days before the charge escalates to platform billing. An annual renewal is never charged without its notice: the charge is held.

## Rulings on communications
- **Hand-dial, OI-W160-8, owner 2026-12-30:** "yes an agent may still hand dial a client about an open deal since those are transaction related calls"
  - After a stop, automated calls and texts stay blocked.
  - A hand dial is allowed only to a party in an ACTIVE transaction with the brokerage, behind a warning naming the request date.
- **Toll-free opt-out, OI-W160-7:** RESOLVED by "Approve the plan", owner 2026-12-30, approving COMMS-PLAN.md.
  - One shared platform toll-free opt-out line.
  - Marketing voicemail drops need prior express written consent.
  - Deal-update drops go first.
  - Campaign drops stay held until the line is live.
  - Basis: 47 CFR 64.1200(b)(3) requires an automated opt-out reachable by a toll-free number on a prerecorded telemarketing voicemail.
- **One STOP vocabulary for every door, OI-W160-10** (integrator ruling under CLAUDE.md §6; the owner may override).
  - A texted or spoken stop blocks automated texts AND automated calls for that brokerage.
  - Email and mail are untouched unless the words name them.
  - A hand dial is allowed only to active-deal parties.
  - Never claim a removal that was not saved. If the write is refused, say a team member will confirm it, and file the exception.
- **National scope, OI-W160-11, owner 2026-12-30:** "note that this os covers all of the us not just florida".
  - Every rule is a federal floor plus state rows in `lib/compliance-rules/law-rule-registry.ts`. There are no single-state branches.
  - A missing state row reads "no state rule on file", never "allowed".
  - An area code never establishes a state or a time zone.
  - Calling hours: the federal floor is 8 a.m. to 9 p.m. at the called party's location (64.1200(c)(1)). Take the stricter of that and the verified state's row. With an unverified address, take the strictest across the tenant's states (`deriveTenantJurisdictions`).

## Rulings on deals
- **Active Under Contract, owner 2026-12-29, typed into the Pilot A lane:** "active under contract does not mean that the property is still being shown or accepting back up offers. it means that there are contigecies that need to be cleared first"
  - No showings and no backup offers by default.
  - Backup offers are invited only when the listing agent records the seller's "accepting backup offers: yes" (who and when), only while Active Under Contract. This is OI-W160-9.
- **Countered chain** (integrator ruling): a contract forms when every party has signed the FINAL counter and acceptance is delivered.
- **Video scripts:** "an agent can approve their video script".
- **Listing status:** after a compliance-gate deal the listing goes Active Under Contract. Title issues and the seller should see it.
- **Rejecting a lead** prompts for a reason.
- **Standing delegation**, 2026-12-26: "Since you are the expert at real estate businesses, answer the questions you have using your experience". Practice questions are decided by the integrator, and each decision is recorded.

## Engineering rules (CLAUDE.md governs; these are the traps)
- **Architecture.**
  - The 13 manager keys are fixed: add none.
  - Never add a second kernel, studio, lead, telephone, consent, notification, task, scheduler, queue, approval or state-rules system.
  - The import-graph cap is 5,300.
  - No new module directories under `app/` or `lib/`.
- **Tests.**
  - Never weaken an assertion, inflate a baseline, silence an error or mark a failing test green.
  - A moved check is labelled RULE MOVED BY THE OWNER (only where the owner ruled), WORDING MOVED or FIXTURE MOVED, and keeps a control.
  - Every new guard needs a positive control and must be shown to go red on the base commit.
- **Commands.**
  - Run one tsx at a time: `flock /tmp/claude-0/s/693151051605/scratchpad/TSX.lock env NODE_OPTIONS=--max-old-space-size=6144 npx tsx <file>`.
  - Any dev server, Playwright capture or Remotion render runs under `/tmp/claude-0/s/693151051605/scratchpad/SCREEN.lock`. Wrapper text never contains "next dev" or "next-server".
  - Never run `npm run guard`, `npm run type-check` or either of its two programs in a lane.
  - Never grep or glob recursively from the repo root.
- **Artifacts and secrets.**
  - Artifacts (PDFs, MP4s, MP3s, screenshots) go to `/tmp/claude-0/s/693151051605/scratchpad/keep/artifacts/<lane>/`, never inside the worktree.
  - No secret, model identifier or personal detail goes in an artifact or an external request.
- **Commits.** Every commit ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01GdDuXsLVyoQdZMvF46GBZk
  ```
- **Backup (owner 2026-12-30: "save periodically to our backup").**
  - Commit early: at least after every finished item, and never sit more than about 30 minutes on uncommitted work.
  - After each commit run `/tmp/claude-0/s/693151051605/scratchpad/backup.sh`. It also runs by itself every 20 minutes and captures uncommitted work.
  - Never push anything yourself.

## Held for the owner (from the levels evaluation, 2026-12-29)
- **Cost pass-through to agents.** Inside a brokerage tenant, may an agent pay for their own ads (and so receive those paid leads)? This is NOT ruled. Until the owner rules, inside a brokerage tenant an agent payer is treated as brokerage-paid, the ad screen does not offer it, and any existing row raises an exception. Under OI-W160-3, team and solo-agent tenants pay for themselves.
- **Lender co-funding** of ads (RESPA §8): held for counsel.

## Integrator rulings, 2026-12-30 (LV-LEADS review)
- "Route to who paid" decides WHO gets the person; CLAUDE.md §5 decides WHEN. A raw paid lead stays with the brokerage until it is qualified or shows positive intent, then goes to the payer, not the pool. A lead-form fill counts as positive intent.
- For paid leads, the payer's pick is never replaced by the recommender (`lead_assignment_mode=consume`).
- The idle paid-lead re-route is an autonomy action, not a protective hold. When the tenant's AI/autonomy is off it does not move anyone; instead the lead desk gets a "needs a person" item.
- Before any re-route, the current agent gets a one-tap "I'm working it" with a stated grace period. A contact with recent agent activity of any kind (a logged call, a message, a note or a showing) is never moved.
