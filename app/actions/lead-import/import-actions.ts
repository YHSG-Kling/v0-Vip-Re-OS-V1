'use server'

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from '@/lib/supabase/service'
import { createClient } from '@/lib/supabase/server'
import { captureContact } from '@/lib/contact-pipeline/contact-capture'
import { routeUnknownToNotes, CANONICAL_CONTACT_FIELDS } from '@/lib/data-steward/field-steward'
import { normalizeRowEnums, NORMALIZABLE_ENUM_FIELDS } from '@/lib/data-steward/value-normalizer'
import { aiMatchEnumValues, aiMatchKey } from '@/lib/data-steward/ai-value-matcher'
import { KernelEvent } from '@/lib/kernel/events'
import { emitKernelEvent } from '@/lib/kernel/emit'
import { getAgentContext } from '@/lib/identity/get-agent-context'
// WAVE 159 (lane 159T, OC-14): the ONE contact-type mapping — an imported "Investor" / "PCS" / "Relocation" column carries
// its PERSONA onto the contact (the type itself is decided by captureContact's same mapping; one of the four or not set).
import { classifyContactType, importRowPriorCloseVerdict, importRowCloseUnproven, LIFETIME_CUSTOMER_TYPE, PARTNER_ROUTED_TAGS } from '@/lib/contact-types'
// WAVE 159 (lane 159T, R2B-06): the seat gate derives from the EXISTING rosters (never a restated list) and the merge reach is the
// ONE contact reach primitive.
import { LEAD_DESK_USER_TYPES } from '@/lib/auth/lead-visibility'
import { assertCanActOnContact } from '@/lib/auth/contact-access'
import { CAPTURE_MERGE_WITHHELD, CAPTURE_ROUTED_TO_PARTNER } from '@/lib/contact-pipeline/contact-capture'
import { staffConsentAttestation } from '@/lib/contact-pipeline/staff-consent-attestation'
// WAVE 159 DEC 22 (lane RF, owner §4): a "Referral" row is classified from its own evidence, and a referred person runs THE ONE
// governed referral workflow (direct book → the referrer's agent's contact; general → a brokerage lead), never the partner tag.
import { classifyImportReferral, importReferrerInBook, recordReferral } from '@/lib/referrals/referral-record'

/** The receipt action createImportRecord leaves; runImport proves the import's owner by it (tenant + user + import id). */
const IMPORT_CREATE_ACTION = 'lead_import.import.create'

/**
 * WAVE 159 (lane 159T, R2B-06 — P0) — WHO MAY IMPORT. Both exports below are PUBLIC HTTP ENDPOINTS ('use server'); they used to
 * admit any session whose context carried a tenant — a client-portal seat, a vendor seat — which then created contacts in the tenant,
 * merged onto ANY agent's contact, and spent AI on every call. The seat must be tenant staff that may add contacts:
 *   · the lead desk / admin tier — LEAD_DESK_USER_TYPES (lib/auth/lead-visibility.ts: the tenant admin roster minus
 *     compliance_officer, plus isa) — for a brokerage's lists;
 *   · an agent with an agents row — for THEIR OWN contacts (the import's owner hint is their agents.id, and a dedupe match on a
 *     contact outside their reach is never written — see runImport).
 * Never a contact, vendor or lender seat; a compliance officer is not an importer; a read-only impersonation never writes.
 * OWNER-HELD: "may an agent import at all, or only the lead desk?" — the safe default above admits an agent for their own book.
 */
function importSeatRefusal(ctx: Awaited<ReturnType<typeof getAgentContext>>): string | null {
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return 'Unauthorized'
  if (ctx.isImpersonating && ctx.impersonationMode !== 'full') return 'A read-only support session cannot import.'
  const t = String(ctx.userType ?? '').trim().toLowerCase()
  if (LEAD_DESK_USER_TYPES.has(t)) return null
  if (t === 'agent' && ctx.agentId) return null
  return 'Your seat cannot import contacts. Nothing was read, written or spent.'
}

// TOMBSTONE (R2B-07): importedConsentClaim — the import's copy of the staff-attestation seam — moved onto the ONE seam,
// lib/contact-pipeline/staff-consent-attestation.ts staffConsentAttestation (159E1 wires its `claim`; nothing here decides consent).

// Common column names from other CRMs' exports (kvCORE, Follow Up Boss, Lofty/Chime,
// BoomTown, Zillow, generic spreadsheets) → our canonical field set. Matching is by the
// exact header AFTER the user's field-map remap, so these cover rows whose fieldMap
// left source-flavored keys in place. Anything that still doesn't match lands in notes.
const IMPORT_FIELD_ALIASES: Record<string, string> = {
  'First Name': 'first_name', firstName: 'first_name', fname: 'first_name',
  'Last Name': 'last_name', lastName: 'last_name', lname: 'last_name',
  'Email Address': 'email', Email: 'email', email_address: 'email',
  Phone: 'phone', 'Phone Number': 'phone', 'Mobile Phone': 'phone', 'Cell Phone': 'phone',
  mobile_phone: 'phone', cell: 'phone',
  'Home Phone': 'phone_secondary', 'Secondary Phone': 'phone_secondary', 'Work Phone': 'phone_secondary',
  Address: 'address', 'Street Address': 'address', street_address: 'address', address1: 'address',
  City: 'city', State: 'state', Province: 'state',
  Zip: 'zip_code', zip: 'zip_code', 'Zip Code': 'zip_code', 'Postal Code': 'zip_code', postal_code: 'zip_code',
  'Mailing Address': 'mailing_address', 'Mailing City': 'mailing_city',
  'Mailing State': 'mailing_state', 'Mailing Zip': 'mailing_zip', 'Mailing Postal Code': 'mailing_zip',
  // Enum-ish classification columns — VALUES are normalized to our canonical
  // vocabulary by the Data Steward (tier-1 synonyms, then one batched AI match).
  'Type': 'contact_type', 'Contact Type': 'contact_type', 'Lead Type': 'contact_type',
  'Category': 'contact_type', contact_type: 'contact_type',
  'Temperature': 'lead_temperature', 'Lead Temperature': 'lead_temperature',
  'Rating': 'lead_temperature', 'Priority': 'lead_temperature', lead_temperature: 'lead_temperature',
  'Financing': 'lender_status', 'Lender Status': 'lender_status',
  'Pre-Approval': 'lender_status', 'Pre Approval Status': 'lender_status', lender_status: 'lender_status',
  'Preferred Contact': 'preferred_channel', 'Preferred Contact Method': 'preferred_channel',
  'Contact Method': 'preferred_channel', 'Best Way to Reach': 'preferred_channel',
  preferred_channel: 'preferred_channel',
}

// ─── processImportRows ────────────────────────────────────────────────────────
//
// ── NOT EXPORTED (CLAUDE.md §4, 2026-09-01) ──────────────────────────────────
// This file is `'use server'`, so an export here is a PUBLIC HTTP ENDPOINT. This
// is the internal bulk worker, not a door: its ONE call site is :~275 in THIS
// file, the gated import action that owns the auth check. Its own signature
// still shows why it should never have been exported — `brokerageId` and
// `agentUserId` are accepted and DELIBERATELY IGNORED because they used to be
// trusted, which let any signed-in user bulk-create contacts in any brokerage
// (§4: tenant from the SESSION). Lowered to module-private so the parameters
// cannot be re-trusted by a future caller that is not this file.
async function processImportRows(params: {
  /** WAVE 159 (R2B-06): the VERIFIED seat and the CLAIMED import — runImport gated both before calling; never a body value. */
  verified: { brokerageId: string; userId: string; importerAgentId: string | null; importRow: { total_rows: number | null; list_cost_usd: number | string | null; file_name: string | null } }
  importId: string
  rows: Record<string, unknown>[]
  /** Lane FX-C (owner ruling 1/8): the import's ONE declaration — "These are my past clients — people I closed a sale or purchase
   *  with" — and the previous brokerage it names, if any. Applied only for an importing AGENT's own (non-purchased) list. */
  pastClients?: { declared: boolean; priorBrokerage: string | null } | null
}): Promise<ImportResult> {
  const { brokerageId, importerAgentId, importRow } = params.verified
  const agentUserId = params.verified.userId

  const supabase = createServiceClient()
  const { purchasedListShareUsd, stampPurchasedListCost } = await import('@/lib/lead-import/list-cost-stamp')
  const listShareUsd = purchasedListShareUsd(
    (importRow as { list_cost_usd?: number | string | null }).list_cost_usd == null
      ? null
      : Number((importRow as { list_cost_usd?: number | string | null }).list_cost_usd),
    (importRow as { total_rows?: number | null }).total_rows ?? params.rows.length,
  )

  let created = 0
  let merged = 0
  let failed = 0
  let alreadyInBrokerage = 0
  let consentClaimsNotApplied = 0
  let referralsRecorded = 0
  let referralNeedsClassification = 0
  let lifetimeReviewFlagged = 0
  let lifetimeConverted = 0
  // Wave 159 Dec 22 (lane SP): sphere / referral-partner rows with no business filed in the partner store — not contacts.
  let partnersFiled = 0
  // Lane FX-C (owner ruling 1/8): past clients typed lifetime_customer by an imported prior close, and with-us rows flagged.
  let lifetimeFromPriorClose = 0
  let pastClientRowsFlagged = 0
  const purchasedList = (importRow as { list_cost_usd?: number | string | null }).list_cost_usd != null
  // THE DECLARATION (lane FX-C): it speaks for the importing AGENT ("people I closed with"), so it applies only when the importer has
  // an agents row and the file is not a purchased list (a bought list is nobody's past clients). Otherwise it is not applied, SAID.
  const declaredPastClients = params.pastClients?.declared === true && !purchasedList && !!importerAgentId
  const pastClientsNote = params.pastClients?.declared === true && !declaredPastClients
    ? (purchasedList ? 'The past-clients declaration was not applied: a purchased list is not your past clients.' : 'The past-clients declaration was not applied: it speaks for an agent, and this import was run by a seat with no agent record.')
    : null
  const errorDetails: { row: number; error: string }[] = []

  // ── Pre-pass (Data Steward) ────────────────────────────────────────────────
  // Per row: known/aliased canonical fields map to columns, EVERY unmapped source
  // column is preserved in notes, and enum-ish values (contact_type, temperature,
  // lender_status, preferred_channel) run tier-1 normalization (exact + synonyms).
  // Whatever tier 1 can't resolve is collected across the WHOLE import for ONE
  // batched AI match — never a call per row.
  const prepared = params.rows.map((r) => {
    const { tcpa_consent: _handledConsent, ...routable } = r
    const { mapped, notes } = routeUnknownToNotes(routable, {
      fields: [...CANONICAL_CONTACT_FIELDS, ...NORMALIZABLE_ENUM_FIELDS],
      aliases: IMPORT_FIELD_ALIASES,
    })
    const enums = normalizeRowEnums(mapped)
    return { r, mapped, notes, enums }
  })

  const allUnresolved = prepared.flatMap((p) => p.enums.unresolved)
  // Tier 2 — one batched, vocabulary-validated AI call for the values tier 1 missed.
  // Best-effort: on any failure this returns {} and the import proceeds (raw values
  // stay preserved in notes — nothing blocks, nothing is guessed into a column).
  const aiResolved = await aiMatchEnumValues(allUnresolved, {
    brokerageId,
    userId: agentUserId ?? undefined,
  })

  for (let i = 0; i < prepared.length; i++) {
    const { r, mapped, notes, enums } = prepared[i]
    try {
      const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
      // WAVE 159 (R2B-06): the file's consent cell is the IMPORTER'S CLAIM, never consent (the ONE seam, staffConsentAttestation).
      const consentClaim = staffConsentAttestation(r.tcpa_consent, { userId: agentUserId, door: 'import', fileName: importRow.file_name ?? null, purchasedList })
      if (consentClaim.claimed) consentClaimsNotApplied++

      // Assemble this row's canonical enum values: tier-1 + tier-2(AI). Each
      // transformed value gets an audit line; each still-unresolved value is kept
      // in notes so future reporting/automation never silently loses it.
      const enumValues: Record<string, string> = { ...enums.resolved }
      const auditLines: string[] = [...enums.transforms]
      for (const u of enums.unresolved) {
        const ai = aiResolved[aiMatchKey(u.field, u.raw)]
        if (ai) {
          enumValues[u.field] = ai
          auditLines.push(`${u.field}: imported "${u.raw}" → "${ai}" (AI-matched)`)
        } else {
          auditLines.push(`${u.field}: imported value "${u.raw}" did not match our definitions (preserved here)`)
        }
      }
      // A LIFETIME ASK (wave 159 Dec 22, lane RF — owner §3/§4, with lane CV's capture gate): "Past Client" / "Sold" / "Lifetime"
      // in the type cell (normalizeRowEnums `lifetimeAsk`), or the AI matcher landing on the type, is NOT completed-business
      // evidence. The row is filed with NO type and settled after the capture (lib/kernel/lifetime-conversion.ts
      // settleLifetimeAskOnRecordedClose): the verified-close
      // writer when a recorded closed transaction in this tenant names the person, otherwise the 'lifetime_review' tag.
      let lifetimeAsk: string | null = enums.lifetimeAsk ?? null
      if (enumValues.contact_type === LIFETIME_CUSTOMER_TYPE) {
        lifetimeAsk = lifetimeAsk ?? enums.unresolved.find((u) => u.field === 'contact_type')?.raw ?? LIFETIME_CUSTOMER_TYPE
        delete enumValues.contact_type
        auditLines.push('contact_type: not set to Lifetime Customer — it is set when a closed transaction is recorded for this person')
      }
      // WHO IS WHO IN A REFERRAL ROW (owner §4) — from the row's evidence columns, never from the bare word.
      const referral = classifyImportReferral(r, str(mapped.contact_type), !!enums.held?.contact_type)
      if (referral.role === 'referrer') auditLines.push(`Referral: this person REFERS others (${referral.evidence.join('; ')}) — a relationship, not a referred lead`)
      if (referral.role === 'partner') auditLines.push(`Referral: a referral PARTNER by the row's own evidence (${referral.evidence.join('; ')}) — no agreement or fee is created from it`)
      if (referral.role === 'needs_classification') {
        referralNeedsClassification++
        auditLines.push(`Referral: the row says referral but not who referred whom (${referral.evidence.join('; ')}) — kept and flagged for classification; no type or partner tag guessed`)
      }
      // A SPHERE ROW (wave 159 Dec 22, lane SP — owner: "sphere is only a contact if they buy or sell with us, otherwise they are a
      // partner"). The relayed spelling captureContact will read — a 'Sphere' / 'Friend' / 'Family' / 'SOI' / 'Agent' cell, or the
      // row's own referral-partner evidence — is a relationship ask. The row's OWN evidence of a closing with us (lane FX-C: a
      // with-us signal AND a usable closing date — importRowPriorCloseVerdict below) rides to captureContact as businessEvidence:
      // with it the person stays a contact, keeps the sphere tag and is typed by the imported prior close; without it
      // captureContact files the partner and creates no contact.
      const captureType = referral.role === 'partner' ? 'referral_partner' : (enumValues.contact_type ?? enums.relayed.contact_type ?? null)
      const relationshipTags = classifyContactType(captureType).tags
      const relationshipRow = relationshipTags.some((t) => PARTNER_ROUTED_TAGS.includes(t))
      // Lane FX-B (review P2-4): evidence = an explicit with-us flag AND a usable closing date; never for a referral PARTNER row
      // (its closings are its own production). A public-record sale date or a production count alone is kept and named in the
      // row's note, never taken as business (preserve and flag).
      // Lane FX-C (owner ruling 1/8 — "that would be a contact type lifetime customer"): THE PURE CORE decides every row. With a
      // with-us signal (the declaration, or the row's own Past Client / Bought With Us / Sold With Us flag) AND a usable closing
      // date, the row is an IMPORTED PRIOR CLOSE: captureContact types it lifetime_customer, assigned to the importing agent, with the
      // provenance on contacts.metadata — never a transactions row, never production, never consent. A with-us row whose date is
      // missing, unparseable or future is kept and FLAGGED (the settle step: a recorded close converts, otherwise
      // 'lifetime_review'). A referral PARTNER row is never evidence. No with-us signal → no date column counts.
      const partnerRow = relationshipTags.includes('referral_partner')
      const prior = importRowPriorCloseVerdict(r, { declaredPastClients, declaredPriorBrokerage: params.pastClients?.priorBrokerage ?? null, partnerRow, importingAgent: !!importerAgentId })
      const rowCloseEvidence = prior.kind === 'evidence' ? prior.evidence : null
      const rowCloseUnproven = (relationshipRow || declaredPastClients || prior.kind === 'flag') && !rowCloseEvidence ? importRowCloseUnproven(r, undefined, { declaredPastClients }) : null
      if (rowCloseUnproven) auditLines.push(`${relationshipRow ? 'Relationship' : 'Past client'}: ${rowCloseUnproven}`)
      if (prior.kind === 'evidence') {
        auditLines.push(`Past client: the import records a closing with you on ${prior.closedOn}${prior.side ? ` (${prior.side} side)` : ''}${prior.priorBrokerage ? ` at ${prior.priorBrokerage}` : ''} (${prior.evidence}) — Lifetime Customer by an imported prior close; no transaction of this brokerage is recorded, and it is not consent`)
      }
      if (prior.kind === 'flag') {
        pastClientRowsFlagged++
        lifetimeAsk = lifetimeAsk ?? `past client, ${prior.reason}`
        auditLines.push(`Past client: not typed Lifetime Customer — ${prior.reason}; kept and flagged for review`)
      }
      const combinedNotes = [notes, ...auditLines, consentClaim.note].filter(Boolean).join('\n')
      const channel = enumValues.preferred_channel as 'phone' | 'email' | 'sms' | undefined

      if (referral.role === 'referred_person') {
        // A referred person → THE workflow. Their referrer is a contact only when the name is EXACTLY one contact of the
        // importer's own book (then a direct-book referral to that active agent is an assigned contact at once); otherwise the
        // name is kept as free text and the person is a brokerage lead (general referral). Never consent, never a partner tag.
        const referrerContactId = await importReferrerInBook(supabase, { brokerageId, agentId: importerAgentId, name: referral.referredBy })
        const rec = await recordReferral(supabase, {
          brokerageId, channel: 'import', enteredByUserId: agentUserId, fallbackAgentId: importerAgentId,
          referrer: referrerContactId ? { contactId: referrerContactId } : { name: referral.referredBy },
          referred: { firstName: str(mapped.first_name), lastName: str(mapped.last_name), email: str(mapped.email), phone: str(mapped.phone), phoneSecondary: str(mapped.phone_secondary) },
          referralSource: 'import', notes: combinedNotes || null,
        })
        if (!rec.ok) {
          failed++
          errorDetails.push({ row: i + 1, error: `referral not recorded (row kept for retry): ${rec.reason ?? rec.refused ?? 'unknown'}` })
          continue
        }
        referralsRecorded++
        if (rec.how === 'contact' && rec.referredContactId) {
          created++
          const stamped = await stampPurchasedListCost(supabase, { brokerageId, contactId: rec.referredContactId, shareUsd: listShareUsd, merged: false })
          if (!stamped.ok) errorDetails.push({ row: i + 1, error: `referral contact created; list cost not recorded: ${stamped.error}` })
        }
        continue
      }

      const { action, contactId } = await captureContact({
        brokerageId: brokerageId,
        ownerAgentId: importerAgentId,
        source: 'import',
        first_name: str(mapped.first_name),
        last_name: str(mapped.last_name),
        email: str(mapped.email),
        phone: str(mapped.phone),
        phone_secondary: str(mapped.phone_secondary),
        address: str(mapped.address),
        city: str(mapped.city),
        state: str(mapped.state),
        zip_code: str(mapped.zip_code),
        mailing_address: str(mapped.mailing_address),
        mailing_city: str(mapped.mailing_city),
        mailing_state: str(mapped.mailing_state),
        mailing_zip: str(mapped.mailing_zip),
        // m1361 (lane CT): a RELAY ('sphere' / 'referral_partner' / 'vendor' — normalizeRowEnums' `relayed`) is not a contact_type;
        // captureContact reads it through classifyContactType — a contacts.tags TAG with type NULL, or the vendor refusal.
        // A "Referral" cell is HELD (normalizeRowEnums `held`, owner §4): only the row's evidence of a PARTNER files the tag.
        contact_type: referral.role === 'partner' ? 'referral_partner' : (enumValues.contact_type ?? enums.relayed.contact_type ?? null),
        businessEvidence: rowCloseEvidence,
        // Lane FX-C: the imported prior close (the second lifetime evidence kind) — re-validated by the lifetime gate. The importing
        // agent is the person's source (contacts.source_agent_id), so departure custody keeps the agent's own past clients with them.
        ...(prior.kind === 'evidence' ? {
          importedPriorClose: { importId: params.importId, importerAgentId, closedOn: prior.closedOn, side: prior.side, priorBrokerage: prior.priorBrokerage, withUs: prior.withUs, evidence: prior.evidence },
          creatorUserId: agentUserId,
        } : {}),
        ...(referral.role === 'referrer' || referral.role === 'needs_classification'
          ? { metadata: { import_referral: { role: referral.role, evidence: referral.evidence, import_id: params.importId } } }
          : {}),
        // The persona the imported TYPE cell named ("Investor", "PCS", "Relocation"…) — a persona, never a type (OC-14).
        contact_persona: classifyContactType(str(mapped.contact_type)).persona,
        lead_temperature: enumValues.lead_temperature ?? null,
        lender_status: enumValues.lender_status ?? null,
        preferred_channel: channel ?? null,
        notes: combinedNotes || null,
        // WAVE 159 (R2B-06): an import NEVER sets consent — not on create, not on merge (the merge path upgrades consent and
        // preferred_channel only when the capture carries tcpa_consent: true, which an import now never does).
        tcpa_consent: false,
        tcpa_consent_date: null,
        rawPayload: r,
      }, {
        // MERGE REACH (R2B-06): a dedupe match the importer may not WRITE (another agent's, another team's / office's contact —
        // the ONE reach primitive, assertCanActOnContact intent "write") is NOT merged: the capture throws CAPTURE_MERGE_WITHHELD
        // before touching it, and the row is counted as already in the brokerage — no field of that contact comes back.
        mayMerge: async (existingContactId: string) => (await assertCanActOnContact(existingContactId, { intent: 'write' })).ok,
      })
      if (action === 'created') created++
      else merged++
      // The tenant paid for this row: its share of the list price is TENANT spend
      // (created → the figure; merged → added to what the contact already carries).
      // A refused stamp is a per-row error the summary shows, never a silent $0.
      const stamped = await stampPurchasedListCost(supabase, {
        brokerageId, contactId, shareUsd: listShareUsd, merged: action !== 'created',
      })
      if (!stamped.ok) errorDetails.push({ row: i + 1, error: `contact ${action}; list cost not recorded: ${stamped.error}` })
      // Lane FX-C: did the imported prior close land? (A merge onto a person already typed buyer / seller keeps that type — then the
      // ask is settled like any other below: a recorded close converts, otherwise the 'lifetime_review' flag.) Read, tenant-pinned.
      if (prior.kind === 'evidence') {
        const { data: landed, error: landedErr } = await supabase.from('contacts').select('contact_type').eq('id', contactId).eq('brokerage_id', brokerageId).maybeSingle()
        if (landedErr) errorDetails.push({ row: i + 1, error: `contact ${action}; the imported prior close could not be confirmed (read refused: ${landedErr.message})` })
        if (!landedErr && (landed as { contact_type?: string | null } | null)?.contact_type === LIFETIME_CUSTOMER_TYPE) lifetimeFromPriorClose++
        else lifetimeAsk = lifetimeAsk ?? `past client (${prior.evidence}) — the contact kept another type`
      }
      if (lifetimeAsk) {
        const { settleLifetimeAskOnRecordedClose } = await import('@/lib/kernel/lifetime-conversion')
        const settled = await settleLifetimeAskOnRecordedClose(supabase, { brokerageId, contactId })
        if (settled.outcome === 'converted') lifetimeConverted++
        if (settled.outcome === 'review') lifetimeReviewFlagged++
        for (const w of settled.warnings) errorDetails.push({ row: i + 1, error: `contact ${action}; ${w}` })
      }
    } catch (err) {
      if ((err as { code?: string } | null)?.code === CAPTURE_MERGE_WITHHELD) {
        alreadyInBrokerage++
        continue
      }
      // Lane SP: a sphere / referral-partner row with no business was FILED AS A PARTNER (no contact) — counted, not failed.
      if ((err as { code?: string } | null)?.code === CAPTURE_ROUTED_TO_PARTNER) {
        partnersFiled++
        continue
      }
      failed++
      errorDetails.push({
        row: i + 1,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  await sentinelWrite(supabase, supabase
    .from('lead_imports')
    .update({
      created_count: created,
      merged_count: merged,
      // R2B-06: a row matching a contact the importer may not write is SKIPPED (counted, never merged, nothing echoed).
      skipped_count: alreadyInBrokerage,
      failed_count: failed,
      error_details: errorDetails.length > 0 ? errorDetails : null,
      status: 'completed',
      completed_at: new Date().toISOString(),
    })
    .eq('id', params.importId)
    .eq('brokerage_id', brokerageId), { table: "lead_imports", flow: "lead_imports_write", reason: "import summary counters; the counts are returned to the caller" })

  // Audit row + reactor (was a bare insert nobody downstream heard).
  await emitKernelEvent({
    brokerageId,
    entityType: 'lead_import',
    entityId: params.importId,
    event: KernelEvent.LEAD_IMPORT_COMPLETED,
    actorUserId: agentUserId,
    metadata: {
      created,
      merged,
      failed,
      already_in_brokerage: alreadyInBrokerage,
      referrals_recorded: referralsRecorded,
      referral_needs_classification: referralNeedsClassification,
      lifetime_review_flagged: lifetimeReviewFlagged,
      lifetime_converted_from_closed_transaction: lifetimeConverted,
      partners_filed: partnersFiled,
      lifetime_from_prior_close: lifetimeFromPriorClose,
      past_client_rows_flagged: pastClientRowsFlagged,
      past_clients_declared: declaredPastClients,
      total: params.rows.length,
    },
  })

  return {
    created, merged, failed, alreadyInBrokerage, consentClaimsNotApplied, referralsRecorded, referralNeedsClassification,
    lifetimeReviewFlagged, lifetimeConverted, partnersFiled, lifetimeFromPriorClose, pastClientRowsFlagged, pastClientsNote,
    consentNote: consentClaimsNotApplied > 0 || purchasedList
      ? `${consentClaimsNotApplied} row(s) claimed consent; an import never records consent (kept as your note on the contact)${purchasedList ? '. This is a purchased list: a purchased list is never consent.' : '.'}`
      : null,
  }
}

type ImportResult = { created: number; merged: number; failed: number; alreadyInBrokerage?: number; consentClaimsNotApplied?: number; consentNote?: string | null; error?: string
  /** Wave 159 Dec 22 (lane RF): rows recorded as referrals (THE workflow) and rows kept but flagged "who referred whom?". */
  referralsRecorded?: number; referralNeedsClassification?: number
  /** Wave 159 Dec 22 (lane RF): rows that asked for Lifetime Customer — flagged for review (no type), or converted by the
   *  verified-close writer because a recorded closed transaction in this tenant names the person. */
  lifetimeReviewFlagged?: number; lifetimeConverted?: number
  /** Wave 159 Dec 22 (lane SP): sphere / referral-partner rows with no bought-or-sold evidence, filed in Referral Partners — not contacts. */
  partnersFiled?: number
  /** Lane FX-C (owner ruling 1/8): past clients typed Lifetime Customer by an imported prior close; with-us rows kept and flagged
   *  (no usable closing date); and why a declaration was not applied, when it was not. */
  lifetimeFromPriorClose?: number; pastClientRowsFlagged?: number; pastClientsNote?: string | null }


// ─── createImportRecord ────────────────────────────────────────────────────────

export async function createImportRecord(params: {
  fileName: string
  totalRows: number
  fieldMap: Record<string, string>
  /** What the TENANT paid for this list (USD, whole file) — a purchased list's cost
   *  becomes tenant-paid spend per imported row (m678, lane 89E). Omit / null when the
   *  file is not a purchased list. Never negative. */
  listCostUsd?: number | null
}): Promise<{ importId: string }> {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('Unauthorized')

  // WAVE 159 (R2B-06): GATE FIRST — before any read, write or spend (importSeatRefusal above). Tenant from the session.
  const ctx = await getAgentContext()
  const refusal = importSeatRefusal(ctx)
  if (refusal || ctx.userId !== user.id) throw new Error(refusal ?? 'Unauthorized')
  const { agentId } = ctx
  const brokerageId = ctx.brokerageId as string
  // The import's id is minted HERE so its creation receipt names it (subject lead_import/<id>) — runImport proves the owner by it.
  const importId = crypto.randomUUID()
  if (!(Number.isInteger(params.totalRows) && params.totalRows > 0)) throw new Error('An import needs a positive row count')

  const listCost = typeof params.listCostUsd === 'number' && Number.isFinite(params.listCostUsd) ? params.listCostUsd : null
  if (listCost !== null && listCost < 0) throw new Error('A purchased list cost cannot be negative')

  const serviceClient = createServiceClient()
  // WAVE 155 (lane 155R4, G12): ONE agent_action_ledger receipt through ledgerSessionAction (lib/kernel/action-ledger.ts, the one
  // helper): session user + tenant, the row count and the purchased-list cost (tenant spend → FINANCIAL; otherwise a plain
  // LOW_RISK_WRITE); never the file name or its rows. NO cycle / idempotencyKey: a second upload of the same file is a second
  // import. A refusal (malformed name) throws, this export's own failure idiom. No session tenant → unrecorded, as before.
  const { ledgerSessionAction } = await import('@/lib/kernel/action-ledger')
  const ran = { v: false }
  const receipt = await ledgerSessionAction({ brokerageId, action: 'lead_import.import.create', actor: { type: 'user', userId: user.id }, subject: { type: 'lead_import', id: importId }, riskClass: listCost === null ? 'LOW_RISK_WRITE' : 'FINANCIAL', reasonCode: 'HUMAN_REQUESTED', detail: { total_rows: params.totalRows, list_cost_usd: listCost, mapped_fields: Object.keys(params.fieldMap ?? {}).length } }, async () => { ran.v = true; return insertImportRecord() })
  if (!ran.v) throw new Error((receipt as { error?: string }).error ?? 'The import was not recorded and did not start.')
  return receipt as { importId: string }
  async function insertImportRecord(): Promise<{ importId: string }> {
  const { data, error } = await serviceClient
    .from('lead_imports')
    .insert({
      id: importId,
      brokerage_id: brokerageId,
      agent_id: agentId,
      file_name: params.fileName,
      total_rows: params.totalRows,
      field_map: params.fieldMap,
      list_cost_usd: listCost === null ? null : Math.round(listCost * 100) / 100,
      created_count: 0,
      merged_count: 0,
      skipped_count: 0,
      failed_count: 0,
      // R2B-06: created OPEN ('pending'); runImport claims it ('processing') exactly once, and 'completed' is final.
      status: 'pending',
    })
    .select('id')
    .single()

  if (error || !data) throw new Error(`Failed to create import record: ${error?.message}`)

  return { importId: data.id }
  }
}

// ─── runImport ────────────────────────────────────────────────────────────────

export async function runImport(params: {
  importId: string
  rows: Record<string, unknown>[]
  fieldMap: Record<string, string>
  /** Lane FX-C (owner ruling 1/8): "These are my past clients — people I closed a sale or purchase with" (+ the previous
   *  brokerage, if the close was there). A declaration by the signed-in importer about their own file — never a tenant or an id. */
  pastClients?: { declared?: boolean; priorBrokerage?: string | null } | null
}): Promise<ImportResult> {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('Unauthorized')

  // WAVE 159 (R2B-06): GATE FIRST — nothing is read, written or spent for a seat that may not import.
  const ctx = await getAgentContext()
  const seatRefusal = importSeatRefusal(ctx)
  const none = (error: string): ImportResult => ({ created: 0, merged: 0, failed: params.rows?.length ?? 0, error })
  if (seatRefusal || ctx.userId !== user.id) return none(seatRefusal ?? 'Unauthorized')
  const brokerageId = ctx.brokerageId as string
  const svc = createServiceClient()

  // THE IMPORT IS THIS TENANT'S AND THIS USER'S, AND STILL OPEN. Tenant on the row; the owner by the creation receipt
  // (agent_action_ledger: action lead_import.import.create, subject this import, actor this user, same tenant); open = 'pending'.
  const { data: importRow, error: importErr } = await svc.from('lead_imports')
    .select('id, brokerage_id, status, total_rows, list_cost_usd, file_name')
    .eq('id', params.importId).eq('brokerage_id', brokerageId).maybeSingle()
  if (importErr) return none(`The import could not be read: ${importErr.message}`)
  if (!importRow) return none('No such import in your brokerage.')
  const { data: owner, error: ownerErr } = await svc.from('agent_action_ledger').select('id')
    .eq('brokerage_id', brokerageId).eq('action', IMPORT_CREATE_ACTION).eq('subject_id', params.importId).eq('actor_user_id', ctx.userId)
    .limit(1)
  if (ownerErr) return none(`The import's owner could not be proven: ${ownerErr.message}`)
  if (!Array.isArray(owner) || owner.length === 0) return none('That import was started by someone else.')
  if (importRow.status !== 'pending') return none('That import already ran (or is running). Nothing was written.')
  if (!Array.isArray(params.rows) || params.rows.length === 0) return none('No rows to import.')
  if (params.rows.length > Number(importRow.total_rows ?? 0)) return none(`The file has ${params.rows.length} rows; this import was opened for ${importRow.total_rows ?? 0}. Nothing was written.`)
  // CLAIM the run exactly once (pending → processing, COUNTED): a retry or a concurrent second call finds nothing to claim, so
  // the batched AI match below runs once per import, never again.
  const { data: claimed, error: claimErr } = await svc.from('lead_imports').update({ status: 'processing' })
    .eq('id', params.importId).eq('brokerage_id', brokerageId).eq('status', 'pending').select('id')
  if (claimErr) return none(`The import could not be started: ${claimErr.message}`)
  if (!Array.isArray(claimed) || claimed.length !== 1) return none('That import already ran (or is running). Nothing was written.')

  // Remap rows using the user-defined field map. Columns the user did NOT map are
  // passed through under their original CSV header — the Data Steward ingress rule
  // routes them into notes downstream, so an import can never silently drop a column
  // (previously unmapped columns were discarded right here).
  const mappedCsvCols = new Set(
    Object.entries(params.fieldMap).filter(([, f]) => !!f).map(([csvCol]) => csvCol),
  )
  const remapped = params.rows.map((row) => {
    const out: Record<string, unknown> = {}
    for (const [csvCol, field] of Object.entries(params.fieldMap)) {
      if (field) out[field] = row[csvCol] ?? null
    }
    for (const [csvCol, value] of Object.entries(row)) {
      if (!mappedCsvCols.has(csvCol) && !(csvCol in out)) out[csvCol] = value
    }
    return out
  })

  return processImportRows({
    verified: { brokerageId, userId: ctx.userId, importerAgentId: ctx.agentId ?? null, importRow: { total_rows: importRow.total_rows ?? null, list_cost_usd: importRow.list_cost_usd ?? null, file_name: importRow.file_name ?? null } },
    importId: params.importId,
    rows: remapped,
    pastClients: params.pastClients?.declared === true
      ? { declared: true, priorBrokerage: typeof params.pastClients.priorBrokerage === 'string' && params.pastClients.priorBrokerage.trim() ? params.pastClients.priorBrokerage.trim().slice(0, 120) : null }
      : null,
  })
}

// ─── listImports ──────────────────────────────────────────────────────────────

export async function listImports(): Promise<{
  id: string
  file_name: string
  status: string
  total_rows: number
  created_count: number
  merged_count: number
  failed_count: number
  /** m678 — what the tenant paid for the list (null = not a purchased list). */
  list_cost_usd: number | null
  created_at: string
  completed_at: string | null
}[]> {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('Unauthorized')

  const { brokerageId } = await getAgentContext()

  const { data, error } = await supabase
    .from('lead_imports')
    .select('id, file_name, status, total_rows, created_count, merged_count, failed_count, list_cost_usd, created_at, completed_at')
    .eq('brokerage_id', brokerageId)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) throw new Error(`Failed to list imports: ${error.message}`)
  return data ?? []
}
