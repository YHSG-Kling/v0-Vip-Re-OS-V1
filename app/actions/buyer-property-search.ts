'use server'

/**
 * SYSTEM 5.1B - BUYER-INITIATED SEARCH & SMART MATCH
 * Thin action wrappers — core logic lives in lib/buyer-search/search-engine.ts
 */

import { searchPropertiesCore, explainPropertyMatchCore } from '@/lib/buyer-search/search-engine'
import { parseNaturalLanguageQuery, mergeIntentWithContext } from '@/lib/buyer-search/intent-parser'
import { inferBuyerPersona } from '@/lib/buyer-search/persona-inference'




import { isValidUUID } from '@/lib/validations'
import { handleError } from '@/lib/errors'
import { createServiceClient } from '@/lib/supabase/service'
import { requireContactAccess as requirePortalContactAccess } from '@/lib/portal/require-contact-access'

// TOMBSTONE (wave 159, lane 159F3 — orphan doctrine §1.1, R2B-10 + R2E-07): a LOCAL COPY of the portal gate lived here
// ("the contact themselves, or staff in the same brokerage" — the same six-seat roster, retyped). It was a duplicate of
// lib/portal/require-contact-access.ts:114 requireContactAccess, and narrower than it (no accepted-invite branch, refused reads
// read as "not found"). What it had that the survivor lacked — the uuid check before any read, and the { brokerageId, userId }
// answer these three doors use — is kept in the thin adapter below; the decision itself is the survivor's, whose staff branch now
// asks the ONE contact reach rule (lib/auth/contact-access.ts assertCanActOnContact). Search actions burn paid AI inference and
// read contact context, so they take the "write" intent (the survivor's default): a compliance officer reviews, never spends.
async function requireContactAccess(contactId: string): Promise<
  | { ok: true; brokerageId: string; userId: string }
  | { ok: false; error: string }
> {
  if (!isValidUUID(contactId)) return { ok: false, error: 'Invalid contact ID' }
  const gate = await requirePortalContactAccess(contactId)
  if (!gate.ok) return { ok: false, error: gate.error }
  return { ok: true, brokerageId: gate.brokerageId, userId: gate.userId }
}

/**
 * Main buyer-facing search: Natural language → Smart matches
 * Returns buyer-friendly property recommendations
 * 
 * USAGE: Buyer submits "Looking for 3 bed house under $400k in Austin"
 */
export async function searchPropertiesWithNaturalLanguage(params: {
  contactId: string
  naturalLanguageQuery: string
  options?: {
    limit?: number
    minScore?: number
    logSignals?: boolean
    includeDebugInfo?: boolean
  }
}) {
  const gate = await requireContactAccess(params.contactId)
  if (!gate.ok) return { success: false, error: gate.error }
  // WAVE 155 (lane 155R19): the search writes (signals on the contact, the comp cache, the model's cost row) — ONE receipt, session user, the contact's tenant.
  const { ledgerSessionAction, resultFamily } = await import('@/lib/kernel/action-ledger')
  return resultFamily(await ledgerSessionAction({ brokerageId: gate.brokerageId, action: 'buyer.property_search.run', actor: { type: 'user', userId: gate.userId }, subject: { type: 'contact', id: params.contactId }, riskClass: 'LOW_RISK_WRITE', reasonCode: 'HUMAN_REQUESTED' }, async () => searchPropertiesCore({ ...params, brokerageId: gate.brokerageId })))
}

export async function explainPropertyMatchForBuyer(params: {
  contactId: string
  listingId: string
  context?: string
}) {
  const gate = await requireContactAccess(params.contactId)
  if (!gate.ok) return { success: false, error: gate.error }
  return explainPropertyMatchCore(params)
}

export async function previewSearchIntent(params: {
  contactId: string
  naturalLanguageQuery: string
}) {
  const { contactId, naturalLanguageQuery } = params
  const gate = await requireContactAccess(contactId)
  if (!gate.ok) return { success: false, error: gate.error }

  try {
    const supabase = createServiceClient()
    const parsedIntent = parseNaturalLanguageQuery(naturalLanguageQuery)

    const [{ data: contact }, { data: insight }] = await Promise.all([
      supabase.from('contacts').select('notes').eq('id', contactId).single(),
      supabase.from('conversation_insights').select('inferred_intent:context_summary, urgency_level:escalation_urgency, health_score')
        .eq('contact_id', contactId).order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    ])

    let existingPreferences: any = null
    if (contact?.notes) {
      try {
        const n = JSON.parse(contact.notes)
        existingPreferences = n.ai_inference?.buyer_preferences || n.ai_inference?.search?.recent_intent
      } catch { /* non-JSON notes */ }
    }

    const enrichedIntent = mergeIntentWithContext(parsedIntent, {
      inferred_intent: insight?.inferred_intent,
      urgency_level: insight?.urgency_level,
      existing_preferences: existingPreferences,
    })

    const persona = inferBuyerPersona(enrichedIntent, {
      inferred_intent: insight?.inferred_intent,
      health_score: insight?.health_score,
    })

    return {
      success: true,
      preview: {
        understood: {
          price_range: enrichedIntent.maxPrice ? `Up to $${(enrichedIntent.maxPrice / 1000).toFixed(0)}K` : 'Not specified',
          bedrooms: enrichedIntent.minBeds ? `${enrichedIntent.minBeds}+ beds` : 'Not specified',
          location: enrichedIntent.cities?.join(', ') || enrichedIntent.states?.join(', ') || 'Not specified',
          property_type: enrichedIntent.propertyTypes?.join(', ') || 'Any type',
          features: enrichedIntent.features?.join(', ') || 'None specified',
        },
        confidence: enrichedIntent.confidence,
        ambiguities: enrichedIntent.ambiguities || [],
        persona_match: persona.persona,
      },
    }
  } catch (error) {
    console.error('[v0] Error in previewSearchIntent:', error)
    return handleError(error, 'previewSearchIntent')
  }
}
