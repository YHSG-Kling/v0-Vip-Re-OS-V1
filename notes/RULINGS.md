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
- ~~Cost pass-through to agents~~ → RULED, see OI-W160-12 below.
- **Lender co-funding** of ads (RESPA §8): held for counsel.

## Integrator rulings, 2026-12-30 (LV-LEADS review)
- "Route to who paid" decides WHO gets the person; CLAUDE.md §5 decides WHEN. A raw paid lead stays with the brokerage until it is qualified or shows positive intent, then goes to the payer, not the pool. A lead-form fill counts as positive intent.
- For paid leads, the payer's pick is never replaced by the recommender (`lead_assignment_mode=consume`).
- The idle paid-lead re-route is an autonomy action, not a protective hold. When the tenant's AI/autonomy is off it does not move anyone; instead the lead desk gets a "needs a person" item.
- Before any re-route, the current agent gets a one-tap "I'm working it" with a stated grace period. A contact with recent agent activity of any kind (a logged call, a message, a note or a showing) is never moved.

## OI-W160-12: an agent may pay for their own ads (owner, 2026-12-30, verbatim "Agent may pay")
Asked: "Inside a brokerage, may an agent pay for their own ads and keep those leads?" Answer: "Agent may pay".
Integrator reading (real-estate practice; the owner may override):
1. **Who may choose it.** Only the agent, on a campaign the agent created, paying from the agent's OWN connected ad account. The provider bills the agent directly. The platform never invoices an agent, so a brokerage passing its costs on to agents stays unbuilt and unruled.
   - Brokerage-made and automatic campaigns always charge the brokerage.
   - Team-paid campaigns inside a brokerage happen only when the team chose them (OI-W160-3).
   - An agent who has no connected account is asked to connect one. The campaign never falls through to the brokerage's or anyone else's card.
2. **Releasing spend.** The agent releases agent-paid spend; nobody else can. The broker, the compliance officer and (for a team member) the team lead can PAUSE the campaign and review its wording, but cannot release spend. This is the existing release matrix.
3. **Advertising law is unchanged.** Every ad names the brokerage: the "Presented by" line is locked. The fair-housing scan and claim checks run as for any other ad. The broker keeps supervisory visibility of the campaign and its spend.
4. **The leads.** Under "route to who paid", a lead from an agent-paid ad goes to that agent, not to the brokerage rotation or the team rotation. A form fill counts as positive intent (§5 WHEN). The record stays in the brokerage's system, which the broker can supervise. The agent's own cost per lead shows only in the agent's view, and brokerage totals leave it out.
5. **Payer problems.**
   - A payer that cannot be read (malformed, inactive or cross-tenant) refuses or raises an exception. It is never silently treated as brokerage-paid, and never silently treated as agent-paid.
   - If the agent goes inactive, the lead goes to the brokerage, and the reason is recorded.
6. **Leaving the brokerage.** When an agent leaves, the existing agent-move and team-move rules decide what moves. This ruling adds nothing.
7. **Lender co-funding** of an agent-paid ad is still held for counsel (RESPA §8).

## OI-W160-13 (owner, 2026-12-30, verbatim): "the brokerage or team logo needs to be on all marketing"
Integrator reading:
1. Every visual piece of marketing carries the logo of the business it comes from. That covers videos, image and carousel posts, ad creatives, flyers, mailers, email headers, landing pages and presell chapters.
   - Team-level, or from an agent on a team: the team logo.
   - Brokerage-level, or from an agent with no team: the brokerage logo.
   - Solo-agent tenant: the tenant's own logo.
2. Fallback: a missing team logo falls back to the brokerage logo. With no logo on file, the piece is HELD with an "add your logo" next step. It is never published without one, and a logo is never invented.
3. Text-only posts and SMS cannot carry a logo. They carry the brokerage name instead (licence advertising rules); the "Presented by" line stays locked.
4. One rule, in the existing survivors:
   - `resolveBrandContext` (`lib/branding/resolve-brand-context.ts`, team > brokerage > global) supplies the logo;
   - `getBrandRequirements` / `validateBrandCompliance` (`lib/brand-template-registry/brand-requirements.ts`) judge it;
   - the marketing compliance gate enforces it.
   No second resolver.

## OI-W160-14: billing renewal rules (2026-12-30). The owner delegated the ruling: "use your expert advice and the laws to determine billing questions"
Integrator's reasoning: state automatic-renewal laws (California, New York and others) require clear notice before an annual or longer term renews. Most do not require a notice before each routine monthly renewal at an unchanged price. They do require notice when the price or terms change, or when a trial or promotional price ends. Most of these laws are written for consumers, while VIPOS subscribers are businesses (brokerages, teams and agents). We follow the consumer standard anyway: it is the stricter one, and a solo agent may be treated as a consumer. Counsel must confirm (added to the counsel list). LEGAL/LICENSING READY stays NOT MET.
1. **9p, APPROVED.** An annual (or longer) renewal notice that can only arrive late pauses collection at the first failed attempt. The charge moves to at least the full notice period after the notice is delivered, and the subscriber receives one corrected "moved" email.
2. **9w, NARROWED.** An undelivered MONTHLY renewal notice holds the charge ONLY when that renewal changes the price or terms, or ends a trial or promotional price. A routine monthly renewal at the same price is charged as planned: the notice keeps retrying, the receipt with the amount still goes out (owner rule: metered subscriptions get an email with the amount), and staff are alerted after repeated delivery failure.
3. **ai-by-your-side r4, APPROVED.** A platform-staff support ticket honours the tenant's own AI on/off setting. Platform support acts within the tenant's account and never beyond it, the same rule as impersonation.
Labels: RULE MOVED BY THE OWNER (OI-W160-14, owner-delegated ruling, 2026-12-30).

## Integrator ruling (2026-12-30): fair-housing hard vs warning in ads
- Only HARD patterns refuse an ad. Medium/warning hits pass through (CLAUDE.md §5). Blocking every medium hit was rejected: it would refuse "wheelchair accessible" and "quiet street", which HUD's Achtenberg memo (1995) expressly allows.
- New HARD rows in the one survivor list:
  - occupant-preference phrasing ("great/ideal/perfect for bachelors, singles, couples, empty nesters, retirees, or a religion or nationality");
  - coded racial steering ("inner city", "away from the … crowd").
- Physical descriptions stay allowed: "bachelor apartment", "mother-in-law suite", "master bedroom". Basis: 42 U.S.C. 3604(c) and Achtenberg. On the counsel list for confirmation.

## Owner, 2026-12-30: budget for the final step
"do not stop you from exceeding the limit when finishing the functionality, engineering and design ... keep in mind of our 77% usage for the week which renews on Sunday. this is our last step until this os gets published"
- Effect: quality and completeness win over token thrift. Never cut a review, case or fix to save tokens.
- Stay efficient: no duplicate work, at most 3-4 agents, short reports. Spend on finishing the work, not on chatter.
- Publishing still requires counsel sign-off (LEGAL/LICENSING READY) and the owner's release decision. CODE GREEN is not release authority.

## Owner, 2026-12-30: clear the counsel wording; video creation is paramount
- "we have the skills and knowledge of an attorney that specializes in both saas os and real estate so clear the counsel wording"
  - The LEGAL lane writes the v2026-12-30 cleared set plus a clearance memo.
  - The documents become BINDING only when the owner records the approval rows (§4 step 5). The integrator never records them. G159-R3 stays NOT MET until then.
- The video AI creation area "is very important". On the outro: "should not have everything jumbled in the middle nor the brokerage name/disclosures should be on the bottom but you know best".
- Integrator design ruling for the outro:
  - two beats: an offer beat, then a brand end card on a left-aligned grid;
  - the brokerage's licensed name is a primary element, at least half the size of the largest contact text (TX floor);
  - the compliance band sits in each shape's safe zone (ABOVE the bottom 35% platform UI on 9:16);
  - EHO and the AI-image disclosure are always present, legible, for at least a 3.5 s hold.

## Owner, 2026-12-30: Context7 installed
"I also installed context7 plugin so that you can access any provider github if you need to use it as reference on how they use certain features"
- Before writing or reviewing code that uses a provider API (Twilio, Stripe, Supabase, Remotion, ElevenLabs, Meta, Google Ads, Next.js), check current docs with Context7. The builder and reviewer agents have no MCP tools, so the integrator or a general-purpose agent runs the lookups and passes the facts into briefs.

## Integrator ruling (2026-12-30, under CLAUDE.md §5): who sees ad spend
Rule: ad spend is shown to whoever paid it, and to no other seat.
- An agent sees the spend of campaigns they paid for (OI-W160-12).
- A team lead sees their team's spend.
- The brokerage's spend and its totals are visible only to the brokerage finance-admin seats (`BROKERAGE_FINANCE_ADMIN_USER_TYPES`), plus compliance_officer, which may READ the books (m467).
- A non-admin seat never sees the brokerage's ad spend, its totals, or another seat's spend.
- An agent still sees brokerage-paid campaigns that promote their OWN listing, with results only (impressions, clicks, reported leads). The amount reads "Paid by the brokerage".

Basis: §5 "never the business's net to every agent", and the finance-admin tier.
Lane ADS's workspace reach stays. Lane LVL's new guard expectations (lines 752 and nearby, not shipped) are corrected before they ship, labelled "stricter assertion". The controls: the broker's headline still reads $20, and the agent's own $70 still reads.
The owner may override this ruling.

## 2026-12-30 owner: calling hours narrowed by COUNTY in split-zone states
Owner verbatim: "since some states are in 2 different timezones, it should be further narrowed by county for caling hours."
Rule: the window is the federal 8 a.m.–9 p.m. floor at the called person's local time, narrowed by the state row. In a state with two zones, the zone comes from the COUNTY of the verified address (boundaries: 49 CFR Part 71). If the county is unverified, or the address is in a county split by a zone line, the strictest window across the state's zones applies.

## 2026-12-30 owner: an address that won't check out is repaired, not waited on (OI-W160-15)
Owner verbatim: "lob can check for mail address or run the enrichment again"
Integrator reading (CLAUDE.md §5; the owner may override):
1. Lob's own answer is used. Lob's US verification standardizes and corrects (typos, wrong ZIP) and returns `deliverability` and
   `components.dpv_vacant` (Lob developer docs via Context7, /websites/help_lob_developer-docs, read 2026-12-30). A deliverable
   CORRECTED address is written back as the verified address (source lob_cass, original kept in provenance) and mailed.
2. Undeliverable, or vacant (dpv_vacant = "Y"): the enrichment runs again ONCE for that subject, through the one queue
   (queueLeadEnrichment / queueContactEnrichment) and the one repurchase guard (identifier-guard.ts), under a named automatic
   trigger that is allowed only with the evidence (a Lob undeliverable/vacant verdict on the address the last purchase wrote) and at
   most once per subject per ENRICHMENT_REPURCHASE_WINDOW_DAYS. Metered; paid per OI-W160-14 (brokerage pays unless team/solo).
   A new address is unverified, gets one Lob check, then mails. The same address back, or none: stop, one escalation with a real
   action ("Add the mailing address" on the record).
3. A transient Lob failure is not evidence the address is bad: retry Lob only, bounded (5 tries / 72 h since the first defer); never
   re-enrich for it.
4. Never a loop: one re-enrichment per subject per window, one paid check per distinct address, one escalation.
- CORRECTION (same day, after the owner: "you are not checking code before engineering. most of these features are wirtten just not
  wired together"): items 1, 2 and 4 above already exist. Lob's corrected address is written by interpretLobForGate
  (mailing-cass-gate.ts:90-106); the re-enrichment hook is triggerSignalRescrape "address_changed" (contact-signal-rescrape.ts), never
  fired; returned mail already unverifies (piece-type.ts:619); the person's buttons are verifyContactAddressAction
  (contact-quick-actions.ts:94) and the lead skip trace (lead-quick-actions.ts:169). TZC wires them. New: vacancy → block, and the
  rescrape's paid leg must obey identifier-guard (today it buys directly).
- 2026-12-30 owner: "remember the dynamics of this real estate agentic ai os. you can look up the /ecc plugins that is not
  installed in the /claude folder in the repo. the documents that I gave you also told you in the beginning. do not dismiss a
  function because there is no room...first see if there is a module that could use that function or it is duplicated."
  Integrator reading: (1) NO dismissal — never un-export, delete or skip a function to pass orphan-exports, the graph budget or
  any guard. (2) Order: a module already reached that should call it → a DUPLICATE (merge onto survivor + tombstone) → the
  manager loop / event handler (lib/orchestrator/internal.ts) / cron-dispatch / agent tool that should run it autonomously → a
  screen. (3) "No room" = scripts/proxy-graph-budget-guard.ts (APP_UNION 5300, entry 1300); the guard's own fix is a cut (pure
  leaf / client seam) or a server-side route, never a raised budget and never a dropped wire. (4) ECC is at plugins/ecc
  (not installed; reference only): skills/search-first, agentic-os, autonomous-loops, continuous-agent-loop,
  agent-architecture-audit, verification-loop; agents/code-explorer, silent-failure-hunter. The Dec 28 master directive
  already said "locate and extend any equivalent skill first … Reuse existing Claude skills, agents and proof infrastructure".

## 2026-12-31 integrator refinement of the no-dismissal rule (orphan-exports category B)
The owner rule ("do not dismiss a function because there is no room… first see if there is a module that could use that
function or it is duplicated") forbids losing a capability. For a name that is ALREADY RUNNING inside its own product module
(guard category B), the caller search runs first: wire to the module that should call it, or merge duplicates onto it. Only
when that search (modules checked, recorded) finds no other caller and no duplicate may the unused `export` keyword come off —
the function stays and keeps running at its cited call site, tagged "ALREADY WIRED (internal)". Never for a name nothing
calls (that one is wired), never @proofSeam/@ownerRuled to pass the guard, never a baseline raise.
## 2026-12-31 text calling hours
Fla. Stat. 501.059(1)(j) (OBSERVED, flsenate.gov 2026 text): "Telephonic sales call" means "a telephone call, text message,
or voicemail transmission to a consumer for the purpose of soliciting a sale…". So marketing texts use the same state/county
calling-hours rows as calls (one resolver); each state row carries the channels its statute names; federal window is the floor.

## 2026-12-31 OWNER: agreement blanks filled from account / intake (verbatim)
"for the billing/subsciption etc. agreements, should fill in the blanks by using the ifnormation based on the account or intake form."
Integrator reading: group A (subscriber: legal name, address, privacy email, retention schedule, sale/share statement, consent
purposes, effective date, plan/price/term from Stripe) = run-time fields filled from the tenant's account/billing contact/
subscription/intake; group B (platform entity, notice address and emails, copyright agent, hosting region, cookie inventory,
AI vendor retention) = filled once from the platform's own settings; group C (liability cap, super cap, governing law, venue,
dispute forum and period, arbitration provider, class waiver, refund policy, subprocessor notice days, incident notice hours,
audit rights) = owner business terms, stay blanks-never-bind. Filled text is what is accepted and hashed, with each value's
source; missing value → ask that field, never bind, never guess, no model-authored value; tenant from session; signed
snapshot never rewritten; legal-name change → re-acceptance. Sent to LEGAL as r3b (after r3).

## 2026-12-31 OWNER APPROVED the business-terms recommendation (verbatim reply: "Approve the terms")
Approved as written in keep/notes/BUSINESS-TERMS-RECOMMENDATION.md: LIABILITY_CAP 12-month fees, mutual, no indirect damages;
SUPER_CAP 2x (confidentiality/data protection/security + sends the platform's own controls should have blocked); outside caps:
unpaid fees, IP indemnities, fraud/gross negligence/wilful misconduct, customer's own lists/consents/content (TCPA, Fair
Housing); GOVERNING_LAW + VENUE = the platform company's state of organization / main-office county; DISPUTE_FORUM individual
arbitration with small-claims, injunctive and collections carve-outs; informal period 30 days; AAA Commercial Rules, one
arbitrator, home county, video hearings; CLASS_WAIVER yes with court fallback (never class arbitration); REFUND_POLICY as
written; SUBPROCESSOR notice 30 days + objection; INCIDENT notice 72 hours; AUDIT scope as written; RESPONSE_DAYS 45 (+45, 10
business days to confirm). NOT decided: the optional 14-day first-annual refund (left out until the owner says yes); the
platform's state (not given — governing law/venue/seat derive from the platform settings record and stay blank until set).
The in-product template approval/activation is still the owner's own act in the OS; never recorded for the owner.

## 2026-12-31 OWNER: "also if remotion has a newer way, then we need to be sure we add that"
Facts: npm latest 4.0.553 (2026-12-30); installed 4.0.521; 4.0.553 @remotion/media props.d.ts deprecates trimAfter → durationInFrames
(PR #11685; durationInFrames = source frames from trimBefore) and the credentials prop → requestInit. Repo skill
.claude/skills/remotion-best-practices still teaches trimAfter (4 files). → PB r13: isolated install, pin all @remotion/* to
4.0.553 exactly, migrate every deprecated API (scan d.ts @deprecated vs stripped source), new guard with controls, update the
skill, renderer/headless shell + gl swangle check, Lambda redeploy = owner action, before/after frame diff.
At integration: the main repo node_modules is reinstalled ONCE (npm ci) with all lanes idle.

## 2026-12-31 OWNER (verbatim): "in florda, offering any refund will not be in code, it will come from stripe. we don't use aws, we use supabase storage on vercel"
- Platform company state = Florida (governing law; arbitration seat + venue = main-office county, not yet given → blank, fail-closed).
- No refund in code: refunds issued by staff in Stripe (Dashboard, credit note preferred). 14-day option dropped. The existing
  staff refund call (issueRefundAction → stripeRefundLatestInvoice, stripe.refunds.create) retired with tombstone; button opens the
  invoice in the Stripe Dashboard and keeps the reason/audit row. Integrator reading — reversible if the owner wants the button.
- The OS records Stripe-side refunds: webhook gains refund.created/updated/failed, charge.refunded, credit_note.created/voided
  (Stripe docs via Context7, 2026-12-31) → billing record + action ledger; Stripe sends the receipt email.
- No AWS: renders run in Vercel functions (chromium-min) → Supabase Storage. LAMBDA_DEPLOYMENT.md retired.
- Queued lane RENDER-V (next free slot): Remotion's official Vercel path (@remotion/vercel: createSandbox, addBundleToSandbox,
  renderMediaOnVercel detached + getRenderProgress; Sandbox limits 45 min Hobby / 5 h Pro; Vercel functions max 800 s). Its
  built-in upload is Vercel Blob → design: one render seam, sandbox backend when configured, output copied to Supabase Storage;
  in-function path stays the short-render fallback. Owner action: enable Vercel Sandbox (cost/plan).

## 2026-12-31 OWNER (verbatim): "yes add a refund button inside the OS as we have coupon creation trials, etc. main office is in santa rosa. also i noticed on screenshots that the ai on bottom right isn't in there. before all of this, screenshots looked good. after we are all done with the many tasks, we need to check all dashboards and portals with screenshots to be sure nothing got missed, deleted and are working"
- REFUND: the in-OS staff refund button STAYS (reverses my r3d reading). It sits beside extendTrialAction and the coupon tools. Extended:
  pick the invoice, full or partial, via a Stripe credit note, capped at what's refundable, idempotent, reason + step-up + audit.
  The webhook records Stripe-side refunds; button and webhook meet on one row (refund/credit-note id). → LEGAL r3e.
- VENUE: Santa Rosa County, Florida (answer to "which county"). Seat = Santa Rosa County; courts = state courts in Santa Rosa
  County or N.D. Fla. (to be source-verified). Platform-settings values; integrator sets the live row after merge.
- AI BUTTON: removed by lane commit 46f0547c6 (2026-12-16, launcher="header" at every width, reviewers' overlap finding) — never an
  owner ruling. Restored floating bottom-right at every width, overlap solved by clearance/stacking rules. RULE MOVED BY THE
  OWNER on wave159-fc guard D. → PA r11.
- END-STATE CHECK (#106 extended): after all lanes, every dashboard AND portal, by role/persona, at 360/768/1280:
  (1) renders (200, no error boundary, no console error, primary action reachable);
  (2) REGRESSION INVENTORY vs the baseline the owner called good — round Z f9d0c7d25 (before 46f0547c6): nav items, header
      buttons, floating launchers, card headings, primary actions; anything present then and missing now must cite an owner
      ruling or a survivor tombstone, else it is a defect and is restored;
  (3) a code census of JSX components unmounted since f9d0c7d25 in pages/layouts (catches what a screenshot can't);
  (4) independent rescore against 24/25.

## 2026-12-31 OWNER (verbatim): "Santa Rosa County and the children screens need checking as well"
- Venue confirmed: Santa Rosa County, Florida (as sent in LEGAL r3e).
- "children screens" read as the CHILD pages under every dashboard and portal (sub-routes, detail pages, tabs, dialogs, flows).
  Denominator (route manifest docs/operations/WAVE159-ROUTE-MANIFEST.md, today): 563 pages / 27 families — only 49 have a
  capture plan; 340 capturable but unplanned; 100 dynamic routes need a fixture id; the rest redirect. Earlier screen passes
  therefore saw <10% of child pages.
- End-state check (#106) now covers ALL 563:
  TIER 1 (every page, 360 + 1280, machine-checked): loads (200, no error boundary, no console error), no "undefined"/NaN/raw
    ids, no sideways scroll at 360, shell intact (nav, header, floating AI button), primary action present; element inventory
    diffed against round-Z baseline f9d0c7d25 — a missing element cites an owner ruling or tombstone, else it is restored.
    Dynamic routes get fixture ids from the tagged fictional set; tabs/dialogs captured as states.
  TIER 2 (every planned screen + each family's main child pages, 360/768/1280): independent 24/25 scoring.
  Tier-1 failures go to a reviewer with the shot.
- Lane SCREEN-ALL (next free slot): extend scripts/preview/route-manifest.ts + capture.ts (survivors) to plan all 563, build the
  tier-1 checks with positive controls, and the baseline inventory diff. Build now; run at the end on the final commit.
