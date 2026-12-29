> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Accessibility Statement (platform and subscriber sites)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-10 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published. No accessibility page exists today.

**Relationship to existing text.** No survivor: nothing in `docs/legal` addresses accessibility. This is new. One template serves both the platform's own site and each subscriber's site; the subscriber fills in its own contact details.

## In plain English

- We want everyone, including people with disabilities, to be able to use our sites.
- We aim to meet a recognized accessibility standard, and we say honestly where we have not checked yet.
- If something is hard to use, tell us by email, phone or mail, and we will give you the information another way.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[SITE_OWNER_NAME]]` | The platform or the subscriber publishing the statement. | PER-PUBLICATION |
| `[[ACCESSIBILITY_CONTACT_EMAIL]]` | Where to report a barrier. | PER-PUBLICATION |
| `[[ACCESSIBILITY_CONTACT_PHONE]]` | A phone number for the same (a consumer never has to use it). | PER-PUBLICATION |
| `[[ACCESSIBILITY_POSTAL_ADDRESS]]` | A postal address for the same. | PER-PUBLICATION |
| `[[ACCESSIBILITY_RESPONSE_BUSINESS_DAYS]]` | How quickly a report is answered. | OPEN |
| `[[CONFORMANCE_TARGET]]` | The standard aimed at (for example, the Web Content Accessibility Guidelines version 2.2, level AA). | OPEN |
| `[[CONFORMANCE_STATUS]]` | "Not yet assessed", "Partially conformant" or "Conformant" — only an assessment may change it. | OPEN — "Not yet assessed" today |
| `[[LAST_ASSESSED_DATE]]` | Date of the last assessment, if any. | OPEN |
| `[[STATEMENT_DATE]]` | Date of this statement. | PER-PUBLICATION |

## Statement

**Our commitment.** `[[SITE_OWNER_NAME]]` wants its websites, client portals and forms to be usable by everyone, including people who use screen readers, keyboard-only navigation, magnification, captions or voice control.

**Standard.** We aim to meet `[[CONFORMANCE_TARGET]]`. Status: `[[CONFORMANCE_STATUS]]` (last assessed `[[LAST_ASSESSED_DATE]]`).

**What we do.** Our design system is checked automatically for color contrast. Contacts can tell us how they prefer to be communicated with, including accessibility needs, and those preferences travel with their record. Forms label every field and do not rely on color alone to show an error.

**What may not work well yet.** Some content comes from others and may not meet the standard: listing photos and descriptions supplied by listing services, embedded maps, documents prepared by other parties (such as disclosure forms and closing documents), and signing pages hosted by electronic-signature providers. Videos made with digital avatars may not yet have captions on every platform where they are posted.

**Another way to get the information.** If any part of our site or a document is hard to use, contact us at `[[ACCESSIBILITY_CONTACT_EMAIL]]`, `[[ACCESSIBILITY_CONTACT_PHONE]]` or `[[ACCESSIBILITY_POSTAL_ADDRESS]]`. Tell us what you were trying to do and how we can reach you. We answer within `[[ACCESSIBILITY_RESPONSE_BUSINESS_DAYS]]` business days and will provide the information or service another way, such as by phone, in person, or in an accessible document.

**Reasonable accommodation.** If you have a disability and need us to change a rule, policy or practice in order to buy, sell or rent a home with us, you may also ask under the fair housing laws (draft 09).

This statement was written on `[[STATEMENT_DATE]]`.

## Rules for publication

1. `[[CONFORMANCE_STATUS]]` may say "Conformant" or "Partially conformant" only after an assessment by a qualified reviewer, and the date must be shown. Until then it says "Not yet assessed". Never claim conformance that has not been measured.
2. The statement is linked from every page footer and from every form.
3. Reports through the contact methods are logged and answered; the log is reviewed by the owning manager.

## Code this draft describes

- `scripts/ui-palette-contrast-guard.ts` — the automated contrast check.
- `app/components/contact/AccessibilityPreferencesCard.tsx` — contacts' accessibility preferences.

## Sources (retrieved 2026-12-04)

- Americans with Disabilities Act, Title III (public accommodations), and the U.S. Department of Justice's 2024 rule for state and local government websites (adopting WCAG 2.1 level AA for those entities only) — not re-fetched.
- Web Content Accessibility Guidelines 2.2 (W3C Recommendation) — not re-fetched.
- Fair Housing Act reasonable accommodation provisions, 42 U.S.C. §3604(f)(3)(B) — not re-fetched.

## Questions for counsel

1. Which standard should `[[CONFORMANCE_TARGET]]` name, given that no technical standard is adopted for private businesses' websites under Title III?
2. Does publishing "Not yet assessed" increase litigation risk compared with publishing no statement, and how should that be weighed against honesty?
3. Is the subscriber or the platform responsible for barriers in the platform-built pages a subscriber publishes, and should Packet 1 allocate that?
