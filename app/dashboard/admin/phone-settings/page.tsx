import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getBrokeragePhoneSettings, getPhoneAllowanceStatusAction, getTenantPhoneMeterAction, getIsaVoiceConsentStatus } from "@/app/actions/phone-provisioning"
import { getVoiceUsageAction, getTwilioByoStatusAction, getTelephoneControlsAction } from "@/app/actions/voice-tenancy"
import { TwilioByoCard, TelephoneConnectCard } from "./twilio-byo-card"
import { AgentPortInCard, type PortInAgentOption } from "./agent-port-in-card"
import { GENERIC_VOICES } from "@/lib/voice/voice-resolver"
import { PhoneSettingsClient } from "./phone-settings-client"
import { Phone } from "lucide-react"
import { TIER_LABELS, isCanonicalTier } from "@/lib/kernel/tier-role-matrix"
import { getWebsiteTelephoneBoardAction } from "@/app/actions/settings/public-site-links"
import { presenceBuyTarget } from "@/lib/kernel/tenant-creation"

// Plain words (wave 159 round QZ, lane WE): "Platform-managed" named an arrangement, not what a person sees on the bill.
const CRED_TIER_LABEL: Record<string, string> = {
  byo: "Your own Twilio account",
  subaccount: "Through the platform's phone account (the brokerage has its own sub-account)",
  master: "Through the platform's phone account",
  unconfigured: "Not configured yet",
}

/** "2026-12" → "December 2026"; anything else is shown as given. */
function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym)
  if (!m) return ym
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
}
const n = (v: number) => v.toLocaleString("en-US")
/** The texts figure's source, said beside it: the inbox count (sent and received, every line), and — when the brokerage has no
 *  number of its own — why texts exist anyway. */
function textsSourceLine(texts: number, ownNumbers: number): string {
  const base = "Texts are counted from your inbox: every text sent or received at the brokerage this month, on any line."
  return texts > 0 && ownNumbers === 0
    ? `${base} The brokerage has no number of its own yet, so these ${n(texts)} were sent or received on other lines (an agent's own connected text account, for one).`
    : base
}

export const dynamic = "force-dynamic"
export const metadata = { title: "Phone & ISA Voice" }

export default async function PhoneSettingsPage({ searchParams }: { searchParams?: Promise<{ for?: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")
  const sp = await (searchParams ?? Promise.resolve(undefined))

  const settings = await getBrokeragePhoneSettings()
  if (!settings) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Brokerage settings unavailable.
      </div>
    )
  }

  const usageRes = await getVoiceUsageAction().catch(() => null)
  const allowanceRes = await getPhoneAllowanceStatusAction().catch(() => null)
  const allowanceStatus = allowanceRes?.success ? allowanceRes.status : null

  // INCLUDED-VS-OVERAGE METER (wave 26). The voice-usage strip above shows raw
  // spend; this shows it against what the plan BUNDLES — the difference between
  // "you made 340 minutes of calls" and "90 of those are billable". Nothing
  // rendered this before, so the bundle half of the phone bill was invisible to
  // the tenant paying it.
  const meterRes = await getTenantPhoneMeterAction().catch(() => null)
  const phoneMeter = meterRes?.success ? meterRes.meter : null

  // BYO Twilio (Multi-Location only) — the escape hatch had no UI at all, so
  // the one commercially-promised way off platform-managed telephony could not
  // be reached. The tier rule is enforced inside setTwilioByoCredsAction; this
  // only decides whether to RENDER the card. Tenants already carrying BYO creds
  // see it regardless of the tier read, so a plan change can never strand a
  // configured account with no way to look at or replace it.
  // Agent roster for the port-in card. getAgents() runs on the COOKIE client, so
  // RLS (agents_read_brokerage) scopes it to the caller's own brokerage — the
  // page never names a tenant. manuallyAddAgentPhone re-checks tenancy anyway.
  // getAgents now returns a DISCRIMINATED result: [] had to mean "no agents",
  // "you may not see the roster" and "the read was refused" all at once, and
  // supabase-js resolves a refused query so the caller could not tell them
  // apart. This page is admin-only, so the role gate it gained costs nothing
  // here; an unreadable roster simply yields no port-in options rather than a
  // silently empty picker that looks like a brokerage with no agents.
  const { getAgents } = await import("@/app/actions/agents")
  const rosterResult = await getAgents().catch(() => ({ ok: false as const, error: "roster unavailable" }))
  if (!rosterResult.ok) {
    console.error("[phone-settings] agent roster unavailable:", rosterResult.error)
  }
  const agentRows = rosterResult.ok ? rosterResult.agents : []
  const portInAgents: PortInAgentOption[] = (agentRows as any[])
    .map((a) => ({
      agentId: a?.id as string,
      // Identity lives on users (agents has no first_name/last_name/email).
      name: (a?.user?.name as string) || (a?.user?.email as string) || "Unnamed agent",
    }))
    .filter((a) => Boolean(a.agentId))

  // Wave 158 (158G, §9 #3): the ISA voice's REAL consent state, from the same gate the call routes run. A failed read
  // renders as "couldn't be checked" in the card — never as consented.
  const consentRes = await getIsaVoiceConsentStatus().catch((e: unknown) => ({ ok: false as const, error: String((e as Error)?.message ?? e) }))
  const isaVoiceConsent = consentRes.ok ? consentRes.status : null

  const byoRes = await getTwilioByoStatusAction().catch(() => null)
  // Lane TW: the brokerage's own Twilio account through Twilio Connect — the same card the agent and team lead use.
  const telephone = await getTelephoneControlsAction().catch(() => null)
  const brokerageTelephone = telephone?.ok ? telephone.views.filter((v) => v.owner === "brokerage") : []
  const byoConfigured = byoRes?.ok ? byoRes.configured : false
  // WHOSE NUMBER IS BEING BOUGHT (wave 159 round QZ, lane VB). Website and telephone settings sends the finance seat here with
  // ?for=<office|team|agent>:<id> ("Add a number" on that owner's row). The link is never trusted: it is honoured only when the
  // viewer's OWN board (the session's tenant, the kernel's reach) offers "buy_number" on that owner's line, and the name shown is
  // the board's. The purchase door re-checks the owner against the session's brokerage on the buy.
  const buyFor = sp?.for ? presenceBuyTarget(await getWebsiteTelephoneBoardAction().then((v) => (v.ok ? v.board : null)).catch(() => null), sp.for) : null
  const showByo = usageRes?.ok && (usageRes.planTier === "multi_location" || byoConfigured)

  // USAGE THIS MONTH — BELOW THE STEPS, ONE COLLAPSED LINE (wave 159 round QZ, lane WG). "Voice usage" and "Plan allowance" were
  // two cards of zeros and a paragraph about counting texts ABOVE step 1: at 390 "Get your main number" began two thirds down the
  // first screen. They are one disclosure after step 4 (the client places it), folded, not deleted — every figure is inside,
  // and the collapsed line still says whether anything is billed on top.
  // EACH FIGURE ONCE. The voice-usage strip and the meter read the SAME minutes and numbers (lib/billing/phone-plan-resolve.ts
  // loadTenantPhoneMeter takes both from loadVoiceUsage), and step 1's allowance counts the same active tenant_phone_numbers rows
  // (readTenantNumberProvisioning): "0 numbers", "0 / 100 numbers" and "0 of 100 included in use" were one count three times. The
  // number count is said in step 1, where a number is bought; here only when step 1 has no allowance to show. Minutes are said
  // against the plan when the meter is read, and bare only when it is not.
  // THE TEXTS METER, NAMED (lane WG): "8 / 100,000 texts" above "Texting not allowed yet" read as a contradiction — the meter
  // counts the inbox (texts sent or received, on any line: loadTenantPhoneMeter, messages of type sms), so it is labelled that.
  const hasMeter = !!(phoneMeter && meterRes?.success)
  const usageMonth = usageRes?.ok ? monthLabel(usageRes.usage.month) : hasMeter && meterRes?.success ? monthLabel(meterRes.month) : null
  const usage = (usageRes?.ok || hasMeter) ? (
    <details className="rounded-xl border bg-card px-4 shadow-sm" data-testid="phone-usage-month">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
        Usage this month{usageMonth ? ` — ${usageMonth}` : ""}
        {/* Honest zero: inside the bundle reads as "included", never as a blank. Honest unknown (wave 140J): overage units whose
            rate is not yet published show NO amount — never a guessed charge. */}
        {phoneMeter && (
          phoneMeter.overageTotalCents === null
            ? <span className="font-normal text-amber-800"> · Over the included allowance</span>
            : phoneMeter.overageTotalCents > 0
              ? <span className="font-normal tabular-nums text-amber-800"> · +${(phoneMeter.overageTotalCents / 100).toFixed(2)} overage</span>
              : <span className="font-normal text-slate-600"> · All usage included</span>
        )}
      </summary>
      <div className="space-y-4 pb-4 text-sm">
        {usageRes?.ok && (
          <div data-testid="phone-voice-usage">
            <p className="font-semibold">Calls</p>
            <p className="text-slate-600">Phone account: {CRED_TIER_LABEL[usageRes.credTier] ?? usageRes.credTier}. Every AI call is counted here.</p>
            <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
              <div className="flex gap-1.5"><dt className="text-slate-600">Calls</dt><dd className="font-semibold tabular-nums">{n(usageRes.usage.callCount)}</dd></div>
              {!hasMeter && <div className="flex gap-1.5"><dt className="text-slate-600">Minutes</dt><dd className="font-semibold tabular-nums">{n(usageRes.usage.minutes)}</dd></div>}
              {!hasMeter && !allowanceStatus && <div className="flex gap-1.5"><dt className="text-slate-600">Numbers</dt><dd className="font-semibold tabular-nums">{n(usageRes.usage.activeNumbers)}</dd></div>}
              <div className="flex gap-1.5"><dt className="text-slate-600">Call charges</dt><dd className="font-semibold tabular-nums">${(usageRes.usage.totalCostCents / 100).toFixed(2)}</dd></div>
            </dl>
          </div>
        )}
        {phoneMeter && meterRes?.success && (
          <div data-testid="phone-plan-allowance">
            <p className="font-semibold">Plan allowance{usageRes?.ok && usageRes.usage.month === meterRes.month ? "" : ` — ${monthLabel(meterRes.month)}`}</p>
            {/* The plan named in words (it printed "multi location", the key with its underscore swapped out). */}
            <p className="text-slate-600">What your {isCanonicalTier(meterRes.tier) ? TIER_LABELS[meterRes.tier] : "current"} plan includes, and what is billed on top.</p>
            <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
              <div className="flex gap-1.5"><dt className="text-slate-600">Minutes</dt><dd><span className="font-semibold tabular-nums">{n(phoneMeter.voiceMinutes)}</span><span className="text-slate-600"> of {n(phoneMeter.includedVoiceMinutes)} included</span></dd></div>
              <div className="flex gap-1.5"><dt className="text-slate-600">Texts sent or received</dt><dd><span className="font-semibold tabular-nums">{n(phoneMeter.smsSegments)}</span><span className="text-slate-600"> of {n(phoneMeter.includedSmsSegments)} included</span></dd></div>
              {!allowanceStatus && <div className="flex gap-1.5"><dt className="text-slate-600">Numbers</dt><dd><span className="font-semibold tabular-nums">{n(phoneMeter.activeNumbers)}</span><span className="text-slate-600"> of {n(phoneMeter.includedNumbers)} included</span></dd></div>}
            </dl>
            {/* Where the text count comes from (wave 159 round QZ, lane SD): lib/billing/phone-plan-resolve.ts loadTenantPhoneMeter
                counts the brokerage's inbox (messages, type sms, this month) — sent AND received, on every line. "8 texts used"
                beside "no number yet" read as a contradiction; the count is real, so it is labelled, never zeroed. */}
            <p className="mt-1 text-slate-600" data-testid="phone-meter-texts-source">
              {textsSourceLine(phoneMeter.smsSegments, phoneMeter.activeNumbers)}
            </p>
            {phoneMeter.overageTotalCents === null && (
              <p className="mt-1 text-amber-800">The price for usage beyond the plan is not published yet; nothing has been billed for it.</p>
            )}
          </div>
        )}
      </div>
    </details>
  ) : null

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6">
      {/* Wave 159 (lane R4): the title and its scope first, then one numbered path — one column width. Lane WG: the steps come
          first; this month's usage follows them (see `usage` above). */}
      <header>
        {/* One title on screen (lane WE): the shell's top bar prints "Phone & ISA Voice" at every width, so the page's own heading
            printed it a second time directly below. The heading stays for screen readers and the document outline (sr-only);
            the halted-registration notification still points at it word for word (test:wave159-r4 E6). */}
        <h1 className="sr-only">
          <Phone className="h-6 w-6 text-blue-600" aria-hidden="true" />
          Phone &amp; ISA Voice
        </h1>
        {/* The brokerage named in the content column, not only in the sidebar (wave 159 round QZ, lane VB) — the session's own
            brokerage, read beside its phone settings (getBrokeragePhoneSettings). One sentence (lane WG): it listed the four step
            headings in a run-on line directly above the same four headings. */}
        <p className="text-sm text-slate-700" data-testid="phone-settings-scope">
          For the whole of {settings.brokerageName ?? "your brokerage"}: set up the phone in four steps.
        </p>
      </header>
      {/* Wave 83D: pick a local number or port yours — registration follows automatically. The client places it as step 1;
          your own Twilio account and binding a number you already own to an agent go under Advanced (wave 159, lane R4). */}
      <PhoneSettingsClient
        initialSettings={settings} genericVoices={GENERIC_VOICES} allowanceStatus={allowanceStatus} isaVoiceConsent={isaVoiceConsent}
        portInAgents={portInAgents} buyFor={buyFor} usage={usage}
        advanced={
          // Keys: React Flight sends this fragment's children as a LIST, and the client logged "Each child in a list should have a
          // unique key prop … passed a child from PhoneSettingsPage" on every load (wave 159 round QZ, lane SD).
          <>
            {showByo && (
              <TwilioByoCard
                key="byo-twilio"
                initialConfigured={byoConfigured}
                initialSidLast4={byoRes?.ok ? byoRes.accountSidLast4 : null}
              />
            )}
            {telephone?.ok && brokerageTelephone.length > 0 && (
              <TelephoneConnectCard key="twilio-connect" views={brokerageTelephone} connectConfigured={telephone.connectConfigured} notSetUpMessage={telephone.notSetUpMessage} />
            )}
            <AgentPortInCard key="agent-port-in" agents={portInAgents} />
          </>
        }
      />
    </div>
  )
}
