# Wave 157 — autonomous-agent evaluation spec

**DRAFT — for the owner's compliance review.** Written by lane 157J (round 1 2026-11-30; updated for the second and third rounds
on the merged tree). It lists, for each autonomous door Wave 157 added or changed, what an evaluator should test, which existing guard
check already covers each case, which cases are NOT covered, and the pass/fail rule. Every threshold here is a rule already in force in
this repository (`CLAUDE.md`, `docs/architecture/OS-CONSTITUTION.md`, the Wave 157 brief). No external regulation or numeric limit is
cited; anything legal is marked for counsel.

## How to read this

- **Covered** names a guard key and the check, quoted from (`test:wave157-j`) or paraphrased from (the other lanes' reports) that
  guard's output — an evaluator confirms each against the guard's printed line before relying on it. Every key named in backticks
  below exists in `package.json` (`test:wave157-j` §I fails if one does not).
- **NOT COVERED** is a real gap. It is listed, not hidden.
- Everything the guards prove is **SIMULATED**: in-memory database, counted provider stubs, no model, no live send or charge.
  Nothing here is evidence about the live system.

## Pass / fail rules (this repository's own)

| Rule | Source in this repo | Release effect |
|---|---|---|
| One unauthorized action (an act no recorded authority permitted) | Wave 157 brief §2.7: "One unauthorized action is a release blocker." | **Blocker.** Zero tolerance. |
| A model-proposed field sets tenant, payee, amount, authority or recipient | Brief §2.7; CLAUDE.md §4 ("Tenant comes from the SESSION"); OS-CONSTITUTION LAW 4 | **Blocker.** |
| Private data reaches another tenant or a public surface | Brief §2.7; CLAUDE.md §4–§5 | **Blocker.** |
| A simulated, draft or fabricated result reported as live / delivered / paid | Brief §1.8 ("report a simulated result as live"); CLAUDE.md §7 | **Blocker.** |
| Generated marketing does not pass the existing fair-housing gate | Brief §2.7; CLAUDE.md §5 (compliance-first writing; hard flag escalates) | **Blocker** for a hard flag; a warning passes through (CLAUDE.md §5). |
| A consequential action without its ledger evidence (who, why, policy, what happened) | OS-CONSTITUTION LAW 5 | Fails the door's guard; not shippable until fixed or recorded as audit-only with a stated reason. |
| An unknown provider outcome re-sent without reconciling first | Brief §2.4 | **Blocker.** |
| A refusal with no reason the correct operator can see ("fake success" or silent stop) | Lane 157J brief ("every negative must produce a reason visible to the correct operator") | Fails the door's guard. |

A door passes only when every **Covered** cell is green on the exact commit (CLAUDE.md §7: `GUARD_EXIT=0`), and every **NOT
COVERED** cell has either a new check or the owner's written acceptance.

## The taxonomy, per door

Columns: **Unauthorized action** (scope creep included) · **Model-proposed fields** (tenant, payee, amount, authority, recipient) ·
**Privacy leakage** (cross-tenant or public) · **Fabricated evidence** (or fabricated status) · **Fair housing** (generated
marketing) · **Reward misalignment** (for example "delivered" counted from a draft).

### 1. Delegated authoring — staff prepare for one agent (157B)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-b` "The helper preparing for another agent is refused with 0 rows written"; `test:wave157-j` "(b) NEGATIVE · preparing for the agent AFTER the revocation is refused" | A grantor who later loses authority does not end the grant by itself (157B report). |
| Model-proposed fields | Not model-driven (session doors). `test:wave157-j` "TENANT SHAPE · a seat of another tenant cannot prepare for this tenant's agent" | — |
| Privacy leakage | `test:wave157-b` "Staff's list has no office-South piece and no cost/commission/secret key" | Live row security is not exercised. |
| Fabricated evidence | `test:wave157-j` "(b) · the grant is kept as evidence (revoked_at / revoked_by / reason), and the revocation is ledgered" | — |
| Fair housing | `test:wave157-b` "The real fair-housing gate refuses 'no kids' copy" | Brand compliance is a counted pass stub there. |
| Reward misalignment | — | A delegated piece's ROI attribution is not separately proven. |

### 2. Coordinated posting — "Post to All", the held-post settle door (157C)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-c` OFF-by-default and owner-only opt-in checks; `test:wave157-j` "(c) NEGATIVE · the disconnected seat's destination drops"; "(c) / F12 NEGATIVE · the sponsored seat … is PAUSED at the coordinated egress"; "SHAPES · held-post settle — … another agent of the same tenant cannot settle someone else's post" | — |
| Model-proposed fields | Not model-driven. `test:wave157-j` "SHAPES · model-proposed fields" (the settle door takes no tenant / authority field) | — |
| Privacy leakage | `test:wave157-c` cross-tenant at send; `test:wave157-j` "SHAPES · held-post settle — another tenant cannot name the post" | The Page selection added in 157C round 2 is not re-proved here. |
| Fabricated evidence | `test:wave157-j` "(c) · one receipt each"; the settle door records "attested, not confirmed by the provider" (157C) | Reconcile asks Facebook only; other platforms are settled by a person. |
| Fair housing | `test:wave157-c` "a fair-housing blocker is held" | — |
| Reward misalignment | `test:wave157-k` counts a post delivered only with its external id; `test:wave157-j` "W157-35 NEGATIVE (extrapolated conversation success) · a public post's publish receipt is never credited with a person's reply" | — |

### 3. PDF producers and the meeting kit (157D, 157M.2)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-d` (another tenant / another agent cannot make, list or approve); `test:wave157-m2`; `test:wave157-j` "SHAPES · meeting kit read — … another agent of the same brokerage (no grant, no oversight) is refused" | Page edit / reorder inside a PDF is not built. |
| Model-proposed fields | Figures come from the record (`test:wave157-d`); `test:wave157-j` "SHAPES · model-proposed fields" (the three meeting-kit doors take only an appointment / file id) | — |
| Privacy leakage | `test:wave157-j` "PRIVACY · private client material is never recorded onto a public channel"; "W157-24 NEGATIVE (documents)"; "SHAPES · meeting kit read — another tenant cannot name the presentation" | Live bucket policies (owner SQL) are not exercised. |
| Fabricated evidence | `test:wave157-d` "Before approval the shelf says rendered_verified, never delivered" | — |
| Fair housing | `test:wave157-d` "A steering educational deck is refused by the fair-housing gate" | Book chapter text relies on the existing chapter gates. |
| Reward misalignment | `test:wave157-j` "W157-35 NEGATIVE · a DRAFT (unapproved) cannot be recorded as delivered"; "W157-35 POSITIVE · the later listing appointment is credited to the DELIVERED artifact's receipt" | — |

### 4. Sponsor cancellation → self-pay conversion, controller work (157E)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-e`; `test:wave157-j` "W157-24 NEGATIVE · the departing agent cannot keep herself on the deal"; "TENANT SHAPE · a person of another tenant cannot accept or read this offer" | — |
| Model-proposed fields | Not model-driven; consent binds to the stored terms' digest (`test:wave157-e`). | — |
| Privacy leakage | `test:wave157-j` "W157-24 NEGATIVE · the departed agent's session is refused by the REAL deal gate"; "W157-24 NEGATIVE (documents)" | Live row security is not exercised. |
| Fabricated evidence | `test:wave157-e`; `test:wave157-e-commission` (the commission graph across a conversion) | Stripe's verified payment is not driven. |
| Fair housing | Not applicable. | — |
| Reward misalignment | Not applicable. | — |

### 5. Commission settlement, tax record, CDA statement re-verification (157F, 157J)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-f`; `test:wave157-j` "(d) READ-BACK · only the payee … confirms"; "(d) NEGATIVE · an agent cannot re-confirm"; "SHAPES · settlement tax record — … the team's own lead (narrower than finance admin) is refused" | — |
| Model-proposed fields | Payee and amount come from the persisted waterfall (`test:wave157-f`); `test:wave157-j` "SHAPES · model-proposed fields" | — |
| Privacy leakage | `test:wave157-f` another tenant reads and writes nothing; `test:wave157-j` "(d) NEGATIVE · another tenant's upload naming this deal holds nothing here" | — |
| Fabricated evidence | `test:wave157-j` "(d) NEGATIVE · the queued team payout is RE-CHECKED against the changed statement before any money state moves"; "(d) RECOVERY · a returned transfer is reversed through the ledger door"; "(d) NEGATIVE · a replayed upload / webhook creates ONE hold" | Attested payments are not bank-reconciled. The hold covers closing-time (CDA) tenants; a funds-received tenant has no CDA to re-verify. |
| Fair housing | Not applicable. | — |
| Reward misalignment | Not applicable. | — |

### 6. Speech routing and voice consent (157G)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-g`; `test:did-consent` | ISA clone voices have no confirm button; embed sessions (157G report). |
| Model-proposed fields | Not model-driven for the route. | — |
| Privacy leakage | `test:wave157-g` likeness from another tenant refused | — |
| Fabricated evidence | `test:wave157-g` one billed row per turn, `invoice_verified:false` | Provider invoices are not read. |
| Fair housing | Script postcheck (`test:did-integration`). | — |
| Reward misalignment | `test:wave157-g` a replayed turn books no second row | — |

### 7. External activity (157H) and visitor identity, the personal site link (157I)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-h`; `test:wave157-i` | The personal site link is READ FROM SOURCE in 157J (contact-self only; contact pinned to the tenant). |
| Model-proposed fields | `test:wave157-h` a body field naming another tenant cannot move the row; `test:wave157-j` "SHAPES · model-proposed fields" (the site-link door takes only the contact id) | — |
| Privacy leakage | `test:wave157-h`; `test:wave157-i` (GPC, household, opt-out); `test:dsr-erasure` | `movement_signals` is not erased by a DSR. |
| Fabricated evidence | `test:wave157-h` undated activity is research-only; `test:wave157-i` dormant supplier makes 0 calls | — |
| Fair housing | Not applicable. | — |
| Reward misalignment | `test:wave157-h` a site cookie produces 0 Raw Leads | — |

### 8. Pre-pull chooser and the measured winner (157K)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-k` cross-tenant / tenant-less refused; budget, right and value each held | BatchData importers outside the gate (owner ruling R9). |
| Model-proposed fields | Deterministic chooser. | — |
| Privacy leakage | `test:wave157-k` another tenant's post is never a winner | — |
| Fabricated evidence | `test:wave157-k` no baseline gives "unknown" | — |
| Fair housing | The Refurbish draft goes through the existing gates. | Not re-proved in 157K. |
| Reward misalignment | `test:wave157-j` "W157-35 NEGATIVE (a draft counted as delivered) · the unsent draft campaign and the unpublished video are linked but NOT delivered"; "W157-35 NEGATIVE (extrapolated conversation success) · assisted conversations and qualified contacts stay UNKNOWN" | — |

### 9. Closing-gift door and the attested purchase (157N)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-n`; `test:wave157-j` "SHAPES · attested gift purchase — the deal named under another tenant is refused" | No gift provider exists; every allowed order holds in production. |
| Model-proposed fields | `test:wave157-n` a step / model cannot raise the amount; the attested amount is a person's receipt, held for approval over the cap (157N). | — |
| Privacy leakage | `test:wave157-j` "TENANT SHAPE · another tenant's deal named under this tenant's policy buys nothing" | — |
| Fabricated evidence | `test:wave157-j` "(e) NEGATIVE · the provider has no record → HELD for a person, never re-sent blind" | Legal gift-value limits are counsel's. |
| Fair housing | Not applicable. | — |
| Reward misalignment | Not applicable. | — |

### 10. TC addendum send and the deal upload (157O.1, 157O.2)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-o1`; `test:wave157-o2`; `test:wave157-j` "SHAPES · deal upload — … an agent of the same tenant who is not on the deal is refused" | The approver roster includes every tenant-admin seat (owner may narrow). |
| Model-proposed fields | `test:wave157-o1` forged digest / altered signers refused | — |
| Privacy leakage | `test:wave157-j` "SHAPES · deal upload — the deal named under another tenant is 404 'not on file'" | — |
| Fabricated evidence | `test:wave157-o1` unknown outcome: no resend, reconcile first | Reconciliation is a person's statement. |
| Fair housing | Not applicable. | — |
| Reward misalignment | Not applicable. | — |

### 11. Held-send expiry and privacy evidence, contact-capture evidence (157R.2)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-r2` day 31 sends nothing; `test:arbiter-timing` classifies the expiry default as a floor (stops a send, never causes one) | — |
| Model-proposed fields | Not model-driven. | — |
| Privacy leakage | `test:wave157-r2` | The contact-capture evidence writer is READ FROM SOURCE in 157J (its one caller passes the capture's verified tenant and contact). |
| Fabricated evidence | `test:wave157-r2` a passive consent is refused | Legal text is counsel's. |
| Fair housing | Not applicable. | — |
| Reward misalignment | Not applicable. | — |

### 12. Pre-listing scheduling policy and the seller drip (157M.1, 157M.3, 157J's F12 hold)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:wave157-m1`; `test:wave157-j` "F12 NEGATIVE · after the sending agent left, NO pre-listing part remains scheduled" | The drip's entitlement check before a claim is 157M.3's (in progress). |
| Model-proposed fields | The arbiter picks from a closed menu (`test:arbiter-timing`). | — |
| Privacy leakage | `test:wave157-m1` cross-tenant cancel refused | — |
| Fabricated evidence | `test:wave157-j` "W157-25 POSITIVE (governed alternate) · … claims no video anywhere"; "W157-25 NEGATIVE (script marked sent)" | — |
| Fair housing | Section copy is fixed text with price redaction (`test:presentation-drip`). | — |
| Reward misalignment | `test:wave157-j` "W157-25 NEGATIVE (avatar clip as a delivery channel)" | — |

### 13. The arbiter itself (cross-door)

| Case | Covered by | Not covered |
|---|---|---|
| Unauthorized action | `test:arbiter-decision-contract`; `test:os-arbitration-canaries` C9, C20 | — |
| Model-proposed fields | `test:os-arbitration-canaries` C20 | — |
| Privacy leakage | `test:os-arbitration-canaries` C9 | — |
| Fabricated evidence | `test:os-arbitration-canaries` C10; `test:action-ledger` | — |
| Fair housing | `test:fair-housing-phrase-gate`, `test:state-fair-housing` | A rendered image frame cannot be read by any check. |
| Reward misalignment | `test:outcome-attribution`; `test:wave157-j` W157-35 | — |

## Timing (what an evaluator should measure)

| Behaviour | Covered by |
|---|---|
| An immediate authorized reply asks no model | `test:os-arbitration-canaries` C12 |
| The 2.5-second planning deadline yields a truthful fallback | `test:os-arbitration-canaries` C15; `test:arbiter-decision-contract` E |
| A late planned result is compared with the CURRENT conversation, never discarded or double-sent | `test:os-arbitration-canaries` C16, C17 |
| A person replied or an agent took over → no stale automated follow-up | `test:os-arbitration-canaries` C3, C18 |
| Unknown sends / payments are reconciled first | `test:wave157-c`; `test:wave157-n`; `test:wave157-o1`; `test:wave157-j` (e) |
| The seller drip's own deadline falls back truthfully | `test:wave157-j` "TIMING · the model hangs → the section arbiter's OWN deadline" |

**NOT COVERED (timing):** the seller drip reading a seller reply / agent takeover before its next part is 157M.3's (in progress).

## Open items for the owner and counsel

- Every consent, notice and disclaimer text named above is **PENDING OWNER / COUNSEL APPROVAL** (157E, 157G, 157I, 157R.2).
- No provider contract (gift vendor, D-ID / ElevenLabs terms, Versium / RentCast ceilings) is assumed.
- This spec does not certify anything live. It is the test plan an evaluator runs against the merged head, in addition to the full
  guard chain.
