// lib/kernel/cron-dispatch.ts
//
// THE CRON DISPATCHER — one heartbeat, every schedule. Vercel caps cron jobs at 40 per
// project; this OS runs 100+ scheduled loops. Deployments were failing at config
// validation ("Deployment failed" before the build even started) because vercel.json
// declared every loop as its own platform cron.
//
// The fix is consolidation WITHOUT behavior change: vercel.json keeps ONE per-minute
// cron (/api/cron/dispatch); this registry is the single source of truth for every
// schedule, preserved verbatim from the old vercel.json. Each minute the dispatcher
// computes what is due and fans out internal HTTPS calls (Bearer CRON_SECRET — the
// exact header Vercel itself would send), so every target route runs unchanged.
//
// The simulator closes the drift loop in BOTH directions: every app/api/cron/…/route.ts
// must be registered here, and every registry path must resolve to a real route file —
// adding a cron route without registering it fails the regression.
//
// NOT server-only (simulator-driven); the fetcher is an injectable seam.

export interface CronEntry {
  path: string
  /** Standard 5-field cron (UTC), the subset Vercel supports: each field is
   *  "*", "*\/n", or a comma list of integers. */
  schedule: string
}

export const CRON_REGISTRY: CronEntry[] = [
  // ── Recovered dormant loops — built with cron headers but NEVER scheduled in the old
  // vercel.json (found by this registry's drift check). Documented schedules honored;
  // undocumented ones get conservative cadences. All carry their own verifyCronAuth.
  { path: "/api/cron/daily-briefing",                 schedule: "0 6 * * *" },    // documented in route header
  { path: "/api/cron/contingency-scan",               schedule: "0 13 * * *" },   // documented
  { path: "/api/cron/generate-brokerage-fee-charges", schedule: "0 6 * * *" },    // documented
  { path: "/api/cron/listing-presentation-prep",      schedule: "0 17 * * *" },   // documented
  { path: "/api/cron/listing-presentation-prep?phase=deliver", schedule: "0 19 * * *" },
  // Buyer twin of listing-presentation-prep — builds the buyer-consultation
  // deck (BuyerConsultationSlide producer) for booked buyer consultations.
  // Staggered half an hour after the listing prep tick (documented in route).
  { path: "/api/cron/buyer-consultation-prep",        schedule: "30 17 * * *" },
  { path: "/api/cron/retry-errors",                   schedule: "*/30 * * * *" }, // documented (every 30 min)
  { path: "/api/cron/notification-delivery-escalation", schedule: "*/30 * * * *" }, // notification_log reconciliation (readerless-write-census)
  // review-response "review" mode auto-publish clock (m625, WRITTEN NOT APPLIED) — see route header.
  { path: "/api/cron/review-response-auto-publish",    schedule: "*/30 * * * *" },
  // Listing appointment 5-day/2-day/morning-of reminder cadence (wave 75C) — see route header.
  { path: "/api/cron/listing-appointment-reminders",   schedule: "0 13 * * *" },
  { path: "/api/cron/vendor-follow-up-cadence",        schedule: "0 14 * * *" },    // vendor_communications.sent_at cadence (readerless-write-census)
  // Sphere handoff safety net: a CLOSED listing whose linked transaction never
  // reaches its own terminal stage gets no deal_closed welcome from either
  // existing producer (lib/transactions/stale-listing-sphere-sweep.ts).
  { path: "/api/cron/stale-listing-sphere-sweep",      schedule: "0 7 * * *" },
  { path: "/api/cron/ad-performance-sync",            schedule: "0 */6 * * *" },
  { path: "/api/cron/ads-manager-sweep",              schedule: "0 12 * * *" },
  { path: "/api/cron/brokerage-intelligence-mine",    schedule: "12 4 * * *" }, // (staggered r43)
  { path: "/api/cron/brokerage-pl-rollup",            schedule: "0 3 * * *" },
  { path: "/api/cron/listing-health-scan",            schedule: "14 */6 * * *" }, // (staggered r43)
  { path: "/api/cron/marketing-attribution-engine",   schedule: "0 2 * * *" },
  { path: "/api/cron/journey-conformance-audit",       schedule: "0 3 * * *" },
  { path: "/api/cron/source-conversion-learning",      schedule: "32 4 * * 1" }, // (staggered r43)
  { path: "/api/cron/marketing-campaign-scheduler",   schedule: "*/30 * * * *" },
  { path: "/api/cron/negotiation-strategy-generator", schedule: "0 */4 * * *" },
  { path: "/api/cron/onboarding-progress-tracker",    schedule: "0 10 * * *" },
  { path: "/api/cron/recalculate-roi",                schedule: "15 1 * * *" }, // (staggered r43)
  { path: "/api/cron/review-request-on-close",        schedule: "0 16 * * *" },
  { path: "/api/cron/sync-facebook-audiences",        schedule: "0 */6 * * *" },
  // GEO / AI-search visibility loop ingress — record citation observations for
  // published reels + FAQ landing pages, then raise geo_visibility_gap signals
  // that the manager-signals cron turns into gated regenerate_faq proposals.
  { path: "/api/cron/geo-citation-monitor",           schedule: "37 8 * * *" },
  // Storage orphan sweep — retry the removes that the compensating delete in
  // lib/storage/put-and-sign.ts could not complete. Off-peak and daily: the
  // worklist only ever holds objects whose UNDO was refused, so it is short by
  // construction, and a refused remove is rarely transient enough to be worth
  // hammering hourly.
  { path: "/api/cron/storage-orphan-sweep",           schedule: "48 4 * * *" },
  // Likeness retention (clearance memo string B-31) — withdraws voice and face releases past their schedule (expired, or 3 years
  // less the 30-day destruction window since the person's last interaction) and escalates unconfirmed provider deletions once.
  // Daily, off-peak, a minute of its own.
  { path: "/api/cron/likeness-retention",             schedule: "33 4 * * *" },
  // Identity orphan sweep — the batch half of public.reconcile_orphaned_users()
  // (m266); the per-request path only catches a collision at invite time
  // (hidden-wire census (d), wave 57). Daily, off-peak, distinct minute from
  // the storage sweep above.
  { path: "/api/cron/identity-orphan-sweep",          schedule: "20 5 * * *" },
  // Esign document sync — the autonomous half of app/actions/forms-kernel.ts:
  // syncEsignDocsAction (m614, deal_coordinator). Every 4 hours, offset from
  // the storage sweep above.
  { path: "/api/cron/esign-doc-sync",                 schedule: "17 */4 * * *" },
  // Idle-hands initiative — managers fill silence with governed work (hourly).
  { path: "/api/cron/idle-hands",                     schedule: "5 * * * *" }, // (staggered r43)
  // Client Pulse — the weekly "what your team did for you" for sellers + buyers.
  { path: "/api/cron/client-pulse",                   schedule: "22 16 * * 5" }, // (staggered r43)
  { path: "/api/cron/client-pulse?phase=deliver",     schedule: "22 18 * * 5" }, // (staggered r43)
  // Manager office hours — morning + afternoon drops sweep approval pings into one card.
  { path: "/api/cron/office-hours",                   schedule: "15 13,19 * * *" }, // (staggered r43)
  // Farm Play — the marketing bench convenes geographic farming on each closed deal.
  { path: "/api/cron/farm-play",                      schedule: "15 15 * * *" }, // (staggered r43)
  // Intent Campaign — Data Steward scrapes motivated sellers + hot buyers → multi-channel.
  { path: "/api/cron/intent-campaign",                schedule: "32 14 * * 2" }, // (staggered r43)
  { path: "/api/cron/intent-campaign?phase=idx-activity", schedule: "23 11 * * *" }, // connected-IDX saved listings, daily (wave 160 F7)
  // Listing Launch War Room — the bench launches each new/coming-soon listing.
  { path: "/api/cron/launch-war-room",                schedule: "8 */4 * * *" }, // (staggered r43)
  // Lookalike from the closing table — first-party seed audience (weekly).
  { path: "/api/cron/lookalike-audience",             schedule: "22 11 * * 1" }, // (staggered r43)
  // Parallel multi-manager plays (reverse prospecting, vendor orchestration, objections, referrals).
  { path: "/api/cron/reverse-prospecting",            schedule: "7 * * * *" }, // (staggered r43)
  // Investor off-market refresh — Shopping Agent keeps each investor's off-market deal list + portal card current.
  { path: "/api/cron/investor-offmarket-refresh",     schedule: "12 6 * * *" }, // (staggered r43)
  { path: "/api/cron/vendor-orchestration",           schedule: "12 14 * * *" }, // (staggered r43)
  { path: "/api/cron/objection-library",              schedule: "54 13 * * 1" }, // (staggered r43)
  { path: "/api/cron/referral-radar",                 schedule: "22 12 * * 1" }, // (staggered r43)
  { path: "/api/cron/returning-customer-reengagement", schedule: "22 13 * * *" }, // (staggered r43)
  { path: "/api/cron/manager-learning",               schedule: "12 8 * * 1" }, // (staggered r43)
  { path: "/api/cron/commission-forecaster",          schedule: "42 12 * * 1" }, // (staggered r43)
  { path: "/api/cron/quarterly-tax-concierge",        schedule: "32 13 * * *" }, // (staggered r43)
  { path: "/api/cron/manager-eval",                   schedule: "0 6 * * 1" },
  { path: "/api/cron/offer-net-sheet",                schedule: "1,16,31,46 * * * *" }, // (staggered r43)
  { path: "/api/cron/inventory-radar",                schedule: "44 */6 * * *" }, // (staggered r43)
  { path: "/api/cron/geo-reel-autopublish",           schedule: "*/30 * * * *" },
  { path: "/api/cron/bidding-war-concierge",          schedule: "15 */2 * * *" }, // (staggered r43)
  { path: "/api/cron/tour-optimizer",                 schedule: "25,55 * * * *" }, // (staggered r43)
  { path: "/api/cron/closing-watchtower",             schedule: "17 * * * *" }, // (staggered r43)
  { path: "/api/cron/anniversary-equity",             schedule: "12 13 * * *" }, // (staggered r43)
  { path: "/api/cron/equity-trigger",                 schedule: "22 14 * * 1" }, // (staggered r43)
  { path: "/api/cron/regulatory-watcher",             schedule: "22 8 * * 1" }, // (staggered r43)
  { path: "/api/cron/financing-pit-stop",             schedule: "38 */6 * * *" }, // (staggered r43)
  { path: "/api/cron/agent-coaching",                 schedule: "12 7 * * 1" }, // (staggered r43)
  // ── The original vercel.json schedules, preserved verbatim ──
  { path: "/api/cron/appointment-whisper"                 , schedule: "*/10 * * * *" },
  { path: "/api/cron/appointment-noshow"                  , schedule: "35 * * * *" }, // (staggered r43)
  { path: "/api/cron/document-compliance-audit"           , schedule: "0 * * * *" },
  { path: "/api/cron/document-autofile"                   , schedule: "3,18,33,48 * * * *" }, // (staggered r43)
  { path: "/api/cron/document-retention-scan"             , schedule: "54 6 * * 1" }, // (staggered r43)
  { path: "/api/cron/context-spine-refresh"               , schedule: "24 */4 * * *" }, // (staggered r43)
  { path: "/api/cron/marketing-image-regen"               , schedule: "*/10 * * * *" },
  { path: "/api/cron/audience-sync-runner"                , schedule: "*/15 * * * *" },
  { path: "/api/cron/buyer-reel-deliver"                  , schedule: "*/15 * * * *" },
  { path: "/api/cron/enrichment-processor"                , schedule: "11,26,41,56 * * * *" }, // (staggered r43)
  { path: "/api/cron/health-check"                        , schedule: "13,28,43,58 * * * *" }, // (staggered r43)
  { path: "/api/cron/letter-audio-renderer"               , schedule: "*/15 * * * *" },
  { path: "/api/cron/presentation-section-drip"           , schedule: "*/15 * * * *" },
  { path: "/api/cron/publish-social-posts"                , schedule: "*/15 * * * *" },
  { path: "/api/cron/social-analytics-sync"               , schedule: "45 7 * * *" }, // real platform metrics for published posts → social_media_analytics (round 30)
  { path: "/api/property-alerts/run?frequency=instant"    , schedule: "*/15 * * * *" },
  { path: "/api/cron/intro-video-email-backfill"          , schedule: "*/2 * * * *" },
  { path: "/api/cron/listing-promo-hybrid-composite"      , schedule: "*/2 * * * *" },
  { path: "/api/cron/listing-promo-social-publish"        , schedule: "*/2 * * * *" },
  { path: "/api/cron/poll-did-videos"                     , schedule: "*/2 * * * *" },
  // Speed-to-lead — micro-personalized first touch on promotion + 5-min agent-grace ISA jump-in.
  { path: "/api/cron/speed-to-lead"                       , schedule: "*/2 * * * *" },
  { path: "/api/cron/poll-did-avatars"                    , schedule: "*/3 * * * *" },
  // Wave 62 — safety net for a d-id.com result URL left on a row (both happy
  // paths already re-host at completion time and fail closed on refusal; see
  // lib/did/result-url-rehost-sweep.ts). Daily, not sub-5-minute (owner
  // ruling: cron cost must justify itself) — a slipped-through URL has a
  // multi-hour window before it expires.
  { path: "/api/cron/did-result-url-rehost-sweep"         , schedule: "0 9 * * *" },
  { path: "/api/cron/fire-drill"                          , schedule: "27,57 * * * *" }, // (staggered r43)
  { path: "/api/cron/manager-signals"                     , schedule: "23,53 * * * *" }, // (staggered r43)
  { path: "/api/cron/campaign-sequence-steps"             , schedule: "*/5 * * * *" },
  // Lead action plan — touches 2..N for a pre-conversion lead, plus the settings-
  // governed release of the LEAD-recipient proposals the creative producers stage.
  // speed-to-lead only ever fires touch ONE (`first_touched_at IS NULL`), so this is
  // what makes max_touches_lead / touch_interval_days mean anything. Every 15 minutes:
  // the cadence it governs is measured in DAYS, so a tighter tick buys nothing and
  // only re-reads the same rows.
  { path: "/api/cron/lead-action-plan"                    , schedule: "*/15 * * * *" },
  // Unified queue drain — email_queue / push_notification_queue / orchestrator_tasks /
  // drip_campaigns (write-only-ledger burn-down: queues finally get a consumer).
  { path: "/api/cron/queue-drain"                         , schedule: "*/5 * * * *" },
  { path: "/api/cron/composition-render-queue"            , schedule: "*/5 * * * *" },
  { path: "/api/cron/director-reel-render"                , schedule: "*/5 * * * *" },
  { path: "/api/cron/listing-promo-render"                , schedule: "*/5 * * * *" },
  { path: "/api/cron/newsletter-video-render"             , schedule: "*/5 * * * *" },
  { path: "/api/cron/portal-stream-projector"             , schedule: "*/5 * * * *" },
  { path: "/api/cron/agent-health-check"                  , schedule: "0 * * * *" },
  { path: "/api/cron/automation-error-monitor"            , schedule: "0 * * * *" },
  { path: "/api/cron/connector-auto-applier"              , schedule: "0 * * * *" },
  { path: "/api/cron/consent-recovery"                    , schedule: "47 * * * *" }, // (staggered r43)
  { path: "/api/cron/listing-promo-catchup"                      , schedule: "0 * * * *" },
  { path: "/api/cron/open-house-reminder"                 , schedule: "0 * * * *" },
  { path: "/api/cron/predictive-listing-execute"          , schedule: "0 * * * *" },
  { path: "/api/cron/publish-newsletters"                 , schedule: "0 * * * *" },
  { path: "/api/cron/connector-health"                    , schedule: "34 */12 * * *" }, // (staggered r43)
  { path: "/api/fatigue/cron"                             , schedule: "0 */12 * * *" },
  { path: "/api/cron/approval-push"                       , schedule: "52 */2 * * *" }, // (staggered r43)
  { path: "/api/cron/calendar-sync"                       , schedule: "0 */2 * * *" },
  { path: "/api/cron/deal-health-scan"                    , schedule: "0 */4 * * *" },
  { path: "/api/cron/pattern-scan"                        , schedule: "0 */4 * * *" },
  { path: "/api/cron/closing-orchestration"               , schedule: "0 */6 * * *" },
  { path: "/api/cron/dotloop-sync"                        , schedule: "0 */6 * * *" },
  { path: "/api/cron/earnings-rollup"                     , schedule: "0 1 * * *" },
  { path: "/api/cron/partners-meeting"                    , schedule: "22 1 * * 1" }, // (staggered r43)
  { path: "/api/cron/partners-meeting?phase=deliver"      , schedule: "12 16 * * 1" }, // (staggered r43)
  { path: "/api/cron/ghost-detection"                     , schedule: "12 10 * * *" }, // (staggered r43)
  { path: "/api/cron/distribute-podcast-episodes"         , schedule: "0 10 * * 2" },
  { path: "/api/cron/referral-asks"                       , schedule: "22 10 * * 2" }, // (staggered r43)
  { path: "/api/cron/podcast-weekly-auto"                 , schedule: "0 10 * * 3" },
  { path: "/api/cron/competitor-ads-exa"                  , schedule: "0 11 * * *" },
  // Content-intel scan runs an hour BEFORE the ads scan so the Marketing
  // Studio's briefs have the organic + trending picture first (round 5-7).
  { path: "/api/cron/content-intel-scan"                  , schedule: "0 10 * * *" },
  // Brand listening (wave 139H) — four ticks a day; each tenant listens ONCE per UTC day (the action
  // ledger replays later ticks for free), so the ticks only spread the fleet across the bounded budget.
  { path: "/api/cron/brand-listening"                     , schedule: "23 9,13,17,21 * * *" },
  // Local intelligence (wave 144G) — two ticks a day; each tenant gathers ONCE per UTC day (the action
  // ledger replays the second tick for free), so the ticks only spread the fleet across the bounded budget.
  { path: "/api/cron/local-intel"                         , schedule: "37 7,15 * * *" },
  { path: "/api/cron/stale-contact-monitor"               , schedule: "15 11 * * *" }, // (staggered r43)
  { path: "/api/cron/long-term-nurture"                   , schedule: "0 11 * * 1" },
  { path: "/api/cron/recruit-outreach"                    , schedule: "12 11 * * 1" }, // (staggered r43)
  { path: "/api/cron/vendor-review-requests"              , schedule: "42 13 * * *" }, // (staggered r43)
  { path: "/api/cron/weekly-income-digest"                , schedule: "0 13 * * 1" },
  { path: "/api/cron/voice-week-in-review"                , schedule: "30 14 * * 1" },
  { path: "/api/cron/education-delivery"                  , schedule: "0 14 * * 3" },
  { path: "/api/cron/engagement-scores"                   , schedule: "0 2 * * *" },
  { path: "/api/cron/territory-metrics"                   , schedule: "12 2 * * *" }, // (staggered r43)
  { path: "/api/cron/sphere-weekly"                       , schedule: "12 22 * * 0" }, // (staggered r43)
  { path: "/api/cron/revenue-protection-rollup"           , schedule: "15 3 * * *" }, // (staggered r43)
  { path: "/api/cron/billing-dunning"                     , schedule: "0 14 * * *" },
  // Platform Sentinel — daily fleet watch → proposed staff actions with drafted outreach.
  { path: "/api/cron/platform-sentinel"                   , schedule: "12 12 * * *" }, // (staggered r43)
  // Automatic business registration (wave 83D): poll number ports + land completed numbers, then walk each
  // tenant's A2P 10DLC / toll-free registration through Twilio's async reviews (hours–weeks) — hourly is ample.
  { path: "/api/cron/carrier-registration-tick"           , schedule: "41 * * * *" },
  { path: "/api/cron/webhook-deliveries"                  , schedule: "*/5 * * * *" }, // tenant outbound webhooks: enqueue from lifecycle_events + drain due deliveries (round 24)
  { path: "/api/cron/affiliate-commissions"               , schedule: "0 6 28 * *" }, // monthly MRR commission accrual, idempotent per (referral, period) (round 24)
  { path: "/api/cron/stripe-drift"                        , schedule: "0 9 * * 1" }, // weekly plan-catalog vs Stripe price drift watch — notifies superadmins, never auto-fixes (round 33)
  { path: "/api/cron/ai-overage-billing"                  , schedule: "23 1 1 * *" }, // monthly, 1st 01:23 UTC — bills the CLOSED period's derived AI overage as Stripe invoice items; idempotent per (brokerage, period) via ai_overage_invoices claim (m479)
  { path: "/api/cron/platform-lead-distribution"          , schedule: "0 */2 * * *" }, // batch sweep for platform leads whose inline distribution found no subscriber — speed-to-lead once a zip gains one (round 38)
  { path: "/api/cron/platform-prospect-followup"          , schedule: "0 15 * * *" },
  { path: "/api/cron/platform-product-autopilot"          , schedule: "0 13 * * 1" }, // Monday: the platform's own acquisition posts + one ProductPromoReel render, gated (2026-09-07)
  { path: "/api/cron/support-sla"                         , schedule: "30 * * * *" },
  { path: "/api/cron/showing-lifecycle"                   , schedule: "15 * * * *" },
  { path: "/api/cron/open-house-followup"                 , schedule: "45 * * * *" },
  // THE CAPABILITY RADAR — weekly, Monday 12:00 UTC. The OS searches the web for
  // capabilities it does not have yet, records each once as a disabled beta
  // feature flag and tells platform staff (lib/kernel/capability-radar.ts).
  { path: "/api/cron/capability-radar"                    , schedule: "0 12 * * 1" },
  { path: "/api/cron/voice-call-analysis"                 , schedule: "20 * * * *" },
  // Zoom transcript reconciliation (lane Z2) — re-asks Zoom's recordings API for
  // past meetings whose transcript webhook never landed, and feeds the SAME
  // ingest the webhook uses. Every 2h: transcripts render within an hour of the
  // meeting, so a lost delivery recovers inside two ticks; batch-bounded (25).
  { path: "/api/cron/zoom-transcript-reconcile"           , schedule: "25 */2 * * *" },
  { path: "/api/cron/overnight-digest"                    , schedule: "30 12 * * *" },
  { path: "/api/cron/board-packet"                        , schedule: "0 13 1 * *" },
  { path: "/api/cron/board-packet?phase=deliver"          , schedule: "0 13 2 * *" },
  { path: "/api/cron/qbr-invitations"                     , schedule: "42 14 1,2,3,4,5,6,7 1,4,7,10 *" }, // quarterly QBR invites, self-gates to the Q window (round 28) (staggered r43)
  { path: "/api/cron/signature-chase"                     , schedule: "0 15 * * *" },
  { path: "/api/cron/listing-propensity"                  , schedule: "0 14 * * 2" },
  { path: "/api/cron/video-plays"                         , schedule: "30 15 * * *" },
  { path: "/api/cron/photo-intelligence"                  , schedule: "15 5 * * *" },
  { path: "/api/cron/send-email-campaigns"                , schedule: "10,25,40,55 * * * *" },
  { path: "/api/cron/credential-refresh"                  , schedule: "0 7 * * *" },
  { path: "/api/cron/tenant-safety-scan"                  , schedule: "22 4 * * *" }, // (staggered r43)
  { path: "/api/cron/lead-scraping"                       , schedule: "0 5 * * *" },
  { path: "/api/cron/lifetime-npv-forecast-rollup"        , schedule: "15 5 * * *" }, // (staggered r43)
  { path: "/api/cron/market-data-refresh"                 , schedule: "0 5 * * *" },
  { path: "/api/cron/actor-health"                        , schedule: "0 6 * * *" },
  { path: "/api/cron/compliance-monitoring"               , schedule: "22 6 * * *" }, // (staggered r43)
  { path: "/api/cron/contact-enrichment"                  , schedule: "0 6 * * *" },
  { path: "/api/cron/content-intel-reddit"                , schedule: "0 6 * * *" },
  { path: "/api/cron/predictive-listing-scoring"          , schedule: "0 6 * * *" },
  { path: "/api/cron/team-heatmap-snapshot"               , schedule: "42 6 * * *" }, // (staggered r43)
  // TOMBSTONE (wave 155): "/api/deal-health/cron" (app/api/deal-health/cron/route.ts) RETIRED — a daily duplicate of the 4-hourly deal-health sweep. Both ran
  // calculateDealHealth over every open deal; this one asked no decision door, emitted no event and opened no intervention.
  // SURVIVOR: app/api/cron/deal-health-scan/route.ts:35 (GET), which now also carries the duplicate's soft-delete filter.
  { path: "/api/cron/annual-home-value-reports"           , schedule: "0 7 * * *" },
  { path: "/api/cron/blog-cadence-tick"                   , schedule: "0 7 * * *" },
  { path: "/api/cron/newsletter-cadence-tick"             , schedule: "0 7 * * *" },
  { path: "/api/cron/social-cadence-tick"                 , schedule: "15 7 * * *" }, // (staggered r43)
  { path: "/api/cron/content-intel-rss"                   , schedule: "0 7 * * *" },
  { path: "/api/cron/wealth-opportunity-scan"             , schedule: "0 7 * * *" },
  // TOMBSTONE (lane 86G2): "/api/fatigue/calculate" (0 7 * * *) — a duplicate
  // fatigue sweep that exported only POST, so this dispatcher's GET got 405 on
  // every run. Merged onto lib/fatigue/fatigue-calculator.ts runFatigueSweep (86G2 named it calculateAllBuyerFatigue; renamed in 87A);
  // the one scheduled sweep is "/api/fatigue/cron" above.
  { path: "/api/cron/asset-manager-weekly"                , schedule: "32 7 * * 1" }, // (staggered r43)
  { path: "/api/cron/campaign-orchestrator-weekly"        , schedule: "42 7 * * 1" }, // (staggered r43)
  { path: "/api/cron/buyer-market-watch"                  , schedule: "0 8 * * *" },
  { path: "/api/cron/proactive-intelligence"              , schedule: "22 7 * * *" }, // (staggered r43)
  { path: "/api/cron/content-performance-aggregator"      , schedule: "0 8 * * *" },
  { path: "/api/cron/em-receipt-watcher"                  , schedule: "0 8 * * *" },
  { path: "/api/property-alerts/run?frequency=daily"      , schedule: "0 8 * * *" },
  { path: "/api/cron/seller-updates"                      , schedule: "0 8 * * 1" },
  { path: "/api/property-alerts/run?frequency=weekly"     , schedule: "0 8 * * 1" },
  { path: "/api/cron/prompt-calibration"                  , schedule: "12 8 * * 2" }, // (staggered r43)
  { path: "/api/cron/farm-mail-weekly"                    , schedule: "12 8 * * 4" }, // (staggered r43)
  { path: "/api/property-alerts/run?frequency=twice_daily", schedule: "0 8,17 * * *" },
  { path: "/api/cron/bundle-attribution-rollup"           , schedule: "0 9 * * *" },
  { path: "/api/cron/lifetime-customer-touchpoints"       , schedule: "0 9 * * *" },
  { path: "/api/cron/onboarding-health"                   , schedule: "0 9 * * *" },
  { path: "/api/cron/onboarding-reminders"                , schedule: "0 9 * * *" },
  { path: "/api/cron/stale-lead-monitor"                  , schedule: "15 9 * * *" }, // (staggered r43)
  { path: "/api/cron/listing-seller-update-video"         , schedule: "22 9 * * 1" }, // (staggered r43)
  { path: "/api/cron/marketing-agent-weekly"              , schedule: "12 9 * * 1" }, // (staggered r43)
  { path: "/api/cron/voice-distiller-weekly"              , schedule: "0 9 * * 5" },
  { path: "/api/cron/showing-prep"                        , schedule: "15 * * * *" },
  { path: "/api/cron/deadline-watcher"                    , schedule: "45 * * * *" }, // (staggered r43)
  { path: "/api/cron/task-overdue"                        , schedule: "20 * * * *" }, // TASK_OVERDUE had live notification_rules and no emitter (wave 26)
  { path: "/api/cron/task-due"                            , schedule: "25 * * * *" }, // TASK_DUE had live notification_rules/campaign_sequences and a dead calendar_events emitter (lane CB, 2026-09-08)
  // AI callback dispatch — the EXECUTOR half of the owner's ruling (wave 55):
  // "make a task to call a person back and then do the call back when it is
  // time." Every 5 minutes: a callback promised "in an hour" should not slip
  // by a full task-due cycle before the ISA actually dials.
  { path: "/api/cron/ai-callback-dispatch"                , schedule: "*/5 * * * *" },
  // Wave 58 — the "updated" half of the D-ID Agents live-avatar ruling: a
  // twin/voice edit propagates to the already-created D-ID Agent record
  // autonomously (never a button-only path). Modest cadence — a PATCH is
  // idempotent and cheap, this is eventual-consistency maintenance, not a
  // latency-sensitive loop.
  { path: "/api/cron/did-agent-sync"                      , schedule: "0 */4 * * *" },
  // Wave 60 built /api/cron/live-agent-session-sweep here on its own */5
  // schedule (closes any live_agent_sessions row, m624 WRITTEN NOT APPLIED,
  // whose heartbeat has gone silent for >10min). Wave 62
  // (docs/vercel-cron-usage-2026-09.md) FOLDED it into the existing */5
  // queue-drain tick below — same owner (cron_manager), same cadence, one
  // fewer Vercel Function invocation per tick. Survivor:
  // app/api/cron/queue-drain/route.ts:drainLiveAgentSessionSweep (registered
  // at "/api/cron/queue-drain" a few lines down this file).
  { path: "/api/cron/message-needs-response"               , schedule: "35 * * * *" }, // MESSAGE_NEEDS_RESPONSE had live notification_rules and no emitter (lane CB, 2026-09-08)
  // ── Wave 26: five runners that existed, were proved, and had NO trigger ────
  // Each was reachable only from its own simulator; the capability had never run
  // against a live tenant. Cadence is chosen from what each one WATCHES.
  //
  // Wire fraud is the one that cannot wait: a spoofed wire is a same-day,
  // irreversible loss, so the sentinel ticks four times an hour on free minutes.
  { path: "/api/cron/wire-fraud-sentinel"                 , schedule: "4,19,34,49 * * * *" },
  // Pre-offer property red flags — a buyer's target list changes over days, and
  // the runner spends an AI call per flagged property, so six-hourly + capped.
  { path: "/api/cron/deal-killer-radar"                   , schedule: "40 */6 * * *" },
  // Agent workload is a daily-grain fact; the output is a gated rebalance
  // recommendation a broker reads once a day. Wave 81A: the same tick reverts
  // expired TEMPORARY books transfers first (lib/agents/agent-books.ts
  // revertExpiredBookTransfers) — the returning agent's book is theirs again
  // before their workload is read.
  { path: "/api/cron/capacity-guardian"                   , schedule: "50 6 * * *" },
  // The cross-lane "about to be dropped" digest — one gated card per tenant per day.
  { path: "/api/cron/nothing-dropped-sweep"               , schedule: "8 13 * * *" },
  // Move-up choreography: turns on a listing stage + close date, so six-hourly
  // catches a morning stage change without waiting for tomorrow.
  { path: "/api/cron/dual-transaction-timing"             , schedule: "28 */6 * * *" },
  // Offer expiry — the unattended door for PENDING → EXPIRED. `markOfferExpired`
  // is session-gated by design, so without this nothing ever expired an offer
  // whose `offers.response_deadline` had passed. Offset from deadline-watcher.
  { path: "/api/cron/offer-expiry"                        , schedule: "52 * * * *" },
  { path: "/api/cron/marketing-agent-weekly-measure"      , schedule: "30 22 * * 0" },
  { path: "/api/cron/refresh-market-rates"                , schedule: "30 6 * * *" },
  { path: "/api/cron/market-insights-weekly"              , schedule: "30 6 * * 1" },
  { path: "/api/cron/content-intel-exa"                   , schedule: "30 6,14 * * *" },
  { path: "/api/cron/content-intel-apify"                 , schedule: "30 7 * * *" },
  // Wave 154 (lane 154G1): Nextdoor public-post TOPIC research — reworded topics only, never a person (owner R1 / R2).
  { path: "/api/cron/content-intel-community"             , schedule: "45 7 * * *" },
  { path: "/api/cron/quarterly-home-value-reports"        , schedule: "30 7 * * *" },
  { path: "/api/cron/sphere-resonance"                    , schedule: "30 7 * * *" },
  { path: "/api/cron/weekly-ai-metrics"                   , schedule: "54 7 * * 1" }, // (staggered r43)
  { path: "/api/cron/variant-outcomes-aggregator"         , schedule: "30 8 * * *" },
  // Permit signal scan — the daily cadence socrata-market-registry.ts described in prose and
  // nobody built: recentPermits() per registered dataset per ACTIVE brokerage market, matched to
  // the tenant's own leads by address, filed into motivated_seller_signals. Off-peak and daily:
  // city portals publish overnight and the 7-day lookback absorbs their backfill.
  { path: "/api/cron/permit-signal-scan"                  , schedule: "40 5 * * *" },
  // Conversation-insights refresh — the TRIGGER for the one conversation_insights
  // writer (updateConversationMemory). Sweeps conversations whose message activity
  // is newer than their stored insight and re-extracts, so the communications-
  // intelligence dashboard, the AI-quality review count and the buyer-search
  // intent merge read live numbers instead of a table nothing ever wrote to.
  // Every 4 hours, capped at 25 AI extractions per run (cost bound in the route).
  { path: "/api/cron/conversation-insights-refresh"       , schedule: "35 */4 * * *" },
  // Network intelligence (wave 107F) — weekly: k-anonymous platform benchmarks from OPTED-IN tenants
  // (the only writer of network_benchmarks), then per-tenant strategy learning against them.
  { path: "/api/cron/network-intelligence"                , schedule: "47 5 * * 1" },
  // Team optimization (wave 108G) — weekly, after network intelligence: each tenant's manager team co-proposes bounded
  // optimizations (lib/kernel/self-optimization.ts), promoted only within class + authority + the autonomous list.
  { path: "/api/cron/team-optimization"                   , schedule: "13 6 * * 1" },
]

/** Pure: one cron field against a value. Supports "*", "*\/n", "a,b,c". */
export function cronFieldMatches(field: string, value: number): boolean {
  if (field === "*") return true
  const step = field.match(/^\*\/(\d+)$/)
  if (step) return value % Number(step[1]) === 0
  return field.split(",").some((part) => Number(part) === value)
}

/** Pure: is this schedule due at this UTC minute? (minute hour dom month dow) */
export function isDue(schedule: string, at: Date): boolean {
  const fields = schedule.trim().split(/\s+/)
  if (fields.length !== 5) return false
  const [min, hour, dom, month, dow] = fields
  return (
    cronFieldMatches(min, at.getUTCMinutes()) &&
    cronFieldMatches(hour, at.getUTCHours()) &&
    cronFieldMatches(dom, at.getUTCDate()) &&
    cronFieldMatches(month, at.getUTCMonth() + 1) &&
    cronFieldMatches(dow, at.getUTCDay())
  )
}

/** Pure: every registered path due at this minute. */
export function duePaths(at: Date): string[] {
  return CRON_REGISTRY.filter((c) => isDue(c.schedule, at)).map((c) => c.path)
}

/** Injectable seam: how a due path gets invoked (tests inject; prod uses fetch). */
export type CronFetcher = (url: string, headers: Record<string, string>) => Promise<{ ok: boolean; status: number }>

// Wave 149Z (lane 149J Outside-lane K — 143H-SO-03 / OL-08): the dispatcher stops WAITING after 55 s, but the target route
// keeps running on its own invocation (its maxDuration governs it). A TimeoutError here therefore means "invoked, still
// running — outcome not observed by the dispatcher", reported as 202 and listed in `stillRunning`, never as a failure and
// never as a completed run. Every other error (DNS, refused, 4xx/5xx) is still a failure.
const realFetcher: CronFetcher = async (url, headers) => {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(55_000) })
    return { ok: res.ok, status: res.status }
  } catch (e) {
    if ((e as { name?: string } | null)?.name === "TimeoutError") return { ok: true, status: 202 }
    throw e
  }
}

export interface DispatchResult {
  due: number
  dispatched: number
  failures: Array<{ path: string; error: string }>
  /** Invoked, but the dispatcher stopped waiting (202) — the run's outcome is the route's own log, not observed here. */
  stillRunning?: string[]
}

/**
 * Fan out every due cron for this minute. Targets keep their own verifyCronAuth —
 * the dispatcher forwards the same Bearer CRON_SECRET header Vercel would send.
 */
export async function dispatchDueCrons(
  opts: { now?: Date; fetcher?: CronFetcher; baseUrl?: string } = {},
): Promise<DispatchResult> {
  const now = opts.now ?? new Date()
  const fetcher = opts.fetcher ?? realFetcher
  const base = (opts.baseUrl
    ?? process.env.CRON_DISPATCH_BASE_URL
    ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null)
    ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null))
  if (!base) throw new Error("[cron-dispatch] no base URL (CRON_DISPATCH_BASE_URL / VERCEL_PROJECT_PRODUCTION_URL)")
  const secret = process.env.CRON_SECRET
  if (!secret) throw new Error("[cron-dispatch] CRON_SECRET not configured")

  const due = duePaths(now)
  const failures: Array<{ path: string; error: string }> = []
  const stillRunning: string[] = []
  const results = await Promise.allSettled(
    due.map((path) => fetcher(`${base}${path}`, { authorization: `Bearer ${secret}` })),
  )
  results.forEach((r, i) => {
    if (r.status === "rejected") failures.push({ path: due[i], error: String(r.reason?.message ?? r.reason) })
    else if (!r.value.ok) failures.push({ path: due[i], error: `HTTP ${r.value.status}` })
    else if (r.value.status === 202) stillRunning.push(due[i])
  })
  return { due: due.length, dispatched: due.length - failures.length, failures, stillRunning }
}
