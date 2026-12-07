/**
 * scripts/buyer-constraints-guard.ts — THE BUYER PORTAL'S CONSTRAINTS, ORIGINS AND PHOTO SOURCES (wave 150, lane 150W).
 * `test:buyer-constraints`
 *
 * Owner rulings 2026-11-06 + directive canary 7:
 *   "2-acre minimum + 25-minute commute → only licensed active options with the stated constraints, or a helpful shortage
 *    explanation"; "the portal DISPLAYS RentCast sale listings (facts, with the MLS name shown as the source) and a buyer
 *    may SAVE one — a saved home carries its origin (idx_mls | rentcast_listing | buyer_url)"; "a buyer may also save a
 *    home by pasting the property's URL, stored as source_url"; "photos only from the tenant's IDX/MLS feed or the
 *    tenant user's own uploads — RentCast is never a photo source".
 *
 *   A. CONSTRAINTS (C27) — only a number the buyer said is a hard constraint, in the lot_size_unit vocabulary
 *   B. CANARY 7 — only licensed ACTIVE options that PROVE every stated constraint; misses/unknowns left out and counted
 *   C. SHORTAGE — an empty page explains itself from measured figures; never relaxes the buyer's constraint
 *   D. ORIGIN — saved_properties.source → idx_mls | rentcast_listing | buyer_url | tenant_listing | manual; m991 agrees
 *   E. PHOTOS — the one gate: RentCast / pasted link / manual / a stored IDX copy never show a photo; the tenant
 *      listing's attested + approved owner uploads (150XY's `listings.photos` shape) do; IDX shows live in search only
 *   F. RENTCAST DISPLAY — the MLS name is the source, RentCast the carrier of facts, never "verified active"
 *   G. SAVE FROM A LINK — address from the link's words, facts through the rail (customer audience), idempotent, tenant-stamped
 *   H. SAVE A RENTCAST LISTING — identifiers stamped on the buyer's own row, count-checked; facts never from the browser
 *   I. FAMILY (canary 7, second half) — every origin shares; facts only; the collaborator is never a contact or a lead
 *   J. WIRING (stripped source) — the doors are gated + ledgered; the engine holds constraints; surfaces read the gate
 *
 * POSITIVE CONTROLS: every absence claim is paired with a check that the finder sees the thing when it IS there.
 *
 * BLIND SPOTS (published): memSupabase runs no RLS and no CHECK, so m991's constraints are proven as SQL text only; the
 * capability rail is injected (no RentCast call is made); travel minutes are planted evidence (no Matrix call); the
 * engine's hold is proven on the pure function plus a stripped-source wiring read, not by driving searchPropertiesCore
 * end to end; link parsing knows the path shapes of the large portals — an unknown site saves as a link with "address
 * unknown"; pages are not rendered in a browser.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { memSupabase } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { extractLifestyleAsks } from "../lib/buyer-search/conversation-criteria"
import { explainCriteriaFit } from "../lib/buyer-search/explanation-generator"
import { LOT_UNITS, describeListingSource, readLotMinimum } from "../lib/buyer-search/explanation-evidence"
import type { HomeLocationEvidence } from "../lib/buyer-search/explanation-evidence"
import { emptyCriteria } from "../lib/buyer-search/conversational-search"
import { statedHardConstraints, answerStatedConstraints, type ConstraintCandidate } from "../lib/buyer-search/explanation-evidence"
import { licensedResultPhotoUrl } from "../lib/buyer-search/explanation-evidence"
import * as homes from "../lib/portal/saved-homes"
import * as share from "../lib/portal/collaborative-share"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const root = process.cwd()
const code = (rel: string) => stripComments(readFileSync(join(root, rel), "utf8"))
const raw = (rel: string) => readFileSync(join(root, rel), "utf8")
let pass = 0, fail = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

const BRK = "11111111-1111-4111-8111-111111111111"
const OTHER_BRK = "22222222-2222-4222-8222-222222222222"
const BUYER = "33333333-3333-4333-8333-333333333333"
const AGENT_USER = "55555555-5555-4555-8555-555555555555"
const NOW = new Date("2026-11-06T15:00:00Z")
const CANARY = "We need a 2-acre minimum and a 25-minute commute to Fort Hood."

const travel = (minutes: number | null): HomeLocationEvidence => ({
  home: null, amenities: null, surroundings: null, notes: [],
  travel: [{ target: "Fort Hood", placeLabel: "Fort Hood, TX", to: { lat: 31.13, lon: -97.78 }, profile: "driving", minutes, meters: minutes != null ? minutes * 1300 : null, assumption: "typical weekday traffic", observed_at: NOW.toISOString(), map: null }],
})
const criteria = (s: string) => ({ ...emptyCriteria(), lifestyle: extractLifestyleAsks(s) }) as never
const home = (acres: number | null, extra: Record<string, unknown> = {}) => ({ price: 450000, bedrooms: 3, bathrooms: 2, property_type: "single_family", city: "Killeen", lot_size: acres, lot_size_unit: acres == null ? null : "acres", ...extra }) as never

async function main() {
  console.log("\n A. CONSTRAINTS (C27) — only what the buyer said, in the lot_size_unit vocabulary")
  const asks = extractLifestyleAsks(CANARY)
  const cons = statedHardConstraints(asks)
  check("the canary sentence yields TWO hard constraints: 2 acres and 25 minutes to Fort Hood", cons.length === 2 && cons.some((c) => c.field === "lifestyle:outdoor_space" && c.bar === 2 && c.said === "2 acres") && cons.some((c) => c.field === "lifestyle:commute" && c.bar === 25 && /Fort Hood/.test(c.said)), JSON.stringify({ asks, cons }))
  check("NOTHING INVENTED: 'a big yard and an easy commute' → no hard constraint", statedHardConstraints(extractLifestyleAsks("a big yard and an easy commute to Fort Hood")).length === 0)
  check("POSITIVE CONTROL: the same words with numbers DO yield constraints", statedHardConstraints(extractLifestyleAsks("at least 2 acres and a commute to Fort Hood under 25 minutes")).length === 2)
  const sq = statedHardConstraints(extractLifestyleAsks("a lot of at least 87,120 sq ft"))
  check("a square-feet minimum is held in the buyer's own unit (said back as sq ft, measured as 2 acres)", sq.length === 1 && sq[0].said === "87,120 sq ft" && Math.abs(sq[0].bar - 2) < 1e-9, JSON.stringify(sq))
  const vocab = CHECK_VOCABULARIES.listings?.lot_size_unit ?? []
  check("the buyer's unit vocabulary IS listings.lot_size_unit (derived from the live CHECK cache)", vocab.length > 0 && [...LOT_UNITS].sort().join() === [...vocab].sort().join(), `${LOT_UNITS} vs ${vocab}`)
  check("the retired 'sqft' spelling is read once into 'square_feet'; an invented unit is refused", readLotMinimum({ value: 1000, unit: "sqft", stated_by: "buyer", literal: "1000 sq ft lot", confidence: "high" })?.unit === "square_feet" && readLotMinimum({ value: 1, unit: "hectares", stated_by: "buyer", literal: "x", confidence: "high" }) === null)
  check("an AI-stated minimum is never a constraint", statedHardConstraints([{ kind: "outdoor_space", label: "acreage", direction: "more", target: null, maxMinutes: null, lotMinimum: { value: 2, unit: "acres", stated_by: "ai" as never, literal: "2 acres", confidence: "high" }, evidence: "x" }]).length === 0)

  console.log("\n B. CANARY 7 — only licensed ACTIVE options that prove every stated constraint")
  const crit = criteria(CANARY)
  const cand = (ref: string, origin: ConstraintCandidate["origin"], status: string | null, acres: number | null, minutes: number | null): ConstraintCandidate =>
    ({ ref, label: ref, origin, status, fit: explainCriteriaFit(home(acres), crit, travel(minutes)) })
  const page: ConstraintCandidate[] = [
    cand("A-idx-2.5ac-20min", "idx_mls", "active", 2.5, 20),
    cand("B-rentcast-3ac-31min", "rentcast_listing", "Active", 3, 31),
    cand("C-own-1.4ac-18min", "tenant_listing", "active", 1.4, 18),
    cand("D-rentcast-nostatus-5ac-10min", "rentcast_listing", null, 5, 10),
    cand("E-pasted-link-6ac-5min", "buyer_url", "active", 6, 5),
    cand("F-idx-nolot-15min", "idx_mls", "active", null, 15),
    cand("G-idx-pending-4ac-12min", "idx_mls", "pending", 4, 12),
    cand("H-own-2ac-unmeasured", "tenant_listing", "active", 2, null),
  ]
  const ans = answerStatedConstraints(page, cons)
  check("ONLY the licensed, active home that meets BOTH is offered", ans.options.length === 1 && ans.options[0] === "A-idx-2.5ac-20min", JSON.stringify(ans.options))
  check("a home exactly AT the minimum (2.0 acres) meets it — 'at least' is inclusive", explainCriteriaFit(home(2), crit, travel(25)).matches.filter((m) => m.field.startsWith("lifestyle:")).length === 2)
  // Licensed-active is judged through the public door: with NO constraint every licensed active candidate is an option.
  const offered = (origin: ConstraintCandidate["origin"], status: string | null) => answerStatedConstraints([{ ref: "x", label: "x", origin, status, fit: null }], []).counts.notLicensedActive === 0
  check("a RentCast row with NO reported status is not offered (null is never upgraded to active)", !ans.options.includes("D-rentcast-nostatus-5ac-10min") && !offered("rentcast_listing", null))
  check("a home the buyer pasted from a link (or a manual row) is never offered back as a match", !ans.options.includes("E-pasted-link-6ac-5min") && !offered("buyer_url", "active") && !offered("manual", "active"))
  check("a pending listing is not offered", !ans.options.includes("G-idx-pending-4ac-12min"))
  check("POSITIVE CONTROL: a RentCast row reported Active IS licensed-active (and so are IDX and tenant listings)", offered("rentcast_listing", "Active") && offered("idx_mls", "active") && offered("tenant_listing", "active"))
  check("misses and unknowns are COUNTED, not shown (1 commute miss, 1 lot miss, 1 lot unknown, 1 drive unmeasured)",
    ans.counts.missed["lifestyle:commute"] === 1 && ans.counts.missed["lifestyle:outdoor_space"] === 1 && ans.counts.unknown["lifestyle:outdoor_space"] === 1 && ans.counts.unknown["lifestyle:commute"] === 1 && ans.counts.notLicensedActive === 3, JSON.stringify(ans.counts))
  check("with an option on the page there is no shortage explanation", ans.shortage === null)
  const none = answerStatedConstraints(page, [])
  check("no stated constraint → nothing is held (every licensed active home passes through untouched)", none.shortage === null && none.constraints.length === 0)

  console.log("\n C. SHORTAGE — the empty page explains itself and never relaxes the buyer's ask")
  const short = answerStatedConstraints(page.filter((c) => c.ref !== "A-idx-2.5ac-20min"), cons)
  check("no option → no home is offered", short.options.length === 0)
  const s = short.shortage
  check("the explanation names both must-haves in the buyer's words", !!s && /2 acres/.test(s.headline) && /25 minutes to Fort Hood/.test(s.headline), s?.headline)
  check("it says how many active homes were checked and why each group fell short", !!s && s.lines.some((l) => /checked 4 active homes/.test(l)) && s.lines.some((l) => /short on the drive/.test(l)) && s.lines.some((l) => /short on the land/.test(l)) && s.lines.some((l) => /don't publish a lot size/.test(l)) && s.lines.some((l) => /couldn't measure the drive/.test(l)), JSON.stringify(s?.lines))
  check("the ideas come from MEASURED near-misses (31 minutes; 1.4 acres) and leave the choice to the buyer", !!s && s.ideas.some((i) => /31 minutes/.test(i)) && s.ideas.some((i) => /1\.4 acres/.test(i)) && s.ideas.some((i) => /keep both exactly as they are/.test(i)), JSON.stringify(s?.ideas))
  check("transparency: the source of the answer is said, and unknowns are counted rather than guessed", !!s && /listing data and measured drive times/.test(s.transparency) && /won't loosen/.test(s.transparency))
  const BAD = /\b(dream home|act fast|won't last|hot market|don't miss|perfect home)\b/i
  check("care-first copy: no stock real-estate campaign phrase (R10)", !!s && !BAD.test([s.headline, ...s.lines, ...s.ideas, s.transparency].join(" ")))
  check("POSITIVE CONTROL: the phrase census sees a planted cliché", BAD.test("Your dream home won't last"))
  const empty = answerStatedConstraints([], cons)
  check("an empty search still answers kindly (no active listings to check)", !!empty.shortage && /didn't see any active listings/.test(empty.shortage.lines[0]))

  console.log("\n D. ORIGIN — the survivor `source` column carries it; m991 agrees")
  const o = homes.savedHomeOrigin
  check("idx/mls → idx_mls; rentcast → rentcast_listing; buyer_url → buyer_url", o({ source: "idx" }) === "idx_mls" && o({ source: "mls" }) === "idx_mls" && o({ source: "rentcast" }) === "rentcast_listing" && o({ source: "buyer_url" }) === "buyer_url")
  check("a tenant listing (listing_id / brokerage_listing) → tenant_listing; manual / none → manual", o({ source: null, listing_id: "L1" }) === "tenant_listing" && o({ source: "brokerage_listing" }) === "tenant_listing" && o({ source: "manual" }) === "manual" && o({}) === "manual")
  const m991 = raw("supabase/migrations/m991-saved-home-origin-and-source-url.sql")
  const arr = /saved_properties_source_check[\s\S]*?ARRAY\[([^\]]+)\]/.exec(m991)?.[1] ?? ""
  const m991Sources = [...arr.matchAll(/'([a-z_]+)'::text/g)].map((x) => x[1])
  const live = CHECK_VOCABULARIES.saved_properties?.source ?? []
  check("m991 keeps every live source value and adds buyer_url (the CHECK is widened, never narrowed)", live.length > 0 && live.every((v) => m991Sources.includes(v)) && m991Sources.includes("buyer_url"), `${m991Sources} ⊇ ${live}`)
  check("every m991 source value maps to an origin the owner named or the two existing ones", m991Sources.every((v) => (homes.SAVED_HOME_ORIGINS as readonly string[]).includes(o({ source: v }))) && ["idx_mls", "rentcast_listing", "buyer_url"].every((x) => m991Sources.map((v) => o({ source: v })).includes(x as never)))
  // THE RULE, not the waypoint: line 1 is the lane stamp while the file waits, the APPLIED LIVE stamp once the integrator applied it.
  const STAMP_LINE_1 = /^-- WRITTEN, NOT APPLIED \(wave 150, lane 150W\)|^-- ── APPLIED LIVE /
  check("the migration's line 1 carries a stamp (lane or applied)", STAMP_LINE_1.test(m991))
  check("m991 adds the two columns the code writes (source_url, mls_name) and the link-shape CHECKs", /ADD COLUMN IF NOT EXISTS source_url text/.test(m991) && /ADD COLUMN IF NOT EXISTS mls_name\s+text/.test(m991) && /saved_properties_buyer_url_has_link/.test(m991) && /saved_properties_source_url_shape/.test(m991))
  check("ONE vocabulary: m991 adds no parallel `origin` column", !/ADD COLUMN[^;]*\borigin\b/i.test(stripComments(m991.replace(/^--.*$/gm, ""))))

  console.log("\n E. PHOTOS — the one gate (owner R9)")
  const URL1 = "https://cdn.example.com/p.jpg"
  check("a RentCast listing NEVER shows a photo, even when a URL sits on the row", homes.licensedPhotoFor({ source: "rentcast", primary_photo_url: URL1 }) === null)
  check("a pasted link and a manual row never show a photo", homes.licensedPhotoFor({ source: "buyer_url", primary_photo_url: URL1 }) === null && homes.licensedPhotoFor({ source: "manual", primary_photo_url: URL1 }) === null)
  // 150XY's exact shape (lane150XY-notes `## Outside-lane`): { url, caption, order, source, media_id, uploaded_by,
  // ownership_attested_at, attestation_version }.
  const up = (url: string, order: number, extra: Record<string, unknown> = {}) => ({ url, caption: null, order, source: "owner_upload", media_id: `m-${order}`, uploaded_by: AGENT_USER, ownership_attested_at: NOW.toISOString(), attestation_version: "2026-11-06", ...extra })
  const ownPhotoOf = (photos: unknown, approved?: ReadonlySet<string>) => homes.licensedPhotoFor({ listing_id: "L1" }, photos, approved)?.url ?? null
  check("an IDX save shows NO stored photo (IDX photos render from the feed at display time, never copied onto a row)", homes.licensedPhotoFor({ source: "idx", primary_photo_url: URL1, mls_name: "Central Texas MLS" }) === null)
  const ownPhoto = homes.licensedPhotoFor({ listing_id: "L1", primary_photo_url: URL1 }, [up("https://own/2.jpg", 1), up("https://own/1.jpg", 0)])
  check("POSITIVE CONTROL: the tenant listing's attested owner upload IS shown, first in gallery order", ownPhoto?.url === "https://own/1.jpg" && ownPhoto.source === "tenant_listing_media")
  check("the saved row's own primary_photo_url copy is never read (unknown provenance)", homes.licensedPhotoFor({ listing_id: "L1", primary_photo_url: URL1 }) === null && homes.licensedPhotoFor({ listing_id: "L1", primary_photo_url: URL1 }, []) === null)
  check("LEGACY entries (a plain string, or no `source`) are never shown as owned", ownPhotoOf(["https://own/legacy.jpg"]) === null && ownPhotoOf([{ url: "https://own/legacy.jpg", order: 0 }]) === null)
  check("an owner upload missing its attestation, media_id or uploader is not shown", ownPhotoOf([up("https://own/a.jpg", 0, { ownership_attested_at: null })]) === null && ownPhotoOf([up("https://own/b.jpg", 0, { media_id: null })]) === null && ownPhotoOf([up("https://own/c.jpg", 0, { uploaded_by: null })]) === null)
  check("a photo entry from any other source (e.g. rentcast) inside listings.photos is skipped", ownPhotoOf([{ url: "https://rc/1.jpg", source: "rentcast", order: 0 }]) === null)
  check("APPROVAL-GATED: an upload not in the approved set is skipped; an empty set (unreadable approvals) shows none", ownPhotoOf([up("https://own/1.jpg", 0), up("https://own/2.jpg", 1)], new Set(["m-1"])) === "https://own/2.jpg" && ownPhotoOf([up("https://own/1.jpg", 0)], new Set()) === null)
  check("ownerUploadMediaIds lists exactly the owner-upload media ids", homes.ownerUploadMediaIds([up("https://own/1.jpg", 0), { url: "https://x", source: "rentcast", media_id: "rc" }, "https://legacy"]).join() === "m-0")
  check("the engine's half: a RentCast result row carries no photo; an IDX row does", licensedResultPhotoUrl("rentcast", URL1) === null && licensedResultPhotoUrl("idx", URL1) === URL1)

  console.log("\n F. RENTCAST DISPLAY — the MLS name is the source")
  const lab = describeListingSource("rentcast", { mlsName: "Unlock MLS" })
  check("a RentCast listing is labelled with its MLS as the source and RentCast as the facts carrier", /Listed on Unlock MLS/.test(lab.label) && /RentCast/.test(lab.label) && lab.verified_active_listing === false && lab.evidence_source === "provider:rentcast")
  check("without an MLS name the honest fallback stays", /RentCast property data/.test(describeListingSource("rentcast").label))
  check("the saved-home line names the MLS for a RentCast save and the site for a pasted link", /Listed on Unlock MLS/.test(homes.savedHomeSourceLine({ source: "rentcast", mls_name: "Unlock MLS" })) && /zillow\.com/.test(homes.savedHomeSourceLine({ source: "buyer_url", source_url: "https://www.zillow.com/homedetails/x" })))

  console.log("\n G. SAVE FROM A LINK — address from the link, facts through the rail, idempotent, tenant-stamped")
  const z = homes.parsePropertyLink("https://www.zillow.com/homedetails/1234-Oak-Hill-Dr-Killeen-TX-76542/29384_zpid/?utm_source=share#photos")
  check("Zillow: '1234 Oak Hill Dr', Killeen, TX 76542; tracking + fragment stripped", !("error" in z) && z.address?.street === "1234 Oak Hill Dr" && z.address.city === "Killeen" && z.address.state === "TX" && z.address.zip === "76542" && !z.url.includes("utm_") && !z.url.includes("#"), JSON.stringify(z))
  const rl = homes.parsePropertyLink("https://www.realtor.com/realestateandhomes-detail/77-Ranch-Rd_Copperas-Cove_TX_76522_M12345-67890")
  check("Realtor.com: '77 Ranch Rd', Copperas Cove", !("error" in rl) && rl.address?.street === "77 Ranch Rd" && rl.address.city === "Copperas Cove" && rl.address.zip === "76522", JSON.stringify(rl))
  const rf = homes.parsePropertyLink("https://www.redfin.com/TX/Harker-Heights/500-Mesa-Verde-Ct-76548/home/123456")
  check("Redfin: '500 Mesa Verde Ct', Harker Heights, TX 76548", !("error" in rf) && rf.address?.street === "500 Mesa Verde Ct" && rf.address.city === "Harker Heights" && rf.address.state === "TX" && rf.address.zip === "76548", JSON.stringify(rf))
  const unk = homes.parsePropertyLink("https://example-broker.com/listing/9f8e7d")
  check("an unknown site's link is accepted with address UNKNOWN (never guessed)", !("error" in unk) && unk.address === null)
  check("non-links and non-web schemes are refused", "error" in homes.parsePropertyLink("javascript:alert(1)") && "error" in homes.parsePropertyLink("not a link") && "error" in homes.parsePropertyLink("ftp://x.com/a") && "error" in homes.parsePropertyLink("https://user:pw@x.com/a"))
  check("the save key is stable for the same link (one row per buyer + link)", !("error" in z) && z.key === (homes.parsePropertyLink("https://www.zillow.com/homedetails/1234-Oak-Hill-Dr-Killeen-TX-76542/29384_zpid/") as { key: string }).key)

  const db = memSupabase({ saved_properties: [{ id: "other-tenant", brokerage_id: OTHER_BRK, contact_id: BUYER, source: "buyer_url", external_property_id: (z as { key: string }).key, source_url: "https://x" }] }, { uuidIds: true })
  const calls: Array<Record<string, unknown>> = []
  const lookup = async (req: any) => {
    calls.push(req)
    return { found: true, rungsTried: ["cache"], skipped: [], facts: { address: "1234 Oak Hill Dr", city: "Killeen", state: "TX", zip: "76542", beds: 4, baths: 2.5, sqft: 2400, yearBuilt: 2004, lotSize: 2.3, propertyType: "single_family", listingStatus: "active", listPrice: 489000, estimatedValue: 999999, taxAssessedValue: 111, annualPropertyTax: 1, propertyTaxYear: 2025, hoaMonthly: null, mlsNumber: "MLS-778", listingUrl: null, lat: null, lon: null, isEstimate: false, source: "rentcast", sourceNote: "" } } as any
  }
  const ctx = { brokerageId: BRK, contactId: BUYER, ownerUserId: AGENT_USER }
  const r1 = await homes.saveHomeFromLink(db as never, ctx, "https://www.zillow.com/homedetails/1234-Oak-Hill-Dr-Killeen-TX-76542/29384_zpid/", { lookup, now: NOW })
  const mine = db.tables.saved_properties.filter((r) => r.brokerage_id === BRK)
  check("the link save creates ONE row in the buyer's tenant, origin buyer_url, with the link as source_url", r1.ok && r1.created && mine.length === 1 && mine[0].source === "buyer_url" && /^https:\/\/www\.zillow\.com\/homedetails\//.test(mine[0].source_url) && mine[0].contact_id === BUYER && mine[0].user_id === AGENT_USER, JSON.stringify(mine))
  check("the facts came through the rail as a CUSTOMER lookup for the address read from the link", calls.length === 1 && calls[0].audience === "customer" && calls[0].purpose === "conversation" && calls[0].brokerageId === BRK && (calls[0].address as any)?.street === "1234 Oak Hill Dr")
  check("public listing facts are stored (address, beds, baths, sqft, MLS number, the ACTIVE asking price)", mine[0].bedrooms === 4 && mine[0].sqft === 2400 && mine[0].mls_number === "MLS-778" && mine[0].list_price === 489000 && mine[0].property_address === "1234 Oak Hill Dr")
  check("NO valuation, tax basis or photo is stored for the portal contact (no financials but their own)", !mentionsFigure(JSON.stringify(mine[0]), "999999") && !("estimated_value" in mine[0]) && mine[0].primary_photo_url === null)
  check("CONTROL (figure finder): it sees a figure that is in the data, and not the same digits inside a run-minted id or timestamp — where a plain substring search is fooled", figureFinderControl())
  const r2 = await homes.saveHomeFromLink(db as never, ctx, "https://www.zillow.com/homedetails/1234-Oak-Hill-Dr-Killeen-TX-76542/29384_zpid/?utm_campaign=x", { lookup, now: NOW })
  check("saving the same link again refreshes the one row (idempotent)", r2.ok && !r2.created && db.tables.saved_properties.filter((r) => r.brokerage_id === BRK).length === 1)
  check("another tenant's row with the same link is never touched", db.tables.saved_properties.find((r) => r.id === "other-tenant")?.source_url === "https://x")
  const soldLookup = async (req: any) => ({ ...(await lookup(req)), facts: { ...(await lookup(req)).facts, listingStatus: "sold" } })
  const r3 = await homes.saveHomeFromLink(db as never, ctx, "https://www.redfin.com/TX/Harker-Heights/500-Mesa-Verde-Ct-76548/home/123456", { lookup: soldLookup, now: NOW })
  check("a home reported SOLD keeps its facts but no asking price (a stale price misleads)", r3.ok && db.tables.saved_properties.find((r) => r.id === (r3 as { savedId: string }).savedId)?.list_price === null)
  const r4 = await homes.saveHomeFromLink(db as never, ctx, "https://example-broker.com/listing/9f8e7d", { lookup, now: NOW })
  check("an unreadable link still saves (link only), says so, and spends no lookup", r4.ok && r4.created && !r4.resolved && r4.notes.some((n) => /couldn't read an address/.test(n)) && calls.length === 4, `calls=${calls.length}`)
  const missLookup = async () => ({ found: false, facts: null, rungsTried: [], skipped: [] }) as any
  const r5 = await homes.saveHomeFromLink(db as never, ctx, "https://www.realtor.com/realestateandhomes-detail/77-Ranch-Rd_Copperas-Cove_TX_76522_M1", { lookup: missLookup, now: NOW })
  check("a link whose facts aren't found keeps the address it read and tells the buyer the agent will fill in the rest", r5.ok && !r5.resolved && db.tables.saved_properties.find((r) => r.id === (r5 as { savedId: string }).savedId)?.property_address === "77 Ranch Rd")
  const refused = memSupabase({ saved_properties: [] }, { refuse: { saved_properties: "permission denied" } })
  const r6 = await homes.saveHomeFromLink(refused as never, ctx, "https://www.zillow.com/homedetails/1234-Oak-Hill-Dr-Killeen-TX-76542/1_zpid/", { lookup })
  check("a refused read is reported as a failure, never as a save", !r6.ok)

  console.log("\n H. SAVE A RENTCAST LISTING — identifiers on the buyer's own row, count-checked")
  const rdb = memSupabase({ saved_properties: [
    { id: "rc1", brokerage_id: BRK, contact_id: BUYER, source: "rentcast", external_property_id: "123-Main-St,-Killeen,-TX-76542", primary_photo_url: "https://vendor/photo.jpg" },
    { id: "rc-other", brokerage_id: OTHER_BRK, contact_id: BUYER, source: "rentcast", external_property_id: "123-Main-St,-Killeen,-TX-76542" },
  ] })
  const ref = homes.cleanListingRef({ externalId: "123-Main-St,-Killeen,-TX-76542", mlsNumber: "CTX-5521", mlsName: "Central Texas MLS", address: "123 Main St", price: 1 })
  check("the browser's reference keeps identifiers only (a posted price is dropped)", !!ref && ref.mlsNumber === "CTX-5521" && !("price" in ref))
  check("a malformed reference is refused", homes.cleanListingRef({ externalId: "<script>" }) === null && homes.cleanListingRef({ externalId: "ok", mlsNumber: "bad number!" })?.mlsNumber === null)
  const st = await homes.stampRentcastListingSave(rdb as never, { brokerageId: BRK, contactId: BUYER }, ref!)
  const rc1 = rdb.tables.saved_properties.find((r) => r.id === "rc1")!
  check("the save carries its rentcast_listing origin: listing id + MLS number + MLS name; any vendor photo cleared", st.ok && rc1.mls_number === "CTX-5521" && rc1.mls_name === "Central Texas MLS" && rc1.primary_photo_url === null && homes.savedHomeOrigin(rc1) === "rentcast_listing")
  check("another tenant's identical row is not stamped", !rdb.tables.saved_properties.find((r) => r.id === "rc-other")?.mls_name)
  const st0 = await homes.stampRentcastListingSave(rdb as never, { brokerageId: BRK, contactId: BUYER }, { externalId: "no-such-listing" })
  check("a stamp that matches nothing is reported, not called a success (count-checked)", !st0.ok)

  console.log("\n I. FAMILY — every origin shares, facts only, the collaborator is never a contact or a lead")
  const fdb = memSupabase({
    contacts: [{ id: BUYER, brokerage_id: BRK, first_name: "Dana", email: "dana@example.com" }],
    leads: [],
    saved_properties: [
      { id: "s-idx", brokerage_id: BRK, contact_id: BUYER, source: "idx", external_property_id: "idx-1", property_address: "1 Feed Ln", primary_photo_url: "https://idx/1.jpg", mls_name: "Central Texas MLS", dismissed: false },
      { id: "s-rc", brokerage_id: BRK, contact_id: BUYER, source: "rentcast", external_property_id: "rc-9", property_address: "9 Vendor Way", primary_photo_url: "https://vendor/9.jpg", mls_name: "Unlock MLS", dismissed: false },
      { id: "s-url", brokerage_id: BRK, contact_id: BUYER, source: "buyer_url", external_property_id: "url:abc", source_url: "https://www.zillow.com/homedetails/x", property_address: "5 Link Rd", primary_photo_url: "https://zillow/5.jpg", dismissed: false },
      { id: "s-own", brokerage_id: BRK, contact_id: BUYER, source: "brokerage_listing", listing_id: "L-own", property_address: "3 Own Ct", primary_photo_url: "https://own/legacy.jpg", dismissed: false },
    ],
    listing_media: [
      { id: "m-approved", brokerage_id: BRK, is_approved: true },
      { id: "m-unapproved", brokerage_id: BRK, is_approved: false },
    ],
    collaborative_searches: [], collaborative_search_members: [], collaborative_search_properties: [], property_family_ratings: [], property_consensus: [],
  }, { stampCreatedAt: true, uuidIds: true })
  let tokenN = 0
  const sh = await share.shareCollection(fdb as never, { brokerageId: BRK, buyerContactId: BUYER, actorUserId: AGENT_USER, listingRefs: ["idx-1", "rc-9", "url:abc", "L-own"], collaborator: { name: "Mom", email: "mom@example.com" }, scope: "feedback_only", now: NOW }, {
    checkSuppression: async () => ({ suppressed: false }), sendEmailInvite: async () => ({ ok: true }), tokenFactory: () => `tok-${++tokenN}-${"y".repeat(40)}`,
  })
  const shared = fdb.tables.collaborative_search_properties
  check("all three origins share (IDX/MLS, RentCast listing, pasted link) beside a tenant listing", sh.ok && sh.sharedHomeIds.length === 4 && shared.length === 4, JSON.stringify(sh))
  const pd = (addr: string) => shared.find((p) => p.property_data?.address === addr)?.property_data ?? {}
  check("photos follow the one gate: no stored IDX copy, no RentCast or pasted-link URL is ever shared", pd("1 Feed Ln").photo === null && pd("9 Vendor Way").photo === null && pd("5 Link Rd").photo === null)
  check("a tenant listing with no embedded media never shares its saved row's legacy primary_photo_url", pd("3 Own Ct").photo === null)
  // memSupabase runs no embed, so the `listings(photos)` half is driven directly on the row PostgREST would return.
  const ownRow = { source: "brokerage_listing", listing_id: "L-own", property_address: "3 Own Ct", primary_photo_url: "https://own/legacy.jpg", listings: { photos: [up("https://own/unapproved.jpg", 0, { media_id: "m-unapproved" }), up("https://own/approved.jpg", 1, { media_id: "m-approved" })] } }
  const appr = await share.approvedUploadIds(fdb as never, BRK, [ownRow])
  const apprOther = await share.approvedUploadIds(fdb as never, OTHER_BRK, [ownRow])
  check("approvals are read tenant-confined: only the approved upload id, none for another tenant", appr.error === null && [...appr.ids].join() === "m-approved" && apprOther.ids.size === 0)
  check("POSITIVE CONTROL: the tenant listing shares its APPROVED, attested owner upload — not the unapproved one, not the legacy copy", share.sharedFactsFromSaved(ownRow, appr.ids).photo === "https://own/approved.jpg" && share.sharedFactsFromSaved(ownRow).photo === null)
  const apprRefused = await share.approvedUploadIds(memSupabase({ listing_media: [] }, { refuse: { listing_media: "permission denied" } }) as never, BRK, [ownRow])
  check("an unreadable approval list reports its error and yields no ids (fail closed)", !!apprRefused.error && apprRefused.ids.size === 0)
  check("each shared home says where it came from (MLS name / site)", /Unlock MLS/.test(pd("9 Vendor Way").source_line ?? "") && /zillow\.com/.test(pd("5 Link Rd").source_line ?? ""))
  if (sh.ok) {
    const view = await share.collaboratorView(fdb as never, sh.token, NOW)
    const target = view.ok ? view.view.homes.find((h) => h.facts.address === "9 Vendor Way") : null
    const op = target ? await share.recordCollaboratorOpinion(fdb as never, sh.token, { sharedHomeId: target.id, vote: "like", comment: "Love the porch" }, { tellShoppingAgent: async () => true }, NOW) : { ok: false }
    const rating = fdb.tables.property_family_ratings.find((r) => r.property_id === target?.id)
    check("the family opinion is scoped to the selected saved home", op.ok && !!rating && rating.property_id === target!.id && fdb.tables.property_family_ratings.length === 1)
    check("the family member is NOT made a contact or a lead", fdb.tables.contacts.length === 1 && fdb.tables.leads.length === 0)
    check("POSITIVE CONTROL: the contact/lead counters see a planted row", (() => { const t = memSupabase({ contacts: [{ id: "x" }, { id: "y" }] }); return t.tables.contacts.length === 2 })())
  }

  console.log("\n J. WIRING (stripped source)")
  const act = code("app/actions/buyer-search/conversational-search.ts")
  const door = act.slice(act.indexOf("export async function saveHomeFromLinkAction"))
  check("saveHomeFromLinkAction is gated FIRST (gateBuyer → requireContactAccess) and ledgered", door.indexOf("gateBuyer(") > 0 && door.indexOf("gateBuyer(") < door.indexOf("saveHomeFromLink(") && /withActionLedger\(/.test(door) && /buyer_search\.home\.save_link/.test(door))
  check("the tenant on the save is the gate's (g.brokerageId), never a body field", /brokerageId: g\.brokerageId, contactId: input\.contactId, ownerUserId/.test(door) && !/input\.brokerageId/.test(door))
  check("the RentCast save stamps its origin through the gated reaction door, count-checked", /stampRentcastListingSave\(g\.svc/.test(act) && /cleanListingRef\(/.test(act))
  const eng = code("lib/buyer-search/search-engine.ts")
  check("the engine holds the buyer's stated constraints and returns the answer", /statedHardConstraints\(fitCriteria\.lifestyle/.test(eng) && /answerStatedConstraints\(/.test(eng) && /results = pageResults\.filter/.test(eng) && /constraint_answer: constraintAnswer/.test(eng))
  check("the engine shows a RentCast row's MLS as its source and passes photos through the gate", /mlsName: isExternal \?/.test(eng) && /__photo_url: licensedResultPhotoUrl\(e\.source, e\.photoUrl\)/.test(eng))
  check("ONE origin vocabulary: the engine names a candidate's origin through savedHomeOrigin", /origin: savedHomeOrigin\(/.test(eng))
  check("the criteria turn records only a well-formed buyer-stated lot minimum", /lotMinimum: validLotMinimum\(l\.lotMinimum\) \? l\.lotMinimum : null/.test(code("lib/buyer-search/criteria-turn.ts")))
  const nl = code("app/portal/[contactId]/search/PortalNlSearch.tsx")
  check("the portal search shows the hold and the shortage explanation", /hold\.shortage\.headline/.test(nl) && /hold\.shortage\.ideas/.test(nl) && /hold\.shortage\.transparency/.test(nl))
  const pageSrc = code("app/portal/[contactId]/search/page.tsx")
  check("the saved-homes card reads its photo through licensedPhotoFor (no raw primary_photo_url <img>)", /licensedPhotoFor\(item/.test(pageSrc) && !/src=\{item\.primary_photo_url\}/.test(pageSrc))
  check("POSITIVE CONTROL: the raw-photo finder sees a planted raw <img>", /src=\{item\.primary_photo_url\}/.test("<img src={item.primary_photo_url} />"))
  check("the saved card names each home's origin and never links to /properties/null", /savedHomeSourceLine\(item\)/.test(pageSrc) && /item\.listing_id \?/.test(pageSrc))
  check("the saved-homes read reads its { error } (an unreadable list is not 'No saved properties yet')", /savedResult\.error/.test(pageSrc))
  check("the link card is mounted and imports a server action only (proxy-graph budget)", /<SaveHomeFromLinkCard contactId=\{contactId\} \/>/.test(pageSrc) && !/from "@\/lib\//.test(code("app/portal/[contactId]/search/SaveHomeFromLinkCard.tsx")))
  const shareSrc = code("lib/portal/collaborative-share.ts")
  check("the family share reads photos through the gate with listings.photos and the approved set", /licensedPhotoFor\(r, r\.listings\?\.photos, approvedMediaIds\)/.test(shareSrc) && /listings\(photos\)/.test(shareSrc) && /\.eq\("is_approved", true\)/.test(shareSrc))
  const collabAct = code("app/actions/collaborative-search.ts")
  check("the second share door (addPropertyToSearch) uses the same columns and approvals", /\.select\(SHARE_SAVED_COLUMNS\)/.test(collabAct) && /sharedFactsFromSaved\(row, approvals\.ids\)/.test(collabAct))
  check("the portal card passes the approved set (an owner upload shows only once approved)", /licensedPhotoFor\(item, item\.listings\?\.photos, approvedMediaIds\)/.test(pageSrc) && /from\("listing_media"\)/.test(pageSrc))
  check("the link save never fetches the linked page (no fetch in saved-homes)", !/\bfetch\(/.test(code("lib/portal/saved-homes.ts")))
  check("POSITIVE CONTROL: the fetch finder sees a planted fetch", /\bfetch\(/.test("await fetch(url)"))

  await shoppingAgentInternalListings()

  console.log(`\n RESULT: ${pass} passed, ${fail} failed${fail ? ` — ${failures.join(" | ")}` : ""}`)
  if (fail === 0) console.log(" BUYER_CONSTRAINTS_PASS")
  process.exit(fail === 0 ? 0 : 1)
}

// ─── K. WAVE 153 (lane 153E) — THE SHOPPING AGENT SEARCHES THE TENANT'S OWN PLATFORM LISTINGS ─────────────────────────
// Owner (verbatim, 2026-11-14): "the tenant or user's listings that they created on the platform should be searchable
// for the shopping agent." Directive E3: published listings found alongside licensed outside sources; Coming Soon only
// under policy; never drafts / withdrawn / expired / sold / archived as active; origin + freshness; dedup against the
// IDX / RentCast copy keeping provenance and photo rights; status changes reflected promptly.
//
// DRIVEN END TO END: the REAL searchPropertiesCore on the in-memory client — loaded through a fresh module URL so three
// SEAMS (node:module registerHooks, the scripts/marketing-qr-simulator.ts pattern) bind to IT: the service client → the
// in-memory client; the outside-listings search → injected IDX / RentCast rows; the NL parser's model lane → rules only
// (no network, no model). SIMULATED — no live provider, no database.
async function shoppingAgentInternalListings(): Promise<void> {
  console.log("\n K. SHOPPING AGENT INTERNAL LISTINGS (153E) — own inventory + outside sources, one home one result, no stale active")
  const id = (n: number) => `00000000-0000-4000-8153-${String(n).padStart(12, "0")}`
  const L_ACTIVE = id(201), L_CONDO4 = id(202), L_DRAFT = id(203), L_WITHDRAWN = id(204), L_SOLD = id(205), L_EXPIRED = id(206), L_ARCHIVED = id(207), L_CS = id(208), L_OTHER = id(209), L_SIGNED = id(210)
  const BUYER3 = id(250)
  const listing = (lid: string, over: Record<string, unknown>) => ({ id: lid, brokerage_id: BRK, address: null, city: "Austin", state: "TX", zip: "78701", list_price: 450000, bedrooms: 3, bathrooms: 2, sqft: 1800, property_type: "single_family", primary_photo_url: null, mls_number: null, deleted_at: null, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-10T00:00:00Z", sold_date: null, ...over })
  const policyEntry = (attested: boolean) => ({ coming_soon_policy: { mls: { abor: { mls_slug: "abor", mls_name: "ABoR MLS", state_codes: ["TX"], permitted: true, max_days: 21, showings_permitted: false, mls_submission_within_business_days: 1, street_address_disclosure_permitted: false, source: { url: "https://www.abor.example/rules", rule_ref: "Sec 18.1", title: null, verified_on: null }, attestation: attested ? { user_id: "u-comp", user_type: "compliance_officer", at: "2026-11-01" } : null } } } })
  // THE SALE IS DATED FROM THE RUN, NOT ON A CALENDAR DAY. The engine keeps a sold listing's outside copy suppressed for a
  // window after the sale (SOLD_OUTRANKS_OUTSIDE_COPY_DAYS) and measures that from the real now — it has no clock seam.
  // The fixture's sale was "2026-11-05", so both suppression counts below were right until that window closed: measured
  // with a shifted clock, the two checks went red on 2027-03-05 (day 120) and would have stayed red. A calendar date in a
  // window fixture is a waypoint (CLAUDE.md §2). Yesterday is inside the window on any day; the window is asserted as a
  // rule, with its control, after the first search.
  const soldOn = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)
  const world = (settings: Record<string, unknown> | null, soldDate: string = soldOn(1)) => memSupabase({
    contacts: [{ id: BUYER3, brokerage_id: BRK, agent_id: null, first_name: "Bea", last_name: "Buyer", notes: null, created_at: "2026-11-01T00:00:00Z" }],
    conversation_insights: [], brokerages: [{ id: BRK, name: "Alder Realty", dba: null, state: "TX" }, { id: OTHER_BRK, name: "Other Realty", dba: null, state: "TX" }],
    brokerage_settings: settings ? [{ brokerage_id: BRK, settings }] : [],
    listing_agreements: [],
    listings: [
      listing(L_ACTIVE, { address: "100 Oak St", status: "active", mls_number: "ATX12345" }),
      listing(L_CONDO4, { address: "200 Elm St Unit 4", status: "active", primary_photo_url: "https://cdn.alder.example/own/elm4.jpg" }),
      listing(L_DRAFT, { address: "300 Draft Ln", status: "draft" }),
      listing(L_SIGNED, { address: "310 Signed Ln", status: "listing_signed" }),
      listing(L_WITHDRAWN, { address: "400 Gone Rd", status: "withdrawn" }),
      listing(L_SOLD, { address: "500 Sold Ave", status: "sold", sold_date: soldDate }),
      listing(L_EXPIRED, { address: "600 Old Ct", status: "expired" }),
      listing(L_ARCHIVED, { address: "700 Hidden Way", status: "active", deleted_at: "2026-11-02T00:00:00Z" }),
      listing(L_CS, { address: "800 Soon Blvd", status: "coming_soon" }),
      { ...listing(L_OTHER, { address: "900 Neighbor St", status: "active" }), brokerage_id: OTHER_BRK },
    ],
  }, { uuidIds: true })

  const ext = (source: "idx" | "rentcast", externalId: string, address: string, over: Record<string, unknown> = {}) => ({
    externalId, source, dataType: source === "idx" ? "idx_feed" : "listing_records", verifiedStatus: source === "idx" ? "feed_active" : "provider_reported", sourceLabel: source === "idx" ? "MLS feed" : "RentCast",
    listingType: "sale", address, city: "Austin", state: "TX", zip: "78701", price: 450000, bedrooms: 3, bathrooms: 2, squareFeet: 1800, yearBuilt: 2001, propertyType: "single_family", daysOnMarket: 4,
    photoUrl: source === "idx" ? `https://idx.example/photos/${externalId}.jpg` : `https://rentcast.example/${externalId}.jpg`, mlsName: null, mlsNumber: null, sourceStatus: "Active", ...over,
  })
  const seam = { client: null as unknown, external: { source: "none", listings: [] as unknown[] } }
  ;(globalThis as Record<string, unknown>).__e3Seam = seam
  const STUB: Record<string, string> = {
    "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__e3Seam.client",
    "@/lib/property/external-listings-search": "export const searchExternalListings = async () => globalThis.__e3Seam.external",
    "./parse-buyer-criteria": "export const parseBuyerCriteria = async () => ({ criteria: {} })",
  }
  const { registerHooks } = await import("node:module")
  registerHooks({
    resolve(spec: string, ctx: any, next: any) {
      const body = STUB[spec]
      if (body !== undefined && String(ctx?.parentURL ?? "").includes("search-engine.ts?e3")) return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true }
      return next(spec, ctx)
    },
  })
  const engine = await import(join(root, "lib/buyer-search/search-engine.ts") + "?e3") as typeof import("../lib/buyer-search/search-engine")
  const search = async (db: ReturnType<typeof world>, external: { source: string; listings: unknown[] }) => {
    seam.client = db
    seam.external = external
    // brokerageId: the search core's tenant is required since wave 159 (lane 159A0b) — the caller's gate tenant, here BUYER3's.
    return engine.searchPropertiesCore({ contactId: BUYER3, brokerageId: BRK, naturalLanguageQuery: "3 bedroom home in Austin, TX", options: { minScore: 0, limit: 50, logSignals: false } }) as Promise<any>
  }
  const idxRows = [
    ext("idx", "idx-oak", "100 Oak Street"),                 // the SAME house as the tenant's L_ACTIVE (St/Street)
    ext("idx", "idx-elm5", "200 Elm St Unit 5"),             // a DIFFERENT condo in the same building as L_CONDO4
    ext("idx", "idx-pine", "1200 Pine Rd"),                  // a home the tenant does not list
    ext("idx", "idx-sold", "500 Sold Avenue"),               // the tenant SOLD this home; the feed still says active
  ]

  const db = world(policyEntry(true))
  const r1 = await search(db, { source: "idx", listings: idxRows })
  const results: any[] = r1?.results ?? []
  const byId = (lid: string) => results.find((x) => x.listing_id === lid)
  check("the search ran end to end on the real engine (SIMULATED)", r1?.success === true && results.length > 0, JSON.stringify(r1).slice(0, 300))
  const own = byId(L_ACTIVE)
  check("FOUND: the tenant's own ACTIVE listing — origin in-house (its own listing), status active, freshness = the live board (read per search, its updated_at reported)",
    !!own && own.source === "platform" && own.source_label?.kind === "in_house" && own.listing_status === "active" && own.freshness?.basis === "live_board" && own.freshness?.source_updated_at === "2026-11-10T00:00:00Z" && typeof own.freshness?.checked_at === "string")
  const absent = [L_DRAFT, L_SIGNED, L_WITHDRAWN, L_SOLD, L_EXPIRED, L_ARCHIVED, L_OTHER].filter((lid) => byId(lid))
  check("NEVER SHOWN: draft, signed-not-live, withdrawn, sold, expired, archived (deleted_at) and another account's listing", absent.length === 0, absent.join(","))
  check("POSITIVE CONTROL: the absence finder sees a listing that IS present (the condo it does return)", !!byId(L_CONDO4))
  check("ONE HOME, ONE RESULT: the IDX copy of the tenant's listing is folded into it (no separate ext row); provenance kept on the result and in the source line the card prints",
    !results.some((x) => x.external_id === "idx-oak") && Array.isArray(own?.also_listed_on) && own.also_listed_on.some((a: any) => a.source === "idx") && /also listed on/.test(own?.source_label?.label ?? "") && r1?.metadata?.outside_copies_folded >= 1)
  check("PHOTO RIGHTS: the listing has no photo of its own, so the photo is borrowed from the tenant's OWN IDX feed and labelled so", own?.primary_photo_url === "https://idx.example/photos/idx-oak.jpg" && own?.photo_source === "idx_mls")
  const condo = byId(L_CONDO4)
  check("a DIFFERENT unit in the same building is a different home (never folded): unit 5 stays an IDX result; unit 4 keeps its OWN photo", results.some((x) => x.external_id === "idx-elm5") && condo?.primary_photo_url === "https://cdn.alder.example/own/elm4.jpg" && condo?.photo_source === "tenant_listing_media")
  const pine = results.find((x) => x.external_id === "idx-pine")
  check("OUTSIDE INVENTORY still searched beside it: a home the tenant does not list is shown with its own source (the MLS feed) and freshness basis", !!pine && pine.source === "idx" && pine.source_label?.kind === "idx" && pine.freshness?.basis === "mls_feed")
  check("NO STALE ACTIVE: the tenant SOLD 500 Sold Ave — the feed copy still calling it active is suppressed and counted", !results.some((x) => x.external_id === "idx-sold") && r1?.metadata?.stale_outside_copies_suppressed === 1)
  {
    // The rule the calendar date ran into, as a rule. The window's length is the engine's own constant, READ from its
    // source (it is not exported), never restated here.
    const windowDays = Number(/const SOLD_OUTRANKS_OUTSIDE_COPY_DAYS = (\d+)\b/.exec(code("lib/buyer-search/search-engine.ts"))?.[1] ?? NaN)
    check("the suppression window is a positive number of days declared once in the engine", Number.isInteger(windowDays) && windowDays > 0, String(windowDays))
    const long = await search(world(policyEntry(true), soldOn(windowDays + 1)), { source: "idx", listings: idxRows })
    check("THE WINDOW RULE: a sale one day PAST the window no longer outranks the feed — the outside copy of 500 Sold Ave is shown on its own label, nothing suppressed, and the sold listing itself is still not a result",
      (long?.results ?? []).some((x: any) => x.external_id === "idx-sold" && x.source === "idx") && long?.metadata?.stale_outside_copies_suppressed === 0 && !(long?.results ?? []).some((x: any) => x.listing_id === L_SOLD), JSON.stringify(long?.metadata))
    const recent = await search(world(policyEntry(true), soldOn(windowDays - 1)), { source: "idx", listings: idxRows })
    check("POSITIVE CONTROL: the same sale one day INSIDE the window is suppressed and counted (the engine drops a recent sale's copy, not every copy)",
      !(recent?.results ?? []).some((x: any) => x.external_id === "idx-sold") && recent?.metadata?.stale_outside_copies_suppressed === 1, JSON.stringify(recent?.metadata))
  }
  const cs = byId(L_CS)
  check("COMING SOON UNDER POLICY: with the compliance-attested MLS rule permitting it, the Coming Soon listing is shown — labelled Coming Soon, never 'verified active', its street address WITHHELD (no seller authorization on file) in favor of City, ST",
    !!cs && cs.listing_status === "coming_soon" && cs.address === null && cs.source_label?.verified_active_listing === false && /Coming Soon/.test(cs.source_label?.label ?? "") && !JSON.stringify(cs).includes("800 Soon") && r1?.metadata?.coming_soon_shown === 1)

  const noPolicy = await search(world(null), { source: "idx", listings: [] })
  const unattested = await search(world(policyEntry(false)), { source: "idx", listings: [] })
  check("ADVERSE: no recorded MLS rule, or a rule awaiting the compliance attestation → Coming Soon is NOT shown (closed default); the active listing still is",
    !(noPolicy?.results ?? []).some((x: any) => x.listing_id === L_CS) && !(unattested?.results ?? []).some((x: any) => x.listing_id === L_CS) && (noPolicy?.results ?? []).some((x: any) => x.listing_id === L_ACTIVE))

  const rc = await search(world(policyEntry(true)), { source: "rentcast", listings: [ext("rentcast", "rc-oak", "100 Oak St.", { mlsName: "ABoR MLS", mlsNumber: "ATX-12345" })] })
  const rcOwn = (rc?.results ?? []).find((x: any) => x.listing_id === L_ACTIVE)
  check("RENTCAST COPY folded by its MLS number (same ZIP): one result, provenance names the MLS and number — and RentCast is NEVER a photo source (none borrowed)",
    !!rcOwn && !(rc?.results ?? []).some((x: any) => x.external_id === "rc-oak") && /ABoR MLS #ATX-12345/.test(rcOwn.source_label?.label ?? "") && rcOwn.primary_photo_url === null && rcOwn.photo_source === null)

  // STATUS CHANGES ARE REFLECTED ON THE NEXT SEARCH (the board is read live — no index to go stale)
  const db2 = world(policyEntry(true))
  ;(db2.tables.listings.find((l: any) => l.id === L_ACTIVE) as any).status = "pending"
  const afterPending = await search(db2, { source: "idx", listings: idxRows })
  check("STATUS CHANGE DE-LISTS: the listing goes under contract → gone from the next search, AND its feed copy is suppressed (never re-surfaced as an outside 'active')",
    !(afterPending?.results ?? []).some((x: any) => x.listing_id === L_ACTIVE) && !(afterPending?.results ?? []).some((x: any) => x.external_id === "idx-oak") && afterPending?.metadata?.stale_outside_copies_suppressed === 2)
  ;(db2.tables.listings.find((l: any) => l.id === L_ACTIVE) as any).status = "withdrawn"
  const afterWithdrawn = await search(db2, { source: "idx", listings: idxRows })
  check("a WITHDRAWN listing leaves the results; an outside listing of the same address is then shown on its OWN label (a re-listing elsewhere is real) — never as the tenant's listing",
    !(afterWithdrawn?.results ?? []).some((x: any) => x.listing_id === L_ACTIVE) && (afterWithdrawn?.results ?? []).some((x: any) => x.external_id === "idx-oak" && x.source === "idx"))
  ;(db2.tables.listings.find((l: any) => l.id === L_ACTIVE) as any).status = "active"
  ;(db2.tables.listings.find((l: any) => l.id === L_ACTIVE) as any).deleted_at = "2026-11-12T00:00:00Z"
  const afterArchive = await search(db2, { source: "idx", listings: [] })
  check("an ARCHIVED listing (deleted_at) leaves the next search even while its status still reads active", !(afterArchive?.results ?? []).some((x: any) => x.listing_id === L_ACTIVE))

  // SAVED HOMES (the portal card): the tenant listing's LIVE state wins over the daily watch's last check
  check("SAVED HOME: a saved tenant listing that SOLD since reads 'Live from your agent's board · sold' (the stale 'Checked … · still listed' is outranked)",
    homes.savedHomeVerificationLine({ listing_id: L_ACTIVE, last_verified_at: "2026-11-01T00:00:00Z", last_verified_status: "active", listings: { status: "sold", deleted_at: null } }) === "Live from your agent's board · sold")
  check("SAVED HOME: an archived or withdrawn tenant listing reads 'no longer listed'; an active one 'still listed'",
    homes.savedHomeVerificationLine({ listing_id: L_ACTIVE, listings: { status: "active", deleted_at: "2026-11-12" } }).endsWith("no longer listed") && homes.savedHomeVerificationLine({ listing_id: L_ACTIVE, listings: { status: "withdrawn" } }).endsWith("no longer listed") && homes.savedHomeVerificationLine({ listing_id: L_ACTIVE, listings: { status: "active" } }).endsWith("still listed"))
  check("CONTROL: without the live embed the line is what it was (no behavior change for a row that doesn't carry it)", homes.savedHomeVerificationLine({ listing_id: L_ACTIVE }) === "Status from your agent's own board")

  // WIRING (stripped source)
  const eng = code("lib/buyer-search/search-engine.ts")
  check("the engine folds outside copies into own listings, gates Coming Soon on the attested rule + the address door, and keeps the shoppable list at ACTIVE (the C12 partition unchanged)",
    /foldOutsideCopiesIntoOwnListings\(\[\.\.\.\(platformListings \?\? \[\]\), \.\.\.comingSoonListings\], externalListings, ownOffMarket\)/.test(eng) && /evaluateComingSoonReadiness\(policy\.policy/.test(eng) && /resolveComingSoonCreativeAddress\(\{/.test(eng) && /BUYER_SHOPPABLE_LISTING_STATUSES = \['active'\] as const/.test(eng))
  const CS_READ_RE = /\.eq\('brokerage_id', contact\.brokerage_id\)\s*\.in\('status', buyerComingSoonStatuses\(\)\)\s*\.is\('deleted_at', null\)/
  check("the Coming Soon read is its OWN tenant-bound read on Coming Soon ∩ the public predicate, archive excluded, and runs only for a contact with a tenant",
    CS_READ_RE.test(eng) && /if \(contact\.brokerage_id && buyerComingSoonStatuses\(\)\.length > 0\)/.test(eng) && /\.filter\(\(s\) => s === 'coming_soon'\)/.test(eng))
  check("POSITIVE CONTROL: the Coming Soon read finder rejects a read without the archive exclusion", !CS_READ_RE.test(".eq('brokerage_id', contact.brokerage_id).in('status', buyerComingSoonStatuses())"))
}

main().catch((e) => { console.error(e); process.exit(1) })
