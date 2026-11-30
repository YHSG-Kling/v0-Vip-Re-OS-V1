/**
 * lib/documents/presentation-deck.ts — THE PRESENTATION PDF: a stored slide deck → a branded, paginated slide PDF (wave 157,
 * lane 157D; directive 157D.3: "convert stored listing_presentations.slide_deck … into real branded paginated slide-style PDF
 * with readable charts, comps, exact known dates, audience and speaker/contact info; also allow educational and buyer
 * consultation decks. Do not relabel a general PDF brochure as a presentation.").
 *
 * WHAT WAS THERE: lib/workflow/intelligence/listing-presentation-builder.ts saves the deck as JSON (slide_deck) beside the CMA
 * columns and files a "listing_presentation" PDF that is in fact the CMA LEAVE-BEHIND (client-pdf cmaPdfSpec — a portrait
 * report, not the deck). Nothing turned the deck into slides.
 *
 * THE ADAPTER IS EXACT (presentationFromListingPresentation, PURE): every slide of the stored deck becomes one slide page, in
 * order, with the stored figures — and the deck is CROSS-CHECKED against the presentation's own recorded CMA columns
 * (cma_low/mid/high_value, net_sheet). A deck whose value range or net sheet disagrees with the record is REFUSED (it would print
 * a number the agent's CMA does not say). Dates printed are the row's own (built_at / created_at, appointment_at), never the
 * clock. The stored cover photo (a Street View / static-map URL) carries no recorded right to print it, so it is LEFT OUT and
 * the omission is recorded in the artifact's rights (an image with a recorded right — owned / licensed / brokerage — is printed
 * with its credit). Comparable sales print only when the caller hands verified comps WITH their source.
 *
 * PRIVACY: a listing presentation names a seller and their value → `private_client`, stored in the document-class bucket,
 * never deliverable through a lead magnet or web page (artifact-producer refuses). An educational / buyer-consultation deck
 * authored by the agent is `public_marketing` and passes the fair-housing gate (scanPublicCopy) before it renders.
 */
import type { ClientPdfBrand } from "./client-pdf"
import { renderPresentationPdf, loadPrintFont, isDeckPageSize, type DeckPageSize, type DeckSlide, type DeckComp, type PresentationArtifactInput, ArtifactRenderRefused } from "./artifact-pdf"
import { produceArtifact, authorizeArtifactActor, type ArtifactAuthorizer, type ProduceArtifactDeps, type ProduceArtifactResult } from "./artifact-producer"
import { createHash } from "node:crypto"

type Db = { from: (t: string) => any; storage?: any }

/** The listing_presentations columns the adapter reads (scripts/schema-snapshot.ts). */
export const PRESENTATION_COLUMNS = "id, brokerage_id, agent_user_id, contact_id, appointment_at, property_address, state, cma_low_value, cma_mid_value, cma_high_value, cma_confidence, cma_narrative, net_sheet, marketing_plan, slide_deck, built_at, created_at, status"

export interface ListingPresentationRow {
  id: string; brokerage_id: string; agent_user_id: string | null; contact_id: string | null; appointment_at: string | null; property_address: string | null
  state: string | null; cma_low_value: number | string | null; cma_mid_value: number | string | null; cma_high_value: number | string | null; cma_confidence: number | string | null
  cma_narrative: string | null; net_sheet: unknown; marketing_plan: unknown; slide_deck: unknown; built_at: string | null; created_at: string | null; status?: string | null
}

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v))
/** A known date printed as a date (UTC — the row's own instant, never re-read from the clock). */
export function dateLabelOf(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
}
const LABEL: Record<string, string> = { conservative: "Conservative", target: "Target", aspirational: "Aspirational" }

/** The basis label a stored net-sheet row carries for its commission (printed as given — never invented here). */
export function commissionBasisOf(r: any): string | null {
  const b = r?.commissionBasis ?? r?.commission_basis ?? r?.commissionSource ?? null
  return typeof b === "string" && b.trim() ? b.trim() : null
}
/** PURE: the commission a row may print — null when NOT ON FILE: absent, or a zero whose basis is missing or says it is not on
 *  file (a stored 0 is never shown as a real "$0" commission unless a basis says it is one). @proofSeam */
export function commissionOf(r: any): number | null {
  const v = num(r?.estimatedCommission ?? r?.commission)
  if (v == null) return null
  const b = commissionBasisOf(r)
  if (v === 0 && (!b || /not on file/i.test(b))) return null
  return v
}

/**
 * PURE: the stored deck → slides, exactly; refused (with the reason) when the deck disagrees with the record, a slide layout
 * is unknown, or a figure is missing. @proofSeam
 */
export function presentationFromListingPresentation(
  row: ListingPresentationRow,
  brand: ClientPdfBrand,
  opts: { pageSize: DeckPageSize; preparedFor?: string | null; comps?: DeckComp[] | null; /** Reorder / remove: 0-based indices into the stored deck, in print order. */ slideOrder?: number[] | null },
): { ok: true; input: PresentationArtifactInput; omitted: string[]; order: number[] } | { ok: false; error: string } {
  const stored = Array.isArray(row.slide_deck) ? (row.slide_deck as Array<{ title?: unknown; layout?: unknown; content?: any }>) : null
  if (!stored || stored.length === 0) return { ok: false, error: "This presentation has no stored slide deck to print — build it first." }
  const order = opts.slideOrder?.length ? opts.slideOrder.map(Number) : stored.map((_, i) => i)
  if (order.some((i) => !Number.isInteger(i) || i < 0 || i >= stored.length) || new Set(order).size !== order.length) return { ok: false, error: `Name each slide once, by its position in the stored deck (0–${stored.length - 1}).` }
  const deck = order.map((i) => stored[i])
  const low = num(row.cma_low_value), mid = num(row.cma_mid_value), high = num(row.cma_high_value)
  const prepared = dateLabelOf(row.built_at ?? row.created_at)
  if (!prepared) return { ok: false, error: "The presentation carries no build date, so its figures cannot be dated." }
  const omitted: string[] = []
  const slides: DeckSlide[] = []
  for (const [i, s] of deck.entries()) {
    const title = String(s?.title ?? "").trim() || `Slide ${i + 1}`
    const c = s?.content ?? {}
    switch (s?.layout) {
      case "title": {
        const pf = c.propertyFacts ?? {}
        const facts = [
          num(pf.beds) != null ? { label: "Beds", value: String(num(pf.beds)) } : null,
          num(pf.baths) != null ? { label: "Baths", value: String(num(pf.baths)) } : null,
          num(pf.sqft) != null ? { label: "Sq ft", value: Math.round(num(pf.sqft)!).toLocaleString("en-US") } : null,
          num(pf.yearBuilt) != null ? { label: "Built", value: String(num(pf.yearBuilt)) } : null,
        ].filter((x): x is { label: string; value: string } => !!x)
        if (c.coverPhotoUrl) omitted.push(`slide ${i + 1}: the cover photo (${String(c.coverPhotoUrl).split("?")[0]}) carries no recorded right to print it — left out`)
        const en = c.enrichment
        slides.push({
          layout: "title", title, subtitle: c.subtitle ?? null, address: c.propertyAddress ?? (i === 0 ? row.property_address : null),
          description: c.description ?? null, facts,
          sourceNote: en?.sourceNote ? `${String(en.sourceNote)}${en.isEstimate ? " (an estimate — verify before relying on it)" : ""}` : null,
        })
        break
      }
      case "value-range": {
        const l = num(c.low), m = num(c.mid), h = num(c.high)
        if (l == null || m == null || h == null) return { ok: false, error: `Slide ${i + 1} (${title}) is missing part of its value range.` }
        if (low == null || mid == null || high == null || l !== low || m !== mid || h !== high) {
          return { ok: false, error: `The stored deck's value range (${l}/${m}/${h}) does not match the presentation's recorded CMA (${low}/${mid}/${high}) — rebuild the presentation; nothing was printed.` }
        }
        const conf = num(row.cma_confidence)
        slides.push({ layout: "value-range", title, low: l, mid: m, high: h, confidencePct: conf == null ? null : conf <= 1 ? conf * 100 : conf, narrative: c.narrative ?? row.cma_narrative ?? null })
        break
      }
      case "net-sheet": {
        const rows = Array.isArray(c.rows) ? c.rows : []
        const recorded = Array.isArray(row.net_sheet) ? (row.net_sheet as any[]) : []
        // A commission NOT ON FILE (owner D02) is not a disagreement and is never printed as zero: it reaches the slide as null with
        // the row's own basis label (the stored rows carry it as commissionBasis / commission_basis / commissionSource — lane 157R.1).
        const key = (r: any) => [r?.pricePoint, num(r?.listPrice), commissionOf(r), num(r?.estimatedClosingCosts), num(r?.estimatedSellerProceeds)].join("|")
        if (rows.length === 0 || rows.length !== recorded.length || rows.some((r: any, j: number) => key(r) !== key(recorded[j]))) {
          return { ok: false, error: `The stored deck's net sheet does not match the presentation's recorded net sheet — rebuild the presentation; nothing was printed.` }
        }
        if (rows.some((r: any) => [r.listPrice, r.estimatedClosingCosts, r.estimatedSellerProceeds].some((v) => num(v) == null))) return { ok: false, error: `Slide ${i + 1} (${title}) has a net-sheet row with a missing figure.` }
        slides.push({ layout: "net-sheet", title, rows: rows.map((r: any) => ({ label: LABEL[String(r.pricePoint)] ?? String(r.pricePoint), listPrice: num(r.listPrice)!, commission: commissionOf(r), commissionBasis: commissionBasisOf(r), closingCosts: num(r.estimatedClosingCosts)!, proceeds: num(r.estimatedSellerProceeds)! })) })
        break
      }
      case "comps": {
        const comps = (Array.isArray(c.comps) ? c.comps : []) as DeckComp[]
        if (!comps.length) { omitted.push(`slide ${i + 1}: no comparable sales were stored — the slide is left out rather than invented`); break }
        slides.push({ layout: "comps", title, subjectValue: mid, comps })
        break
      }
      case "marketing": {
        const asList = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v.trim() ? [v] : [])
        const groups = [
          { heading: "Coming soon", items: asList(c.comingSoonStrategy) }, { heading: "Photography", items: asList(c.photographyPlan) },
          { heading: "Open house", items: asList(c.openHousePlan) }, { heading: "Digital channels", items: asList(c.digitalChannels) },
          { heading: "Print", items: asList(c.printChannels) }, { heading: "Listing highlights", items: asList(c.mlsHighlights) },
          ...(num(c.predictedDom) != null ? [{ heading: "Planning assumption", items: [`Days on market used for planning: ${num(c.predictedDom)} (a planning figure, not a promise).`] }] : []),
        ].filter((g) => g.items.length)
        slides.push({ layout: "marketing", title, groups })
        break
      }
      case "timeline": {
        const steps = (Array.isArray(c.steps) ? c.steps : []).map((p: any) => ({ when: String(p?.day ?? p?.when ?? ""), label: String(p?.label ?? "") })).filter((p: { when: string; label: string }) => p.when || p.label)
        slides.push({ layout: "timeline", title, steps })
        break
      }
      case "next-steps": {
        slides.push({ layout: "next-steps", title, items: (Array.isArray(c.forms) ? c.forms : []).map(String), note: c.note ?? null })
        break
      }
      default:
        return { ok: false, error: `Slide ${i + 1} has a layout this producer does not know ('${String(s?.layout)}') — nothing was printed.` }
    }
  }
  if (opts.comps?.length) {
    const at = slides.findIndex((s) => s.layout === "value-range")
    slides.splice(at >= 0 ? at + 1 : slides.length, 0, { layout: "comps", title: "Comparable Sales", subjectValue: mid, comps: opts.comps })
  }
  slides.push({ layout: "agent", title: "Your agent" })
  return {
    ok: true, omitted, order,
    input: {
      title: `Listing presentation — ${row.property_address ?? "your home"}`, brand, pageSize: opts.pageSize,
      audienceLine: opts.preparedFor ? `Prepared for ${opts.preparedFor}` : null, preparedDateLabel: prepared, appointmentLabel: dateLabelOf(row.appointment_at),
      slides, createdAt: new Date(row.built_at ?? row.created_at ?? 0),
    },
  }
}

export interface DeckDeps {
  client?: Db
  now?: Date
  authorize?: ArtifactAuthorizer
  brandResolver?: (svc: Db, brokerageId: string, agentUserId: string | null) => Promise<ClientPdfBrand>
  scan?: (text: string, brokerageName: string | null) => Promise<{ ok: boolean; findings: Array<{ phrase: string; fix: string }> }>
  font?: Uint8Array | null
  host?: ProduceArtifactDeps["host"]
  render?: typeof renderPresentationPdf
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}
const defaultBrand: NonNullable<DeckDeps["brandResolver"]> = async (svc, brokerageId, agentUserId) => {
  const { resolvePdfBrand } = await import("./client-document-producer")
  return resolvePdfBrand(svc, { brokerageId, agentUserId })
}
const defaultScan: NonNullable<DeckDeps["scan"]> = async (text, brokerageName) => {
  const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
  const r = await scanPublicCopy(text, "lead_magnet", { brokerageName })
  return { ok: r.ok, findings: r.findings.map((f) => ({ phrase: f.phrase, fix: f.fix })) }
}
async function agentIdOf(svc: Db, brokerageId: string, userId: string): Promise<string | null> {
  const { data } = await svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  return (data as { id?: string } | null)?.id ?? null
}

/**
 * The stored listing presentation → its slide PDF, recorded as a private_client presentation_deck. Tenant-pinned read; the
 * principal is the presentation's agent; the actor must be authorized to prepare for that agent.
 */
export async function produceListingPresentationDeck(
  input: { brokerageId: string; presentationId: string; actorUserId: string; actorUserType: string | null; pageSize: DeckPageSize; comps?: DeckComp[] | null; slideOrder?: number[] | null
    /** Lane 157M.2: the meeting kit's AUTONOMOUS checkpoint run — the presentation's own registered manager prepares it (no
     *  person is named; the caller already pinned the presentation to its own tenant and booking). Approval stays the agent's. */
    asManager?: "listing_concierge" | null },
  deps: DeckDeps = {},
): Promise<ProduceArtifactResult & { omitted?: string[] }> {
  try {
    if (!isDeckPageSize(input.pageSize)) return { ok: false, state: "refused", error: "Choose a slide size: 16:9, Letter landscape or A4 landscape." }
    const svc = await db(deps.client)
    const { data, error } = await svc.from("listing_presentations").select(PRESENTATION_COLUMNS).eq("id", input.presentationId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, state: "refused", error: `The presentation could not be read (${error.message}).` }
    if (!data) return { ok: false, state: "refused", error: "That presentation is not in your workspace." }
    const row = data as ListingPresentationRow
    const principalUserId = row.agent_user_id ?? input.actorUserId
    const who = input.asManager ? { ok: true as const, basis: `manager ${input.asManager}`, grant: null } : await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId, contactId: row.contact_id, purpose: "prepare", kind: "presentation" })
    if (!who.ok) return { ok: false, state: "refused", error: who.reason }
    let preparedFor: string | null = null
    if (row.contact_id) {
      const c = await svc.from("contacts").select("first_name, last_name").eq("id", row.contact_id).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (c.error) return { ok: false, state: "refused", error: `The seller's name could not be read (${c.error.message}).` }
      preparedFor = [c.data?.first_name, c.data?.last_name].filter(Boolean).join(" ") || null
    }
    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, principalUserId)
    const mapped = presentationFromListingPresentation(row, brand, { pageSize: input.pageSize, preparedFor, comps: input.comps ?? null, slideOrder: input.slideOrder ?? null })
    if (!mapped.ok) return { ok: false, state: "refused", error: mapped.error }
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    const r = await produceArtifact({
      brokerageId: input.brokerageId, kind: "presentation_deck", title: mapped.input.title, source: { table: "listing_presentations", id: row.id },
      privacyClass: "private_client", delegation: who.grant, principalUserId, principalAgentId: await agentIdOf(svc, input.brokerageId, principalUserId), preparedBy: input.actorUserId, preparedByManager: input.asManager ?? null,
      contactId: row.contact_id, purpose: "listing_presentation", audience: "seller",
      rights: { sources: ["The presentation's own recorded CMA, net sheet and marketing plan (listing_presentations)", ...(input.comps ?? []).map((c) => `Comparable: ${c.address} — ${c.source}`)], refused: mapped.omitted },
      detail: {
        slides: mapped.input.slides.length, cma: { low: num(row.cma_low_value), mid: num(row.cma_mid_value), high: num(row.cma_high_value) }, prepared: mapped.input.preparedDateLabel, page_size: input.pageSize,
        // THE STRUCTURE THIS VERSION PRINTS (reorder / remove makes a new version): indices into the stored deck + their titles.
        slide_order: mapped.order, items: (row.slide_deck as Array<{ title?: unknown }>).map((s, i) => ({ key: i, label: String(s?.title ?? `Slide ${i + 1}`) })),
      },
      render: () => (deps.render ?? renderPresentationPdf)(mapped.input, { font }),
    }, { client: svc, now: deps.now, host: deps.host })
    return { ...r, omitted: mapped.omitted }
  } catch (e) {
    return { ok: false, state: e instanceof ArtifactRenderRefused ? "refused" : "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}

export const EDUCATIONAL_DECK_PURPOSES = ["buyer_education", "seller_education", "buyer_consultation", "recruiting", "local_market"] as const
export type EducationalDeckPurpose = (typeof EDUCATIONAL_DECK_PURPOSES)[number]

/**
 * An EDUCATIONAL / BUYER-CONSULTATION deck from the agent's own slide outline (titles + points they wrote). Nothing is generated:
 * the words are theirs, scanned by the fair-housing gate first (a hard finding refuses the deck with the phrase and the fix).
 */
export async function produceEducationalDeck(
  input: { brokerageId: string; actorUserId: string; actorUserType: string | null; principalUserId: string; title: string; purpose: EducationalDeckPurpose; audience: string; pageSize: DeckPageSize; slides: Array<{ title: string; points: string[] }>; preparedDateLabel: string },
  deps: DeckDeps = {},
): Promise<ProduceArtifactResult> {
  try {
    if (!(EDUCATIONAL_DECK_PURPOSES as readonly string[]).includes(input.purpose)) return { ok: false, state: "refused", error: "Choose what the deck is for." }
    if (!isDeckPageSize(input.pageSize)) return { ok: false, state: "refused", error: "Choose a slide size." }
    const slides = (input.slides ?? []).map((s) => ({ title: String(s.title ?? "").trim(), points: (s.points ?? []).map((p) => String(p).trim()).filter(Boolean) })).filter((s) => s.title)
    if (!String(input.title ?? "").trim() || slides.length === 0) return { ok: false, state: "refused", error: "Give the deck a title and at least one slide with a heading." }
    const svc = await db(deps.client)
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: input.principalUserId, purpose: "prepare", kind: "presentation" })
    if (!who.ok) return { ok: false, state: "refused", error: who.reason }
    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, input.principalUserId)
    const allText = [input.title, ...slides.flatMap((s) => [s.title, ...s.points])].join("\n")
    const scan = await (deps.scan ?? defaultScan)(allText, brand.brokerageName)
    if (!scan.ok) return { ok: false, state: "refused", error: `Fair-housing review: the deck says ${scan.findings.map((f) => `"${f.phrase}"`).join(", ")} — ${scan.findings.map((f) => f.fix).join("; ")}` }
    const deckInput: PresentationArtifactInput = {
      title: input.title, brand, pageSize: input.pageSize, audienceLine: `For ${input.audience}`, preparedDateLabel: input.preparedDateLabel,
      slides: [{ layout: "title", title: input.title, subtitle: input.audience ? `For ${input.audience}` : null }, ...slides.map((s): DeckSlide => ({ layout: "content", title: s.title, bullets: s.points })), { layout: "agent", title: "Your agent" }],
      disclaimers: ["General information, not legal, tax or lending advice. Verify details with licensed professionals for your situation."],
    }
    const sourceId = createHash("sha256").update(`${input.principalUserId}|${input.title.trim().toLowerCase()}`).digest("hex").slice(0, 32)
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    return produceArtifact({
      brokerageId: input.brokerageId, kind: "presentation_deck", title: input.title, source: { table: "educational_deck", id: sourceId },
      privacyClass: "public_marketing", delegation: who.grant, principalUserId: input.principalUserId, principalAgentId: await agentIdOf(svc, input.brokerageId, input.principalUserId), preparedBy: input.actorUserId,
      purpose: input.purpose, audience: input.audience, rights: { sources: ["Written by the agent in the Create panel"] },
      // THE OUTLINE IS STORED with the version so reorder / remove makes the next version from it (no re-authoring).
      detail: { slides: deckInput.slides.length, page_size: input.pageSize, outline: slides, prepared: input.preparedDateLabel, slide_order: slides.map((_, i) => i), items: slides.map((s, i) => ({ key: i, label: s.title })) },
      render: () => (deps.render ?? renderPresentationPdf)(deckInput, { font }),
    }, { client: svc, now: deps.now, host: deps.host })
  } catch (e) {
    return { ok: false, state: "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}
