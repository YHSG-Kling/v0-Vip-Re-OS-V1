"use server"
import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { mintMarketingQr } from "@/lib/marketing/marketing-qr"
import { requireCaller, requireStaffCaller } from "@/lib/auth/require-caller"

// Stage values that indicate the listing is live on MLS and eligible for packet generation
const MLS_LIVE_STAGES = ["live", "mls_active", "active", "mls_live", "for_sale", "MLS_ACTIVE"]

// All packet-generation actions burn paid AI inference and access seller PII.
// Previously every function trusted caller-supplied listingId / agentId /
// packetId. Any signed-in user could trigger packet generation against any
// listing in any brokerage, drain AI budget, and read the resulting
// packet (which embeds seller contact data and disclosures).
// TOMBSTONE (§1.1, 2026-09-08): local `requireCaller` lived here; survivor
// lib/auth/require-caller.ts:requireCaller (this lane's fold-in of the
// 2026-09-03 wave-26 survivor)

// =====================================================
// AI LISTING PACKET SYSTEM
// Generates comprehensive property packets for display
// after listing goes live on MLS
// =====================================================

interface ListingPacketConfig {
  listingId: string
  agentId: string
  includeFlyer: boolean
  includeSellerDisclosure: boolean
  includeUtilitiesForm: boolean
  includeGISReport: boolean
  includeTaxRecord: boolean
  includeAppraiserReport: boolean
  createPhysicalBinder: boolean
  deliveryMethod: "email" | "print" | "both"
  copies: number
}

interface PacketDocument {
  type: string
  name: string
  url?: string
  content?: string | Record<string, unknown> | null
  status: "pending" | "generated" | "error"
  generatedAt?: string
}

// =====================================================
// GENERATE COMPLETE LISTING PACKET
// =====================================================

export async function generateListingPacket(config: ListingPacketConfig) {
  // Auth gate — paid AI inference + seller PII access
  // wave 159 (159F6): NOT on the staff-seat floor — autoGeneratePacketOnLive reaches this from an outside surface
  // (lender portal → internal-ai-assistant → /api/internal/ai-chat → listing-lifecycle), so the closure cannot clear it.
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(config.listingId)) {
    return { success: false, error: "Invalid listing ID" }
  }

  // Use service client for listing lookup — packet generation is an admin action
  // that must work regardless of RLS policies on the listings table.
  const service = createServiceClient()
  const supabase = await createClient()

  try {
    // Get listing details (service client bypasses RLS)
    const { data: listing, error: listingError } = await service
      .from("listings")
      .select("*")
      .eq("id", config.listingId)
      .single()

    if (listingError || !listing) {
      console.error("Listing fetch error:", listingError)
      return { success: false, error: "Listing not found" }
    }

    // Verify listing belongs to caller's brokerage
    if (listing.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Fetch contact separately if listing has a contact_id
    let contactData: Record<string, unknown> | null = null
    if (listing.contact_id) {
      const { data: contact } = await service
        .from("contacts")
        .select("first_name, last_name, email, phone")
        .eq("id", listing.contact_id)
        .single()
      contactData = contact
    }

    // Fetch agent separately if listing has an agent_id
    let agentData: Record<string, unknown> | null = null
    if (listing.agent_id) {
      const { data: agent } = await service
        .from("agents")
        .select("license_number, users(first_name, last_name, email, phone)")
        .eq("id", listing.agent_id)
        .single()
      agentData = agent
    }

    // Reconstruct the data object that the rest of the function expects
    const listingWithRelations = {
      ...listing,
      contacts: contactData,
      agents: agentData,
    }

    // Verify listing is in an MLS-active state
    const listingStage = (listing.stage ?? listing.status ?? "").toLowerCase()
    const isLive = MLS_LIVE_STAGES.some(s => s.toLowerCase() === listingStage) ||
      listingStage.includes("active") || listingStage.includes("live")
    if (!isLive) {
      return { success: false, error: "Listing must be live on MLS before generating packet" }
    }

    // Create packet job record — brokerage from session, never params.
    // pass 13: listing_packet_jobs.agent_user_id FKs users(id) but callers pass
    // MIXED classes (the panel sends user.id; the auto-on-live path sends
    // listing.agent_id = agents.id, which FK-threw). Resolve tolerantly.
    let packetAgentUserId: string | null = config.agentId ?? null
    if (packetAgentUserId && isValidUUID(packetAgentUserId)) {
      const { data: pktIdRow } = await supabase
        .from("agents").select("user_id")
        .or(`id.eq.${packetAgentUserId},user_id.eq.${packetAgentUserId}`)
        .maybeSingle()
      packetAgentUserId = pktIdRow?.user_id ?? packetAgentUserId
    }
    const { data: packet, error: packetError } = await supabase
      .from("listing_packet_jobs")
      .insert({
        listing_id: config.listingId,
        brokerage_id: auth.brokerageId,
        agent_user_id: packetAgentUserId,
        job_type: "full_packet",
        status: "queued",
        config: { ...config, sections: [], content: null },
      })
      .select()
      .single()

    if (packetError) throw packetError

    const documents: PacketDocument[] = []

    // Generate each requested document
    if (config.includeFlyer) {
      const flyer = await generateListingFlyer(listingWithRelations)
      documents.push(flyer)
    }

    if (config.includeSellerDisclosure) {
      const disclosure = await compileSellerDisclosure(listingWithRelations)
      documents.push(disclosure)
    }

    if (config.includeUtilitiesForm) {
      const utilities = await generateUtilitiesForm(listingWithRelations)
      documents.push(utilities)
    }

    if (config.includeGISReport) {
      const gisReport = await fetchGISPropertyReport(listingWithRelations)
      documents.push(gisReport)
    }

    if (config.includeTaxRecord) {
      const taxRecord = await fetchTaxRecordReport(listingWithRelations)
      documents.push(taxRecord)
    }

    if (config.includeAppraiserReport) {
      const appraiserReport = await fetchAppraiserSiteReport(listingWithRelations)
      documents.push(appraiserReport)
    }

    // Packet-level tracked QR for the binder cover — one scannable code to the live listing across
    // the whole packet. Idempotent per listing; best-effort.
    const packetQr = await mintMarketingQr({
      brokerageId: auth.brokerageId,
      agentId: listing.agent_id ?? null,
      kind: "listing_packet",
      listingId: config.listingId,
      // First time a packet QR is minted for this listing, notify the agent (or broker-admin) to
      // confirm/assign the destination on the QR assignment page.
      notifyOwner: true,
      materialName: listing.address ?? undefined,
    })

    // PRINTABLE BINDER (owner ruling: "the listing packets need to take the
    // content and make it printable material for the listing"). The assembled
    // PacketDocuments are rendered through the client-PDF rail — pure spec
    // builder (lib/documents/listing-packet-pdf.ts) → produceClientDocument
    // (render → host on Supabase storage → generated_documents ledger row).
    // Best-effort per the producer's never-throws contract: a failed render
    // must NOT fail the packet — the content in config.content is still real.
    // The failure is RECORDED (config.print_error) and output_url stays null.
    let printedPdfUrl: string | null = null
    let printError: string | null = null
    try {
      const { listingPacketSpec } = await import("@/lib/documents/listing-packet-pdf")
      const { resolvePdfBrand, produceClientDocument } = await import("@/lib/documents/client-document-producer")
      const brand = await resolvePdfBrand(service, {
        brokerageId: auth.brokerageId,
        agentUserId: packetAgentUserId,
      })
      const dateLabel = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
      const spec = listingPacketSpec(
        documents,
        { address: listing.address, city: listing.city, state: listing.state, list_price: listing.list_price },
        brand,
        packetQr ? { scanUrl: packetQr.scanUrl, qrCodeDataUrl: packetQr.qrCodeDataUrl } : null,
        dateLabel,
      )
      const produced = await produceClientDocument(service, {
        brokerageId: auth.brokerageId,
        agentUserId: packetAgentUserId,
        listingId: config.listingId,
        documentType: "listing_packet",
        spec,
        metadata: { packetId: packet.id, sections: documents.map(d => d.type) },
      })
      if (produced.ok && produced.pdfUrl) printedPdfUrl = produced.pdfUrl
      else printError = produced.error ?? "PDF production failed"
    } catch (err) {
      printError = err instanceof Error ? err.message : String(err)
    }
    if (printError) console.error("[generateListingPacket] printable packet NOT produced:", printError)

    // Update packet job with generated content stored in config jsonb.
    // completed_at is stamped here because readers key off it (the open-house
    // dashboard shows when the packet was built). output_url now carries the
    // hosted printable binder PDF when production succeeded — ONE update sets
    // status/completed_at/config/output_url in a single round trip. On a
    // failed produce, output_url is null and config.print_error says why.
    const { error: completeError } = await supabase
      .from("listing_packet_jobs")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        output_url: printedPdfUrl,
        config: {
          ...config,
          sections: documents.map(d => d.type),
          content: documents,
          qr: packetQr
            ? { scanUrl: packetQr.scanUrl, qrCodeDataUrl: packetQr.qrCodeDataUrl, destinationType: packetQr.destinationType }
            : null,
          ...(printError ? { print_error: printError } : {}),
        },
      })
      .eq("id", packet.id)
    // supabase-js RESOLVES refusals — a swallowed error here would leave the job
    // stuck "queued" while reporting success to the caller.
    if (completeError) throw completeError

    revalidatePath(`/listings/${config.listingId}`)
    return {
      success: true,
      packetId: packet.id,
      documents: documents,
      message: `Generated ${documents.length} documents for listing packet`,
    }
  } catch (error) {
    console.error("Generate listing packet error:", error)
    return handleError(error, "generateListingPacket")
  }
}

// =====================================================
// PACKET DOCUMENT BUILDERS — INTERNAL, NOT SERVER ACTIONS
// =====================================================
//
// The six builders below (flyer, seller disclosure, utilities form, GIS, tax
// record, appraiser report) are called from exactly two places, both in this
// file: generateListingPacket (which the Listing Packet panel calls with the
// agent's document selection) and regeneratePacketDocument (its per-row Regenerate
// button). They were `export`ed, and in a "use server" module every export is a
// PUBLIC RPC endpoint — so each one published a callable that accepts
// `listing: any` straight from the browser and spends GPT-4o on whatever strings
// it is handed, against a listing the caller never had to own. requireCaller only
// proves the caller is signed in; there is no listing to scope to, because the
// listing arrives as a parameter.
//
// Un-exporting them removes six unscoped inference endpoints and changes nothing
// about the panel, which only ever used the four real actions.

// =====================================================
// AI LISTING FLYER GENERATION
// =====================================================

async function generateListingFlyer(listing: any) {
  // Auth gate — burns paid AI inference even without DB access
  const auth = await requireCaller()
  if (!auth.ok) return { type: "listing_flyer", name: "Marketing Flyer", status: "error" as const }

  try {
    const { text: flyerContent } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o",
      prompt: `Generate a professional real estate listing flyer for this property:

Property Details:
- Address: ${listing.address}, ${listing.city}, ${listing.state} ${listing.zip}
- Price: $${listing.list_price?.toLocaleString()}
- Bedrooms: ${listing.bedrooms}
- Bathrooms: ${listing.bathrooms}
- Square Feet: ${listing.square_feet?.toLocaleString()}
- Year Built: ${listing.year_built}
- Lot Size: ${listing.lot_size}
- Property Type: ${listing.property_type}
- MLS#: ${listing.mls_number}

Special Features: ${listing.features?.join(", ") || "N/A"}
Description: ${listing.description || "Beautiful property in excellent condition"}

Agent: ${(listing.agents?.users as any)?.first_name} ${(listing.agents?.users as any)?.last_name}
Phone: ${(listing.agents?.users as any)?.phone}
Email: ${(listing.agents?.users as any)?.email}

Generate a compelling flyer with:
1. Attention-grabbing headline
2. Key property highlights (bullet points)
3. Neighborhood/area highlights
4. Call to action
5. Open house information placeholder

Return as JSON:
{
  "headline": "...",
  "subheadline": "...",
  "highlights": ["...", "..."],
  "description": "...",
  "neighborhoodInfo": "...",
  "callToAction": "...",
  "layout": "modern" | "classic" | "luxury"
}`,
    })

    const flyerData = JSON.parse(flyerContent)

    // Attach a tracked, scannable QR so the printed flyer drives the prospect to the live listing
    // page (or RSVP). Reuses the shared tracked-QR core; idempotent per listing so re-generating the
    // flyer keeps the same code. Best-effort — a mint failure never blocks the flyer.
    const qr = await mintMarketingQr({
      brokerageId: listing.brokerage_id ?? auth.brokerageId,
      agentId: listing.agent_id ?? null,
      kind: "listing_flyer",
      listingId: listing.id ?? null,
    })

    return {
      type: "listing_flyer",
      name: `Listing Flyer - ${listing.address}`,
      content: {
        ...flyerData,
        qr: qr ? { scanUrl: qr.scanUrl, qrCodeDataUrl: qr.qrCodeDataUrl, destinationType: qr.destinationType } : null,
      },
      status: "generated" as const,
      generatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Generate flyer error:", error)
    return {
      type: "listing_flyer",
      name: `Listing Flyer - ${listing.address}`,
      status: "error" as const,
    }
  }
}

// =====================================================
// SELLER DISCLOSURE COMPILATION
// =====================================================

async function compileSellerDisclosure(listing: any) {
  // Auth gate — paid AI inference + reads disclosures
  const auth = await requireCaller()
  if (!auth.ok) return { type: "seller_disclosure", name: "Seller Disclosure", status: "error" as const }

  const supabase = await createClient()

  try {
    // Fetch existing disclosure documents for this listing
    const { data: disclosures } = await supabase
      .from("client_documents")
      .select("*")
      .eq("listing_id", listing.id)
      .ilike("doc_category", "%disclosure%")

    // Get state-specific disclosure requirements
    const stateRequirements = getStateDisclosureRequirements(listing.state)

    // Use AI to compile and verify completeness
    const { text: analysisResult } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o",
      prompt: `Analyze seller disclosure completeness for ${listing.state}:

Required disclosures for ${listing.state}:
${stateRequirements.join("\n")}

Documents on file:
${disclosures?.map((d) => d.document_name).join("\n") || "None"}

Property: ${listing.address}

Return JSON:
{
  "completionStatus": "complete" | "incomplete" | "needs_review",
  "missingDisclosures": ["..."],
  "presentDisclosures": ["..."],
  "recommendations": ["..."],
  "complianceScore": 0-100
}`,
    })

    const analysis = JSON.parse(analysisResult)

    return {
      type: "seller_disclosure",
      name: `Seller Disclosure Package - ${listing.address}`,
      content: {
        analysis,
        documents: disclosures,
        stateRequirements,
      },
      status: "generated" as const,
      generatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Compile disclosure error:", error)
    return {
      type: "seller_disclosure",
      name: `Seller Disclosure Package`,
      status: "error" as const,
    }
  }
}

// =====================================================
// SELLER UTILITIES FORM
// =====================================================

async function generateUtilitiesForm(listing: any) {
  const auth = await requireCaller()
  if (!auth.ok) return { type: "utilities_form", name: "Utilities Form", status: "error" as const }

  try {
    const { text: utilitiesContent } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o-mini",
      prompt: `Generate a seller utilities form for property at ${listing.address}, ${listing.city}, ${listing.state}.

Create a comprehensive utilities information form that sellers typically fill out, including:
1. Electric company and average monthly cost
2. Gas company and average monthly cost
3. Water/sewer provider and average monthly cost
4. Trash service provider
5. Internet/cable providers available
6. HOA information (if applicable)
7. Property tax information
8. Any special assessments

Return as JSON with exactly this shape (pre-fill values you can infer from the
location; use "" where the seller must fill it in):
{
  "electric": { "provider": "...", "avgMonthlyCost": "..." },
  "gas": { "provider": "...", "avgMonthlyCost": "..." },
  "waterSewer": { "provider": "...", "avgMonthlyCost": "..." },
  "trashService": { "provider": "..." },
  "internetCableProviders": ["...", "..."],
  "hoa": { "applicable": "...", "name": "...", "monthlyDues": "..." },
  "propertyTax": "...",
  "specialAssessments": "..."
}`,
    })

    const formData = JSON.parse(utilitiesContent)

    return {
      type: "utilities_form",
      name: `Seller Utilities Form - ${listing.address}`,
      content: formData,
      status: "generated" as const,
      generatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Generate utilities form error:", error)
    return {
      type: "utilities_form",
      name: `Seller Utilities Form`,
      status: "error" as const,
    }
  }
}

// =====================================================
// GIS MAP PROPERTY REPORT
// =====================================================

async function fetchGISPropertyReport(listing: any) {
  const auth = await requireCaller()
  if (!auth.ok) return { type: "gis_report", name: "GIS Property Report", status: "error" as const }

  try {
    // In production, this would call actual GIS APIs
    // For now, generate AI-enhanced property report
    const { text: gisContent } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o",
      prompt: `Generate a GIS property report summary for:
Address: ${listing.address}, ${listing.city}, ${listing.state} ${listing.zip}
Lot Size: ${listing.lot_size}

Include typical GIS report information:
1. Parcel boundaries description
2. Zoning classification
3. Flood zone status
4. School district
5. Utilities availability
6. Easements (typical for area)
7. Environmental considerations
8. Nearby amenities distances

Return as JSON with exactly this shape:
{
  "parcelBoundaries": "...",
  "zoningClassification": "...",
  "floodZoneStatus": "...",
  "schoolDistrict": "...",
  "utilitiesAvailability": "...",
  "easements": "...",
  "environmentalConsiderations": "...",
  "nearbyAmenities": ["...", "..."]
}`,
    })

    const gisData = JSON.parse(gisContent)

    return {
      type: "gis_report",
      name: `GIS Property Report - ${listing.address}`,
      content: {
        ...gisData,
        generatedFrom: "AI-enhanced (connect to county GIS for official data)",
        disclaimer: "This is a preliminary report. Official GIS data should be verified with county records.",
      },
      status: "generated" as const,
      generatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Fetch GIS report error:", error)
    return {
      type: "gis_report",
      name: `GIS Property Report`,
      status: "error" as const,
    }
  }
}

// =====================================================
// TAX RECORD REPORT
// =====================================================

async function fetchTaxRecordReport(listing: any) {
  const auth = await requireCaller()
  if (!auth.ok) return { type: "tax_record", name: "Property Tax Record", status: "error" as const }

  try {
    // In production, integrate with county assessor APIs
    const { text: taxContent } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o-mini",
      prompt: `Generate a property tax record summary for:
Address: ${listing.address}, ${listing.city}, ${listing.state} ${listing.zip}
List Price: $${listing.list_price}

Include typical tax record information:
1. Assessed value (estimate based on list price)
2. Annual property tax estimate
3. Tax rate for the area
4. Tax payment schedule
5. Any exemptions that may apply
6. Recent assessment history pattern
7. School taxes breakdown
8. Special district taxes

Return as JSON with exactly this shape:
{
  "assessedValue": "...",
  "annualPropertyTaxEstimate": "...",
  "taxRate": "...",
  "paymentSchedule": "...",
  "possibleExemptions": ["...", "..."],
  "assessmentHistory": "...",
  "schoolTaxes": "...",
  "specialDistrictTaxes": "..."
}`,
    })

    const taxData = JSON.parse(taxContent)

    return {
      type: "tax_record",
      name: `Tax Record Report - ${listing.address}`,
      content: {
        ...taxData,
        disclaimer: "Tax estimates only. Verify with county assessor for official records.",
        dataSource: "AI-estimated (connect to county assessor API for official data)",
      },
      status: "generated" as const,
      generatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Fetch tax record error:", error)
    return {
      type: "tax_record",
      name: `Tax Record Report`,
      status: "error" as const,
    }
  }
}

// =====================================================
// APPRAISER SITE PROPERTY REPORT
// =====================================================

async function fetchAppraiserSiteReport(listing: any) {
  const auth = await requireCaller()
  if (!auth.ok) return { type: "appraiser_report", name: "Appraiser Property Report", status: "error" as const }

  try {
    const { text: appraiserContent } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o",
      prompt: `Generate an appraiser-style property report for:
Address: ${listing.address}, ${listing.city}, ${listing.state} ${listing.zip}
Property Type: ${listing.property_type}
Bedrooms: ${listing.bedrooms}
Bathrooms: ${listing.bathrooms}
Square Feet: ${listing.square_feet}
Year Built: ${listing.year_built}
Lot Size: ${listing.lot_size}
List Price: $${listing.list_price}

Generate report sections:
1. Property identification and legal description format
2. Site analysis (topography, utilities, access)
3. Improvements description
4. Comparable properties consideration
5. Market conditions summary
6. Value indicators
7. Special considerations

Return as JSON with exactly this shape (professional appraiser-report tone):
{
  "propertyIdentification": "...",
  "siteAnalysis": "...",
  "improvementsDescription": "...",
  "comparableConsiderations": "...",
  "marketConditions": "...",
  "valueIndicators": ["...", "..."],
  "specialConsiderations": "..."
}`,
    })

    const appraiserData = JSON.parse(appraiserContent)

    return {
      type: "appraiser_report",
      name: `Appraiser Site Report - ${listing.address}`,
      content: {
        ...appraiserData,
        disclaimer:
          "This is not an official appraisal. For lending purposes, a licensed appraiser must be engaged.",
        reportType: "Property Information Summary",
      },
      status: "generated" as const,
      generatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Fetch appraiser report error:", error)
    return {
      type: "appraiser_report",
      name: `Appraiser Site Report`,
      status: "error" as const,
    }
  }
}

// =====================================================
// GET LISTING PACKET STATUS
// =====================================================

export async function getListingPacketStatus(listingId: string) {
  if (!isValidUUID(listingId)) {
    return { success: false, error: "Invalid listing ID" }
  }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()

  try {
    // Verify listing belongs to caller's brokerage
    const { data: listing } = await supabase
      .from("listings")
      .select("brokerage_id")
      .eq("id", listingId)
      .maybeSingle()
    if (!listing) return { success: false, error: "Listing not found" }
    if (listing.brokerage_id !== auth.brokerageId) return { success: false, error: "Forbidden" }

    const { data: packets, error } = await supabase
      .from("listing_packet_jobs")
      .select("*")
      .eq("listing_id", listingId)
      .eq("brokerage_id", auth.brokerageId)
      .order("created_at", { ascending: false })

    if (error) throw error

    return { success: true, packets }
  } catch (error) {
    console.error("Get packet status error:", error)
    return handleError(error, "getListingPacketStatus")
  }
}

// =====================================================
// AI PACKET QUALITY CHECK
// =====================================================

export async function aiPacketQualityCheck(packetId: string) {
  // The result family is restored at the export's boundary (lib/kernel/action-ledger.ts resultFamily): this export's refusals come
  // from two scopes, so its callers could no longer read the fields of its result. The body below is unchanged.
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  return familyOf(await (async () => {
  if (!isValidUUID(packetId)) {
    return { success: false, error: "Invalid packet ID" }
  }

  // Auth gate — burns paid AI inference
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  const { resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgered(auth, { action: "listing.packet.quality_check", subject: { type: "listing_packet_job", id: packetId }, riskClass: "LOW_RISK_WRITE" }, async () => {

  const supabase = await createClient()

  try {
    const { data: packet } = await supabase.from("listing_packet_jobs").select("*").eq("id", packetId).single()

    if (!packet) {
      return { success: false, error: "Packet not found" }
    }

    // Verify packet belongs to caller's brokerage
    if (packet.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Extract documents from config.content
    const documents = packet.config?.content || []

    const { text: qualityResult } = await generateText({
      brokerageId: auth.brokerageId,
      userId: auth.userId,
      model: "openai/gpt-4o",
      prompt: `Review this listing packet for quality and completeness:

Documents included:
${JSON.stringify(documents, null, 2)}

Configuration:
${JSON.stringify(packet.config, null, 2)}

Evaluate:
1. Document completeness (all requested items generated?)
2. Content quality (professional, accurate, compliant?)
3. Missing critical information
4. Compliance with real estate disclosure requirements
5. Presentation readiness for property display

Return JSON:
{
  "overallScore": 0-100,
  "completeness": 0-100,
  "quality": 0-100,
  "compliance": 0-100,
  "issues": ["..."],
  "recommendations": ["..."],
  "readyForDisplay": true/false
}`,
    })

    const qualityCheck = JSON.parse(qualityResult)

    // Update packet job with quality check in config
    await bestEffort(supabase
      .from("listing_packet_jobs")
      .update({
        config: {
          ...packet.config,
          quality_check: qualityCheck,
          quality_checked_at: new Date().toISOString(),
        },
      })
      .eq("id", packetId)
      .eq("brokerage_id", auth.brokerageId), "quality-check annotation on the packet job; the check result is returned to the caller")

    return { success: true, qualityCheck }
  } catch (error) {
    console.error("AI packet quality check error:", error)
    return handleError(error, "aiPacketQualityCheck")
  }
  }))
  })())
}

// =====================================================
// REGENERATE SPECIFIC DOCUMENT
// =====================================================

export async function regeneratePacketDocument(params: {
  packetId: string
  documentType: string
  customInstructions?: string
}) {
  if (!isValidUUID(params.packetId)) {
    return { success: false, error: "Invalid packet ID" }
  }

  // Auth gate — paid AI inference
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()

  try {
    const { data: packet } = await supabase
      .from("listing_packet_jobs")
      .select(`*, listings:listing_id(${LISTING_PUBLIC_COLUMNS})`)
      .eq("id", params.packetId)
      .single()

    if (!packet) {
      return { success: false, error: "Packet not found" }
    }

    // Verify packet belongs to caller's brokerage
    if (packet.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    let newDocument: PacketDocument

    switch (params.documentType) {
      case "listing_flyer":
        newDocument = await generateListingFlyer(packet.listings)
        break
      case "seller_disclosure":
        newDocument = await compileSellerDisclosure(packet.listings)
        break
      case "utilities_form":
        newDocument = await generateUtilitiesForm(packet.listings)
        break
      case "gis_report":
        newDocument = await fetchGISPropertyReport(packet.listings)
        break
      case "tax_record":
        newDocument = await fetchTaxRecordReport(packet.listings)
        break
      case "appraiser_report":
        newDocument = await fetchAppraiserSiteReport(packet.listings)
        break
      default:
        return { success: false, error: "Unknown document type" }
    }

    // Update documents in config.content
    const existingContent = packet.config?.content || []
    const updatedDocs = existingContent.map((doc: PacketDocument) =>
      doc.type === params.documentType ? newDocument : doc
    )

    // RE-RENDER THE PRINTABLE BINDER — the download must never serve a binder
    // that predates the document it just replaced. Same rail and same failure
    // semantics as generateListingPacket: a failed produce never fails the
    // regeneration; it is recorded in config.print_error and output_url goes
    // null so no reader hands out the stale PDF.
    let printedPdfUrl: string | null = null
    let printError: string | null = null
    try {
      const { listingPacketSpec } = await import("@/lib/documents/listing-packet-pdf")
      const { resolvePdfBrand, produceClientDocument } = await import("@/lib/documents/client-document-producer")
      const service = createServiceClient()
      const brand = await resolvePdfBrand(service, {
        brokerageId: auth.brokerageId,
        agentUserId: packet.agent_user_id ?? null,
      })
      const dateLabel = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
      const l = packet.listings ?? {}
      const spec = listingPacketSpec(
        updatedDocs,
        { address: l.address, city: l.city, state: l.state, list_price: l.list_price },
        brand,
        packet.config?.qr ?? null,
        dateLabel,
      )
      const produced = await produceClientDocument(service, {
        brokerageId: auth.brokerageId,
        agentUserId: packet.agent_user_id ?? null,
        listingId: packet.listing_id ?? null,
        documentType: "listing_packet",
        spec,
        metadata: { packetId: params.packetId, sections: updatedDocs.map((d: PacketDocument) => d.type), regenerated: params.documentType },
      })
      if (produced.ok && produced.pdfUrl) printedPdfUrl = produced.pdfUrl
      else printError = produced.error ?? "PDF production failed"
    } catch (err) {
      printError = err instanceof Error ? err.message : String(err)
    }
    if (printError) console.error("[regeneratePacketDocument] printable packet NOT re-produced:", printError)

    const nextConfig: Record<string, unknown> = {
      ...packet.config,
      content: updatedDocs,
      sections: updatedDocs.map((d: PacketDocument) => d.type),
    }
    if (printError) nextConfig.print_error = printError
    else delete nextConfig.print_error // a successful re-render clears the stale failure note

    const { error: regenUpdateError } = await supabase
      .from("listing_packet_jobs")
      .update({
        output_url: printedPdfUrl,
        config: nextConfig,
      })
      .eq("id", params.packetId)
      .eq("brokerage_id", auth.brokerageId)
    // supabase-js resolves refusals — an unread error here reports a regeneration
    // that never landed.
    if (regenUpdateError) throw regenUpdateError

    return { success: true, document: newDocument }
  } catch (error) {
    console.error("Regenerate document error:", error)
    return handleError(error, "regeneratePacketDocument")
  }
}

// =====================================================
// STATE DISCLOSURE REQUIREMENTS
// =====================================================

function getStateDisclosureRequirements(state: string): string[] {
  const requirements: Record<string, string[]> = {
    CA: [
      "Transfer Disclosure Statement (TDS)",
      "Natural Hazard Disclosure (NHD)",
      "Seller Property Questionnaire (SPQ)",
      "Lead-Based Paint Disclosure",
      "Smoke Detector Compliance",
      "Water Heater Bracing",
      "Megan's Law Disclosure",
    ],
    TX: [
      "Seller's Disclosure Notice",
      "Lead-Based Paint Disclosure",
      "MUD/PID Disclosure (if applicable)",
      "Property Tax Information",
    ],
    FL: [
      "Seller's Property Disclosure",
      "Lead-Based Paint Disclosure",
      "Radon Gas Disclosure",
      "HOA Disclosure (if applicable)",
      "Energy-Efficiency Rating Disclosure",
    ],
    NY: [
      "Property Condition Disclosure Statement",
      "Lead-Based Paint Disclosure",
      "Smoke/CO Detector Compliance",
      "Bed Bug Infestation History",
    ],
    // Add more states as needed
    DEFAULT: [
      "Seller's Property Disclosure",
      "Lead-Based Paint Disclosure (pre-1978)",
      "Known Defects Disclosure",
      "HOA Documents (if applicable)",
    ],
  }

  return requirements[state] || requirements.DEFAULT
}

// =====================================================
// AUTO-GENERATE PACKET AFTER LISTING GOES LIVE
// =====================================================

/**
 * Called by launchListingAction (app/actions/listings-kernel.ts) the moment a
 * listing goes live on the MLS — the exact event this whole module is named for
 * and, until now, the one thing nothing invoked. See the note at that call site
 * for the idempotency guard and why it is dispatched rather than awaited.
 */
export async function autoGeneratePacketOnLive(listingId: string, agentId: string) {
  // Default configuration for auto-generation
  const defaultConfig: ListingPacketConfig = {
    listingId,
    agentId,
    includeFlyer: true,
    includeSellerDisclosure: true,
    includeUtilitiesForm: true,
    includeGISReport: true,
    includeTaxRecord: true,
    includeAppraiserReport: true,
    createPhysicalBinder: true,
    deliveryMethod: "both",
    copies: 2,
  }

  return generateListingPacket(defaultConfig)
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
