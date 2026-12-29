# VIPOS Wave 160 — whole-OS professional-outcome queue

The owner's 2026-12-28 Professional Outcome directive (§3–§6), planned from the existing maturity rows. Drafted 2026-12-28 on
a41f36729; the successor work is built on the Wave 159 certified commit. This is a QUEUE keyed to rows of
`docs/operations/WAVE159-RETROSPECTIVE-CAPABILITY-MATURITY.md`, not a second maturity register: a capability without a row gets
one in `scripts/wave159-retrospective-maturity.ts`.

## Status
- **Batch 0, first part — four truth defects (fixed, SIMULATED proof, `scripts/wave160-b0-guard.ts`):**
  - the home-value no-comps range now says it is a flat $200 per square foot, not a rate from local sales, on all four
    surfaces (result-card badge, portal card, report email, stored narrative);
  - X refuses a post with photos or video instead of sending the text alone;
  - Google Ads sends budget, campaign, ad group and ad in one atomic mutate, refuses a display build, and needs all three
    results back before it reports ok;
  - the CDA email says it states the approved figures and that the signed document is not attached.
- **Not yet done in Batch 0:**
  - the reported-but-unverified publishing defects (finding 2);
  - the rows for the unrowed capabilities (finding 4);
  - the stale notes (finding 3).
- **The better home-value outcome is held for Batch 6:** no figure without local evidence. That changes four surfaces and a
  screen, so it gets its own batch with an independent review and a screen score.
- **Sandbox access (owner, 2026-12-28): "Local proofs for now".**
  - Pilot A ends at local contract tests, real filled pages and the exact owner step for a DocuSign developer account.
  - Pilot B's Remotion renders are real files; the avatar render stays labelled unproven.

## Source
Five read-only assessments (SLICE1.md, SLICE2-4.md, SLICE3-5.md) covering all 71 capabilities in docs/operations/WAVE159-RETROSPECTIVE-CAPABILITY-MATURITY.md plus every §6 domain, and INVENTORY-PILOTS.md. Every driven proof in the OS today is SIMULATED; no capability has SANDBOX or LIVE proof. Grades are the maturity doc's (§11 where present). This plan is a queue keyed to existing rows, not a new register.

## Findings that change the picture
1. **Verified defects (code read by the integrator):**
   - app/actions/home-value.ts:1220/1230: the no-comps fallback uses a hardcoded $200/sq ft and tells the homeowner it is "a regional average". It is invented and presented as sourced.
   - lib/social/publisher.ts:262-277: X/Twitter drops media yet returns success.
   - lib/ads/connectors/google.ts:66-79: it creates the budget and campaign only, ignores the ad group and ad, and returns ok:true.
   - app/actions/cda-portal.ts:2016-2025: the emailed approved CDA has no signed-PDF attachment or link (the portal path carries it).
2. **Reported, not yet verified:**
   - Instagram video is sent as image_url only (publisher.ts:219).
   - Facebook sends all media to /photos (:198).
   - LinkedIn passes a raw URL where an asset id is needed (:237-251).
   - No carousel on any channel.
   - A second investor-goal store defaults the cap rate to 6. First-time-buyer journey forms don't save.
   - Coaching writes up to 10 receipts per page view.
   - external_activity (IDX behaviour) has only a manual caller and no scheduled sync.
   - provider_economics never computes cost per usable person (acquisition-economics.ts:116 usablePersons:null).
   - AI usage runs on two rails: overage reads usage_counters, while meter_readings is rebuilt delete-then-insert. The invoice-to-usage tie-out is unproven.
   - The buyer search has no interactive map.
3. **Stale maturity notes:**
   - recovery_bindings says /api/errors/collect has no caller, but error-classifier.ts:269 calls it.
   - command_center calls m1388 unapplied, but the ledger shows it applied.
   - missing_commission_close calls a table unread, but the reaper reads it.
   - lot_size_commute says commute is unknown, but Mapbox drive times render.
   - scoped_access predates the 1,475/1,479 live probes.
4. **About 40 established capabilities have no maturity row.** Among them:
   - FormWizard/e-sign, counteroffers, transaction dates and contingencies, closing compliance, CDA, preliminary CD/HUD, title and lender portals, splits and referral fees;
   - AI ISA telephony (inbound, outbound, transfer, recording, voicemail drop), A2P, Twilio BYO;
   - subscription, seats, tenant provisioning, offices and teams, brokerage migration, invites, tenant import/export, tenant credentials, Stripe dunning, impersonation, support desk;
   - referral router, household graph, DNC/TCPA scrub, skip trace;
   - social publishing, paid ads, websites, IDX, SEO/GEO, presentations, podcast, books, CTV;
   - valuation, showings and feedback, listing launch;
   - recruiting pipeline.

   Grades and the punch list are blind to all of these.

## Queue (order = value × risk × frequency × readiness, owner-named pilots first after truth fixes)
| # | Batch (vertical outcome) | Accountable manager(s) | Capabilities | Surviving paths | Proof of done | Owner dependency |
|---|---|---|---|---|---|---|
| 0 | **Truth before features** | listing_concierge, campaign_orchestrator, ads_manager, deal_coordinator, data_steward | the verified and reported defects above; maturity generator gains rows for the unrowed capabilities and drops the stale notes | home-value.ts, publisher.ts, ads/connectors/google.ts, cda-portal.ts, wave159-retrospective-maturity.ts | Valuation withholds the figure or cites a sourced rate. A publish/launch never reports success for work not done (per-channel payloads or an honest refusal). The CDA email carries an authorized signed-PDF link. Rows regenerate with no stale note. Each fix is red-at-base with a control. | none |
| 1 | **Pilot A — FormWizard → signed transaction packet** | deal_coordinator (+ shopping_agent, compliance_officer) | unrowed FormWizard/e-sign, counteroffers, transaction gate | FormWizard.tsx, form-wizard-sequence.ts, buyer-offer actions, pdf-form-fill.ts, docusign-jwt.ts, webhooks/docusign, download-signed-package.ts, transaction-creation-gate.ts | Listing agreement and outside-listing buyer offer plus a counteroffer, each a real filled PDF opened and read back. Missing fields flagged. Envelope submitted to the DocuSign demo sandbox with fictional recipients. Callback validated. Signed copy retrieved and SHA-pinned. Gate creates the transaction once. Adverse: duplicate callback, expired session, revoked access, second tenant. | DocuSign developer sandbox integration key (free). Without it: real local PDFs plus contract tests, and the scoped blocker named |
| 2 | **Pilot B — natural language → editable brand video** | asset_manager (+ campaign_orchestrator, compliance_officer) | video_pipeline, media_producing_paths, welcome_videos, live_voice_avatar | custom-video.ts, media-variant-contract.ts, video-director.ts, remotion/, internal remotion render routes, distribute-video.ts | Listing commercial plus a contrasting market-education video, rendered as local Remotion MP4s at 16:9, 9:16 and 1:1, ffprobe-inspected (streams, duration, dimensions, captions), frames at start, middle and end viewed. Controlled edits: headline, scene, logo, captions, intro/outro, timing. Version/undo, cancel, resumed render, duplicate callback, no double charge. Independent creative grade ≥22/25. Avatar render separated as unproven. | D-ID / ElevenLabs keys for the avatar leg only |
| 3 | **Contract → paid, one closing file** | deal_coordinator (+ finance_manager, compliance_officer) | unrowed dates/contingencies, closing compliance, CDA, CD/HUD, title handoff, splits/referral fees; missing_commission_close, payouts, finance_reconciliation, commission_visibility | contingency-deadlines.ts, closing-compliance.ts, cda-portal.ts, referral-payout.ts, financial.ts, vendor-payments.ts | Financed deal plus cash deal. Signed CDA rendered and received by title. Corrected CD. Referral payee only with an executed agreement. Payout once (Stripe test mode). Every seat sees only permitted money. | Stripe test keys; QuickBooks sandbox |
| 4 | **Captured person → safe, assigned, helpful next step** | data_steward (+ compliance_officer, ai_isa) | consented_intake, consent_two_boxes, dedup_first_enrichment, immediate_enrichment, lead_contact_assignment, referral router, household graph, DNC scrub | captureConsentedContact, enrichment-orchestrator.ts, assign-lead.ts, referral-actions.ts, relationship-graph.ts, tcpa-gate.ts | Web capture plus a direct-book partner referral. Adverse: household member, revoked consent, wrong tenant, scrub unavailable, simultaneous capture buys once. | counsel consent texts (G159-R3); office column on leads (decision) |
| 5 | **Never miss a lead by phone or text** | ai_isa (+ compliance_officer) | unified_inbox + unrowed telephony, A2P, Twilio BYO, voicemail drop | api/voice/twilio/*, conversation-relay.ts, warm-transfer.ts, a2p-registration.ts, twilio-tenancy.ts, InboxClient.tsx | Sandbox call: answer, interrupt, warm transfer, voicemail, transcript into the thread. STOP. Unapproved A2P refuses a send. BYO account used only by its own seat. Quiet hours from verified address, not area code. | Twilio sandbox subaccount; relay-companion hosting; A2P approval |
| 6 | **Honest seller front door** | listing_concierge (+ finance_manager) | valuation, market_reports, net_sheet_provenance, meeting_kit, booking_events, private_artifact_scan | home-value.ts, avm/provider-chain.ts, market-reports/producer.ts, net-sheet-calc.ts, box-kit-pieces.ts | Data-rich seller vs no-comps seller: rendered valuation, report with charts, agent/seller net sheets, booklets. No invented or private figure (scan on rendered files). | MLS data licence; calendar app verification |
| 7 | **Buyer search → tour → offer** | shopping_agent (+ sphere_of_influence) | buyer_experience, buyer_shopping_handoff, persona_preferences, persona_portals, showings/feedback | search-engine.ts, PortalNlSearch.tsx, tour-optimizer.ts, self-book.ts, persona-config.ts | Two contrasting buyers reach an offer task (hands to Pilot A). Interactive map. Showing feedback changes the next step. Opt-out and cross-contact negatives. | IDX/MLS licence (Mapbox token present?) |
| 8 | **Subscribe → working office → seat removal** | data_steward (+ finance_manager) | subscriber_journeys, tenant_continuity, scoped_access, domain_sso + unrowed checkout, seats, provisioning, invites, offices/teams, usage | billing.ts, tenant-creation.ts, users.ts invites, ai-overage.ts, usage-metering.ts | Sandbox subscription, then provisioning, office and team, invite and recovery. Usage ties to the invoice (one rail). Seat removal keeps earned commission. Adverse: duplicate webhook, wrong tenant. | Stripe test mode; isolated preview tenant |
| 9 | **Exception → decision → explained follow-up (M4 evidence)** | ai_isa (+ campaign_orchestrator) | command_center, followup_arbiter, manager_delegation, nine_governance_planes, action_ledger_sink, bounded_learning | command-center page.tsx, followup-arbiter.ts, manager-delegation.ts, action-ledger.ts | Two contrasting contacts get different plans. Consent revoked leads to refusal. Provider failure leads to a replan. Rationale and what was not chosen are shown on phone and desktop. Plain-language refusals. Live outcome adaptation stays labelled until real traffic. | real traffic for live learning |
| 10 | **Signal → explained recommendation** | data_steward | first_party_intent_watcher, enrichment_fact_watcher, movement_intelligence, readiness_dimensions, early_opportunity_plays, external_activity, trust_provenance | enrichment-processor cron, movement-signals.ts, acquisition-plays/runner.ts, external-activity.ts | Contrast pairs end in an agent-visible card with source, age and why. Reversal and opt-out hold. Scheduled IDX sync. Trust-class census recounted. Sensitive circumstances never surfaced as inferred wording. | Exa key; IDX connections |
| 11 | **One brand kit → finished collateral** | asset_manager | design_studio, design_to_print, creative_approval | design-studio-editor.tsx, design-store.ts, direct-mail.ts | Running-app design: brief to draft to edit, then a print PDF with bleed and fold, a measured tri-fold. Approval reopened blocks the mailing. Editing below 1024 px. | Lob test key; m1470; counsel release text |
| 12 | **Local campaign that learns** | campaign_orchestrator | newsletter, lead_magnets, campaign_command, campaign_follow_ons, marketing_attribution, refurbish_measured_winner, trend_topic_pool + websites/IDX/SEO | publish-newsletters cron, app/lm, campaigns, attribution engine, app/site/[slug] | Two-cycle journey: the second plan cites the first's verified outcome. Two tenants get different issues. No winner claimed on a thin sample. | sender domain; m1471; social/ad app reviews |
| 13 | **Outage → safe recovery** | cron_manager (+ data_steward) | recovery_bindings, provider_adapter_self_heal, late_results_crash_recovery, kernel_event_bus, platform_sentinel | reaper-net.ts, kernel-reaction-replay.ts, connector-healer.ts, reconciliation-ledger.ts | Expired key, dead webhook and crash mid-send each end in one recovery or one plain-language escalation, never a duplicate. A pause set after the failure is honoured. | provider sandbox credentials |
| 14 | **Spend → measured usable records** | ai_isa (+ finance_manager, data_steward) | acquisition_waterfall, provider_economics, datafiniti, capability_router | lead-scraping cron, acquisition-economics.ts, property-lookup-rail.ts | Usable-person definition and reader (engineering), then a capped blinded pilot that changes source order. | contracts, keys, dollar caps |
| 15 | **Recruit → productive agent** | recruiting_manager | unrowed recruiting pipeline, office onboarding; knowledge_academy, courses_points, coaching, platform_prospect_funnel | recruiting-pipeline-client.tsx, app/recruiting/[brokerageSlug], learning-modules.ts, agent-coaching.ts | Applicant to seat to licence to course to coaching moment (two agents get different advice) to seat removal. Second tenant refused. Coaching receipts are not written per view. | isolated preview; sending domain |
| 16 | **Nothing private leaks, nothing goes unanswered** | listing_concierge, data_steward | private_artifact_scan, support desk/escalation, commission_visibility | customer-facing-guard.ts, support.ts, support-sla.ts | Scan on real rendered files (PDF, clip, QR). A breached ticket escalates once. A wrong-seat read is refused. | m1500, m1596 (owner/counsel-held packets) |

**Multi-manager missions** (run after their batches; solo, team, brokerage, multi-office and restricted-seat variants):
- launch a branded presence: 8 → 11 → 12 (websites);
- an acquired opportunity is served: 4 → 10 → 5 → 9;
- seller consultation → listing marketing: 6 → 11 → 2 → 12;
- buyer → offer → signatures: 7 → 1;
- closing → reconciliation: 3;
- lifetime service: 9 → 10;
- brokerage growth: 15 → 8.

## Method (installed after certification as CLAUDE.md §9 + .claude/skills/vipos-professional-outcomes + builder/reviewer agents)
Per batch:
- baseline and changed-path scope;
- official provider docs recorded with source and date;
- native/integrated/hybrid decision;
- the journey run early on fictional or sandbox identities;
- the artifact opened;
- a contrasting second case and the adverse cases;
- an independent reviewer who did not build it;
- root-cause repair;
- evidence labelled SIMULATED / RENDERED-OPENED / SANDBOX / LIVE;
- a bounded budget with a checkpoint;
- full chain on the integrated commit before any push.

Owner-held only with a named owner action and verified safe blocked behaviour.
