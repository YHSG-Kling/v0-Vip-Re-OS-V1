"use client"

/**
 * BYO Twilio card — the Multi-Location escape hatch for tenants that already
 * hold their own carrier contract.
 *
 * Wave 4 slice 2: `app/actions/voice-tenancy.ts:setTwilioByoCredsAction` was a
 * finished, tier-gated, validated credential writer with **no UI anywhere** —
 * the one commercially-promised way off platform-managed telephony could not be
 * reached by the customer it was written for.
 *
 * THE ONE TWILIO CREDENTIAL FORM (wave 159 round QZ, lane VT). Its row
 * (platform_credentials 'twilio_byo') is the one the phone path reads — every
 * call in and out, every inbound text, number purchase and binding, through
 * resolveTenantTwilioCreds (lib/voice/twilio-tenancy.ts:90). The second form
 * (the Twilio option on /settings/phone) is deleted; its tombstone is in
 * app/actions/phone-connect.ts and on PhoneConnectForm (below, in this file).
 *
 * Two things this card is careful about:
 *  1. Nothing secret comes back. `getTwilioByoStatusAction` returns a boolean
 *     and the LAST FOUR of the Account SID; the token and the full SID are
 *     never sent to the browser, so "connected" is shown without echoing a
 *     credential.
 *  2. The tier rule is ENFORCED IN THE ACTION, not here. This card only decides
 *     whether to render, and it renders the action's own refusal text verbatim
 *     if the two ever disagree.
 */

import { useEffect, useState, useTransition } from "react"
import { getSeatSocialAccountsAction, approveSeatSocialAccountAction, disconnectSocialAccount } from "@/app/actions/social-publishing"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PhoneCall, Loader2, CheckCircle2, AlertTriangle } from "lucide-react"
import { setTwilioByoCredsAction, startTelephoneConnectAction, disconnectTelephoneAction, setTelephoneConnectionNumberAction, checkTelephoneRegistrationAction, getSeatPhoneConnectionsAction, approveSeatPhoneConnectionAction, revokeSeatPhoneConnectionAction, setSeatConnectionApprovalPolicyAction, type TelephoneControlView } from "@/app/actions/voice-tenancy"

/** SEATS' AND TEAMS' OWN ACCOUNTS (LV-COMMS): a supervisor sees each one, revokes it, and approves it again. Shown only when the
 *  server says this viewer supervises; every change is judged again by the action. */
/** `brokerageId` is the platform staff's view of one customer (app/dashboard/superadmin/brokerages/[id]): approve only. */
export function SeatAccountSupervision({ brokerageId }: { brokerageId?: string } = {}) {
  const [phones, setPhones] = useState<Extract<Awaited<ReturnType<typeof getSeatPhoneConnectionsAction>>, { ok: true }> | null>(null)
  const [socials, setSocials] = useState<NonNullable<Awaited<ReturnType<typeof getSeatSocialAccountsAction>>["accounts"]>>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const load = async () => {
    const [p, so] = await Promise.all([getSeatPhoneConnectionsAction(brokerageId ? { brokerageId } : undefined).catch(() => null), getSeatSocialAccountsAction(brokerageId ? { brokerageId } : undefined).catch(() => null)])
    setPhones(p?.ok ? p : null)
    setSocials(so?.ok ? so.accounts ?? [] : [])
  }
  useEffect(() => { void load() }, [])
  const act = (f: () => Promise<unknown>) => start(async () => {
    setMsg(null)
    try {
      const r = (await f()) as { ok?: boolean; error?: string } | undefined
      if (r && r.ok === false) setMsg(r.error ?? "That did not work. Nothing was changed.")
    } catch (e) { setMsg((e as Error).message) }
    await load()
  })
  if (!phones && !socials.length) return brokerageId ? <p className="text-sm text-muted-foreground">No agent or team account is connected.</p> : null
  return (
    <div className="mt-6 space-y-2 border-t pt-4 text-sm">
      <p className="font-medium">{brokerageId ? "Accounts this customer's agents and teams connected" : "Accounts your agents and teams connected"}</p>
      <p className="text-muted-foreground">{brokerageId ? "Approving lifts a hold or a pending approval, including on the workspace owner's account. It is recorded." : "Revoking switches the account off. They can reconnect it; it stays off until you approve it again."}</p>
      {phones && !brokerageId && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={phones.approvalRequired} disabled={pending} onChange={(e) => act(() => setSeatConnectionApprovalPolicyAction({ required: e.target.checked }))} />
          A phone account an agent or team connects waits for approval (brokerage admins change this)
        </label>
      )}
      {(phones?.connections ?? []).map((c) => (
        <div key={c.id} className="flex items-center justify-between gap-2">
          <span>{`Phone · ${c.owner}${c.accountSidLast4 ? ` · ${c.accountSidLast4}` : ""}${c.approval === "pending" ? " · waiting for approval" : ""}${c.active ? "" : " · off"}`}</span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => act(() => approveSeatPhoneConnectionAction({ credentialId: c.id }))}>Approve</Button>
            {!brokerageId && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => act(() => revokeSeatPhoneConnectionAction({ credentialId: c.id }))}>Revoke</Button>}
          </span>
        </div>
      ))}
      {socials.map((a) => (
        <div key={a.accountId} className="flex items-center justify-between gap-2">
          <span>{`${a.platform} · ${a.owner}${a.held ? " · revoked" : ""}`}</span>
          {a.held
            ? <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => act(() => approveSeatSocialAccountAction({ accountId: a.accountId }))}>Approve</Button>
            : !brokerageId && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => act(() => disconnectSocialAccount(a.accountId))}>Revoke</Button>}
        </div>
      ))}
      {msg && <p role="alert" className="text-destructive">{msg}</p>}
    </div>
  )
}

export function TwilioByoCard({
  initialConfigured,
  initialSidLast4,
}: {
  initialConfigured: boolean
  /** The last four of the saved Account SID — never the whole SID. */
  initialSidLast4: string | null
}) {
  const [configured, setConfigured] = useState(initialConfigured)
  const [savedLast4, setSavedLast4] = useState(initialSidLast4)
  const [showForm, setShowForm] = useState(!initialConfigured)
  const [accountSid, setAccountSid] = useState("")
  const [authToken, setAuthToken] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [isPending, startTransition] = useTransition()

  function handleSave() {
    setError(null)
    setSaved(false)
    startTransition(async () => {
      const r = await setTwilioByoCredsAction({ accountSid, authToken }).catch(() => ({
        ok: false,
        error: "Could not reach the server",
      }))
      if (!r.ok) {
        // Includes the tier refusal ("Multi-Location tier feature…") and both
        // format validations. Shown as written — never softened into a generic
        // "failed", and never reported as success.
        setError(r.error ?? "Could not save those credentials")
        return
      }
      setConfigured(true)
      setSavedLast4(accountSid.trim().slice(-4))
      setAuthToken("")
      setAccountSid("")
      setShowForm(false)
      setSaved(true)
    })
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <PhoneCall className="h-4 w-4" />
          Bring your own Twilio
          {configured && (
            <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-green-100 text-green-800">
              Connected
            </span>
          )}
        </CardTitle>
        <CardDescription className="text-xs">
          {/* Plain words (lane WE): "platform-managed numbers / subaccount" → the platform's phone account, which is what it is. */}
          Your Multi-Location plan can run the phone system on your own Twilio account
          instead of the platform&apos;s phone account. Calls are then billed by Twilio directly to
          you. Leave this empty and everything keeps running on the brokerage&apos;s own
          sub-account of the platform&apos;s phone account — nothing to set up.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {configured && (
          <div className="rounded border p-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium">Twilio credentials saved</p>
              <p className="text-xs text-muted-foreground">
                {savedLast4 ? <>Account SID ending <span className="font-mono">{savedLast4}</span></> : "Account SID on file"}. The auth token is never shown.
              </p>
            </div>
            {!showForm && (
              <Button variant="outline" size="sm" onClick={() => { setShowForm(true); setSaved(false) }}>
                Replace credentials
              </Button>
            )}
          </div>
        )}

        {saved && (
          <p className="flex items-center gap-2 text-xs text-green-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Saved. New numbers and calls will resolve through your Twilio account.
          </p>
        )}

        {showForm && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="byo-sid" className="text-xs">Twilio Account SID</Label>
                <Input
                  id="byo-sid"
                  value={accountSid}
                  onChange={(e) => setAccountSid(e.target.value)}
                  placeholder="AC…"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="byo-token" className="text-xs">Twilio Auth Token</Label>
                <Input
                  id="byo-token"
                  type="password"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="Never shown again once saved"
                  autoComplete="new-password"
                  spellCheck={false}
                />
              </div>
            </div>

            {error && (
              <p className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </p>
            )}

            <div className="flex gap-2">
              <Button size="sm" onClick={handleSave} disabled={isPending || !accountSid || !authToken}>
                {isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Saving…</>
                ) : (
                  "Save Twilio credentials"
                )}
              </Button>
              {configured && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => { setShowForm(false); setError(null); setAccountSid(""); setAuthToken("") }}
                  disabled={isPending}
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>
        )}
        <SeatAccountSupervision />
      </CardContent>
    </Card>
  )
}

// ═══ THE OTHER TWO PHONE-CONNECTION CARDS, FOLDED HERE (wave 159 · round QZ · lane TW) ══════════════════════════════════
// TOMBSTONE: app/settings/phone/phone-connect-form.tsx is gone. Its whole body (the header and tombstone below, PLATFORMS,
// PhoneConnectForm) moved here; the only edits are this lane's — its Twilio line names the Telephone card instead of "set up
// by a brokerage admin", and its resolver citation follows the line. /settings/phone imports PhoneConnectForm from here. TelephoneConnectCard
// (Twilio Connect for an agent, a team or the brokerage) was written as app/settings/phone/telephone-connect-card.tsx this round
// and folded here before it landed. Every card a person uses to connect a phone account is in this ONE module, beside the
// typed-credential card above; both pages that render them (/settings/phone and Phone & ISA Voice) already loaded it. The fold
// keeps the app import union inside its 5,300 cap without a raised budget.

import { Badge } from "@/components/ui/badge"
import { connectPhoneAction, disconnectPhoneAction, type PhonePlatform } from "@/app/actions/phone-connect"

// TELEPHONE — CONNECT YOUR TWILIO ACCOUNT (wave 159 · round QZ · lane TW; owner, Dec 22: "agents and teams MAY connect their own
// Twilio accounts", through Twilio's official Connect path). ONE card, shown where a person manages their phone: /settings/phone
// for the agent (and the team lead, for the team), and Phone & ISA Voice → Advanced for the brokerage admin. It extends the
// existing pages — no new settings page — and every value it shows came through app/actions/voice-tenancy.ts
// getTelephoneControlsAction: owner, payer, lines, access, texting registration and usage. An account appears only by its LAST
// FOUR; the card never receives a full AccountSid or any token.

const OUTCOME: Record<string, string> = {
  connected: "Your Twilio account is connected. Choose the number it sends from below.",
  declined: "Twilio Connect was cancelled at Twilio. Nothing was connected.",
  refused: "That Twilio Connect link was not accepted (it expired, was used already, or was started in another session). Nothing was connected.",
  // Lane WE: "keep using the platform-managed number" claimed a number on a brokerage that may have none; what calls and texts go
  // out on is the brokerage's own numbers (lib/voice/twilio-tenancy.ts chooseTelephoneSender), the same words as
  // TWILIO_CONNECT_NOT_SET_UP.
  not_set_up: "The platform still has to finish connecting Twilio, so nothing was connected. Calls and texts still go out on the brokerage's own numbers.",
  not_saved: "Twilio answered, but the connection was not saved. Nothing was connected.",
}
const REGISTRATION: Record<string, string> = {
  approved: "Approved — texts can go out",
  registered: "Registered — under carrier review; texts wait for approval",
  pending: "Pending — not filed yet; texts wait for approval",
  rejected: "Rejected — texts are held until it is fixed and approved",
}

export function TelephoneConnectCard({
  views, connectConfigured, notSetUpMessage, outcome, bare = false,
}: {
  views: TelephoneControlView[]; connectConfigured: boolean; notSetUpMessage: string | null; outcome?: string | null
  /** Settings → Website and telephone: the card sits inside that page's own bordered section, so it draws no box of its own
   *  (wave 159 round QZ, lane TF — the review counted three boxes nested inside one column). */
  bare?: boolean
}) {
  const [msg, setMsg] = useState<string | null>(outcome ? OUTCOME[outcome] ?? null : null)
  const [numbers, setNumbers] = useState<Record<string, string>>({})
  const [pending, start] = useTransition()
  const key = (v: TelephoneControlView) => `${v.owner}:${v.teamId ?? ""}`
  const scope = (v: TelephoneControlView) => ({ scope: v.owner, teamId: v.teamId })

  function connect(v: TelephoneControlView) {
    setMsg(null)
    start(async () => {
      const res = await startTelephoneConnectAction(scope(v))
      if (res.ok) window.location.assign(res.url)
      else setMsg(res.error)
    })
  }
  function disconnect(v: TelephoneControlView) {
    start(async () => {
      const res = await disconnectTelephoneAction(scope(v))
      setMsg(res.ok ? "Disconnected. Nothing will be sent on that Twilio account again." : `Not disconnected: ${res.error}`)
    })
  }
  function saveNumber(v: TelephoneControlView) {
    start(async () => {
      const res = await setTelephoneConnectionNumberAction({ ...scope(v), e164: numbers[key(v)] ?? "" })
      setMsg(res.ok ? `Sending number set to ${res.fromNumber}. Texts wait for its registration to be approved.` : `Not changed: ${res.error}`)
    })
  }
  function checkRegistration(v: TelephoneControlView) {
    start(async () => {
      const res = await checkTelephoneRegistrationAction(scope(v))
      setMsg(res.ok ? `Texting registration: ${REGISTRATION[res.registration ?? "pending"] ?? res.registration}.` : `Not checked: ${res.error}`)
    })
  }

  // ONE statement of where Connect stands, and the detail behind a disclosure (wave 159 round QZ, lane TF). The review read three
  // boxes inside each other — the card, an amber box, and a box per account holding six rows of payer and billing detail — and an
  // imperative "Connect a Twilio account" directly above the line saying the platform still has to finish that step. The description now
  // DESCRIBES Connect (it never commands it while the platform step is open), the not-set-up line is a ruled line rather than a
  // third box, and each account is one row (name + state) whose payer / sending / registration / usage rows open on demand —
  // open already when the account is connected, where that detail is what the person manages.
  const body = (
    <>
      <p className="text-sm text-slate-600">
        Your own Twilio account connects through Twilio Connect: you approve it at Twilio, Twilio bills that account directly, and
        we never see its password or token.{connectConfigured && !bare ? " Without one, calls and texts use the brokerage's line." : ""}
      </p>
      {!connectConfigured && notSetUpMessage && (
        // A status, not a warning (lane WE): amber made a two-line "our team is finishing this" read as something gone wrong.
        <p role="status" data-telephone-connect="not-set-up" className="border-l-2 border-slate-400 pl-2 text-sm text-slate-700">{notSetUpMessage}</p>
      )}
      <ul className={bare ? "divide-y divide-vip-sand border-y border-vip-sand" : "space-y-2"}>
        {views.map((v) => (
          <li key={key(v)} className={bare ? "space-y-1 py-2 text-sm" : "space-y-1 rounded border p-2 text-sm"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-sm">{v.ownerLabel}</span>
              {v.connected
                ? <Badge variant="default">Connected · account ending {v.accountSidLast4}</Badge>
                : v.revokedAt ? <Badge variant="outline">Disconnected</Badge> : <Badge variant="outline">Not connected</Badge>}
            </div>
            <details open={v.connected} className="group">
              {/* 44px (lane WG): a one-line text-xs summary was a ~16px target. */}
              <summary className="min-h-11 cursor-pointer py-3 text-sm text-slate-600 hover:text-foreground">Who pays, sends and can use it</summary>
              <dl className="mt-1 grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5">
                <dt className="text-muted-foreground">Payer</dt><dd>{v.payer}</dd>
                <dt className="text-muted-foreground">Who can use it</dt><dd>{v.access}</dd>
                <dt className="text-muted-foreground">Sends from</dt><dd>{v.fromNumber ?? (v.connected ? "No number chosen yet" : v.numbers[0] ?? "The brokerage line")}</dd>
                {v.numbers.length > 0 && <><dt className="text-muted-foreground">Lines</dt><dd>{v.numbers.join(", ")}</dd></>}
                <dt className="text-muted-foreground">Texting registration</dt><dd>{v.lines.length === 0 ? (v.registration ? REGISTRATION[v.registration] : "Not known yet") : v.lines.map((l) => (
                  <div key={l.phone}>{v.lines.length > 1 ? `${l.phone}: ` : ""}{l.note ?? (l.registration ? REGISTRATION[l.registration] : "Not known yet")}</div>
                ))}</dd>
                <dt className="text-muted-foreground">Usage</dt><dd>{v.usage}</dd>
              </dl>
            </details>
            {v.canManage && (
              <div className="flex flex-wrap items-end gap-2 pt-1">
                {!v.connected && connectConfigured && <Button size="sm" disabled={pending} onClick={() => connect(v)}>Connect your Twilio account</Button>}
                {v.connected && v.method === "connect" && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor={`tc-num-${key(v)}`} className="text-xs">Number in that account to send from</Label>
                      <Input id={`tc-num-${key(v)}`} placeholder="+15551234567" inputMode="tel" value={numbers[key(v)] ?? ""}
                        onChange={(e) => setNumbers((m) => ({ ...m, [key(v)]: e.target.value }))} />
                    </div>
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => saveNumber(v)}>Use this number</Button>
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => checkRegistration(v)}>Check registration</Button>
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => disconnect(v)}>Disconnect</Button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {msg && <div role="status" className="text-sm text-muted-foreground">{msg}</div>}
    </>
  )
  if (bare) {
    // ONE DISCLOSURE, NAMED FOR THE PROVIDER (lane WG). On Settings the column now says one line ("Optional: use your own phone
    // or text provider account") and each provider sits behind its own disclosure, like "Other text providers — Telnyx or
    // Bandwidth" beside it. The heading "Telephone — your own Twilio account" above a row reading "Your own account" said one
    // thing twice; the summary names the provider and what it carries, and the row says whose account it is. Open when an
    // account is connected (what the person manages) or when Connect just returned an outcome to read.
    const anyConnected = views.some((v) => v.connected)
    return (
      <details open={anyConnected || !!outcome} className="rounded-lg border border-border" data-telephone-connect="bare">
        <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-vip-midnight">
          Twilio — calls and texts{anyConnected ? " (connected)" : ""}
        </summary>
        <div className="space-y-2 px-3 pb-3">{body}</div>
      </details>
    )
  }
  // gap-3: the Card's default gap-6 left a tall blank band under this one-line title (wave 159 round QZ, lane SD).
  return (
    <Card className="gap-3">
      <CardHeader className="pb-0">
        <CardTitle className="text-sm">Telephone — your own Twilio account</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{body}</CardContent>
    </Card>
  )
}

// TOMBSTONE (wave 159 round QZ, lane VT): the TWILIO option of this form is DELETED — it was the second Twilio credential
// form. SURVIVOR: TwilioByoCard (app/dashboard/admin/phone-settings/twilio-byo-card.tsx:37), whose row the phone path reads
// (lib/voice/twilio-tenancy.ts:90 resolveTenantTwilioCreds — every call, inbound text, number purchase and binding). The full
// reasoning is on the action's tombstone (app/actions/phone-connect.ts:21). Telnyx and Bandwidth stay: no other form takes them.
// A Twilio row saved here earlier is still listed below, and can be disconnected, never re-entered.
const PLATFORMS: Array<{ key: PhonePlatform; label: string; sidLabel: string }> = [
  { key: "telnyx", label: "Telnyx", sidLabel: "API Key" },
  { key: "bandwidth", label: "Bandwidth", sidLabel: "Account ID" },
]

export function PhoneConnectForm({ connected, scope }: { connected: Array<{ platform: string; fromNumber: string | null }>; scope?: "agent" | "brokerage" }) {
  const [platform, setPlatform] = useState<PhonePlatform>("telnyx")
  const [sid, setSid] = useState("")
  const [token, setToken] = useState("")
  const [from, setFrom] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const current = PLATFORMS.find((p) => p.key === platform)!
  const connectedFor = connected.find((c) => c.platform === platform)
  const olderTwilio = connected.find((c) => c.platform === "twilio")

  function connect() {
    setMsg(null)
    start(async () => {
      const res = await connectPhoneAction({ platform, accountSid: sid, authToken: token, fromNumber: from })
      setMsg(res.ok ? `Connected ${current.label}. Texts now go out on this line.` : `Not connected: ${res.error}`)
    })
  }
  function disconnect(which: PhonePlatform = platform) {
    const label = which === "twilio" ? "Twilio" : current.label
    start(async () => {
      const res = await disconnectPhoneAction(which)
      setMsg(res.ok ? `Disconnected ${label}.` : `Not disconnected: ${res.error}`)
    })
  }

  return (
    <Card className="gap-3">
      <CardHeader className="pb-0">
        <CardTitle className="text-sm flex items-center gap-2">
          Texts
          {connectedFor && <Badge variant="default">Connected · {connectedFor.fromNumber ?? current.label}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">Used for the AI assistant&apos;s texts. Every text still passes the consent and quiet-hours checks.</p>
        <p className="text-xs text-muted-foreground">
          {/* Lane TW (owner, Dec 22): agents and teams connect their OWN Twilio account through Twilio Connect on the
              Telephone card on this page; a brokerage may also type its credentials on the admin card. */}
          Twilio connects in one place: the Telephone card on this page (Connect your Twilio account)
          {scope === "brokerage"
            ? <>, or for the brokerage <a href="/dashboard/admin/phone-settings" className="font-medium underline underline-offset-2">Phone &amp; ISA Voice → Advanced → Bring your own Twilio</a></>
            : null}
          .
        </p>
        {olderTwilio && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs">
            <span>An older Twilio connection is saved here{olderTwilio.fromNumber ? ` (texts from ${olderTwilio.fromNumber})` : ""}. It can be disconnected, not changed.</span>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => disconnect("twilio")}>Disconnect Twilio</Button>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="pc-provider" className="text-xs">Phone provider</Label>
          <select
            id="pc-provider"
            className="w-full border rounded-md px-2 py-1.5 text-sm bg-background"
            value={platform}
            onChange={(e) => setPlatform(e.target.value as PhonePlatform)}
          >
            {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pc-sid" className="text-xs">{current.label} {current.sidLabel}</Label>
          <Input id="pc-sid" value={sid} onChange={(e) => setSid(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pc-token" className="text-xs">{current.label} auth token</Label>
          <Input id="pc-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pc-from" className="text-xs">Number to text from</Label>
          <Input id="pc-from" placeholder="+15551234567" value={from} onChange={(e) => setFrom(e.target.value)} inputMode="tel" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={connect}>{connectedFor ? "Update" : "Connect"}</Button>
          {connectedFor && <Button size="sm" variant="outline" disabled={pending} onClick={() => disconnect()}>Disconnect</Button>}
        </div>
        {msg && <div className="text-sm text-muted-foreground">{msg}</div>}
      </CardContent>
    </Card>
  )
}
