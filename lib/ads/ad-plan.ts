/**
 * lib/ads/ad-plan.ts — THE AD PLAN (wave 160 KW; owner: "add a screen for Google ad keywords but this should not be a burden on
 * the user to figure this out, ai comes up with this so that the ad has the best outcome").
 *
 * The AI writes the whole Google Search set — keyword tiers ranked by intent, match types, always-on negatives, never-bid names,
 * 3–5 keywords per ad group, and the ad lines inside Google's limits — and one press approves it. A person may edit and never
 * has to. A deterministic core writes the same shape when the AI step is unavailable. Everything, AI or typed, passes the same
 * fair-housing and fact checks. No targeting or exclusion by age, gender, parental or marital status or ZIP exists here: the
 * plan holds words and a city only. Stored at ad_campaigns.targeting_config.ad_plan (server-owned).
 */
import { z } from "zod"
import { protectedClassReasonFor } from "@/lib/lead-governance/protected-class-signals"
import { audienceProxyReasonFor } from "@/lib/compliance-rules/audience-compliance"
import { hasFairHousingViolation } from "@/lib/compliance/client-text-guard"
import { RSA_LIMITS } from "./connectors/ad-payload"

type KeywordTier = "this_home" | "homes_like_it" | "features" | "your_name" | "added"
interface PlanKeyword { text: string; match: "EXACT" | "PHRASE"; reason: string }
interface PlanGroup { tier: KeywordTier; name: string; intent: string; rank: number; keywords: PlanKeyword[] }
export interface AdPlan {
  version: number
  channel: { groups: PlanGroup[]; negatives: string[]; neverBid: string[]; removed: string[] }
  copy: { headlines: string[]; descriptions: string[] }
  ai_note: string | null
  approved_at?: string | null
  approved_by?: string | null
}
interface AdPlanFacts {
  listingId: string | null; address: string | null; city: string | null; state: string | null; bedrooms: number | null; bathrooms: number | null
  price: number | null; propertyType: string | null; hasPool: boolean; remarks: string; brandName: string | null; brokerageName: string | null
}

const TIERS: Record<KeywordTier, { name: string; intent: string; rank: number }> = {
  this_home: { name: "This home", intent: "Searching for this exact address: the closest to booking a showing.", rank: 1 },
  homes_like_it: { name: "Homes like it", intent: "Shopping for this kind of home in this city.", rank: 2 },
  features: { name: "What it has", intent: "Looking for something this home really has.", rank: 3 },
  your_name: { name: "Your name", intent: "Already looking for you: cheap to win, costly to lose.", rank: 4 },
  added: { name: "Added by you", intent: "Searches you asked for.", rank: 5 },
}
const GROUP_MIN = 3, GROUP_MAX = 5
/** Searches that waste a home-for-sale budget. Always on. (Never a source-of-income or people word: that would be steering.) */
const ALWAYS_NEGATIVE = ["jobs", "career", "salary", "hiring", "license", "exam", "course", "real estate school", "free", "rent", "rental", "for rent", "lease", "apartment"] as const
/** Other companies' names: never bid on. */
const NEVER_BID = ["zillow", "redfin", "realtor.com", "trulia", "homes.com"] as const

const norm = (s: string) => ` ${String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `
const clean = (s: string) => String(s ?? "").toLowerCase().replace(/[,#!]/g, " ").replace(/\s+/g, " ").trim()

/** N6 — the names on record are not features or descriptions of people: blank them before any claim or proxy check reads. */
function withoutPlaceNames(text: string, f: Pick<AdPlanFacts, "address" | "city" | "brandName" | "brokerageName">): string {
  const lakes = text.match(/\b(?:Lake|Bay|River) (?!Views?\b|Front\b|Access\b)[A-Z][a-z]+/g) ?? []
  const streets = text.match(/\b[A-Z][a-z]+ (?:Drive|Dr|Lane|Ln|Street|St|Road|Rd|Avenue|Ave|Court|Ct|Way|Circle|Cir|Boulevard|Blvd|Place|Trail|Point|Estates|Village|Park)\b/g) ?? []
  return [f.address, f.city, f.brandName, f.brokerageName, ...lakes, ...streets].filter((n): n is string => !!n?.trim())
    .sort((a, b) => b.length - a.length).reduce((out, n) => out.split(norm(n)).join(" "), norm(text))
}

const CLAIMS: ReadonlyArray<readonly [string, RegExp]> = [["pool", /\bpool\b/], ["waterfront", /\b(waterfront|water front|beachfront|gulf front|bayfront|lakefront)\b/], ["view", /\bviews?\b/], ["garage", /\bgarage\b/], ["new construction", /\b(new construction|newly built)\b/], ["acreage", /\b(acre|acres|acreage)\b/], ["fireplace", /\bfireplace\b/]]

/** PURE. The first feature the words claim that the listing's record and remarks do not show, or null. */
function unrecordedFeature(text: string, f: AdPlanFacts): string | null {
  const said = withoutPlaceNames(text, f), known = `${withoutPlaceNames(f.remarks, f)}${f.hasPool ? " pool " : ""}`
  return CLAIMS.find(([, stem]) => stem.test(said) && !stem.test(known))?.[0] ?? null
}

/** THE ONE fair-housing answer for any ad text (copy, a keyword, a label, a script): "Fair housing: …" or null. It asks the
 *  public-copy screen every outward piece uses and holds no phrase list. A hard finding refuses; warnings pass (CLAUDE.md §5).
 *  Searches are TARGETING and get the audience screens on top (adWordsRefusal); copy does not ("wheelchair accessible" is lawful). */
export async function adFairHousingReason(text: string): Promise<string | null> {
  const t = String(text ?? "").trim()
  if (!t) return null
  const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
  const hard = (await scanPublicCopy(t, "ad")).findings.find((x) => x.severity === "high" || x.severity === "blocker")
  if (hard) return `Fair housing: "${hard.phrase.replace(/^Fair Housing[^:]*:\s*/i, "")}" cannot run in a housing ad.`
  const why = protectedClassReasonFor(t)
  if (why) return `Fair housing: ${why.split(". ")[0]}.`
  return null
}

/** PURE. Why these words may not run (a keyword or an ad line), or null. The same answer for the AI, a person and approval. */
async function adWordsRefusal(text: string, kind: "keyword" | "headline" | "description", f: AdPlanFacts): Promise<string | null> {
  const t = text.trim()
  if (!t) return "Write something first."
  const max = kind === "keyword" ? 80 : kind === "headline" ? RSA_LIMITS.headlineChars : RSA_LIMITS.descriptionChars
  if (t.length > max) return `Google allows ${max} characters here (this is ${t.length}).`
  if (kind === "keyword" && (t.split(/\s+/).length > 10 || /[^a-z0-9 .'&+-]/i.test(t))) return "Google takes up to 10 plain words in one search."
  if (kind === "headline" && t.includes("!")) return "Google does not allow an exclamation mark in a headline."
  // Fair housing reads the WHOLE text: a subdivision or street name never hides a word from it. (Only feature claims skip names.)
  const fair = await adFairHousingReason(t)
  if (fair) return fair
  // A search is targeting, so every audience screen applies. A copy line is refused only for a religion, race or origin word
  // (a subdivision name cannot smuggle one in); "wheelchair accessible" and "bachelor apartment" describe the home.
  const proxy = audienceProxyReasonFor(t)
  if (proxy && (kind === "keyword" || /proxy for (religion|race|color|national origin)/i.test(proxy))) return `Fair housing: ${proxy.split(". ")[0]}.`
  if (kind === "keyword" && hasFairHousingViolation(t)) return "Fair housing: this search selects who should live there."
  // A ZIP code, read after the address (a house number is not a ZIP).
  if (/\b\d{5}\b/.test(f.address ? norm(t).split(norm(f.address)).join(" ") : t)) return "Fair housing: housing ads never target a ZIP code."
  const rival = NEVER_BID.find((n) => norm(t).includes(norm(n)) || (n !== "homes.com" && n !== "realtor.com" && norm(t).includes(norm(n))))
  if (rival) return `We never bid on another company's name (${rival}).`
  if (kind === "keyword") {
    const skipped = ALWAYS_NEGATIVE.find((n) => norm(t).includes(norm(n)))
    if (skipped) return `This includes a search we always skip ("${skipped}").`
  }
  const claim = unrecordedFeature(t, f)
  return claim ? `The listing does not record a ${claim}.` : null
}

/** N5 — the brokerage disclosure always survives Google's 90 characters: a long licensed name loses its legal suffix, then its
 *  last words. "Presented by" is never dropped.
 * @proofSeam scripts/wave160-kw-guard.ts asserts the long-name disclosure directly. */
export function presentedBy(name: string | null): string | null {
  const full = name?.trim()
  if (!full) return null
  const room = RSA_LIMITS.descriptionChars - "Presented by .".length
  let short = full.length > room ? full.replace(/[,]?\s+(LLC|L\.L\.C\.|Inc\.?|Incorporated|Corp\.?|Co\.|PA|PLLC)$/i, "") : full
  if (short.length > room) short = short.slice(0, room + 1).replace(/\s+\S*$/, "").slice(0, room).replace(/[\s,&-]+$/, "")
  return `Presented by ${short}.`
}

const titleCase = (s: string) => s.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase())
const homeWord = (t: string | null) => ({ single_family: "house", condo: "condo", townhouse: "townhouse", land: "land" } as Record<string, string>)[t ?? ""] ?? "home"

/** The rules core: what is proposed with no AI, and what tops up a thin AI answer. */
function coreKeywords(f: AdPlanFacts): Array<PlanKeyword & { tier: KeywordTier }> {
  const out: Array<PlanKeyword & { tier: KeywordTier }> = []
  const add = (tier: KeywordTier, match: "EXACT" | "PHRASE", text: string | null, reason: string) => { if (text) out.push({ tier, match, text: clean(text), reason }) }
  const city = f.city?.trim() || null, word = homeWord(f.propertyType)
  if (f.listingId && f.address) {
    add("this_home", "EXACT", f.address, "Someone typing the address wants this home.")
    add("this_home", "EXACT", city && `${f.address} ${city}`, "The address with its city, as people type it.")
    add("this_home", "EXACT", `${f.address} for sale`, "Checking whether this home is for sale.")
  }
  if (city) {
    add("homes_like_it", "PHRASE", `homes for sale in ${city}`, "The most common way buyers search this city.")
    add("homes_like_it", "PHRASE", f.bedrooms && word !== "land" ? `${f.bedrooms} bedroom ${word} for sale ${city}` : null, "Matches the size of this home, so clicks fit.")
    add("homes_like_it", "PHRASE", `${word} for sale in ${city}`, "Buyers who already know the kind of home.")
    add("homes_like_it", "PHRASE", `${city} real estate listings`, "Buyers browsing what is on the market.")
    if (f.hasPool) for (const t of [`${city} homes with pool`, `pool homes for sale ${city}`, `${city} house with pool for sale`]) add("features", "PHRASE", t, "This home has a pool, and pool buyers search for it.")
    if (/\b(waterfront|beachfront|bayfront|lakefront)\b/i.test(withoutPlaceNames(f.remarks, f))) for (const t of [`${city} waterfront homes for sale`, `waterfront property ${city}`, `${city} waterfront house`]) add("features", "PHRASE", t, "The listing describes it as waterfront.")
  }
  const brand = f.brandName ?? f.brokerageName
  add("your_name", "EXACT", brand, "People searching your name should find you first.")
  add("your_name", "EXACT", brand && `${brand} real estate`, "Your name plus what you do.")
  add("your_name", "EXACT", brand && `${brand} realtor`, "Your name plus what you do.")
  return out
}

function coreCopy(f: AdPlanFacts): { headlines: string[]; descriptions: string[] } {
  const city = f.city?.trim() || null, word = titleCase(homeWord(f.propertyType))
  const headlines = [
    f.address, f.bedrooms && city ? `${f.bedrooms}-Bed ${word} In ${city}` : null, city ? `Homes For Sale In ${city}` : null,
    city ? `${word} For Sale In ${city}` : null, f.price ? `Listed At $${f.price.toLocaleString("en-US")}` : null, "See Photos And Price", "Book A Private Showing", "Tour This Home", f.brandName ?? f.brokerageName,
  ]
  const facts = [f.bedrooms ? `${f.bedrooms} bed` : null, f.bathrooms ? `${f.bathrooms} bath` : null].filter(Boolean).join(", ")
  const descriptions = [
    presentedBy(f.brokerageName),
    f.address && city ? `For sale: ${f.address}, ${city}.${facts ? ` ${facts}.` : ""} See photos and book a showing.` : city ? `Looking in ${city}? See homes for sale and book a showing with a local agent.` : null,
    "Ask a question or pick a showing time. A local agent answers.",
  ]
  return { headlines: headlines.filter((t): t is string => !!t), descriptions: descriptions.filter((t): t is string => !!t) }
}

const AD_PLAN_SCHEMA = z.object({
  keywords: z.array(z.object({ text: z.string(), tier: z.enum(["this_home", "homes_like_it", "features", "your_name"]), reason: z.string() })),
  headlines: z.array(z.string()), descriptions: z.array(z.string()),
})

function adPlanPrompt(f: AdPlanFacts): string {
  return `You plan a Google Search campaign for a US real estate ${f.listingId ? "listing" : "agent"}. Housing ad: Fair Housing Act applies. Describe the home and the service, never who should want it. Use only these facts; claim no feature they do not show.
Facts: ${JSON.stringify({ address: f.address, city: f.city, state: f.state, bedrooms: f.bedrooms, bathrooms: f.bathrooms, price: f.price, type: f.propertyType, pool: f.hasPool, remarks: f.remarks.slice(0, 800), advertiser: f.brandName, brokerage: f.brokerageName })}
Return: up to 5 keywords per tier (this_home, homes_like_it, features, your_name), best first, each with a one-sentence plain reason; up to 10 headlines of at most ${RSA_LIMITS.headlineChars} characters with no "!"; up to 3 descriptions of at most ${RSA_LIMITS.descriptionChars} characters. No ZIP codes, no other company's name, no rentals or jobs.`
}

/** PURE. The plan from the facts and the AI's answer (null = no AI): checked, ranked, 3–5 per group. */
async function composeAdPlan(f: AdPlanFacts, ai: z.infer<typeof AD_PLAN_SCHEMA> | null, removed: string[] = [], version = 1, aiNote: string | null = null): Promise<AdPlan> {
  const seen = new Set<string>(removed)
  const found = [...(ai?.keywords ?? []).map((k) => ({ ...k, text: clean(k.text), match: (k.tier === "this_home" || k.tier === "your_name" ? "EXACT" : "PHRASE") as "EXACT" | "PHRASE" })), ...coreKeywords(f)]
  const ok = await Promise.all(found.map((k) => adWordsRefusal(k.text, "keyword", f)))
  const all = found.filter((k, i) => !ok[i] && !seen.has(k.text) && !!seen.add(k.text))
  const groups: PlanGroup[] = (["this_home", "homes_like_it", "features", "your_name"] as const)
    .map((tier) => ({ tier, ...TIERS[tier], keywords: all.filter((k) => k.tier === tier).slice(0, GROUP_MAX).map(({ text, match, reason }) => ({ text, match, reason })) }))
    // A thin group splits the budget for nothing: under three searches it is left out.
    .filter((g) => g.keywords.length >= GROUP_MIN)
  const core = coreCopy(f)
  const lines = async (list: string[], kind: "headline" | "description", max: number) => {
    const all = Array.from(new Set(list.map((t) => t.trim())))
    const why = await Promise.all(all.map((t) => adWordsRefusal(t, kind, f)))
    return all.filter((_, i) => !why[i]).slice(0, max)
  }
  const disclosure = presentedBy(f.brokerageName)
  return {
    version, ai_note: aiNote,
    channel: { groups, negatives: [...ALWAYS_NEGATIVE], neverBid: [...NEVER_BID], removed },
    copy: {
      headlines: await lines([...(ai?.headlines ?? []), ...core.headlines], "headline", RSA_LIMITS.maxHeadlines),
      // the disclosure leads and is not the AI's to drop
      descriptions: [...(disclosure ? [disclosure] : []), ...await lines([...(ai?.descriptions ?? []), ...core.descriptions].filter((t) => !/^presented by /i.test(t)), "description", RSA_LIMITS.maxDescriptions - (disclosure ? 1 : 0))],
    },
  }
}

// ── the doors (the caller resolved tenant and seat from the session) ─────────────────────────────────────────────────────

type Db = { from: (t: string) => any }
/** A calm next step on the screen; the raw reason in the log. */
const calm = (what: string, raw?: string) => { console.error(`[ad-plan] ${what}: ${raw ?? "no detail"}`); return `${what}. Try again in a minute; if it keeps happening, ask your broker to report it.` }
export interface AdPlanActor { brokerageId: string; userId: string; userType: string }
interface AdPlanCampaign { id: string; platform: string; status: string; campaign_name: string | null; daily_budget: number | null; agent_user_id: string | null; team_id: string | null; targeting_config: Record<string, any> | null }
export type AdPlanResult = { ok: true; plan: AdPlan } | { ok: false; error: string; plan?: AdPlan }
interface AdPlanDeps { ai?: (a: { brokerageId: string; userId: string; prompt: string }) => Promise<z.infer<typeof AD_PLAN_SCHEMA>> }

async function load(db: Db, actor: AdPlanActor, campaignId: string, allowSent = false): Promise<{ ok: true; c: AdPlanCampaign; facts: AdPlanFacts } | { ok: false; error: string }> {
  const { data, error } = await db.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, agent_user_id, team_id, targeting_config, objective").eq("id", campaignId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  const c = data as AdPlanCampaign | null
  if (error || !c) return { ok: false, error: error ? calm("The campaign could not be read", error.message) : "Campaign not found" }
  if (c.platform !== "google") return { ok: false, error: "Keyword plans are for Google campaigns." }
  if (!allowSent && (c.targeting_config?.external_campaign_id || ["launching", "live", "ended"].includes(c.status))) return { ok: false, error: "This ad has already been sent to Google, so its plan no longer changes here." }
  // one reach rule (connection-status): an agent their own, a team lead their team's, the broker class all. null = the watch loop.
  if (actor.userId) {
    const { adCampaignReach } = await import("./connection-status")
    const reach = await adCampaignReach(db, actor.brokerageId, actor.userId).catch(() => null)
    if (!reach?.(c)) return { ok: false, error: "This is another agent's ad." }
  }
  const tc = c.targeting_config ?? {}
  const listingId = (tc.listing_id as string | undefined) ?? null
  const [brk, user, listing] = await Promise.all([
    db.from("brokerages").select("name").eq("id", actor.brokerageId).maybeSingle(),
    c.agent_user_id ? db.from("users").select("first_name, last_name").eq("id", c.agent_user_id).eq("brokerage_id", actor.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    listingId ? db.from("listings").select("address, city, state, bedrooms, bathrooms, list_price, property_type, has_pool, public_remarks").eq("id", listingId).eq("brokerage_id", actor.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  // Fail closed: a plan written from facts that could not be read could claim anything.
  const failed = brk.error ?? user.error ?? listing.error
  if (failed) return { ok: false, error: calm("The facts for this ad could not be read", failed.message) }
  if (listingId && !listing.data) return { ok: false, error: "The listing for this campaign was not found." }
  const l = (listing.data ?? {}) as Record<string, any>
  const loc = (Array.isArray(tc.locations) ? tc.locations[0] : null) as { city?: string; state?: string } | null
  const u = user.data as { first_name?: string | null; last_name?: string | null } | null
  return {
    ok: true, c,
    facts: {
      listingId, address: l.address ?? null, city: l.city ?? loc?.city ?? null, state: l.state ?? loc?.state ?? null, bedrooms: l.bedrooms ?? null, bathrooms: l.bathrooms ?? null,
      price: l.list_price ?? null, propertyType: l.property_type ?? null, hasPool: l.has_pool === true, remarks: String(l.public_remarks ?? ""),
      brandName: [u?.first_name, u?.last_name].filter(Boolean).join(" ") || null, brokerageName: (brk.data as { name?: string | null } | null)?.name ?? null,
    },
  }
}

async function toAPerson(db: Db, brokerageId: string, campaignId: string, body: string): Promise<void> {
  const { escalateAd } = await import("./ad-manager")
  await escalateAd(db as never, brokerageId, campaignId, "Fair housing: please review this ad", body)
}

const stored = (c: AdPlanCampaign): AdPlan | null => (c.targeting_config?.ad_plan as AdPlan | undefined) ?? null

/** Save over the version read, so two people never overwrite each other. A changed plan is unapproved. */
async function save(db: Db, actor: AdPlanActor, c: AdPlanCampaign, plan: AdPlan, location: { city: string | null; state: string | null }): Promise<AdPlanResult> {
  const prior = stored(c)
  const tc = c.targeting_config ?? {}
  const locations = Array.isArray(tc.locations) && tc.locations.length ? tc.locations : location.city || location.state ? [location] : []
  let q = db.from("ad_campaigns").update({ targeting_config: { ...tc, locations, ad_plan: plan } }).eq("id", c.id).eq("brokerage_id", actor.brokerageId)
  q = prior ? q.eq("targeting_config->ad_plan->>version", String(prior.version)) : q.is("targeting_config->ad_plan", null)
  const { data, error } = await q.select("id")
  if (error) return { ok: false, error: calm("Nothing was saved", error.message) }
  return data?.length ? { ok: true, plan } : { ok: false, error: "Someone else changed this plan. Reload to see theirs.", plan: prior ?? undefined }
}

async function askAi(actor: AdPlanActor, facts: AdPlanFacts, deps: AdPlanDeps): Promise<{ ai: z.infer<typeof AD_PLAN_SCHEMA> | null; note: string | null }> {
  try {
    const ai = deps.ai ?? (async (a) => (await (await import("@/lib/ai/models")).generateObjectRouted({ feature: "marketing_script_generation", brokerageId: a.brokerageId, userId: a.userId, prompt: a.prompt, schema: AD_PLAN_SCHEMA, maxTokens: 1500 })).object)
    return { ai: await ai({ brokerageId: actor.brokerageId, userId: actor.userId, prompt: adPlanPrompt(facts) }), note: null }
  } catch (e) {
    console.error("[ad-plan] AI step unavailable:", (e as Error).message)
    return { ai: null, note: "The AI writer was not available, so this plan comes from our standard rules. You can approve it as it is or refresh later." }
  }
}

/** The plan on the card: the stored one, or written now. `refresh` asks again, keeping what the person removed or added. */
export async function proposeAdPlan(db: Db, actor: AdPlanActor, campaignId: string, opts: { refresh?: boolean } = {}, deps: AdPlanDeps = {}): Promise<AdPlanResult> {
  const read = await load(db, actor, campaignId)
  if (!read.ok) return read
  const { c, facts } = read
  const prior = stored(c)
  if (prior && !opts.refresh) return { ok: true, plan: prior }
  if (!facts.listingId && !facts.brandName) return { ok: false, error: "Add a listing to this campaign first." }
  const { ai, note } = await askAi(actor, facts, deps)
  const plan = await composeAdPlan(facts, ai, prior?.channel.removed ?? [], (prior?.version ?? 0) + 1, note)
  const said = ai ? [...ai.keywords.map((k) => k.text), ...ai.headlines, ...ai.descriptions] : []
  const flagged = (await Promise.all(said.map(async (t) => ((await adFairHousingReason(t)) ? t : null)))).filter((t): t is string => !!t)
  if (flagged.length) await toAPerson(db, actor.brokerageId, c.id, `The AI proposed wording we refused: ${flagged.map((t) => `"${t}"`).join(", ")}. It is not on the ad.`)
  const added = prior?.channel.groups.find((g) => g.tier === "added")
  if (added) plan.channel.groups.push(added)
  if (!plan.channel.groups.length) return { ok: false, error: "There are not enough facts to write searches. Add the listing's city to the campaign." }
  return save(db, actor, c, plan, facts)
}

export interface AdPlanEdit { add?: string; remove?: string; line?: { kind: "headlines" | "descriptions"; from: string; to: string | null } }

export async function editAdPlan(db: Db, actor: AdPlanActor, campaignId: string, version: number, edit: AdPlanEdit): Promise<AdPlanResult> {
  const read = await load(db, actor, campaignId)
  if (!read.ok) return read
  const { c, facts } = read
  const prior = stored(c)
  if (!prior || prior.version !== version) return { ok: false, error: "This plan changed since you opened it. Reload to see it.", plan: prior ?? undefined }
  const no = (error: string): AdPlanResult => ({ ok: false, error, plan: prior })
  let { groups, removed } = prior.channel
  const copy = { headlines: [...prior.copy.headlines], descriptions: [...prior.copy.descriptions] }
  if (edit.add !== undefined) {
    const text = clean(edit.add)
    const why = await adWordsRefusal(text, "keyword", facts)
    if (why?.startsWith("Fair housing")) await toAPerson(db, actor.brokerageId, c.id, `A search typed into this ad was refused: "${text}". ${why}`)
    if (why) return no(why)
    if (groups.some((g) => g.keywords.some((k) => k.text === text))) return no("That search is already on the list.")
    const mine = groups.find((g) => g.tier === "added")?.keywords ?? []
    if (mine.length >= GROUP_MAX) return no(`You can add up to ${GROUP_MAX} searches. Remove one first.`)
    groups = [...groups.filter((g) => g.tier !== "added"), { tier: "added", ...TIERS.added, keywords: [...mine, { text, match: "PHRASE", reason: "You added it." }] }]
    removed = removed.filter((r) => r !== text)
  }
  if (edit.remove !== undefined) {
    groups = groups.map((g) => ({ ...g, keywords: g.keywords.filter((k) => k.text !== edit.remove) })).filter((g) => g.keywords.length)
    if (!groups.length) return no("Keep at least one search: an ad with none never shows.")
    removed = [...new Set([...removed, edit.remove])]
  }
  if (edit.line) {
    const { kind, from, to } = edit.line
    if (from.startsWith("Presented by ")) return no("The brokerage line has to stay on every ad.")
    const at = copy[kind].indexOf(from)
    if (at < 0) return no("That line changed. Reload to see it.")
    if (to !== null) {
      const why = await adWordsRefusal(to, kind === "headlines" ? "headline" : "description", facts)
      if (why?.startsWith("Fair housing")) await toAPerson(db, actor.brokerageId, c.id, `A line typed into this ad was refused: "${to}". ${why}`)
      if (why) return no(why)
    }
    copy[kind].splice(at, 1, ...(to === null ? [] : [to.trim()]))
    if (copy.headlines.length < RSA_LIMITS.minHeadlines || copy.descriptions.length < RSA_LIMITS.minDescriptions) return no("Google needs at least 3 headlines and 2 descriptions.")
  }
  return save(db, actor, c, { ...prior, version: prior.version + 1, approved_at: null, approved_by: null, channel: { ...prior.channel, groups, removed }, copy }, facts)
}

/** ONE PRESS: every word is checked again, the ad lines become the campaign's approved creative through the one content rule,
 *  and the campaign is approved. Releasing the money stays with the launch door. */
export async function approveAdPlan(
  db: Db, actor: AdPlanActor, campaignId: string, version: number,
  /** The Studio's approval door (lib/ads/ad-creator.ts approveCreativeVariation), handed in by the server action. */
  approveCreative: (variationId: string) => Promise<{ success: boolean; error?: string }>,
): Promise<AdPlanResult> {
  const read = await load(db, actor, campaignId)
  if (!read.ok) return read
  const { c, facts } = read
  const plan = stored(c)
  if (!plan || plan.version !== version) return { ok: false, error: "This plan changed since you opened it. Read it again, then approve.", plan: plan ?? undefined }
  if ((c as { objective?: string }).objective && (c as { objective?: string }).objective !== "leads") return { ok: false, error: "Google campaigns run as search ads for leads. Change the goal to Leads, then approve.", plan }
  const words = [
    ...plan.channel.groups.flatMap((g) => g.keywords.map((k) => [k.text, "keyword"] as const)),
    ...plan.copy.headlines.map((t) => [t, "headline"] as const), ...plan.copy.descriptions.filter((t) => !t.startsWith("Presented by ")).map((t) => [t, "description"] as const),
  ]
  const reasons = await Promise.all(words.map(async ([t, kind]) => { const why = await adWordsRefusal(t, kind, facts); return why ? `"${t}": ${why}` : null }))
  const bad = reasons.find(Boolean)
  if (bad) {
    if (bad.includes("Fair housing")) await toAPerson(db, actor.brokerageId, c.id, `Approval was refused. ${bad}`)
    return { ok: false, error: bad, plan }
  }
  const { data: had, error: hadErr } = await db.from("ad_creative_variations").select("id, destination_url, variation_name").eq("ad_campaign_id", c.id).eq("brokerage_id", actor.brokerageId).limit(50)
  if (hadErr) return { ok: false, error: "The campaign's ad could not be read, so nothing was approved.", plan }
  let url = ((had ?? []) as Array<{ destination_url?: string | null }>).find((r) => r.destination_url)?.destination_url ?? null
  if (!url) {
    const { resolveAdDestination } = await import("./ad-destination")
    url = await resolveAdDestination(db as never, { brokerageId: actor.brokerageId, listingId: facts.listingId, teamId: c.team_id,
      attribution: { adCampaignId: c.id, utmSource: "google", utmMedium: "paid_search", utmCampaign: c.campaign_name } })
  }
  if (!url) return { ok: false, error: "There is no published page to send people to. Publish the listing page first.", plan }
  const name = `Google search ad v${plan.version}`
  // A press by someone who may not approve leaves ONE draft in the approval queue; a second press reuses it.
  let id = ((had ?? []) as Array<{ id: string; variation_name?: string | null }>).find((r) => r.variation_name === name)?.id
  if (!id) {
    const { data: made, error: makeErr } = await db.from("ad_creative_variations").insert({
      ad_campaign_id: c.id, brokerage_id: actor.brokerageId, variation_name: name, headline: plan.copy.headlines[0],
      primary_text: plan.copy.descriptions.join(" "), description: plan.copy.descriptions[1] ?? null, call_to_action: "LEARN_MORE", destination_url: url, generated_from: "ad_plan", approval_status: "draft",
    }).select("id").single()
    if (makeErr || !made) return { ok: false, error: calm("The ad lines could not be saved", makeErr?.message), plan }
    id = (made as { id: string }).id
  }
  // THE ONE CREATIVE DOOR (who may approve, and the outbound compliance gate) — never a second copy of it here.
  const decided = await approveCreative(id)
  if (!decided.success) return { ok: false, error: `Your broker approves this ad: it is waiting for them. (${decided.error ?? "not approved"})`, plan }
  const approved: AdPlan = { ...plan, approved_at: new Date().toISOString(), approved_by: actor.userId }
  const saved = await save(db, actor, c, approved, facts)
  if (!saved.ok) return saved
  const { error: statusErr } = await db.from("ad_campaigns").update({ status: "approved" }).eq("id", c.id).eq("brokerage_id", actor.brokerageId).in("status", ["draft", "pending_review"])
  return statusErr ? { ok: false, error: calm("The plan is saved but the campaign is not approved yet", statusErr.message), plan: approved } : { ok: true, plan: approved }
}

/** SEARCH TERMS a person typed (the weekly loop): which may become keywords, and which may be negatives. A search the fair-
 *  housing check flags is neither added nor excluded — excluding by it would be steering too. */
export async function screenAdSearchTerms(db: Db, brokerageId: string, campaignId: string, terms: string[]): Promise<{ ok: true; usable: Set<string>; fair: Set<string>; keywords: Set<string>; negatives: Set<string> } | { ok: false; error: string }> {
  const read = await load(db, { brokerageId, userId: "", userType: "broker" }, campaignId, true)
  if (!read.ok) return read
  const plan = stored(read.c)
  if (!plan) return { ok: false, error: "no ad plan" }
  const why = await Promise.all(terms.map(async (t) => [t, await adWordsRefusal(t, "keyword", read.facts)] as const))
  return {
    ok: true, usable: new Set(why.filter(([, w]) => !w).map(([t]) => t)), fair: new Set(why.filter(([, w]) => w?.startsWith("Fair housing")).map(([t]) => t)),
    keywords: new Set(plan.channel.groups.flatMap((g) => g.keywords.map((k) => k.text))), negatives: new Set(plan.channel.negatives),
  }
}
