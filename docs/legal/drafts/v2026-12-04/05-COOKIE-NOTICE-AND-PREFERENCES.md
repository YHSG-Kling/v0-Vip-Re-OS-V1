> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Cookie Notice and Preference Choices (first-party network address, cookies, browser storage and site-visit tracking)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-05 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published. No cookie page or preference control exists today.

**Relationship to existing text.** Packet 4 Part A §A.6 holds only a variable (`COOKIE_AND_ANALYTICS_DISCLOSURE` there). This draft is the text that variable stands for; on approval Part A §A.6 points here. The privacy notice (draft 04) summarizes this notice and links to it.

**Owner ruling this draft implements (directive §1).** Keep first-party network-address and cookie tracking, with layered disclosure, consent where the law requires it, tenant separation, retention limits, rights requests and category preferences. A cookie notice or a cookie choice is never permission to text or call anyone.

## In plain English

- Our sites remember who you are when you sign in, and count which pages people visit.
- On a brokerage's website, a small script counts your page visits for that brokerage only. It does not follow you to other companies' websites, and the part of a web address after the question mark is thrown away.
- If you later fill in a form on that same website, or scan a QR code from a mailer addressed to you, the brokerage can connect your earlier visits on its site to you.
- If your browser sends a Global Privacy Control signal, none of that linking happens.
- Accepting cookies is never permission for anyone to text or call you.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber whose site shows the notice. | PER-SUBSCRIBER |
| `[[PLATFORM_LEGAL_ENTITY]]` | The platform operator. | OPEN |
| `[[VISIT_LOG_RETENTION_DAYS]]` | How long site-visit records are kept (shared with draft 04). | OPEN |
| `[[SESSION_IDENTIFIER_LIFETIME]]` | How long the site-visit identifier stays in the browser before it is reset. | OPEN — today it has no expiry |
| `[[COOKIE_NOTICE_EFFECTIVE_DATE]]` | Effective date. | PER-PUBLICATION |
| `[[CONSENT_REGION_LIST]]` | Places where analytics or visit-linking needs prior consent (for example, the EU or UK, if served). | OPEN |

## 1. What we use

| Name or kind | Where | What it does | Category | How long |
|---|---|---|---|---|
| Sign-in cookies set by the authentication provider | The platform and client portals | Keep you signed in and protect your session | Strictly necessary | Until you sign out or the session expires |
| Referral cookie (`vip_aff_ref`) | The platform's own website | Records which partner link sent you, so the partner can be credited | Functional | 90 days (`lib/platform/affiliates.ts::AFFILIATE_REF_COOKIE_DAYS`) |
| Hosting provider's web analytics | Every page served by the platform, including brokerage pages it serves | Counts page views and performance in aggregate | Analytics | Set by the provider (see question 3) |
| Site-visit identifier (`_vip` in browser storage) | A brokerage's own website, through the script it installs | Groups one browser's visits to that brokerage's site | Analytics, first-party | `[[SESSION_IDENTIFIER_LIFETIME]]` |
| Identify marker (`_vipid` in browser storage) | Same | Remembers that this browser already sent its form details once, so they are not sent twice | Functional | Same as above |
| Chat visitor identifier (`vip_visitor_id` in browser storage) | A brokerage's chat widget | Keeps one chat conversation together | Functional | Until you clear your browser storage |
| Network (IP) address and browser details | All of the above | Security, fraud prevention, approximate location for the visit record | Collected with each request | Visit records: `[[VISIT_LOG_RETENTION_DAYS]]` days |

The platform's code loads no third-party advertising tag (no social-media pixel and no advertising network script). A brokerage may add its own tags to its own website; those are the brokerage's responsibility and must be listed in its own notice.

## 2. How site-visit tracking works on a brokerage's website

2.1 **One brokerage only.** A visit is recorded only when the website it came from is registered to that brokerage (`lib/lead-intelligence/visitor-site-binding.ts::pageHostRegisteredForTenant`). One brokerage never sees another's visitors.

2.2 **No query strings.** The recorded page address keeps the path and drops everything after the question mark, where search terms, email addresses and tracking codes often sit (`lib/lead-intelligence/visitor-site-binding.ts::privacySafeVisitUrl`).

2.3 **When visits are linked to a person.** A browser's visits are linked to a known person only through something that person did on purpose on that brokerage's site: submitting a form, using a link from an email they consented to receive, or scanning a QR code printed on a mailer addressed to them. A network address, a device trait or a cookie on its own never identifies anyone (`lib/lead-intelligence/visitor-identity-resolver.ts`).

2.4 **Global Privacy Control.** If the browser sends a Global Privacy Control signal, the script sends nothing that could link the visit to a person, and the server records no person-linked visit (`lib/lead-intelligence/visitor-identity-resolver.ts::readGpcSignal`). We treat the signal as an opt-out of sale and sharing for that browser and for any profile we know belongs to it, and the site shows that the signal was honored.

## 3. Your choices (the preference panel)

3.1 **Categories.** A preference panel, reachable from a "Cookie choices" link in every page footer, offers: Strictly necessary (always on, explained); Functional (on, can be turned off); Analytics, including site-visit tracking (on by default only where the law allows it; off until you agree in `[[CONSENT_REGION_LIST]]`); Visit linking (whether a form you submit may link your earlier visits; same default rule).

3.2 **Equal choices.** Where consent is needed, "Accept" and "Reject" are equally easy and equally visible. No box is ticked for you.

3.3 **Remembering your choice.** Your choice is stored in your browser and, if you are signed in, on your account, and applies on that brokerage's sites only.

3.4 **Not a calling or texting permission.** Nothing in this panel, and no acceptance of cookies, is permission to text or call you. That permission is given only through the separate consent boxes on a form (draft 07).

## 4. Rights

You can ask for the visit records linked to you, ask us to delete them, or opt out of their use for advertising, through the privacy request page. You never need to give a phone number to do so (draft 04 §1.8).

## 5. Required product changes before publication

1. A footer link and a preference panel with the categories in §3.1 (no such control exists).
2. An expiry for the `_vip` identifier: today it is created once and kept indefinitely.
3. A visible "Global Privacy Control honored" indicator where the signal is received.
4. A retention job for visit records that enforces `[[VISIT_LOG_RETENTION_DAYS]]`.
5. A gate that keeps analytics and visit-linking off for visitors in `[[CONSENT_REGION_LIST]]` until they agree, if any such region is served.

## Code this draft describes

- `app/layout.tsx` — mounts the hosting provider's analytics on every page.
- `app/api/ref/route.ts` — sets the referral cookie.
- `app/dashboard/admin/visitor-tracking/page.tsx` — the script a brokerage installs (it writes `_vip` and `_vipid`).
- `app/api/track/pixel/route.ts` and `app/api/track/identify/route.ts` — the receiving endpoints.
- `lib/lead-intelligence/visitor-site-binding.ts::privacySafeVisitUrl` and `lib/lead-intelligence/visitor-site-binding.ts::pageHostRegisteredForTenant`.
- `lib/lead-intelligence/visitor-identity-resolver.ts::readGpcSignal`.

## Sources (retrieved 2026-12-04)

- 11 CCR §7025 (opt-out preference signals: treat as an opt-out for the browser and any associated profile; display whether it was processed) — retrieved 2026-12-04 through public summaries.
- California Civil Code §1798.140 (definitions of "sharing" and "cross-context behavioral advertising") — not re-fetched.
- EU ePrivacy Directive Article 5(3) (prior consent for non-essential storage) — not re-fetched; relevant only if EU visitors are served.

## Questions for counsel

1. Does "visit linking" after a form submission (§2.3) require its own opt-in in any state, or is a clear notice at the form enough?
2. Is a first-party analytics script that a brokerage installs on its own site, reporting to the platform, a "service provider" use or "sharing"?
3. What does the hosting provider's analytics store in the browser, if anything, and must it be listed by name? (Its documentation was not re-read in this lane.)
4. Is the referral cookie "functional" or does it need consent anywhere it is used?
5. Is there any market served where analytics must default off?
