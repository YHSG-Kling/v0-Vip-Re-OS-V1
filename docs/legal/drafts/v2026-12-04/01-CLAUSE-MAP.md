> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Clause Map — each draft clause, the product surface that must show or hold it, and the owning manager

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-01 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD with the drafts it maps. A row is a work item for the owning lane only after counsel approves the clause it names; until then it records what the clause would need.

## In plain English

This table says, for every important sentence in the drafts, which screen, email, call or code path has to show it or enforce it, who owns that surface, and whether it exists today. "Owner manager" is a manager key from the product's registry (`lib/kernel/manager-registry.ts`), or `owner` for the platform's own pages that no tenant manager owns. "Today" is what this lane found at commit `55dac3d38`: **Present**, **Partial**, **Held** (built, waiting for approved wording), **Missing**, **Defect**, or **Not verified** (not examined in this lane). Rows CM-03-02, CM-04-03 to CM-04-06, CM-05-01, CM-05-02, CM-05-06, CM-05-07, CM-06-01, CM-07-01 and CM-07-06 were re-read at integration head `185a48fa9`, after lane 159E1 merged its website notices, cookie choices and advertising-audience opt-out. Rows CM-04-10 and CM-07-07 were added, and row CM-05-06 was re-read, by lane 159E1 on 2026-12-07 for owner directive G159-14 (the banner's categories match the notice's; the controller is named on every form; the bundled service box has a held replacement). Rows CM-07-01, CM-07-06 and CM-07-07 were re-read by lane 159E1 later on 2026-12-07, after the owner ruled that the STRUCTURE of the consent component ships now (C15 version c15:2026-12-07): the words stay draft — pending counsel, and the earlier version c15:2026-11-01 still renders, word for word, for the receipts stored under it. Lane 159L re-read rows CM-07-01, CM-07-06 and CM-07-07 against that code at integration head `c2dd4c53b` (2026-12-07), kept them, and added row CM-07-08 for what stays open for counsel.

## Variables

The map uses no variables of its own; each clause's variables are listed in its draft.

| Variable | Meaning | Status |
|---|---|---|
| (none) | — | — |

## How to read the capture-surface rows

Every public form renders the one consent component with a door key (`lib/kernel/compliance/consent-component.ts::CONSENT_DOOR_COLLECTS`), and `scripts/one-door-consent-guard.ts` holds the census. Rows CM-07-D01 to CM-07-D11 list one row per door so a new door cannot appear without a clause-map row (the lane guard derives the door list from the product module and fails on a missing one).

## Clause map

| ID | Draft and clause | Product surface that must show or hold it | When | Owner manager | Today |
|---|---|---|---|---|---|
| CM-02-01 | 02 R1.5 — onboarding asks the subscriber shape and collects license, supervising-brokerage and office data | `app/get-started/trial-funnel-form.tsx` | Sign-up | `owner` | Not verified |
| CM-02-02 | 02 R2.2 — only commerce admins obligate the subscriber to pay | `lib/auth/resolve-user-role.ts` | Plan and seat changes | `finance_manager` | Present |
| CM-02-03 | 02 R3.1 — terms box sits beside a working link to the full terms | `app/get-started/trial-funnel-form.tsx` | Sign-up | `owner` | Defect — box names the terms but links only to the copyright notice |
| CM-02-04 | 02 R3.3 — re-acceptance prompt links to the new text and summarizes the change | `app/components/layout/tos-reacceptance-banner.tsx` | Material change | `owner` | Defect — no link |
| CM-02-05 | 02 R3.2 — acceptance records version and text hash | `lib/legal/subscription-agreement.ts` | Each acceptance | `compliance_officer` | Present |
| CM-02-06 | 02 R4 — auto-renewal disclosure before payment, trial reminder, online cancellation, confirmations | `app/get-started/trial-funnel-form.tsx`, `lib/billing/dunning.ts` | Sign-up, before conversion, on cancellation | `finance_manager` | Partial — "No charge for 14 days. Cancel any time from your billing page." is shown; reminders not verified |
| CM-02-07 | 02 R5 — sponsorship notice; no settlement-service sponsorship | `lib/billing/subscriber-billing-handoff.ts` | Sponsorship start and end | `finance_manager` | Not verified |
| CM-02-08 | 02 R6.1 — billing moves once, no double billing | `lib/billing/subscriber-billing-handoff.ts` | Agent joins a brokerage | `finance_manager` | Present |
| CM-02-09 | 02 R6.2 — client file follows only with client's written authorization | `lib/kernel/brokerage-transfer.ts` | Agent departure | `deal_coordinator` | Present |
| CM-02-10 | 02 R6.3 and R7.1 — voice and likeness uses revoked on departure or deactivation | `app/actions/agent-deactivation.ts`, `lib/did/voice-consent.ts` | Deactivation | `asset_manager` | Defect — deactivation does not call the revocation (only the voice studio does) |
| CM-02-11 | 02 R8 — opt-outs and privacy requests keep working while suspended | `app/unsubscribe/page.tsx`, `app/privacy/request/page.tsx` | Suspension | `compliance_officer` | Not verified |
| CM-02-12 | 02 R9 — support access time-limited, logged, never exceeds the account | `lib/platform/impersonation.ts` | Each support session | `owner` | Present |
| CM-02-13 | 02 R11.2 — commission shown only as executed figure or labeled example | `lib/offers/net-sheet-calc.ts` | Net sheet, comparisons | `listing_concierge` | Present |
| CM-03-01 | 03 — consumer terms page, linked from every subscriber page footer | Subscriber site footer (no route exists) | Every page | `campaign_orchestrator` | Missing |
| CM-03-02 | 03 §5.2 and 04 §1.4 — phone number is not marketing permission (`phone_field_note`); never needed to unsubscribe or complain | `app/components/forms/ConsentBoxes.tsx` | Every form | `compliance_officer` | Held — the note shows under the phone field with the held label; the boxes are separate |
| CM-03-03 | 03 §9 — wire fraud warning reachable from the consumer terms | Client portal | Transaction open | `deal_coordinator` | Missing |
| CM-04-01 | 04 Part 1 — consumer privacy notice published at the notice link | `app/privacy/request/page.tsx` | Every form links here | `compliance_officer` | Held — resolver shows the pending label |
| CM-04-02 | 04 §1.13 — notice at collection under each form (`notice_at_collection`) | `app/components/forms/ConsentBoxes.tsx` | Every form | `compliance_officer` | Held |
| CM-04-03 | 04 Conditions 2 — request form offers limit-sensitive and appeal; drops blanket "we do not sell" | `app/privacy/request/dsar-form.tsx` | Privacy request | `data_steward` | Held — the blanket claim is removed and the opt-out choices say what an applied opt-out does; limit-sensitive and appeal are shown as held draft wording and cannot be submitted (no stored request type exists for either) |
| CM-04-04 | 04 §1.8 — one consistent response period | `app/privacy/request/page.tsx`, `app/privacy/request/dsar-form.tsx` | Privacy request | `data_steward` | Present — the page and the form both say 45 days, the period the request's due date uses; draft 04's response-days variable stays open for counsel |
| CM-04-05 | 04 §1.8 and 05 §2.4 — site shows that a Global Privacy Control signal was honored (`gpc_signal_honored`) | `app/layout.tsx`, `app/components/forms/ConsentBoxes.tsx`, subscriber sites | Signal received | `data_steward` | Partial — pages this app serves show the held line; a subscriber's own site running the visit script shows nothing |
| CM-04-06 | 04 Conditions 1 and 11 S2.1 — advertising upload honors opt-out of sale/sharing and the signal | `lib/ads/audience-eligibility.ts` | Audience upload | `ads_manager` | Present — a recorded opt-out of sale or sharing, including one recorded because the browser sent the signal with a consented form, blocks the upload; an unreadable marker blocks it too |
| CM-04-07 | 04 §1.7 — retention jobs for visit records and inactive leads | `lib/kernel/document-custody.ts` (documents only today) | Scheduled | `data_steward` | Missing |
| CM-04-08 | 04 §2.5 — voice samples and models destroyed at the provider | `lib/did/voice-consent.ts` | Consent withdrawn | `asset_manager` | Missing |
| CM-04-09 | 04 §2.4 and 11 S7 — isolation statements held until the release gate | `docs/legal/PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md` | Any publication | `owner` | Held |
| CM-04-10 | 04 §1.1 — who is responsible: on a brokerage's form the brokerage (the controller) and the platform as its service provider (`controller_statement_tenant`); on the platform's own forms the platform (`controller_statement_platform`); the banner states both (`controller_statement_site`) | `app/components/forms/ConsentBoxes.tsx`, `app/demo/demo-request-form.tsx`, `app/get-started/get-started-form.tsx` | Every form; every page | `compliance_officer` | Held — short lines shown with the held label; the legal names stay draft 04's variables |
| CM-05-01 | 05 §3 — footer "Cookie choices" link and preference panel; the website acknowledgment (`website_acknowledgment`) | `app/layout.tsx`, `app/components/forms/ConsentBoxes.tsx` | Every page | `data_steward` | Partial — a held banner offers the choices on every page this app serves and reopens from a "Privacy choices" button on the privacy and legal pages; a footer link on every page not verified |
| CM-05-02 | 05 §5.2 — site-visit identifier expires | `app/dashboard/admin/visitor-tracking/page.tsx` | Script install | `data_steward` | Present — the script's identifier expires after 90 days |
| CM-05-03 | 05 §2.4 — no person-linked visit under the privacy signal | `lib/lead-intelligence/visitor-identity-resolver.ts` | Every visit | `data_steward` | Present |
| CM-05-04 | 05 §2.2 — query string dropped from recorded visits | `lib/lead-intelligence/visitor-site-binding.ts` | Every visit | `data_steward` | Present |
| CM-05-05 | 05 §1 — referral cookie disclosed | `app/api/ref/route.ts` | Partner link | `owner` | Missing (disclosure) |
| CM-05-06 | 05 §3.1 — the cookie categories (`cookie_category_necessary`, `cookie_category_functional`, `cookie_category_analytics`, `cookie_category_marketing`) | `app/components/forms/ConsentBoxes.tsx` | Banner choices | `data_steward` | Partial — the banner shows the four categories of 05 §3.1, in its order and under its names (owner directive G159-14, 2026-12-07: the banner's categories match the notice's); Functional shows as always on with no switch, where 05 §3.1 says it can be turned off — counsel decides which of the two changes |
| CM-05-07 | 04 §1.7 — how long raw network addresses and browser strings are kept (`tracking_retention_notice`) | `app/components/forms/ConsentBoxes.tsx`, `lib/privacy/visitor-data-erasure.ts` | Banner | `data_steward` | Held — the number shown is the one the sweep enforces |
| CM-05-08 | 05 §3 and owner addendum §4 — what a cookie choice reaches across embedded chats and forms on other businesses' websites, and that a cookie, a QR scan or an anonymous visit never identifies a person (`cookie_embed_scope`) | `app/components/forms/ConsentBoxes.tsx`, `lib/kernel/compliance/consent-component.ts::siteAnalyticsMayLoad` | Banner | `data_steward` | Held — draft words, COUNSEL REVIEW REQUIRED; the banner shows them under the categories and `siteAnalyticsMayLoad` is the rule they describe |
| CM-06-01 | 06 A.2 — chat assistant says it is automated (`ai_chat_assistant_disclosure`) | `app/widget/[brokerageSlug]/widget-chat-client.tsx`, `app/embed/[publicId]/embed-widget.tsx`, `app/widget/chat/widget-chat-client.tsx` | Conversation start | `ai_isa` | Partial — the held notice shows in the brokerage chat widget and the embed widget; the iframe chat widget (`app/widget/chat/widget-chat-client.tsx`) shows none (the assistant's own replies not examined) |
| CM-06-02 | 06 A.2 — AI-voice call opening (`ai_voice_call_disclosure`) | AI phone assistant | Call start | `ai_isa` | Held |
| CM-06-03 | 06 A.2 — on-screen label on avatar and cloned-voice videos | `lib/did/speech-route.ts` | Every such video | `asset_manager` | Not found |
| CM-06-04 | 06 B.2–B.3 — written release before recording (`voice_clone_owner_consent`) | `lib/did/contract.ts` | Before recording | `asset_manager` | Held — attestation pending |
| CM-06-05 | 06 B.4 — provider consent words verbatim (`did_clone_voice_statement`, `elevenlabs_ivc_attestation`) | `lib/did/contract.ts` | Provider step | `asset_manager` | Present |
| CM-06-06 | 06 C.3 — nothing model-authored reaches an appraiser | `lib/vendors/appraiser-independence.ts` | Appraiser packet | `deal_coordinator` | Present |
| CM-06-07 | 06 C.4 — no "AI does everything" or guarantee claims in displayed copy | All of `app/` | Copy review | `campaign_orchestrator` | Present — copy audit found none (five teaching examples listed) |
| CM-07-01 | 07 §4.1 — C15 phone line names artificial and AI voice (`c15_form_consent`) | `lib/kernel/compliance/consent-component.ts` | Every form | `compliance_officer` | Present (structure) — since c15:2026-12-07 the phone line names an artificial or AI-generated voice, how often, rates, how to stop and that agreeing is not a condition of any purchase; the words are draft — pending counsel |
| CM-07-02 | 07 §1 — marketing texts and calls box (`tcpa_express_written_consent`, `tcpa_express_written_consent_fl`) | `app/components/forms/ConsentBoxes.tsx` | Every form offering marketing | `compliance_officer` | Held |
| CM-07-03 | 07 §3.5–3.7 — reply words, opt-out scope, exclusive methods | Inbound text handling | Every reply | `compliance_officer` | Not verified |
| CM-07-04 | 07 §3.3 — quiet hours and Florida limits | Outbound text and call scheduling | Every send | `compliance_officer` | Not verified |
| CM-07-05 | 07 §1 — client authorization for deal mobility (`deal_mobility_client_authorization`) | `lib/kernel/brokerage-transfer.ts` | Agent departure | `deal_coordinator` | Present (by reference) |
| CM-07-06 | 07 §4.1 — next C15 version, whose phone line names an artificial or AI-generated voice (`c15_form_consent_next`) | `lib/kernel/compliance/consent-component.ts` | Every form | `compliance_officer` | Present (structure) — shipped as c15:2026-12-07 on the owner's ruling; the words are draft — pending counsel; the old version c15:2026-11-01 still renders for stored receipts |
| CM-07-07 | 07 §4 and owner directive G159-14 — the required service box becomes a notice: a phone number is for the reply only, and only the separate optional boxes sign a person up for automated calls, texts or marketing (`c15_service_notice_next`) | `lib/kernel/compliance/consent-component.ts` | Every form | `compliance_officer` | Present (structure) — since c15:2026-12-07 every form shows this notice with no box, beside the separate, unchecked, optional boxes; the words are draft — pending counsel (template c15:2026-12-07.draft). Nobody is asked again: a receipt stored under c15:2026-11-01 keeps the words that page showed |
| CM-07-08 | 07 §3.5 and §4.1 (status 2026-12-07) — what the c15:2026-12-07 words still leave to counsel: the text box names only "Reply STOP to opt out, HELP for help" where §3.5 counts any reasonable way of saying no; the request notice and the phone-field note (`phone_field_note`) say nearly the same thing one after the other; whether consents under c15:2026-11-01 cover any artificial-voice call | `lib/kernel/compliance/consent-component.ts` | Every form | `compliance_officer` | Held — counsel decides the words; the code answers the last question no (a service record never covers an artificial voice), so it fails closed meanwhile |
| CM-07-D01 | 07 §1 — door `web_form` | `app/forms/[slug]/FormRenderer.tsx`, `app/recruiting/[brokerageSlug]/recruiting-client.tsx` | Submit | `compliance_officer` | Present |
| CM-07-D02 | 07 §1 — door `lead_magnet` | `app/components/lead-magnet-forms/GenericCaptureForm.tsx`, `app/components/lead-magnet-forms/HomeValueForm.tsx`, `app/components/calculators/CalculatorArtifact.tsx` | Submit | `campaign_orchestrator` | Present |
| CM-07-D03 | 07 §1 — door `qr_landing` | `app/qr/[slug]/QRLandingClient.tsx` | Submit | `campaign_orchestrator` | Present |
| CM-07-D04 | 07 §1 — door `embed_widget` | `app/embed/[publicId]/embed-widget.tsx` | Submit | `ai_isa` | Present |
| CM-07-D05 | 07 §1 — door `chat_widget` | `app/widget/[brokerageSlug]/widget-chat-client.tsx`, `app/widget/chat/widget-chat-client.tsx` | Contact details given | `ai_isa` | Present |
| CM-07-D06 | 07 §1 — door `home_value` | `app/components/home-value/AddressSearchForm.tsx`, `app/home-value/[agentSlug]/home-value-client.tsx` | Submit | `listing_concierge` | Present |
| CM-07-D07 | 07 §1 — door `showing_request` | `app/listings/[listingId]/public-showing-form.tsx` (the one public listing page's form; the `/listing/[slug]` page and its `ShowingRequestForm` were consolidated onto it in wave 159 round QZ, lane SC3c) | Submit | `shopping_agent` | Present |
| CM-07-D08 | 07 §1 — door `listing_inquiry` | `app/listings/[listingId]/public-info-form.tsx` | Submit | `shopping_agent` | Present |
| CM-07-D09 | 07 §1 — door `agent_profile` | `app/p/[agentSlug]/profile-lead-capture-form.tsx` | Submit | `campaign_orchestrator` | Present |
| CM-07-D10 | 07 §1 — door `open_house_kiosk` | `app/open-house/[eventId]/signin/sign-in-kiosk.tsx`, `app/dashboard/listings/[id]/open-house/tabs/event-day-tab.tsx` | Sign-in | `listing_concierge` | Present |
| CM-07-D11 | 07 §1 — door `event_registration` | `app/open-house/[eventId]/register/registration-form.tsx` | Submit | `listing_concierge` | Present |
| CM-07-D12 | 07 §1 and owner ruling Q4 — door `platform_inquiry`: the software company's own forms, where the software company is the one sender named in both boxes (never a brokerage's permission) | `app/get-started/get-started-form.tsx`, `app/demo/demo-request-form.tsx` | Submit | `compliance_officer` | Present (structure) — c15:2026-12-09 boxes A and B and the separate marketing-email choice, COUNSEL REVIEW REQUIRED; recorded on the prospect's own record only (`app/actions/superadmin/platform-growth.ts`), never as any brokerage's consent; nothing sends on them |
| CM-08-01 | 08 §5.3 — postal address in every commercial email | `lib/kernel/communications/assemble-email.ts` | Every send | `campaign_orchestrator` | Missing |
| CM-08-02 | 08 §5.4 — "Advertisement." where there was no prior consent | `lib/kernel/communications/assemble-email.ts` | Every send | `campaign_orchestrator` | Missing |
| CM-08-03 | 08 §1 — email kind decides commercial or transactional | `lib/kernel/communications/assemble-email.ts` | Every send | `campaign_orchestrator` | Not verified |
| CM-08-04 | 08 §2 — preferences page | `app/unsubscribe/page.tsx` | Footer link | `campaign_orchestrator` | Missing |
| CM-08-05 | 08 §5 — email opt-in wording (`email_marketing_opt_in`, `platform_marketing_email_opt_in`) promises a postal address | `lib/kernel/compliance/consent-component.ts` | Approval | `compliance_officer` | Held — promise untrue until CM-08-01 |
| CM-08-06 | 08 §5.8 — recruiting email carries the commercial footer | Recruiting outreach | Every send | `recruiting_manager` | Not verified |
| CM-09-01 | 09 Part A — public fair housing statement | Subscriber site footer | Every page | `campaign_orchestrator` | Missing |
| CM-09-02 | 09 B.1 — compliance-first writing and after-the-fact scan | `lib/compliance-rules/fair-housing-patterns.ts` | Every AI draft | `compliance_officer` | Present |
| CM-09-03 | 09 B.5 — housing ads in the special category, no proxy targeting | `lib/ads/connectors/ad-payload.ts` | Ad launch | `ads_manager` | Present |
| CM-09-04 | 09 B.3 — consumer search placeholder suggests "near good schools" | `app/properties/search/search-content.tsx` | Search box | `shopping_agent` | Defect |
| CM-09-05 | 09 B.8 — forbidden-phrase examples labeled as examples | `app/dashboard/settings/components/prohibited-phrases-panel.tsx`, `app/dashboard/marketing/studio/brand-voice/brand-voice-editor.tsx` | Settings | `compliance_officer` | Partial |
| CM-10-01 | 10 — accessibility statement page, linked from every footer | Platform and subscriber footers (no route exists) | Every page | `owner` | Missing |
| CM-10-02 | 10 — automated contrast check | `scripts/ui-palette-contrast-guard.ts` | Build | `owner` | Present |
| CM-11-01 | 11 S2.2 — one opt-out applies across the subscriber | `lib/kernel/compliance/check-suppression.ts` | Every send | `compliance_officer` | Present |
| CM-11-02 | 11 S6 — incident notice to subscriber administrators | Incident runbook (not in code) | Confirmed incident | `owner` | Not verified |
| CM-11-03 | 11 S3 — assessment and explanation assistance | Automated tools documentation | On request | `data_steward` | Missing |
| CM-12-01 | 12 L1 and L5 — brokerage name, license and Equal Housing mark on listing media | `lib/kernel/brand-compliance.ts` | Publish | `listing_concierge` | Present |
| CM-12-02 | 12 L1 — brokerage identification on social posts | `lib/social/assemble-disclosures.ts` | Publish | `campaign_orchestrator` | Present |
| CM-12-03 | 12 L1 — license line in marketing email | `lib/kernel/communications/assemble-email.ts` | Every send | `campaign_orchestrator` | Missing |
| CM-12-04 | 12 L3 — team name never without the brokerage name | Team branding | Publish | `campaign_orchestrator` | Not found |
| CM-12-05 | 12 L4 — office license data on office advertising | Office settings | Publish | `data_steward` | Not found |
| CM-12-06 | 12 L6 — listing-service attribution | `app/components/listings/ListingAttribution.tsx` | Listing display | `listing_concierge` | Present |
| CM-12-07 | 12 L8 — refuse publication without license data | All advertising surfaces | Publish | `compliance_officer` | Partial |
| CM-13-01 | 13 §2 and §4 — full warning with hashed acknowledgment | Client portal | Transaction open | `deal_coordinator` | Defect — the blocking check exists; no text is shown |
| CM-13-02 | 13 §1 — short warning in every transactional email | `lib/kernel/communications/assemble-email.ts` | Every transactional send | `deal_coordinator` | Missing |
| CM-13-03 | 13 §3 — "verify by phone" beside wire instructions | `app/actions/title-portal.ts` | Each view | `deal_coordinator` | Partial — access gate exists |
| CM-13-04 | 13 — wire-fraud detector | `lib/wire-fraud/wire-fraud-runner.ts` | Each message | `deal_coordinator` | Present |
| CM-14-01 | 14 §3.1 — home value label with source, date and range | `app/home-value/[agentSlug]/home-value-client.tsx` | Result shown | `listing_concierge` | Partial |
| CM-14-02 | 14 — one set of estimate sentences (six spellings today) | `lib/marketing/estimate-sources.ts` | Every estimate | `campaign_orchestrator` | Defect |
| CM-14-03 | 14 §3.4 — buyer cost estimate is not a Loan Estimate | `lib/offers/buyer-closing-costs.ts` | Estimate shown | `shopping_agent` | Not verified |
| CM-14-04 | 14 E5 — payoff never invented | `lib/offers/net-sheet-calc.ts` | Net sheet | `listing_concierge` | Present |
| CM-14-05 | 14 §3.6 — calculator label | `lib/calculators/engine.ts` | Calculator | `campaign_orchestrator` | Present (own wording) |
| CM-14-06 | 14 §3.3 — CMA label | `lib/listing-presentation/meeting-kit.ts` | Presentation | `listing_concierge` | Partial |
| CM-15-01 | 15 — recruiting page links to the recruiting notice | `app/recruiting/[brokerageSlug]/recruiting-client.tsx` | Submit | `recruiting_manager` | Defect — links to the consumer notice |
| CM-15-02 | 15 Rules 1–2 — recruits never contacts; consent recorded without a contact | `app/recruiting/[brokerageSlug]/actions.ts` | Submit | `recruiting_manager` | Present |
| CM-15-03 | 15 §7 — recruit retention and deletion job | `lib/recruiting/stale-recruit-reaper.ts` (escalates only) | Scheduled | `recruiting_manager` | Missing |
| CM-15-04 | 15 §3 — score explanation on request | `lib/recruiting/switch-propensity.ts` | On request | `recruiting_manager` | Partial — reasons exist |
| CM-15-05 | 15 §4 — earnings illustration labeled | `app/recruiting/[brokerageSlug]/recruiting-client.tsx` | Page view | `recruiting_manager` | Partial — "Estimate only" label present |
| CM-16-01 | 16 Part A — takedown procedure linked from the copyright notice | `app/legal/page.tsx` | Page view | `owner` | Missing |
| CM-16-02 | 16 B.3 — refusal to clone another person | `lib/did/contract.ts` | Clone request | `asset_manager` | Present |
| CM-16-03 | 16 Part B — acceptable use additions accepted with the terms | `lib/legal/subscription-agreement.ts` | Acceptance | `compliance_officer` | Held |
| CM-17-01 | 17 A.1 — relationship status card | Contact record and client portal | Every view | `deal_coordinator` | Not found |
| CM-17-02 | 17 A.2(2) — agency disclosure blocks the transaction | `app/actions/transaction-compliance.ts` | Stage advance | `deal_coordinator` | Present |
| CM-17-03 | 17 Part B — consumer consent to electronic records | `lib/esign/dispatch-packet.ts` | First electronic document | `deal_coordinator` | Not found |
| CM-17-04 | 17 C.2 — agent approves the exact revision before sending | `lib/esign/addendum-signature-rules.ts` | Send | `deal_coordinator` | Present |

## Sources

The drafts in this folder and the code paths named in each row, read at commit `55dac3d38`; the re-read rows named above, at integration head `185a48fa9`.

## Questions for counsel

1. Which "Missing" and "Defect" rows must be fixed before the clause they serve may be approved, and which may follow approval?
2. Are any rows marked "Present" relying on a behavior counsel considers insufficient?
