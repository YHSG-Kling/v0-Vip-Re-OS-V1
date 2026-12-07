# Wave 159 — the register of owner items (2026-12-07)

**What this is.** The integrator's running list of what is really the OWNER's in Wave 159, copied into the repository on
2026-12-07 by lane 159O (PASS 1) from the integrator's scratch list, so the owner sheet can be checked against it.
`WAVE159-OWNER-ACTION-SHEET.md` must name every row below whose status is **OPEN** (`test:wave159-o` fails otherwise).
PASS 2 refreshes this register from the final lane reports.

**How to read a row.**
- **Status OPEN** — a decision or an action only the owner (or counsel, or a vendor contract the owner signs) can give.
  It is on the owner sheet.
- **Status RESOLVED** — the owner ruled; the ruling is named. No longer a question.
- **Status ENGINEERING** — work an agent or the integrator can do without the owner. It is NOT an owner step, and it is not on
  the owner sheet as one. It is listed here so nothing is lost.
- **Exposure / spend** — the integrator's ranking for the owner's priority: **High** = a cross-tenant or privacy exposure that
  needs only two tenants; **Medium** = a narrower exposure or a held feature; **Low** = convenience. Spend names a published
  price only where a lane read one, with its date; otherwise "none" or "unknown".
- **Safe behaviour until the owner acts** — what the product does today. Every one of these is what the code or the database
  does now, read from the lane report named; none is a live end-to-end proof.

Nothing here was read from the live database by lane 159O. The live facts are lane 159B's read of 2026-12-07
(`WAVE159-LIVE-SECURITY-READBACK.md` §8) and the lane reports named in each row.

## Open, engineering and informational items

| ID | Lane | The decision or action, in plain English | Safe behaviour until the owner acts | Exposure / spend | Status |
|---|---|---|---|---|---|
| OI-01 | 159B | Close the five private document buckets to their owners (readback R-1). | No customer document is stored there: 0 objects on 2026-12-07. Nothing may be stored before the After read. | High / none | OPEN |
| OI-02 | 159B | Add the listing-media tenant-folder RESTRICTIVE policies (R-2). | Listing photos stay uploadable by any signed-in seat into any folder; no private material belongs in that bucket. | High / none | OPEN |
| OI-03 | 159B | Run the held §R.6 packet on the five deal tables (R-3), and rule on its transaction-coordinator arm first: the held text gives a `tc` seat tenant-wide reach, which conflicts with OC-5 (assigned deals only). | The five tables held 0 rows on 2026-12-07. Code doors check the deal; the database policy does not yet. | High / none | OPEN |
| OI-04 | 159B | Approve and run m1348 — three more deal tables take a row only onto a deal the writer is on (R-4). | Staged, not run. The three tables held 0 / 1 / 0 rows on 2026-12-07. | High / none | OPEN |
| OI-05 | 159B | Approve and run m1347 — an opt-out keeps where it came from and is never erased (R-5). | Staged, not run. The opt-out row survives; its origin is set to nothing if the brokerage is deleted. 0 rows on 2026-12-07. | Medium / none | OPEN |
| OI-06 | 159B | Link the four portal seed seats to their Contacts (R-6). | The four seats are unlinked and see no portal Contact. | Medium / none | OPEN |
| OI-07 | 159B | Office scope at the database (R-7): no packet exists yet; office scope lives in application code only. Decide whether to anchor offices on deals, vendors and agreements so a policy can name them. | No live tenant had two offices on 2026-12-07; the application resolver narrows reach. | Medium / none | OPEN |
| OI-08 | 159B | Default TRUNCATE grants (R-8): `anon` holds TRUNCATE on 809 of 813 public tables and `authenticated` on 810 (read 2026-12-07). Decide on a revoke sweep. | The public API exposes no TRUNCATE and no public function names it. | Medium / none | OPEN |
| OI-09 | 159B | Accept or roll back each of the six Wave 158 migrations the integrator applied on 2026-12-03 without prior approval: m1201, m1202, m1241, m1261, m1291, m1346. | Each is additive; every table they touch held 0 rows on 2026-12-07. | Medium / none | OPEN |
| OI-10 | 159B | Run (or authorize) the two-tenant live negative checks with real sessions. | NOT RUN. Every two-tenant proof in Wave 159 is simulated in the lane guards. | High / none | OPEN |
| OI-11 | 159G | Two active platform Apify rows name a Google Trends scraper actor that has never run and would run once an Apify key exists: switch them off, or rule that they may run. | No Apify key exists, so nothing runs. | Medium / unknown | OPEN |
| OI-12 | 159G | Reddit stays (OC-25), but linking a Reddit handle to a real identity through PeopleDataLabs (names, e-mails, phones at likelihood 6) is a guess the gate forbids. The precise question is pending in the lane report. | The safe default from the 159G follow-up: no identity is attached from a handle. | High / unknown | OPEN |
| OI-13 | 159E2 | Tenants without a postal address or a licence number are refused marketing sends; `SECRETS_ENCRYPTION_KEY` is required. Confirm the refusal, and set the key (sheet step 8). | Marketing send refused in words for such a tenant. | Medium / none | OPEN |
| OI-14 | 159A2 | The TCPA dashboard's reach; whether grant-only administrators and deal mobility keep their reach. | The code takes the narrower reading. | Medium / none | OPEN |
| OI-15 | 159A0b | A tenant with no plan tier is no longer treated as solo (fail closed). Name the default for an untiered tenant. | Untiered tenants are refused the tiered features. | Low / none | OPEN |
| OI-16 | 159A1 | Three money decisions and a partners-meeting side effect (vendor earnings tier, office broker billing reach, who may verify a client fee they entered) — see the 159A1 report. OC-2, OC-10 and OC-11 answer part of it; PASS 2 names what is left. | The code takes the narrower reading. | Medium / none | OPEN |
| OI-17 | 159A3 | May an approver of the agent type override an approval? | Refused. | Low / none | OPEN |
| OI-18 | 159M / 159V | Video and avatar: the AI label versus the wave 56 AvatarPIP ruling; the Remotion licence tier; the Simli key, plan and face slots; the turn-relay key; the simli-client upgrade. | No paid render or avatar session runs; the features read held. | Medium / Simli plans $0–$249 a month (published, read 2026-12-04); Remotion from $100 a month (read 2026-12-03) | OPEN |
| OI-19 | 159L | Cookie categories: four or three; counsel's sign-off of the exact words of every subscriber legal document (OC-24). | Every legal document is a versioned draft and reads OWNER-HELD. | High / counsel fees unknown | OPEN |
| OI-20 | 159H | The provider pilot: Versium terms in writing, PropertyRadar partner rights, county recorder feeds, and the pilot's dollar cap ($250 is a recommendation only). | No paid call; every provider door without a recorded contract refuses. | Medium / Versium $0.05 a record, PropertyRadar Solo $119 a month (published, read 2026-12-04) | OPEN |
| OI-21 | 159C | Pending: the 159C follow-up report had not arrived when this register was copied. PASS 2 fills this row. | — | unknown | OPEN |
| OI-22 | 159A4 | May an office broker run the coordinated-posting settings for their own office? | Refused to the office broker. | Low / none | OPEN |
| OI-23 | 159A4 | Approve and run the video-templates tenant-library packet (m1351). | Template writes stay platform-only. | Low / none | OPEN |
| OI-24 | 159A0 | Approve and run m1349 — every owner of record holds a recorded tenant leadership grant (OC-1). | 0 rows would be written today (no live owner of record without a grant on 2026-12-07); new tenants record the grant in code. | Medium / none | OPEN |
| OI-25 | 159A0 | Approve and run m1350 — a human ISA is assigned a Contact by name (OC-5). | A human ISA is refused in words until it runs. | Medium / none | OPEN |
| OI-26 | 159T | Approve and run m1361 — the contact type is one of four, and the AI ISA defaults ON for new settings rows (OC-14, OC-15). | The live database still accepts eight contact types; the code reads the four. | Medium / none | OPEN |
| OI-27 | 159K2 | G159-13 is PARTIAL: the trigger, topic and usage tables are empty live, so every proof is simulated. Real proof needs a tenant with content — the owner names or authorizes one. | Simulated proofs only. | Low / none | OPEN |
| OI-28 | 159E1 | Counsel: the exact consent words; whether functional cookies get an off switch; the visit-linking default. | The unbundled consent version is a draft; regulated sends stay held on drafts. | High / counsel fees unknown | OPEN |
| OI-29 | carried (Wave 158 step 7) | Set `SECRETS_ENCRYPTION_KEY` in every deployed environment. | No provider secret can be stored sealed. | High / none | OPEN |
| OI-30 | carried (Wave 158 steps 8, 9) | Counsel sign-offs and provider licences, contracts and dollar caps carried from the Wave 158 sheet. | Held in code; no paid call. | High / per provider table | OPEN |
| OI-31 | carried (Wave 158 step 11) | The build machine, the render hosting and the custom domain. | No deployment exists. | Medium / Vercel pricing unknown | OPEN |
| OI-32 | carried (Wave 158 step 12) | Authorize and run the manual E2E on the certified Wave 159 commit. | NOT RUN. | Medium / provider budget zero | OPEN |
| OI-33 | carried (Wave 158 step 13) | The first preview and the smoked customer journeys. | No deployment exists. | Medium / unknown | OPEN |
| OI-34 | carried (Wave 158 step 14) | The public release decision. | NOT MET. | — | OPEN |
| EN-01 | 159A4 | MX-4 waits for the assigned-TC rule of 159A0 (a TC off the deal can update a Contact through the copilot); the revoked-staff-grant negative test is NOT RUN. | Held in code. | Medium / none | ENGINEERING |
| EN-02 | 159T | 159T could not type-check its changes (out of memory at 3 GB); the integrator's whole-project type-check covers it. Social DM stubs (Twitter / Meta / LinkedIn) are not wired to enrichment. | — | Low / none | ENGINEERING |
| EN-03 | 159A4 | Two files shared the number m1347 (159B's opt-out packet and 159A4's video-templates packet). CLOSED 2026-12-07: the video-templates file is m1351; every Wave 159 packet has its own number (the integrator holds the allocation). | Neither file is applied (no migration-history row for either, read 2026-12-07). | Low / none | ENGINEERING |
| IN-01 | 159E1 | 4 of 4 live contacts flagged `tcpa_consent` hold no consent record (seed data, read 2026-12-07). After the fix they are unreachable by automated call or text until evidence exists — the intended outcome. | Unreachable by automated call / text. | — | INFORMATION |

## Resolved by the owner on 2026-12-07 (ADDENDUM / RESUME-BRIEF OC numbers)

| ID | Lane | What was asked | The ruling | Status |
|---|---|---|---|---|
| RS-01 | 159A0 | Does a `broker_owner` without a grant see only their own deals? | OC-1: tenant-wide, with the grant recorded automatically. | RESOLVED |
| RS-02 | 159A2 | Are compliance and the transaction coordinator tenant-wide? | OC-4: compliance writes within scope; OC-5: a TC reaches assigned records only. | RESOLVED |
| RS-03 | 159A0b | Compliance writes, lead-desk enrichment, the office broker's voice board, the audio link's life. | OC-4, OC-17, OC-8, OC-9 (48 hours). | RESOLVED |
| RS-04 | 159A3 | TC / ISA refused; compliance sending campaigns; the buyer agreement per location. | OC-5, OC-4, OC-13. | RESOLVED |
| RS-05 | — | Do tours belong to the deal coordinator? | OC-12: the Shopping manager. | RESOLVED |
