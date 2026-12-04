> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Terms of Service — Platform-to-Subscriber Rider (shapes, acceptance, renewal, sponsorship, conversion, deactivation)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-02 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published, not activated, not shown to any subscriber. The draft banner above makes the product refuse to activate this text (`lib/legal/subscription-agreement.ts::templateActivationRefusal`).

**Relationship to the existing agreement (one canonical path).** The platform-to-subscriber contract already exists as Packet 1 (`docs/legal/PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md`). This file is a **rider** to it, not a second agreement. On approval, each section below is merged into the Packet 1 section named beside it and this file is retired with a tombstone naming Packet 1. Where this rider and Packet 1 differ, counsel decides which text survives; until then neither is in force.

**Why a rider.** A missing-protections pass over Packet 1 against a multi-tenant real estate SaaS checklist found the gaps this rider fills: the four subscriber shapes and what each must be asked at onboarding; how a click-to-accept must look so it can be proven; automatic renewal and trial disclosures; seat sponsorship and the settlement-services referral bar; moving an agent between a solo account and a brokerage; deactivating a member; staff support access; and who is responsible for the consumer-facing legal text a subscriber publishes.

## In plain English

- There are four kinds of subscriber: a solo agent, a team, a brokerage, and a brokerage with several offices. Sign-up must ask which one you are, because the rules about who owns leads, who can see money and whose license is shown differ.
- You accept these terms by ticking a box that sits right next to a link to the full text. We keep a record of exactly which version you accepted, down to a fingerprint (hash) of the words.
- If a free trial turns into a paid plan, we tell you before it does, and you can cancel online as easily as you signed up.
- A brokerage can pay for an agent's or a team's seat. A lender, title company or other settlement-service business can never pay for your seat in exchange for referrals.
- When an agent moves between a solo account and a brokerage, billing moves once and nobody is charged twice. Leads stay with the brokerage that captured them. A client's open deal only follows the agent if the client says so in writing.
- If you are suspended for non-payment, your customers can still unsubscribe and still ask for their data. Suspension never deletes your records.
- Our support staff can only look into your account for a support investigation, for a limited time, and every visit is logged.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[PLATFORM_LEGAL_ENTITY]]` | The legal entity that operates the platform (same variable as Packet 1). | OPEN |
| `[[PLATFORM_PRODUCT_BRAND]]` | The product name shown to users. | OPEN |
| `[[TERMS_URL]]` | The public address where the current terms are published. | OPEN — no such page exists today |
| `[[TRIAL_LENGTH_DAYS]]` | Trial length (same variable as Packet 1; the sign-up page currently shows a fixed number of days). | OPEN |
| `[[TRIAL_REMINDER_DAYS]]` | Days before a trial converts to paid that the reminder is sent. | OPEN |
| `[[RENEWAL_REMINDER_DAYS]]` | Days before an annual renewal that the reminder is sent. | OPEN |
| `[[SPONSOR_NOTICE_DAYS]]` | Notice a sponsor must give before it stops paying for a sponsored seat. | OPEN |
| `[[DEACTIVATION_EXPORT_DAYS]]` | Days a deactivated member has to request a copy of their own personal account data. | OPEN |
| `[[POST_TERMINATION_RETENTION_DAYS]]` | Days after termination the subscriber's content stays available for export (same variable as Packet 1). | OPEN |
| `[[TERMS_CHANGE_NOTICE_DAYS]]` | Days of notice before a material change to these terms takes effect. | OPEN |
| `[[GOVERNING_LAW]]` | Governing law (same variable as Packet 1). | OPEN |

## R1. Subscriber shapes (merge into Packet 1 §1 Definitions and §4 Tiers)

R1.1 **Solo subscriber.** An individual real estate licensee who subscribes in their own name. Most states require a salesperson-level licensee to work under a supervising broker. A solo subscriber who is not themselves a broker represents that their supervising broker permits them to use the Service for the activity they conduct through it, and that the broker's name and license information they enter are accurate.

R1.2 **Team subscriber.** A team operating inside a brokerage, anchored on its team lead. A team is administered like a small brokerage inside the Service, but it is not a brokerage under license law: the team's supervising brokerage remains responsible for the team's licensed activity, and the team's advertising must identify that brokerage (see draft 12).

R1.3 **Brokerage subscriber.** A licensed real estate brokerage. Leads captured on a brokerage's account belong to the brokerage, not to an individual agent. An agent of the brokerage sees contacts assigned to them; a lead reaches an agent only once it is qualified or shows positive intent.

R1.4 **Multi-location subscriber.** A brokerage with more than one office. Each office may carry its own branch license number, branch address and managing broker. The Service shows each office's own license information on that office's advertising where the office's state requires it.

R1.5 **Onboarding must ask.** The sign-up and onboarding flow must ask which shape the subscriber is and record the answer, and must collect, for each shape: the licensee or brokerage legal name; the license number and licensing state; for a solo or team subscriber, the supervising brokerage's name and license number; for a multi-location subscriber, each office's name, address, branch license number (where the state issues one) and managing broker. The Service must not let a subscriber publish advertising until those fields are complete (see draft 12, rule L1).

R1.6 **What a shape changes.** A shape sets capacity and administration, not legal duties: every subscriber remains responsible for the license law, advertising, fair housing, consent and record-keeping rules that apply to it (Packet 1 §6).

## R2. Authority to accept (merge into Packet 1 §3.1)

R2.1 The person who accepts represents that they are authorized to bind the subscriber. For a brokerage or multi-location subscriber, that is the broker of record or an officer the brokerage has authorized. For a team, it is the team lead, who represents that the supervising brokerage has approved the team's use of the Service. For a solo subscriber, it is the licensee.

R2.2 Only a person whose role allows commerce decisions may change the plan, buy seats or accept paid add-ons. The Service enforces this with the commerce-admin roster (`lib/auth/resolve-user-role.ts::TENANT_COMMERCE_ADMIN_USER_TYPES`). A compliance officer may read the brokerage's books but may not obligate the brokerage to pay.

## R3. How acceptance is recorded (merge into Packet 1 §25)

R3.1 **The box and the link.** The subscriber accepts by ticking an unticked box that sits directly beside a working link to the full current text of these terms and of the privacy notice. A box with no link to the text it refers to is not an acceptance method this agreement recognizes.

R3.2 **What is recorded.** For each acceptance the Service records who accepted, for which subscriber, when, the version label, and the SHA-256 hash of the exact accepted text (`lib/legal/subscription-agreement.ts::agreementContentHash`). A version that still carries a draft banner cannot be made active (`lib/legal/subscription-agreement.ts::templateActivationRefusal`).

R3.3 **Re-acceptance.** When a material change requires re-acceptance, the prompt must link to the new text and summarize what changed. Continued use alone is not acceptance of a material change for an existing subscriber.

R3.4 **Current state (not contract text).** The sign-up checkbox in `app/get-started/trial-funnel-form.tsx` names the Terms of Service and the Privacy Policy but links only to the copyright notice, and the re-acceptance banner in `app/components/layout/tos-reacceptance-banner.tsx` has no link to the text. No terms page exists. Both must be fixed before any version of these terms is activated (clause map rows CM-02-03 and CM-02-04).

## R4. Trials, automatic renewal and cancellation (merge into Packet 1 §5.3)

R4.1 **Before payment.** Before the subscriber gives payment details, the Service shows, clearly and next to the payment step: that the subscription renews automatically until cancelled; the renewal period; the amount or how it is calculated (from the administered catalog, never a figure written into this text); when the first charge happens if a trial is offered; and how to cancel.

R4.2 **Trial conversion.** If a trial of `[[TRIAL_LENGTH_DAYS]]` days is offered, the Service sends a reminder `[[TRIAL_REMINDER_DAYS]]` days before the first charge, stating the date and how to cancel.

R4.3 **Annual renewal.** For an annual plan the Service sends a reminder `[[RENEWAL_REMINDER_DAYS]]` days before renewal.

R4.4 **Online cancellation.** A subscriber who signed up online may cancel online, from the billing page, without having to call or chat with anyone. Cancellation takes effect at the end of the paid period unless the subscriber chooses otherwise.

R4.5 **Confirmation.** After sign-up and after cancellation, the Service sends a confirmation that states the terms of the subscription or the effective date of cancellation.

## R5. Sponsored seats and the settlement-services referral bar (new Packet 1 §5.11)

R5.1 **Sponsorship.** A brokerage or team may pay for a seat used by one of its own agents, or for a team's subscription ("sponsorship"). The sponsor may stop paying on `[[SPONSOR_NOTICE_DAYS]]` days' notice. The Service tells the sponsored user before sponsorship ends and offers them the choice to take over payment for their own seat, to move to a solo plan, or to request a copy of their own personal account data.

R5.2 **No settlement-service sponsorship.** No lender, mortgage broker, title or escrow company, home warranty company, insurer, or other provider of settlement services may pay for, discount or subsidize a subscriber's seat, subscription, leads, advertising or features, directly or indirectly, where any part of the value is given in exchange for, or with an understanding of, referrals of settlement-service business. The Service will not accept or apply any such payment. A marketing arrangement between a subscriber and such a provider is outside the Service and is the subscriber's own responsibility.

R5.3 **Vendor presence.** A vendor's presence in a subscriber's vendor list, or a vendor's own vendor seat, is never paid for by the subscriber's referrals.

## R6. Moving between a solo account and a brokerage (new Packet 1 §3.6)

R6.1 **Joining a brokerage.** When a solo subscriber joins a brokerage that subscribes, billing for that agent moves to the brokerage once, prorated, with no period billed twice (`lib/billing/subscriber-billing-handoff.ts::handoffSubscriberBillingToBrokerage`). The agent's own pre-existing contacts remain the agent's unless the agent and the brokerage agree in writing that they move.

R6.2 **Leaving a brokerage.** When an agent leaves a brokerage, leads captured on the brokerage's account stay with the brokerage. A client's open transaction follows the departing agent only with the brokerage's agreement and the client's own written authorization, recorded by reference (`lib/kernel/brokerage-transfer.ts::recordDealMobilityClientAuthorization`). The Service never moves a client's file on the agent's say-so alone.

R6.3 **Personal likeness and voice.** An agent's own face, voice and voice clone are personal to the agent. When the agent leaves, the brokerage may no longer generate new content with them, and the Service revokes the clone from every use the brokerage controlled (`lib/did/voice-consent.ts::revokeClonedVoiceEverywhere`).

## R7. Deactivating a member (new Packet 1 §3.7)

R7.1 A brokerage administrator may deactivate an agent (`app/actions/agent-deactivation.ts::deactivateAgent`). On deactivation: the agent's access ends; the agent's open assignments are reassigned within the brokerage; transaction records stay with the brokerage for the retention period that applies to them (`lib/kernel/document-custody.ts::RETENTION_DEFAULTS`); and R6.3 applies.

R7.2 The deactivated agent may, within `[[DEACTIVATION_EXPORT_DAYS]]` days, ask for a copy of their own personal account data (their profile, their own settings, their own consents). Data that belongs to the brokerage, including leads and client files, is not part of that copy.

## R8. Suspension never switches off consumer protections (merge into Packet 1 §5.9)

While a subscriber is suspended for any reason: unsubscribe and opt-out requests from the subscriber's contacts keep working and keep being honored; privacy requests can still be submitted; messages that need consent are not sent; and records the subscriber must keep by law are kept. Suspension does not delete data. Deletion follows termination only after `[[POST_TERMINATION_RETENTION_DAYS]]` days and only for data no law requires to be kept.

## R9. Platform staff support access (merge into Packet 1 §3.5)

R9.1 Platform staff may view a subscriber's account through the support access tool only to investigate a support request, a suspected security incident, abuse or a legal requirement.

R9.2 A support session is time-limited (`lib/platform/impersonation.ts::IMPERSONATION_TTL_MINUTES`), is read-only unless the investigation requires more, can never do more than the account being viewed could do, and is logged. A subscriber administrator may ask for the log of support sessions on their account.

## R10. Legal text the subscriber publishes (new Packet 1 §6.10)

R10.1 Toward consumers, the subscriber (the brokerage, team or agent) is the business the consumer deals with. The platform supplies templates for consumer terms, privacy notices, consent wording and disclosures. Every template is a starting point, never legal advice, and is shown as held until the owner and qualified counsel approve the exact text.

R10.2 The subscriber is responsible for the consumer-facing legal text it publishes and for any changes it makes to a template.

## R11. Not a broker; commissions are negotiated (merge into Packet 1 §6.1)

R11.1 The platform is a technology provider. It is not a real estate broker, lender, appraiser, title agent, settlement agent or law firm, and it does not give legal, tax or financial advice.

R11.2 Commissions are negotiable between the consumer and the brokerage. The platform does not set, recommend or standardize commission rates. Where the Service shows a commission figure it shows it only as an example or scenario that someone entered, labeled as not an agreed rate (`lib/offers/net-sheet-calc.ts::SELLER_COMMISSION_LABEL`), or as the figure in an executed agreement.

## R12. AI features (merge into Packet 1 §8)

The AI authority schedule (Packet 2) and the AI & Automation Disclosure (draft 06) govern. AI output is a draft until a person approves it where Packet 2 requires approval, and nothing sent to a licensed appraiser may be written by a model.

## R13. Changes to these terms (merge into Packet 1 §24)

The platform will give `[[TERMS_CHANGE_NOTICE_DAYS]]` days' notice of a material change by email to the subscriber's administrators and in the Service, with a link to the new text and a summary of the change. A change never applies to a prepaid term already running unless the law requires it or the change only adds a protection for the subscriber. These terms are governed by `[[GOVERNING_LAW]]` as set in Packet 1.

## Code this draft describes

- `lib/legal/subscription-agreement.ts::agreementContentHash` — the hash recorded with each acceptance.
- `lib/legal/subscription-agreement.ts::templateActivationRefusal` — a draft cannot be activated.
- `lib/auth/resolve-user-role.ts::TENANT_COMMERCE_ADMIN_USER_TYPES` — who may obligate the subscriber to pay.
- `lib/billing/subscriber-billing-handoff.ts::handoffSubscriberBillingToBrokerage` — billing moves once.
- `lib/kernel/brokerage-transfer.ts::TRANSFER_STATUSES` — the states of a departing agent's deal-mobility case.
- `app/actions/agent-deactivation.ts::deactivateAgent` — member deactivation.
- `lib/platform/impersonation.ts::IMPERSONATION_TTL_MINUTES` — support sessions expire.
- `lib/billing/dunning.ts` and `lib/billing/past-due-clock.ts` — failed-payment notices and grace (Packet 1 §5.8).

## Sources (retrieved 2026-12-04)

- Real Estate Settlement Procedures Act §8, 12 U.S.C. §2607 and Regulation X, 12 CFR 1024.14 — statute known; not re-fetched in this lane.
- Restore Online Shoppers' Confidence Act, 15 U.S.C. §8401–8405 — not re-fetched. The FTC's 2024 negative-option ("click to cancel") rule was vacated by a federal court of appeals in 2025 — not re-fetched; counsel to confirm current status.
- California automatic renewal law, Cal. Bus. & Prof. Code §17600 et seq. — not re-fetched.
- E-SIGN Act, 15 U.S.C. §7001 — not re-fetched.

## Questions for counsel

1. Is a clickwrap with the box beside the link, plus the hash record in R3.2, enough to prove assent in `[[GOVERNING_LAW]]` and in the states where most subscribers sit?
2. Does R5.2 state the RESPA §8 bar correctly for a SaaS seat, and should vendor seats paid by lenders or title companies be refused entirely rather than conditioned?
3. Must the solo subscriber's supervising broker sign or consent in the Service (R1.1, R2.1), or is the subscriber's representation enough?
4. Which state automatic-renewal laws apply to a business subscriber, and do R4.1–R4.5 satisfy the strictest one that does?
5. In R6.1, should an agent's pre-existing contacts default to staying with the agent, or must the brokerage's independent contractor agreement decide?
6. Is `[[DEACTIVATION_EXPORT_DAYS]]` a contractual promise the platform should make, or the brokerage's decision?
7. Should R9.2 require notice to the subscriber at the start of each support session, or only a log on request?
