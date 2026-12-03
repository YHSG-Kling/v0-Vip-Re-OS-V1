/**
 * lib/lead-intelligence/personal-site-link.ts — a PERSONAL LINK TO THE TENANT'S OWN SITE (wave 157, lane 157I).
 *
 * Owner rulings 1–2: deterministic identity from an explicit "form / login / email-link / QR". The email / SMS link and the
 * portal hand-off use THE SAME sealed, expiring, single-recipient grant as the personal QR (lib/marketing/tracked-qr.ts
 * mintQrPersonalGrant / openQrPersonalGrant, scope SITE_LINK_GRANT_SCOPE): one token format, one verifier, and the one
 * first-party resolver (lib/lead-intelligence/visitor-identity-resolver.ts, credential `personal_grant`) on the way back in.
 *
 * withPersonalSiteGrant IS THE ONE HELPER an outbound email / SMS builder calls to put a personal link to the tenant's site in a
 * Contact's own message (and the portal hand-off action calls it too). It refuses — returns the reason, never a link — when:
 *   · the destination is not a site THIS tenant registered (an active verified custom domain or its declared website): a
 *     person's token never goes to someone else's site;
 *   · the Contact is not this tenant's, or asked not to be recognized on the website (opt_out_channels website_tracking / all).
 * What the link proves is the MAILBOX, not the person, so the way back in is forwarding-safe (app/api/track/identify): a
 * browser already linked to a different Contact is never overwritten, and a grant already bound on another browser binds no
 * second one (the binding is one ledger claim per grant) — ambiguity links nobody. The link itself reveals nothing: the token
 * is sealed and names no one, and nothing about the Contact is shown on the strength of a link.
 *
 * THE NOTICE is the tenant's own privacy notice. Its wording is counsel's and is NOT written here — PERSONAL_SITE_LINK_NOTICE
 * says so and stays visibly pending until counsel supplies it.
 *
 * Not server-only: driven with an injected client and sealer by scripts/wave157-i-guard.ts.
 */

type Db = { from: (table: string) => any }
// ONE spelling of the personal-grant sealer (CLAUDE.md §6, lane 157X3): the shape this file retyped is the resolver's, which
// opens the grant this file seals. A type-only import — erased, no module edge.
type Sealer = import("./visitor-identity-resolver").PersonalGrantSealer

/** The query parameter the tenant's snippet reads (and removes from the address bar) on the landing page. */
export const SITE_LINK_GRANT_PARAM = "vipg"

/** The notice status a surface shows beside a personal link. Wording is counsel's; none is invented here. */
export const PERSONAL_SITE_LINK_NOTICE = "PENDING COUNSEL — the tenant's privacy notice must disclose that personal links recognize the recipient on the tenant's own website" as const

export type PersonalSiteLinkResult =
  | { ok: true; url: string; expiresAt: string }
  | { ok: false; reason: "not_tenant_site" | "contact_not_in_tenant" | "contact_opted_out" | "read_refused" | "grant_not_sealed" | "bad_url" }

async function defaultSealer(): Promise<Sealer> {
  const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
  return { seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }
}

/**
 * Put a personal grant for ONE Contact on a link to THIS tenant's own site. Tenant = the caller's proven tenant (a session seat
 * or the sending job's tenant), never a request body.
 */
export async function withPersonalSiteGrant(
  db: Db,
  input: { brokerageId: string; contactId: string; url: string; nowMs?: number },
  deps: { sealer?: Sealer } = {},
): Promise<PersonalSiteLinkResult> {
  let target: URL
  try { target = new URL(input.url) } catch { return { ok: false, reason: "bad_url" } }
  if (target.protocol !== "https:") return { ok: false, reason: "bad_url" }
  const { pageHostRegisteredForTenant } = await import("@/lib/lead-intelligence/visitor-site-binding")
  if (!(await pageHostRegisteredForTenant(db, input.brokerageId, target.href))) return { ok: false, reason: "not_tenant_site" }

  const { data: contact, error } = await db.from("contacts").select("id, opt_out_channels").eq("id", input.contactId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (error) return { ok: false, reason: "read_refused" }
  if (!contact) return { ok: false, reason: "contact_not_in_tenant" }
  const channels = Array.isArray((contact as { opt_out_channels?: unknown }).opt_out_channels) ? ((contact as { opt_out_channels: unknown[] }).opt_out_channels).map(String) : []
  if (channels.includes("website_tracking") || channels.includes("all")) return { ok: false, reason: "contact_opted_out" }

  const { mintQrPersonalGrant, SITE_LINK_GRANT_SCOPE } = await import("@/lib/marketing/tracked-qr")
  const sealer = deps.sealer ?? await defaultSealer()
  const minted = mintQrPersonalGrant(sealer, { qrCodeId: SITE_LINK_GRANT_SCOPE, brokerageId: input.brokerageId, subject: { kind: "contact", id: input.contactId }, nowMs: input.nowMs })
  if (!minted.ok) return { ok: false, reason: "grant_not_sealed" }
  target.searchParams.set(SITE_LINK_GRANT_PARAM, minted.grant)
  return { ok: true, url: target.toString(), expiresAt: minted.expiresAt }
}

/**
 * ONE BROWSER PER GRANT — the forwarding-safety claim. A personal link binds the FIRST browser that presents it and no other: the
 * binding is its own consequential act with its own receipt and a once-only key (a one-way digest of the grant — the token itself
 * is never stored). A second browser (a forwarded email, a second device) replays the claim and gets `bound: false`: the holder
 * is ambiguous, so nobody is linked. A ledger that cannot record refuses too (fail closed). Called by app/api/track/identify
 * BEFORE it stamps the session; a stamp that then fails leaves the grant spent and nobody linked (never a guess).
 */
export async function claimPersonalGrantBinding(input: { brokerageId: string; visitorId: string; grant: string }): Promise<{ bound: true } | { bound: false; why: "already_bound_elsewhere" | "ledger_refused" }> {
  const { createHash } = await import("node:crypto")
  const digest = createHash("sha256").update(input.grant).digest("hex").slice(0, 40)
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  type Bind = { bound: true } | { bound: false; why: "already_bound_elsewhere" | "ledger_refused" }
  return withActionLedger<Bind>({
    brokerageId: input.brokerageId, action: "marketing.personal_site_link.bind", actor: { type: "system", userId: null },
    subject: { type: "website_visitor", id: input.visitorId }, riskClass: "LOW_RISK_WRITE", reasonCode: "CONVERSATION_RESPONSE",
    channel: "web", systemSource: "website_pixel", idempotencyKey: `visitor_site_grant:${digest}`, detail: { grant_digest: digest },
  }, async (): Promise<Bind> => ({ bound: true }), {
    settle: (r) => r.bound ? { status: "executed", outcome: "bound" } : { status: "failed", outcome: r.why },
    replay: (claim) => ({ bound: false, why: claim.kind === "refused" ? "ledger_refused" : "already_bound_elsewhere" }),
  })
}
