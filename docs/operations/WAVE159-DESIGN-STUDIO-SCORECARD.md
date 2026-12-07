# Wave 159 — Design Studio scorecard: Xara vs Canva vs first-party

Lane 159S (OC-29, gate G159-11). Written 2026-12-07.

**How to read a cell.**
- **PUBLISHED** means the vendor's own public page says it. The cell gives the URL and the date the page was read.
- **UNKNOWN** means no public page that could be read says it.
- **FIRST-PARTY** means our own code. The cell names the file and the proof.

**What these cells do not use.**
- No account was opened, no sales call was made and nothing was bought.
- No price is guessed.
- No user or tenant data went to any vendor.

**Pages read on 2026-12-07.**
- canva.dev/docs/connect — reached.
- canva.dev/docs/connect/autofill-guide — reached.
- canva.dev/docs/button — reached.
- xaraxone.com/xara-api — reached.
- canva.com/pricing — **refused with HTTP 403**, so every Canva price below is UNKNOWN.
- canva.com/button — **refused with HTTP 403**.

## Verdict

**The first-party Design Studio is the editor.**

- **Vendor editors stay out.** Neither vendor editor is integrated. `vendorEditorGate` (`lib/design-studio/design-store.ts`) refuses every call while the `DESIGN_STUDIO_VENDOR_EDITOR` flag is off, which is the default. With the flag on, it still refuses, because no vendor is contracted.
- **No vendor key exists in code.** None can reach the browser either.
- **The Canva Button is not built against.** The owner's ruling calls the Canva Button retired, and nothing here uses it.
  - That ruling is not confirmed by a public page. canva.dev/docs/button, read 2026-12-07, still describes the Button in the present tense and gives no retirement date.
  - The ruling stands either way.

## Scorecard

| Question | Xara (API / embedded editor) | Canva (Connect API) | First-party Design Studio |
|---|---|---|---|
| What it is | PUBLISHED: "Embed our customizable WYSIWYG editor into your platform", described as "a fully white-label WYSIWYG editor" ([xaraxone.com/xara-api](https://www.xaraxone.com/xara-api/), 2026-12-07) | PUBLISHED: "The Canva REST APIs let you integrate Canva's capabilities into your own web apps and platforms" — upload assets, create designs for users to edit, export them back ([canva.dev/docs/connect](https://www.canva.dev/docs/connect/), 2026-12-07) | FIRST-PARTY: an editor in the Content & Channel Command Center (`app/dashboard/marketing/studio/components/design-studio-editor.tsx`) over one document schema (`lib/design-studio/design-document.ts`) |
| Price | PUBLISHED: "Xara API pricing is custom" (xara-api page, 2026-12-07). No figure is published. | UNKNOWN: canva.com/pricing refused (HTTP 403) on 2026-12-07 | FIRST-PARTY: no per-seat or per-export vendor fee. It runs on pdf-lib and sharp, which are already dependencies. |
| Plan needed for brand templates / autofill | UNKNOWN | PUBLISHED: "Be on a Canva plan that includes Autofill, such as Canva Pro, Canva Teams, or Canva Enterprise" ([autofill guide](https://www.canva.dev/docs/connect/autofill-guide/), 2026-12-07) | FIRST-PARTY: the tenant brand kit (`resolveBrandContext`) and tenant templates (`saveDesignAsTemplate`) for every seat with the studio feature |
| Authentication | UNKNOWN on a public page. The owner's PDF names an API key, but that is not public. | PUBLISHED: OAuth 2.0 bearer token, with scopes `design:content`, `brandtemplate:content`, `asset` and others (autofill guide, 2026-12-07) | FIRST-PARTY: the session. Tenant comes from `getAgentContext`, then the studio feature gate, then the service client (`designDoor`, `app/actions/marketing-studio.ts`). |
| Documentation | PUBLISHED: "provided through the Xara API team as part of the onboarding process" (xara-api, 2026-12-07) | PUBLISHED: public docs at canva.dev. Preview APIs are "not finalized and we don't recommend them for use in production" (connect, 2026-12-07). | FIRST-PARTY: in-repo; the guard `scripts/wave159-s-guard.ts` |
| Sandbox | PUBLISHED: "a custom sandbox environment … as part of the onboarding process" (xara-api, 2026-12-07) | UNKNOWN | FIRST-PARTY: an in-memory proof that writes real PDF and PNG bytes |
| Export formats | PUBLISHED: "PDF, Word, PPT, and image files" (xara-api, 2026-12-07) | PUBLISHED: export of finished designs back to your system (connect, 2026-12-07). The format list was not on the page read. | FIRST-PARTY: a print PDF (bleed, TrimBox and BleedBox, the embedded Inter face, vector QR) and a PNG (150 dpi for print, native pixels for screen) |
| Print bleed and low-resolution refusal | UNKNOWN | UNKNOWN | FIRST-PARTY: 0.125 in bleed; a photo under 150 ppi refuses the print PDF (guard §R) |
| Locked compliance imprint (brokerage, License #, the EHO mark, disclaimers by piece type) | UNKNOWN | UNKNOWN. Brand templates exist, but no lockable compliance block is described on the pages read. | FIRST-PARTY: one imprint per page that cannot be hidden, unlocked, covered or removed, and must carry the exact disclaimer set (guard §N) |
| Rights on every image | UNKNOWN | UNKNOWN | FIRST-PARTY: only the tenant's own rights-recorded media. The rights are stamped by the server from the record, and a pasted URL or a no-rights photo is refused (guard §N). |
| Tenant isolation | UNKNOWN | UNKNOWN. Isolation would be per Canva account, outside our tenant model. | FIRST-PARTY: every read and write is pinned to the session tenant. Another tenant's design, media, listing or QR code is refused (guard §N). |
| Data leaves the platform | Yes, by design (an embedded vendor editor) | Yes, by design: assets are uploaded to Canva | No |
| Template licensing | UNKNOWN | UNKNOWN for marketplace templates (pricing and licence pages not reachable) | FIRST-PARTY: 23 original templates, each tagged `origin: first-party`, `author: lane 159S`. Each has an empty photo slot. No marketplace design was copied (canary 50). |
| Status here | Dormant (wave 158H). Behind a flag that is OFF. | Not integrated. Behind the same flag. | Live in the Command Center |

## What would change the verdict

A vendor would be worth a second look only if all three of these were true:
- a public or contracted price is on record;
- its editor can hold a locked, uncoverable compliance block;
- a server-side credential that never reaches the browser is offered.

Even then, the vendor would be an option inside the Design Studio, never a replacement for it. Law 1 applies: extend before replacing.
