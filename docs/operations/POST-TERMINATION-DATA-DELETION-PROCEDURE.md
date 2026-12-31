# Post-termination data deletion — the manual procedure

**DRAFT — not approved by counsel.** Rebuilt on 2026-12-30 (wave 160, lane LP2) after the machine that held the first version was
lost. Citations below are written from the earlier work and were **not re-read** for this rebuild; counsel confirms each before
anything here is relied on.

## 1. What starts it

Deletion runs only when the account holder asks: the request door on My Profile (`app/actions/support.ts`
`requestAccountDeletion`) records a ticket. Nothing is deleted by the request.

One EXCEPTION to "deletion runs only when the account holder asks": a biometric identifier (voice or face) is not kept after the
purpose for collecting it has ended or after a long inactivity — the likely source is 740 ILCS 14/15(a) (not re-read; counsel to
<<<<<<< HEAD
confirm). This is the one schedule (clearance memo string B-31, built 2026-12-30): the daily retention sweep
(`app/api/cron/likeness-retention` → `lib/did/voice-consent.ts::runLikenessRetentionSweep`) withdraws a voice or face release that
has expired, or whose person has not interacted for 3 years less 30 days, through the same withdrawal doors a person uses. It
deletes the voice samples in the platform's storage, asks the voice provider to delete the voice where a deleter is configured, and
otherwise writes the platform-staff deletion task. A withdrawal whose provider deletion is not confirmed 20 days after it is escalated
once to platform staff. "Interaction" counts the release, the provider check, the owner's last dashboard visit and the last use of
narration in that voice; any other use is not counted, so a release can be withdrawn earlier than the law requires, never later.

How many days after an account ends its data is deleted is **the owner's decision and is not made**. Nothing here sets a number.

**Keep no clock.** Apart from the biometric schedule above, no record is deleted because a retention period ran out: there is no
timer and no scheduled job for any other record. No deletion job exists for any other record.
=======
confirm). Until counsel answers, a person checks this by hand.

How many days after an account ends its data is deleted is **the owner's decision and is not made**. Nothing here sets a number.

**Keep no clock.** No record is deleted because a retention period ran out. There is no timer and no scheduled job. No deletion job
exists.
>>>>>>> 4c4a833dc

Targets for the ticket (`lib/support/support-sla.ts`): acknowledge within 2 business days (weekends skipped, public holidays not),
complete or write why not within 30 calendar days. Platform staff are reminded before and at each target; missing a target never
deletes anything.

The shape — the holder asks, confirms, is told what goes and what the law keeps — follows the owner's reference to the ElevenLabs
account-deletion model. ElevenLabs' current terms were not re-read here.

## 2. Who runs it

Two platform staff: one runs, one checks. The brokerage's staff do not run it.

## 3. Before anything is removed

1. Confirm the requester and the scope on the ticket (one person's account, or the brokerage account).
2. Check there is no unpaid invoice or past-due subscription.
3. Check by hand for a legal hold, a regulator request, a pending dispute or an open privacy request. No field records a legal hold.
4. Export the brokerage's records for them (`lib/platform/tenant-export.ts`). Deleting is not a substitute for handing them over.
5. Voice and avatar FIRST: withdraw cloned-voice and face grants and delete the models at the provider accounts (ElevenLabs, D-ID,
<<<<<<< HEAD
   Simli) while the rows that name them still exist. The withdrawal door deletes the ElevenLabs voice when its deleter is configured
   and records the provider's answer on the grant row; a face, and any voice it could not delete, becomes a platform-staff task. A
   provider delete that fails has no automatic retry: a person repeats it and records the result on the ticket.
6. Only then remove or anonymise database rows. A users row that an acceptance receipt names (packet m1604, when applied) is
=======
   Simli) while the rows that name them still exist. A provider delete that fails has no automatic retry: a person repeats it and
   records the result on the ticket.
6. Only then remove or anonymise database rows. A users row that an acceptance receipt names (packet m1605, when applied) is
>>>>>>> 4c4a833dc
   anonymised, not removed. Read the foreign keys first (`pg_constraint.confdeltype`): several are
   ON DELETE SET NULL, so removing a parent can leave a row with no tenant. **Never delete a `contacts` row**:
   `contact_consent_events.contact_id` is ON DELETE CASCADE (migration 063), so deleting the contact destroys the consent and
   opt-out evidence section 4 keeps. Anonymise the contact's fields and leave the row. `contact_suppression_list` and the platform
   suppression list are kept: an opt-out survives the account.

## 4. What is kept and what goes

| Record | Keep or delete | Why |
|---|---|---|
| Transaction files, agreements, disclosures, trust records | KEEP for the longest rule that applies | 22 TAC 535.2(h) (Texas); Fla. Stat. 475.5015; Cal. B&P 10148 |
| Lead-based paint disclosures (sales and leases) | KEEP | 24 CFR 35.92(c); the lease period runs from the start of the lease |
| Anything under a suit, including one filed late in the period | KEEP until it ends | a late suit extends the period |
| Acceptance receipts | KEEP | proof of what was agreed; append-only |
| Invoices, subscription history, payment records | KEEP | tax and accounting; dispute window |
| Consent and opt-out evidence | KEEP | proof of permission to contact, or of its withdrawal |
| Voice and face models at providers | DELETE (step 5) | the holder withdrew, or the account is closing |
| Profile, preferences, content with no rule above | DELETE | asked for by the holder |

A request for one person's account never removes the brokerage's records.

## 5. How it is evidenced

The ticket carries: who asked, the scope, each check in section 3, each provider deletion and its answer, what was kept and under
which row of section 4, and both staff names. Platform staff close the ticket with the outcome or the reason for refusing; the
closure is written to the action ledger and the requester is told (`app/actions/superadmin/support-console.ts`).

## 6. Not built

<<<<<<< HEAD
A read-only self-service export, a legal-hold field, an inactivity review of anything but voice and face models, an automatic
provider-delete retry, and a verified D-ID delete call.
=======
A read-only self-service export, a legal-hold field, an inactivity review, an automatic provider-delete retry, and a verified D-ID
delete call.
>>>>>>> 4c4a833dc
