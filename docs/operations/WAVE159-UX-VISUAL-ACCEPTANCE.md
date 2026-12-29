# Wave 159 — UX and visual acceptance

**Status: FILLED by lane 159O2 (PASS 2) on 2026-12-07, with what the lane reports say was rendered and looked at.** PASS—RENDERED here means a person or lane looked at the image or page and said so in its report. Lane 159O2 looked at no image itself and rendered nothing; every row is carried from a lane report, and the images live in the scratchpad artifact folders those reports name, not in the repository. Every render below is a COMPONENT or FIXTURE render with SIMULATED inputs, never the running application against a real session and database. The running-app acceptance (the gate for lane 159N) has NO report on file at this date, so it is NOT RUN here and the release row PREVIEW LIVE VERIFIED stays NOT MET.

## 1. What was rendered, and how

| Lane | What | Tool | Inputs | Looked at |
|---|---|---|---|---|
| 159K1 | the shell, menu per role, scope chip and seven route pairs, before and after | `scripts/wave159-k1-screens.ts` | component render, labelled "Component render, not a live app"; placeholder search, menu and bell | 42 PNGs (7 route pairs at 1440, 834 and 390 wide, before and after); 0 with sideways scroll |
| 159K3 | seller plan with video, anonymous scan, two persona guides, relationship card, compliance tab (draft collapsed and expanded) | component render plus axe-core 4.11.4 through the installed Chromium | fixtures | 27 images (3 widths by 9 scenarios) and 21 accessibility renders; first run found 2 rule failures (`button-name`, `aria-progressbar-name`), fixed, re-run 0 violations on 21 |
| 159A0 | the officer correction card and dialog, the stale and receipt states, the agent and coordinator menus as controls | `scripts/wave159-a0-render.ts` (42 checks), the real card and dialog from the real server answers | the lane's simulated server | each image looked at; `INDEX.txt` has a line per image |
| 159S | the document editor mid-edit at desktop and 390, the exported PDF (pdftoppm) and PNG | the real component against SIMULATED doors | three fixture brands (Harborline, Cedar & Stone, Lumen Bay) | all looked at; each autosaved ("Saved, revision N") with no page errors |
| 159D | two tenants, two sellers and two buyers: listing deck, booklet, box-kit insert, net sheet, buyer consultation deck, chapter email | `render-159d.mts` | SIMULATED, listed in `MANIFEST-SIMULATED.txt` | each inspected; QR decoded from each PDF (canary 46) |
| 159V | 15 chapter clips and the full presentation for two differently branded fixtures | a real local Remotion render at 640 by 360 | SIMULATED avatar (ffmpeg test source), tone narration and a placeholder photo; no provider called | nine frames named in the report; ffprobe h264 and aac, full presentation 1,230 frames |

## 2. Desktop screens

The 1440-wide renders are the 159K1 route pairs, the 159K3 surfaces, the 159A0 officer dialog, and the 159S editor. What looking found and fixed (from the reports): the reason label split into two columns at 390 in the officer dialog; the compliance draft panel overflowed its table cell because shadcn table cells do not wrap (now wrapping, capped in width). Evidence word: PASS—RENDERED for components; NOT RUN for the running app.

## 3. Mobile screens

The 390-wide renders are the same surfaces. Rows from the reports: the page never scrolls sideways on any of the 42 K1 or the K3 renders; on a phone the compliance table scrolls inside its own box. Known artifact of the harness (159K1): at 390 the fixed bottom navigation appears mid-page because a full-page capture unrolls the layout. Evidence word: PASS—RENDERED for components; NOT RUN for the running app on a phone.

## 4. Seller and buyer documents (each marked SIMULATED or REAL)

| Document | Marked | Notes |
|---|---|---|
| listing deck, leave-behind booklet, box-kit insert, net sheet, buyer consultation deck, chapter email (159D) | SIMULATED, every file name carries the word | the box is the owner's seven named pieces, each a rendered PDF (OC-30); paid print needs all seven approved by a person plus a provider and a budget |
| the editor's exported PDF and PNG (159S) | SIMULATED | fixture brands only; no reference subscriber's name, colour, font, photo or words appears (OC-27) |
| the pre-listing video presentation (159V) | SIMULATED inputs, REAL render | the video is a real local render of fixture content |
| any document on a real tenant, with a real seller or buyer | none | REAL documents were NOT produced; no live database was used |

## 5. Video probes

The Remotion probe (159V) rendered 15 chapter clips (2.05 seconds each) and the full presentation (41.05 seconds, 1,230 frames) for two branded fixtures; audio mean level minus 31.0 dB. Stated limits from the report: the render ran at 640 by 360 to fit the machine, and it predates the last layout change (a type-unit and bullet-offset change that is the same picture in pixels but was not re-rendered). D-ID and ElevenLabs are OWNER-HELD, so no avatar or narration was made by a provider. The Remotion licence tier is an owner decision.

## 6. What was not rendered

- The running application (`next dev` or a build) against a real session: NOT RUN in every lane, because a build and a dev server were forbidden to the lanes. The acceptance-gate ledger for lane 159N is a placeholder until that lane reports.
- Any real provider output (avatar, cloned voice, print, mail): NOT RUN; no paid call was made (see `WAVE159-PROVIDER-MATRIX.md`).
- The header search, user menu and notification bell in the K1 renders are placeholders; the font is the system fallback.
- The 159K1 guard does not render the header or the drawer (they use client hooks); it judges the page-context and scope-chip functions and the source.
- Surfaces changed by lanes that wrote no render script: NOT PROVEN by this document.
- Images are not stored in the repository, so a person reading this file cannot open them; the scratchpad folders named in the lane reports hold them for the integrator.
