// lib/inbound-mail/deal-doc-intake.ts
// ─────────────────────────────────────────────────────────────────────────────
// INBOUND DEAL-DOC INTAKE (server) — the generalized lookout beyond offers. Runs AFTER the offer
// intake (which auto-ingests offers/counteroffers): for the remaining outside-party deal docs that
// matched an in-house listing — signed contracts, inspection / appraisal reports, lender clear-to-
// close, disclosures — classify the type and route it to the manager who OWNS that stage, surfacing
// a one-tap "file it to the deal" notification to the responsible agent. Confirm-first (we never
// auto-file a transaction doc from an email); best-effort, never throws into the webhook.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { matchListingByAddress, type ListingLite } from "./offer-detect"

// TOMBSTONE: lib/inbound-mail/deal-doc-router.ts merged here (its one importer); this file is the survivor.
// lib/inbound-mail/deal-doc-router.ts
// ─────────────────────────────────────────────────────────────────────────────
// INBOUND DEAL-DOC ROUTER (PURE) — the generalization of the offer lookout: ANY outside party can
// email ANY deal document and the right MANAGER picks it up. Classify an inbound doc (by subject /
// filename / body signals) into a deal-doc TYPE, then route it to the manager who OWNS that stage of
// the deal — Listing Concierge for the offer/listing side, Deal Coordinator for transaction docs
// (signed contract, inspection, appraisal, lender clear-to-close), Shopping Agent for buyer-side.
// No competitor routes inbound docs to a multi-manager bus; this is the brain that does. Pure: no I/O.

type DealDocType =
  | "offer" | "counteroffer" | "signed_contract" | "inspection" | "appraisal" | "lender" | "disclosure" | "unknown"

type DealDocManager = "listing_concierge" | "deal_coordinator" | "shopping_agent"

interface Pattern { type: DealDocType; re: RegExp }

// Order matters — most specific first; the first match wins.
const PATTERNS: Pattern[] = [
  { type: "lender",          re: /\b(clear to close|loan commitment|underwriting approval|final loan approval|commitment letter|CTC)\b/i },
  { type: "appraisal",       re: /\b(appraisal report|appraised value|appraisal (came in|completed)|appraisal)\b/i },
  { type: "inspection",      re: /\b(inspection report|home inspection|inspection summary|inspection (findings|results))\b/i },
  { type: "counteroffer",    re: /\b(counter[\s]?offer|counter to (your|the) offer|seller counter|buyer counter)\b/i },
  { type: "signed_contract", re: /\b(fully executed|executed (contract|agreement)|ratified (contract|agreement)|signed (purchase )?(contract|agreement))\b/i },
  { type: "disclosure",      re: /\b(seller('s)? disclosure|property disclosure|lead[\s-]?(based[\s-]?)?paint|disclosure statement|TDS)\b/i },
  { type: "offer",           re: /\b(offer to purchase|purchase agreement|purchase contract|residential purchase|sales? contract|RPA|TAR\s?1601|FAR\/BAR|\boffer\b)/i },
]

/** PURE. Classify an inbound document by its signals. Returns "unknown" when nothing matches. */
export function classifyDealDoc(input: { subject: string | null; fileNames: string | null; body: string | null }): DealDocType {
  const hay = [input.subject, input.fileNames, input.body].filter(Boolean).join(" \n ").replace(/[_\-]+/g, " ")
  for (const p of PATTERNS) {
    if (p.re.test(hay)) return p.type
  }
  return "unknown"
}

interface DealDocRoute {
  manager: DealDocManager
  /** plain-language stage label for the notification/handoff. */
  label: string
  /** offers + counteroffers can be auto-ingested (we have the offer pipeline); the rest are
   *  surfaced to the owning manager's agent to file (auto-creating transaction docs is riskier). */
  autoIngestable: boolean
}

/** PURE. Which manager owns this deal-doc type, and is it safe to auto-ingest? */
export function routeForDocType(type: DealDocType): DealDocRoute | null {
  switch (type) {
    case "offer":          return { manager: "listing_concierge", label: "a new offer",            autoIngestable: true }
    case "counteroffer":   return { manager: "listing_concierge", label: "a counteroffer",         autoIngestable: true }
    case "signed_contract":return { manager: "deal_coordinator",  label: "a signed contract",      autoIngestable: false }
    case "inspection":     return { manager: "deal_coordinator",  label: "an inspection report",   autoIngestable: false }
    case "appraisal":      return { manager: "deal_coordinator",  label: "an appraisal report",    autoIngestable: false }
    case "lender":         return { manager: "deal_coordinator",  label: "a lender clear-to-close",autoIngestable: false }
    case "disclosure":     return { manager: "listing_concierge", label: "a disclosure",           autoIngestable: false }
    case "unknown":
    default:               return null
  }
}


type Svc = ReturnType<typeof createServiceClient>

export interface InboundDocAttachment { fileName: string; mime: string; contentB64: string | null }
export interface DealDocIntakeResult { handled: boolean; docType?: string; manager?: string; listingId?: string }

export async function routeInboundDealDoc(
  input: {
    brokerageId: string
    subject: string | null
    bodyText: string | null
    fromEmail: string | null
    attachments: InboundDocAttachment[]
  },
  client?: Svc,
): Promise<DealDocIntakeResult> {
  const svc = client ?? createServiceClient()
  const pdfs = input.attachments.filter((a) => a.mime === "application/pdf")
  if (pdfs.length === 0) return { handled: false }

  const fileNames = pdfs.map((p) => p.fileName).join(" ")
  const docType = classifyDealDoc({ subject: input.subject, fileNames, body: input.bodyText })
  const route = routeForDocType(docType)
  // Only handle the NON-auto-ingestable deal docs here — offers/counteroffers are owned by the
  // offer-intake path that runs before this. Unknown docs fall through to the generic handler.
  if (!route || route.autoIngestable) return { handled: false }

  // Match the doc to an in-house listing (by address, not sender — same as the offer lookout).
  const { data: lst } = await svc
    .from("listings")
    .select("id, address, agent_id")
    .eq("brokerage_id", input.brokerageId)
    .in("status", ["active", "coming_soon", "pending"])
    .limit(300)
  const listings = (lst ?? []) as ListingLite[]
  if (listings.length === 0) return { handled: false }
  const text = [input.subject, input.bodyText, fileNames].filter(Boolean).join(" \n ")
  const match = matchListingByAddress(text, listings)
  if (!match) return { handled: false }

  // Route: surface a one-tap "file it to the deal" notification to the responsible agent. The owning
  // MANAGER (Deal Coordinator for transaction docs, Listing Concierge for disclosures) is named so the
  // team coordination is legible; we don't auto-file a transaction doc from an email (confirm-first).
  try {
    const agentUserId = await resolveListingAgentUser(svc, match.agent_id ?? null)
    if (agentUserId) {
      await svc.from("notifications").insert({
        user_id: agentUserId, brokerage_id: input.brokerageId, type: "deal_doc_received",
        title: `📄 ${capitalize(route.label)} arrived by email`,
        body: `${capitalize(route.label)}${input.fromEmail ? ` from ${input.fromEmail}` : ""} for ${match.address} — file it to the deal (${managerLabel(route.manager)} handles this stage).`,
        entity_type: "listing", entity_id: match.id, priority: "high", is_read: false,
      })
    }
  } catch (e) {
    console.error("[deal-doc-intake] notify failed:", e)
    return { handled: false }
  }
  return { handled: true, docType, manager: route.manager, listingId: match.id }
}

function capitalize(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1) }
function managerLabel(m: string): string {
  return m === "deal_coordinator" ? "Deal Coordinator" : m === "listing_concierge" ? "Listing Concierge" : "Shopping Agent"
}
async function resolveListingAgentUser(svc: Svc, agentId: string | null): Promise<string | null> {
  if (!agentId) return null
  const { data } = await svc.from("agents").select("user_id").eq("id", agentId).maybeSingle()
  return (data as { user_id: string | null } | null)?.user_id ?? null
}
