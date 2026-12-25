"use client"

import { Fragment, useEffect, useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ExternalLink, Copy, Check, Globe, RefreshCw, Trash2, Plus } from "lucide-react"
import {
  getMyPublicSiteLinks, createPresenceWebsiteAction, requestPresenceNumberAction,
  type PublicSiteLinks, type WebsiteTelephoneView,
} from "@/app/actions/settings/public-site-links"
import {
  getCustomDomainsPanel,
  addCustomDomainAction,
  checkCustomDomainStatusAction,
  removeCustomDomainAction,
  requestPresenceDomainAction,
  checkPresenceDomainProofAction,
  type CustomDomainsPanel,
  type CustomDomainView,
  type PresenceDomainProofView,
} from "@/app/actions/custom-domains"
import { setTelephoneSpendCapAction } from "@/app/actions/phone-provisioning"
import type { PresenceBoard, PresenceLine, PresenceOwnerKind, PresenceState } from "@/lib/kernel/tenant-creation"
import { StatusChip } from "@/app/components/shared/StatusChip"

// "Your live website" — surfaces the zero-hosting public sites the OS already
// serves (brokerage /site, team /team, agent /p) right where the tenant edits
// the brand that feeds them. No hosting, no domains — the platform serves it.
// Round 24: + white-label CUSTOM DOMAINS — point www.theirbrokerage.com at the
// /site storefront, with live status, the exact DNS records to set, and a
// check-now poll. Wave 141G: the tenant picks THEIR DNS provider (GoDaddy /
// Cloudflare / Namecheap / Squarespace Domains / other) and gets that console's
// steps, cautions and record names; every connect and check carries an
// IMMEDIATE DNS probe verdict; errors are tenant-safe sentences (never a
// provider name, env key or raw API message); the platform never sells,
// registers or hosts a domain — the tenant connects one they own, and the
// platform URL stays live whether or not they ever do.

const STATUS_CHIP: Record<string, { label: string; cls: string }> = {
  pending_dns: { label: "Pending DNS", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  verifying:   { label: "Verifying",   cls: "bg-blue-50 text-blue-700 border-blue-200" },
  active:      { label: "Live",        cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  error:       { label: "Needs attention", cls: "bg-red-50 text-red-700 border-red-200" },
}

// `StatusChip` — same-body census, round 4 (2026-09-09, lane FC): DELETED,
// byte-identical to app/components/shared/StatusChip.tsx (imported above).
// This file's own STATUS_CHIP map stays local — only the component moved.

export function YourWebsiteCard() {
  const [links, setLinks] = useState<PublicSiteLinks | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [panel, setPanel] = useState<CustomDomainsPanel | null>(null)
  const [domainInput, setDomainInput] = useState("")
  const [busy, setBusy] = useState<string | null>(null) // "add" | domain id
  const [domainError, setDomainError] = useState<string | null>(null)
  // The DNS provider the tenant uses, per domain row — a presentation choice (the
  // values are identical everywhere); the options come from the row's own guides.
  const [providerByDomain, setProviderByDomain] = useState<Record<string, string>>({})

  useEffect(() => {
    getMyPublicSiteLinks().then((r) => { if (r.ok) setLinks(r.links) }).catch(() => {})
    getCustomDomainsPanel().then((r) => { if (r.ok) setPanel(r.panel) }).catch(() => {})
  }, [])

  const entries = [
    links?.brokerageSite && { label: "Brokerage website", ...links.brokerageSite },
    links?.teamSite && { label: "Team website", ...links.teamSite },
    links?.agentProfile && { label: "Agent profile", ...links.agentProfile },
  ].filter(Boolean) as Array<{ label: string; url: string; name: string }>

  if (entries.length === 0 && !panel) return null

  function copy(url: string) {
    navigator.clipboard.writeText(url)
    setCopied(url)
    setTimeout(() => setCopied(null), 2000)
  }

  function patchDomain(next: CustomDomainView) {
    setPanel((p) => p && {
      ...p,
      domains: p.domains.some((d) => d.id === next.id)
        ? p.domains.map((d) => (d.id === next.id ? next : d))
        : [...p.domains, next],
    })
  }

  async function onAdd() {
    if (!domainInput.trim() || busy) return
    setBusy("add"); setDomainError(null)
    try {
      const r = await addCustomDomainAction(domainInput)
      if (r.ok) { patchDomain(r.domain); setDomainInput("") }
      else setDomainError(r.error)
    } catch { setDomainError("Something went wrong — try again") }
    setBusy(null)
  }

  async function onCheck(id: string) {
    if (busy) return
    setBusy(id); setDomainError(null)
    try {
      const r = await checkCustomDomainStatusAction(id)
      if (r.ok) patchDomain(r.domain)
      else setDomainError(r.error)
    } catch { setDomainError("Something went wrong — try again") }
    setBusy(null)
  }

  async function onRemove(id: string) {
    if (busy) return
    setBusy(id); setDomainError(null)
    try {
      const r = await removeCustomDomainAction(id)
      if (r.ok) setPanel((p) => p && { ...p, domains: p.domains.filter((d) => d.id !== id) })
      else setDomainError(r.error)
    } catch { setDomainError("Something went wrong — try again") }
    setBusy(null)
  }

  const showCustomDomains = !!panel && !!links?.brokerageSite

  return (
    <div className="rounded-lg border bg-white p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Globe className="h-4 w-4 text-indigo-600" />
        <h2 className="text-sm font-semibold text-gray-900">Your live website</h2>
      </div>
      <p className="text-sm text-gray-600">
        Already live — served by the platform, no hosting or domain setup. The brand color and logo you save
        below are what it shows.
      </p>
      <ul className="space-y-2">
        {entries.map((e) => (
          <li key={e.url} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <span className="text-gray-500 w-full shrink-0 text-xs sm:w-36">{e.label}</span>
            <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline break-all min-w-0 flex items-center gap-1">
              {e.url.replace(/^https?:\/\//, "")}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <button onClick={() => copy(e.url)} className="text-gray-500 hover:text-gray-700" aria-label={`Copy ${e.label} link`}>
              {copied === e.url ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </li>
        ))}
      </ul>

      {/* ── Custom domain (optional — a domain the tenant owns) ────────────── */}
      {showCustomDomains && (
        <div className="border-t pt-3 space-y-3">
          <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-wide">Use your own domain (optional)</h3>

          {!panel.tierAllowed ? (
            <p className="text-xs text-gray-600">
              Connecting your own domain (www.yourbrokerage.com) isn&apos;t available on {panel.tierLabel} plan.
              Your site stays live on the platform URL above on every plan.
            </p>
          ) : (
            <>
              <p className="text-xs text-gray-600">
                Your website is already live at the platform address above. If you own a domain
                (bought at GoDaddy, Cloudflare, Namecheap, Squarespace Domains or any DNS provider),
                point it here — add the apex (yourbrokerage.com) and www if you want both to work,
                {` up to ${panel.cap} ${panel.cap === 1 ? "domain" : "domains"}. `}We don&apos;t sell or register domains; the domain stays
                yours.
              </p>

              {/* The server's note speaks of "the DNS records below" — true only once a domain row (and its records) exists.
                  With no domain yet it said that over an empty form (wave 159, lane R4), so the card says what will happen.
                  Warnings and helper lines are text-sm, the DNS steps and record table text-xs (wave 159 round QZ, lane TD): at 11px
                  the one line that says the domain will not route yet was the smallest text on the page. */}
              {!panel.routingAvailable && panel.routingNote && panel.domains.length > 0 && (
                <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                  {panel.routingNote}
                </p>
              )}
              {!panel.routingAvailable && panel.routingNoteBeforeDomain && panel.domains.length === 0 && (
                <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                  {panel.routingNoteBeforeDomain}
                </p>
              )}

              {panel.domains.map((d) => {
                const providerKey = providerByDomain[d.id] ?? d.providerGuides[0]?.provider ?? "other"
                const guide = d.providerGuides.find((g) => g.provider === providerKey) ?? d.providerGuides[0] ?? null
                const records = [
                  ...(guide ? guide.records : d.dnsRecords),
                  ...d.challenges.map((c) => ({ type: c.type.toUpperCase(), name: c.domain, value: c.value })),
                ]
                return (
                  <div key={d.id} className="rounded border border-gray-200 p-2.5 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-900 truncate">{d.domain}</span>
                      <StatusChip status={d.status} map={STATUS_CHIP} />
                      {panel.canManage && (
                        <span className="ml-auto flex items-center gap-2">
                          <button
                            onClick={() => onCheck(d.id)}
                            disabled={busy !== null}
                            className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${busy === d.id ? "animate-spin" : ""}`} />
                            Check now
                          </button>
                          <button
                            onClick={() => onRemove(d.id)}
                            disabled={busy !== null}
                            className="text-gray-500 hover:text-red-600 disabled:opacity-50"
                            aria-label={`Remove ${d.domain}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      )}
                    </div>

                    {/* The one tenant-safe sentence for this row's state. */}
                    {d.status !== "active" && (
                      <p className={`text-sm ${d.status === "error" ? "text-red-700" : "text-gray-600"}`}>{d.tenantMessage}</p>
                    )}

                    {/* IMMEDIATE DNS feedback from the last connect / check. */}
                    {d.dns && d.status !== "active" && (
                      <p className={`text-sm ${d.dns.matches ? "text-emerald-700" : d.dns.checked ? "text-amber-700" : "text-gray-500"}`}>
                        {d.dns.matches ? "DNS record found — " : d.dns.checked ? "DNS not ready — " : "DNS not checked — "}
                        {d.dns.reason}
                      </p>
                    )}

                    {d.addedBy && (
                      <p className="text-sm text-gray-500">
                        Added by {d.addedByName ?? "a team member"}
                        {d.createdAt ? ` · ${new Date(d.createdAt).toLocaleDateString()}` : ""}
                      </p>
                    )}

                    {d.status !== "active" && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <label htmlFor={`dns-provider-${d.id}`} className="text-xs text-gray-600">Where is your domain&apos;s DNS?</label>
                          <select
                            id={`dns-provider-${d.id}`}
                            value={providerKey}
                            onChange={(e) => setProviderByDomain((m) => ({ ...m, [d.id]: e.target.value }))}
                            className="rounded border border-gray-300 px-1.5 py-1 text-xs text-gray-900"
                          >
                            {d.providerGuides.map((g) => (
                              <option key={g.provider} value={g.provider}>{g.label}</option>
                            ))}
                          </select>
                        </div>

                        {guide && (
                          <>
                            <p className="text-xs text-gray-600">{guide.consolePath}</p>
                            <ol className="list-decimal pl-4 space-y-0.5 text-xs text-gray-700">
                              {guide.steps.map((s, i) => <li key={i}>{s}</li>)}
                            </ol>
                          </>
                        )}

                        <div className="overflow-x-auto"><table className="w-full text-xs text-left">
                          <thead>
                            <tr className="text-gray-500">
                              <th className="font-medium pr-2">Type</th>
                              <th className="font-medium pr-2">Name / Host</th>
                              <th className="font-medium">Value</th>
                            </tr>
                          </thead>
                          <tbody className="font-mono text-gray-800">
                            {records.map((r, i) => (
                              <tr key={i}>
                                <td className="pr-2 py-0.5">{r.type}</td>
                                <td className="pr-2 py-0.5 break-all">{r.name}</td>
                                <td className="py-0.5 break-all">
                                  {r.value}{" "}
                                  <button onClick={() => copy(r.value)} className="text-gray-500 hover:text-gray-700 align-middle" aria-label={`Copy ${r.type} value`}>
                                    {copied === r.value ? <Check className="h-3 w-3 inline text-emerald-600" /> : <Copy className="h-3 w-3 inline" />}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table></div>

                        {guide && guide.cautions.length > 0 && (
                          <ul className="list-disc pl-4 space-y-0.5 text-xs text-amber-800">
                            {guide.cautions.map((c, i) => <li key={i}>{c}</li>)}
                          </ul>
                        )}
                        <p className="text-sm text-gray-500">
                          Save the record, then click Check now. DNS changes usually show within minutes; the
                          secure certificate is issued automatically once the domain verifies.
                        </p>
                      </div>
                    )}

                    {d.status === "active" && (
                      <p className="text-sm text-emerald-700">
                        {d.tenantMessage}{d.verifiedAt ? ` Verified ${new Date(d.verifiedAt).toLocaleDateString()}.` : ""}
                      </p>
                    )}
                  </div>
                )
              })}

              {panel.canManage && panel.domains.length < panel.cap && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    value={domainInput}
                    aria-label="Your domain"
                    onChange={(e) => setDomainInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") onAdd() }}
                    placeholder="www.yourbrokerage.com"
                    className="w-full min-w-0 flex-1 rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <button
                    onClick={onAdd}
                    disabled={busy !== null || !domainInput.trim()}
                    className="inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:border disabled:border-gray-300 disabled:bg-gray-100 disabled:text-gray-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {busy === "add" ? "Connecting…" : "Connect domain"}
                  </button>
                </div>
              )}
              {/* Why the button waits, in words (wave 159 round QZ, lane SD): the disabled button was pale white-on-lavender with no
                  reason given; it now reads as an outlined, legible control with this line under it. */}
              {panel.canManage && panel.domains.length < panel.cap && !domainInput.trim() && busy === null && (
                <p className="text-sm text-gray-600">Enter a domain to connect.</p>
              )}

              {panel.canManage && panel.domains.length === 0 && (
                <p className="text-sm text-gray-500">No custom domain connected yet — your website is live on the platform address either way.</p>
              )}

              {!panel.canManage && (
                <p className="text-sm text-gray-500">Only brokerage admins can add or remove domains.</p>
              )}

              {domainError && <p className="text-sm text-red-700">{domainError}</p>}
            </>
          )}
        </div>
      )}
    </div>
  )
}


// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WEBSITE AND TELEPHONE — THE BOARD (wave 159 round QZ, lane QC2 — gate QZ08). Rendered by Settings → Website and telephone
// (app/settings/phone/page.tsx) from getWebsiteTelephoneBoardAction. Every line, state, next step, step owner, cost and allowed
// action comes from the server (lib/kernel/tenant-creation.ts buildPresenceBoard); this screen decides nothing. Words only — no
// id, key or state name is printed.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

// The ORDER of the groups only — each heading's WORDS come from the server (board.ownerLabels, the kernel's PRESENCE_OWNER_LABELS).
const PRESENCE_GROUP_ORDER: readonly PresenceOwnerKind[] = ["tenant", "location", "team", "agent"]
const CHANNEL_LABEL: Record<PresenceLine["channel"], string> = { website: "Website", telephone: "Telephone", domain: "Domain" }
// What the hero's counts count, per channel. A telephone LINE, not a number: one line may answer on two numbers.
const CHANNEL_COUNT_NOUN: Record<PresenceLine["channel"], string> = { website: "Websites", telephone: "Telephone lines", domain: "Domains" }
// Tone only — the WORDS for each state come from the server (board.stateLabels, the kernel's PRESENCE_STATE_LABELS).
const STATE_TONE: Record<PresenceState, string> = {
  live: "bg-vip-success/10 text-vip-success ring-vip-success/30",
  pending: "bg-vip-blue/10 text-vip-marine ring-vip-blue/30",
  held: "bg-vip-caution/10 text-vip-ink ring-vip-caution/40",
  not_set_up: "bg-vip-porcelain text-vip-ink ring-vip-sand",
}
const TEXTING_TONE = { good: "bg-vip-success/10 text-vip-success", waiting: "bg-vip-blue/10 text-vip-marine", action: "bg-vip-caution/10 text-vip-ink", stopped: "bg-vip-caution/15 text-vip-ink" }

/** A line whose next step is to BUY its number (the kernel's "buy_number", for the finance seat): the link opens Phone & ISA Voice
 *  told whose number it is (wave 159 round QZ, lane VB). */
const isBuyLine = (l: PresenceLine) => l.actions.includes("buy_number") && !!l.nextHref

/** The brokerage's own Telephone line while it is not answering: the ONE step the hero's "Pick your main number" names. */
const isMainNumberLine = (l: PresenceLine) => l.owner === "tenant" && l.channel === "telephone" && l.state !== "live" && !!l.nextHref

/** The words on a line's next-step button, by where it goes — never a bare "Open". One destination, one name (wave 159 round QZ,
 *  lane WE): the Brokerage card's telephone link read "Go to phone settings" under the hero's "Pick your main number" — the same
 *  step, two names. For the seat that may buy it (`canBuy`, the board's canSetCap — the purchase door's gate) it now carries the
 *  hero's name; anyone else is not told to pick what the door would refuse them, and keeps the destination's name. */
function nextStepLinkLabel(href: string, line?: PresenceLine, canBuy = false): string {
  if (line && isBuyLine(line)) return "Add a number"
  if (line && canBuy && isMainNumberLine(line)) return "Pick your main number"
  if (href.startsWith("/dashboard/admin/phone-settings")) return "Go to phone settings"
  // A domain line's step is to connect one (lane WG): "Go to branding settings" named the page, not what is done there.
  if (href.startsWith("/settings/branding")) return line?.channel === "domain" ? "Connect a domain" : "Go to branding settings"
  if (href.startsWith("/dashboard/settings/offices")) return "Go to offices"
  return "Go there"
}

/** A domain of its own is optional (every such line says so) — it is counted and labeled apart from the required gaps. */
const isOptionalGap = (l: PresenceLine) => l.channel === "domain" && l.state === "not_set_up"

/** PURE — the REQUIRED gaps of an office, team or agent row, in the board's order (website, telephone, domain): every line that is not
 *  live, is not an optional domain, and has something to do. The first is the row's "Next step" (wave 159 round QZ, lane TF); each
 *  further one is said under its channel's name (lane WA: a team row read "Telephone: Not set up" with no telephone step in sight,
 *  because the website came first). The optional domain and every line in full stay under the row's Details. */
function presenceRowSteps(lines: readonly PresenceLine[]): PresenceLine[] {
  return lines.filter((l) => l.state !== "live" && !isOptionalGap(l) && (!!l.nextStep || l.actions.length > 0 || !!l.nextHref))
}
// TOMBSTONE (lane WG): presenceRowStep (the first of presenceRowSteps, fed to the old one-step sharedRowStep). Its one caller now
// reads the whole list — SURVIVORS: presenceRowSteps above (a row's first own step is its "Next step") and sharedChannelSteps below.

/** An office, team or agent row's step link: the SECONDARY style (wave 159 round QZ, lane WA). Nine dark "Add a number" buttons
 *  competed with the page's one primary action, the gold "Pick your main number". The border is ink at 60% — vip-sand on white is
 *  too faint to read as a control. Lane WE: the Brokerage card's own line links, the texting step and "Save cap" take this style
 *  too — the review counted four filled buttons competing, so the hero's gold button is the ONE primary on the page. */
const ROW_LINK = "inline-flex min-h-9 items-center rounded-md border border-vip-ink/60 bg-white px-3 text-xs font-medium text-vip-midnight hover:border-vip-blue hover:text-vip-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue"

/** The same step before the main number answers (wave 159 round QZ, lane WI): a quiet text link, in sight and pressable, so a dozen
 *  optional "Add a number" controls do not compete with the one required step above them. */
const QUIET_LINK = "inline-flex min-h-9 items-center text-sm font-medium text-vip-blue underline underline-offset-2 hover:text-vip-midnight focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue"

/** A roster of this many rows or more is folded to one line, its rows one press away (lane WI): seven agent rows that differ only
 *  by name made the page a long scroll. Shorter lists stay open. */
const ROSTER_FOLD_AT = 6

/** PURE — a folded roster's one line, counted from the board's own lines. */
function rosterSummary(title: string, rows: ReadonlyArray<{ lines: readonly PresenceLine[] }>): string {
  const n = rows.length
  const at = (channel: PresenceLine["channel"], state: PresenceState) => rows.filter((r) => r.lines.some((l) => l.channel === channel && l.state === state)).length
  const sites = at("website", "live"), own = at("telephone", "live"), asked = at("telephone", "pending"), held = at("telephone", "held")
  return [
    `${n} ${title.toLowerCase()}`,
    sites === n ? "websites live" : sites === 0 ? "no website live yet" : `${sites} of ${n} websites live`,
    own === 0 ? "none has its own number" : own === n ? "each has its own number" : `${own} of ${n} with their own number`,
    ...(asked ? [`${asked} ${asked === 1 ? "number" : "numbers"} requested`] : []),
    ...(held ? [`${held} ${held === 1 ? "number" : "numbers"} on hold`] : []),
  ].join(" · ")
}

/** PURE — what happens until an OPTIONAL office, team or agent step is done. The telephone words are the sender ladder's own order
 *  (lib/voice/twilio-tenancy.ts pickTelephoneLine: the person's line → their team's → their office's → the brokerage main line);
 *  with the main number not answering yet, the last rung is said to be still missing. */
function optionalUntil(owner: PresenceOwnerKind, channel: PresenceLine["channel"], mainPending: boolean): string {
  if (channel === "website") return owner === "location" ? "Until then the office has no page of its own." : owner === "team" ? "Until then there is no team page." : "Until then there is no profile page."
  if (channel !== "telephone") return ""
  const main = mainPending ? "the main number (still to be picked)" : "the main number"
  if (owner === "location") return `Until then its people use ${main}, unless they or their team have one.`
  if (owner === "team") return `Until then its members use their own number, their office's or ${main}.`
  return `Until then each agent uses their team's number, their office's or ${main}.`
}

/** The words before a line's next step. Only the brokerage's own website and number are required: an office, team or agent has a
 *  fallback for both (optionalUntil above), and a domain is optional for everyone (lane WI: "Next step" read as required). */
// A step the kernel already words "Optional: …" (a domain) takes no second lead; its words are printed as the kernel wrote them.
const stepWords = (l: PresenceLine) => l.nextStep ?? l.status
const stepLead = (l: PresenceLine) => (/^Optional:/.test(stepWords(l)) ? "" : l.owner !== "tenant" || l.channel === "domain" ? "Optional:" : "Next step:")

/** A card's edge on this board: the sibling settings pages' Card edge (app/components/ui/card.tsx — the theme border, shadow-sm), at
 *  the board's own corner (lane WG: the vip-sand rule on white was the faint border the review named). */
const CARD_EDGE = "rounded-lg border border-border bg-white p-4 shadow-sm"
/** The same edge on a card that lays out its own padding (the Brokerage card, the row lists). */
const CARD_EDGE_BARE = "rounded-lg border border-border bg-white shadow-sm"

/** "$12.00" — the kernel's money() spelling, for the cap shown on its disclosure. */
const dollarsOf = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** PURE — the hero's sentence, for the signed-in role (wave 159 round QZ, lane WA). It said the "websites, numbers and domains — set
 *  up when you subscribed" over "0 of 100 included numbers in use" and team websites that were Not set up. What subscribing makes is
 *  ONE thing on this page: the brokerage website (lib/kernel/tenant-operating-baseline.ts, its "website" item — the slug). It buys
 *  no number and connects no domain (lib/kernel/tenant-creation.ts summarizePresencePlan: purchases 0, provider_calls 0); a team's
 *  or an agent's website is made here (mintPresenceWebsite); and a number is bought only through the purchase door, whose gate is
 *  the brokerage's finance seat — board.canSetCap is that same predicate (buildPresenceBoard). Everyone else's line offers a request. */
// The brokerage's name is not repeated here (lane WE): the eyebrow above this sentence and the Brokerage card both name it.
// "bought", not "bought or changed" (lane WG): a team or agent website is made by ONE click on "Create website" with no second
// confirmation (createPresenceWebsiteAction → lib/kernel/tenant-creation.ts mintPresenceWebsite), so "nothing is changed until you
// confirm it" overclaimed. What does wait for a confirmation is a purchase: a number is bought only by picking it and pressing Add
// on Phone & ISA Voice (purchaseBrokerageNumberAction), and a request buys nothing ("Request — nothing is bought").
function presenceIntro(board: PresenceBoard): string {
  const site = board.lines.find((l) => l.owner === "tenant" && l.channel === "website")
  const made = site?.state === "live"
    ? "The subscription created your brokerage website."
    : "Your brokerage website is not live yet — it is made automatically at subscription, and platform support finishes it if it is missing."
  const rest = board.canSetCap
    // WHERE EACH THING IS DONE (lane WL): the hero said numbers "are added from this page" while every section said "Add a number on
    // Phone & ISA Voice" (the kernel's PRESENCE_BUY_STEP). Websites and domains are added here (LineActions); the finance seat picks a
    // number on Phone & ISA Voice; a request is made here (requestPresenceNumberAction).
    ? "Team and agent websites and domains are added here; you pick each number on Phone & ISA Voice, and nothing is bought until you confirm it."
    // "a broker" added (lane WE): the purchase door's seat is the finance seat (resolveBrokerageFinanceAdmin) — owner, broker, admin.
    : "Team and agent websites and domains are added here, and numbers are requested here. The brokerage owner, a broker or an admin buys each number, and nothing is bought until one of them confirms it."
  // WHERE AN OFFICE'S "Live" WEBSITE COMES FROM (lane WI): not a second site — the brokerage website filtered to the office,
  // `${sitePath}?office=<office code>` (lib/kernel/tenant-creation.ts buildPresenceBoard, the location website line).
  const officePages = board.lines.some((l) => l.owner === "location" && l.channel === "website" && l.state === "live")
    ? " Each office's page is your brokerage website filtered to that office."
    : ""
  return `${made}${officePages} ${rest} Showing: ${board.reach.toLowerCase()}.`
}

// TOMBSTONE (lane WG): sharedRowStep (lane VB) — one shared step, only when it was every row's FIRST step. Merged onto its survivor,
// sharedChannelSteps (below), whose `leads` case is that rule word for word ("Next step for each of these …"), plus the same rule
// for a later channel.
/** A step said once above an office, team or agent list: its channel, its words and its doer; `leads` when it is every row's FIRST
 *  required step (then it is that list's "Next step"). */
type SharedStep = { channel: PresenceLine["channel"]; text: string; stepOwner: string | null; leads: boolean }
/** PURE — the steps said ONCE above an office, team or agent list, a channel at a time. Lane VB said the step once when every row LED
 *  with it (ten agent rows repeated one sentence); lane WG widens that to any channel, because the review found the same repetition
 *  one step down: each team row said its own website step and then "Telephone: Add a number on Phone & ISA Voice … — the owner or an
 *  admin", word for word on every card. A channel's step is shared when there are two or more rows, EVERY row has a required gap on
 *  that channel, each says the same step by the same person, and it holds the same place in every row — every row's first step
 *  (`leads`), or in no row the first, so each row still says its own "Next step" in the row. A step that leads some rows and
 *  follows in others is said in each row. Nothing is lost: the step is said once above the list, each row keeps its button for
 *  it, and every line still sits in full under its row's Details. */
function sharedChannelSteps(rows: ReadonlyArray<readonly PresenceLine[]>): SharedStep[] {
  if (rows.length < 2) return []
  const said = (s: PresenceLine) => `${s.nextStep ?? s.status}\u0000${s.stepOwner ?? ""}`
  const out: SharedStep[] = []
  for (const first of rows[0]) {
    const same = rows.map((r) => r.find((s) => s.channel === first.channel) ?? null)
    if (same.some((s) => !s || said(s) !== said(first))) continue
    const leading = rows.map((r) => r[0]?.channel === first.channel)
    if (leading.some((x) => x !== leading[0])) continue
    out.push({ channel: first.channel, text: first.nextStep ?? first.status, stepOwner: first.stepOwner, leads: leading[0] })
  }
  return out.sort((a, b) => Number(b.leads) - Number(a.leads))
}

function StateChip({ state, label }: { state: PresenceState; label: string }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATE_TONE[state]}`}>{label}</span>
}

export function WebsiteTelephoneBoard({ view, beside }: { view: WebsiteTelephoneView; beside?: ReactNode }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [proofs, setProofs] = useState<Record<string, PresenceDomainProofView>>({})
  const [open, setOpen] = useState<string | null>(null)
  const [field, setField] = useState("")
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: (r: any) => string) => start(async () => {
    const r = await fn()
    setNotice({ ok: r.ok, text: r.ok ? done(r) : r.error ?? "That was refused." })
    if (r.ok) { setOpen(null); setField(""); router.refresh() }
  })
  if (!view.ok) {
    return <section role="alert" className={`${CARD_EDGE} text-sm text-vip-ink`}>Website and telephone could not be shown: {view.error}</section>
  }
  const { board, texting, textingError } = view
  const owners = new Map<string, { owner: PresenceOwnerKind; name: string; lines: PresenceLine[] }>()
  for (const l of board.lines) {
    const k = `${l.owner}:${l.ownerId}`
    if (!owners.has(k)) owners.set(k, { owner: l.owner, name: l.ownerName, lines: [] })
    owners.get(k)!.lines.push(l)
  }
  // The one blocking item first: the brokerage's main number, when it is not answering yet and this viewer may pick it — the
  // finance seat (board.canSetCap, the purchase door's own gate: lib/kernel/tenant-creation.ts presenceNumberBuyer). Lane WE: the
  // gold button was drawn for every viewer, so a team lead was told to pick a number the door refuses them.
  const mainNumber = board.canSetCap ? board.lines.find(isMainNumberLine) : undefined
  // ONE BUTTON PER ACTION (lane WG): with the hero's gold "Pick your main number" drawn, the Brokerage card's telephone line drew a
  // second "Pick your main number" to the same place. The line keeps its status and next step as words; the button is the hero's.
  const heroOwnsMainStep = (l: PresenceLine) => !!mainNumber?.nextHref && isMainNumberLine(l)
  // TOMBSTONE (lane WE): the "cost most lines share" (commonSpend), said once under Numbers and spending as "Cost, unless a line
  // says otherwise: …", with every line holding that cost printing none. The orphan line sat under the plan summary and read as a
  // third rule about buying. SURVIVOR: each line's own "Cost:" (lineItem, below) — every line says its cost, under its Details on a
  // row, so nothing is lost and the summary is the one statement of the plan's numbers.
  // WEBSITES AND NUMBERS, NOT "REQUIRED" (lane WG). The hero said "Not set up, required: 13" — 2 office numbers, 2 team websites, 2
  // team numbers and 7 agent numbers on the reviewed fixture. None of them is required by the code: a call or text from a person
  // with no number of their own goes out on the next line up (lib/voice/twilio-tenancy.ts pickTelephoneLine: own → team → office →
  // the brokerage main line), and a team or agent website is offered, never demanded. The count is what is left once the optional
  // domains are taken out (board.optionalNotSetUp), i.e. the website and telephone lines not set up — so it is named that.
  const siteAndNumberGaps = board.counts.not_set_up - board.optionalNotSetUp
  // The brokerage's own number is not answering yet (whoever is looking): the optional number controls below are quiet until it is.
  const mainPending = board.lines.some((l) => l.owner === "tenant" && l.channel === "telephone" && l.state !== "live")
  // Of the websites and numbers not set up, how many are an office's, a team's or an agent's — all of those are optional.
  const optionalGaps = board.lines.filter((l) => l.owner !== "tenant" && l.channel !== "domain" && l.state === "not_set_up").length
  const hasOtherGroups = board.lines.some((l) => l.owner !== "tenant")
  const firstOtherKind = PRESENCE_GROUP_ORDER.find((k) => k !== "tenant" && board.lines.some((l) => l.owner === k)) ?? null
  // EACH COUNT SAYS WHAT IT COUNTS (lane WL): "Live: 10" did not say what was live and "On hold: 0" said nothing. The board's own
  // lines, split by channel — the chips of one state add up to board.counts of that state — and no chip for a zero.
  const stateChips = (["live", "pending", "held"] as PresenceState[]).flatMap((s) => (["website", "telephone", "domain"] as const).map((c) => (
    { key: `${c}-${s}`, label: `${CHANNEL_COUNT_NOUN[c]} ${board.stateLabels[s].toLowerCase()}`, n: board.lines.filter((l) => l.channel === c && l.state === s).length }
  ))).filter((x) => x.n > 0)
  // One line of the board in full — status, next step, cost, proof and its actions. The Brokerage card lists every line this way;
  // an office, team or agent shows it inside its row's details (below), and `actions: false` keeps a row's one action from being
  // offered twice.
  const lineItem = (l: PresenceLine, opts: { actions?: boolean } = {}) => (
    <li key={l.key} className="grid gap-2 px-4 py-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
      <div className="flex items-center gap-2 sm:flex-col sm:items-start">
        <span className="text-sm font-medium text-vip-ink">{CHANNEL_LABEL[l.channel]}</span>
        <StateChip state={l.state} label={isOptionalGap(l) ? "Optional" : board.stateLabels[l.state]} />
      </div>
      <div className="min-w-0 space-y-1 text-sm">
        {/* The website by its name, not its raw path (lane WG): "/site/larkhaven-realty" was printed here as the link's text — the
            href still goes there, and the path is in the address bar once it opens. */}
        {l.address && (l.channel === "website"
          ? <a href={l.address} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 font-medium text-vip-blue hover:underline" data-website-link>{l.owner === "tenant" ? "View your website" : `View ${l.ownerName}'s website`}<ExternalLink className="h-3 w-3 shrink-0" aria-hidden /></a>
          : <p className="break-all font-medium text-vip-midnight">{l.address}</p>)}
        <p className="text-vip-ink">{l.status}</p>
        {l.nextStep && (
          <p className="text-vip-ink"><span className="font-medium">{stepLead(l)}</span> {stepWords(l)}{l.stepOwner ? <span className="text-slate-600"> — {l.stepOwner}</span> : null}</p>
        )}
        {/* The SECONDARY style (lane WE): "Go to phone settings" and "Go to branding settings" were two more filled buttons beside
            the hero's gold one and "Save cap" — four primaries, one of them for an optional domain. The hero is the one primary. */}
        {l.nextHref && opts.actions !== false && !heroOwnsMainStep(l) && (
          <a href={l.nextHref} aria-label={isBuyLine(l) ? `Add a number for ${l.ownerName}` : undefined} className={ROW_LINK}>{nextStepLinkLabel(l.nextHref, l, board.canSetCap)}</a>
        )}
        {/* THE REQUIRED ROW CARRIES ITS ACTION (lane WI): a text link with the hero button's name — the hero keeps the one button. */}
        {l.nextHref && opts.actions !== false && heroOwnsMainStep(l) && (
          <a href={l.nextHref} className={QUIET_LINK} data-main-number-link>{nextStepLinkLabel(l.nextHref, l, board.canSetCap)}</a>
        )}
        <p className="text-sm text-slate-600">Cost: {l.spend}</p>
        {(l.proofRecord || proofs[l.key]) && <ProofRecord proof={proofs[l.key] ?? null} record={l.proofRecord ?? null} />}
        {opts.actions !== false && (
          <LineActions line={l} pending={pending} open={open === l.key} field={field} setField={setField} setOpen={(v) => { setOpen(v ? l.key : null); setField("") }} run={run} onProof={(p) => setProofs((x) => ({ ...x, [l.key]: p }))} />
        )}
      </div>
    </li>
  )
  return (
    <div className="space-y-6" data-testid="website-telephone-board">
      <header className="rounded-xl bg-vip-midnight px-5 py-5 text-vip-porcelain sm:px-6">
        {/* The brokerage named beside "Settings", as on the sibling settings pages (wave 159 round QZ, lane VB) — the session's own
            brokerage (board.brokerageName, read for the signed-in user's tenant). The name is one block (lane WL): at 390 it moves to
            the next line whole instead of leaving its last word alone there. */}
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-vip-champagne" data-testid="telephone-eyebrow">Settings · <span className="inline-block">{board.brokerageName}</span></p>
        <h1 className="font-display mt-1 text-2xl font-semibold sm:text-3xl">Website and telephone</h1>
        {/* What subscribing set up and who adds the rest, for the signed-in role (presenceIntro, wave 159 round QZ, lane WA). */}
        <p className="mt-1 max-w-3xl text-sm text-vip-porcelain/80" data-testid="telephone-intro">{presenceIntro(board)}</p>
        {/* At desktop the one button sits to the right of the counts (lane WL): the hero's right side was empty at 1440. */}
        <div className="mt-4 flex flex-col items-start gap-4 lg:flex-row lg:items-center lg:justify-between">
          <ul className="flex flex-wrap gap-2 text-xs" aria-label="Where things stand">
            {stateChips.map((x) => (
              <li key={x.key} className="rounded-full border border-vip-blue px-3 py-1">{x.label}: {x.n}</li>
            ))}
            {/* Optional is not outstanding work (lane WI): the brokerage's own lines are live or pending, never "not set up", so what
                this counts is offices', teams' and agents' — said to be optional when the board shows that is all of it. */}
            {siteAndNumberGaps > 0 && <li className="rounded-full border border-vip-blue px-3 py-1">Websites and numbers {board.stateLabels.not_set_up.toLowerCase()}{optionalGaps === siteAndNumberGaps ? " (all optional)" : ""}: {siteAndNumberGaps}</li>}
            {/* Full contrast (lane WG): at 60% border and 80% text the pill read as a disabled control beside the others. */}
            {board.optionalNotSetUp > 0 && <li className="rounded-full border border-vip-blue px-3 py-1">Optional domains not added: {board.optionalNotSetUp}</li>}
          </ul>
          {mainNumber?.nextHref && (
            <a href={mainNumber.nextHref} className="inline-flex min-h-10 shrink-0 items-center rounded-md bg-vip-champagne px-4 text-sm font-semibold text-vip-midnight hover:bg-vip-porcelain focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue">
              Pick your main number
            </a>
          )}
        </div>
      </header>

      {notice && <p role={notice.ok ? "status" : "alert"} className={`rounded-md px-3 py-2 text-sm ${notice.ok ? "bg-vip-success/10 text-vip-success" : "bg-vip-caution/10 text-vip-ink"}`}>{notice.text}</p>}

      {/* THE ORDER OF THE PAGE IS THE ORDER OF THE STEPS (lane WL): the Brokerage card — the main number — comes first, then what
          waits on it (texting registration's first missing item is "A phone number"), then the offices, teams and agents. */}
      {PRESENCE_GROUP_ORDER.map((kind) => {
        const title = board.ownerLabels[kind]
        const group = [...owners.values()].filter((o) => o.owner === kind)
        if (!group.length) return null
        const shared = kind === "tenant" ? [] : sharedChannelSteps(group.map((o) => presenceRowSteps(o.lines)))
        const sharedOn = (s: PresenceLine) => shared.some((x) => x.channel === s.channel)
        return (
          <Fragment key={kind}>
          {/* PRIORITY WHILE THE MAIN NUMBER IS MISSING (wave 159 round QZ, lane WE). A dozen identical "Add a number" buttons under
              the Brokerage card read as a wall with no order. Nothing in the purchase door makes them wait for the main number
              (lane WA kept them live for that reason, and every required gap stays in sight — test:wave159-wa T5), so they are not
              hidden or disabled: one line, said once above them, puts the main number first.
              THE RULE, NOT A POINTER (lane WG): the line said "(Pick your main number, above)" — a sentence whose only job was to point
              at the hero's button. It now says why the main number comes first, in the sender ladder's own order
              (lib/voice/twilio-tenancy.ts pickTelephoneLine: the person's own line, then the team's, the office's, then the main
              line; with no line at all chooseTelephoneSender refuses, "no_number"): the rows below are optional, and each falls back
              to the main number. */}
          {kind === firstOtherKind && hasOtherGroups && mainNumber && (
            <p className="rounded-md border border-border bg-vip-porcelain px-4 py-3 text-sm text-vip-ink" data-testid="presence-order">
              {/* The explicit space: Next's compiler drops the leading space of a multi-line text that holds an entity, and the page
                  read "comes first.Office" (lane WI). */}
              <span className="font-medium">The main number comes first.</span>{" "}
              Office, team and agent numbers are optional: a person
              without a number of their own calls and texts from their team&apos;s number, then their office&apos;s, then the main number.
            </p>
          )}
          <section aria-labelledby={`presence-${kind}`} className="space-y-3">
            <h2 id={`presence-${kind}`} className="font-display text-lg font-semibold text-vip-midnight">{title}</h2>
            {kind === "tenant" ? (
              <div className="grid gap-3">
                {group.map((o) => (
                  <article key={`${o.owner}-${o.lines[0]?.ownerId}`} className={`min-w-0 ${CARD_EDGE_BARE}`}>
                    <h3 className="border-b border-vip-sand px-4 py-2.5 font-medium text-vip-midnight">{o.name}</h3>
                    <ul className="divide-y divide-vip-sand">{o.lines.map((l) => lineItem(l))}</ul>
                  </article>
                ))}
              </div>
            ) : (
              // ONE ROW PER OFFICE, TEAM AND AGENT (wave 159 round QZ, lane TF). Each was a full card of three lines, and twelve
              // cards repeated "Request a number" and "Add a domain" with the same paragraph — about ten screens at 390 px, the one
              // next step buried. A row is the name, one chip per channel, and the ONE next step that is required (presenceRowSteps'
              // first — never an optional domain); everything else, the optional domain included, opens under "Details".
              // SAID ONCE, PER SECTION (lane VB, widened by lane WG): a step every row says alike, by the same person, is said ONCE
              // above the list (sharedChannelSteps) — "Next step for each of these …" when it is every row's first step, "<Channel>,
              // for each of these …" when it comes after a step of the row's own — and each row keeps only its button for it. So a
              // row says at most ONE "Next step", and any further step of its own under its channel's name (lane WA).
              <>
              {shared.length > 0 && (
                <p className="text-sm text-vip-ink" data-presence-shared-step={kind}>
                  {shared.map((x, i) => (
                    <span key={x.channel} className={i > 0 ? "mt-1 block" : "block"} data-presence-shared-channel={x.channel}>
                      <span className="font-medium">{x.leads ? `Optional for each of these ${title.toLowerCase()}:` : `${CHANNEL_LABEL[x.channel]} (optional), for each of these ${title.toLowerCase()}:`}</span> {x.text}{x.stepOwner ? <span className="text-slate-600"> — {x.stepOwner}.</span> : null}{" "}
                      <span className="text-slate-600" data-presence-until>{optionalUntil(kind, x.channel, mainPending)}</span>
                    </span>
                  ))}
                </p>
              )}
              {/* A long roster is one line until asked for (lane WI, ROSTER_FOLD_AT): folded, not deleted — every row is inside. */}
              <Roster fold={group.length >= ROSTER_FOLD_AT} summary={rosterSummary(title, group)}>
              <ul className={`divide-y divide-vip-sand ${CARD_EDGE_BARE}`} data-presence-rows={kind}>
                {group.map((o) => {
                  const steps = presenceRowSteps(o.lines)
                  // A step said above the list keeps only its button here. A step of the row's own is said in the row: the first
                  // as "Optional:", any other under its channel's name (lane WI: each is optional, and says what happens until then).
                  const actionable = (s: PresenceLine) => !!s.nextHref || s.actions.some((x) => x !== "buy_number")
                  const stepLink = (s: PresenceLine) => s.nextHref
                    ? <a href={s.nextHref} aria-label={isBuyLine(s) ? `Add a number for ${s.ownerName}` : undefined} className={mainPending && s.channel === "telephone" ? QUIET_LINK : ROW_LINK}>{nextStepLinkLabel(s.nextHref, s)}</a>
                    : null
                  const stepActions = (s: PresenceLine) => (
                    <LineActions line={s} pending={pending} open={open === s.key} field={field} setField={setField} setOpen={(v) => { setOpen(v ? s.key : null); setField("") }} run={run} onProof={(p) => setProofs((x) => ({ ...x, [s.key]: p }))} />
                  )
                  const own = steps.filter((s) => !sharedOn(s))
                  const buttons = steps.filter((s) => sharedOn(s) && actionable(s))
                  return (
                    <li key={`${o.owner}-${o.lines[0]?.ownerId}`} className="min-w-0 px-4 py-2" data-presence-row={o.name}>
                      {/* COMPACT (lane WI): name, chips, the action and Details share one line where there is room (≥1024); a step
                          of the row's own takes a line of its own, and opened Details takes the full width. */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h3 className="min-w-0 font-medium text-vip-midnight">{o.name}</h3>
                        <ul className="flex flex-wrap gap-1.5" aria-label={`${o.name} — where things stand`}>
                          {o.lines.map((l) => (
                            <li key={l.key}><StateChip state={l.state} label={`${CHANNEL_LABEL[l.channel]}: ${isOptionalGap(l) ? "Optional" : board.stateLabels[l.state]}`} /></li>
                          ))}
                        </ul>
                        {steps.length === 0 && <p className="text-sm text-slate-600">Everything required is set up.</p>}
                        {buttons.map((s) => (
                          <div key={s.key} className="flex flex-wrap items-center gap-2 text-sm max-sm:w-full lg:ml-auto" data-presence-shared-button={s.channel}>
                            {stepLink(s)}
                            {stepActions(s)}
                          </div>
                        ))}
                        {/* At phone width the action and Details each take a line of their own (lane WL): a short office name kept
                            them side by side and a longer one stacked them, so identical rows looked different. */}
                        <details className={`open:w-full max-sm:w-full ${buttons.length ? "" : "lg:ml-auto"}`}>
                          {/* 44px (lane WG): at text-xs with py-2 the summary was a ~16px line of text to aim at. */}
                          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-vip-blue">Details for {o.name}</summary>
                          <ul className="mt-1 divide-y divide-vip-sand rounded-md border border-border">
                            {o.lines.map((l) => lineItem(l, { actions: !steps.some((s) => s.key === l.key) }))}
                          </ul>
                        </details>
                        {/* LAST (lane WL): the row's own step is full width, and ahead of the buttons it pushed "Add a number" and
                            "Details" onto a line of their own, far from the team's name, unlike an office row. */}
                        {own.map((s) => (
                          <div key={s.key} className="w-full space-y-1 text-sm" data-presence-also={s === steps[0] ? undefined : s.channel}>
                            <p className="text-vip-ink"><span className="font-medium">{s === steps[0] ? stepLead(s) : `${CHANNEL_LABEL[s.channel]} (optional):`}</span> {stepWords(s)}{s.stepOwner ? <span className="text-slate-600"> — {s.stepOwner}.</span> : null}{s.channel === "telephone" ? <span className="text-slate-600" data-presence-until> {optionalUntil(kind, s.channel, mainPending)}</span> : null}</p>
                            {stepLink(s)}
                            {stepActions(s)}
                          </div>
                        ))}
                      </div>
                    </li>
                  )
                })}
              </ul>
              </Roster>
              </>
            )}
          </section>
          {/* Behind the Brokerage card and ahead of every other group. The viewer's own connection is optional, so it follows both
              (lane WL); stacked, never a second column (lane WI). */}
          {kind === "tenant" && (
            <>
            {/* STACKED (lane WI): side by side at natural height still left a blank hole under the shorter card at 1440.
                Lane WG: lg:items-start, since stretched to the texting card's height, "Numbers and spending" was ~160px of empty white. The card
                edges are the sibling settings pages' Card edge (app/components/ui/card.tsx: the theme border and shadow-sm) — the sand rule
                on white read as no edge at all. */}
            <div className="grid gap-4">
              <section aria-labelledby="telephone-plan" className={CARD_EDGE}>
                <h2 id="telephone-plan" className="font-display text-lg font-semibold text-vip-midnight">Numbers and spending</h2>
                <p className="mt-1 text-sm text-vip-ink" data-testid="telephone-summary">{board.telephone.summary}</p>
                {board.telephone.officeNumbers === "held" && board.lines.some((l) => l.owner === "location") && <p className="mt-2 text-sm text-slate-600">Office numbers are not switched on yet — office lines show On hold until they are.</p>}
                {/* The cap is open where it decides something (lane WE): judgeTelephoneSpend reads it only for a paid number with a price
                    (board.telephone.capApplies). Until then it is one disclosure — still settable ahead of time, never shown as a rule
                    in force beside "you can add N more at no extra cost". */}
                {board.canSetCap && (board.telephone.capApplies === false ? (
                  <details className="mt-3" data-testid="telephone-cap-later">
                    <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-vip-blue">
                      Monthly spending cap{board.telephone.capCents !== null ? ` — ${dollarsOf(board.telephone.capCents)} a month` : ""} (needed only once a number would cost extra)
                    </summary>
                    <TelephoneCapForm current={board.telephone.capCents} pending={pending} run={run} />
                  </details>
                ) : <TelephoneCapForm current={board.telephone.capCents} pending={pending} run={run} />)}
              </section>
              <section aria-labelledby="texting" className={CARD_EDGE}>
                <h2 id="texting" className="font-display text-lg font-semibold text-vip-midnight">Business texting registration</h2>
                {/* Plain words (lane WE): "(A2P 10DLC)" was the carriers' name for it, shown to everyone; the admin page's registration step
                    keeps that name as a tooltip, for a person talking to a carrier (app/dashboard/admin/phone-settings/a2p-card.tsx). */}
                <p className="mt-1 text-sm text-slate-600">Phone carriers require this registration before your numbers can send texts. One registration covers the whole brokerage.</p>
                {texting ? (
                  <div className="mt-2 space-y-1 text-sm">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${TEXTING_TONE[texting.tone]}`}>{texting.label}</span>
                    <p className="text-vip-ink">{texting.reason}</p>
                    {/* A list, not a comma run (lane WL): an item carries commas of its own ("(LLC, corporation, …)"). */}
                    {texting.needs.length > 0 && (
                      <div className="text-vip-ink" data-testid="texting-needs">
                        <p className="font-medium">Still needed:</p>
                        <ul className="list-disc space-y-0.5 pl-5">{texting.needs.map((n) => <li key={n}>{n}</li>)}</ul>
                      </div>
                    )}
                    {/* The action, then who does it (lane WE): "Next step: Compliance officer or brokerage owner Complete business
                        registration" ran the person into the link. The person named is the business-registration door's own gate
                        (app/actions/settings/public-site-links.ts getWebsiteTelephoneBoardAction words it). */}
                    {texting.nextHref && <a href={texting.nextHref} className={`${ROW_LINK} mt-1`} data-testid="texting-next">Complete business registration</a>}
                    {texting.stepOwner && <p className="text-sm text-slate-600" data-testid="texting-who">Who acts next: {texting.stepOwner}</p>}
                  </div>
                ) : (
                  <p role="alert" className="mt-2 text-sm text-vip-ink">{textingError ?? "The registration could not be read — it is not shown as ready."}</p>
                )}
              </section>
            </div>
              {beside && <div className="min-w-0">{beside}</div>}
            </>
          )}
          </Fragment>
        )
      })}
      {beside && !board.lines.some((l) => l.owner === "tenant") && beside}
    </div>
  )
}

/** A roster, folded behind its one-line summary when it is long. */
function Roster({ fold, summary, children }: { fold: boolean; summary: string; children: ReactNode }) {
  if (!fold) return <>{children}</>
  return (
    <details className="rounded-lg" data-presence-fold>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-vip-midnight">{summary}</summary>
      {children}
    </details>
  )
}

function ProofRecord({ proof, record }: { proof: PresenceDomainProofView | null; record: { name: string; value: string } | null }) {
  const name = proof?.recordName ?? record?.name
  const value = proof?.recordValue ?? record?.value
  if (!name || !value) return null
  return (
    <div className="rounded-md border border-vip-sand bg-vip-porcelain p-2 text-xs text-vip-ink">
      <p className="font-medium">Add this TXT record at your domain provider</p>
      <p className="mt-1 break-all"><span className="text-muted-foreground">Name:</span> <code>{name}</code></p>
      <p className="break-all"><span className="text-muted-foreground">Value:</span> <code>{value}</code></p>
      {proof?.message && <p className="mt-1">{proof.message}</p>}
    </div>
  )
}

function LineActions({ line, pending, open, field, setField, setOpen, run, onProof }: {
  line: PresenceLine; pending: boolean; open: boolean; field: string; setField: (v: string) => void; setOpen: (v: boolean) => void
  run: (fn: () => Promise<{ ok: boolean; error?: string }>, done: (r: any) => string) => void; onProof: (p: PresenceDomainProofView) => void
}) {
  // "buy_number" is the line's "Add a number" link (its nextHref), never a button here (lane VB) — no empty row for it.
  if (!line.actions.some((x) => x !== "buy_number")) return null
  const btn = "inline-flex min-h-9 items-center rounded-md bg-vip-midnight px-3 text-xs font-medium text-vip-porcelain hover:bg-vip-marine disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue"
  // The secondary controls draw the row link's border (lane WE): on vip-sand, "Create website" read as disabled beside "Add a number".
  const ghost = "inline-flex min-h-9 items-center rounded-md border border-vip-ink/60 bg-white px-3 text-xs font-medium text-vip-midnight hover:border-vip-blue hover:text-vip-blue disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue"
  const a = line.actions
  return (
    <div className="flex flex-wrap items-end gap-2 pt-1">
      {a.includes("create_website") && (
        <button type="button" className={ghost} disabled={pending} onClick={() => run(() => createPresenceWebsiteAction({ owner: line.owner, ownerId: line.ownerId }), (r) => `${line.ownerName}'s website is live at ${r.path}.`)}>Create website</button>
      )}
      {a.includes("check_domain") && line.requestId && (
        <button type="button" className={btn} disabled={pending} onClick={() => run(async () => { const r = await checkPresenceDomainProofAction(line.requestId as string); if (r.ok) onProof(r.proof); return r }, (r) => r.proof.message)}>Check</button>
      )}
      {(a.includes("request_number") || a.includes("request_domain")) && !open && (
        <button type="button" className={ghost} disabled={pending} onClick={() => setOpen(true)}>{a.includes("request_number") ? "Request a number" : "Add a domain"}</button>
      )}
      {open && a.includes("request_number") && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => requestPresenceNumberAction({ owner: line.owner, ownerId: line.ownerId, areaCode: field.trim() || null }), (r) => `${r.status} ${r.spend}`.trim()) }}>
          <label className="text-xs text-vip-ink">Area code (optional)<input value={field} onChange={(e) => setField(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" className="mt-1 block w-24 rounded-md border border-vip-sand px-2 py-1.5 text-sm" /></label>
          <button type="submit" className={btn} disabled={pending}>Request — nothing is bought</button>
          <button type="button" className={ghost} onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
      {open && a.includes("request_domain") && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await requestPresenceDomainAction({ owner: line.owner, ownerId: line.ownerId, domain: field }); if (r.ok) onProof(r.proof); return r }, () => "Recorded. Add the TXT record, then press Check.") }}>
          <label className="text-xs text-vip-ink">Domain you own<input value={field} onChange={(e) => setField(e.target.value)} placeholder="homes.example.com" className="mt-1 block w-56 max-w-full rounded-md border border-vip-sand px-2 py-1.5 text-sm" /></label>
          <button type="submit" className={btn} disabled={pending || !field.trim()}>Add domain</button>
          <button type="button" className={ghost} onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
    </div>
  )
}

function TelephoneCapForm({ current, pending, run }: { current: number | null; pending: boolean; run: (fn: () => Promise<{ ok: boolean; error?: string }>, done: (r: any) => string) => void }) {
  const [dollars, setDollars] = useState(current === null ? "" : String(Math.round(current / 100)))
  return (
    // The label sits ABOVE the field, and the field and "Save cap" share one row (wave 159 round QZ, lane VB): the button sat beside
    // the label's long text, about 80px from the field at 1440 and at the far right at 390.
    <form className="mt-3" onSubmit={(e) => { e.preventDefault(); const v = dollars.trim(); run(() => setTelephoneSpendCapAction(v === "" ? null : Math.round(Number(v) * 100)), () => (v === "" ? "The telephone spending cap was cleared — paid numbers are refused until one is set." : `Paid numbers are now capped at $${v} a month.`)) }}>
      <label htmlFor="telephone-spend-cap" className="block text-xs text-vip-ink">Monthly telephone spending cap ($)</label>
      <div className="mt-1 flex items-center gap-2" data-testid="telephone-cap-row">
        {/* A visible border and an example (lane WA): on vip-sand the empty field barely showed as a field at all. */}
        <input id="telephone-spend-cap" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^\d]/g, "").slice(0, 6))} inputMode="numeric" placeholder="e.g. 100" className="block w-32 rounded-md border border-vip-ink/60 px-2 py-1.5 text-sm placeholder:text-muted-foreground" />
        {/* Outlined (lane WE): one of four filled buttons competing with the hero's "Pick your main number". */}
        <button type="submit" disabled={pending} className="inline-flex min-h-9 items-center rounded-md border border-vip-ink/60 bg-white px-3 text-xs font-medium text-vip-midnight hover:border-vip-blue hover:text-vip-blue disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue">Save cap</button>
      </div>
    </form>
  )
}
