# Wave 159 — owner-ruling matrix (OC-1 … OC-31)

Lane 159J, 2026-12-07, at the lane's head on integration head `5ef96e983` (re-merged; OC-10, OC-11 and OC-13 re-derived from lane A1's landed source).

**How each row was built.** Every row starts from the SOURCE: a symbol, declared in the named file at this head. It is then
checked against the lane reports, and a report alone never makes a row PASS. "PASS—CODE" here means BOTH of these hold:
1. A guard drives or reads the canonical code.
2. This lane re-ran that guard at this head, one at a time, at 3072 MB, and it exited 0.

If no source was found, the row says **SOURCE NOT FOUND** and names what it depends on.

**What the guard checks.** `scripts/wave159-j-guard.ts` re-reads this table on every run:
- OC-1..OC-31 appear once each, in order;
- every `file:symbol` is declared in its file;
- every `test:` key is a registered script;
- every evidence cell uses the vocabulary;
- no SOURCE NOT FOUND row reads PASS.

**Evidence vocabulary:** PASS—CODE · PASS—RENDERED · PASS—LIVE READ · PASS—LIVE E2E · PASS—PROVIDER · OWNER-HELD · PARTIAL ·
NOT RUN · NOT PROVEN · FAIL.

**Guards this lane re-ran (exit 0 unless said):** `test:wave159-a0`, `test:wave159-a0b`, `test:wave159-a1`, `test:wave159-a2`,
`test:wave159-a4`, `test:wave159-d`, `test:wave159-e1`, `test:wave159-e2`, `test:wave159-g`, `test:wave159-h`, `test:wave159-i`,
`test:wave159-k2` (171/0), `test:wave159-k3` (60/0), `test:wave159-l`, `test:wave159-p` (74/0), `test:wave159-s`, `test:wave159-t`,
`test:wave159-v`, `test:tour-optimizer` (32/0), `test:voice-team` (17/0), `test:content-command-center` (435/0).

`test:subscription-acceptance` is **49 passed, 1 failed** (D9 SEPARATION). It fails both at this head and at the integration
head before this lane: lane L's legal receipts now read `platform_tos_acceptances` inside `lib/legal/subscription-agreement.ts`.
It is reported as CROSS-LANE, and this lane did not change it.

| OC | Owner ruling | Canonical file / function | Manager | Arbiter route | Input / trigger | Write / read | Authority | Receipt | Retry | UI | Positive test | Negative test | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OC-1 | Broker owner = the whole tenant; the leadership grant is recorded at creation and backfilled; a claimed type with no evidence fails | `lib/kernel/tenant-creation.ts:materializeOwnerLeadershipGrant`, `lib/kernel/resolve-user-office.ts:isOwnerOfRecord` | `data_steward` | none — an authority rule, not an arbitration | tenant creation; the validated backfill (owner SQL) | writes the scope membership; read by every reach rule | owner of record only; never cross-tenant | the ledgered tenant creation | resumable provisioning | the owner's tenant-wide pages | `test:wave159-a0` | `test:wave159-a4` | PASS—CODE (the backfill is an owner SQL packet; its live application is not read here) |
| OC-2 | Office broker = own office, including that office's billing page (read) and voice board | `lib/auth/agent-work-oversight.ts:assertOfficeBillingReach` | `compliance_officer` | none — reach rule | a billing page or board read | read only; payment and refund writes stay with finance or the owner | office broker over their own office | refusals in plain English | n/a (a read) | office billing page | `test:wave159-a0` | `test:wave159-a0` | PASS—CODE |
| OC-3 | Team lead = own team (+ explicit collaboration grants) | `lib/auth/agent-work-oversight.ts:assertOverseesAgentWork`, `lib/auth/agent-work-oversight.ts:resolveAgentWorkListScope` | `compliance_officer` | none — reach rule | any agent-work door | read scope for every list; gate for every write | team lead over `teams.team_lead_id` | refusal text | n/a | team boards | `test:wave159-a0` | `test:wave159-a2` | PASS—CODE |
| OC-4 | A compliance officer is NOT read-only: within scope they correct, approve and send — recorded, version-checked; never the books | `lib/auth/agent-work-oversight.ts:authorizeComplianceWrite`, `lib/auth/agent-work-oversight.ts:withComplianceWrite` | `compliance_officer` | the Command Center approval → the release carries the decision | a correction, an approval or a send | writes are version-checked and ledgered | the compliance seat within its granted scope | the compliance write's ledger row | version conflict → refused, re-read | Command Center (approve / send) | `test:wave159-k2` | `test:wave159-a3` | PASS—CODE |
| OC-5 | A transaction coordinator and a human ISA see only the Contacts, Listings and Deals assigned to them | `lib/auth/agent-work-oversight.ts:assertAssignedWork`, `lib/transactions/role-guard.ts:decideDealDesk`, `app/actions/contact-reassignment.ts:contactHelperAssignmentAction` | `deal_coordinator` | the deal desk (office-aware) | a deal, a listing or a contact door | assignment rows; read through the deal desk | the assignment, never a tenant-wide reach | refusal text | n/a | deal and contact workspaces | `test:wave159-a0` | `test:wave159-a4` | PARTIAL — the human ISA's assignment column is in an unapplied owner SQL packet (m1350; lane A0b) |
| OC-6 | An agent has full ordinary rights over THEIR Contacts, never another agent's | `lib/auth/agent-work-oversight.ts:assertAgentOwnsContact`, `lib/providers/dispatch.ts:replaySenderStanding` | `data_steward` | none — ownership rule; wave 159J: a replayed send re-reads the owner | a contact write; a held / crashed send replayed later | `contacts.agent_id` read fresh | the owning agent | the closed hold (superseded) / the cancelled intent | the recovery net cancels, never re-sends | contact pages; approval queue | `test:wave159-a0` | `test:wave159-j` | PASS—CODE |
| OC-7 | Platform staff see and act on everything, audited, with a reason, short-lived where privileged, secrets masked | `lib/platform/staff-action-gate.ts:gateStaffAction`, `lib/platform/staff-action-gate.ts:beginPrivilegedStaffAct`, `lib/platform/staff-action-gate.ts:maskStaffSecret` | `compliance_officer` | none — staff capability gate | a staff action | an audited staff act with its reason | `platform_role` capability | the staff audit row | short-lived grant re-requested | superadmin pages | `test:wave159-a4` | `test:wave159-a0` | PASS—CODE |
| OC-8 | Voice manager board for owners, office brokers (office), team leads and voice seats | `lib/voice/team-commands.ts:boardSubjectJudge` | `ai_isa` | the board cut to the speaker's reach | a voice board command | read only (pending delegations, activity) | any voice seat, cut to reach | n/a (a read) | n/a | voice board | `test:wave159-a0b` | `test:voice-team` | PASS—CODE |
| OC-9 | The weekly audio-brief link lasts 48 hours, revocation kills it at once, no permanent URL | `lib/storage/signed-doc-url.ts:weekReviewAudioLinkState`, `app/actions/notifications.ts:revokeWeekReviewAudioLinkAction` | `ai_isa` | none | cron `/api/cron/voice-week-in-review` | the link's metadata (open / expired / revoked) | the agent's own audio only | the notification + the link row | a new link next week | notification bell | `test:wave159-a0b` | `test:wave159-a0b` | PASS—CODE |
| OC-10 | Vendor earnings visible at the SPONSORING office; owner / finance see the aggregate; the vendor sees their own | `app/actions/vendor-payments.ts:getVendorEarningsSummary`, `lib/vendors/vendor-scope.ts:readVendorSponsorOffices`, `lib/vendors/vendor-scope.ts:recordVendorSponsorOffice` | `finance_manager` | none — a reach rule | the earnings summary; the vendor invitation records the sponsor | `vendors.sponsor_location_id` (m1365) written at invitation; read by the summary | the sponsoring office's broker; the tenant-wide books seats; the vendor over their own | refusal words beside the zeros | n/a (a read) | vendor earnings; billing page | `test:wave159-a1` (207/0) | `test:wave159-a1` | OWNER-HELD — the code is driven with the m1365 columns present and absent; LIVE READ 2026-12-07T21:02:58Z: 0 of the 5 m1365 columns exist, so live it runs the absent branch until the owner applies m1365 |
| OC-11 | An outside accountant gets an e-mailed, scoped report only after an authorized opt-in; revocable; no stored default | `lib/kernel/financial.ts:grantFinancialReportShare`, `lib/kernel/financial.ts:revokeFinancialReportShare`, `lib/kernel/financial.ts:listFinancialReportShares` | `finance_manager` | none — a recorded, confirmed share | an authorized seat records the share | the share in the tenant policy store; the action ledger row | the brokerage's books seats only | the ledgered grant / revoke | revoke takes effect at once | financial reports | `test:wave159-a1` (207/0) | `test:wave159-a1` | PARTIAL — grant, scope, revoke and "no stored default" are driven; the e-mail stops at `email_queue` in the fixture (no sender runs), so delivery is not proved |
| OC-12 | Tours and route optimization belong to the Shopping manager; the Deal Coordinator starts after a contract | `app/actions/ai-showing-management.ts:optimizeTourRoute`, `lib/kernel/tour-optimizer.ts:runTourOptimizer`, `lib/kernel/client-story-drafts.ts:runClientStoryDraftsAll` | `shopping_agent` | the recap proposal goes through the client-message approval | cron `/api/cron/tour-optimizer`; the agent's optimize door | `tours`, `tour_stops`, `showing_routes`; the recap card | the agent on the buyer | the recap card (one per tour) | idempotent stamps | buyer tour page | `test:tour-optimizer` | `test:wave159-j` | PASS—CODE (159J moved the tour recap and the buyer-search story off deal_coordinator) |
| OC-13 | Buyer and seller representation agreements are tied to the LOCATION brokerage | `lib/brokerage/compliance-identity.ts:resolveResponsibleOfficeBrokerage`, `lib/brokerage/compliance-identity.ts:agreementResponsibleOffice`, `lib/kernel/communications/assemble-email.ts:assembleEmail` | `deal_coordinator` | none — the office of record | an agreement draft; the listing form; the signing card | `buyer_broker_agreements` / `listing_agreements` `location_id` + `responsible_brokerage` (m1365) | the agent's office of record | the agreement record + its ledger row | a write naming an absent column is refused whole (PGRST204) and retried without it | signing card; listing form; email footer | `test:wave159-a1` (207/0) | `test:wave159-e2` | OWNER-HELD — the binding is driven with the m1365 columns present and absent; live they are absent (0 of 5, LIVE READ 2026-12-07T21:02:58Z) until the owner applies m1365 |
| OC-14 | Contact type is exactly one of Buyer, Seller, Buyer and Seller, Lifetime Customer; everything else is a persona | `lib/contact-types.ts:classifyContactType`, `lib/contact-pipeline/contact-capture.ts:captureContact` | `data_steward` | none | every contact writer (form, import, promotion) | `contacts.contact_type` + `contact_persona` | — | the contact row | dedupe on re-capture | type pickers and filters | `test:wave159-t` | `test:wave159-t` | PASS—CODE |
| OC-15 | A Lead is a Lead; the AI ISA is assigned all eligible leads unless the tenant turns it off; OFF = no new AI-ISA outbound | `lib/ai-isa/resolve-isa-settings.ts:readAiIsaSwitch`, `app/actions/ai-isa/engage-contact.ts:engageContact` | `ai_isa` | the follow-up arbiter (after the switch) | every AI-ISA outbound door | read the tenant switch first | the tenant's policy | refusal with the switch's reason | an unreadable switch refuses | AI ISA settings | `test:wave159-a0b` | `test:wave159-a0b` | PASS—CODE |
| OC-16 | A vendor is a vendor; a recruit is an AGENT-recruiting record, never a consumer Contact | `lib/contact-types.ts:classifyContactType`, `lib/recruiting/stale-recruit-policy.ts:recruitSeatReadiness` | `recruiting_manager` | none | contact capture; seat provisioning | refused as a Contact; License state checked before a seat | commerce-admin seat for provisioning | 422 in plain English | — | recruiting page | `test:wave159-i` | `test:wave159-t` | PASS—CODE |
| OC-17 | Every new Raw Lead / Lead and every new Contact is enriched once, idempotently, under the spend ceiling | `lib/enrichment/lead-enrichment-core.ts:queueLeadEnrichment`, `lib/enrichment/contact-enrichment-core.ts:queueContactEnrichment` | `data_steward` | none — the canonical waterfall | lead / contact creation | the enrichment queue | the tenant's ceiling | the queue row | enriched-once no-op | Lead Desk | `test:wave159-h` | `test:wave159-t` | PASS—CODE |
| OC-18 | An anonymous visitor stays anonymous until they identify themselves | `lib/intent/movement-source-registry.ts:FP_CONSENT` (the rule as the source registry states it) | `data_steward` | — | a site visit | aggregate only until a form / sign-in | — | — | — | cookie banner | `test:wave159-e1` | `test:wave159-e1` | NOT PROVEN — the rule is stated in the source registry; no wave-159 guard drives an anonymous visit end to end (the E1 guard proves the banner identifies no one) |
| OC-19 | Contact portals lay out and educate by the kernel personas | `lib/kernel/portal.ts:resolvePortalLayouts`, `lib/portal/persona-config.ts:resolvePortalExperience` | `data_steward` | none | portal page load | words only; never widens access | the contact's own portal | — | — | contact portal | `test:wave159-k3` | `test:wave159-k3` | PASS—CODE |
| OC-20 | Campaign purposes include lifetime touchpoints, review requests and property alerts; consent still enforced | `lib/providers/campaign-purpose.ts:campaignPurposeFor`, `lib/providers/campaign-purpose.ts:CAMPAIGN_PURPOSES` | `campaign_orchestrator` | the follow-up arbiter + the dispatcher's consent gate | a campaign send | the send row with its purpose | compliance officers may approve and send (OC-4) | the send row | the recovery net | Content & Channel Command Center | `test:content-command-center` | `test:wave159-k2` | PASS—CODE |
| OC-21 | Two marketing systems on one infrastructure: platform → subscribers, tenant → consumers / agents; neither reads the other | `lib/platform/platform-marketing-loop.ts:platformOutreachChannel`, `lib/providers/campaign-purpose.ts:emailPublisherFor` | `platform_sentinel` | email where permitted, else a proposed lawful letter | cron `/api/cron/platform-prospect-followup` | platform prospects only | the platform | the platform send row | the recovery net | superadmin growth page | `test:wave159-i` | `test:wave159-e2` | PASS—CODE |
| OC-22 | Every capture form shows a phone field; a phone is never consent; separate unchecked boxes per purpose | `lib/kernel/compliance/consent-component.ts:phoneFieldProblem`, `lib/kernel/compliance/consent-component.ts:consentGrantsFor` | `compliance_officer` | none | a form submission | one consent row per ticked purpose (version, time, source, phone) | the person themselves | the consent rows | — | capture forms | `test:wave159-e1` | `test:wave159-e1` | PASS—CODE |
| OC-23 | Keep first-party IP / cookie tracking with disclosures and preferences; a banner is not consent | `lib/kernel/compliance/consent-component.ts:siteTrackingChoices` | `compliance_officer` | none | a site visit | the choice cookie on the visitor's device | the visitor | — | — | cookie banner | `test:wave159-e1` | `test:wave159-e1` | PASS—CODE |
| OC-24 | Subscriber legal documents are versioned drafts with a working clickwrap; published only after counsel approves | `app/actions/auth/signup-brokerage.ts:signupBrokerageAction`, `lib/legal/subscription-agreement.ts:legalReceiptVersionKey` | `compliance_officer` | none | sign-up | one receipt per document `<key>@<version>#<fp12>` | the signing person | `platform_tos_acceptances` receipts | insert-if-absent | sign-up form, `/legal` | `test:wave159-l` | `test:wave159-l` | OWNER-HELD — counsel approves the exact words (owner SQL m1353 not applied); the clickwrap and receipts are PASS—CODE |
| OC-25 | Reddit stays as a research source for topics and first-person statements, through permitted access only | `lib/lead-pipeline/social-identity-resolve.ts:IDENTITY_INFERRED_OUTREACH_POLICY` | `data_steward` | none — the inferred-identity policy | a research pull | a person signal only from their own words | permitted access | — | — | content topics | `test:wave159-g` | `test:wave159-g` | PARTIAL — the policy is the lane's safe default "until the owner answers OC-25's question" (lane 159G); OWNER item |
| OC-26 | The app serves all of the USA — state / county aware | `lib/portal/persona-config.ts:resolvePortalExperience` (nationwide meanings) | `data_steward` | none | portal education; calculators | — | — | — | — | portal, calculators | `test:wave159-k3` | `test:wave159-k3` | PARTIAL — only the portal's education is proved nationwide here; calculators and disclosures are not re-derived by this lane |
| OC-27 | VIPAgents.ai is the company; the product has one configurable neutral name; never a subscriber's brand | `lib/platform/product-brand.ts:DEFAULT_PRODUCT_BRAND`, `lib/platform/product-brand.ts:resolveProductBrand` | `platform_sentinel` | none | every platform page and email | the brand kit | the platform | — | — | platform pages, emails | `test:wave159-i` | `test:wave159-d` | PASS—CODE |
| OC-28 | A video is an ARTIFACT, not a channel; three real compositions; a queued job is not a playable video | `lib/video/playable-video.ts:videoForChannels`, `lib/video/playable-video.ts:queueFullPresentation` | `asset_manager` | the channel follows the artifact, never the reverse | a render; a send carrying a video | the verified playable rendition | — | the rendition row | the render queue | Content & Channel Command Center | `test:wave159-v` | `test:wave159-k3` | PASS—CODE (no provider render was run — PASS—PROVIDER is not claimed) |
| OC-29 | Design Studio — a real editor inside the ONE Content & Channel Command Center; vendor editors behind a flag | `lib/design-studio/design-store.ts:saveDesignVersion`, `lib/design-studio/design-store.ts:vendorEditorGate` | `asset_manager` | approval through the existing marketing approval rule (campaign_orchestrator) | an editor save / export | versions + approval | the seat's marketing rights | the version row | autosave versions | Design Studio | `test:wave159-s` | `test:wave159-s` | PASS—CODE (the editor UI was not looked at by this lane — PASS—RENDERED not claimed) |
| OC-30 | Seller box-kit pieces, each with a QR to the SAME versioned digital kit; digital and box can both be chosen | `lib/listing-presentation/presell-policy.ts:decideBoxKit`, `lib/listing-presentation/presell-policy.ts:sellerBoxKitVersion` | `listing_concierge` | the print grant (every piece approved by a person) | listing appointment prep | the box-kit order + the print grant | the agent + an approving person | the order row | paid print never starts without provider + budget + grant | box-kit order | `test:wave159-d` | `test:wave159-s` | PASS—CODE (the unique keys of m1354 are an unapplied owner SQL packet) |
| OC-31 | Duplicate code is merged (merge → parity → tombstone); never delete a capability or raise a baseline | `lib/providers/dispatch.ts:replaySenderStanding` (159J extended the one dispatcher instead of a second replay gate) | `data_steward` | — | — | one import path (`lib/kernel/index.ts`, `lib/external/index.ts`) | — | — | — | — | `test:wave159-p` | `test:wave159-j` | PASS—CODE |

## Round Y — the owner's rulings of 2026-12-09 (addendum §1–§5, DG-01..DG-11, and the seven questions the owner delegated)

Source: the owner's addendum of 2026-12-09 and covering message. The owner delegated seven questions (Q1–Q7) to the
integrator as the domain-control expert ("we don't want to host any domains and widgets/embedding can be used on other sites
outside of this platform if the tenant owns other websites"); the rulings below are the integrator's, recorded as binding for
round Y. Each row names the gate that drives it in `docs/operations/WAVE159-ACCEPTANCE-GATE-LEDGER.md` (round-Y section) and the
lane guard. A ruling is not live until its owner packet (if any) is applied; the code fails closed meanwhile.

| Id | Ruling | Lane · gate · guard | Database half |
|---|---|---|---|
| DG-01 / Q1 | A widget with no verified domain gets no live avatar, voice, clone or personal data. Verified domain (DNS TXT or a file on that exact origin), server-minted short-lived per-session token, exact Origin match, tenant spend ceiling. An unverified site gets the public text widget only; preview only on VIPAgents hosts. | Y7A · G159-N16 · `test:wave159-y7a` | m1402 |
| DG-02 / Q2 | ONE versioned twin grant ledger (identity, voice, likeness, purposes, channels and domains, recipient class, script class, expiry, revocation, evidence hash). Only the represented person grants; staff record evidence and never consent for them. Leave or revoke disables render, call and playback at once. Stock licensed voices need no clone consent and still disclose automation. | Y8 · G159-N15 · `test:wave159-y8` | m1406, m1407; the pre-ledger switch is OI-Y8-1 |
| DG-03 / Q3 | SSO domain proof by DNS TXT on a reserved label at the exact FQDN, random one-time token with expiry, periodic re-check; subdomains never inherit; public-suffix and homograph refusal; one tenant per identity domain. | Y7B · G159-N17 · `test:wave159-y7b` | m1404 (SAML refused until applied: OI-Y7-2) |
| DG-04 / Q4 | Any text change is a new immutable version with its own SHA-256; every acceptance is its own append-only event (never an upsert on email and version); a version whose stored text no longer matches its hash blocks acceptance. | Y9 · G159-N18 · `test:wave159-y9` | m1408; legal wording stays COUNSEL REVIEW REQUIRED |
| DG-05 / Q5 | Legacy embed and SSO rows are QUARANTINED (disabled, not deleted), queued for remediation, re-proved before reactivation, history kept. Demo rows confer nothing. | Y7A, Y7B · G159-N19 | m1402 (inventory), m1405 |
| DG-06 (Reddit) | Reddit authorization is platform-level: recorded by the platform data and licensing owner, co-signed by the compliance officer, citing Reddit's commercial data agreement. Until it exists: zero automated Reddit calls and no handle-to-person resolution; the adapter stays dormant-ready and the alternate topic pipeline stays live. This SUPERSEDES the earlier "keep Reddit for scraping content and users" instruction (2026-12-09 precedence); OC-25 above stays true ("through permitted access only"). | Y10 · G159-N20 · `test:wave159-y10` | none |
| DG-07 / Q6 | A CTV draft still carrying ZIPs is refused at stage, edit, schedule and dispatch; the fix is fork → compliant city or region draft → new rule check → new approval; never a silent strip. | Y10 · G159-N21 | none |
| DG-08 / Q7 | A scheduled campaign with no recorded approval is HELD_UNAPPROVED with a notification and an owner task; it sends only under a signed standing automation policy covering that exact class; the scheduler is recorded as executor only. | Y10 · G159-N22 | none |
| DG-09 | Platform staff act with purpose: a recorded, audited, tenant-scoped act-as grant for seller-decision work; no self-approval; bounded break-glass. Opening a customer's workspace needs the `impersonate` capability; marketing tours demo workspaces only (integrator, b1c76450d). | Y6 · G159-N25 · `test:wave159-y6` | m1401 |
| DG-10 | Domains and numbers belong to validated accounts: verified DNS for an agent or team domain, carrier or provider control for a number, E.164 uniqueness, nothing dangling on tenant exit. VIPAgents.ai hosts no tenant domain. | Y7A · G159-N26 | m1403 |
| DG-11 | Public embed defence in depth: signed tenant-scoped short-lived credentials, exact-origin checks, server-side authorization for every private read, frame-ancestors, rate limits, replay prevention; neutral platform branding. | Y7A · G159-N16 | m1402 |
| Consent pattern | Two separate UNCHECKED boxes, the familiar CRM pattern: (A) the requested service and transactional messages; (B) marketing e-mails, calls and texts (automated or AI voice included) from THIS business, not a condition of purchase. The screenshot's retired business name and the chat bubble covering box B are defects, not text. Every live row is demo: no row is consent. Wording held COUNSEL REVIEW REQUIRED. | Y9 · G159-N23, N24 · `test:wave159-y9` | m1408 (receipts) |
| Templates | The owner's uploaded references are content and layout sources for brand-adaptable subscriber templates; no tenant identity is hardcoded. The newsletter uses its own sections: the Etsy listing the owner pointed at refused automated reading (HTTP 403), so the newsletter layout is an original design and is not claimed to mirror it. | Y2 · supports G159-N01 · `test:wave159-y2` | none |
| §1A–§1E | Buyer consultation is not a seller kit; seller intake is a bonus, never a dependency; the full presentation is generated first and the video chapters derive from the approved deck; one chapter about every other day (fewer, longer ones on short notice); net-sheet dollars only in the agent meeting copy. | Y1A, Y1B · G159-N01..N07 | none |
| §2A–§2E | A closed deal with unaccounted commission is a durable exception; coaching moments link a real mentor, course and template; multi-agent ZIP territories and multi-TC office pools; compliance writes across the deal lifecycle inside its jurisdiction, never as a party; teams and agents draft knowledge articles under review. | Y3, Y4, Y5, Y6 · G159-N08..N14 | m1398, m1399, m1400, m1415 |

## Round QZ — the owner's authorization to apply reviewed SQL packets to the live database (2026-12-15)

This is the owner register entry that the directive's §10 requires before any packet is run. It records the owner's words, the
target, the actor, the purpose and the limits. Each applied packet then gets a row below, with the digest of the exact text applied
and where its evidence is kept.

- **The owner's written authorization, dated 2026-12-15** (WAVE159 FINAL OWNER-RATIFIED COMPLETION DIRECTIVE, §10, quoted
  exactly): "The owner explicitly authorizes execution of reviewed staged SQL packets on the live Supabase database because data is
  demo and app not in production. This changes the earlier blanket no-live-SQL restriction for this bounded scope." The owner's
  covering message of the same date: "the sql packets should be run using the live supadatabase since it is not in production."
- **Target project:** `hrvaqgvukzxfskkcrwbt`. Confirmed with `get_project` before any write: `ACTIVE_HEALTHY`, PostgreSQL
  17.6.1.063.
- **Actor:** the integrator. The tool is the Supabase MCP (`apply_migration` for each packet, `execute_sql` for reads and
  rolled-back probes). The role is `postgres`.
  - Preflight read: `transaction_read_only` off, bypasses RLS, a member of anon and authenticated.
  - It is NOT a member of `supabase_admin` or `supabase_storage_admin`. Any step that needs those roles is reported as not
    performed. It is never attempted. Membership is not the test, though: `postgres` CAN create, alter and drop policies on
    `storage.objects` (measured 2026-12-16 inside two rolled-back transactions, round QZ evidence 09-storage-privilege-probe.md:
    CREATE POLICY OK, ALTER POLICY OK, DROP POLICY OK, 39 policies before and after), so the storage steps are not privileged.
- **Purpose:** to apply the reviewed Wave 159 owner SQL packets, in the dependency order of `WAVE159-OWNER-ACTION-SHEET.md` Step 6
  (as corrected by lane QS's plan). Each packet is run only after its own BEFORE is re-read live. After each packet, its AFTER
  readback runs, with positive and negative probes inside BEGIN … ROLLBACK. The N28 two-tenant probe runs once before the batch and
  once after it.
- **Limits, from §10, verbatim:** "This is not authorization for arbitrary SQL, destructive reset, real consent creation, paid
  provider calls, legal approval or public launch." So:
  - not arbitrary SQL;
  - no destructive reset;
  - no real consent;
  - no paid provider calls;
  - no legal approval;
  - no public launch.

  No credential appears in chat, git or a log. "Do NOT blindly apply stale packet text": a packet whose BEFORE differs live is
  stopped and reported. Legal-dependent packets without the exact document approval are held (m1353). Demo data never confers
  marketing or clone consent.
- **Evidence:** redacted, outside git, in the integrator's scratchpad folder `wave159/roundQZ/sql/evidence/`. It holds:
  - the drift check (`00-drift-check.md`);
  - the N28 BEFORE and AFTER outputs with their judge verdicts;
  - per packet, its BEFORE read, its apply result and its AFTER readback.

  It holds no secret and no personal data: the demo seats appear by id only.
- **How a row below is written:**
  - `sha256` is the digest of the exact SQL text executed: the packet's transaction body, without its outer `BEGIN;` and
    `COMMIT;` lines, because `apply_migration` runs the text in its own transaction and records it in
    `supabase_migrations.schema_migrations`. The text was not sent bare. Each migration's query is a DO block that holds the
    body as a dollar-quoted literal and REFUSES unless that literal's md5 equals the md5 of the local file's body; only then is it
    EXECUTEd. A transport or retyping error therefore cannot apply altered text (one send was refused that way and nothing
    applied). `apply_migration` was first proven atomic by a probe migration that created a table and then divided by zero: no
    table, no ledger row. A packet's Step 0 that sits outside its BEGIN was sent verbatim ahead of the guarded block, in the same
    migration. Where the evidence records the digest per part (a packet holding two transactions, a step sent alone), the cell
    points to the evidence section instead of one digest.
  - `file sha256` is the digest of the reviewed packet file just before its first line was stamped.
  - The packet's stamp (`-- OWNER APPROVED AND APPLIED …`) is written only after its AFTER readback passed.

| Order | Packet | Ledger name (`schema_migrations`) | sha256 of the SQL applied | file sha256 before stamp | Evidence |
|---|---|---|---|---|---|
| 1 | m1373 | `20261216025538` `m1373_a_user_cannot_rewrite_their_own_role_tenant_or_office` | `5daf058d5cad7d2379c19618658e271c17ecc3dadf129ecc0589336a717ddfc4` | `3c52be1c9061c25243de2bdbf8e0f33909e9becc0aa593eedf3401702ecef3a7` | 02-applies.md §1 |
| 2 | m1374 | `20261216025644` `m1374_an_agent_cannot_rewrite_their_own_split_fees_team_or_office` | `da57014e37838bc59759bd23947acb734b30f6cee619ef6f577035966bd6c83b` | `cc9c5bc34883ad8d274f0f2e53f8a99995adc36cdac11cae208064707bd47c3a` | 02-applies.md §2 |
| 3 | m1376 | `20261216025714` `m1376_a_vendor_row_is_changed_only_by_tenant_staff` | `3b9fcd12b6bdf059d0c9363cf7f6068eddb653097f0866472079004fc6a69269` | `56843b9106bf46b15776f5348c21d2d362a8a63e61cf47c8e216d35d21b1d033` | 02-applies.md §3 |
| 4 | m1370 | `20261216025758` `m1370_a_lead_score_is_moved_only_by_staff_of_the_contacts_tenant` | `3bdcb1658104fccab2075b0233bc49f80c21a7113a2b9d617d558897dc1486cb` | `af1e626a2f56443c7044e9b127ea34e4ba1f38871ac6693179cd7855e4b50914` | 02-applies.md §4 |
| 5 | m1371 | `20261216025803` `m1371_an_invitation_never_seats_someone_above_what_its_inviter_may_assign` | `521f1f62395acd4651e17d508894ce6673817ed9cdf6cc05e183e67363143132` | `897c421a80250f3ca4b0c38f1c729af20577039ecacb138bfa7eff94e2eefa48` | 02-applies.md §5 |
| 6 | m1380 | `20261216025828` `m1380_a_cda_is_approved_and_signed_by_its_approvers_not_its_agent` | `c742b2675b958c651bcd3e787022b62fde6a4a67a5e952c31abf599eed5dac3e` | `e5d87cd142fae3768bc27088142da108ed18b009b534ac35c59644e3b0e6805f` | 02-applies.md §6 |
| 7 | m1382 | `20261216025841` `m1382_a_commission_distribution_is_written_by_finance` | `a85605713f546c4f8ebc75f38cfee723830998d9d46073b1269e544c79789064` | `cba4d6eff05f239159d1992c7cddc931282a3c67163526cdb462d6b1d490b291` | 02-applies.md §7 |
| 8 | m1378 | `20261216025845` `m1378_an_agents_cap_counter_is_kept_by_finance` | `6ad9e82987a1f7c3aa5d62e99538ef4851f1aa82d0a6758360504cb8e59cf85a` | `c2bfa2a432701b5ed43ec403d8a94cb4ac040f0549d53acd776d3cae5b6c85f1` | 02-applies.md §8 |
| 9 | m1387 | `20261216025851` `m1387_a_voice_profile_is_written_only_by_the_person_whose_voice_it_is` | `cd1db4033570d53d5a6c67c0b895744ea65e1c64a6259d32a2f623f3760be345` | `3a2f6ce5fd372e93e1b47923c17ffc9bbb42326e783740030902d24ad463b0d0` | 02-applies.md §9 |
| 10 | m1505 | `20261216025937` `m1505_a_lead_keeps_each_telephone_lines_facts_the_way_a_contact_does` | `2b3e2b42218dac2ee5e7f79488a2b97ff2f6e73a8a34b2c7027dfadd02987124` | `633bf845d5dff1c4508f3e56d91f15ee2608277ef521a504dd717e51fb9736b3` | 02-applies.md §10 |
| 11 | m1506 | `20261216025939` `m1506_a_contact_keeps_the_device_its_consent_was_given_from` | `88e1ce6bc1dc97e1d49eed6097a807100021aea13ad5aa476f8bd1195ab47dd0` | `24c388386002b0157779c67ce3e7604bd73ff944caef2b13ed1a32275b10f275` | 02-applies.md §11 |
| 12 | m1379 | `20261216030023` `m1379_a_stop_or_consent_flag_is_written_only_by_the_consent_door` | `3859e5166a7a2fdc22ffc0924bec62c3a342266d9c286134b4ba30e89771f53c` | `5782167f9e67e329cc004acebc8c57d07dc1d1fd8f0821b24f70586194461b2e` | 02-applies.md §12 |
| 13 | m1415 | `20261216030208` `m1415_a_reassigned_coordinators_assignment_is_ended_not_deleted` | `4c5e0fe18c7530641e4a619fbda9c8b4d6c4180110cf57600cafbcb32368c2bd` | `c9e1e90c45c95a3838b93fc6028d8bb6a914b75895597fe59a4af460b57a1034` | 02-applies.md §13 |
| 14 | m1381 | `20261216030338` `m1381_an_agent_does_not_mark_their_own_fee_paid` | `2a9d2e6037d3a1a65e604d06e790d888f2a4c2d6bd19a26f4db2ae91cd04c45d` | `a569ccd8d6b85936c98043bc4d2cd3f398791d30d182076e2a5c827fa9ffda8a` | 02-applies.md §14 |
| 15 | m1383 | `20261216030343` `m1383_a_transaction_commission_is_written_by_finance` | `3afee9e54aabd2e48e9d952c018751b1cb5dfc4bda75f2e7aed2b72b257b1963` | `2aff249c698ef8a6bf88d337946571cf16fa046dba6def522507d22e01977d22` | 02-applies.md §15 |
| 16 | m1384 | `20261216030346` `m1384_a_vendor_grant_is_written_by_the_seat_that_oversees_the_contact` | `cdb60a075cbec40aaea815b8a3af84f66d5d4094269e54081eadc2c6c823f0a3` | `1ee816a70f4c5383ea1b45288980647b304f996e373f94cab02ced761bd9ab2a` | 02-applies.md §16 |
| 17 | m1385 | `20261216030349` `m1385_a_campaign_is_changed_by_its_owner_or_its_approver` | `b0e14a7153d7ffaaadf236f5add56382fffa7bbf972f9ba6ec1caf6d4bad0f24` | `d2ba05c4e7ec967efb8db700f46faff9dd24c50c9f59a15be596ac197805b448` | 02-applies.md §17 |
| 18 | m1386 | `20261216030541` `m1386_a_contact_or_vendor_seat_does_not_read_listing_terms_or_showings` | `7dc2007fac8cab5743a5b202b5f58d603dae5d41e6cef782c092ae573057c41d` | `00981bb7f4cd9e81ddf80dff082771fb339d329b9c2456bd666df562e0cb06e9` | 02-applies.md §18 |
| 19 | m1347 | `20261216030546` `m1347_an_opt_out_keeps_its_origin_and_is_never_erased` | `49383006b980216955e43fa5fb363f23521119c2f36f1240f14b4bf688041fd8` | `5de96bb516d20587d3a9228a5e44ea47c977c432ccb5459ae407a9a20ebeee01` | 02-applies.md §19 |
| 20 | m1377 | `20261216030726` `m1377_a_showing_or_open_house_row_never_leaves_its_tenant` | `03bb7d35fbaa4c147785195ce98d722957efb06a0dae4ceaa84e8bfc830f4e80` | `31ed5c5ec17585b07688fdb09866307239c6615525f0773fc70ded4a2e4e010b` | 02-applies.md §20 |
| 21 | m1348 | `20261216032308` `m1348_three_more_deal_tables_take_a_row_only_onto_a_deal_the_writer_is_on` | `b18f22872ff0f3cd22b4ba885c586d96412d00ca460226f6e8fedd2291686402` | `15cdd0af4cf6f8070943109f247fe8c8ea5b8be32e8f7022537d17588033b8ab` | 02-applies.md §21 |
| 22 | m1398 | `20261216032332` `m1398_a_coordinator_reads_only_the_deals_assigned_to_it` | `60642b3f8336f798dc0c22152d7ee30b601d92cde4a663f2452f9dafb08b270c` | `3d00f2672bde105370feebb9821d88518b68623b6ace2e9603510c2ff53dbc95` | 02-applies.md §22 |
| 23 | m1399 | `20261216032350` `m1399_the_coordinator_roster_and_deal_assignments_are_written_by_admins` | `2fd3e9fb31a4758d1762e218530997ea3370a4446df3744201dcf87cbe3f787a` | `bc8be4ff4267a610272b78c53e50c3a02adb1cc75582d23f26a86b11697dc034` | 02-applies.md §23 |
| 24 | m1465 | `20261216032405` `m1465_a_team_lead_reads_a_contact_by_the_team_its_agent_is_on_now` | `c8e66151d9ddfcc890e17a67921416414c88c1cc997e5af10f3cd27190134466` | `ac9708e75abda3c1deb855f8a6c0f54613bc07f5c812629fd47a1fc30dbdb922` | 02-applies.md §24 |
| 25 | m1349 | `20261216033515` `m1349_every_owner_of_record_holds_a_recorded_tenant_leadership_grant` | `a53cc43f5751a07805cfb7ebbbab3629e4cad35a0e2cda24aa44f03c00eda9da` | `158b36c87870d79218912ce68a1d5ae0e7434136c64cd0eb42e8622d315e0e8c` | 02-applies.md §26 |
| 26 | m1375 | `20261216033806` `m1375_contacts_reach_follows_assignment_and_office` | `5209613d4649e8834277c7ff88ee0b2dae379522ff82b7792aff1308349404a5` | `a6ded5ba4802f2a20a4731e3c4514df3843cd5fff84f5f0a8e43c9ef360fcfc4` | 02-applies.md §27 |
| 27 | m1350 | `20261216033949` `m1350_a_human_isa_is_assigned_a_contact_by_name` | `b6dfe16dbcbfee4f2fa2a52d78c3d07dba50d25b575b3edaadfb21fd3f28ff39` | `3dd354a3683dcc1a8fc6afa4ade75dcdc5427abaf5c93d150a95dc696663a0bf` | 02-applies.md §28 |
| 28 | m1361 | `20261216034048` `m1361_contact_type_is_one_of_four` | `0e77433b84632510702fd40554017e1a6c95f99eed31489ed73946aa568d714e` | `db09ae66b7a70c9cfd045f025586f1c9f7876432510147525e486c73a0b13ae6` | 02-applies.md §29 |
| 29 | m1351 | `20261216034120` `m1351_video_templates_tenant_library` | `48ea38e1679e1dbf918db8bd2c41414097fc8fea814f463bb07c0d02202b5b4e` | `816f62d23ae9cda918046fdae8638170528ce0d468049cd0532781039f770566` | 02-applies.md §30 |
| 30 | m1365 | `20261216034226` `m1365_a_vendor_and_a_representation_agreement_record_their_responsible_office` | `1e4bcabc5d641dcd97ab1cf261d5306c1a78a8d9cbe4e6f80504d67a6c3469aa` | `ec1b4bfab2d1c2e09529c778f3b0dbc0e0085d851671f7dc7ca1cca72a682d20` | 02-applies.md §31 |
| 31 | m1388 | `20261216034350` `m1388_a_listings_private_terms_are_read_only_by_those_who_work_the_listing` | `b52a0d76f69fce875b60f838ec05584268c165e16a2c62d790f13a17008d9c99` | `8cb7e57e1e296c9031b54b536d7479d8325428625842513736ac129805340c9f` | 02-applies.md §32 |
| 32 | m1400 | `20261216034608` `m1400_a_compliance_correction_is_appended_in_jurisdiction_and_never_rewrites_a_signed_original` | `e53b2c94802dabecc43603ad610ecc8326a4a2bdfbc1f98b840b9b6f307ce545` | `5e6afc5d0644116a5b028dff0d91d072850a4418c9ce6e42590c7776f3a8d5d5` | 02-applies.md §33 |
| 33 | m1401 | `20261216034745` `m1401_a_platform_write_to_a_tenants_seller_decisions_needs_an_independently_approved_grant` | `f53b386f5196b7edb52eaba0d8a28b1bdd75d20254ef4c6779bf229e5fa34ab7` | `c7ccaebaa263c26d25c6bc937e590166d0fd5ab7f83f1c759938ae9785a079a9` | 02-applies.md §34 |
| 34 | m1404 | `20261216035026` `m1404_an_sso_domain_routes_logins_only_once_its_tenant_proves_it_by_dns` | `28b73b969eb148d6268c633b2e53d66c9b669fb3267ebc45c49257d43b60d8b7` | `d9b8bf58eb5822c5e342f1eb7594e5d6af9cdbe312cfe3c349af93cf3b8f3a0c` | 02-applies.md §35 |
| 35 | m1405 | `20261216035144` `m1405_a_legacy_sso_connection_is_quarantined_until_its_domain_is_proven` | `3d923dba15462d2a33501132378992de8cac7c8bea72197f338add8ca1ff91e6` | `10d2d6352e2bbff48074a9b133791dc6842b8d319bcc74665ab1327869141916` | 02-applies.md §36 |
| 36 | m1406 | `20261216035241` `m1406_a_twin_is_used_only_within_the_grant_its_owner_gave` | `55448bf1de2cf68044bf2b65f40cf8930448cddd74f522c720381690afed52cb` | `3f130a7fb0b0571ef2bac2f116da264dc4c02214359e9ed00541674bebd7a60e` | 02-applies.md §37 |
| 37 | m1407 | `20261216035607` `m1407_a_twin_grant_is_never_rewritten_and_its_evidence_is_not_read_tenant_wide` | `89a1b7db66e2048341d495aa72e5bcb0612e7cd523c9d51a9db5127abc7ec439` | `e2c4bcd49d4bc942ebbc2de71d27661f6372cc14954049ff03529cd5334477c2` | 02-applies.md §38 |
| 38 | m1372 | `20261216040750` `m1372_a_marketing_asset_may_be_a_draft` | `53adba569fd66fae53c50ea719c275b72737ba110f84f67adf436793405b9a2d` | `42cb54955890075d88dc7e430bc74f4a44738bbadc8e171764c200dd7916410b` | 02-applies.md §39 |
| 39 | m1354 | `20261216040851` `m1354_one_presell_reel_per_section_and_appointment` | `b6dcf9effa89375543a1d44bbb4be45987acd2f6f55d5535a6168156dbbff507` | `63bc51389db1febebb178e235226cbd0b9ade6cb666e697f74bd03d376966e42` | 02-applies.md §40 |
| 40 | m1355 | `20261216041048` `m1355_the_full_presentation_is_a_registered_composition` | `a180e0b6021916cfc03b172e9359e40424e70b915436ebbf1ae0a07a73260711` | `53218c4630cccd2425c6421eeb46c299169866dcdd1a6b5418edf5d6d2cf019c` | 02-applies.md §41 |
| 41 | m1360 | `20261216041134` `m1360_an_email_handed_to_the_provider_is_not_a_delivery` | `18048ad5b43fdf2af90b4e2dcdb63f9ba471993b4e7d418268a401b780f486e0` | `19d0fe2dfcd1641a90d26771cd3824ed2d792000c7bc0161460f8a34f1173cf5` | 02-applies.md §42 |
| 42 | m1402 | `20261216041437` `m1402_a_website_runs_the_live_agent_only_after_its_owner_proves_it` | `d9c28f9d4cd1b0cc072fe2e63e2f6db4edfd59f2aed58da883e86d0e65798ef7` | `a7b06353ac623ec1e4b3cced7611fad23dac0f7ca526b8fc734c61fce1fb2872` | 02-applies.md §43 |
| 43 | m1403 | `20261216041629` `m1403_one_active_row_per_phone_number` | `badca3a142dbafd02beab1322e06f055bed5090dd6ae4893783ed0e2119f650c` | `beba5e9ca29bdec14c70ec52d8d2bb53a4381aac7cdbb0e9cd6a28b616893053` | 02-applies.md §44 |
| 44 | m1408 | `20261216041812` `m1408_legal_acceptance_receipts_are_append_only` | `0540fd5f93e1f87355d5b99eec8d564562e625555a3da17fb1e0759d07c47617` | `d274d19dd98ce470ca062889a360535dee803bccc9e1d968cb638ed07f5aa2f6` | 02-applies.md §45 |
| 45 | m1470 | `20261216041920` `m1470_a_real_person_on_camera_is_filmed_only_with_a_recorded_release` | `b63da75b4ab4423bbf1379cd3fd2bf19b897c52903da594e46a926ca810039c2` | `96d490141d87a532e66e4fa334bcfc8c234ef69e8a3a9cd30f0526aae12e61a9` | 02-applies.md §46 |
| 46 | m1471 | `20261216042048` `m1471_a_video_ads_hook_and_hold_are_counted_not_guessed` | `2347659882bb440c1d459eec63c1f61b68f79f1456498e7585b6c38957e865c9` | `f608aae52d212a7d85588ec38835a9bf1acab86ee8dc969926cda8f9cbbfeb0d` | 02-applies.md §47 |
| 47 | m1495 | `20261216042358` `m1495_an_office_number_names_its_office` | `80b5066f08fb7b03f46a2140ba3376efe9cf31bc4da684a64cc545002b7fa578` | `b2766a23a41df5cdabb7feaa13ed2a778387dae54b8304e50a97afad81e87de8` | 02-applies.md §48 |
| 48 | m1507 | `20261216042533` `m1507_a_contact_keeps_where_it_came_from_the_way_its_lead_did` | `74cf9fb85a44eb7a79f40b7b70e1fb3aa62254c34c8d0108924cb3476d2aaf76` | `3b83a29887f2c028b22539f3e5029b1b455e90c342d540e77881b1bf7af953f4` | 02-applies.md §49 |
| 49 | m1508 | `20261216042627` `m1508_a_lead_keeps_how_a_person_likes_to_be_reached_the_way_a_contact_does` | `ede8d69c4a7b5d1feeac35aebf537fbad0db300fcf734226f11f3468a1016940` | `576a60146fc2cf46d79940d64488756e8b0be192ae8bb0ecb4c6c1cdf37fe2bd` | 02-applies.md §50 |
| 50 | m1511 | `20261216042731` `m1511_a_closed_deal_stays_with_the_brokerage_it_closed_in` | `02849e93d4e506a93e813fb51f88eecf4214fcc08d1f0006191d2ba28a166ee9` | `19be448c9456ff07739dd8117e0b54018c4715c569dbaa9c06dd228a578d15fa` | 02-applies.md §51 |
| 51 | m1535 | `20261216042840` `m1535_a_compliance_written_newsletter_is_sent_only_once_a_named_seat_takes_it_over` | `c7a3cf545df4e4d040db808f5f65b4d17b18828343fad00cd8cea94abd23b499` | `3ec37ad8dc6d0e10354cab0415b1938aa24173dfb02a265285ee8dd6ba5c9d84` | 02-applies.md §52 |
| 52 | m1414 | `20261216043543` `m1414_signed_in_and_anonymous_seats_can_no_longer_truncate_a_table` | `1667e3189da86073e6db9e59111ce057482cc17fe3962916573486ae0a0ac203` | `8adc82c3a0c0010ef5d7548ab7ce64c31f6833989284a1d1fc4badbdfa109428` | 02-applies.md §54 |
| 53 | m1565 | `20261216064022` `m1565_a_signed_in_read_of_users_asks_one_definer_helper_and_never_loops` | `daab08b768c4d130772b9ab26b7509d7aed32db01a457ea701d7881b03f2a372` | `400fd2d28353d305c3caa24c4737fdff5fefada641c45355dc18642cabd869e1` | 06-m1565-applied.md (review 05: APPLY AS IS) |
| 54 | m1472 | `20261216144833` `m1472_a_browser_role_reads_a_listings_private_terms_only_through_the_door` | `1f7603d1a324a1cf5e9f4ef1a5ca9a4471d03a8ad8fb6eeb9bda0ddc04959dd5` | `01761d3b8f3e04321a9ccdf61ad78c69d4672e75c87e752b66e102102879bad7` | 08-m1472-m1369-applied.md (census: §H PART B READY, QR §A 0 session readers) |
| 55 | m1369 (Part 1) | `20261216145025` `m1369_a_stored_secret_is_not_readable_by_a_signed_in_browser` | `cb0c83cd77e934cab6b2e1b8ac18ab9c58234cbfc58fb0a2d132f049bb576be5` | `ddd56d5a567f29006113e64077742f166d69659a4820de9774d2bfb32aba0031` | 08-m1472-m1369-applied.md (Part 2, `config`, HELD — not sent) |
| 56 | m1570 | `20261216162905` `m1570_a_signed_in_seat_reaches_brokerage_forms_only_under_its_own_form_paths` | `f022831b2526852584d49b282ea6618eb2e15c69c6bdef999e06963f254b8640` | `95c4516d49c29d98b22bcf142acfe3e6d4473e1f909afcaef77c327853345f4e` | 11-storage-applied.md (review sqst/REVIEW-independent.md: APPROVE after the CRM-page door fix) |
| 57 | m1571 | `20261216162940` `m1571_a_private_document_is_reached_only_through_the_deal_contact_or_license_it_belongs_to` | `4a1282501c695b9f2d892a7c45d1b10617c3ade0f90f1b7d60db0fb8769ed62e` | `1edd16f1f770bfb489763087ce9e7f97a987efa7af0f92b3d725a2b805f71838` | 11-storage-applied.md (review: APPROVE) |
| 58 | m1572 | `20261216163022` `m1572_a_signed_in_seat_writes_public_media_only_into_its_own_tenant_listing_or_seat_folder` | `e1d23bed03ed7a915e3f0db752d1acf4b3ed72ba26c1e38ecbce34d79cf4418d` | `56c26d3fa09cb1a14197c0cdab5ac4cb1767879e91769703749464a9f0b6e29d` | 11-storage-applied.md (review: APPROVE) |
| 59 | m1580 | `20261216170135` `m1580_a_signed_in_seat_never_reads_an_on_camera_release_the_render_check_reads_it_behind_its_gate` | `e12f1ca7a78ee6fa74091a782092abdeae307649be26e7e45b3afc9dfaf77571` | `ee31bee4fa18ba1e7d87ed3a4ab243ffba1ddbf6c3bdcdc016985f4e26e79b56` | 12-policy-residue-applied.md (review sqrs/REVIEW-independent.md: APPLY once the render check reads behind its gate — it does on this branch) |
| 60 | m1581 | `20261216170148` `m1581_a_newsletter_row_stays_in_the_tenant_of_the_seat_that_writes_it` | `6c5ae8f7303e01db0569db7fac0959c97b09582291a1efa7f7daeb34bfd5e944` | `5a0a318109f5250a8674f14a5ef6afbbd9da9087e9369eba8a65b5dab3a4820e` | 12-policy-residue-applied.md (review: APPLY) |
| 61 | m1582 | `20261216170211` `m1582_an_office_admin_reaches_the_contacts_and_listings_of_its_office_and_never_a_listings_private_terms` | `7ef0191e3d2714ec40d248ddbce38aa25b002a09297a800a88cc700b08b5a25e` | `de70050b3af5df6c751ff1813500bafd9855ff3e71069846b6468d63bc4befca` | 12-policy-residue-applied.md (review: APPLY; Step 0 also asserts the two other private-term columns are revoked) |
| 62 | m1583 | `20261216170219` `m1583_a_vendor_seat_reads_only_the_bookings_of_its_own_tenant` | `6e7f156690449539ad7e7033e7a902bb0f05962e47f0330ce38a96fba26635ac` | `3dc8b49bb35c19bd1c6d73bb4e9adadadd08968da90230f6d7e12b369aeddf7a` | 12-policy-residue-applied.md (review: APPLY; closes F7 (a)) |
| 63 | m1584 | `20261216170231` `m1584_a_vendor_seat_reaches_a_deal_or_a_contact_only_in_its_own_tenant` | `1a302f30f32be55e1a95e24816d135d1d3aa9589cddb80207ccd1c6281cbd91b` | `8d95e0815cea31354d3c76219e8e6b5b368829ff4cf9b40cfccd7fb719fb35b2` | 12-policy-residue-applied.md (review: APPLY; closes F7 (b)) |
| 64 | m1585 | `20261216170253` `m1585_a_vendor_seat_reads_no_agents_row_and_still_sees_the_agent_who_assigned_it` | `910659d926581898e7c78f2ed3feaf399024b801fcda15f4cf967111a4d0dd4b` | `af523e13b54e8f744cfc0a965d9125606f87b45a8d97cbd122e65374e12be884` | 12-policy-residue-applied.md (review: APPLY after the vendor portals' agent card moved behind the gate — lib/portal/deal-agent-card.ts; closes F7 (c)) |
| 65 | m1573 | `20261216180942` `m1573_a_filled_offer_copy_is_reached_only_by_a_seat_that_may_read_its_offer` | `06593a82e95455f37d69c0957e013668b4ed0b6566d7d8309a696123fbed13ba` | `e1cca766bd3e9a0450d2db199dca4c9e4609014cf2b5ceab51ff7cfd941e0f07` | 13-m1573-applied.md (review: P1-1 and P2-3 fixed before apply; AFTER probe 33/33 against the live rule) |
| 66 | m1586 | `20261216195238` `m1586_an_offer_request_is_written_only_by_the_server_never_by_a_signed_in_seat` | `d04271c1a8477e9be6e50b659d92957339567c67ac5925bd635d5c7e982e8f60` | `c6c06a0b7f932843bf626cd7aa5f5c25f79cf220987dc9fc2a456ce4622335a3` | 14-m1586-m1589-applied.md (review sqr2/REVIEW-independent.md: APPLY; closes SQ-RS P2-1 for `offer_intents`; AFTER probe 14/14 against the live rule) |
| 67 | m1587 | `20261216195302` `m1587_an_office_admin_reaches_a_contact_or_listing_through_its_agents_current_office` | `a329708465ee8dd3593a369ad1dd759082c9f8e70c0d43bd85b4dd0fe03c474b` | `b388c265145432e088e07d2a8df0f5c91a99153f121e301cb05e705350f02ca7` | 14-m1586-m1589-applied.md (review: APPLY; closes SQ-RS P2-2; AFTER probe 19/19, two offices, two tenants) |
| 68 | m1588 | `20261216195307` `m1588_a_vendor_seat_reads_only_the_contact_assignments_of_its_own_tenant` | `3b221943fafa9b76cd17991da98d1f44b0eca1e53d1f6ec5561d4d05d038fead` | `8340599af776d184f0c4f8d8d5a17e1ed388ac7ac71903401a0d4d44b071981d` | 14-m1586-m1589-applied.md (review: APPLY; E-1, the service-client twin, closed in code first; closes SQ-RS P2-4 (a); AFTER probe 13/13) |
| 69 | m1589 | `20261216195323` `m1589_a_video_project_stays_in_the_tenant_of_the_seat_that_writes_it` | `462dc9a3d76d2371cb684bda38486bdb3ca3b270f1214d6b85ef70fd98ec063d` | `47712cf6a28e42797ba514a658077698afa21a5a97738603c38102e834851be6` | 14-m1586-m1589-applied.md (review: APPLY; D-3 lock + in-transaction re-check added and re-proven 25/25 before apply; closes SQ-RS P2-4 (b); AFTER probe 22/22) |
| 70 | m1591 | `20261222224615` `m1591_sphere_is_its_own_partner_kind` | `6fae6aa7e4057cc38e6034ec23584f6de958d2abb058629aa716728da8000fb3` | `d30a568d139c39e6bca46e8a11cf2d14e713f04d0d4c89ce58392bbe8da132ca` | 15-m1591-m1595-applied.md (owner ruling "Add sphere type", 2026-12-22; dry run rolled back: sphere ok, sphere on paid / fee / split refused 23514, licensee on paid ok; AFTER: both constraints, 0 partner rows) |
| 71 | m1595 | `20261223022050` `m1595_a_vendor_rating_is_written_only_by_the_server` | `e63f0bf614698d978440fc7d630e97e18b7f6532bbafd52b0827fb17da8a9b16` | `618f1824d0594934db329b3b07b96f7af9211ba07b963ec2a7e7c0ba6cb2432d` | 15-m1591-m1595-applied.md (independent review: APPLY AFTER FIXES, no P1, fixes made first; dry run and AFTER probe rolled back: seat writes refused 42501, own reads kept, 0 probe rows) |
| 72 | m1597 | `20261223180125` `m1597_photo_presenter_consent_can_be_withdrawn` | `51ff06503eb276e46e1fb8bbb0e92656e383492c6fe072b606067576f47227b6` | `029231af13b6b27e3d61d300c7d880dcb905f31498a7705d004b59e07276a16f` | 16-m1597-applied.md (owner ruling "photo presenter consent - yes", 2026-12-23; rolled-back proof run twice: a second live verified consent refused 23505, the withdrawal stamps 1 row then 0, a new consent after a withdrawal accepted, a half-stamped withdrawal refused 23514; AFTER: 14 columns, the one-live-verified index present, the old one-verified index absent, 0 rows; row added 2026-12-24 — the stamp had not named its evidence, so the register check could not see it) |
| 73 | m1600 | `20261227171523` `m1600_a_listing_with_a_deal_under_contract_is_pending` | `c527ccb6776bc6b1a877a7fe401a76fc9a0c3a39772f48f03e5c48e71940bec8` | `3391346418094d150cb7b92d5427f9056127dea6618bf0936eb1a7082be7359c` | 17-m1600-applied.md (owner ruling "Listing status after a compliance-gate deal should go active-under contract.", 2026-12-26; independent review APPLY WITH THESE CHANGES, all four taken in e37012fb5; two rolled-back live proofs; AFTER: moved 1, pending_now 1, events 1, left behind 0, outside the rule 0; row added 2026-12-28 — the stamp had named its proof notes by a path the register check does not read, so the check could not see it) |
| 74 | m1601 | `20261228132430` `m1601_a_portal_message_thread_is_read_only_by_its_contact_and_staff` | `f84c21d0fd0e9637fc32045780c886cee5418db153917e3ddab8844d488226ff` | `665dbbd79342f1feca29bded3f57e867ebd6a0b25a7e24f5db574ff371cad6d3` | 18-m1601-applied.md (found by the integrator reviewing lane AB's seller portal, 2026-12-28; rolled-back two-tenant proof pass=35 fail=0; independent review: no blockers, its should-fix taken in c22c88d38; AFTER: the four policies, anon=rm, row security on and not forced, 0 rows; row added 2026-12-28 — the stamp had not named its ledger name or evidence, so the register check could not see it) |
| 75 | m1596 | `20261229120349` `m1596_no_ai_seat_may_approve_a_support_grant` | not recorded at apply (the function body read back as md5 `7f29454376d2b6047c59a643261eba7c`) | `5edda516a3ecd6fb276492a2cf90b69c7d2dcb680e3c7e73cc53c62c37c67544` | 19-m1596-applied.md (applied on the owner's instruction of 2026-12-29; row added 2026-12-30 by transcription of commit f2995deec, not a new read) |

**Also applied, older-wave files (not Wave 159 packets, so not register rows — each file's line 1 carries `APPLIED LIVE`):**
- m739 (wave 137, lane 137D: drop the three skill-listing indexes m738 re-keyed) — ledger `20261216170304`
  `m739_drop_retired_skill_listing_indexes`, behind a precondition DO block that the three replacement indexes were live. SQL sent
  sha256 `8034a75e257bed5f097cf0be10f57c1cc79c3b3344836676a34bc5ac41598a71`; file sha256 before stamp
  `83a70a247bd5b5c0b513f003639e8de23ec3ad99ed93a5c148c760e6bb69ade7`. AFTER: 4 skill-listing indexes (the three old ones gone).
- m771 (wave 141, lane 141D: Airtable retired) — ledger `20261216170309`
  `m771_airtable_retired_drop_global_settings_airtable_api_key`, behind a precondition DO block that no row held a value. SQL sent
  sha256 `72d73771caf7bbb3d2d84def72f34726a2f7e097da47e9bfc7d68ac6f14b4d34`; file sha256 before stamp
  `32c7e3a107d392bd1c969c0873d7594803893a2b4cf47f66804d2131030f93f6`. AFTER: the column is gone (0 of 0 rows held a value).

**After the policy-residue batch (rows 59–64, m739, m771; evidence 12-policy-residue-applied.md):** ledger 1068 → 1076 rows,
head `20261216170309`. The 13-policy fingerprint moved `926ea4d6…` → `53b13596…`: `on_camera_releases_tenant_select` is gone and
`authenticated` holds no SELECT on `on_camera_releases` (service role still does); `agents_read_brokerage`,
`broker_read_brokerage_listings`, the newsletter read and insert policies and `vendor_bookings_vendor_read_own` were re-read
against the reviewed text. A rolled-back two-tenant probe read: a tenant-B vendor seat 0 tenant-A deals, bookings or agents rows;
the tenant-A vendor seat its 1 deal and 1 booking, 0 agents rows and its two counterpart users; the tenant-A office admin 4
contacts and 3 listings of its office, 0 private terms (42501 on the private columns), the tenant-B admin 0 of tenant A's; the
broker its 3 listings' private terms; a tenant-B seat's insert of a tenant-A newsletter row refused (42501).

**Also applied, not a packet file:** owner-sheet Step 3 with the R6 correction (R-3) — ledger `20261216033334`
`step3_r6_five_deal_tables_take_a_row_only_onto_a_deal_the_writer_is_on`: the WAVE156 §3 block (whitespace-collapsed sha256
`41350c1715b02ece98c084a0deda6248420a4311e7b7b39a399fa521c99c47ad`, the deal-desk guard's reviewed digest) with only the five
`trx_broker_*` USING / WITH CHECK replaced by m1348 lines 109 / 110, so a coordinator reaches only a deal assigned to it. Executed
literal sha256 `4edb30b56e3dd78f117e735ab45bac5012efc6ea7ac4cbae5d160d9711786887`; evidence 02-applies.md §25.

**Held, not applied (and why):**
- m1353 — legal-dependent: the exact document approval by counsel is missing, and no counsel sign-off is fabricated.
- m1369 and m1472 were held for their code precondition only (the session-client readers had not all moved to their doors).
  Once `test:wave159-b` §H read PART B READY and `test:wave159-qr` §A/§B traced 0 signed-in readers on the integration head,
  both were applied (rows 54 and 55 above; ledger 1065 rows, head `20261216145025`). m1369 Part 2 (`config`) stays HELD.
- m1500 — the owner's call (the support-view audit rows), not made.
- m1510 — `team_members` holds 0 rows, so there is nothing for it to end; it stays staged.

**After the batch:** ledger 1062 rows, head `20261216043543` (m1414, applied last). The N28 two-tenant probe moved from
PASS 442 of 1237 gating checks BEFORE to PASS 666 of 1302 AFTER, ALLOWED-where-it-should-be-refused 283 → 56, and stays
**BLOCKED**: of the 56, 9 are storage policies (thought then to need `supabase_storage_admin`; corrected below — `postgres` can write them), 36 waited on m1369 and 8 on m1472 (both since applied, rows 54–55; the N28 re-run reads them), 1 is m1470
(the authenticated role still holds SELECT on `on_camera_releases`) and 2 are m1535's null-tenant arm. INCONCLUSIVE 570 (a
missing target row or a refusal that came before the policy is not a pass). REFUSED-where-allowed 10, unchanged.

**P0 found by the AFTER probe (pre-existing, widened by this batch):** every signed-in read of `users`, `agents`, `contacts`,
`listings`, `listing_agreements`, `transactions` and `showing_requests` fails with 42P17 "infinite recursion detected in policy
for relation users" (21 of 21 reads, three product seats). It fails closed — nothing leaks — but browser-session reads of those
tables are broken. The cycle starts at m964's `users_same_brokerage_select` and runs through `user_role_assignments` and
`agents`; m1374, m1375, m1386–m1388, m1398, m1400 and m1465 added policies that now reach it. The fix is a NEW reviewed packet
(SECURITY DEFINER helpers on `auth.uid()` only): m1565, proven 2026-12-16 in one rolled-back transaction on the live database
(round QZ evidence 04-recursion-fix.md), independently reviewed (05-m1565-independent-review.md: APPLY AS IS — the reviewer
measured the real blast radius at 117 tables per seat, not 7) and **APPLIED 2026-12-16** (row 53 above; ledger 1063 rows, head
`20261216064022`). AFTER, read back live (06-m1565-applied.md): 814 RLS tables × 4 signed-in seats raise 42P17 **0** times; 11 seats
over the 2 demo tenants read **0** rows of the other tenant in users, agents, contacts, listings, listing_agreements, transactions
and showing_requests; staff read their whole tenant's users (18 of 18), a vendor or contact seat with no link reads only itself.
The vendor arm is INCONCLUSIVE on live data (0 vendor bookings, assignments or links live) and was proven only with the reviewer's
rolled-back fixtures.

**Found by the m1565 review (review F7, pre-existing) — (a), (b) and (c) CLOSED 2026-12-16 by m1583, m1584 and m1585 (rows 62–64); the F1/F2/F5 hardening below is still open:** (a) `vendor_bookings_vendor_read_own`
has no tenant predicate, so a shared platform vendor's seats read every tenant's bookings of it; (b) `vendor_has_transaction_access`
pins the assignment's tenant to the deal's, not to the seat's own tenant, so a tenant-B vendor seat read a tenant-A transaction under
fixtures; (c) `agents_read_brokerage` admits `vendor` seats to every agents row of the tenant, including `commission_split` and
`ytd_gci`, against CLAUDE.md §5. Live data holds 0 target rows for each today. Hardening of m1565 itself (F1 tenant-filter the
helper's RPC output, F2 assert the copied policies in step 0, F5 one shared type list) is a follow-up packet too.

**Found by the SQ-RS review (round QZ sqrs/REVIEW-independent.md) — P2-2, P2-3 and P2-4 CLOSED 2026-12-16 (rows 66–69 and the
lane SQ-R2 code fix); one half of P2-1 stays open as an owner question:**
- (P2-1) m1582 widens two INSERTs it did not name: `offer_intents_insert` and `client_portal_activity_insert` admit a row when the
  writer can see the contact, so an office admin / broker_admin can now insert both for its office's contacts (in tenant, in office).
  **`offer_intents` CLOSED by m1586 (row 66):** the only writer is the server (`requestOfferHelp` → `recordOfferIntent` on the
  service client), so the signed-in INSERT admits the platform arm only; the AFTER probe read the tenant admin, broker, the contact's
  agent, the contact's portal seat (in and out of tenant) and the other tenant's admin all 42501, the platform admin and the service
  role still writing. **`client_portal_activity_insert` OPEN — owner question:** `requestShowing` (app/actions/showings.ts) writes it
  on the SESSION client after `requireContactAccess(intent "write")`, which admits the office admin m1582 widened. Next action: the
  owner rules whether an office admin may log a showing request for a contact of its office; then either a packet pins the INSERT to
  the contact's portal seat and the contact's agent, or m1582's sentence is corrected to name the widening as intended.
- (P2-2) Office precedence disagreed between the database and the code. **CLOSED by m1587 (row 67):**
  `broker_office_reaches_contact` now reads the assigned agent's current office (and team) first, the stamp only when the agent has
  no placement — the code's `resolveAssignedRecordOffice` (lib/kernel/resolve-user-office.ts), which `lib/auth/contact-access.ts` and
  `lib/auth/agent-work-oversight.ts` now share. AFTER probe: the old office's admin reads and updates 0 of the moved agent's contact and
  0 of its listing; the new office's broker reaches both; an admin still reaches no private term.
- (P2-3, pre-existing, narrowed by m1580) The render check read release ids from `video_metadata`, which the session can write.
  **CLOSED in code (lane SQ-R2 and its review's C-1, steps 1, 3 and 4):** `verifyOnCameraReleases` (lib/video/video-staging.ts) counts a
  release only by its own server-written pin to THIS video — an unpinned release (its video deleted) and a release pinned to another
  video cover nothing, and the session-writable `agent_id` / `attached_by` are never evidence; `recordOnCameraRelease` refuses a release
  with no video, `attachOnCameraReleaseToVideo` refuses an unpinned one; the D-ID render door renders a seat onto its own video only
  (app/api/did/generate-video/route.ts, "WHOSE VIDEO"). Guards: test:wave159-zra (vLost, vRewritten, hR, positive control on the marked
  line), test:wave159-zv, test:wave157-g (a seat rendering a colleague's video: 403 `video_not_yours`, nothing charged) — each proven red
  at the pre-fix tree (zra 81/11, wave157-g rendered the colleague's video). Fields of a release are echoed only after it is proven this
  video's (review Q2).
- (P2-4) **(a) CLOSED by m1588 (row 68)** with its code twin (`listVendorAssignedContactsAction` and the assignment gate read only the
  seat's own tenant — review E-1; test:wave159-a1 T66, test:vendor-service-area A7b–d): a vendor seat of another tenant linked to the
  same shared vendor reads 0. **(b) CLOSED by m1589 (row 69):** `ai_video_projects` dropped the null-tenant arm on all four policies
  (m1581's texts, word for word); a seat can no longer move its video out of its tenant or insert one with none.

**Found by the SQ-R2 review (round QZ sqr2/REVIEW-independent.md: all four packets APPLY, no P1), open after the apply — each with
its next action:**
- (D-1, owner question; C-1 step 2) `ai_video_projects` writes stay tenant-wide: any staff seat of the tenant may UPDATE or DELETE
  another agent's video row, an INSERT names any `agent_id` (the FK does not pin the agent's tenant), and `agent_id` is writable by the
  session. The code no longer trusts `agent_id` for releases or renders (P2-3 above), so this is an edit-rights question, not a leak.
  Next action: the owner rules who may edit or delete a video (its agent, the admin roster, a team lead for the team's agents); then
  one packet scopes UPDATE / DELETE to that set and makes `agent_id` server-only (a BEFORE UPDATE trigger modelled on
  `agents_privileged_columns_are_server_only`).
- (B-1, P2, fails closed) The code's owner-of-record arm (`isOwnerOfRecord`, `brokerages.billing_metadata.provisioning.owner_user_id`,
  lib/kernel/resolve-user-office.ts) has no SQL twin in `broker_office_reaches_contact`, so in a two-office tenant an owner of record
  holding no tenant-scope leadership grant and no office of its own reads less through RLS than the code admits. Live: 0 tenants have both an owner of
  record and two active offices. Next action: a follow-up packet adds the owner-of-record arm (review B-1 gives the text).
- (P3, recorded, no action needed before launch) A-1 (Step 0 does not assert the INSERT policy is the only permissive one; it is),
  A-2 / E-2 (`is_platform_admin()` and `current_user_brokerage_id()` are SECURITY DEFINER with no pinned `search_path` — pre-existing),
  B-2 (the own-work arm has no tenant pin — inherited, and `agents.user_id` is one person), B-3..B-7 (proof and header precision; an
  archived office's agents leave every office scope, as the code does), C-2 (pre-proof hold reasons reveal whether a same-tenant
  release id exists — ids are random), D-2 (the lane proof probed admin seats only — the AFTER probe added the server role).
  0.3 (Step 0 before `BEGIN;`) is mitigated in the live flow: Step 0 and the body ran in ONE `apply_migration` transaction.

**Privileged steps NOT performed** (postgres is not a member of either role, and none was attempted):
- ~~Storage Steps 1 and 2 (the storage policies) need `supabase_storage_admin`.~~ CORRECTED 2026-12-16: that was never measured,
  and it is false. `postgres` creates, alters and drops `storage.objects` policies (round QZ evidence 09, both probes rolled
  back). The storage steps are therefore ordinary reviewed packets under the owner's §10 authorization, not a privileged step;
  lane SQ-ST drafted them as m1570, m1571 and m1572, an independent review approved them (after one app-door fix), and the
  integrator applied them on 2026-12-16 (register rows 56–58; evidence 11-storage-applied.md: 39 → 23 storage policies, 0
  bucket-wide policies on the nine buckets). The final N28 (final2, evidence 16) reads storage 61/61 and 0 allowed-where-refused.
- `ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE TRUNCATE ON TABLES FROM anon, authenticated;` needs
  a `supabase_admin` session (Supabase support). Today 0 public tables are owned by `supabase_admin`; m1414 closed TRUNCATE on
  every table that exists.

## Dec 23 — agent-to-agent referral fees (the owner's answer to the reciprocity question)

**Ruling (owner, 2026-12-23, verbatim):** "referrals from agents to agents should only be for licensed agents and for the
referral, the agent referring a customer usually asks for a referral fee if there is a closed deal"

**What the system does with it:**
- **The fee is paid on a closed deal only, from that deal's commission.** This was already in force: the referral fee is the
  commission waterfall's stage 03b (`lib/commission/waterfall/03b-referral-deduction.ts`), taken off the top of the gross on
  that deal's calculation; one referral pays on one deal (compare-and-swap link). It also needs an executed referral agreement
  on record (owner ruling 9).
- **Only a licensed agent is paid — NEW, for the in-house referring agent.** `lib/commission/referral-payout.ts`
  `pickReferralForDeal` now holds an in-house fee by name unless the referring agent is a licensee of record: a license number
  on file; a license not known to be invalid (status expired, revoked or suspended, or a failed verification, each holds); and
  no recorded expiry before the day the referral was made or the deal's date. A number on record that the brokerage has not
  yet verified is not refused — `agent_licenses.license_status` is `NOT NULL DEFAULT 'pending'` live and no code path writes it
  (onboarding and the review write `verification_status`), so 'pending' is read as no information. The license is resolved by
  `referringAgentLicenseOfRecord` from the onboarding license rows and the agent row, tenant-pinned, deterministically (a row
  that stands, then a verified one, then the latest expiry; the expiry is the later of the row's and the profile's, so a
  renewal on the profile counts). A refusal is a HOLD, never a skip, so an owed fee is never dropped: a person corrects or
  confirms the license, then recalculates. Proof: `test:agreement-governance` §E (the pure rule with positive controls — the
  onboarding row as it really lands pays — the resolver, and the real engine holding on a failed verification, then paying once
  the review verifies it). Independent review: one P1 (the 'pending' default would have held every onboarded agent) and two
  P2s (a profile renewal ignored; an arbitrary pick among several rows) — all three fixed before the chain; the P3 (today's
  status is read on a re-run, since no history is kept) is stated in the code and holds for a person to decide.
- **An outside agent** was already limited to the one licensed partner type (`real_estate_agent`), paid broker-to-broker
  to their brokerage of record under an executed agreement; lenders, title, vendors and sphere partners are never paid a
  referral fee (RESPA §8; m1591 for sphere).
- **Reciprocity is not rebuilt.** The agent-to-agent relationship is the fee on a closed deal, not a "did we send one back"
  score; for settlement-service partners such a score would be the RESPA §8 risk the fix pass removed.

**Not closed here — owner item:** an outside agent's license number and state are not stored (`referral_partners` has no
license columns); today the executed brokerage-to-brokerage agreement is the license evidence. Storing them needs a packet.
