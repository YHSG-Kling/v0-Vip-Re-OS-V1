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
import { classifyContactType } from '@/lib/contact-types'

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
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string | null  // ignored — derived from session
  importId: string
  rows: Record<string, unknown>[]
}): Promise<{ created: number; merged: number; failed: number }> {
  // Auth gate — was previously trusting caller-supplied brokerageId, letting
  // any signed-in user bulk-create contacts in any brokerage.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { created: 0, merged: 0, failed: params.rows.length }
  }
  const brokerageId = ctx.brokerageId
  // ctx.agentId is agents.id from the auth context — the importer's owner
  // hint. resolveAgentForContact uses it as the precedence-1 ownerAgentId.
  const importerAgentId = ctx.agentId ?? null
  const agentUserId = ctx.userId

  const supabase = createServiceClient()

  // Verify the import row belongs to caller's brokerage — and read what the tenant
  // PAID for the list (m678 lead_imports.list_cost_usd, lane 89E) so each imported
  // row carries its share as tenant-paid spend.
  const { data: importRow } = await supabase
    .from('lead_imports')
    .select('brokerage_id, total_rows, list_cost_usd')
    .eq('id', params.importId)
    .maybeSingle()
  if (!importRow || importRow.brokerage_id !== brokerageId) {
    return { created: 0, merged: 0, failed: params.rows.length }
  }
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
      // CSV values are STRINGS — `!!"false"` is true, which would FABRICATE TCPA consent
      // for any non-empty cell. Only an explicit affirmative counts as imported consent.
      const importedConsent = typeof r.tcpa_consent === 'boolean'
        ? r.tcpa_consent
        : ['true', 'yes', 'y', '1'].includes(`${r.tcpa_consent ?? ''}`.trim().toLowerCase())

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
      const combinedNotes = [notes, ...auditLines].filter(Boolean).join('\n')
      const channel = enumValues.preferred_channel as 'phone' | 'email' | 'sms' | undefined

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
        contact_type: enumValues.contact_type ?? null,
        // The persona the imported TYPE cell named ("Investor", "PCS", "Relocation"…) — a persona, never a type (OC-14).
        contact_persona: classifyContactType(str(mapped.contact_type)).persona,
        lead_temperature: enumValues.lead_temperature ?? null,
        lender_status: enumValues.lender_status ?? null,
        preferred_channel: channel ?? null,
        notes: combinedNotes || null,
        tcpa_consent: importedConsent,
        tcpa_consent_date: importedConsent ? new Date().toISOString() : null,
        rawPayload: r,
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
    } catch (err) {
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
      total: params.rows.length,
    },
  })

  return { created, merged, failed }
}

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

  const { agentId, brokerageId } = await getAgentContext()

  const listCost = typeof params.listCostUsd === 'number' && Number.isFinite(params.listCostUsd) ? params.listCostUsd : null
  if (listCost !== null && listCost < 0) throw new Error('A purchased list cost cannot be negative')

  const serviceClient = createServiceClient()
  // WAVE 155 (lane 155R4, G12): ONE agent_action_ledger receipt through ledgerSessionAction (lib/kernel/action-ledger.ts, the one
  // helper): session user + tenant, the row count and the purchased-list cost (tenant spend → FINANCIAL; otherwise a plain
  // LOW_RISK_WRITE); never the file name or its rows. NO cycle / idempotencyKey: a second upload of the same file is a second
  // import. A refusal (malformed name) throws, this export's own failure idiom. No session tenant → unrecorded, as before.
  const { ledgerSessionAction } = await import('@/lib/kernel/action-ledger')
  const ran = { v: false }
  const receipt = brokerageId ? await ledgerSessionAction({ brokerageId, action: 'lead_import.import.create', actor: { type: 'user', userId: user.id }, subject: { type: 'lead_import' }, riskClass: listCost === null ? 'LOW_RISK_WRITE' : 'FINANCIAL', reasonCode: 'HUMAN_REQUESTED', detail: { total_rows: params.totalRows, list_cost_usd: listCost, mapped_fields: Object.keys(params.fieldMap ?? {}).length } }, async () => { ran.v = true; return insertImportRecord() }) : await insertImportRecord()
  if (brokerageId && !ran.v) throw new Error((receipt as { error?: string }).error ?? 'The import was not recorded and did not start.')
  return receipt as { importId: string }
  async function insertImportRecord(): Promise<{ importId: string }> {
  const { data, error } = await serviceClient
    .from('lead_imports')
    .insert({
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
      status: 'processing',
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
}): Promise<{ created: number; merged: number; failed: number }> {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('Unauthorized')

  const { brokerageId } = await getAgentContext()
  if (!brokerageId) throw new Error("Missing brokerage context")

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
    brokerageId,
    importId: params.importId,
    rows: remapped,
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
