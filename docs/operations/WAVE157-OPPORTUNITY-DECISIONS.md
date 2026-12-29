# Wave 157 — opportunity decisions (lane 157K)

**For the owner.** At most five opportunities, and only ones whose source, provenance, right, cost and destination are implemented in
code today. Every code reference below names a symbol that exists in its file (`scripts/wave157-k-guard.ts` §G checks each one). No
provider was called, nothing was bought, no key was requested. Everything proven here is **SIMULATED** (in-memory database, counted
seams). Spend stays **HELD** wherever no dollars or contract are on record (D27): "up to 100 RentCast calls" is a planning ceiling, not
permission to spend, and no Datafiniti or Versium billing is assumed.

## The rule every paid request now follows (W157-27)

Before any paid request, the one chooser (`lib/ai-isa/property-lookup-rail.ts decidePrePull`) asks, in this order, and names the first
check that stops the purchase: a cached usable answer; the same-tenant subject; a previously purchased record (a public property fact
may be reused across tenants, a person record only by the tenant that bought it); source currentness; jurisdiction; the provider account
owner (platform activation, or the tenant's own connected account); quota and budget; a contracted right; marginal value. Concurrent
lookups for one subject collapse into one charged request (`lib/ai-isa/property-lookup-rail.ts chargedSingleFlight`; RentCast's own
single-flight already did this for addresses); across serverless instances the Versium append rides the existing paid-egress rail
under a deterministic key (`lib/ai-isa/property-lookup-rail.ts paidLookupKey`), so a second instance finds the first one's claim or
receipt. A dormant provider is never a fallback for a capability an active provider serves, and keeps a capability only it sells
(`lib/ai-isa/property-lookup-rail.ts decidePlatformProviderUse` — ratified D04 "keep proven unique capabilities, no dormant failover").

## D04 purpose table (for the owner sheet)

Classified from the route table (`CONTACT_PROVIDER_ROUTES`) and the code. UNIQUE = no active licensed provider serves the capability:
it keeps working exactly as before while `PROVIDER_ACTIVATION.<provider>.survivorDoors` is `owner_confirmation_pending`, and every
decision line says "unique capability; licence confirmation pending with the owner". REDUNDANT = an active provider serves it: the
dormant account is never asked, automatically or as a fallback, and a person reads a plain sentence (no provider name, no licensing
detail). The owner's two choices for every row: **record the contract** in `PROVIDER_ACTIVATION` (the provider becomes `active`; a
redundant row then routes by price / owner order again) or **set `survivorDoors: "closed"`** (a unique row is then refused with the
licence reason). Neither switch was flipped by this lane.

| Purpose (doors) | Capability | Class | Served by now |
|---|---|---|---|
| Motivated-seller / quicklist list building — lead-scraping cron pulls, intent campaign, pooled pull, Smart Search subscriptions and their hydration, incremental property search (investor off-market runner, territory listing feed), neighbor farm, expired-listing owner record, BatchRank, investor buy-box preview (MCP) | `motivated_seller_list` | UNIQUE | BatchData platform account — works as before, licence pending |
| Enrichment drain's property-dataset step (mortgage balance, equity, foreclosure status, last deed) | `property_lien_status` | UNIQUE | BatchData — works as before, licence pending |
| DNC / TCPA / line-type scrub (phone-scrub runner, TCPA gate, MCP check tools) | `dnc_tcpa` | UNIQUE | BatchData — works as before, licence pending. Closing it makes scrubs defer (nothing unscrubbed is dialed) |
| Skip trace / reverse skip trace (drain failover, reverse-trace wrapper, MCP skip tools) | `owner_contact` / `reverse_contact` | REDUNDANT | Versium (active). BatchData never asked |
| Valuation backup (`requestPropertyValuation`, AVM / record fallback, MCP comparables) | `property_valuation` | REDUNDANT | RentCast (active). BatchData never the fallback |
| Address / ownership lookups (lead-intelligence property intelligence, property ownership, behaviour enrichment; MCP property lookups) | `property_facts` | REDUNDANT | **RentCast's property record** (owner-ordered head of `property_facts`) through `lib/avm/provider-chain.ts requestPropertyFacts` — the chooser, the shared cache first, one charge across instances. Fields only the dormant dataset carried (mortgage balance, equity, foreclosure status, deed type) and the value estimate (a separate valuation) are shown as "not available from the current source" with the reason. The plain sentence remains only when the chooser refuses (budget, ceiling, no tenant). The seller-signal probe stays UNIQUE (`motivated_seller_list`) |
| Person / employment profile (deal investigator, contact enrichment, lead-intelligence profile, contact-validation identity match) | `person_profile` | UNIQUE | PeopleData platform account — works as before, licence pending |
| Email validation, deep tier (email verifier, quick-action verify) | `email_validation` | UNIQUE on the routed stack (Versium sells one, but no transport is built — `NOT_ROUTED_SURVIVOR` in `lib/external/versium-client.ts`) | PeopleData — works as before, licence pending |
| Contact points (quick-action re-enrich, signal re-scrape, MCP `lead_skip_trace`, drain / promotion failover, reverse-trace fallback) | `owner_contact` / `reverse_contact` | REDUNDANT | Versium. PeopleData never asked; the quick action and MCP tool return a plain sentence |
| Wallet balance / consumption, Smart Search list / delete, MCP tool listing | account read | not a purchase | released as before |

## Decision table

| # | Opportunity (the real signal) | Source and provenance | Right | Cost | Destination | Code |
|---|---|---|---|---|---|---|
| O1 | A tenant's **own delivered post measured above its own baseline** becomes an ORIGINAL fresh piece on the idea (D05), and optionally Omnipresence variants once that master is approved | `social_posts` published **with the provider's external id** (the publish cron's acknowledgement); the post's **latest** `social_engagement_tracking` capture; the tenant's own 28-day baseline view with its sample size. Unmeasured = **unknown**, nothing filed | own content (`own_content`); author is the brand owner | $0 provider; AI drafting under the plan's entitlement and spend check (platform-covered, per-tier overage) | Command Center approval (`/dashboard/admin/command-center`), then the publish cron | `lib/repurpose/refurbish-run.ts produceOwnContentWinnerTopics`, `lib/repurpose/refurbish-idea.ts refurbishTriggerVerdict`, `lib/repurpose/refurbish-idea.ts OWN_WINNER_POLICY` |
| O2 | A question **the tenant's own customers keep asking** (≥ 3 distinct people in 60 days — the privacy floor) becomes a portal answer, an educational video or a calculator explainer | website / portal assistant questions counted over the floor; first-party | first party | $0 provider; AI drafting under entitlement | Blog / portal answer (`/dashboard/marketing/blog`), education video (`/dashboard/videos/education`) | `lib/customer-intelligence/website-question-topics.ts adoptLiveSubjectKeys`, `lib/content-intel/topic-intelligence.ts routeTopicEvidence` |
| O3 | A **verified local event** from an authorized calendar becomes the newsletter's community section, with a flyer if the office wants print; a **cancellation** returns every scheduled derived draft to draft | typed event sources with recorded terms (syndication feed) or a license reference (licensed feed); event key, date and status re-read each pass | `public_read_reworded` (syndication) or licensed | $0 for syndication feeds; a licensed feed only with its license on record | Newsletters (`/newsletters`), marketing studio for print | `lib/newsletter/local-events.ts runLocalEventsPass`, `lib/newsletter/local-events.ts authorizeEventSource` |
| O4 | **Comparables and property facts for an address the tenant is already working** (CMA, seller net sheet, listing presentation) — bought once, reused | RentCast (active), behind the tenant gate, the platform ceiling (1,000 plan-included requests until the owner sets one), the 30-day cache and single-flight; non-disclosure states carry a caveat | RentCast API page statement only (Terms of Use not read) | $0.074 per **successful** request at the Foundation rate; $0 on a cache hit; failed requests are not booked; **spend beyond the plan-included ceiling is HELD** | The CMA / net-sheet doors | `lib/avm/provider-chain.ts requestPropertyComparables`, `lib/ai-isa/property-lookup-rail.ts decidePrePull`, `lib/cma/ai-cma-orchestrator.ts nonDisclosureSaleCaveat` |
| O5 | An **authorized competitor theme** (a competitor on this tenant's own watchlist) becomes an ORIGINAL, idea-only piece in the subscriber's voice. Agent-joining, recruiting and brand-only announcements are excluded; captions and media are never copied | competitor ads bound to an active watchlist row in this tenant; the pool stores a rewording, never the caption (stripped at intake) | idea only | $0 provider for the creative; the watch's own scan books its own spend | Command Center approval | `lib/repurpose/refurbish-run.ts startTopicRefurbish`, `lib/content-intel/topic-intake.ts classifyTopicExclusion`, `lib/competitive-intel/promote-to-topic-bank.ts promoteCompetitorAdsToTopicBank` |

Every route in the topic brief now links to the page where the tenant acts on it, and an approved piece can ride a campaign bundle
(`lib/content-intel/topic-intelligence.ts TOPIC_ROUTE_DESTINATIONS`). The brief's cost block divides spend by **delivered** assets
(provider-acknowledged posts); before the first delivery it says **unknown**, and it lists charged calls per source.

## Territory × freshness × evidence × provider economics

| Signal | Names a person? | Freshness window | Evidence it carries | Provider economics | Where it may go |
|---|---|---|---|---|---|
| Own delivered post above baseline | no (the tenant's own content) | 28-day baseline; topic fresh 14 days | measured (provider acknowledgement + engagement capture) | $0 | original content (O1) |
| Repeated first-party question | no (counted over a privacy floor) | 60 days | measured count of distinct askers | $0 | education content (O2) |
| Verified local event | no | until the event; re-checked each pass | authorized source, dated | $0 / licensed | newsletter, flyer (O3) |
| Address the tenant already works | the tenant's own subject only | RentCast cache 30 days (AVM 14) | provider record | per successful request, under the ceiling | CMA, net sheet (O4) |
| Competitor theme on the tenant's watchlist | no | 30 days | idea only, no borrowed metric | $0 creative | original content (O5) |
| Public first-person request (e.g. a voluntary FSBO post) | yes | the play's own window | grounded statement | — | RawData only — owned by lane 157H (`ingestRawSourceBatch`), not this table |
| Building permit | **no** — a permit is not an owner who wants to sell | 156I permit rules | public record (licensed dataset only) | — | property / territory research and education only |
| Military PCS bulletin | **no** — a general bulletin is not a roster | per bulletin | public notice | — | market-wide education only |

## RESEARCH ONLY (no source access, right or contract — no code was written for these)

- **Datafiniti permit and business-at-address join** — dormant pending rights; its license for a multi-tenant SaaS was never read.
- **Versium contact append for public seller statements** — the signed SaaS / reseller terms are unverified (the Reseller tier requires a
  registered data broker); outreach rights unknown.
- **Opt-in top-producer lesson shared across a tenant circle** — no opt-in and privacy record for sharing one agent's method with others
  exists; RESEARCH ONLY until one does.
- **Public policy change → verified explainer / podcast episode** — credited news headlines reach the pool (`news_article`), but no
  authoritative policy-source registry with recheck exists; RESEARCH ONLY beyond the credited-headline newsletter route.
- **Perplexity Search API vs Exa benchmark** — paid, not authorized.

## Owner decisions this table depends on

1. Per provider, the two choices in the D04 table above: record the contract in `PROVIDER_ACTIVATION`, or set `survivorDoors: "closed"`.
   Until then UNIQUE purposes keep working (licence pending, said on each decision) and REDUNDANT ones never reach the dormant account.
2. Whether mortgage / equity detail is worth a licensed source: RentCast's record does not carry it, so those fields read "not available
   from the current source" (the drain's `property_lien_status` step on BatchData — UNIQUE, licence pending — is the only source today).
3. The RentCast plan and monthly ceiling (m1019) — until set, the platform stops at the 1,000 plan-included requests.
