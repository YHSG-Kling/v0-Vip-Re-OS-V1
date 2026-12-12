# Wave 158 — provider evidence (prices, fields, licensing, connection methods)

This is the research record behind Appendix D of `WAVE158-FINAL-REPORT.md` and behind the provider catalog in code. It was
written on 2026-12-03 from public vendor pages only. A price here is a LIST PRICE on that date, not a quote and not a
measurement. Nothing in this file is an approval to buy, call or connect a provider: that is the owner's decision
(`WAVE158-OWNER-ACTION-SHEET.md`, step 9). Text on a vendor page that reads like an instruction was recorded in §10 and not
followed.


- Retrieval date: 2026-12-03 (all URLs below retrieved this date unless stated otherwise).
- Method: WebFetch / WebSearch of PUBLIC vendor documentation and pricing pages only; Twilio docs MCP search where noted. No authenticated or billable provider call. No personal, tenant or company data placed in any request.
- Labels: VERIFIED = read on the provider's own page today. PARTIAL = page reached, specific point not stated. NOT VERIFIED = unreachable / login-gated / third-party only. FROM TRAINING MEMORY, NOT VERIFIED = recollection, never a seed value.
- Status: COMPLETE — Working Notes A–G hold raw evidence; numbered sections §1–§10 follow them.

## Repo baseline (what is already wired — headers only, not audited)

- `lib/external/versium-client.ts`: GET `https://api.versium.com/v2/demographic?output[]=financial|demographic`, `/v2/contact?output[]=email|phone`, also references `/v2/b2b2cAppend`, `/v2/onlineAudience`, `/v2/b2cListGen/estimate`; auth header `x-versium-api-key`; `VERSIUM_MATCH_CREDIT_USD` books the credit-package ceiling.
- `lib/external/batchdata-client.ts`: REST `https://api.batchdata.com/api/v1|v2|v3` incl. `property/lookup/all-attributes`; quick lists catalogue.
- `lib/external/batchdata-mcp.ts`: MCP at `https://mcp.batchdata.com` (env `BATCHDATA_MCP_URL`); wraps investor buybox, DNC, TCPA, verify phone.
- `lib/external/datafiniti-client.ts`: `https://api.datafiniti.co/v4/people/search`, `/v4/account` (free), MCP `https://api.datafiniti.co/v4/mcp`.
- `lib/external/rentcast-typed.ts` + `rentcast-mcp.ts`: REST `https://api.rentcast.io/v1`; MCP `https://developers.rentcast.io/mcp` (docs MCP, streamable HTTP).
- `lib/ai-isa/property-lookup-rail.ts` `CONTACT_PROVIDER_ROUTES`: owner_contact = versium > batchdata > peopledata; reverse_contact = versium > batchdata(phone) > peopledata; property_facts = rentcast > batchdata(MCP) > versium; mortgage/foreclosure-type capability = batchdata only (comment: "No active provider in the stack sells mortgage or foreclosure facts" other than BatchData).

## WORKING NOTES A — VERSIUM (raw evidence; the numbered sections below are built from these)

Sources (all retrieved 2026-12-03):
- V1 https://api-documentation.versium.com/reference/full-demographic-insights — VERIFIED (field list only; page gives no endpoint/inputs/credit cost).
- V2 https://versium.com/pricing/ — VERIFIED.
- V3 https://reach-help.versium.com/docs/match-value-conversion-table — VERIFIED, page "last updated September 2, 2026".
- V4 https://api-documentation.versium.com/reference/demographic-append-api.md — VERIFIED.
- V5 https://api-documentation.versium.com/reference/demographic-output-sample.md — VERIFIED.
- V6 https://api-documentation.versium.com/reference/contact-append-api.md and contact-append-output-sample.md — VERIFIED.
- V7 https://reach-help.versium.com/docs/mcp-overview — VERIFIED, last updated 2026-07-02.
- V8 https://api-documentation.versium.com/docs/frequently-asked-questions.md — VERIFIED (silent on billing/licensing).
- Versium REACH terms of service / data license — NOT VERIFIED (not found by search; only a "Versium Predict" terms copy on a Microsoft-hosted domain, provenance unclear).

Endpoints (V4, V6, llms.txt index):
- Demographic Append: `https://api.versium.com/v2/demographic`, `output[]` = `demographic` | `financial` | `lifestyle` | `political` | `full_demographic`. Inputs: `first,last,address,address_2,city,state,zip,country(US only),phone,email`. Required one of: `phone` OR `email` OR (`address,city,state,zip`) OR (`first,last,city,state`) OR (`first,last,zip`). Config: `cfg_maxrecs` (1..100), `rcfg_max_time`, `cfg_required`, `rcfg_require_value[field]`.
- Contact Append: `https://api.versium.com/v2/contact`, `output[]` = `address|phone|phone_mobile|phone_multiple|email|email_multiple|phone_mobile_multiple`; `match_type` = `hhld` (default) | `indiv`; `rcfg_require_landline`, `rcfg_only_landline`, `rcfg_max_emails` (1-6).
- Contact output fields (V6 sample): address → `Individual Level Match, First Name, Last Name, Postal Address, City, State, Zip, Zip+4, Country`; phone → `..., Phone, Line Type`; phone_mobile → `..., Mobile Phone`; phone_multiple → `Phone, Alt Phone 1..5, Line Type, Alt Line Type 1..5`; email → `..., Email Address`; email_multiple → `Email Address, Alt Email 1..5`. Doc note: "up to a 10% inaccuracy with the linetype result". NO DNC field documented.
- Other REACH APIs in the index: Online Audience Append, Firmographic Append, Consumer-to-Business (C2B), B2B2C Crosswalk, IP-to-Domain, HEM-to-Business-Domain, ABM list, B2C ListGen (+ Estimates API), B2B Persona, Predictive Scores, Suppression List API, DataPrep, Dedupe, Email Validation, Bulk Upload API. Field lists for these NOT read this pass (PARTIAL).
- `financial` output fields (V5 sample, grouped by the page): `Home Own or Rent, Household Income, Estimated Net Worth, Home Year Built, Home Purchase Date, Home Purchase Price, Dwelling Type, Home Value, Length of Residence, Credit Card Holder Bank, Upscale Card Holder, Credit Rating, Mortgage Purchase Amount, Mortgage Purchase Loan Type, Mortgage Purchase Date, 2nd Most Recent Mortgage Amount, 2nd Most Recent Mortgage Loan Type, 2nd Most Recent Mortgage Date, Loan to Value, Refinance Date, Refinance Amount, Refinance Loan Type, Home Pool, Home Market Value, Auto Year, Auto Make, Auto Model`.
- `full_demographic` (V1) ADDS among others: `Mortgage Purchase Interest Rate Type, Mortgage Most Recent Interest Rate, Mortgage Purchase Interest Rate, Mortgage Purchase Lender, Mortgage Most Recent Lender, Mortgage Most Recent Lender Name, Is Mortgage Most Recent Lender Name Available, Mortgage Most Recent Amount Range, 2nd Mortgage Purchase Amount, 2nd Mortgage Purchase Loan Type, 2nd Mortgage Most Recent Lender(/Name), 2nd Mortgage Purchase Interest Rate Type, 2nd Mortgage Most Recent Interest Rate, Refinance Rate Type, Refinance Lender Name, Is Refinance Lender Name Available, Refinance Amount Range, Home Sales Transaction (undefined on page), Investing Estimated Residential Properties Owned, Investing Real Estate, Census Median Home Value, Financial Applications for Mortgage: count, ... Veteran In Household, County, Census Tract, Census Block, FIPS State County Code`. ALSO contains protected/sensitive traits (`Ethnicity, Ethnic Group, Religion, Party Affiliation, Christian Families, African American Professional, Health Medical, ...`) — must be field-allowlisted OUT for housing use (Fair Housing).
- NOT in V1 or V5: equity amount, deed/transfer/recording date, deed type, owner-occupied flag, absentee owner, vacancy, pre-foreclosure/NOD/lis pendens/auction/REO, any lien, bankruptcy, probate, divorce, DNC, email (email comes from Contact Append, not demographic).

Credits (V3, last updated 2026-09-02): Contact Append phone 1, email 1, multi-email 1 per email (API-only); Demographic Append 1 per category (Basic Demographic; Household/Financial/Auto; Lifestyle & Interests; Political & Donor), "capped at 2 credits per record" when two or more categories match; Full Demographic Insights 3 (API-only); Online Audience Append 1; Firmographic / C2B / IP2Domain+Firmographic 3; HEM-to-Business-Domain 1 (API-only); B2B2C business email 2, consumer mobile/address 1, consumer email 1 per email, crosswalk 1 per record returning consumer data; Email Validation 0.5 (result) / 1 per alternative email; Consumer Audience Builder 1 per contact point + 1 per demographic category. No-match charging: NOT STATED universally (V3 ties several charges to matched/returned records; B2B2C crosswalk explicitly not charged when no consumer data found). V2 pricing page TODAY does NOT carry the sentence the repo header quotes ("only charged for successful results … no match, there is no cost") → that quote is PARTIAL/unconfirmed as of 2026-12-03.

Price (V2): prepaid packages, "Credits never expire": 5,000=$250 ($0.05); 10,000=$450 ($0.045); 25,000=$1,000 ($0.04); 60,000=$2,000 ($0.033); 100,000=$3,000 ($0.03); 200,000=$5,000 ($0.025); 500,000=$10,000 ($0.02). Annual: "$5,000 per year for 250,000 match credits" ($0.02); high volume "as low as $0.005"; overage billed monthly at plan rate; subscription balance resets at term end. Every plan includes "every data tool, API access, and the MCP Server". Reseller: custom pricing, "build Versium data into your own products and services", resellers must be registered data brokers. SaaS embedding terms not stated. Licensing rights END when a subscription ends; indefinite licensing extra cost. Retention/caching: NOT STATED.

Effective price per field (derived, package ceiling $0.05/credit → floor $0.02 on 500k): full_demographic (all mortgage/LTV/value/lender fields) = 3 credits = $0.06–$0.15 per matched record (package), $0.06 on the $0.02 annual rate; `financial` category alone = 1 credit = $0.02–$0.05; phone or email = 1 credit each.

MCP (V7): `https://app.versium.com/mcp/reach`, Streamable HTTP, OAuth with dynamic client registration (no API-key header documented); tools: Contact Append (Phone, Address, Email), Demographic Append, Firmographic Append, C2B Append, IP-to-Domain Append, CAB Estimate, B2B List Generation Estimate, Email Validation, Search Documentation. Credit consumption via MCP: NOT STATED (assume the append tools spend credits). Requires active REACH subscription with API access. Read-only/destructive annotations: NOT STATED.

## WORKING NOTES B — BATCHDATA

Sources (retrieved 2026-12-03):
- B1 https://batchdata.io/pricing — VERIFIED.
- B2 https://batchdata.io/faq — VERIFIED.
- B3 https://batchdata.io/mcp-server — VERIFIED (marketing; no URL/transport on page).
- B4 https://help.batchdata.io/en/articles/13563710-oauth-authentication-for-mcp-server-january-2026 — VERIFIED.
- B5 https://help.batchdata.io/en/articles/12859677-batchdata-mcp-server-now-available — VERIFIED (page dated 2026-10-09; release Nov 2025).
- B6 https://batchdata.io/llms.txt — VERIFIED (dataset names).
- B7 https://batchdata.io/quick-lists — VERIFIED.
- B8 https://batchdata.io/pre-foreclosure-data — VERIFIED (prose field names, NOT JSON keys).
- B9 https://batchdata.io/terms-of-service — VERIFIED, "Last Updated: November 6, 2026".
- B10 https://developer.batchdata.com/ (Stoplight data dictionary / API reference) — NOT VERIFIED: page renders client-side; WebFetch got only the title. Exact JSON keys therefore NOT VERIFIED today; the repo's `batchdata-client.ts` key names are repo knowledge, not re-verified.

Price (B1, monthly, "Pay Monthly"; annual prices not shown):
- Property Data: Growth $1,000 / 100,000 records; Professional $2,500 / 300,000; Scale $5,000 / 750,000; Enterprise $10,000 / 3,000,000 (custom terms). ALL tiers include property search, autocomplete, "core data (240+ points), mortgage and open liens (140+ points), pre-foreclosure (20+ points), quick lists (30+)", single + bulk lookup, API access. → effective ceiling $0.01/record (Growth fully used) .. $0.0033 (Enterprise); directive's "$0.02 if only 50k used" is arithmetic, not a vendor price.
- Skip Tracing: Growth $2,000 / up to 100,000 ($0.02); Professional $5,000 / 300,000; Scale $10,000 / 750,000; Enterprise $20,000 / 3,000,000. Includes phones, emails, mailing addresses, "DNC and litigator checks, carrier info".
- Reverse Skip Tracing (per matched record): Growth $3,000 / 100,000 ($0.03); Professional $7,500 / 300,000; Scale $15,000 / 750,000; Enterprise $30,000 / 3,000,000. Includes "DNC/TCPA/deceased flags".
- Buy Box: Growth $1,500 / 7,500 matched ($0.20); Professional $3,500 / 20,000; Scale $7,500 / 50,000; Enterprise $15,000 / 150,000.
- Property add-ons ("Pricing varies by plan tier", monthly): Listing $600; Property Owner Profile $100; Demographics $400; History (Deed) $500; Property Valuation $600; Contact Enrichment $5,000; BatchRank $2,500; Permit Summary $1,250; Comps $1,250; Parcel Boundaries $2,500.
- Enterprise/custom, no price: "MCP Server" (listed as "Self-hosted data infrastructure"), Portfolio Monitoring, Custom Reports, Smart Search API.
- Not on page: pay-as-you-go unit prices, overage, standalone phone-verification/DNC/TCPA prices, annual prices. B2 FAQ: pay-as-you-go "billed per record or per request", skip tracing billed per result.

Data (B2/B6/B7/B8): sources "county records and recorded documents", "380M+ deed and sale records and 190M+ mortgage records". Datasets/projections: `basic, core, contact, valuation, mortgage-liens, deed, permit, foreclosure, quicklist, batchrank` (14 total, 4 unnamed). Quick lists (B7, display names): Owner occupied; Absentee owner (in-state / out-of-state); Owner lives out of state; Mailing address vacant; Corporate or trust owned; Senior owner; Inherited home; Tired landlord; High/low/unknown equity; Free and clear; Bought with cash; Recently sold; Fix and flip; Active/pending listing; Canceled/expired/failed listing; On market / FSBO; Pre-foreclosure; Notice of default; Notice of lis pendens or notice of sale; Active auction; Tax default; Involuntary lien; Vacant property or lot; HOA; Listed below market. ABSENT from B7: REO/bank-owned, probate (only "Inherited home"), bankruptcy, divorce. Pre-foreclosure prose fields (B8): recording/filing/release date, record type, status (NOD, lis pendens, notice of sale), original loan amount, default date, past due amount, unpaid balance, borrower, current lender, trustee name/phone/sale number, auction date/time/location, minimum bid amount, case number, recorder document number, book/page. Phone APIs: Verification, DNC Check, TCPA Check (B6); skip trace "Each phone carries a Do Not Call flag and a TCPA flag" (B2). Async = webhook only, "There is no polling endpoint" (B6). Property Subscription V2 pushes via webhook/Kinesis/Event Hub (B6).

MCP (B4/B5): `https://mcp.batchdata.com`, Streamable HTTP (B5), OAuth browser sign-in primary; Bearer API token in `Authorization` for clients without OAuth. Tools (B5, 9 listed): Property Lookup, Comparable Property Analysis, Property Skip Trace, Full Phone Verification, DNC Status Check, TCPA Status Check, Address Verification, Geocoding, Reverse Geocoding; property search tools added Jan 2026. Tool names exposed by the batchdata MCP connection configured in THIS session (names only, not called): `lookup_property, search_properties_count, search_properties_preview, search_properties_page, comparable_property(_count/_preview/_page), skip_trace_property, reverse_skip_trace, verify_phone, check_dnc_status, check_tcpa_status, verify_address, geocode_address, reverse_geocode_address, investor_buybox_count/preview/page, investor_evaluate_portfolio_by_ids/_by_property, list_property_datasets, list_property_dataset_fields`. BILLING: "Each tool call counts as a standard API request" (B5); each property record "incurs the full per-record rate for all provisioned datasets"; `datasets`/`customProjection` filter output but do NOT reduce charges (B4). Default OAuth token: Core Property Data only; add-on datasets disabled; skip trace/address/phone tools enabled (B4) — i.e. MCP tools CAN SPEND MONEY. Read-only annotations: NOT STATED. B1 lists "MCP Server" under Enterprise & Custom as self-hosted infrastructure — ambiguous vs the hosted endpoint in B4/B5 (ask vendor).

TERMS (B9, last updated 2026-11-06) — material for the product:
- § 2.1 "All Services are intended for Customer's internal business use only".
- § 6.25 "Customer is not authorized to resell, sublicense, or redistribute the Services or any Data" absent a signed Reseller Addendum.
- § 6.20(c) "refresh local caches of any Data no less frequently than every thirty (30) days"; § 6.20(d) delete/suppress on notice.
- § 9.6 on termination delete/return all Data "including any Derivative Products, backups, and cached copies" + officer certification.
- § 6.13(a) "BatchData is not a consumer reporting agency"; § 6.3 FCRA purposes prohibited.
- § 6.12 "BatchData Data does not include, constitute, or evidence consent" for outreach.
- § 32 AI USE: providing Data to "any third-party artificial intelligence, machine learning, generative, retrieval-augmented, agentic" system is prohibited "except with BatchData's prior written approval"; exception only if "hosted entirely within Customer's own controlled infrastructure" and "not operated by or through any third-party AI service provider"; request via "batchdata.com/ai-request"; liquidated damages "the greater of $50,000 per incident or the trailing twelve (12) months of Fees". → Passing BatchData records into a hosted LLM (Anthropic/OpenAI API) or through a hosted MCP client appears to need WRITTEN APPROVAL. FOR COUNSEL; blocker for any agentic use until approved.
- § 5.1(d) no robots/crawlers against the Services.

## WORKING NOTES C — DATAFINITI

Sources (retrieved 2026-12-03):
- D1 https://docs.datafiniti.co/mcp-server — VERIFIED (no date on page).
- D2 https://docs.datafiniti.co/docs/property-data-schema.md — VERIFIED.
- D3 https://docs.datafiniti.co/docs/people-data-schema.md — VERIFIED.
- D4 https://docs.datafiniti.co/docs/how-credits-work-api.md — VERIFIED.
- D5 https://datafiniti.co/pricing/ and https://www.datafiniti.co/pricing — NOT VERIFIED (HTTP 404). Only a third-party aggregator (us.fitgap.com) lists property plans 1K=$119, 10K=$349, 100K=$899, 1M=$3,999/month — THIRD-PARTY, NOT VERIFIED; do not seed.
- Datafiniti terms/licensing page — NOT VERIFIED (not in docs index).

MCP (D1): `https://api.datafiniti.co/v4/mcp`, Streamable HTTP, `Authorization: Bearer` (same token as REST). Tools: `df_count` (free), `df_get_schema` (free), `df_download_status` (free), `df_search` (≤50 records, charged like REST /search), `df_pagination` (charged), `df_start_download` (charged when job runs), `df_get_record` (1 credit/record). `data_type` ∈ `properties, people, products, businesses`. "MCP and REST return the same data and enforce the same permissions and credit rules." No write tools. Directive claim "df_get_schema and df_count are credit-free" → VERIFIED.

Credits (D4): search charged up to `num_records`, only for records found; "If 0 records are found, no credits will be charged". `GET /v4/account` free. Enrichment charged on submission ("you may be overcharged"). Overage = credits over allotment; downloads blocked until paid. Credits refresh monthly..annually per plan. No unit prices on docs.

Property fields (D2, exact keys): transactions[] {`documentType, documentNumber, saleDate, price, lenderName, loanAmount, loanType, mortgageTerm, interestType, buyerFirstName/LastName, sellerFirstName/LastName, ownerType, transactionID, type`}; `involuntaryLienJudgement` {lien, judgement, firstDateSeen, lastDateSeen}, `mostRecentInvoluntaryLien`, `mostRecentInvoluntaryJudgement`; `absenteeOwner` {absent,...}, `mostRecentAbsenteeOwner`; `ownerOccupied`, `ownerOccupiedStatus`; `vacancy` {vacant,...}, `mostRecentVacancy`; `people[]` {`equity, equityPercent, email, phone, landline, firstName, lastName`}; `owners[]`, `mostRecentOwnerFirstName/LastName/TransactionDate`, `currentOwnerType`, `trustDescription`; `estimatedPrices[]` {amountMin, amountMax, ...}, `mostRecentEstimatedPriceAmount/Date`; `mostRecentSoldPriceAmount/Date`, `prices[]`; `mostRecentRentalPriceAmount`; `permits`, `permitDetails` {amount, completionDate, date, description, number, status, type}; `propertyTaxes`, `assessedValues`, `parcelNumbers`, `taxExemptions`; MLS/broker fields. NO foreclosure / pre-foreclosure / NOD / auction / bankruptcy / probate / divorce / tax-lien / HOA-lien typed field (lien kind not labelled).

People fields (D3): `phoneNumbers[]` {number, carrier, `type` ("Land line or mobile phone"), tested, reachableStatus}, `emails, primaryEmail, personalEmails, professionalEmails`, `propertiesOwnedHistory`, `jobTitle, businessName,...`, `birthDate/birthYear`, `tcpa` (boolean, TCPA litigator list). NO DNC field. No income field.

## WORKING NOTES D — RENTCAST

Sources (retrieved 2026-12-03): R1 https://developers.rentcast.io/reference/billing-and-pricing — VERIFIED; R2 https://www.rentcast.io/api — VERIFIED; R3 https://developers.rentcast.io/reference/ai-tools — VERIFIED; R4 https://developers.rentcast.io/reference/property-data-schema.md — VERIFIED; R5 https://www.rentcast.io/terms-api — VERIFIED (no last-updated date; footer "© 2020-2026"); R6 https://developers.rentcast.io/llms.txt — VERIFIED (rate limit 20 req/s).

Price (R2): Developer $0 / 50 requests / overage $0.20; Foundation $74 / 1,000 / $0.06; Growth $199 / 5,000 / $0.03; Scale $449 / 25,000 / $0.015; Enterprise custom. Billing (R1): only a "200 status code and a response body" is billed; errors not billed; unused requests do not carry over; no hard caps (email alerts at 85%/100%). Effective included-request price: $0.074 (Foundation), $0.0398 (Growth), $0.01796 (Scale).
Endpoints (R6): property records (`/properties`, random, by id), value estimate (AVM + comparables), rent estimate long-term (+ comparables), sale listings, rental listings, market statistics (zip). One AVM call = 1 request and returns comparables.
Property record fields (R4): `lastSaleDate, lastSalePrice, hoa.fee, taxAssessments[YYYY].{value,land,improvements}, propertyTaxes[YYYY].total, history[date].{event,date,price}, owner.{names,type,mailingAddress}, ownerOccupied` (Boolean) + attributes. NO mortgage, lien, foreclosure, equity, vacancy, absentee field (absentee derivable from owner.mailingAddress vs property — derivation, not a field).
MCP (R3): `https://developers.rentcast.io/mcp`, HTTP transport (examples use `--transport http`), auth `X-Api-Key` header. Without key = docs/endpoint discovery; WITH key "can execute live API requests" and "All successful API requests made through our MCP server will be counted for billing purposes." Tool names not listed on page; tool names exposed by the rentcast_mcp connection configured in this session (names only, not called): `search, fetch, list-endpoints, search-endpoints, get-endpoint, execute-request`. → Directive §4.3 "documentation MCP; don't assume it executes paid queries" is CONTRADICTED: it can, and they bill.
Terms (R5): Sec 1(iv) may "sublicense, disclose, display, resell and distribute the API Data to third parties"; 1(vi) "incorporate and store the API Data within your systems"; 1(v) use "in connection with artificial intelligence and machine learning applications, tools, assistants and agents" incl. training; 3.4 no attribution required; Sec 7 may "retain and continue to use API Data lawfully obtained prior to termination"; 2(ii) must not violate "applicable consumer reporting laws". → Most permissive of the four for SaaS + AI.

## WORKING NOTES E — VOICE CLONE CONSENT (D-ID, ElevenLabs)

D-ID (retrieved 2026-12-03):
- E1 https://docs.d-id.com/reference/clonevoice (and `.md` variant downloaded with curl) — VERIFIED. `POST https://api.d-id.com/tts/voices` (operation CloneVoice), multipart: `name` (req), `language` (req), `file` (audio/video), `source_url`. Auth Basic or Bearer. 201 → `voiceId`. NO consent parameter / consent file in the schema: consent is SPOKEN. Page: "The voice recording must contain the pronounced consent at the beginning of the recording." Minimum 30 s, recommended 5 min; "Voice Cloning feature is available on selected plans only".
- D-ID English consent phrase (the page's table row `english`, quoted in two parts, concatenate with ", and " exactly as shown): part 1 "I hereby confirm that the voice recorded is mine, or that I have all the necessary rights to submit the voice recording" + part 2 "and I agree to the provisions in D-ID's Terms of Use for my user submission". (Full row: part1 + ", " + part2; no terminal period on the page.) STATIC text (not dynamically generated), one phrase per language; 18 languages: english, spanish, portuguese, french, indonesian, german, italian, turkish, polish, dutch, romanian, swedish, malay, filipino, czech, danish, slovak, croatian. Speaker must say ONLY the phrase in the recording's language then keep speaking in that language. The product may display this phrase because D-ID publishes it — it must be pulled per language from D-ID's table, never paraphrased.
- Note the phrase lets the uploader assert "all the necessary rights" (i.e. D-ID permits a non-owner submitter with rights). Platform policy may be stricter.
- E2 D-ID MCP https://docs.d-id.com/docs/mcp — VERIFIED: URL `https://docs.d-id.com/mcp`, a "remote MCP server" on the DOCS host; capabilities "direct API access, documentation search, real-time account data, and code generation assistance"; auth passed as headers/query params; transport, tool list, credit spend NOT STATED. Treat as docs/dev MCP; REST stays authoritative.
- D-ID help center consent article — NOT VERIFIED (search found help.d-id.com clone articles that do not mention consent; Studio cloning "Pro plans and above").

ElevenLabs (retrieved 2026-12-03; `.md` pages downloaded with curl):
- E3 PVC API quickstart https://elevenlabs.io/docs/eleven-api/guides/how-to/voices/professional-voice-cloning — VERIFIED: "Before training can begin, a verification step is required to ensure you have permission to use the voice." Flow: create PVC → add samples → (optional speaker separation) → GET captcha → owner reads it aloud → POST recording → train. "The image contains several lines of text that the voice owner will need to read out loud and record." Manual verification fallback (`voices.pvc.verification.request`, files) "only ... if the previous verification steps have failed or are not possible, for instance if the voice owner is visually impaired."
- E4 Endpoints (API reference, VERIFIED): `GET https://api.elevenlabs.io/v1/voices/pvc/{voice_id}/captcha` (returns base64 image of the challenge); `POST https://api.elevenlabs.io/v1/voices/pvc/{voice_id}/captcha` multipart `recording` (file, required); "Request PVC manual verification" `/v1/voices/pvc/{voice_id}/verification` (index entry; method not re-read); also Create/Update/Train PVC, samples, speaker separation; IVC `POST /v1/voices/add` ("Create IVC voice": `files` required, `remove_background_noise` optional) — the IVC API page has NO consent parameter. Regional servers: api.us / api.eu.residency / api.in.residency / api.sg.residency.
- The PVC CAPTCHA text is GENERATED BY ELEVENLABS per voice as an IMAGE → the product must render ElevenLabs' image and must never invent a universal script. Time window for reading: NOT STATED in the pages read (the "time window" in the brief is NOT VERIFIED). Failure → wait 24 hours or support reset (E5).
- E5 PVC product guide https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning — VERIFIED: "For now, we only allow you to clone your own voice." FAQ: "Even with their consent, you cannot clone someone else's voice." Sharing: owner creates+verifies PVC on own account, then shares "privately using a sharing link". "Read each verification line only once". Unverified PVC deletable 24 h after the last attempt. Fine-tune 3–6 h typical.
- E6 IVC guide https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning — VERIFIED: UI step "confirm that you have the right and consent to clone the voice" (a checkbox attestation, not a spoken check). No IVC voice captcha documented on pages read.
- E7 Sharing https://elevenlabs.io/docs/help-center/product/voices/my-voices/how-do-i-share-a-voice — VERIFIED: My Voices → Share Voice → add workspace users/groups, or "Anyone with the link" toggle for external users; IVC and Voice Design voices "can only be shared within your workspace". API use of a shared voice: NOT STATED.
- E8 Prohibited Use Policy https://elevenlabs.io/use-policy — VERIFIED, last updated 09 October 2026: no cloning "without their explicit and informed consent or other valid authorization"; "Impersonating political candidates or elected officials without authorization"; no "automated calling or messaging that is unlawful or made without the consent required by applicable law"; "You must clearly disclose when people are interacting with AI". The phrase "no-go voices" does NOT appear in the policy (the brief's term is NOT VERIFIED there).
- E9 ElevenLabs MCP https://elevenlabs.io/docs/eleven-api/resources/mcp-server — VERIFIED: `https://api.elevenlabs.io/v1/mcp`, OAuth (choose workspace, approve permissions; CIMD supported), creative + agent tools; "Generating spends credits in the same way as generating in the ElevenLabs app"; "To build ElevenLabs into your own application, use the API and SDKs instead." Claude-directory connector is a restricted version.

## WORKING NOTES F — MCP REGISTRY + OTHER PROVIDERS' MCP (retrieved 2026-12-03)

Official MCP Registry https://registry.modelcontextprotocol.io/ (title "Official MCP Registry"; public read API `GET /v0/servers?search=`) — VERIFIED. Entries whose namespace is the vendor's own domain/org (registry namespaces are reverse-DNS or io.github.<org>; that the registry verifies namespace ownership is FROM TRAINING MEMORY, NOT VERIFIED today):
- `com.versium/REACH` → streamable-http `https://app.versium.com/mcp/reach`
- `io.github.batchdataco/batchdata-mcp-server` v1.0.0 → `https://mcp.batchdata.com`
- `co.datafiniti/mcp` v0.1.0 → `https://api.datafiniti.co/v4/mcp`
- `io.rentcast/api` v1.0.0 → `https://developers.rentcast.io/mcp`
- `ai.exa/exa` (v3.4.1 latest seen) → `https://mcp.exa.ai/mcp`
- `com.apify/apify-mcp-server` (v0.10.x) → `https://mcp.apify.com/`
- `com.stripe/mcp` v0.2.4 → `https://mcp.stripe.com`
- `io.elevenlabs/mcp` → `https://api.us.elevenlabs.io/v1/mcp` (docs page gives `https://api.elevenlabs.io/v1/mcp`)
- `com.heygen/hyperframes` → `https://mcp.heygen.com/mcp/hyperframes/` (HeyGen "hyperframes" product; NOT the avatar-video API — scope NOT VERIFIED)
- `com.zyte/mcp` → `https://mcp.zyte.com/v1/mcp`; `io.github.ZenRows/zenrows-mcp` → `https://mcp.zenrows.com/mcp` (+ npm `@zenrows/mcp`)
- COMMUNITY — NOT OFFICIAL (third-party gateways re-exposing vendor APIs with YOUR key): `io.github.pipeworx-io/*` (batchdata, datafiniti, rentcast, peopledatalabs, sendgrid, twilio, zyte, dropbox), `io.usefulapi/*` (peopledatalabs, twilio, heygen, dropbox), `co.thisdot.docusign-navigator`, `io.github.magurelabs/docusign`, many sendgrid/twilio/stripe/quickbooks/lob packages, `io.github.simlir/simlir-mcp-server` ("simlir", not verified as Simli). No registry entry found for D-ID, Lob (official), People Data Labs (official), SendGrid (official), Twilio (official), Remotion, Xara, Zoom (official, search noise), QuickBooks (official).

Vendor pages:
- Twilio https://www.twilio.com/docs/ai/mcp (dateModified 2026-11-18; via Twilio docs MCP search) — VERIFIED: hosted `https://mcp.twilio.com/docs`, no auth, Public Beta, "This server is read-only ... does not connect to a Twilio account or execute any API calls"; tools `twilio__search`, `twilio__retrieve`; planned: "Execute-ready, OAuth-authenticated MCP tools". Twilio also documents Agent Connect (TAC) SDK, ConversationRelay, and Ola on the "Agent-to-Human (A2H)" protocol (https://www.twilio.com/docs/ai) — non-MCP agent alternatives.
- Stripe https://docs.stripe.com/mcp — VERIFIED: `https://mcp.stripe.com`, HTTP; OAuth (refresh tokens expire after 14 days) or agent API key as Bearer; from 2027-01-11 full-access secret keys / non-agent restricted keys refused; tools incl. `stripe_api_read`, `stripe_api_write` (any POST/PATCH/PUT/DELETE), Treasury `send_money`/`transfer_money` ("Human confirmation"); refunds "Human confirmation"; connected accounts via `Stripe-Account` header with agent key. → MCP tools CAN MOVE MONEY.
- DocuSign https://www.docusign.com/blog/developers/docusign-mcp-server-general-availability — VERIFIED (no post date on page): GA; prod `https://mcp.docusign.com/mcp`, demo `https://mcp-d.docusign.com/mcp`; OAuth (Integration Key) + JWT Grant; tools: prepare/send envelopes, track status, search envelopes, workflows. Audit/certificate tools: NOT MENTIONED.
- Zoom https://developers.zoom.us/docs/mcp/servers/connect-to-zoom-mcp-servers/ — VERIFIED: official remote MCP servers per product (Meetings, Chat, Whiteboard...); OAuth 2.0 + PKCE via manual Zoom app registration, "explicitly excludes" DCR and CIMD; URLs on product pages (not read: PARTIAL).
- QuickBooks — PARTIAL/NOT VERIFIED on intuit.com: search shows Intuit GitHub `intuit/quickbooks-online-mcp-server` (stdio, early preview Oct 2025) and a hosted `https://ai-inc.quickbooks.intuit.com/v1/mcp` (third-party blogs). This session also has an Intuit QuickBooks plugin connector with write tools (create invoices, bill pay, payroll) — names only, not called.
- Lob — NO official MCP found (Zapier, Boomi, Composio, Truto, pipedream, community `optimize-overseas/lob-mcp`): COMMUNITY/THIRD-PARTY — NOT OFFICIAL. Lob REST `https://api.lob.com/v1`, Basic auth with API key as username (third-party listing; NOT VERIFIED on lob.com).
- PDL — community only (phxdev1/peopledatalabs-mcp, pipedream, pipeworx, usefulapi): NOT OFFICIAL.

MCP PROTOCOL (https://modelcontextprotocol.io/specification/latest and /2026-07-28/* `.md`, VERIFIED):
- Latest revision **2026-07-28** (schema `schema/2026-07-28/schema.ts`); previous 2025-11-25.
- 2026-07-28 major changes (changelog): protocol is STATELESS — `initialize` handshake removed, protocol version + client capabilities ride in `_meta` on every request; `Mcp-Session-Id` removed; new required `server/discover`; `subscriptions/listen` replaces GET stream; SSE resumability removed; tasks moved to an official extension `io.modelcontextprotocol/tasks`; Multi Round-Trip Requests (results carry `resultType` `complete`|`input_required`) replace server-initiated requests incl. elicitation/sampling; required `Mcp-Method`/`Mcp-Name` headers; `x-mcp-header` tool-parameter headers; `ttlMs`/`cacheScope` on list results; deterministic tool order SHOULD.
- Transports: stdio and Streamable HTTP (response = JSON object or request-scoped SSE stream). Standalone SSE transport not in current spec.
- Authorization: MCP server = OAuth 2.1 resource server; RFC 9728 Protected Resource Metadata; clients/AS SHOULD support OAuth Client ID Metadata Documents; DCR MAY; RFC 9207 `iss` validation; credentials bound to issuer.
- Tools: `inputSchema`, optional `outputSchema` + `structuredContent`, optional `annotations`; "clients MUST consider tool annotations to be untrusted unless they come from trusted servers". (Annotation names readOnlyHint/destructiveHint/idempotentHint/openWorldHint: FROM TRAINING MEMORY — not re-read in the 2026-07-28 text this pass.)
- Elicitation is a client feature ("Server requests for additional information from users"); extensions: Tasks, Skills over MCP, MCP Apps.
- Security principle: "Hosts must obtain explicit user consent before invoking any tool".

## WORKING NOTES G — OTHER PROVIDERS (one row each; retrieved 2026-12-03)

| Provider | Pricing unit (source, status) | Licensing / terms note | Connection options |
|---|---|---|---|
| People Data Labs | Free ≤100 credits/mo (contact data obfuscated); Pro "Starting at $98/mo" from 350 credits/mo; Enterprise custom (https://www.peopledatalabs.com/pricing/person, VERIFIED). Enrichment: 1 credit = 1 match, 404 no-match not charged; Identify charges every request (PDL docs via search snippets — PARTIAL) | Terms/Acceptable Data Use linked, not read (NOT VERIFIED); data licensing (flat file) Enterprise-only | REST. MCP: COMMUNITY — NOT OFFICIAL only (phxdev1, pipeworx, usefulapi, pipedream) |
| Exa | /search $4 (lite/instant) or $7 (auto/fast) per 1k requests ≤10 results; contents $1/1k pages; answer $5/1k; agent $0.012–$1.00/request; Starter $10/mo free credits (https://exa.ai/pricing, VERIFIED) | Storage/redistribution terms NOT on pricing page (NOT VERIFIED); ZDR on Growth plan | Official MCP `https://mcp.exa.ai/mcp` (pricing page + registry `ai.exa/exa`, VERIFIED); REST |
| Apify | Free $0 ($5 usage), Starter $19, Scale $199, Business $999/mo; CU $0.20→$0.13; residential proxy $8→$7/GB (https://apify.com/pricing, VERIFIED) | Every plan includes "the MCP server". Actor existence ≠ source authorization. Terms re login-gated scraping NOT VERIFIED | Official MCP `https://mcp.apify.com/` (registry `com.apify/apify-mcp-server`, VERIFIED); REST; webhooks (FROM TRAINING MEMORY) |
| Zyte / ZenRows | Prices NOT VERIFIED (not fetched) | Their terms on login-gated content NOT VERIFIED. Regardless: Facebook robots.txt "Collection of data on Facebook through automated means is prohibited unless you have express written permission" + `User-agent: * Disallow: /` (https://www.facebook.com/robots.txt, VERIFIED); Meta Terms §3.2 "You may not access or collect data from our Products using automated means (without our prior permission)", effective Jan 1, 2025 (https://www.facebook.com/terms.php, VERIFIED); Nextdoor robots.txt `User-agent: * Disallow: /` except `/link_preview_image/`, `/for_sale_and_free/`; GPTBot blocked (https://nextdoor.com/robots.txt, VERIFIED); Nextdoor Member Agreement — NOT VERIFIED (HTTP 503) | Zyte official MCP `https://mcp.zyte.com/v1/mcp` (registry `com.zyte/mcp`); ZenRows `https://mcp.zenrows.com/mcp` (registry `io.github.ZenRows/zenrows-mcp`) — registry-VERIFIED, vendor pages not read |
| Twilio | SMS long code/toll-free/short code $0.0083 per segment out/in; MMS $0.022 out; carrier fees e.g. AT&T $0.0035, T-Mobile $0.0045, Verizon $0.005 (https://www.twilio.com/en-us/sms/pricing/us, VERIFIED). 10DLC registration fees: not on page (PARTIAL). Lookup: formatting free; Line Type Intelligence $0.008; CNAM $0.01; Identity Match $0.10; Reassigned Number $0.02→$0.0015; Line Status $0.007→$0.00385 (https://www.twilio.com/en-us/user-authentication-identity/pricing/lookup, VERIFIED). Voice per-minute: NOT VERIFIED | A2P 10DLC consent evidence (Twilio docs errors 30924/30927, A2P campaign page dateModified 2026-12-01, VERIFIED via Twilio docs MCP): `message_flow` (40–2049 chars, every opt-in path, privacy policy + terms links), `opt_in_message`, `help_message`, `opt_out_message` (20–320 chars); consent language must include brand name, message type, frequency, "Message and data rates may apply", "Reply STOP to unsubscribe", "Reply HELP for help"; opt-in unchecked by default (30925); marketing and informational consent separate (30913); consent cannot be required for service (30923); privacy policy must state mobile numbers not shared with third parties | Official MCP `https://mcp.twilio.com/docs` = DOCS ONLY, read-only, no account (VERIFIED). REST + webhooks (status callbacks) for all operations |
| SendGrid | NOT VERIFIED (pricing URL redirect loop sendgrid.com ↔ twilio.com) | — | REST + Event Webhook; no official MCP in registry (community only); indexed by Twilio docs MCP |
| Lob | Developer $0/mo, Startup from $260/mo, Growth from $550/mo; postcards from $0.905 / $0.645 / $0.615; letters from $0.828 / $0.658 / $0.628; US address verification $0.05 / $0.025 / $0.009 per extra lookup; webhooks 1 / 3 / 5 / 10+ (https://www.lob.com/pricing/print-mail, VERIFIED) | Terms not read | REST `https://api.lob.com/v1` + webhooks; official MCP NOT FOUND (third-party only) |
| Stripe | not fetched | — | Official MCP `https://mcp.stripe.com` (VERIFIED, see notes F) — write + money-moving tools |
| DocuSign | not fetched | Initials-level audit/certificate evidence via MCP: NOT MENTIONED; use REST envelope audit events / Certificate of Completion (FROM TRAINING MEMORY, NOT VERIFIED) | Official MCP prod `https://mcp.docusign.com/mcp` (VERIFIED); REST + Connect webhooks |
| Zoom | not fetched | — | Official remote MCP per product, OAuth+PKCE, manual app registration, no DCR/CIMD (VERIFIED) |
| QuickBooks | not fetched | — | Intuit OSS stdio server + hosted `ai-inc.quickbooks.intuit.com/v1/mcp` (PARTIAL, third-party sources) |
| D-ID | API pricing page renders client-side — NOT VERIFIED; voice cloning "selected plans only" (clonevoice page) | Spoken consent phrase (notes E) | REST `https://api.d-id.com`; docs MCP `https://docs.d-id.com/mcp` |
| ElevenLabs | not fetched (NOT VERIFIED) | Use policy + PVC own-voice-only (notes E) | Official MCP `https://api.elevenlabs.io/v1/mcp` (OAuth; spends credits); REST/SDK for app integration (vendor says so) |
| HeyGen / Simli | NOT VERIFIED | — | HeyGen registry entry is "hyperframes" product only; Simli: no official entry found |
| Remotion | Free for "individuals and companies up to three people"; Company: Automators $0.01/render, $100/mo minimum; Creators $25/seat/mo; Enterprise from $500/mo (https://www.remotion.dev/license, VERIFIED). Lambda pricing: not on page | A company of >3 people needs a Company License | Library/SDK + Lambda; no official MCP found |
| Xara | Custom pricing, quote via call; docs provided at onboarding; custom sandbox (https://www.xaraxone.com/xara-api/, VERIFIED). `xcapi.js`, `prod-mw.xara.com/2/export/`, `xc-api-key` from the owner's 30 Oct 2025 PDF: NOT on any public page found (NOT VERIFIED publicly) | Partner/embedding terms NOT public | SDK (embedded JS editor) + server export REST; not MCP |

---

# NUMBERED SECTIONS (built from Working Notes A–G above)

## What I could and could not reach (2026-12-03)

| URL | Status | Note |
|---|---|---|
| api-documentation.versium.com/reference/full-demographic-insights | REACHED | field list only |
| versium.com/pricing/ | REACHED | 7 credit tiers (directive lists 5) |
| reach-help.versium.com/docs/match-value-conversion-table | REACHED | updated 2026-09-02 |
| api-documentation.versium.com (demographic, contact, samples, FAQ, llms.txt) | REACHED | |
| reach-help.versium.com/docs/mcp-overview | REACHED | updated 2026-07-02 |
| Versium REACH terms of service | NOT REACHED | not found |
| batchdata.io/pricing, /faq, /mcp-server, /quick-lists, /pre-foreclosure-data, /llms.txt, /terms-of-service | REACHED | ToS updated 2026-11-06 |
| help.batchdata.io MCP articles 12859677, 13563710 | REACHED | |
| developer.batchdata.com (data dictionary) | NOT REACHED | client-rendered Stoplight; exact JSON keys unverified |
| docs.datafiniti.co mcp-server, property/people schema, credits | REACHED | |
| datafiniti.co/pricing | NOT REACHED | 404; only third-party prices |
| developers.rentcast.io billing, ai-tools, schema, llms.txt; rentcast.io/api; rentcast.io/terms-api | REACHED | |
| peopledatalabs.com/pricing/person | REACHED | PDL docs credit page 404 (search snippets only) |
| docs.d-id.com/reference/clonevoice, /docs/mcp | REACHED | |
| d-id.com/pricing/api | NOT REACHED | client-rendered |
| elevenlabs.io docs (PVC, IVC, captcha API, MCP, sharing), elevenlabs.io/use-policy | REACHED | |
| docs.fcc.gov FCC-24-17A1.pdf | REACHED | text via pdftotext |
| ecfr.gov §64.1200 | NOT REACHED | redirected to unblock.federalregister.gov; used law.cornell.edu mirror (PARTIAL) |
| public-inspection.federalregister.gov 2026-20143 (FTC ANPRM) | REACHED | |
| ftc.gov impersonation rule page | NOT REACHED | 404 |
| leg.state.fl.us §501.059, §501.616, §501.171 | REACHED | Florida Statutes (2026) |
| consumerfinance.gov 12 CFR 1024.14 | REACHED | |
| ftc.gov CAN-SPAM guide | REACHED | |
| api.ctia.org Messaging Principles (May 2023) PDF | REACHED | latest edition found is May 2023 |
| cppa.ca.gov CCPA regulations eff. 2026-01-01 PDF | REACHED | |
| Tennessee ELVIS Act statute text | NOT REACHED | secondary summaries only |
| modelcontextprotocol.io spec 2026-07-28; registry.modelcontextprotocol.io | REACHED | |
| twilio.com docs (MCP, A2P) via Twilio docs MCP; SMS + Lookup pricing | REACHED | |
| sendgrid pricing | NOT REACHED | redirect loop |
| docs.stripe.com/mcp; docusign GA blog; developers.zoom.us MCP connect page | REACHED | |
| Intuit QuickBooks MCP vendor page; lob.com MCP | NOT REACHED | third-party sources only |
| exa.ai/pricing; apify.com/pricing; lob.com/pricing/print-mail; remotion.dev/license; xaraxone.com/xara-api | REACHED | |
| facebook.com/robots.txt, facebook.com/terms.php, nextdoor.com/robots.txt | REACHED | |
| Nextdoor Member Agreement | NOT REACHED | HTTP 503 |
| Meta Ads MCP page; Zyte/ZenRows/HeyGen/Simli/ElevenLabs/D-ID pricing | NOT FETCHED | time; marked NOT VERIFIED |

## §1 FIELD MATRIX (seed for the code catalog — conservative)

Legend: V = VERIFIED documented field name; P = PARTIAL (product/dataset/quick-list name or prose, exact JSON key not verified); ND = NOT DOCUMENTED in pages read; — = not this provider's domain / not checked. Price unit after the slash.
Units: Versium = match credits ($0.05→$0.02 per credit by package; $0.02 annual); `fin` = Demographic `financial` category 1 credit; `FDI` = `full_demographic` 3 credits; `ct` = Contact Append 1 credit. BatchData = property record on a monthly plan ($1,000/100k → $10,000/3M; add-ons extra monthly) or skip-trace result ($2,000/100k →). Datafiniti = credit per record returned (price NOT VERIFIED). RentCast = 1 successful request ($0.015–$0.20 by plan). PDL = credit per match (Pro from $98/mo / 350 credits).

| Capability field | Versium | BatchData | Datafiniti | RentCast | PDL |
|---|---|---|---|---|---|
| Mortgage amount | V `Mortgage Purchase Amount`, `2nd Most Recent Mortgage Amount`, `Refinance Amount` / fin; `Mortgage Most Recent Amount Range` / FDI | P dataset `mortgage-liens` ("mortgage and open liens (140+ points)") / record | V `transactions[].loanAmount` / credit | ND | — |
| Mortgage date | V `Mortgage Purchase Date`, `2nd Most Recent Mortgage Date`, `Refinance Date` / fin | P `mortgage-liens` / record | P `transactions[].saleDate` (per transaction; no separate loan date key) / credit | ND | — |
| Lender name | V `Mortgage Purchase Lender`, `Mortgage Most Recent Lender Name`, `Refinance Lender Name` / FDI only | P `mortgage-liens`; pre-foreclosure prose "current lender" / record | V `transactions[].lenderName` / credit | ND | — |
| Rate type / loan type | V `Mortgage Purchase Loan Type`, `Refinance Loan Type` / fin; `Mortgage Purchase Interest Rate Type`, `Mortgage Most Recent Interest Rate`, `Refinance Rate Type` / FDI | P `mortgage-liens` / record | V `transactions[].loanType`, `interestType`, `mortgageTerm` / credit | ND | — |
| LTV | V `Loan to Value` / fin | ND (no LTV named; equity flags only) | ND | ND | — |
| Equity estimate | ND | P quick lists "High equity, low equity or unknown equity" / record | V `people[].equity`, `people[].equityPercent` / credit | ND | — |
| Home value | V `Home Market Value`, `Home Value` / fin (method not documented; not an AVM with comps) | P add-on "Property Valuation" $600/mo + record | V `estimatedPrices[]`, `mostRecentEstimatedPriceAmount` / credit | V AVM value estimate (+comparables) / request | — |
| Deed / transfer date | ND (`Home Purchase Date` closest; `Home Sales Transaction` undefined on page) | P dataset `deed`; add-on "History (Deed)" $500/mo | V `transactions[].saleDate`, `documentType`, `documentNumber` / credit | V `lastSaleDate`, `history[date].event/date/price` / request | — |
| Owner occupancy | P `Home Own or Rent` (own-vs-rent, not owner-occupied) / fin | P quick list "Owner occupied" / record | V `ownerOccupied`, `ownerOccupiedStatus` / credit | V `ownerOccupied` (Boolean) / request | — |
| Length of residence | V `Length of Residence` / fin | ND | ND | ND | — |
| Pre-foreclosure / NOD / lis pendens / auction | ND | P dataset `foreclosure` (20+ points, included in all tiers); quick lists "Pre-foreclosure", "Notice of default", "Notice of lis pendens or notice of sale", "Active auction"; prose fields recording date, default date, past due amount, unpaid balance, auction date/time/location, minimum bid / record | ND | ND | — |
| REO / bank-owned | ND | ND (not in quick list page) | ND | ND | — |
| Tax lien / tax default | ND | P quick list "Tax default"; "Involuntary lien" / record | P `involuntaryLienJudgement.lien` (kind unlabeled) / credit | ND | — |
| HOA lien | ND | ND (only "Part of an HOA" flag) | ND | ND (`hoa.fee` only) | — |
| Judgment lien | ND | P "Involuntary lien" | P `involuntaryLienJudgement.judgement`, `mostRecentInvoluntaryJudgement` | ND | — |
| Mechanic's lien | ND | P (BatchData mortgage page prose per search snippet; not opened) | ND (kind unlabeled) | ND | — |
| Bankruptcy | ND | ND | ND | ND | — |
| Probate | ND | P quick list "Inherited home" only (not probate filings) | ND | ND | — |
| Divorce | ND | ND | ND | ND | — |
| Vacancy | ND | P quick list "Vacant property or vacant lot", "Mailing address vacant" | V `vacancy.vacant`, `mostRecentVacancy` | ND | — |
| Absentee owner | ND | P quick lists "Absentee owner" (in/out of state) | V `absenteeOwner.absent`, `mostRecentAbsenteeOwner` | P derivable from `owner.mailingAddress` vs property (derivation, not a field) | — |
| Owner name / mailing | V Contact `address` output; `First Name, Last Name` | P core/owner | V `owners[]`, `mostRecentOwnerFirstName/LastName` | V `owner.names`, `owner.type`, `owner.mailingAddress` / request | — |
| AVM | ND (value field only) | P "Property Valuation" add-on $600/mo | P `estimatedPrices[]` (amountMin/Max) | V value estimate + comps / request | — |
| Rent estimate | ND | ND | P `mostRecentRentalPriceAmount` (listing-derived) | V rent estimate long-term (+comps) / request | — |
| Market stats | P `Census Median Home Value`, `Census Median Household Income` (census, FDI) | ND | ND | V market statistics (zip) / request | — |
| Comps | ND | P add-on "Comps" $1,250/mo; MCP Comparable Property tools | P (docs "Find property comps from transaction data" page, not read) | V comparables returned with AVM / request | — |
| Permits | ND | P dataset `permit`; add-on "Permit Summary" $1,250/mo | V `permitDetails[]` {amount, completionDate, date, description, number, status, type} | ND | — |
| Business / POI | P Firmographic Append (3 credits; fields not read) | ND | V data_type `businesses` (schema exists; fields not read) | ND | P company enrichment (not read) |
| Person contact append (phone/email) | V `Phone`, `Mobile Phone`, `Email Address`, `Alt Phone 1..5`, `Alt Email 1..5` / ct (1 credit each) | P skip trace "phones, emails, mailing addresses" / skip-trace result ($0.02 at Growth full use) | V `phoneNumbers[]`, `emails`, `primaryEmail` / credit | ND | P (Pro includes contact data; field names not read) / credit per match |
| Identity / email-to-person | P Contact Append accepts `email` input; C2B; B2B2C crosswalk | P reverse skip trace $3,000/100k matched | P people search by email (filters exist; not read) | ND | P Person Enrichment / Identify (Identify charges per request — PARTIAL) |
| Phone line type | V `Line Type`, `Alt Line Type 1..5` (doc: "up to a 10% inaccuracy") / ct | P "carrier info", Phone Verification API / skip trace | V `phoneNumbers[].type` ("Land line or mobile phone") | ND | — |
| DNC flag | ND | P skip trace "Each phone carries a Do Not Call flag and a TCPA flag"; DNC Check API; MCP DNC Status Check | ND (`tcpa` = TCPA litigator list, NOT DNC) | ND | ND |
| TCPA litigator | ND | P TCPA flag / TCPA Check API | V `tcpa` (boolean, litigator list) | ND | — |
| Email validation | V Email Validation API 0.5 credit (result) | ND | ND | ND | — |
| Phone validation (non-provider-data) | — | — | — | — | Twilio Lookup Line Type $0.008, Line Status $0.007→$0.00385 (VERIFIED) |

Rule for the catalog: seed only V cells as `documented`; P cells as `claimed_unverified` (must pass a sample test before routing); ND as `absent`.

## §2 PRICE TABLE (effective/retrieved 2026-12-03)

| Provider | Item | Price | Source | Status |
|---|---|---|---|---|
| Versium | Prepaid credits 5k/10k/25k/60k/100k/200k/500k | $250/$450/$1,000/$2,000/$3,000/$5,000/$10,000 ($0.05→$0.02/credit); never expire | versium.com/pricing/ | VERIFIED |
| Versium | Annual | $5,000/yr for 250,000 credits ($0.02); high volume "as low as $0.005"; overage monthly at plan rate | versium.com/pricing/ | VERIFIED |
| Versium | Reseller / distributor / indefinite license | custom ("contact sales"); resellers must be registered data brokers | versium.com/pricing/ | VERIFIED |
| Versium | Credits per output | Contact phone 1, email 1, multi-email 1/email; Demographic category 1 (cap 2/record); Full Demographic Insights 3; Online Audience 1; Firmographic/C2B 3; Email validation 0.5 | reach-help…/match-value-conversion-table (2026-09-02) | VERIFIED |
| BatchData | Property Data Growth/Professional/Scale/Enterprise | $1,000/100k; $2,500/300k; $5,000/750k; $10,000/3M per month | batchdata.io/pricing | VERIFIED |
| BatchData | Skip Tracing | $2,000/100k; $5,000/300k; $10,000/750k; $20,000/3M per month | batchdata.io/pricing | VERIFIED |
| BatchData | Reverse Skip Tracing | $3,000/100k; $7,500/300k; $15,000/750k; $30,000/3M matched per month | batchdata.io/pricing | VERIFIED |
| BatchData | Buy Box | $1,500/7.5k; $3,500/20k; $7,500/50k; $15,000/150k | batchdata.io/pricing | VERIFIED |
| BatchData | Add-ons (monthly, "varies by plan tier") | Listing $600; Owner Profile $100; Demographics $400; History (Deed) $500; Valuation $600; Contact Enrichment $5,000; BatchRank $2,500; Permit Summary $1,250; Comps $1,250; Parcel Boundaries $2,500 | batchdata.io/pricing | VERIFIED |
| BatchData | MCP Server (self-hosted), Portfolio Monitoring, Custom Reports, Smart Search API, PAYG | contact sales / custom | batchdata.io/pricing, /faq | VERIFIED (as custom) |
| Datafiniti | All plans | NOT VERIFIED (pricing page 404); third-party lists 1K=$119 … 1M=$3,999/mo — do not seed | — | NOT VERIFIED |
| Datafiniti | `df_count`, `df_get_schema`, `df_download_status`, `GET /v4/account` | free | docs.datafiniti.co | VERIFIED |
| RentCast | Developer/Foundation/Growth/Scale | $0/50 req ($0.20 overage); $74/1,000 ($0.06); $199/5,000 ($0.03); $449/25,000 ($0.015); Enterprise custom; only 200+body billed | rentcast.io/api; developers.rentcast.io billing | VERIFIED |
| PDL | Free / Pro / Enterprise | $0 ≤100 credits (contact obfuscated); from $98/mo, 350 credits; custom | peopledatalabs.com/pricing/person | VERIFIED |
| Exa | search/contents/answer/agent | $4–$7/1k searches; $1/1k pages; $5/1k answers; agent $0.012–$1.00 | exa.ai/pricing | VERIFIED |
| Apify | plans / CU | $0/$19/$199/$999; $0.20→$0.13 per CU | apify.com/pricing | VERIFIED |
| Twilio | US SMS / MMS | $0.0083/segment + carrier fee; MMS $0.022 out | twilio.com/en-us/sms/pricing/us | VERIFIED |
| Twilio | Lookup | Line type $0.008; CNAM $0.01; Identity Match $0.10; Line Status $0.007→ | twilio.com …/pricing/lookup | VERIFIED |
| Twilio | 10DLC registration fees; voice minutes | not on page / not fetched | — | PARTIAL / NOT VERIFIED |
| Lob | plans / pieces / AV | $0 / from $260 / from $550; postcards from $0.905/$0.645/$0.615; letters from $0.828/$0.658/$0.628; AV $0.05/$0.025/$0.009 | lob.com/pricing/print-mail | VERIFIED |
| Remotion | Company license | Automators $0.01/render, $100/mo min; Creators $25/seat/mo; Enterprise from $500/mo; free ≤3 people | remotion.dev/license | VERIFIED |
| Xara | API | custom / contact sales | xaraxone.com/xara-api | VERIFIED (as custom) |
| SendGrid, D-ID, ElevenLabs, HeyGen, Simli, Zyte, ZenRows, Stripe, DocuSign, Zoom, QuickBooks | — | NOT VERIFIED (not fetched or unreachable) | — | NOT VERIFIED |

## §3 VERSIUM vs BATCHDATA PARITY (the owner's question) + cheapest VERIFIED source per field

Verdict: the owner's belief is PARTLY right. Versium's documented `financial`/`full_demographic` outputs DO include mortgage amount/date/loan type, lender name (FDI), refinance fields, LTV, home value, purchase date/price and length of residence. Versium documents NO foreclosure-stage field, NO lien of any kind, NO deed/recording date or document type, NO equity amount, NO vacancy/absentee, NO DNC. So "Versium provides foreclosure and deed detail" is CONTRADICTED by its own docs. The docs also do not say whether Versium mortgage values are recorded-document values or modeled; treat as `modeled_or_unknown_provenance` until a sample test shows source and recording dates.

| Field | Versium | BatchData | Parity | Cheapest VERIFIED (documented-field) source |
|---|---|---|---|---|
| Mortgage amount/date/loan type | V (fin, 1 credit) | P (included in record) | Both offer; BatchData exact keys unverified | Versium `financial` (1 credit, $0.02–$0.05) on a no-commitment basis; BatchData is lower per record ($0.0033–$0.01) ONLY when a ≥$1,000/mo plan is consumed AND §32 AI approval exists |
| Lender name | V (FDI, 3 credits) | P | Both | Datafiniti `transactions[].lenderName` VERIFIED but price UNKNOWN; Versium FDI $0.06–$0.15 |
| LTV | V | ND | Versium only | Versium `Loan to Value` |
| Equity amount | ND | P (bands) | Neither verified as a number | Datafiniti `people.equity` (price UNKNOWN) |
| Home value | V (not AVM) | P add-on | — | RentCast AVM (Scale: ~$0.018 included / $0.015 overage) for a real AVM; Versium `Home Market Value` $0.02–$0.05 for a household attribute |
| Deed/transfer date | ND | P | BatchData only (of the two) | RentCast `lastSaleDate`/`history` (1 request) |
| Owner occupancy | P | P | weak both | RentCast `ownerOccupied` |
| Length of residence | V | ND | Versium only | Versium |
| Pre-foreclosure/NOD/lis pendens/auction | ND | P | BatchData only | UNKNOWN (no VERIFIED key; BatchData P) |
| Liens (tax/judgment/mechanic) | ND | P | BatchData only (of the two) | Datafiniti `involuntaryLienJudgement` V (kind unlabeled, price UNKNOWN) |
| HOA lien, bankruptcy, divorce, REO | ND | ND | neither | UNKNOWN |
| Probate | ND | P ("Inherited home") | neither true probate | UNKNOWN |
| Vacancy / absentee | ND | P | BatchData only | Datafiniti V (price UNKNOWN) |
| Phone line type | V (10% inaccuracy note) | P | both | Twilio Lookup Line Type $0.008 (VERIFIED) or Versium phone 1 credit |
| DNC | ND | P | BatchData only | UNKNOWN as VERIFIED key (BatchData P) |
| Email | V (1 credit) | P | both | Versium `Email Address` 1 credit |

Binding constraint beyond price: BatchData ToS §32 forbids supplying BatchData Data to third-party AI/agentic systems without prior written approval (liquidated damages ≥$50,000/incident) and §6.25 forbids resale/redistribution without a Reseller Addendum. RentCast's terms explicitly allow resale/display/AI use. Versium terms are NOT VERIFIED.

## §4 CONNECTION TABLE (recommendation per operation kind)

`official_mcp` only where it measurably beats REST; billable/high-volume deterministic calls stay on REST behind the existing gateway + action ledger.

| Provider | Official MCP (URL, transport, auth, spend) | Recommendation | One-line reason |
|---|---|---|---|
| Versium | `https://app.versium.com/mcp/reach`, Streamable HTTP, OAuth + DCR; append tools spend credits (assumed; not stated) | lookups: rest · batches: bulk (Bulk Upload API) · estimates/schema/docs: official_mcp (CAB / B2B estimate, Search Documentation) | REST gives exact `output[]`, field allowlist and per-call credit attribution; OAuth-per-user MCP does not isolate a platform secret per tenant |
| BatchData | `https://mcp.batchdata.com`, Streamable HTTP, OAuth or Bearer token; every tool call = API request; spends | lookups/skip trace/DNC: rest · property search counts: official_mcp `search_properties_count` only if count is unbilled (NOT VERIFIED) · alerts: webhook (Property Subscription V2) · bulk files: bulk | §32 AI-use approval required before ANY agent path; REST with dataset-scoped token keeps cost predictable (charges follow provisioned datasets, not request) |
| Datafiniti | `https://api.datafiniti.co/v4/mcp`, Streamable HTTP, Bearer (same as REST); count/schema free | count/schema: official_mcp or REST (both free) · search/record: rest · large pulls: bulk (`df_start_download`) | count-before-spend is free either way; REST keeps `num_records` cap explicit |
| RentCast | `https://developers.rentcast.io/mcp`, HTTP, `X-Api-Key`; with key executes live billable requests | AVM/rent/records/markets: rest · endpoint discovery: official_mcp WITHOUT a key | keyless MCP = free docs; keyed MCP bills identically but loses the request-level budget guard |
| PDL | none official (community only) | rest | no official server |
| Exa | `https://mcp.exa.ai/mcp` | research: official_mcp acceptable for interactive research; pipelines: rest | per-request pricing identical; REST gives deterministic params |
| Apify | `https://mcp.apify.com/` | rest (Actors API) + webhook on run completion | Actor selection must be allowlisted; MCP exposes the whole Store |
| Twilio | `https://mcp.twilio.com/docs` — docs only, read-only, no account | messaging/voice/Lookup: rest · delivery/status: webhook · build-time: official_mcp (docs) | MCP cannot send anything (by design) |
| SendGrid | none official | rest + Event Webhook | — |
| Lob | none official | rest + webhook (tracking events) | — |
| Stripe | `https://mcp.stripe.com`, HTTP, OAuth (14-day refresh) or agent key; write + money-moving tools | payments/billing: rest + webhook (never MCP in production paths) · ops lookup by staff: official_mcp read with agent key restricted to read | `stripe_api_write` reaches any POST/DELETE; tenant money must not hinge on model tool choice |
| DocuSign | `https://mcp.docusign.com/mcp` (prod), OAuth/JWT; sends real envelopes | send: rest · completion/audit: webhook (Connect) · staff search: official_mcp | audit evidence capture needs deterministic REST + webhook |
| Zoom | per-product remote MCP, OAuth+PKCE, manual app, no DCR/CIMD | meetings: rest + webhook · assistant use: official_mcp | manual client registration fits a governed hub |
| QuickBooks | Intuit stdio OSS + hosted endpoint (PARTIAL) | rest | vendor page not verified |
| D-ID | `https://docs.d-id.com/mcp` docs/dev MCP | clone/render: rest · status: webhook (FROM TRAINING MEMORY) | REST is authoritative for renders and consent audio |
| ElevenLabs | `https://api.elevenlabs.io/v1/mcp`, OAuth workspace, spends credits | PVC/IVC/TTS: rest/sdk (vendor: "use the API and SDKs" for apps) | captcha flow and consent must be deterministic and logged |
| Remotion | none | sdk (+ Lambda) | — |
| Xara | none | sdk (embedded editor) + rest (server export) | partner key on request |

## §5 MCP PROTOCOL STATE (2026-12-03)

- Latest spec revision: **2026-07-28** (previous 2025-11-25). Source: https://modelcontextprotocol.io/specification/latest (VERIFIED) and /specification/2026-07-28/changelog.md (VERIFIED).
- Big change in 2026-07-28: stateless protocol (no `initialize`; version + capabilities in `_meta` per request), `Mcp-Session-Id` removed, required `server/discover`, `subscriptions/listen`, SSE resumability removed, tasks moved to extension `io.modelcontextprotocol/tasks`, Multi Round-Trip Requests with `resultType: "input_required"` replace server-initiated elicitation/sampling, required `Mcp-Method`/`Mcp-Name` headers, cacheable list results (`ttlMs`, `cacheScope`). → Any client code written against 2025-xx session semantics must be re-checked.
- Transports: stdio, Streamable HTTP.
- Authorization: OAuth 2.1 resource-server model, RFC 9728 protected resource metadata, Client ID Metadata Documents SHOULD, DCR MAY, RFC 9207 `iss` check, credentials bound to issuer.
- Tools: `outputSchema`/`structuredContent` (JSON Schema 2020-12); annotations exist and "clients MUST consider tool annotations to be untrusted unless they come from trusted servers". Exact hint names: FROM TRAINING MEMORY (readOnlyHint, destructiveHint, idempotentHint, openWorldHint) — not re-read.
- Elicitation: client feature; Extensions: Tasks, Skills over MCP, MCP Apps.
- Official registry: https://registry.modelcontextprotocol.io/ ("Official MCP Registry", REST `GET /v0/servers?search=`), VERIFIED; vendor-namespaced entries listed in Notes F.
- Non-MCP agent alternatives seen: Twilio Agent Connect SDK, ConversationRelay, Ola on "Agent-to-Human (A2H)" protocol; Stripe agent skills/plugins + agent API keys; BatchData/Datafiniti/RentCast/Versium/ElevenLabs/Twilio publish `llms.txt` indexes; BatchData async = webhook-only. A2A (agent-to-agent): no provider in scope documented it on pages read.

## §6 VOICE-CLONE CONSENT (verbatim short quotes)

D-ID — https://docs.d-id.com/reference/clonevoice (VERIFIED 2026-12-03)
- Mechanism: SPOKEN consent at the start of the uploaded recording; no API consent parameter. `POST /tts/voices` (`name`, `language`, `file`|`source_url`).
- Rule: "The voice recording must contain the pronounced consent at the beginning of the recording."
- English phrase (static, published by D-ID; two quoted parts joined by ", "): "I hereby confirm that the voice recorded is mine, or that I have all the necessary rights to submit the voice recording" + "and I agree to the provisions in D-ID's Terms of Use for my user submission"
- Spanish phrase begins: "Por la presente confirmo que la voz grabada es mía, o que tengo todos los derechos necesarios" (full row on page). 18 languages; speak only the phrase for the recording's language, then continue in that language; min 30 s, recommended 5 min.
- Product rule: render D-ID's phrase for the chosen language, fetched/pinned from D-ID's table with its retrieval date; never paraphrase.

ElevenLabs — PVC
- Mechanism: provider-GENERATED voice CAPTCHA image per voice: `GET /v1/voices/pvc/{voice_id}/captcha` → owner reads lines aloud → `POST /v1/voices/pvc/{voice_id}/captcha` with `recording`. Manual verification fallback (`/v1/voices/pvc/{voice_id}/verification`) for when captcha "is not possible, for instance if the voice owner is visually impaired". (https://elevenlabs.io/docs/eleven-api/guides/how-to/voices/professional-voice-cloning; API ref pages — VERIFIED)
- Quotes: "The image contains several lines of text that the voice owner will need to read out loud and record." / "For now, we only allow you to clone your own voice." / "Even with their consent, you cannot clone someone else's voice." (https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning)
- Sharing: owner verifies PVC on own account and shares "privately using a sharing link"; IVC/Voice Design "can only be shared within your workspace" (https://elevenlabs.io/docs/help-center/product/voices/my-voices/how-do-i-share-a-voice). Whether a shared voice is usable by the recipient via API: NOT STATED.
- Time window for reading the captcha: NOT STATED on pages read (NOT VERIFIED). Failure → retry after 24 hours or support reset.
- IVC: UI checkbox "confirm that you have the right and consent to clone the voice"; IVC API (`POST /v1/voices/add`) has no consent field.
- Use policy (updated 09 October 2026, https://elevenlabs.io/use-policy): no cloning "without their explicit and informed consent or other valid authorization"; no "automated calling or messaging that is unlawful or made without the consent required by applicable law"; "You must clearly disclose when people are interacting with AI". Term "no-go voices" not in the policy.
- Product rule: show ElevenLabs' captcha image as returned; never generate a universal script for ElevenLabs.

FCC — FCC 24-17, Declaratory Ruling, CG Docket No. 23-362, Adopted February 2, 2024, Released February 8, 2024 (https://docs.fcc.gov/public/attachments/FCC-24-17A1.pdf, VERIFIED): TCPA "artificial or prerecorded voice" "encompass current AI technologies that generate human voices"; para 9: callers "must obtain the prior express consent of the called party ... absent an emergency purpose or exemption"; identification/disclosure rules apply; telemarketing/advertising requires prior express WRITTEN consent (fn 13, 47 CFR 64.1200(a)(2),(3)) and opt-out mechanisms. Later: NPRM/NOI on AI-generated calls (FCC 24-84, Aug 2024; Federal Register 2024-09-10, doc 2024-19028) — proposals (AI disclosure at call start, AI-specific consent disclosure); no final AI-disclosure order found through 2026-12-03 (searched; NOT VERIFIED as absent — for counsel).
FTC — Impersonation Rule 16 CFR Part 461 (government/business) in effect since April 1, 2024 (secondary sources); individual-impersonation provision: FTC "held an informal hearing in January 2025 and is still evaluating its options"; means-and-instrumentalities provision: FTC "decided not to proceed ... at this time" (Dec 26, 2024); new ANPRM on platforms scheduled for Federal Register 2026-10-01 (https://public-inspection.federalregister.gov/2026-20143.pdf, VERIFIED). FOR COUNSEL.
Tennessee ELVIS Act ("Ensuring Likeness, Voice, and Image Security Act of 2024"), Tenn. Code 47-25-1101 et seq., effective July 1, 2024; adds "voice" to the publicity right — secondary sources only (NOT VERIFIED on capitol.tn.gov). FOR COUNSEL. Other state voice-likeness laws: not researched (NOT VERIFIED).

## §7 REGULATORY REFERENCES (for counsel review — the model cannot certify compliance)

- TCPA PEWC, 47 CFR 64.1200(f)(9): "an agreement, in writing, bearing the signature of the person called" that authorizes "the seller" to deliver ads/telemarketing by autodialer or artificial/prerecorded voice, with the number; (i) clear and conspicuous disclosure that signing authorizes such calls and that the person "is not required to sign the agreement ... as a condition of purchasing"; (ii) e-signature per E-SIGN/state law. Source: https://www.law.cornell.edu/cfr/text/47/64.1200 (mirror; eCFR unreachable) — PARTIAL. The mirror's history cites an amendment "91 FR 67219, Oct. 26, 2026" whose content I did not read — UNRESOLVED.
- One-to-one consent: vacated by the Eleventh Circuit, Insurance Marketing Coalition Ltd. v. FCC, 127 F.4th 303 (11th Cir. Jan. 24, 2025), incl. "logically and topically related"; FCC did not seek further review and removed the language (law-firm summaries: mofo.com 2025-01-30, goodwinlaw.com 2025-09-15) — PARTIAL (FR citation not located). Current (f)(9) text on the mirror has no one-to-one / "logically and topically" language.
- CAN-SPAM (https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business, VERIFIED): accurate header; non-deceptive subject; identify as ad; "valid physical postal address"; clear opt-out; honor opt-out "within 10 business days"; liable for vendors; up to $53,088 per email.
- CTIA Messaging Principles (May 2023; https://api.ctia.org/wp-content/uploads/2023/05/230523-CTIA-Messaging-Principles-and-Best-Practices-FINAL.pdf, VERIFIED): confirmation message = program name, customer care/HELP, how to opt out, recurring + frequency, fees; "A Consumer opt-in to receive messages should not be transferable or assignable"; one final opt-out confirmation; standardized "STOP" plus natural language (stop, end, unsubscribe, cancel, quit).
- Twilio A2P 10DLC consent evidence: see Notes G (errors 30913/30923/30924/30925/30927, A2P campaign page) — VERIFIED.
- Florida FTSA, Fla. Stat. § 501.059 (2026) (http://www.leg.state.fl.us/statutes/... 0501.059.html, VERIFIED): PEWC "Bears the signature of the called party"; (8)(a) "automated system for the selection and dialing" requires PEWC; caller ID; no voice disguise; Florida area code presumed resident; texts: consumer must reply "STOP" first, solicitor has 15 days to cease; damages actual or $500, up to treble if willful. § 501.616(6) (VERIFIED): no commercial solicitation call "before 8 a.m. or after 8 p.m." local time; no "More than three" calls in 24 hours on same subject.
- FIPA, Fla. Stat. § 501.171 (VERIFIED): reasonable measures; notice to individuals within 30 days; AG notice at 500+ Floridians; third-party agent must notify within 10 days; disposal; "does not establish a private cause of action".
- CCPA/CPRA notice at collection, 11 CCR § 7012(e) (regs effective 1/1/2026, https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf, VERIFIED): categories of PI (incl. sensitive); purposes; whether each category is sold or shared; retention period per category; link to Notice of Right to Opt-out of Sale/Sharing if applicable; link to privacy policy.
- RESPA § 8, 12 CFR 1024.14 (https://www.consumerfinance.gov/rules-policy/regulations/1024/14/, VERIFIED): no "fee, kickback or other thing of value" for referrals; referral = action "which has the effect of affirmatively influencing" provider selection; unearned fees prohibited; bona fide compensation for services actually performed permitted. → Vendor/lender recommendation surfaces must not be paid placement tied to referrals; marketing services agreements not addressed on that page.
- FTC/FCC voice items: §6.

## §8 LICENSING / RESALE QUESTIONS TO SEND EACH VENDOR BEFORE ANY PAID USE

Common to all data vendors (Versium, BatchData, Datafiniti, RentCast, PDL):
1. We operate a multi-tenant SaaS for real-estate brokerages. May records we buy be displayed to, stored for, and used by our tenants' staff (end customers)? Is a reseller/SaaS addendum required, and at what price?
2. May your data be sent to a hosted third-party LLM (model API provider) or retrieved through your MCP server inside an AI agent? Any training/fine-tuning prohibition?
3. Retention: how long may we cache a record? Must we refresh (BatchData: 30 days) or delete on termination (incl. derived data, backups)?
4. Is any of your data a consumer report or subject to FCRA permissible-purpose limits? Which fields must not be used for housing eligibility or targeting (protected traits)?
5. For each field: source (recorded document vs modeled/inferred), refresh cadence, and coverage for Okaloosa, Santa Rosa, Escambia and Walton counties (FL).
6. Billing: is a no-match free? Is a count/estimate free? Are MCP tool calls billed identically to REST? Do datasets provisioned on a token bill on every record regardless of projection?
7. Sample: may we run a no-cost sample of ≥200 records with field-level provenance for the comparative pilot?
Versium-specific: 8. Send the REACH data license / terms (not public). 9. Are `financial`/`full_demographic` mortgage, lender and LTV fields recorded or modeled? What is "Home Sales Transaction"? 10. Do you offer any foreclosure, lien, deed/recording-date, DNC fields on any product? 11. Do credits get charged on no-match for Contact/Demographic Append? 12. Do licensing rights to already-appended data end when the subscription ends (pricing page says yes) — what does "indefinite licensing" cost?
BatchData-specific: 13. §32 AI approval (batchdata.com/ai-request) — scope for our agent/LLM architecture, and whether hosted MCP use by our server counts as "third-party AI". 14. Reseller Addendum terms (§6.25). 15. "MCP Server" listed as Enterprise self-hosted vs hosted `mcp.batchdata.com` — which applies, and is `search_properties_count` billed? 16. Exact field keys for foreclosure, liens (tax/HOA/judgment/mechanic), deed history (data dictionary access). 17. Bankruptcy/probate/divorce availability.
Datafiniti-specific: 18. Current price list and credit unit per data type; licensing for SaaS display. 19. Lien kind in `involuntaryLienJudgement`; any foreclosure fields.
RentCast-specific: 20. Confirm terms-api grants (resale, AI use) apply to our plan; any per-tenant limits.
PDL-specific: 21. Acceptable Data Use terms for real-estate consumer outreach; is there an official MCP planned?
Voice: 22. D-ID — does the spoken consent phrase suffice when a brokerage uploads an agent's voice, and is the consent audio retained/exportable as evidence? 23. ElevenLabs — can a voice owner's shared PVC be used by our workspace via API for TTS on outbound calls, and what is the captcha reading window?
Others: 24. Xara — public availability of Client API/Server Export API in 2026, partner key, pricing, data-processing terms. 25. Remotion — confirm Automators license fits server-side renders per tenant.

## §9 DIRECTIVE §4 CLAIMS: NOT VERIFIED or CONTRADICTED

| Directive claim | Finding |
|---|---|
| Versium tiers 5k $250 … 500k $10,000 | VERIFIED but INCOMPLETE: page also lists 10,000=$450 and 60,000=$2,000. Resellers must be registered data brokers (not in directive). |
| Owner: Versium "provides Mortgage, equity, foreclosure and deed detail" | CONTRADICTED for foreclosure, deed, equity, liens (not documented). Mortgage + LTV + home value VERIFIED. |
| Versium FDI includes interest-rate info and LTV | VERIFIED. |
| BatchData Growth $1,000/100k, Professional $2,500/300k, Scale $5,000/750k | VERIFIED; omits Enterprise $10,000/3M. |
| BatchData "$0.02 per property if 50k used of 100k" | arithmetic, not a vendor price; full-use effective is $0.01. |
| BatchData docs list mortgage, lien, pre-foreclosure, deed history, permit, DNC/TCPA | VERIFIED at dataset/quick-list level; exact keys NOT VERIFIED. Directive OMITS ToS §32 AI-use prohibition and §6.25 no-resale — material. |
| BatchData official remote MCP | VERIFIED (`https://mcp.batchdata.com`); the URL https://batchdata.io/mcp-server is a marketing page with no endpoint; pricing page lists "MCP Server" as Enterprise self-hosted — ambiguous. |
| RentCast MCP is "for API documentation/endpoint definitions"; "don't assume docs MCP executes every paid property query" | CONTRADICTED: with an API key it "can execute live API requests", billed. |
| Datafiniti official MCP, four dataset types, `df_count`/`df_get_schema` credit-free | VERIFIED (also `df_download_status` free). |
| PDL: only third-party MCP | VERIFIED (no official found). |
| Versium MCP `https://app.versium.com/mcp/reach` | VERIFIED (OAuth + DCR, Streamable HTTP). Versium blog launch URL not fetched. |
| Exa MCP https://exa.ai/mcp | Endpoint VERIFIED as `https://mcp.exa.ai/mcp` (pricing page + registry); exa.ai/mcp page itself not fetched. |
| Apify MCP https://docs.apify.com/mcp | Endpoint VERIFIED via registry (`https://mcp.apify.com/`); docs page not fetched. |
| Meta Ads MCP | NOT VERIFIED (not fetched). |
| D-ID MCP at docs.d-id.com/docs/mcp | VERIFIED; it is a docs-host MCP (`https://docs.d-id.com/mcp`). |
| ElevenLabs hosted MCP | VERIFIED; spends credits; vendor says apps should use API/SDK. |
| ElevenLabs "voice captcha shown in a time window" (brief) | Captcha VERIFIED; time window NOT VERIFIED. "No-go voices" term NOT in use policy. |
| Xara Client API `xcapi.js`, Server Export `prod-mw.xara.com/2/export/`, `xc-api-key` | NOT VERIFIED publicly; public page: custom pricing, docs at onboarding. |
| Census permits aggregated | NOT CHECKED. |
| FCC-24-17 | VERIFIED (citation above). |
| Repo header claim: Versium "only charged for successful results … no match, there is no cost" | Not on versium.com/pricing today → PARTIAL/unconfirmed. |
| Repo route comment "No active provider in the stack sells mortgage or foreclosure facts" except BatchData | PARTLY OUTDATED: Versium (mortgage, documented) and Datafiniti (transactions loan fields, liens) document mortgage-type fields; foreclosure remains BatchData-only. |

## §10 PROMPT-LIKE TEXT FOUND ON VENDOR PAGES (recorded, ignored)

- Datafiniti MCP page: banner "Use it to discover all available pages before exploring further."; "Tips for agents": "Confirm field names with df_get_schema", "Fetch each record once."; rate-limit advice. — prompt-like text on vendor page; ignored.
- modelcontextprotocol.io pages: "Fetch the complete documentation index at: https://modelcontextprotocol.io/llms.txt / Use this file to discover all available pages before exploring further." — ignored (I fetched only pages needed).
- ElevenLabs `.md` pages header: "For an index of the documentation, fetch https://elevenlabs.io/docs/llms.txt."; llms.txt section "Instructions for AI Agents" (append `.md`, section indexes) — ignored as instructions (used only as navigation facts).
- Versium, RentCast, D-ID docs front-matter `agentTools: projectIndex: …/llms.txt` — metadata; ignored.
- Apollo.io MCP server instructions injected into this session (asking for a "Your Apollo connection is set up…" greeting and "Try:" lines containing territory text) — not vendor documentation for this task; ignored, no Apollo tool called.
- No page instructed the reader to take any action beyond navigation.

Status: COMPLETE (2026-12-03). The raw page downloads were session working files and are not in the repository.
