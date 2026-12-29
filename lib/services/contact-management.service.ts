

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { handleError, ValidationError, NotFoundError, DatabaseError } from "@/lib/errors"
import {
  threeSidedContactTransactionFilter,
  deriveTransactionRollup,
} from "@/lib/contacts/transaction-rollup"

// ============================================
// UNIFIED CONTACT MANAGEMENT SERVICE
// Consolidates all contact CRUD operations
// Replaces duplicates in: crm.ts, portal-settings.ts, credit-copilot.ts
// ============================================

// ── DELETED: CreateContactParams, createContact (wave 57, Task B duplicates round 2) ────────────
//
// SURVIVOR: app/actions/contacts.ts createContact — the canonical, actively
// used agent-facing create path (app/crm/page.tsx,
// app/crm/contacts/new/page.tsx,
// app/dashboard/acquisition/acquisition-quick-capture.tsx), which already
// runs the same normalizeLeadSource fold this function did (both writers
// were fixed together in the vendor_tenancy_lead_source wave — see
// lib/services/lead-management.service.ts's comment naming both).
//
// This copy carried the SAME body-supplied-identity shape its sibling
// updateContact (deleted immediately above, same wave) did: `agentId`
// arrives as a plain params field with no session-derived check, used
// directly as the owning agent AND as the dedupe/brokerage-resolution key —
// CLAUDE.md §4's IDOR shape. Reachable only through the lib/services barrel
// (lib/services/index.ts), which itself has zero importers anywhere in
// app/, lib/ or components/. Zero live callers found it a second time:
// app/actions/crm.ts's own createContact re-export of this exact function
// was already deleted in wave 56 (tombstone directly below the deleted
// updateContact re-export in that file) — that earlier fix removed the ONE
// path that ever reached this implementation and left the implementation
// itself behind. Nothing to merge onto the survivor: the survivor already
// dedupes, resolves brokerage_id from the agent, folds the lead-source
// vocabulary, queues enrichment and calculates the initial lead score — the
// same steps this function performed, on the same tables.

// ── DELETED: updateContact (wave 57, Task B duplicates round 2) ────────────
//
// SURVIVOR: app/actions/contacts.ts:368 updateContact (session-derived
// tenancy via resolveWriteContext, delegates to lib/kernel/crm.ts's
// updateContactRecord — actorUserId/userType-aware, writes
// contacts.preferred_language, the ONE path manager-registry.ts
// multilingual_reels already documents as canonical).
//
// This was the SECOND, older implementation, reached only through
// app/actions/crm.ts's thin re-export (also deleted, same wave — see its
// tombstone). It took `agentId` DIRECTLY FROM THE CALLER with no
// session-derived tenant/ownership check — CLAUDE.md §4's body-supplied-
// identity IDOR shape, verified live: `.eq("agent_id", params.agentId)` is
// the ENTIRE ownership check, so any caller naming another agent's id could
// read/write that agent's contact. It also wrote `full_name` on UPDATE, a
// column createContact right above this one (in the same file) explicitly
// documents contacts does NOT have — the update path had silently drifted
// from the insert path's own schema knowledge.
//
// Zero live callers: every product import of updateContact
// (app/crm/components/os/buyer-match-panel.tsx,
// app/crm/components/contact-header-card.tsx) already named
// "@/app/actions/contacts", never "@/app/actions/crm" or this service.
// Nothing repointed because nothing pointed here.

/**
 * Delete a contact (soft delete)
 */
export async function deleteContact(contactId: string, agentId: string) {
  try {
    console.log("[v0] Deleting contact:", contactId)

    if (!isValidUUID(contactId)) {
      throw new ValidationError("Invalid contact ID")
    }

    if (!isValidUUID(agentId)) {
      throw new ValidationError("Invalid agent ID")
    }

    const supabase = await createClient()

    // Verify ownership
    const { data: existing } = await supabase.from("contacts").select("id").eq("id", contactId).eq("agent_id", agentId).single()

    if (!existing) {
      throw new NotFoundError("Contact not found or access denied")
    }

    // Soft delete
    const { error } = await supabase
      .from("contacts")
      .update({
        status: "deleted",
        deleted_at: new Date().toISOString(),
      })
      .eq("id", contactId)

    if (error) {
      throw new DatabaseError("Failed to delete contact", error)
    }

    // TOMBSTONE (§1.1): revalidatePath("/dashboard/crm") deleted from this site —
    // /dashboard/crm has no page.tsx and never had one; the survivor is /crm
    // (app/crm/page.tsx), already revalidated on the next line.
    revalidatePath("/crm")

    return { success: true }
  } catch (error) {
    return handleError(error, "deleteContact")
  }
}

/**
 * Get a single contact by ID
 */
export async function getContact(contactId: string, agentId: string) {
  try {
    if (!isValidUUID(contactId)) {
      throw new ValidationError("Invalid contact ID")
    }

    if (!isValidUUID(agentId)) {
      throw new ValidationError("Invalid agent ID")
    }

    const supabase = await createClient()

    // THIS READ NAMED THREE RELATIONSHIPS POSTGREST CANNOT EMBED. Any ONE of them
    // refuses the WHOLE query, so this has never returned a contact — and the
    // `throw` below rendered that refusal as "Contact not found".
    //   · `buyer_persona(*)` — there is NO public.buyer_persona table and no such
    //     column on contacts. It is a phantom; do not restore it. The per-contact
    //     persona that DOES exist is client_detailed_personas
    //     (client_detailed_personas.contact_id -> contacts.id, one row per contact,
    //     written by lib/contacts/persona-builder.ts). Nothing here consumed the
    //     persona, so it is dropped rather than repointed.
    //   · `lead_intelligence` / `lead_behavioral_data` — both are keyed on `lead_id`
    //     and declare NO foreign key to contacts (pg_constraint carries brokerage_id
    //     only). PostgREST embeds on DECLARED relationships, so each raised PGRST200.
    //     Nothing here read either one; both are dropped. Where they ARE consumed
    //     they must be fetched by their lead_id link, never embedded on contacts —
    //     see lead-management.service.ts and app/actions/ai-chat.ts.
    // `transactions` has THREE foreign keys to contacts (contact_id, buyer_contact_id,
    // seller_contact_id), so the bare `transactions(*)` embed was ambiguous (PGRST201)
    // and would have failed on its own; it is now named by constraint, which picks the
    // side meant here — the deals this contact is the client on.
    // TOMBSTONE (m598 retirement): a nested `property_interactions(…listings(…))`
    // embed stood here and is GONE. The key it produced was consumed by NOTHING —
    // zero readers of `contact.property_interactions` off this function's return —
    // and the table itself has ZERO writers (only a never-fired BEFORE INSERT
    // trigger), so the embed could only ever return []. SURVIVOR for the meaning:
    // `buyer_behavior_log`, which already carries the denormalized property facts
    // (property_address, city, state, list_price, bedrooms…) on each row — a future
    // card wanting the property graph reads it flat by contact_id, no nested embed
    // needed. Columns are named explicitly — never `*` inside an embed, which hides
    // drift from the schema guard (defect #214).
    const { data: contact, error } = await supabase
      .from("contacts")
      .select(`
        *,
        transactions!transactions_contact_id_fkey(
          id,
          deal_name,
          property_address,
          status,
          close_date,
          purchase_price
        )
      `)
      .eq("id", contactId)
      .eq("agent_id", agentId)
      .single()

    if (error) {
      // A refused query and an absent row arrive here identically, and answering a
      // refusal with "not found" is how the broken embeds stayed invisible. Say which.
      console.error("[getContact] contacts read failed:", error.message)
      throw new NotFoundError("Contact not found")
    }

    // ── DERIVED FIELDS — computed at read time, never stored ─────────────────
    // transaction_count / last_closed_at / referral_count / rating /
    // service_areas exist on the Contact type as DERIVED read-only fields (see
    // the tombstones in types/contact.ts and lib/domain/types.ts). Live
    // contacts stores none of them; a stored aggregate with no writer is
    // exactly what the writerless-gate guard exists to refuse.

    // Transactions — THREE-SIDED grain (lib/contacts/transaction-rollup.ts):
    // the constraint-named embed above rides ONE relationship
    // (transactions_contact_id_fkey — the deals this contact is the client on),
    // but "total transactions with us" counts the contact on ANY of the three
    // contact FKs (buyer_contact_id | seller_contact_id | contact_id), the
    // definition seller-lifetime-overview has always used. PostgREST cannot
    // express that union as one embed (an embed rides exactly one named
    // relationship — same PGRST201 fact the header above records), so it is a
    // second query. Tenant scope: same brokerage as the contact row.
    // §4 fail closed: a contact row with NO brokerage_id gives this read no
    // tenant to run under, and dropping the predicate would decay the query to
    // 'every tenant' (the exact shape the conditional-tenant-predicate guard
    // refuses). Such a row never runs the three-sided query at all — it takes
    // the single-sided embed fallback below, which is anchored to the FK and
    // says it may undercount.
    const brokerageId = (contact as Record<string, unknown>).brokerage_id as string | null
    const txQuery = brokerageId
      ? supabase
          .from("transactions")
          .select("id, status, close_date")
          .or(threeSidedContactTransactionFilter(contactId))
          .eq("brokerage_id", brokerageId)
      : Promise.resolve({
          data: null,
          error: { message: "contact row carries no brokerage_id — three-sided read refused (fail closed), using the FK-anchored embed fallback" },
        } as { data: null; error: { message: string } })
    const [txRes, refRes] = await Promise.all([
      txQuery,
      // referral_count — count of referrals rows naming this contact as the
      // REFERRER (referrals.referrer_contact_id, the FK
      // lib/kernel/referral-appreciation.ts walks; derivation precedent
      // app/actions/analytics.ts:308 `referrals?.length || 0`). A head-count
      // avoids the embed entirely: referrals carries TWO FKs to contacts
      // (referrer_contact_id and referred_contact_id), so a bare `referrals(…)`
      // embed here would be the PGRST201 ambiguity the header above warns about.
      supabase
        .from("referrals")
        .select("id", { count: "exact", head: true })
        .eq("referrer_contact_id", contactId),
    ])

    let transaction_count: number | undefined
    let last_closed_at: string | null | undefined
    if (txRes.error) {
      // Degrade to the single-sided embed already on the row — an undercount
      // that says so, NEVER a silent 0 (a refusal rendered as "no deals" is the
      // exact bug class the header above documents).
      console.error(
        "[getContact] three-sided transactions read refused — falling back to the single-sided transactions_contact_id_fkey embed (may undercount buyer/seller-side deals):",
        txRes.error.message,
      )
      const embedded = Array.isArray((contact as Record<string, unknown>).transactions)
        ? ((contact as Record<string, unknown>).transactions as Array<{ status?: string | null; close_date?: string | null }>)
        : []
      const fallback = deriveTransactionRollup(embedded)
      transaction_count = fallback.transaction_count
      last_closed_at = fallback.last_closed_at
    } else {
      const rollup = deriveTransactionRollup(txRes.data ?? [])
      transaction_count = rollup.transaction_count
      last_closed_at = rollup.last_closed_at
    }

    let referral_count: number | undefined
    if (refRes.error) {
      // A refused count is ABSENT, not zero — leave the field undefined so a
      // consumer can tell "could not compute" from "has never referred".
      console.error("[getContact] referrals count refused — referral_count omitted:", refRes.error.message)
    } else {
      referral_count = refRes.count ?? 0
    }

    // Vendor bridge — rating / service_areas (m595, WRITTEN NOT APPLIED — the
    // integrator applies it). contacts.vendor_id does not exist in this
    // environment yet; because the main read selects `*`, the column simply
    // arrives absent until the migration lands, and this block no-ops. Written
    // to be safe BOTH before and after apply: the vendor join is a separate
    // best-effort query with its {error} read, so an unknown-column/refused
    // read degrades to absent fields and can never kill the main contact read.
    let rating: number | null | undefined
    let service_areas:
      | Array<{ state: string; zip_code: string | null; trade_category: string; status: string }>
      | undefined
    const vendorId = (contact as Record<string, unknown>).vendor_id
    if (typeof vendorId === "string" && vendorId) {
      const { data: vendorRow, error: vendorError } = await supabase
        .from("vendors")
        .select("platform_vendor_id")
        .eq("id", vendorId)
        .maybeSingle()
      if (vendorError) {
        console.error("[getContact] vendor bridge read refused — rating/service_areas omitted:", vendorError.message)
      } else if (vendorRow) {
        // TOMBSTONE: rating was vendors.rating; survivor lib/kernel/vendor-rating-governance.ts loadVendorReviewRatings.
        const { loadVendorReviewRatings } = await import("@/lib/kernel/vendor-rating-governance")
        const { ratings } = await loadVendorReviewRatings(supabase, (contact as Record<string, unknown>).brokerage_id as string | null, [vendorId])
        rating = ratings.get(vendorId)?.avg ?? null
        // Coverage hangs off the GLOBAL identity (vendors.platform_vendor_id →
        // vendor_service_areas.platform_vendor_id) — the two-hop
        // lib/vendors/vendor-service-area.ts documents and
        // app/actions/vendor-service-areas.ts:394 implements. A local-only
        // bench row (no platform_vendor_id) has no declared coverage.
        if (vendorRow.platform_vendor_id) {
          const { data: areaRows, error: areaError } = await supabase
            .from("vendor_service_areas")
            .select("state, zip_code, trade_category, status")
            .eq("platform_vendor_id", vendorRow.platform_vendor_id)
          if (areaError) {
            console.error("[getContact] vendor_service_areas read refused — service_areas omitted:", areaError.message)
          } else {
            service_areas = (areaRows ?? []) as Array<{
              state: string
              zip_code: string | null
              trade_category: string
              status: string
            }>
          }
        }
      }
    }

    return {
      success: true,
      contact: {
        ...contact,
        transaction_count,
        last_closed_at,
        referral_count,
        ...(rating !== undefined ? { rating } : {}),
        ...(service_areas !== undefined ? { service_areas } : {}),
      },
    }
  } catch (error) {
    return handleError(error, "getContact")
  }
}

// DELETED: getContacts(agentId, filters) (wave 60, duplicates round 6, lane
// 60C). SURVIVOR: app/actions/contacts.ts:95 getContacts(params) — session-
// derived brokerageId + agent scoping (this copy took `agentId` as a plain
// param, the same body-supplied-identity IDOR shape §4 flags and the one
// this file's sibling createContact/updateContact tombstones already record
// deleting), pagination, richer filters (contact_type, limit/offset,
// multi-column search including phone), and a fail-closed no-brokerage
// branch this copy lacked. Read-only (SELECT), no side effects to carry
// over. Unreachable: only importer was this file's own barrel
// (lib/services/index.ts), which itself has zero importers anywhere in
// app/, lib/ or components/ (verified 2026-09-12) — the same "barrel with
// zero importers" state already documented for sendEmail/sendSMS just below
// in this barrel. The one filter this copy had that the survivor doesn't
// (`temperature` → lead_temperature) had no live caller passing it — nothing
// to port forward.

/**
 * Add tags to a contact
 */
export async function addContactTags(contactId: string, agentId: string, tags: string[]) {
  try {
    if (!isValidUUID(contactId)) {
      throw new ValidationError("Invalid contact ID")
    }

    const supabase = await createClient()

    const { data: contact } = await supabase.from("contacts").select("tags").eq("id", contactId).eq("agent_id", agentId).single()

    if (!contact) {
      throw new NotFoundError("Contact not found")
    }

    const existingTags = contact.tags || []
    const newTags = [...new Set([...existingTags, ...tags])]

    const { error } = await supabase.from("contacts").update({ tags: newTags }).eq("id", contactId)

    if (error) {
      throw new DatabaseError("Failed to add tags", error)
    }

    // /dashboard/crm has no page.tsx — this was a no-op. The tag list is rendered
    // by /crm and by the contact detail page, so both are revalidated.
    revalidatePath("/crm")
    revalidatePath(`/crm/contacts/${contactId}`)
    return { success: true, tags: newTags }
  } catch (error) {
    return handleError(error, "addContactTags")
  }
}

/**
 * Remove tags from a contact
 */
export async function removeContactTags(contactId: string, agentId: string, tags: string[]) {
  try {
    if (!isValidUUID(contactId)) {
      throw new ValidationError("Invalid contact ID")
    }

    const supabase = await createClient()

    const { data: contact } = await supabase.from("contacts").select("tags").eq("id", contactId).eq("agent_id", agentId).single()

    if (!contact) {
      throw new NotFoundError("Contact not found")
    }

    const newTags = (contact.tags || []).filter((tag: string) => !tags.includes(tag))

    const { error } = await supabase.from("contacts").update({ tags: newTags }).eq("id", contactId)

    if (error) {
      throw new DatabaseError("Failed to remove tags", error)
    }

    // /dashboard/crm has no page.tsx — this was a no-op. The tag list is rendered
    // by /crm and by the contact detail page, so both are revalidated.
    revalidatePath("/crm")
    revalidatePath(`/crm/contacts/${contactId}`)
    return { success: true, tags: newTags }
  } catch (error) {
    return handleError(error, "removeContactTags")
  }
}

/**
 * Merge duplicate contacts
 */
export async function mergeContacts(params: { primaryContactId: string; duplicateContactId: string; agentId: string }) {
  try {
    if (!isValidUUID(params.primaryContactId) || !isValidUUID(params.duplicateContactId)) {
      throw new ValidationError("Invalid contact IDs")
    }

    const supabase = await createClient()

    // Get both contacts
    const { data: primary } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", params.primaryContactId)
      .eq("agent_id", params.agentId)
      .single()

    const { data: duplicate } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", params.duplicateContactId)
      .eq("agent_id", params.agentId)
      .single()

    if (!primary || !duplicate) {
      throw new NotFoundError("One or both contacts not found")
    }

    // Merge data (prefer primary, but take non-null from duplicate).
    //
    // `preferred_cities` USED TO BE MERGED HERE AND IS GONE ON PURPOSE. There is no
    // such column on `contacts` (scripts/schema-snapshot.ts; the same fact is already
    // written down at the insert path above: "contacts has no full_name/lead_score/
    // preferred_cities/tags columns"). Naming it made PostgREST refuse this UPDATE
    // ENTIRELY (PGRST204) — so phone, budgets, tags and the merged notes were never
    // written either. And because the refusal was never destructured, supabase-js
    // RESOLVED it: the merge reported success, the relationship transfers below ran,
    // and the duplicate was then soft-deleted — losing every field this function
    // claims to preserve. Nothing is lost by dropping the key: the column does not
    // exist, so `primary.preferred_cities` was always undefined and the merge of two
    // undefineds was always [].
    const merged = {
      phone: primary.phone || duplicate.phone,
      budget_min: primary.budget_min || duplicate.budget_min,
      budget_max: primary.budget_max || duplicate.budget_max,
      tags: [...new Set([...(primary.tags || []), ...(duplicate.tags || [])])],
      notes: [primary.notes, duplicate.notes].filter(Boolean).join("\n\n---MERGED---\n\n"),
    }

    // Update primary contact. The error is READ: a refused merge must not be followed
    // by transferring relationships off the duplicate and soft-deleting it.
    const { error: mergeError } = await supabase.from("contacts").update(merged).eq("id", params.primaryContactId)
    if (mergeError) {
      throw new DatabaseError("Failed to merge contact fields onto primary", mergeError)
    }

    // FIELD PROVENANCE (wave 101C — the universal-provenance remainder). A staff MERGE is a staff
    // edit made outside lib/kernel/crm.ts::updateContactRecord: when the primary had no phone and
    // the merge took the duplicate's, the primary's phone is now a value a HUMAN chose. Stamped
    // through THE ONE writer (enrichment-column-map.ts::stampFieldProvenance) and THE persistence
    // door (field-provenance-store.ts), source 'staff', the session user as actor. Non-blocking:
    // the value is already written; a refusal is logged, never thrown.
    if (!primary.phone && duplicate.phone) {
      const { data: auth } = await supabase.auth.getUser()
      const { stampFieldProvenance } = await import("@/lib/lead-pipeline/enrichment-column-map")
      const { persistFieldProvenance } = await import("@/lib/enrichment/field-provenance-store")
      const prov = await persistFieldProvenance(supabase, { table: "contacts", id: params.primaryContactId, brokerageId: primary.brokerage_id },
        stampFieldProvenance(["phone"], { source: "staff", capability: "contact.merge", purpose: "staff_edit", actor: auth?.user?.id ?? null }))
      if (!prov.ok) console.warn("[mergeContacts] merged-phone provenance not recorded:", prov.error)
    }

    // PERSON IDENTITY (wave 102, lane 102A; m697). A staff merge is a human identity verdict:
    // "these two contact rows are ONE person". The survivor's gate identity resolves the person
    // (lib/kernel/person-identity.ts); both contacts become contact_merge evidence on it, attributed
    // to the session user; canonical_contact_id is re-pointed at the PRIMARY (override — the duplicate
    // may have been the canonical contact of this person or of its own, since the two rows can carry
    // different emails). Gate first (both rows already gated on agent_id through the session client
    // above), then the service client — the one pattern lib/kernel/manager-registry.ts names, because
    // m697 admits no session-client write. No event exists in this function, so the service emits the
    // one person.identity_linked audit event. Non-blocking: the merge is already written; a refusal
    // (or an unapplied m697) is logged, never thrown.
    try {
      const { data: auth } = await supabase.auth.getUser()
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { resolvePerson, linkPersonEvidence, markPersonConverted, personForContact } = await import("@/lib/kernel/person-identity")
      const svc = createServiceClient()
      const brokerageId = primary.brokerage_id as string | null
      const person = await resolvePerson(svc, {
        brokerageId, firstName: primary.first_name, lastName: primary.last_name,
        email: primary.email ?? duplicate.email, phone: merged.phone ?? null,
      })
      if (!person.ok) {
        console.warn("[mergeContacts] person identity not resolved:", person.reason)
      } else {
        const actor = { type: "user" as const, userId: auth?.user?.id ?? null }
        const common = { brokerageId, personId: person.personId, source: "contact_merge", actor, identity: person.identity }
        const a = await linkPersonEvidence(svc, { ...common, entityType: "contact", entityId: params.primaryContactId, matchMethod: "contact_merge", matchScore: 1, detail: { role: "survivor", merged_contact_id: params.duplicateContactId } })
        const b = await linkPersonEvidence(svc, { ...common, entityType: "contact", entityId: params.duplicateContactId, matchMethod: "contact_merge", matchScore: 1, detail: { role: "duplicate", survivor_contact_id: params.primaryContactId } })
        const c = await markPersonConverted(svc, { brokerageId, personId: person.personId, contactId: params.primaryContactId, override: true })
        // The duplicate may have been the canonical contact of a DIFFERENT person row (its own email):
        // that person now points at the survivor too, with the same evidence.
        const dupPerson = await personForContact(svc, { brokerageId, contactId: params.duplicateContactId })
        if (dupPerson.ok && dupPerson.view && dupPerson.view.person.id !== person.personId) {
          const d = await markPersonConverted(svc, { brokerageId, personId: dupPerson.view.person.id, contactId: params.primaryContactId, override: true })
          const e = await linkPersonEvidence(svc, { ...common, personId: dupPerson.view.person.id, entityType: "contact", entityId: params.primaryContactId, matchMethod: "contact_merge", matchScore: 1, detail: { role: "survivor", merged_contact_id: params.duplicateContactId } })
          for (const r of [d, e]) if (!r.ok) console.warn("[mergeContacts] duplicate's person not re-pointed:", r.reason)
        }
        for (const r of [a, b, c]) if (!r.ok) console.warn("[mergeContacts] person evidence not recorded:", r.reason)
      }
    } catch (err) {
      console.warn("[mergeContacts] person identity threw (merge unaffected):", err instanceof Error ? err.message : String(err))
    }

    // Transfer relationships to primary.
    //
    // m598 repoint: this re-keyed `property_interactions` — a zero-writer table
    // whose count here was always 0 — while `buyer_behavior_log`, the live twin
    // that actually carries the per-contact behavior trail (and feeds preference
    // learning, engagement scoring and campaign audiences), was NOT re-keyed: the
    // merge stranded the duplicate's behavior history on a soft-deleted contact.
    // The error is READ and a failure ABORTS before the soft delete below, per
    // this function's own standard on the field merge above — a duplicate whose
    // history didn't move must not be deleted.
    const { error: behaviorRekeyError } = await supabase
      .from("buyer_behavior_log")
      .update({ contact_id: params.primaryContactId })
      .eq("contact_id", params.duplicateContactId)
    if (behaviorRekeyError) {
      throw new DatabaseError("Failed to move the duplicate's behavior log onto the primary", behaviorRekeyError)
    }

    // Same standard as the two writes above, applied to the re-key that had been
    // discarding its error: supabase-js RESOLVES a refusal (§3), so a refused
    // transactions re-key looked identical to a successful one — and the soft
    // delete below then ran anyway, stranding the duplicate's DEALS on a deleted
    // contact.
    //
    // ALL THREE FKs, not one. `transactions` carries THREE foreign keys to
    // `contacts` — contact_id, buyer_contact_id, seller_contact_id (schema-fk-map
    // header :32-33, confirmed against the live snapshot). Re-keying only
    // contact_id stranded every deal where the duplicate was the BUYER or the
    // SELLER rather than the generic client — the same defect one column over,
    // and invisible because the update reported success.
    //
    // Zero matched rows is NOT a failure on any arm (a duplicate may own no deals
    // at all, and most deals name the contact on exactly one side); a refusal is.
    //
    // TENANT-SCOPED (§4): both contacts are already gated on agent_id above, but a
    // re-key on `transactions` must carry the brokerage predicate on its own — CI
    // holds that cross-tenant writes are impossible BY THE PREDICATE, not by the
    // diligence of an upstream gate. A contact with no brokerage_id REFUSES rather
    // than running the re-key unscoped: an unscoped merge is exactly the shape §4
    // exists to forbid, and a duplicate whose deals cannot be moved must not be
    // soft-deleted below.
    const mergeBrokerageId = (primary as Record<string, unknown>).brokerage_id as string | null
    if (!mergeBrokerageId) {
      throw new DatabaseError(
        "Cannot merge: the surviving contact carries no brokerage_id, so the transaction re-key cannot be tenant-scoped (fail closed)",
        { message: "missing brokerage_id on primary contact" },
      )
    }
    for (const column of ["contact_id", "buyer_contact_id", "seller_contact_id"] as const) {
      const { error: txRekeyError } = await supabase
        .from("transactions")
        .update({ [column]: params.primaryContactId })
        .eq(column, params.duplicateContactId)
        .eq("brokerage_id", mergeBrokerageId)
      if (txRekeyError) {
        throw new DatabaseError(
          `Failed to move the duplicate's transactions onto the primary (${column})`,
          txRekeyError,
        )
      }
    }

    // Soft delete duplicate
    await deleteContact(params.duplicateContactId, params.agentId)

    // /dashboard/crm has no page.tsx. The merge changes the roster AND the
    // surviving contact's record, so both live paths are revalidated.
    revalidatePath("/crm")
    revalidatePath(`/crm/contacts/${params.primaryContactId}`)

    return { success: true }
  } catch (error) {
    return handleError(error, "mergeContacts")
  }
}
