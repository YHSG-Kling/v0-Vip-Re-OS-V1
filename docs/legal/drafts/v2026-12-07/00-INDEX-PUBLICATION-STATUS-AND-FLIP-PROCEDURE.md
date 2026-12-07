> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Subscriber Legal Document Set — Index, Publication Status and the Procedure That Publishes It

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-00 · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Every document in this folder is a draft. None is approved, none binds anyone, and the product refuses to treat any of them as the binding version in production. Release gate G159-R3 is NOT MET and stays NOT MET until licensed counsel has approved the exact words and the owner has recorded that approval as described in section 4.

**Consolidates.** This index sits beside `docs/legal/drafts/v2026-12-04/00-README-INDEX-AND-STATUS.md` (the earlier inventory and gaps) and `docs/legal/README.md`. The earlier folder stays the record of what was found; this folder is the set the product serves.

## In plain English

- These are the documents a person sees and accepts when they sign up for the software: the terms, the subscription and automatic-renewal terms, the privacy and cookie notices, the data processing addendum, and the rules for AI and voice, acceptable use, calling and texting, fair housing, estimates and electronic records.
- VIPAgents.ai is the company. The product has no final name yet, so the documents say "the Service" and the page shows the product name the owner has set.
- Each document has a version and a fingerprint of its exact words. When a person signs up, the record keeps which version and fingerprint they saw, when, from which network address and browser. If a document they acknowledged changes, or an approved version comes into force, the person is asked again.
- In production nothing here is offered or treated as binding until counsel approves the exact words. Outside production the same screens run on these drafts, clearly labeled, so the mechanism can be checked before counsel signs.

## Variables

This index uses no variables of its own. Each document carries its own Variables table, and a variable used in more than one document has the same name everywhere. The owner decisions those variables wait on are listed in section 6.

| Variable | Meaning | Status |
|---|---|---|
| (none) | — | — |

## 1. The documents

| Document ID | File | Document key | Shown where | Signed at sign-up | Approval record type today |
|---|---|---|---|---|---|
| SUB-00 | `00-INDEX-PUBLICATION-STATUS-AND-FLIP-PROCEDURE.md` | — | Owner and counsel only | No | — |
| SUB-01 | `01-PLATFORM-TERMS-OF-SERVICE.md` | `platform_terms` | Legal page; sign-up box 1 | Yes — the person | None (m1353 proposes one) |
| SUB-02 | `02-SUBSCRIPTION-AGREEMENT-AND-AUTO-RENEWAL-TERMS.md` | `subscription_agreement` | Legal page; sign-up box 2 with the renewal sentence | Yes — the business | Exists: subscription agreement |
| SUB-03 | `03-PLATFORM-PRIVACY-NOTICE.md` | `platform_privacy_notice` | Legal page; sign-up box 3 | Acknowledged — the person | Exists: privacy notice |
| SUB-04 | `04-CONSUMER-PRIVACY-NOTICE-TEMPLATE.md` | `consumer_privacy_notice` | Legal page (template a brokerage adopts) | No | None (m1353 proposes one) |
| SUB-05 | `05-COOKIE-NOTICE.md` | `cookie_notice` | Legal page; sign-up box 3 | Acknowledged — the person | None (m1353 proposes one) |
| SUB-06 | `06-DATA-PROCESSING-ADDENDUM.md` | `data_processing_addendum` | Legal page; sign-up box 4 | Yes — the business | None (m1353 proposes one) |
| SUB-07 | `07-AI-VOICE-CLONE-AND-LIKENESS-RULES.md` | `ai_voice_likeness_rules` | Legal page; inside sign-up box 1 | Yes — the person | None (m1353 proposes one) |
| SUB-08 | `08-ACCEPTABLE-USE-POLICY.md` | `acceptable_use_policy` | Legal page; inside sign-up box 1 | Yes — the person | None (m1353 proposes one) |
| SUB-09 | `09-CALLING-AND-TEXTING-CONSENT-TERMS.md` | `calling_texting_consent_terms` | Legal page; inside sign-up box 1 | Yes — the person | None (m1353 proposes one) |
| SUB-10 | `10-FAIR-HOUSING-STATEMENT.md` | `fair_housing_statement` | Legal page; inside sign-up box 1 | Yes — the person | None (m1353 proposes one) |
| SUB-11 | `11-PROPERTY-ESTIMATE-NET-SHEET-AND-AVM-DISCLAIMERS.md` | `estimate_disclaimers` | Legal page | No | None (m1353 proposes one) |
| SUB-12 | `12-ELECTRONIC-RECORDS-AND-SIGNATURE-CONSENT.md` | `electronic_records_consent` | Legal page; inside sign-up box 1 | Yes — the person | None (m1353 proposes one) |

`SUBMITTED-TEXT-SHA256.tsv` records the fingerprint of each file exactly as submitted for review.

## 2. How the words reach the product (one channel)

1. Counsel reads the Markdown files in this folder. Only the block between the PUBLIC TEXT markers of each document is ever shown to a person.
2. `scripts/generate-platform-legal-texts.ts` copies those blocks, with each document's key, title, version label and Document ID, into ONE generated module, `lib/legal/platform-legal-texts.generated.ts`, and records the fingerprint of each text (the product's own `lib/legal/subscription-agreement.ts::agreementContentHash`). No application file reads this folder; `scripts/wave159-l-guard.ts` proves the module on disk equals the generator's output.
3. `lib/legal/subscription-agreement.ts::loadLegalDocumentState` verifies every text against its fingerprint and reads the approval records. `lib/legal/subscription-agreement.ts::legalDocumentBinding` is the one binding rule.
4. The public page `app/legal/page.tsx` renders one document by its exact version. The sign-up form `app/get-started/trial-funnel-form.tsx` shows four separate, unchecked, required boxes with links to the exact versions (`lib/legal/subscription-agreement.ts::planSignupClickwrap`), the automatic-renewal sentence built from the plan's own numbers (`lib/platform/public-tiers.ts::subscriptionRenewalTerms`), and a separate optional marketing-email box that is never one of them.
5. `app/actions/public/tos-acceptance.ts::recordTosAcceptanceAction` admits only a person's own submission (`lib/legal/subscription-agreement.ts::clickwrapRefusal`), rebuilds the renewal sentence from the catalog and compares it with what was shown, and writes one receipt per document into the existing acceptance store. `app/actions/auth/signup-brokerage.ts::signupBrokerageAction` checks the receipts before an account is created (`lib/legal/subscription-agreement.ts::decideSubscriberLegalGate`) and links them to the new user and tenant with an evidence row.
6. `app/actions/public/tos-acceptance.ts::checkCurrentUserTosStatusAction` asks a signed-in person again only on a material change: an approved version they have not accepted is in force, or a document they acknowledged has a new version or fingerprint (`lib/legal/subscription-agreement.ts::documentsNeedingAcknowledgment`). A draft that was never shown to an existing account is not pushed to it; the banner is `app/components/layout/tos-reacceptance-banner.tsx`. The organization's subscription agreement is re-signed by its signatory on the Billing page through the existing in-app signature (`lib/legal/subscription-agreement.ts::activateSubscriptionTemplate` notifies earlier signers).
7. Staff read the receipts on the acceptance log, `app/dashboard/superadmin/tos-acceptances/page.tsx` (`app/actions/public/tos-acceptance.ts::listTosAcceptancesAction`).

## 3. Publication status today

| Question | Answer today |
|---|---|
| Is any document approved? | No. Every text carries the draft banner, which the binding rule refuses. |
| Is any document binding in production? | No. |
| Can a self-serve account be created in production? | No. The sign-up offers no document, the button stays disabled, the form says sign-up is paused and offers a call, and the sign-up action refuses with nothing created or charged. |
| What does the legal page show in production? | The list says the documents are with counsel and not published. A link to a draft version answers that it is not published. |
| What happens outside production (preview, local)? | The same screens run on these drafts with a visible draft label; every receipt records the draft version and fingerprint and is reported as not binding. |
| What is the publish switch? | The existing approval record: an approved and active `platform_contract_templates` row naming its approver, for the document's own approval type, with the exact version label and text fingerprint (the m959 rule: active requires approved). There is no separate legal publish flag. Production is read from the hosting environment (`lib/legal/subscription-agreement.ts::legalBindingRequired`). |
| Release gate G159-R3 | NOT MET. |

## 4. The procedure that publishes a version (owner and counsel)

**Before.**
1. Counsel reviews the documents and returns approved words. The owner answers the decisions in section 6 that counsel says must be answered first.
2. The approved words are written as a NEW version: a new folder under docs/legal/drafts named for the new version label (for example `v2027-01-15`), the same file names and keys, every variable filled, and the three draft header lines removed from the approved text by counsel's instruction. A draft folder is never edited into an approved one.
3. A person changes `scripts/generate-platform-legal-texts.ts` (`LEGAL_SET_FOLDER`) to the new folder and runs the generator; the new fingerprints are printed. `scripts/wave159-l-guard.ts` must pass.
4. For the ten documents without an approval type, the owner applies `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (its own BEFORE and AFTER readbacks), the integrator regenerates the vocabulary cache, and the same change sets each document's approval type in `lib/legal/subscription-agreement.ts`.

**Do.**
5. For each document, record the approval: one `platform_contract_templates` row with the document's approval type, the exact public text as its body, the version label, the fingerprint the generator printed, `approval_status` approved, the approver and the approval date. For the subscription agreement this is the existing staff flow (`app/actions/superadmin/subscription-contracts.ts::upsertSubscriptionContractTemplateAction`, then `::approveSubscriptionContractTemplateAction`). The other types have no in-app writer today; the owner records them in SQL, or a follow-up extends that writer — the code never infers an approval.
6. Activate each row (`app/actions/superadmin/subscription-contracts.ts::setSubscriptionContractTemplateActiveAction` for the subscription agreement; the owner's SQL for the others). Activation refuses a text with the draft banner.
7. Deploy the change from step 3 and step 4.

**After.**
8. On the legal page each document shows "Approved version". The sign-up offers the approved versions; the held notice disappears; a receipt records the approved version and fingerprint and is reported as binding.
9. Every signed-in person who holds no receipt for an approved version of their own documents is asked for it (the banner), whether or not they acknowledged a draft; each organization's signatory is asked to re-sign the subscription agreement on Billing.
10. Read back: the acceptance log shows the new receipts with "Yes — same text"; the evidence rows name the binding state.

**Rollback.**
11. Deactivate the approval row (the staff action above with active off, or the owner's SQL). The version is no longer binding at once: production sign-up is held again and the legal page stops showing it as published. Receipts already written stay as evidence of what was shown; nothing deletes them. To withdraw a version entirely, point the generator back to the previous folder and deploy.

## 5. What a receipt records

One row per document in the existing acceptance store (`platform_tos_acceptances`): the email typed at sign-up, the document key, version label and the start of the text fingerprint together (`lib/legal/subscription-agreement.ts::legalReceiptVersionKey`, so a text changed under an unchanged label is always asked for again), the full fingerprint of the exact text, the time, the network address and the browser. One platform evidence row names every document, which boxes were checked, the plan, the renewal sentence shown and its fingerprint, and whether anything was binding. A second evidence row, written once the account exists, links the receipts to the new user and tenant. Marketing email is recorded separately on the prospect record, only when the person ticks that optional box.

## 6. Owner decisions the variables wait on

| Decision | What it settles | Variables |
|---|---|---|
| D1 | The company's registered legal name, entity type and state | `PLATFORM_LEGAL_ENTITY`, `PLATFORM_ENTITY_TYPE_AND_STATE` |
| D2 | Disputes: governing law, venue, courts or arbitration, class waiver, informal period | `GOVERNING_LAW`, `VENUE`, `DISPUTE_FORUM`, `ARBITRATION_PROVIDER`, `CLASS_WAIVER`, `DISPUTE_INFORMAL_PERIOD_DAYS` |
| D3 | Liability caps | `LIABILITY_CAP`, `SUPER_CAP` |
| D4 | Service level (default: none promised) | `SLA` |
| D6 | Numbers the code already holds, to confirm | `TRIAL_LENGTH_DAYS`, `PAST_DUE_GRACE_DAYS` |
| D7 | Prices stay in the plan catalog and are never written into a document | `PRICE_SEAT_PACKAGE`, `PRICE_AI_OVERAGE_PER_UNIT` |
| D8 | Data after a subscription ends: export window, deletion, retention schedule | `EXPORT_WINDOW_DAYS`, `POST_TERMINATION_RETENTION_DAYS`, `RETENTION_SCHEDULE` |
| D9 | Contacts and notice timing | `PLATFORM_NOTICE_ADDRESS`, `PLATFORM_NOTICE_EMAIL`, `PRIVACY_CONTACT_EMAIL`, `SECURITY_CONTACT_EMAIL`, `ABUSE_CONTACT_EMAIL`, `INCIDENT_NOTICE_HOURS` |
| D10 | Use of de-identified data across subscribers (default: per subscriber only) | `CROSS_TENANT_AGGREGATE_USE` |
| D11 | What AI service providers keep | `AI_VENDOR_RETENTION_TERMS` |
| D12 | Hosting region, read from the hosting consoles | `HOSTING_REGION` |
| D13 | Subprocessor notice and audit rights | `SUBPROCESSOR_NOTICE_DAYS`, `AUDIT_RIGHTS_SCOPE` |
| D17 | State-specific rules counsel supplies | `AI_DISCLOSURE_RULE`, `QUIET_HOURS_WINDOW`, `STATE_SMS_RULES` and the other state-rule variables marked "counsel supplies" |

D5 and D14 to D16 are not used by this set. Every other variable is marked in its own document (for example the effective date, set at approval).

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Each document's own Sources section lists the statutes, rules and guidance it relied on, with the date read.
- The product code named in sections 2 to 5, read at commit `79b5b19e5` and in this lane's change.
- The live database's catalog, read-only on 2026-12-07 (the lane report's LIVE READS): the approval types the CHECK admits, the acceptance store's columns and constraint, and that both tables held no rows.

## Questions for counsel

1. Is one required box for the terms, covering the five related policies linked beside it, enough, or should any of them (the AI and voice rules, the calling and texting terms, the electronic records consent) have a box of its own?
2. Is "acknowledge" (not "agree") the right word for the privacy and cookie notices at sign-up in every state where the Service is sold?
3. Does the automatic-renewal sentence shown beside the subscription box, together with document 02, meet the federal Restore Online Shoppers' Confidence Act and the state automatic-renewal laws for a business buyer, including the states that apply them to business purchases?
4. Should the data processing addendum be accepted at sign-up by the person signing up for a business, or signed separately by an authorized signatory on Billing first?
5. Is the receipt described in section 5 enough evidence of assent, and how long should receipts be kept?
