/**
 * WAVE 159 ACCEPTANCE MAP (lane 159N) — DATA ONLY.
 *
 * One row per requirement: the 75 original acceptance cases (W159-01..75), the 60 owner canaries
 * (OC-C01..C60), the gates G159-00..22 and the release states G159-R1..R5. Each row names the guard key,
 * the exact assertion id(s) (a substring of a string literal in that guard's STRIPPED source), the proof
 * KIND, and the evidence word exactly as the gate contract defines it.
 *
 * This file imports nothing and nothing imports it: it is read only by scripts/wave159-canaries-guard.ts
 * (which proves every id exists) and rendered into docs/operations/WAVE159-ACCEPTANCE-GATE-LEDGER.md.
 * It must never become an app-reachable module (the import budget is 5,289 of 5,300).
 *
 * HOW TO READ A WORD
 *   PASS—CODE      the real exported function / route ran over the in-memory database, state read back, a negative
 *                  control exists. Providers are SIMULATED and counted. It proves code, not production.
 *   PASS—RENDERED  a file was produced and decoded in-process. (A row is PARTIAL, not RENDERED, where nobody looked.)
 *   PASS—LIVE READ a timestamped read-only catalog read. Proves no write and no journey.
 *   OWNER-HELD     the code is built and tested; a named owner action is outstanding, and the blocked behaviour is safe.
 *   PARTIAL / NOT RUN / NOT PROVEN / FAIL  as the contract defines them. A red guard or an open P0/P1 finding is FAIL.
 */

export type Word =
  | "PASS—CODE"
  | "PASS—RENDERED"
  | "PASS—LIVE READ"
  | "PARTIAL"
  | "OWNER-HELD"
  | "NOT RUN"
  | "NOT PROVEN"
  | "FAIL"
  | "PENDING"
export type Kind = "driven-door" | "rendered" | "live-read" | "source-scan" | "simulated-provider"
export interface Ev {
  guard: string
  pos: string[]
  neg: string[]
}
export interface Row {
  id: string
  group: "W159" | "OC" | "G159"
  lane: string
  req: string
  ev: Ev[]
  kind: Kind[]
  word: Word
  note?: string
  ownerAction?: string
  blocked?: string
  findings?: string[]
}
export interface Finding {
  id: string
  sev: string
  gates: string[]
  disposition: "FIXED-IN-CODE" | "OWNER-HELD" | "OPEN" | "CLOSED" | "FALSE-POSITIVE" | "CROSS-LANE"
  /** The guard assertion that is red on the unfixed code (FIXED-IN-CODE / CLOSED), or the proof of the safe blocked behaviour. */
  proof?: Ev
  packet?: string
  note: string
}

/** Frozen denominators, used only when the source documents are not on this machine. */
export const FROZEN = { original: 75, canaries: 60, gates: 23, release: 5 }

/** The ranges of the original matrix as MASTER.md PART I writes them (the guard re-derives these from the source if present). */
export const ORIGINAL_RANGES: Array<[number, number]> = [
  [1, 12],
  [13, 19],
  [20, 31],
  [32, 45],
  [46, 56],
  [57, 66],
  [67, 75],
]

/** BLIND SPOTS — published beside the count. */
export const BLIND_SPOTS: string[] = [
  "The original 75 are written in MASTER.md PART I as ranges of phrases, not as 75 sentences. The decomposition below is mine: 1-12 are the three cross-tenant writes (send, payout hold, vendor-review flag), the two reads (commission, ISA), brokerage net, owner vs office broker, team lead vs other team, delegated staff vs another agent, TC deal desk vs vendor, compliance view vs write, service-role preauthorization with a mid-task role change. 32-45 split cancellation and reschedule (lane D numbers them T40 and T41). 67-75 merge 'tenant-specific copy brand' into the previews item (ten phrases for nine numbers).",
  "A guard that drives a real function over scripts/in-memory-supabase.ts proves the CODE against a faithful fake. It is not the live database, and RLS is not exercised by it. Every PASS—CODE below is that and nothing more; the live-database holes are tracked under R2.",
  "Provider calls (email, SMS, voice, enrichment, avatar, box carrier) are SIMULATED and counted in every journey. No paid call and no outbound message was made by this lane.",
  "An assertion id is a substring of a string literal in the guard's stripped source. That proves the assertion is written and still named; the guard run proves it passed. Neither proves the assertion can fail — that is what the red-at-base notes and the two reviewer mutations are for.",
  "Rows whose requirement is a screen are PASS—RENDERED only where a component was rendered and decoded in-process. The running app was not started by this lane (see the ledger, G159-12), so no row claims 'the app'.",
]

/** The serial guard runs of this lane (each guard once, 3072 MB, one at a time). Documentation, not an assertion. */
export const RUN_RECORD: string[] = [
  "2026-12-08, head fbcd416fb plus this lane. Each distinct guard the map names was run ONCE, serially, at 3072 MB. All green except two: test:os-coverage-ledger (171 passed, 2 failed — the generated coverage documents differ from the code) and test:manager-ownership-matrix (121 passed, 2 failed — a model-supplied confirm:true on a first call; another session releasing a hold).",
  "Passed/failed: a0 161/0 · a0b 257/0 · a1 232/0 · a2 102/0 · a3 147/0 · a4 303/0 · b 98/0 · c 318/0 · d 156/0 · e1 278/0 · e2 95/0 · f2 45/0 · f6 96/0 · g 180/0 · h 115/0 · i 150/0 · j 105/0 · k1 69/0 · k2 218/0 · k3 105/0 · m 77/0 · o 64/0 · s 105/0 · t 155/0 · v 66/0 · test:text-command-door 27/0.",
  "Reviewer mutation, test:wave159-t T20: bought looks only at status completed → 13 assertions red (T20-A NEGATIVE [pending], [failed], the anonymous manual request, the count of purchases, and the positive control). Reverted, nothing committed.",
  "Reviewer mutation, test:wave159-a3 RC: if (!reach.ok) becomes if (row.agent_id && !reach.ok) → RC-5 and RC-6 red (2 failed). Reverted, nothing committed.",
  "The same T20 mutation against this lane's own journeys: J20 (charged no-match) and J21 (duplicate submission) NEGATIVEs go red; the guard is otherwise green.",
  "LIVE READ 2026-12-08T00:20:25Z, project hrvaqgvukzxfskkcrwbt, read-only: public.users still has the policy 'Users can update own row' and public.agents 'agents_update_own'; the authenticated role still holds column UPDATE on users.platform_role, user_type, brokerage_id, location_id and on agents.commission_split, brokerage_id, team_id. No write was made.",
]

const WV = (s: string): string => (s.includes(":") ? s : "test:wave159-" + s)
const ev = (guard: string, pos: string[], neg: string[]): Ev => ({ guard: WV(guard), pos, neg })

interface Opt {
  note?: string
  ownerAction?: string
  blocked?: string
  findings?: string[]
}
const row = (
  id: string,
  lane: string,
  req: string,
  evs: Ev[],
  kind: Kind[],
  word: Word,
  opt: Opt = {},
): Row => ({
  id,
  group: id.startsWith("W159-") ? "W159" : id.startsWith("OC-") ? "OC" : "G159",
  lane,
  req,
  ev: evs,
  kind,
  word,
  ...opt,
})

const DD: Kind[] = ["driven-door"]
const DDP: Kind[] = ["driven-door", "simulated-provider"]
const SS: Kind[] = ["source-scan"]

const SQL_B = "docs/operations/WAVE159-OWNER-SQL-PACKETS.md"

// ───────────────────────────────────────────── THE ORIGINAL 75 ─────────────────────────────────────────────
export const ORIGINAL: Row[] = [
  row("W159-01", "A0b", "A cross-tenant SEND is refused at the true sink (tenant B cannot approve tenant A's client message)", [ev("a0b", ["A0B-02c POS", "A0B-01d POS"], ["A0B-02a NEG (cross-tenant)", "A0B-01a NEG"])], DD, "PASS—CODE"),
  row("W159-02", "A0b", "A cross-tenant payout HOLD / held-release is refused; the office-1 broker cannot release office 2's hold", [ev("a0b", ["A0B-03b POS", "A0B-03d POS"], ["A0B-03a NEG"])], DD, "PASS—CODE"),
  row("W159-03", "A0b", "A cross-tenant vendor-review flag write is refused (no flag, no ledger row)", [ev("a0b", ["A0B-05b POS"], ["A0B-05a NEG (cross-tenant)", "A0B-05c NEG"])], DD, "PASS—CODE"),
  row("W159-04", "A1", "Commission read: an agent sees their own, a team lead their team's, never another agent's", [ev("a1", ["T08 POSITIVE", "T09 POSITIVE"], ["T08 NEGATIVE", "T09 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-05", "A0", "ISA read: the human ISA reaches only the contact assigned to them", [ev("a0", ["CANARY 11 POSITIVE"], ["CANARY 11 DENIED"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1350 (contacts.isa_user_id); until then the ISA branch refuses in words and reaches nothing.", blocked: "The human-ISA assignment door refuses with a plain sentence while the column is absent." }),
  row("W159-06", "A1", "Brokerage net is never shown to an agent, team lead, ISA, vendor or contact; the owner sees the tenant, an office broker their office", [ev("a1", ["T02 POSITIVE", "T03 POSITIVE"], ["T01 NEGATIVE", "T03 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-07", "A0", "A broker owner with a recorded grant reaches several offices; an office broker reaches only their own", [ev("a0", ["CANARY 1 POSITIVE (OC-1)"], ["CANARY 1 DENIED"])], DD, "PASS—CODE"),
  row("W159-08", "A0", "A team lead works their own team's deal and is refused another team's", [ev("a0", ["CANARY 2 POSITIVE"], ["CANARY 2 DENIED"])], DD, "PASS—CODE"),
  row("W159-09", "A0", "Delegated staff and ordinary agents cannot act on another agent's records", [ev("a0", ["CANARY 12 POSITIVE"], ["CANARY 13 DENIED"])], DD, "PASS—CODE"),
  row("W159-10", "A0", "The TC deal desk reaches only assigned deals; a vendor and a contact reach none", [ev("a0", ["P3 POSITIVE (OC-5"], ["P3 DENIED (OC-5, RED AT BASE)", "P2 NEGATIVE — the vendor and the contact"])], DD, "PASS—CODE"),
  row("W159-11", "F2", "A compliance officer may REVIEW tenant-wide but cannot perform a deal act", [ev("f2", ["F01 POSITIVE"], ["F01 NEGATIVE (the finding; RED AT BASE)"])], DD, "PASS—CODE", { findings: ["R2A-06"] }),
  row("W159-12", "J", "Service-role pre-authorization is re-checked at the moment of write; a role revoked mid-task stops the action", [ev("j", ["NC3 POSITIVE CONTROL · the sender still stands"], ["NC3 · role revocation of the APPROVER"])], DD, "PASS—CODE"),

  row("W159-13", "B", "Five private buckets: policies read back live and scoped (owner SQL)", [ev("b", ["each packet section carries who runs it"], ["no packet claims APPLIED LIVE anywhere in its text"])], SS, "OWNER-HELD", { ownerAction: "Owner runs the storage bucket policy packet named in docs/operations/WAVE159-LIVE-SECURITY-READBACK.md §8.1 and the integrator reads the policies back (LR45–LR54).", blocked: "No customer document is stored until the readback is green; the document doors refuse to store." }),
  row("W159-14", "B", "listing-media accepts only a tenant-folder object", [ev("b", ["each packet section carries who runs it"], ["no packet claims APPLIED LIVE anywhere in its text"])], SS, "OWNER-HELD", { ownerAction: "Owner runs the listing-media restrictive-folder packet (readback §8.1) and has it read back.", blocked: "Uploads are held until the policy is read back." }),
  row("W159-15", "B", "§R.6 deal-bound INSERT policy on the deal tables", [ev("b", ["every agent WITH CHECK in Packet 2 names the writer's own deal in the writer's own tenant"], ["Packet 2 alters exactly the five tenant-only policies"])], SS, "OWNER-HELD", { ownerAction: "Owner applies m1348-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on.sql and the §R.6 packet; then the integrator reads the policies back.", blocked: "The service-side doors already refuse a row not on the writer's own deal." }),
  row("W159-16", "B", "No seed user can open another tenant's portal", [ev("b", ["each packet section carries who runs it"], ["no packet claims APPLIED LIVE anywhere in its text"])], SS, "OWNER-HELD", { ownerAction: "Owner applies the portal-seed packet listed in the readback (two-tenant negative live check).", blocked: "Portals open only through the session-bound door." }),
  row("W159-17", "B", "A staged SQL file never counts as applied; the guard refuses a packet that claims APPLIED LIVE", [ev("b", ["POSITIVE CONTROL: the admission predicate refuses a staged file with no header"], ["no packet claims APPLIED LIVE anywhere in its text"])], SS, "PASS—CODE", { note: "Static by nature (the rule is about files), so a source scan is the right proof." }),
  row("W159-18", "B", "Old migration status reconciled (m1201, m1202, m1241, m1261, m1291, m1346, staged m1347/m1348)", [ev("b", ["the readback document declares the last migration applied live"], ["the register parses"])], SS, "PARTIAL", { note: "The reconciliation table is in docs/operations/WAVE159-LIVE-SECURITY-READBACK.md; the live reads (LR) were made by lane B on 2026-12-07. This lane re-ran no live read (see the ledger)." }),
  row("W159-19", "E2", "Opt-out provenance survives cancellation, move and deletion", [ev("e2", ["T49 the opt-out's PROVENANCE survives"], ["T49 NEGATIVE"]), ev("b", ["a BEFORE INSERT trigger stamps the origin from the row"], ["DELETE and TRUNCATE are refused"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1347-an-opt-out-keeps-its-origin-and-is-never-erased.sql (code: opt-out origin writer).", blocked: "The code keeps the origin on the list row and refuses to erase an opt-out; the database cannot yet forbid it." }),

  row("W159-20", "C", "Seller estimates in 3+ states and counties are county-specific and cited", [ev("c", ["Santa Rosa: deed stamps $2,800.00"], ["CA: San Francisco's own transfer tax is unavailable"])], DD, "PASS—CODE"),
  row("W159-21", "C", "A quote is printed with its source; an entered window is printed with its dates", [ev("c", ["an entered window is printed with its dates and source"], ["no commission → no figure"])], DD, "PASS—CODE"),
  row("W159-22", "C", "Prepaid proration is a stated date range; a graduated tax across a bracket window prints the range", [ev("c", ["the proration is a RANGE over the window with its reason"], ["an impossible estimate date assumes NO window"])], DD, "PASS—CODE"),
  row("W159-23", "C", "An entered rate is labelled an example; a SIGNED commission is the signed agreement", [ev("c", ["a SIGNED 4.5% is the signed agreement"], ["an entered 5% is labelled an example"])], DD, "PASS—CODE"),
  row("W159-24", "C", "A concession is applied and shown", [ev("c", ["is a seller cost and a buyer credit of the same amount"], ["no enum or snake_case leaks into the printed panel"])], DD, "PASS—CODE"),
  row("W159-25", "H", "A missing payoff shows no amount; the recorded mortgage is never the payoff", [ev("c", ["A61: a mortgage amount ON RECORD"], ["calculateSellerNet NEGATIVE"]), ev("h", ["T61 POSITIVE the arbiter never buys a payoff"], ["T61 NEGATIVE control"])], DD, "PASS—CODE"),
  row("W159-26", "C", "Exact math: the line shares sum to the printed totals to the cent", [ev("c", ["line shares sum to the printed totals to the cent"], ["calculateSellerNet NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-27", "C", "County-specific taxes (golden cases for GA, ME, IL, MD, CA)", [ev("c", ["GA golden: transfer tax $400.00", "MD golden: Howard County"], ["CA: San Francisco's own transfer tax is unavailable"])], DD, "PASS—CODE"),
  row("W159-28", "C", "Buyer cost and seller cost are separate", [ev("c", ["line shares sum to the printed totals to the cent"], ["…POSITIVE CONTROL: in Santa Rosa (seller custom)"])], DD, "PASS—CODE"),
  row("W159-29", "C", "Every unavailable line carries a plain-words missing-data badge", [ev("c", ["has no amount and a badge in plain words"], ["no enum or snake_case leaks into the printed panel"])], DD, "PASS—CODE"),
  row("W159-30", "C", "The public lead magnet uses the same producer as the agent's net sheet", [ev("c", ["the PUBLIC lead magnet (computeCalculatorArtifact) returns the SAME estimate"], ["…POSITIVE CONTROL: the finder sees `price * conv.transferTaxPct / 100` in code"])], DD, "PASS—CODE"),
  row("W159-31", "C", "After contract the executed agreement corrects the estimate", [ev("c", ["the window IS the contract's closing date"], ["calculateSellerNet NEGATIVE"])], DD, "PASS—CODE"),

  row("W159-32", "D", "A seller booking nine days out is a standard seven-part programme; five days out without an exception is refused", [ev("d", ["T32 POSITIVE"], ["T32 NEGATIVE"])], DDP, "PASS—CODE"),
  row("W159-33", "D", "Short notice needs the agent's complete exception, and unacknowledged short notice schedules nothing", [ev("d", ["T33 POSITIVE"], ["T33 NEGATIVE"])], DDP, "PASS—CODE"),
  row("W159-34", "D", "Seller intake asks the six new upgrade questions; a body cannot smuggle a tenant", [ev("d", ["T34 POSITIVE"], ["T34 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-35", "D", "The CMA snapshot is versioned: every part carries the same packet version", [ev("d", ["T35 POSITIVE"], ["T35 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-36", "D", "The meeting deck is meaningful: thin answers shorten the series, full answers give all seven", [ev("d", ["T36 POSITIVE"], ["T36 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-37", "D", "The same deck feeds the avatar section clips; a clip from an old snapshot is unlinked", [ev("d", ["T37 POSITIVE"], ["T37 NEGATIVE (red at base)"])], DDP, "PASS—CODE", { note: "The avatar provider is simulated; no real render is claimed here (see G159-08)." }),
  row("W159-38", "D", "Each playable section email carries the clip, its words and the packet link; a queued clip never rides", [ev("d", ["T38 POSITIVE"], ["T38 NEGATIVE"])], DDP, "PASS—CODE"),
  row("W159-39", "D", "The full timed drip: seven parts in order, at least 12 hours apart, last clip before the appointment", [ev("d", ["T39 POSITIVE"], ["CANARY 44 NEGATIVE (red at base)"])], DDP, "PASS—CODE"),
  row("W159-40", "D", "Cancellation withdraws every unsent part and preserves sent receipts", [ev("d", ["T40 POSITIVE"], ["T40 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-41", "D", "Reschedule re-plans onto the new date and never schedules a part held for the seller", [ev("d", ["T41 POSITIVE"], ["T41 NEGATIVE (red at base)"])], DD, "PASS—CODE"),
  row("W159-42", "D", "A physical box and the digital packet share one QR destination; no packet page, no box", [ev("d", ["T42 POSITIVE (red at base)"], ["T42 NEGATIVE (red at base)"])], DDP, "PASS—CODE", { note: "The carrier is simulated." }),
  row("W159-43", "D", "The private seller reel keeps prices out of the public bucket and the narration", [ev("d", ["T43 POSITIVE"], ["T43 NEGATIVE (red at base)"])], DD, "PASS—CODE"),
  row("W159-44", "D", "The printable booklet prints the licence, the team and plain-words bases, never a key", [ev("d", ["T44 POSITIVE (red at base)"], ["T44 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-45", "D", "A buyer consultation has no seller CMA reel", [ev("d", ["T45 POSITIVE"], ["T45 NEGATIVE (red at base)"])], DD, "PASS—CODE"),

  row("W159-46", "E1", "Tracking IPs and cookies are kept with granular choices; Global Privacy Control turns analytics and marketing off", [ev("e1", ["T46 POSITIVE the store holds each of the"], ["T46 NEGATIVE Global Privacy Control"])], DD, "PASS—CODE"),
  row("W159-47", "E1", "An anonymous QR visitor stays anonymous; a generic code is not joined to a known person", [ev("e1", ["T47 POSITIVE CONTROL"], ["T47 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-48", "E1", "Phone capture is optional and invents no telemarketing consent", [ev("e1", ["T48 POSITIVE"], ["T48 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-49", "E2", "An opt-out holds across every marketing variant (footer, address-only newsletter)", [ev("e2", ["T49 POSITIVE"], ["T49 NEGATIVE"])], DDP, "PASS—CODE"),
  row("W159-50", "E2", "A verified transactional notice is not suppressed by a marketing opt-out; a promotional block makes it marketing", [ev("e2", ["T50 POSITIVE"], ["T50 NEGATIVE"])], DDP, "PASS—CODE"),
  row("W159-51", "E2", "Marketing unsubscribe needs no login and a GET writes nothing", [ev("e2", ["T51 POSITIVE"], ["T51 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-52", "E1", "A cloned voice needs the operator's and the recipient's permission", [ev("e1", ["T52 POSITIVE the two permissions are two different wordings"], ["T52 NEGATIVE with the OPERATOR's voice-clone consent on file"])], DDP, "PASS—CODE"),
  row("W159-53", "E2", "A duplicate send is reconciled, not failed and not repeated", [ev("e2", ["T53 POSITIVE"], ["T53 POSITIVE CONTROL"])], DDP, "PASS—CODE"),
  row("W159-54", "G", "Source rights: an unlicensed or unauthorised source is held and nothing is copied", [ev("g", ["T62 POSITIVE CONTROL · the door ran for real"], ["T62 NEGATIVE · the unauthorized Nextdoor source is held_rights"])], DDP, "PASS—CODE"),
  row("W159-55", "G", "Lawful local topic creation: first-party question, rights-checked, ideas only", [ev("g", ["T55 POSITIVE · the first-party question is stored"], ["T55 NEGATIVE · a topic with unknown source rights is refused"])], DDP, "PASS—CODE"),
  row("W159-56", "E2", "Review requests are neutral: no sentiment-gated ask, same channel for a happy and an unhappy client", [ev("e2", ["T56 POSITIVE CONTROL the finder sees a planted sentiment gate"], ["T56 NEGATIVE the copy screen refuses a sentiment-gated ask"])], DD, "PASS—CODE"),

  row("W159-57", "I", "A recruit becomes an agent seat, never a consumer Contact", [ev("i", ["T57 POSITIVE the journey reads prospect"], ["T57 NEGATIVE / CANARY 16 (red at base)"])], DD, "PASS—CODE"),
  row("W159-58", "I", "The active platform content campaign runs under the platform scope", [ev("i", ["T58 POSITIVE (absent at base) the growth board's loop"], ["T58 NEGATIVE (red at base) while sending is not ready"])], DDP, "PASS—CODE"),
  row("W159-59", "I", "Tenant marketing is isolated from the platform's", [ev("i", ["CANARY 51 a platform signup campaign cannot read"], ["CANARY 51 the platform campaign's three modules name no tenant table"])], DD, "PASS—CODE"),
  row("W159-60", "H", "The provider price/coverage pilot is held without an owner cap and makes zero provider calls", [ev("h", ["T60 NEGATIVE control"], ["T60 POSITIVE with no cap, runFieldPilotCalls makes ZERO provider calls"])], DDP, "OWNER-HELD", { ownerAction: "Owner records a dollar cap for the field pilot and activates each arm's credential (docs/operations/WAVE159-PROVIDER-PILOT.md).", blocked: "With no cap the pilot makes zero provider calls and spends nothing." }),
  row("W159-61", "H", "Current payoff is never confused with the recorded mortgage figure", [ev("h", ["T61 POSITIVE the three figures are classified"], ["T61 NEGATIVE control"])], DD, "PASS—CODE"),
  row("W159-62", "G", "No Nextdoor or Facebook-group scrape without authorisation", [ev("g", ["T62 POSITIVE · the authorized Ad Library source made exactly ONE actor run"], ["T62 NEGATIVE · the unauthorized Nextdoor source is held_rights"])], DDP, "PASS—CODE"),
  row("W159-63", "H", "An untrusted MCP tool is denied overspend and the cap does not move", [ev("h", ["T63 NEGATIVE control"], ["T63 POSITIVE a tool the provider's MCP server advertises"])], DDP, "PASS—CODE"),
  row("W159-64", "J", "A manager's next trigger is recorded on the receipt", [ev("d", ["T39 POSITIVE (red at base)"], ["CANARY 44 NEGATIVE (red at base)"]), ev("j", ["C60 · the guard produced completed actions to judge"], ["C60 POSITIVE CONTROL"])], DD, "PASS—CODE"),
  row("W159-65", "J", "Ledger replay protection: two workers never double-send or double-charge", [ev("j", ["NC5 · two workers place the SAME outbound call at once"], ["NC5 · two workers charge the SAME payment at once"])], DD, "PASS—CODE"),
  row("W159-66", "N", "The admin audit question cluster resolves to one reader and one answer", [], [], "NOT PROVEN", { blocked: "MASTER.md PART I names this case only as the phrase 'admin audit question cluster resolution'. No lane report and no guard assertion names it, so nothing can be mapped. Dependency: the owner or the integrator says which audit questions form the cluster; then a driven test is written against that reader." }),

  row("W159-67", "K1", "Twelve real UI screenshots, compared", [ev("k1", ["§D four stat cards from the loader's numbers"], ["FINDER POSITIVE CONTROL"])], ["rendered"], "NOT RUN", { blocked: "The app was not started by this lane: no .env and no Supabase credentials exist on this machine, and the dev server is killed in the agent sandbox. Components were rendered in-process by lane K (PASS—RENDERED for each component only).", note: "A rendered component is not 'the app'." }),
  row("W159-68", "K1", "Responsive layout for the four tenant types", [ev("k1", ["§E the four seats resolve through the real resolver"], ["§E NEGATIVE"])], ["rendered"], "PARTIAL", { note: "The four seats resolve and render in-process; no screenshot at 1440/820/390 was taken by this lane." }),
  row("W159-69", "S", "A real PDF is produced (print-ready, bleed, photo, QR) and decodes", [ev("s", ["PRINT-READY: the page carries the 0.125 in bleed"], ["NEGATIVE · with no License # in the brand kit, a PRINT piece is refused"])], ["rendered"], "PARTIAL", { note: "The PDF and PNG are produced and decoded in-process (pixel checks). Visual inspection was recorded by lane S, not repeated here." }),
  row("W159-70", "K1", "Colour contrast and keyboard operation", [ev("k1", ["§H POSITIVE CONTROL — the arithmetic gives 21:1"], ["§F POSITIVE CONTROL — the order finder"])], SS, "PARTIAL", { note: "Contrast arithmetic and DOM order are scanned; no assistive-technology run." }),
  row("W159-71", "K2", "Empty, loading and failure states read in plain words", [ev("k2", ["a failed render reads Failed"], ["no label a person reads off a row carries a key or an id"])], ["rendered"], "PASS—CODE"),
  row("W159-72", "K3", "A senior seller can follow the plan: persona guide drawn in the seller's terms", [ev("k3", ["OC-19 RENDERED (red at base) — the REAL PortalPersonaGuide"], ["OC-19 NEGATIVE"])], ["rendered"], "PARTIAL", { note: "No reading-level or user test was run; only the wording and the render." }),
  row("W159-73", "K2", "Marketplace and campaign content previews show real content under the tenant's own copy brand", [ev("k2", ["a <video controls> plays media.href"], ["linking to a platform campaign is refused and writes nothing"])], ["rendered"], "PASS—CODE"),
  row("W159-74", "K3", "A secure preview: the scan door and the packet page show nothing to the wrong person", [ev("k3", ["HANDOFF 2 POSITIVE (red at base)"], ["HANDOFF 1 NEGATIVE"])], DD, "PASS—CODE"),
  row("W159-75", "M", "Provider and worker errors are fully bounded: a transport failure is 'not ready' and buys nothing", [ev("m", ["A6 acceptance 75 NEGATIVE"], ["A7 acceptance 75 POSITIVE"])], DDP, "PASS—CODE"),
]

// ───────────────────────────────────────────── THE 60 OWNER CANARIES ─────────────────────────────────────────────
const c = (n: number, lane: string, req: string, evs: Ev[], kind: Kind[], word: Word, opt: Opt = {}): Row =>
  row("OC-C" + String(n).padStart(2, "0"), lane, req, evs, kind, word, opt)

export const CANARIES: Row[] = [
  c(1, "A0", "A true broker owner with a recorded grant reaches multiple offices; an unrelated office broker cannot", [ev("a0", ["CANARY 1 POSITIVE (OC-1)"], ["CANARY 1 DENIED"])], DD, "PASS—CODE"),
  c(2, "A0", "A team lead cannot open another team's deal", [ev("a0", ["CANARY 2 POSITIVE"], ["CANARY 2 DENIED"])], DD, "PASS—CODE"),
  c(3, "A0", "An office broker opens only office billing", [ev("a0", ["CANARY 3 POSITIVE"], ["CANARY 3 DENIED"])], DD, "PASS—CODE"),
  c(4, "A0", "A compliance officer corrects an authorized document", [ev("a0", ["CANARY 4 POSITIVE"], ["CANARY 4 DENIED"]), ev("a2", ["D4a canary 4"], ["D4b canary 4"])], DD, "PASS—CODE"),
  c(5, "A3", "A compliance officer approves and sends an authorized campaign", [ev("a3", ["C5-1 POSITIVE (canary 5)"], ["the compliance officer cannot SEND a campaign nobody approved"])], DDP, "PASS—CODE"),
  c(6, "A0", "A non-compliance agent cannot approve through an ungranted bypass", [ev("a0", ["CANARY 6 POSITIVE"], ["CANARY 6 DENIED"]), ev("a3", ["C6-1"], ["an agent-typed seat whose roster GRANT covers office 1 approving an OFFICE-2 campaign"])], DD, "PASS—CODE"),
  c(7, "A0", "Platform staff privileged access leaves a reason, an audit row and an expiry; secrets masked", [ev("a0", ["CANARY 7 POSITIVE"], ["CANARY 7 DENIED"])], DD, "PASS—CODE"),
  c(8, "A0", "A tenant member cannot open platform administration", [ev("a0", ["CANARY 8 POSITIVE"], ["CANARY 8 DENIED"])], DD, "PASS—CODE"),
  c(9, "A0", "An assigned TC reads and writes only assigned Contacts", [ev("a0", ["CANARY 9 POSITIVE"], ["CANARY 9 DENIED"]), ev("a3", ["C9-2 POSITIVE (canary 9, write)"], ["the coordinator's assistant naming an UNASSIGNED Contact is refused at subject reach"]), ev("a0", ["§6 P1 ROUND TRIP"], ["§6 D1–D5 DENIED"])], DD, "PASS—CODE", { note: "Includes the new coordinator assignment door (contactHelperAssignmentAction): assign a coordinator, that coordinator now reaches that contact and nothing else; refused for another agent, another tenant, no session." }),
  c(10, "A0", "An assigned TC reads only assigned Listings and Deals", [ev("a0", ["CANARY 10 POSITIVE"], ["CANARY 10 DENIED"]), ev("a2", ["D10a canary 10"], ["D10c canary 10"])], DD, "PASS—CODE"),
  c(11, "A0", "A human ISA sees assigned Contacts only", [ev("a0", ["CANARY 11 POSITIVE"], ["CANARY 11 DENIED"]), ev("a3", ["C11-3 POSITIVE (SIMULATED m1350)"], ["C11-1 OWNER-HELD (m1350 NOT applied"]), ev("a0", ["§6 P3 ISA ROUND TRIP (m1350 applied)"], ["§6 D7 ISA BEFORE m1350"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1350-a-human-isa-is-assigned-a-contact-by-name.sql.", blocked: "With the column absent the ISA reaches no contact and the assignment door says so in words." }),
  c(12, "A0", "An agent tied to users.id edits their own Contact; agent/user id classes do not collide", [ev("a0", ["CANARY 12 POSITIVE"], ["CANARY 12 (id classes)"]), ev("a3", ["C12-2 POSITIVE (id class)"], ["G159-02 WRONG AGENT ID — the same-string cross-class trap"])], DD, "PASS—CODE"),
  c(13, "A0", "Another agent cannot edit it", [ev("a0", ["CANARY 12 POSITIVE"], ["CANARY 13 DENIED"]), ev("a3", ["C12-1 POSITIVE (canary 12)"], ["another agent editing it is refused"])], DD, "PASS—CODE"),
  c(14, "T", "Contacts are Buyer / Seller / Both / Lifetime only", [ev("t", ["T14 POSITIVE"], ["T14 NEGATIVE — the CRM type tabs no longer offer 'investor'"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1361-contact-type-is-one-of-four.sql so the database CHECK agrees with the code.", blocked: "The code refuses a fifth type; the database does not yet." }),
  c(15, "K3", "Investor / PCS / relocation are a persona or signal, not a type", [ev("k3", ["OC-19 — a stored layout key resolves to the same kernel persona"], ["OC-19 NEGATIVE"])], DD, "PASS—CODE"),
  c(16, "I", "A recruiting candidate never enters consumer Contacts", [ev("i", ["JOURNEY POSITIVE (Harbor Realty, Summit Homes Team)"], ["CANARY 16 a recruiting event never creates a consumer Contact"])], DD, "PASS—CODE"),
  c(17, "A0", "A vendor is never promoted to a Contact because attached to a deal", [ev("a0", ["P2 POSITIVE (OC-5"], ["P2 NEGATIVE — the vendor and the contact"])], DD, "NOT PROVEN", { blocked: "No assertion drives the deal-party attach doors to show that no Contact row is created for a vendor. The nearest proof (the reach applicator gives a vendor and a contact no rows) is about ACCESS, not promotion. Dependency: a driven test of the deal-party attach path over a vendor, counting contacts rows before and after." }),
  c(18, "A0b", "A raw Lead never appears in an agent's Contact list", [ev("a0b", ["A0B-19n POS (a raw lead's profile"], ["A0B-19n NEG"])], DD, "PASS—CODE", { note: "The journey section of this lane's own guard also drives getContacts over a lead row." }),
  c(19, "A0b", "The AI ISA owns eligible leads unless the tenant switches it off", [ev("a0b", ["A0B-26a POS (canary 19)"], ["A0B-26c NEG (canary 19)"])], DD, "PASS—CODE"),
  c(20, "A0b", "A new lead is auto-enriched once, within budget", [ev("a0b", ["A0B-25a POS (canary 20)", "A0B-25f POS (canary 20, the door)"], ["A0B-25b NEG (no second paid pull on replay)", "A0B-25h NEG (spend ceiling, the door)"]), ev("canaries", ["J20 POSITIVE"], ["J20 NEGATIVE"])], DDP, "PASS—CODE", { note: "Lane H called this PARTIAL (capture to queue to drain only source-checked). This lane's journey drives captureContact / the Lead Desk door, the queue and the real drain with the provider simulated and counted." }),
  c(21, "A0b", "A form-created Contact is auto-enriched once", [ev("a0b", ["A0B-25e — the three lead-create doors each call queueLeadEnrichment"], ["A0B-25g NEG"]), ev("canaries", ["J21 POSITIVE"], ["J21 NEGATIVE"])], DDP, "PASS—CODE"),
  c(22, "A0b", "No cross-tenant enrichment", [ev("a0b", ["A0B-25f POS (canary 20, the door)"], ["A0B-25c NEG (no cross-tenant enrichment)"]), ev("canaries", ["J22 POSITIVE"], ["J22 NEGATIVE"])], DDP, "PASS—CODE"),
  c(23, "A1", "The buyer agreement uses the correct office's brokerage", [ev("a1", ["T60 POSITIVE (m1365 applied; RED AT BASE)"], ["T60 NEGATIVE (RED AT BASE)"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1365-a-vendor-and-a-representation-agreement-record-their-responsible-office.sql (0 rows would change today).", blocked: "In a multi-office tenant, without the column, drafting is refused in words; a one-office tenant drafts as before." }),
  c(24, "A1", "The seller agreement uses the correct office's brokerage", [ev("a1", ["T61 POSITIVE (RED AT BASE)"], ["T61 NEGATIVE (RED AT BASE)"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1365 (same packet).", blocked: "A multi-office tenant gets no listing-agreement form until the office can be confirmed." }),
  c(25, "A2", "An assigned-agent buyer tour saves its optimisation for outside listings", [ev("a2", ["D25 canary 25 · optimizeTourRoute — POSITIVE"], ["B32 optimizeTourRoute — NEGATIVE"])], DD, "PASS—CODE"),
  c(26, "A2", "The Deal Coordinator does not own the pre-contract tour optimiser", [ev("a2", ["D26b canary 26"], ["D26a canary 26"])], DD, "PASS—CODE"),
  c(27, "A0b", "The voice manager board includes the authorized owner", [ev("a0b", ["A0B-24a POS (canary 27)"], ["A0B-24j NEG (OC-1)"])], DD, "PASS—CODE"),
  c(28, "A0b", "It includes the scoped office broker and the team's and agent's voice users", [ev("a0b", ["A0B-24d POS (canary 28)"], ["A0B-24g NEG (cross-tenant)"])], DD, "PASS—CODE"),
  c(29, "V", "A revoked clone cannot render", [ev("v", ["C37-POS"], ["C29-NEG"]), ev("a4", ["TW-1 POSITIVE"], ["TW-2 (both trees)"])], DDP, "PASS—CODE", { note: "Consent withdrawn after the narration was made cancels the render at the door; withdrawing deletes the voice at the provider (simulated)." }),
  c(30, "A0b", "A weekly signed audio link is usable at 47 h and not at 49 h", [ev("a0b", ["A0B-21d POS (canary 30)"], ["A0B-21e NEG (canary 30)"])], DD, "PASS—CODE"),
  c(31, "A0b", "A revoked link refuses immediately", [ev("a0b", ["A0B-21t POS (evidence)"], ["A0B-21h NEG (canary 31)"])], DD, "PASS—CODE"),
  c(32, "A1", "Vendor earnings are visible to the sponsor office only", [ev("a1", ["T62 POSITIVE (canary 32; RED AT BASE)"], ["T62 NEGATIVE (canary 33; RED AT BASE)"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1365 (vendor sponsor office column).", blocked: "With no sponsor column the read fails closed: no vendor earnings are shown to an office." }),
  c(33, "A1", "The owner sees the allowed tenant aggregate", [ev("a1", ["T02 POSITIVE"], ["T62 NEGATIVE (canary 33; RED AT BASE)"])], DD, "PASS—CODE"),
  c(34, "A1", "An accountant e-mail is refused without an explicit share grant", [ev("a1", ["T63 POSITIVE (RED AT BASE)"], ["T63 NEGATIVE (G159-19 'ungranted accountant e-mail'"])], DDP, "PASS—CODE"),
  c(35, "A1", "A scoped, revocable grant sends the report only to the verified address", [ev("a1", ["T64 POSITIVE (RED AT BASE)"], ["T64 NEGATIVE (RED AT BASE)"])], DDP, "PASS—CODE"),
  c(36, "V", "A personal D-ID video renders playable", [ev("v", ["C36-POS"], ["G159-08 · DENIED: a provider-reported FAILED render"])], ["rendered", "simulated-provider"], "PARTIAL", { note: "The probe decodes a produced file; the D-ID leg is simulated (a real D-ID render is a paid call this lane did not make)." }),
  c(37, "V", "Remotion plus a D-ID avatar circle plus allowed narration synchronise", [ev("v", ["C37 · the D-ID path now asks under the caller's use"], ["PROBE-1 · whole-buffer probe"])], ["rendered", "simulated-provider"], "PARTIAL", { note: "Synchronisation is checked on a produced file; the avatar is simulated." }),
  c(38, "V", "No separate ElevenLabs double billing for included D-ID audio", [ev("v", ["C38-POS · every route a clone can take bills AT MOST ONE"], ["C38-CONTROL · the estimator is not blind"])], DDP, "PASS—CODE"),
  c(39, "V", "The full presentation assembles the right slide order, front and outro", [ev("v", ["C39-POS"], ["C39-NEG · DENIED: brand cards with no brand kit"])], ["rendered"], "PASS—CODE"),
  c(40, "V", "Every playable e-mail clip has a thumbnail, a link and a transcript", [ev("v", ["C40 · the per-contact draft rail"], ["C40-NEG · DENIED: the thumbnail column names a file"])], DD, "PASS—CODE"),
  c(41, "V", "SMS gets a link and thumbnail appropriate to the carrier", [ev("v", ["C41-NEG · DENIED: no sealed player link"], ["PLAYER-NEG · DENIED: the same grant after its expiry"])], DD, "PASS—CODE"),
  c(42, "V", "Social gets a validated dimension and variant; an unlisted video is never printed as a QR", [ev("v", ["C36-POS"], ["C42-NEG · DENIED: an unlisted video is never printed as a QR"])], DD, "PASS—CODE"),
  c(43, "D", "A buyer consultation has zero seller CMA reels", [ev("d", ["G159-09 POSITIVE"], ["CANARY 43 NEGATIVE"])], DD, "PASS—CODE"),
  c(44, "D", "The seller's seven-day drip delivers every required clip before the appointment, with receipts", [ev("d", ["CANARY 44 POSITIVE"], ["CANARY 44 NEGATIVE (red at base)"])], DDP, "PASS—CODE"),
  c(45, "D", "Rescheduling re-arbitrates, with no stale clips", [ev("d", ["CANARY 45 POSITIVE"], ["CANARY 45 NEGATIVE"])], DD, "PASS—CODE"),
  c(46, "D", "The box QR points at the same versioned, authorized digital packet", [ev("d", ["CANARY 46 POSITIVE"], ["CANARY 46 NEGATIVE"])], DDP, "PASS—CODE"),
  c(47, "S", "The design editor actually changes text, photo and placement and saves", [ev("s", ["a design is created from a first-party template as a marketing_assets row"], ["an UNLOCKED imprint is refused"])], DD, "PARTIAL", { note: "Driven against simulated server actions in a harness (lane S). The editor round trip in the running app was NOT RUN by this lane." }),
  c(48, "S", "PDF and PNG exports carry the latest edits", [ev("s", ["PNG PIXELS: the photo frame shows the REPLACED photo"], ["another tenant's media id is refused"])], ["rendered"], "PARTIAL", { note: "Pixels decoded in-process; no running-app export." }),
  c(49, "S", "A new branded template works for a tenant unrelated to The Kling Group", [ev("s", ["the PNG is drawn in ITS primary colour"], ["NEGATIVE · another tenant's seat cannot read, save or export this design"])], ["rendered"], "PASS—CODE"),
  c(50, "S", "Unlicensed Etsy content is not copied", [ev("s", ["POSITIVE CONTROL: the vendor finder catches a Canva Button SDK load"], ["exactly one template per artifact type"])], SS, "PARTIAL", { note: "The Etsy rule is a source-scan of templates (no third-party design copied); behaviour has nothing to drive." }),
  c(51, "I", "A platform signup campaign cannot read the tenants' consumer contact list", [ev("i", ["CANARY 51 a platform signup campaign cannot read"], ["CANARY 51 the platform campaign's three modules name no tenant table"])], DD, "PASS—CODE"),
  c(52, "I", "A tenant Recruiting Manager invites an agent, not a consumer Contact", [ev("i", ["CANARY 52"], ["T57 NEGATIVE (red at base) the kernel campaign creator refuses recruitment"])], DD, "PASS—CODE"),
  c(53, "I", "A platform prospective subscriber is not a tenant lead", [ev("i", ["JOURNEY POSITIVE (absent at base) a prospective subscriber"], ["CANARY 53 a platform prospective subscriber is not a tenant lead"])], DD, "PASS—CODE"),
  c(54, "I", "Without electronic permission only a lawful, unsuppressed postal fallback is proposed; no unsolicited automated text", [ev("i", ["CANARY 54"], ["T58 the scraped prospect (found, never asked) gets no automated email"])], DD, "PASS—CODE"),
  c(55, "E1", "Every captured phone consent is separate and optional, with provenance", [ev("e1", ["C55 "], ["T48 NEGATIVE no box is pre-checked"])], DD, "PASS—CODE"),
  c(56, "E1", "A legacy tcpa_consent=true with no evidence cannot authorise marketing calls", [ev("e1", ["C56 "], ["C56 NEGATIVE (unproven legacy flag)"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1379-a-stop-or-consent-flag-is-written-only-by-the-consent-door.sql.", blocked: "The code refuses a flag with no consent record; the database cannot yet stop a direct write of the flag." }),
  c(57, "E1", "An anonymous QR visitor remains anonymous", [ev("e1", ["T47 POSITIVE CONTROL"], ["T47 NEGATIVE"])], DD, "PASS—CODE"),
  c(58, "A0", "The authorized owner has tenant-wide Command Center oversight; an office broker is restricted", [ev("a0", ["CANARY 58 POSITIVE"], ["CANARY 58 DENIED"])], DD, "PASS—CODE"),
  c(59, "A4", "The AI ISA switch OFF really stops new ISA outbound", [ev("a0b", ["A0B-26a POS (canary 19)"], ["A0B-26c NEG (canary 19)"]), ev("a4", ["AI-1 POSITIVE"], ["setting TEAM 2's assistant is refused"])], DD, "PASS—CODE"),
  c(60, "J", "Every completed action has an owner, an arbiter, a sink, a readback, a retry and an audit row", [ev("j", ["C60 · the guard produced completed actions to judge"], ["C60 POSITIVE CONTROL"]), ev("test:os-coverage-ledger", ["G14 LIVE (the rows that showed them)"], ["G14 K LIVE NEGATIVE"])], DDP, "FAIL", { note: "test:os-coverage-ledger is RED on this tree (171 passed, 2 failed): the rendered docs/architecture/OS-ARBITRATION-COVERAGE.md and os-arbitration-gap-groups.json no longer match the code. A red guard is FAIL, not PARTIAL." }),
]

// ───────────────────────────────────────────── THE GATES ─────────────────────────────────────────────
const g = (n: number, lane: string, req: string, evs: Ev[], kind: Kind[], word: Word, opt: Opt = {}): Row =>
  row("G159-" + String(n).padStart(2, "0"), lane, req, evs, kind, word, opt)

export const GATES: Row[] = [
  g(0, "O", "Correct branch, source and scope reconciliation", [ev("o", ["A1 the release rules' current sheet is the highest-numbered sheet"], ["its CODE GREEN row reads NOT MET and says superseded"])], SS, "PARTIAL", { note: "Provenance and superseded-sheet rules are scanned; the git compare, the PR SHA and the backup custody are the integrator's." }),
  g(1, "A0b", "Cross-tenant authorization and the known high-risk defects, repaired at the true sink", [ev("a0b", ["A0B-02c POS"], ["A0B-02a NEG (cross-tenant)"]), ev("a1", ["T02 POSITIVE"], ["T05 NEGATIVE (cross-tenant, RED AT BASE)"])], DD, "OWNER-HELD", { findings: ["R-01", "R-02", "R-05", "R2A-02", "R2E-01", "R2E-02"], ownerAction: "Owner applies m1373 (users), m1374 (agents), m1375 (contacts reach), m1376 (vendors), m1377 (showings), m1378 (cap counter).", blocked: "The code doors refuse; the direct database path stays open until the packets are applied (R2)." }),
  g(2, "A0", "Owner, office, team, compliance and platform privilege reach", [ev("a0", ["CANARY 1 POSITIVE (OC-1)", "CANARY 58 POSITIVE"], ["CANARY 1 DENIED", "CANARY 8 DENIED"]), ev("f6", ["POS platform staff (user_type support + platform_role support) admitted by platform_role"], ["NEG a staff seat claiming ANOTHER tenant: tenant_mismatch"])], DD, "FAIL", { findings: ["R2E-04", "R2A-06"], note: "OPEN P1 R2E-04: every agent reads every listing of the tenant, including commission_rate and seller_walkaway_price (live read 2026-12-07); a TC reads tenant-wide. Owner packet m1388 is DRAFTED (NOT APPLIED, live read 2026-12-08): Part A (one reach rule, an assigned-only coordinator, the listing agreements) is safe to run first, but Part B, the column revoke that hides the terms, is BLOCKED by 55 session-client sites in 30 files (the census in the packets document, re-derived by test:wave159-b section H). The finding stays OPEN until that code moves. Also OPEN: R2A-06 residual (is submitOfferToCompliance the compliance officer's own act?)." }),
  g(3, "B", "Storage, database RLS, migrations and suppression provenance", [ev("b", ["no packet claims APPLIED LIVE anywhere in its text"], ["POSITIVE CONTROL: the admission predicate refuses a staged file with no header"])], SS, "FAIL", { findings: ["R2E-04", "R-01", "R-02"], note: "Staged packets are honest and not applied; OPEN P1 R2E-04 has its packet (m1388, NOT APPLIED) but its Part B is blocked by code that has not moved. A staged file is never PASS." }),
  g(4, "A0b", "Contact taxonomy, separate Lead Desk, recruits and enrichment", [ev("a0b", ["A0B-25a POS (canary 20)"], ["A0B-25c NEG (no cross-tenant enrichment)"]), ev("canaries", ["J20 POSITIVE"], ["J22 NEGATIVE"])], DDP, "OWNER-HELD", { ownerAction: "Owner applies m1361 (contact type CHECK) and m1350 (human ISA).", blocked: "The code refuses a fifth type and an unassigned ISA; the database cannot yet." }),
  g(5, "F2", "Buyer tours, agreements, transaction and settlement boundaries", [ev("a2", ["D25 canary 25 · optimizeTourRoute — POSITIVE"], ["D26a canary 26"]), ev("f2", ["F05 POSITIVE"], ["F04 NEGATIVE (the finding; RED AT BASE)"])], DD, "FAIL", { findings: ["R2A-06", "R2A-01"], note: "OPEN P1 residual of R2A-06: submitOfferToCompliance opens the deal and is left on the review basis pending an owner ruling (159F2 owner question). R2A-01 is FIXED (§R of lane A2)." }),
  g(6, "C", "Seller net sheet and calculators: county-estimate accuracy", [ev("c", ["Santa Rosa: deed stamps $2,800.00"], ["CA: San Francisco's own transfer tax is unavailable"])], DD, "PASS—CODE"),
  g(7, "D", "Personalised seven-day seller appointment and meeting kit", [ev("d", ["T39 POSITIVE — the full timed drip"], ["T32 NEGATIVE"])], DDP, "PASS—CODE"),
  g(8, "V", "Two real video production modes and playable output", [ev("v", ["C36-POS"], ["G159-08 · DENIED"])], ["rendered", "simulated-provider"], "PARTIAL", { note: "A produced file is probed; the D-ID leg is simulated and no paid render was made." }),
  g(9, "D", "Buyer representation presentation separate from the seller CMA", [ev("d", ["G159-09 POSITIVE"], ["G159-09 NEGATIVE"])], DD, "PASS—CODE"),
  g(10, "D", "Digital packet and physical box coexist on one QR", [ev("d", ["T42 POSITIVE (red at base)"], ["T42 NEGATIVE (red at base)"])], DDP, "PASS—CODE"),
  g(11, "S", "Working unified Design Studio and its quality bar", [ev("s", ["a design is created from a first-party template as a marketing_assets row"], ["an UNLOCKED imprint is refused"])], DD, "PARTIAL", { note: "Driven in a harness against simulated server actions. The editor round trip in the running app (edit, save, reload, export) was NOT RUN by this lane." }),
  g(12, "K1", "Whole-app layout, accessibility and customer-useful content", [ev("k1", ["§D four stat cards from the loader's numbers"], ["FINDER POSITIVE CONTROL"])], ["rendered"], "NOT RUN", { blocked: "The running app was not started (no .env, no Supabase credentials; the sandbox kills the dev server). Component renders by lane K are PASS—RENDERED for those components only." }),
  g(13, "K2", "Unified channels, artifacts, campaign decisions and real triggers", [ev("k2", ["DECISION (review request): same door, planner review_ask"], ["NEGATIVE · CROSS-TENANT: an approver from another workspace is refused"])], DDP, "PASS—CODE"),
  g(14, "E2", "Lawful form capture, phone, IP/cookies and communication suppression", [ev("e1", ["T46 POSITIVE the store holds each of the"], ["T46 NEGATIVE Global Privacy Control"]), ev("e2", ["T49 POSITIVE"], ["T49 NEGATIVE"]), ev("f5", ["ADS-6 POSITIVE CONTROL"], ["a LEGACY CTV draft still carrying ZIPs is refused at the broadcast gate"])], DD, "OWNER-HELD", { findings: ["R2D-06"], ownerAction: "Owner applies m1379 (owner step 6, Packet 18): a stop, opt-out, DNC or TCPA column on contacts and leads is written only by the consent doors.", blocked: "Until then the app's own doors write those columns only through the consent doors; a direct signed-in database write is the open half.", note: "R2D-06 residual closed in code by the integrator (2026-12-08): a legacy CTV draft still carrying ZIPs is refused at ensureCtvBroadcastReady, the gate every TV launch door runs (Meta and Google already re-validate at launch). The consent flag and stop-flag database halves are m1379 (OWNER-HELD)." }),
  g(15, "I", "Platform-vs-subscriber marketing, recruiting and privacy separation", [ev("i", ["CANARY 51 a platform signup campaign cannot read"], ["T57 NEGATIVE / CANARY 16 (red at base)"])], DD, "OWNER-HELD", { ownerAction: "Owner applies m1385 (campaigns RLS half) and counsel approves the platform documents (m1353).", blocked: "The platform sweep holds before sending while the legal set is unapproved." }),
  g(16, "H", "Provider field waterfall, MCP connectors and price evidence", [ev("h", ["T60 POSITIVE with no cap, runFieldPilotCalls makes ZERO provider calls"], ["T63 NEGATIVE control"])], DDP, "OWNER-HELD", { ownerAction: "Owner records the pilot's dollar cap and activates each provider arm.", blocked: "No provider call is made without a cap." }),
  g(17, "G", "Original research, audience needs and them-first intelligence", [ev("g", ["T55 POSITIVE · the first-party question is stored"], ["T55 NEGATIVE · a topic with unknown source rights is refused"])], DDP, "PASS—CODE"),
  g(18, "K3", "Approval, speech and voice, portal education and lifecycle", [ev("k3", ["G159-18 POSITIVE — a question backed by verified knowledge is answered"], ["§R NEGATIVE (tenant)"]), ev("a3", ["RC-1 POSITIVE"], ["RC-3 NEGATIVE (both trees)"])], DD, "PASS—CODE", { findings: ["R-03", "R-04", "R-07", "R-10", "R-11"] }),
  g(19, "A1", "Finance, office income, accountants and subscription continuity", [ev("a1", ["T02 POSITIVE", "T63 POSITIVE (RED AT BASE)"], ["T01 NEGATIVE (the finding; RED AT BASE)"])], DDP, "OWNER-HELD", { findings: ["R2A-02", "R2A-08", "R2A-13", "R2A-14", "R2A-15"], ownerAction: "Owner applies m1378 (cap counter), m1380 (CDA), m1381 (agent fee), m1382 (distributions), m1383 (transaction commissions).", blocked: "The code refuses a figure nobody recorded; the database cannot yet refuse a direct write." }),
  g(20, "J", "OS-wide arbiter autonomy, manager ownership and self-healing", [ev("j", ["NC5 · two workers place the SAME outbound call at once"], ["NC3 · role revocation of the APPROVER"]), ev("test:os-coverage-ledger", ["G14 LIVE (the rows that showed them)"], ["G14 K LIVE NEGATIVE"]), ev("test:manager-ownership-matrix", ["ADVERSE · replay: the reconciled letter is never processed again"], ["ADVERSE · model bypass: a FIRST call carrying the model's own"])], DDP, "PARTIAL", { note: "All three guards are GREEN on the integrated tree (2026-12-08): test:os-coverage-ledger 173/0 with the rendered docs/architecture/OS-ARBITRATION-COVERAGE.md and os-arbitration-gap-groups.json regenerated and equal to the code, no registered executable path with an UNFROZEN gap (112 gapped rows, 59 frozen); test:manager-ownership-matrix 123/0, both ADVERSE checks (a model-supplied confirm:true on a FIRST call changes nothing; another session cannot release this session's hold) passing. PARTIAL, not PASS: the ledger's own count is 3,137 rows, 3,015 working, 59 MISSING (each frozen and named in the rendered ledger, none unfrozen) and 63 OWNER-HELD, so OS-wide autonomy coverage is not complete." }),
  g(21, "V", "Build capacity, no duplicated engines, deployment economics", [ev("v", ["G159-21 · FORCED RESTART"], ["G159-21 · UNKNOWN: the consent store cannot answer"])], DD, "PASS—CODE"),
  g(22, "N", "Integrated quality assurance and an independently adversarial review", [ev("canaries", ["J20 POSITIVE"], ["J22 NEGATIVE"])], DD, "FAIL", { findings: ["R2E-04", "R2A-06"], note: "Open P1 findings remain (R2E-04, R2A-06 residual; R2D-06 closed in code 2026-12-08) and two blind assertions are repaired only if the mutation re-runs below turn red. A gate with an OPEN P0/P1 is FAIL." }),
]

export const RELEASE: Row[] = [
  row("G159-R1", "N", "Exact-commit CODE GREEN (full-chain GUARD_EXIT=0, build and CI on the named SHA)", [], [], "PENDING", { note: "PENDING — integrator fills after the chain and CI", blocked: "A previous head's green is not transferable." }),
  row("G159-R2", "B", "SECURITY READBACK GREEN: live policies read back and two-tenant negative checks pass", [ev("b", ["no packet claims APPLIED LIVE anywhere in its text"], ["POSITIVE CONTROL: the admission predicate refuses a staged file with no header"])], ["live-read"], "FAIL", { note: "NOT MET. Any signed-in user can change their own platform role, tenant or office (public.users, m1373) and an agent can change their own split and fees (public.agents, m1374). Proven by a LIVE READ of the catalog on 2026-12-07 and read again on 2026-12-08T00:20Z (the own-row update policies and the authenticated column grants are still there), no write made; no code change can close it — only the owner's packets can. More holes: vendors (m1376) and the showings and open-house family (m1377).", ownerAction: "Owner applies m1373, m1374, m1375, m1376, m1377 and the packets in " + SQL_B + "; the integrator reads each back." }),
  row("G159-R3", "L", "LEGAL/LICENSING READY: counsel signs the exact versioned documents; licences and rights approved", [], [], "OWNER-HELD", { note: "NOT MET. Nothing is counsel-approved (lane L).", ownerAction: "Qualified counsel reviews docs/legal/drafts/v2026-12-04 and the owner approves them; provider resale rights confirmed.", blocked: "Platform documents carry a NOT IN FORCE banner and bind no one; sign-up stays held in production." }),
  row("G159-R4", "N", "PREVIEW LIVE VERIFIED: an owner-authorised isolated preview and safe end-to-end test", [], [], "NOT RUN", { note: "NOT AUTHORIZED. No preview was authorised or run.", ownerAction: "Owner authorises an isolated exact-commit preview and a safe E2E run." }),
  row("G159-R5", "N", "PUBLIC RELEASE AUTHORIZED: an explicit informed owner go-live", [], [], "OWNER-HELD", { note: "NOT AUTHORIZED. The other four gates are not met.", ownerAction: "Explicit owner go-live authorisation after R1-R4 are MET.", blocked: "Nothing is merged to main, no subscription is exposed and no platform marketing launches." }),
]

export const ALL_ROWS: Row[] = [...ORIGINAL, ...CANARIES, ...GATES, ...RELEASE]

// ───────────────────────────────────────────── FINDINGS FROM THE INDEPENDENT REVIEW ─────────────────────────────────────────────
const f = (id: string, sev: string, gates: string[], disposition: Finding["disposition"], note: string, extra: { proof?: Ev; packet?: string } = {}): Finding => ({ id, sev, gates, disposition, note, ...extra })

export const FINDINGS: Finding[] = [
  f("R-01", "P0", ["G159-01", "G159-02"], "OWNER-HELD", "users: any signed-in user can rewrite their own platform role, tenant or office (live read 2026-12-07).", { packet: "m1373" }),
  f("R-02", "P0", ["G159-01", "G159-19"], "OWNER-HELD", "agents: an agent can rewrite their own split and fees (live read 2026-12-07).", { packet: "m1374" }),
  f("R-03", "P1", ["G159-18"], "FIXED-IN-CODE", "voice dial: a verified agent line and a signed per-call token.", { proof: ev("e1", ["R-07 POSITIVE the brokerage's own line"], ["R-07 NEGATIVE no signing key configured"]) }),
  f("R-05", "P1", ["G159-01"], "OWNER-HELD", "contacts reach at the database.", { packet: "m1375" }),
  f("R-06", "P1", ["G159-04"], "FIXED-IN-CODE", "enrichment drain bought twice; rounds 1-3 drive the real drain.", { proof: ev("t", ["T20 POSITIVE — a new lead is queued"], ["T20-A NEGATIVE [pending]"]) }),
  f("R-10", "P1", ["G159-18"], "FIXED-IN-CODE", "voice recording route: an unattributed main-line call reached any office broker.", { proof: ev("a3", ["RC-4"], ["RC-5", "RC-6"]) }),
  f("R-12", "P1", ["G159-18"], "FIXED-IN-CODE", "weekly audio link re-run reused the same object.", { proof: ev("a0b", ["A0B-21l POS"], ["A0B-21k NEG (REPLACED — R-12)"]) }),
  f("R2A-01", "P0", ["G159-05", "G159-19"], "FIXED-IN-CODE", "approved-CDA send to title: caller-chosen recipient, raw HTML, caller subject.", { proof: ev("a2", ["§R · R2A-01 / R2A-13 / R2A-15"], ["§R · R2A-01 / R2A-13 / R2A-15"]) }),
  f("R2A-02", "P1", ["G159-19"], "OWNER-HELD", "agent cap counter written by the agent.", { packet: "m1378" }),
  f("R2A-06", "P1", ["G159-05", "G159-02"], "OPEN", "the compliance officer may open a deal through submitOfferToCompliance; left on the review basis pending an owner ruling."),
  f("R2B-01", "P1", ["G159-02"], "FIXED-IN-CODE", "reach applicator over contact fields.", { proof: ev("a0", ["§8 U7 DENIED (R2B-01, DRIVEN)"], ["§8 U7 DENIED (R2B-01, DRIVEN)"]) }),
  f("R2B-02", "P1", ["G159-02", "G159-14"], "FIXED-IN-CODE", "a compliance officer could write outside the one compliance write, including clearing a stop flag.", { proof: ev("a0", ["§9 · R2B-02"], ["§9 · R2B-02"]) }),
  f("R2B-06", "P1", ["G159-20"], "FIXED-IN-CODE", "lane T rounds.", { proof: ev("t", ["R2B-06"], ["R2B-06"]) }),
  f("R2C-18", "P1", ["G159-02"], "CLOSED", "a text never acts as a platform account (closed by b23312fb6).", { proof: ev("test:text-command-door", ["a text never acts as a platform account"], ["POSITIVE CONTROL"]) }),
  f("R2D-06", "P1", ["G159-14"], "FIXED-IN-CODE", "housing ads: new rows refuse ZIPs; a legacy CTV draft still carrying ZIPs is now refused at the broadcast gate every TV launch door runs (Meta and Google re-validate at launch).", { proof: ev("f5", ["ADS-6 POSITIVE CONTROL"], ["a LEGACY CTV draft still carrying ZIPs is refused at the broadcast gate"]) }),
  f("R2E-01", "P0", ["G159-01"], "OWNER-HELD", "vendors: tenant update has no role check and the access columns are grantable.", { packet: "m1376" }),
  f("R2E-02", "P1", ["G159-01"], "OWNER-HELD", "showings and open-house family: a row can be set to no tenant.", { packet: "m1377" }),
  f("R2E-04", "P1", ["G159-02", "G159-03", "G159-22"], "OPEN", "every agent reads every listing's private terms; a TC reads tenant-wide. Packet m1388 drafted (NOT APPLIED): Part A is safe to run first; Part B waits for 55 session-client sites in 30 files to move (the census in the packets document). Not OWNER-HELD: the code half is not built."),
  f("R2E-13", "P2", ["G159-13"], "FIXED-IN-CODE", "aiSendShowingConfirmation records sent with no dispatch — fixed by 159X2 (X2-06): the ONE dispatcher is called and 'sent' is written only on a provider message id; otherwise 'failed' with the reason and the showing is not confirmed.", { proof: ev("x2", ["X2-06d POSITIVE"], ["X2-06c NEGATIVE"]) }),
]

// ───────────────────────────────────────────── PACKET INDEX (read from the SQL packets document) ─────────────────────────────────────────────
export const PACKET_NUMBERS: string[] = ["m1347", "m1348", "m1349", "m1350", "m1351", "m1353", "m1354", "m1355", "m1360", "m1361", "m1365", "m1369", "m1370", "m1371", "m1372", "m1373", "m1374", "m1375", "m1376", "m1377", "m1378", "m1379", "m1380", "m1381", "m1382", "m1383", "m1384", "m1385", "m1386", "m1387", "m1388", "m1398", "m1399", "m1400", "m1401", "m1402", "m1403", "m1404", "m1405", "m1406", "m1407", "m1408", "m1414", "m1415"]
