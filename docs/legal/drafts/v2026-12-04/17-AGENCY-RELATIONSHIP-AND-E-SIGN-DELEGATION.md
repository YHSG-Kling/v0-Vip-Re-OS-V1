> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Agency Relationship Status and Electronic-Signature Delegation (relationship labels, consumer e-sign consent, who may send for signature)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-17 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not shown to anyone.

**Relationship to existing text and code.** No legal draft covers these. The product already decides whether a representation relationship is active (`lib/kernel/compliance/active-representation.ts::hasActiveRepresentation`), blocks a transaction without an agency disclosure (the `agency_disclosure` check in `app/actions/transaction-compliance.ts`), and requires an agent to approve the exact revision of a document a coordinator prepared before it goes to signers (`lib/esign/addendum-signature-rules.ts::AGENT_REVIEW_STATES`). This draft states the rules those implement and supplies the consumer-facing text they lack. State-required agency disclosure forms are the state's own forms and are never replaced by text from this file.

## In plain English

- The app always shows what your relationship with the brokerage is: not yet working together, working together without representation, or represented under a signed agreement.
- Representation starts only with a signed agreement, and your state's agency disclosure form is given to you as your state requires.
- Before you sign anything electronically, you are told you can ask for paper and how to withdraw your consent to electronic records.
- An assistant or coordinator may prepare documents, but your agent must approve the exact version before it is sent to you. Nobody signs for you.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber. | PER-SUBSCRIBER |
| `[[LICENSING_STATE]]` | The state whose agency rules apply. | PER-TRANSACTION |
| `[[STATE_AGENCY_DISCLOSURE_FORM]]` | The state-required agency disclosure form and when it must be given. | PER-STATE — counsel |
| `[[STATE_RELATIONSHIP_TYPES]]` | The relationship types the state recognizes (for example, buyer's agent, seller's agent, transaction broker, designated agency, dual agency). | PER-STATE — counsel |
| `[[CONSUMER_CONTACT_EMAIL]]` | Where a consumer asks for paper copies or withdraws e-sign consent. | PER-SUBSCRIBER |
| `[[PAPER_COPY_POLICY]]` | Whether and how paper copies are provided, and any charge. | PER-SUBSCRIBER |

## Part A — Relationship status

A.1 **Labels the product shows the consumer and the agent.**

| Status | Plain label | When |
|---|---|---|
| Prospect | "Not yet working together" | A lead or contact with no agreement |
| Customer | "Working together — no representation" | The brokerage provides services but has no representation agreement |
| Client — buyer | "Represented buyer — signed agreement on file" | A written buyer agreement is active |
| Client — seller | "Represented seller — signed listing agreement on file" | A written listing agreement is active |
| Other state type | The state's own name for it, from `[[STATE_RELATIONSHIP_TYPES]]` | As the state recognizes |

A.2 **Rules.** (1) Representation is shown only where a signed agreement is on file; the product's gate decides (`lib/kernel/compliance/active-representation.ts::hasActiveRepresentation`). (2) `[[STATE_AGENCY_DISCLOSURE_FORM]]` is delivered as the state requires, and the transaction cannot advance without it. (3) Where one brokerage represents both sides, the product requires the informed written consent the state requires before showing a dual or designated relationship. (4) Before an agent tours a home with a buyer, the product prompts for a written buyer agreement that states the compensation and that it is negotiable (industry practice for listing-service participants since August 2024). (5) Automated messages never describe a relationship that the status does not support.

A.3 **Proposed consumer text (relationship card).** "Your relationship with `[[BROKERAGE_LEGAL_NAME]]`: [status label]. Representation starts only when you sign a written agreement. You will receive `[[LICENSING_STATE]]`'s agency disclosure as state law requires. Commissions and fees are negotiable."

## Part B — Consumer consent to electronic records and signatures

B.1 **When.** Before the first document that the law requires to be given to a consumer in writing is delivered electronically, the consumer sees the disclosure below and agrees electronically in a way that shows they can open the documents.

B.2 **Proposed disclosure.** "You may receive documents about your transaction with `[[BROKERAGE_LEGAL_NAME]]` on paper instead. `[[PAPER_COPY_POLICY]]`. If you agree to electronic records, your agreement covers the documents for this transaction. You can withdraw it at any time by emailing `[[CONSUMER_CONTACT_EMAIL]]`; withdrawing does not affect documents already signed. To open and keep the documents you need a device with an up-to-date web browser and a PDF reader. Tell us if your email address changes. By selecting Agree, you confirm you can open the sample document shown."

B.3 **Record.** The consent, its version and the hash of the disclosure text shown are recorded with the transaction.

## Part C — Who may prepare, send and sign

C.1 **Preparing and proposing.** A transaction coordinator or assistant in the brokerage may prepare a document and propose sending it.

C.2 **Approving the exact version.** The responsible agent must approve the exact revision, parties, recipients and terms before it is sent; the approval is bound to a digest of that revision, so any change needs a new approval (`lib/esign/addendum-signature-rules.ts::AGENT_REVIEW_STATES`). Signers are chosen from the transaction's parties, and a send without the required signers is refused (`lib/esign/addendum-signature-rules.ts::planAddendumSignatureRouting`).

C.3 **Signing.** Each party signs for themselves. No user may sign for a client, and the product offers no "sign on behalf" action. A party who acts under a power of attorney does so outside the product's default path, after the brokerage reviews the authority.

C.4 **Counterparties.** A signer address for the other side's agent is used only after it is verified, to prevent documents being redirected to an impostor.

C.5 **AI.** No signature request is sent by an AI manager without the agent approval in C.2.

## Code this draft describes

- `lib/kernel/compliance/active-representation.ts::hasActiveRepresentation`
- `lib/esign/addendum-signature-rules.ts::planAddendumSignatureRouting`
- `lib/esign/dispatch-packet.ts` — the signature dispatch.
- `lib/offers/commission-disclosure.ts::validateCommissionDisclosure` — compensation disclosure checks.

## Sources (retrieved 2026-12-04)

- E-SIGN Act, 15 U.S.C. §7001(c) (consumer consent to electronic records) and the Uniform Electronic Transactions Act as adopted by the states — not re-fetched.
- State agency disclosure statutes and commission rules — vary by state; not re-fetched. `[[STATE_AGENCY_DISCLOSURE_FORM]]` and `[[STATE_RELATIONSHIP_TYPES]]` are for counsel.
- The 2024 change in listing-service practice requiring written buyer agreements before touring — industry practice; not re-fetched.

## Questions for counsel

1. Which states served require the agency disclosure at first substantive contact rather than at agreement, and must the product show it earlier than A.2(2) does?
2. Does a chat assistant's conversation with a prospect count as "substantive contact" for those states?
3. Is B.2 sufficient under E-SIGN §7001(c), including the "reasonably demonstrates" step?
4. Should C.3 permit a documented power-of-attorney path in the product at all?
