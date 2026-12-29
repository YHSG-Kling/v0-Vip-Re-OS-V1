> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Data Processing Addendum — Supplement (service-provider terms, opt-out signals, automated decisions, voice data, access roles, breach response) and the subprocessor list

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-11 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not offered to any subscriber.

**Relationship to existing text (extend the survivor).** The data processing addendum is Packet 4 Part B (`docs/legal/PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md`). This supplement adds clauses to it; each names the Part B section it joins. On approval the clauses are merged into Part B and this file is retired with a tombstone naming Part B.

**The subprocessor list is not restated.** It stays Packet 4 Part C, which `scripts/legal-packets-guard.ts` (arm H) holds to the code's own provider registries so it can never name a vendor the code does not use. This supplement adds no vendor. Advertising platforms that receive hashed identifiers at a subscriber's direction are recipients the subscriber chooses (Part C §C.2), not subprocessors.

## In plain English

- The brokerage decides what happens to its clients' information; the platform follows its instructions and does not sell or reuse it.
- When a consumer opts out, the platform applies it everywhere that brokerage's data is used.
- The platform helps the brokerage with assessments and explanations the new automated-decision laws require.
- If there is a security incident, the platform tells the brokerage quickly, says what happened, and helps it tell the people affected.
- Two security statements in the current draft are held back until the tenant-isolation work is finished and proven.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[INCIDENT_NOTICE_HOURS]]` | Hours to notify a subscriber of a confirmed incident (Packet 4 variable). | OPEN |
| `[[INCIDENT_UPDATE_HOURS]]` | Interval between updates while an incident is open. | OPEN |
| `[[BREACH_COST_ALLOCATION]]` | Who bears notification and remediation costs when the platform caused the incident. | OPEN |
| `[[SUBPROCESSOR_NOTICE_DAYS]]` | Notice before a new subprocessor (Packet 4 variable). | OPEN |
| `[[CROSS_TENANT_AGGREGATE_USE]]` | The permitted de-identified, aggregated use across subscribers (Packet 1 variable). | OPEN |
| `[[ASSESSMENT_ASSIST_DAYS]]` | Days the platform has to supply information for a subscriber's risk or impact assessment. | OPEN |
| `[[COMPLIANCE_CERTIFICATION_CADENCE]]` | How often the platform certifies it understands and complies with the service-provider restrictions. | OPEN |

## S1. Service-provider restrictions (joins Part B §B.2)

S1.1 Platform processes Subscriber Personal Information only for the business purposes in the Agreement and Part B §B.3, and will not: sell or share it; retain, use or disclose it for any purpose other than those purposes, including any commercial purpose of its own; retain, use or disclose it outside the direct business relationship with Subscriber; or combine it with personal information it receives from or on behalf of another person or that it collects itself, except as the law permits a service provider to do and except for `[[CROSS_TENANT_AGGREGATE_USE]]` on information that is de-identified.

S1.2 Platform will comply with the privacy laws that apply to it as a service provider, contractor or processor, give the same level of protection those laws require, and notify Subscriber if it determines it can no longer meet its obligations. Subscriber may take reasonable steps to stop and remediate unauthorized use. Platform certifies its understanding of these restrictions `[[COMPLIANCE_CERTIFICATION_CADENCE]]`.

S1.3 Platform binds every person who processes Subscriber Personal Information to confidentiality, and binds each subprocessor by written contract to obligations no less protective, with the processor terms the state laws require (duty of confidentiality, deletion or return at the end, information needed to show compliance, cooperation with assessments, and flow-down to sub-subprocessors).

## S2. Opt-out requests and opt-out preference signals (joins Part B §B.7)

S2.1 When a consumer opts out of sale or sharing, of targeted advertising, or of profiling, or sends a Global Privacy Control signal that the Service receives, Platform applies the opt-out to all of that consumer's information it processes for Subscriber, including the decision whether identifiers may be sent to an advertising platform.

> **Drafting note (not contract text).** `lib/ads/audience-eligibility.ts::isAudienceUploadEligible` does not consult an opt-out of sale or sharing or the signal today. S2.1 cannot be offered until it does (lane report, cross-lane item).

S2.2 An opt-out recorded for one of Subscriber's agents or teams applies across all of Subscriber's agents and teams (`lib/kernel/compliance/check-suppression.ts::checkSuppression`).

## S3. Automated decisions and assessments (new Part B §B.7A)

S3.1 Platform will give Subscriber, within `[[ASSESSMENT_ASSIST_DAYS]]` days of a request, the information about the Service's automated tools that Subscriber reasonably needs for a risk assessment, data protection assessment or impact assessment, or to answer a consumer's request for an explanation or human review of an automated decision: what the tool does, what inputs it uses, what it does not use (protected characteristics and stand-ins for them), how a person can review and override it, and how its outputs are recorded.

S3.2 Platform will not change an automated tool in a way that adds a protected characteristic, a stand-in for one, or a new category of sensitive information to its inputs without notice to Subscriber.

## S4. Voice and likeness data (new Part B §B.3A)

S4.1 An agent's voice recordings, consent recordings, images and the models built from them are collected from the agent by the Service with the agent's written consent (draft 06, Part B). Platform holds them under its own privacy notice (draft 04, §2.5) and uses them only for the uses the agent switched on, in content Subscriber and the agent approve.

S4.2 Subscriber may not instruct Platform to create a voice or likeness model of anyone other than the consenting agent, and may not keep using a model after the agent withdraws consent or leaves Subscriber.

## S5. Who can access what (joins Part B §B.5)

S5.1 **Inside Subscriber.** Subscriber's administrators (`lib/auth/resolve-user-role.ts::TENANT_ADMIN_USER_TYPES`) control exports, deletions and privacy-request fulfillment. Leads belong to Subscriber and are visible to its lead desk (`lib/auth/lead-visibility.ts::LEAD_DESK_USER_TYPES`); agents see contacts assigned to them; lenders, vendors and contacts see no financials except their own; commission figures are shown to the agent for their own deals and to the team lead for the team's deals.

S5.2 **Inside Platform.** Staff reach a Subscriber's data only through the audited support tool (Packet 1 §3.5; draft 02 R9).

## S6. Security incidents (joins Part B §B.8)

S6.1 **Notice.** Platform notifies Subscriber's administrators within `[[INCIDENT_NOTICE_HOURS]]` hours of confirming an incident affecting Subscriber Personal Information, and updates them at least every `[[INCIDENT_UPDATE_HOURS]]` hours while it is open.

S6.2 **Content.** Each notice states, as far as known: what happened and when; the categories and approximate number of people and records affected; what Platform has done to contain it; what Subscriber should do; and a contact. A notice is not an admission of fault.

S6.3 **Consumer and regulator notices.** Subscriber, as the business, decides on and gives the notices the law requires to consumers and regulators, unless it asks Platform to send them on its behalf. Platform supplies the facts and the evidence record (`lib/kernel/action-ledger.ts::withActionLedger` records who did what, why, and with which tool and provider).

S6.4 **Costs.** Where the incident resulted from Platform's breach of this Addendum, `[[BREACH_COST_ALLOCATION]]`.

S6.5 **Law-enforcement delay.** Notice may be delayed only where a law-enforcement agency requests delay in writing, and only for as long as it does.

## S7. Security statements held until tenant isolation is proven (Part B §B.6 and Part F)

Part B §B.6's first row ("Tenant isolation in the database") and Part F (the cross-tenant isolation statement) describe the intended design. The integrator's open-loop record lists confirmed defects in which one tenant's request could read or write another tenant's records. Until those defects are closed and the tenant-isolation release gate is met, neither statement may be offered to a subscriber, published on a trust page, or given in a security questionnaire. No security certification is claimed.

## S8. Subprocessor changes (joins Part B §B.4)

Platform gives `[[SUBPROCESSOR_NOTICE_DAYS]]` days' notice before a new subprocessor processes Subscriber Personal Information. Part C is the list; it is derived from the code's own registries and changes only when the code does.

## Code this draft describes

- `lib/ads/audience-eligibility.ts::isAudienceUploadEligible` — the advertising upload gate S2.1 depends on.
- `lib/kernel/compliance/check-suppression.ts::addSuppression` — the opt-out record.
- `lib/privacy/contact-pii-redaction.ts::contactRedactionPatch` — deletion by redaction.
- `lib/platform/impersonation.ts::IMPERSONATION_TTL_MINUTES` — support access expiry.
- `lib/did/voice-consent.ts::revokeClonedVoiceEverywhere` — withdrawal of a voice model's uses.

## Sources (retrieved 2026-12-04)

- California Consumer Privacy Act regulations, 11 CCR §7050–7051 (service-provider and contractor contract terms) and the 2026 regulations on risk assessments and automated decision-making technology — retrieved 2026-12-04 through public summaries; not read in full.
- Colorado's 2026 automated-decision act (deployer and developer duties, effective January 1, 2027) — retrieved 2026-12-04.
- Texas Data Privacy and Security Act, Tex. Bus. & Com. Code ch. 541 (processor duties) — retrieved 2026-12-04.

## Questions for counsel

1. Does S1.1's aggregate-use carve-out fit the service-provider exception for improving services, given the cross-tenant defects in S7?
2. Is the platform a "developer" under the Colorado act for any tool it supplies, and what disclosures would S3 then need to include?
3. Is S4 consistent with the platform being the business for agents' voice data while the brokerage controls the content made with it?
4. Is it acceptable to keep S7 in the supplement itself (disclosing that isolation statements are held), or should the statements simply be removed until the gate is met?
5. Who should give consumer breach notices when the brokerage cannot be reached?
