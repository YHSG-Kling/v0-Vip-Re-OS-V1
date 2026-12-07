import { DSARForm } from "./dsar-form"
import { CONSENT_WORDING_HELD_LABEL, CONSENT_WORDING_STORE, type ConsentWordingActivation } from "@/lib/kernel/compliance/consent-component"
import type { PrivacyNoticeResolution } from "@/lib/privacy/privacy-notice-evidence"

export const dynamic = "force-dynamic"
export const metadata = { title: "Privacy request — VIP RE OS" }

/**
 * WAVE 158 (158J): the page every consent component links to (ConsentBoxes → PRIVACY_NOTICE_HREF, "#notice"). It shows the ONE
 * approved, active privacy notice — or says plainly that none is approved yet — and the state of each consent wording the
 * platform holds (live, provider's own words, or held for owner / counsel approval). Nothing here is drafted on the page: the
 * notice is the approved template row, the wording states come from the one store and the owner's recorded approvals. A read that
 * fails renders as "could not be checked", never as approved.
 */
async function readNoticeState(): Promise<{ notice: PrivacyNoticeResolution; wording: ConsentWordingActivation[] }> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { resolveActivePrivacyNotice } = await import("@/lib/privacy/privacy-notice-evidence")
    const { resolveConsentWordingActivation } = await import("@/lib/kernel/compliance/require-contact-consent")
    const svc = createServiceClient()
    const notice = await resolveActivePrivacyNotice(svc)
    const wording = await Promise.all(CONSENT_WORDING_STORE.map((e) => resolveConsentWordingActivation(svc, e.key)))
    return { notice, wording }
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    return { notice: { state: "unreadable", error }, wording: [] }
  }
}

const WORDING_STATE_LABEL: Record<ConsentWordingActivation["state"], string> = {
  active: "Approved",
  held: CONSENT_WORDING_HELD_LABEL,
  live_predates_store: "In use (predates the approval record)",
  provider_verbatim: "The provider's own words, quoted as published",
}

export default async function DSARSubmissionPage() {
  const { notice, wording } = await readNoticeState()
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-2xl mx-auto p-6 py-12">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold">Privacy request</h1>
          <p className="text-muted-foreground text-sm mt-3">
            Under CCPA (California), CPRA, and GDPR (EU/UK), you have the right to know what
            personal information we hold, request a copy of it, ask for corrections, or have
            it deleted. You can also opt out of the sale or sharing of your information: once applied, your email and
            phone are left out of advertising audiences. If your browser sends a Global Privacy Control signal when you
            submit one of our forms that asks for your consent, the same opt-out is recorded. We respond within 45 days.
          </p>
        </div>
        <section id="notice" aria-labelledby="notice-title" className="mb-8 rounded-md border border-border bg-background p-4 text-sm" data-privacy-notice-state={notice.state}>
          <h2 id="notice-title" className="text-lg font-semibold">Privacy notice</h2>
          {notice.state === "active" ? (
            <>
              <p className="mt-1 text-muted-foreground">{notice.notice.name} — version {notice.notice.version}</p>
              {notice.notice.bodyText ? <div className="mt-3 whitespace-pre-wrap">{notice.notice.bodyText}</div> : null}
            </>
          ) : notice.state === "pending" ? (
            <p className="mt-1">{notice.label}. {notice.reason} You can still make a request below, or ask the brokerage you dealt with how it uses your information.</p>
          ) : (
            <p className="mt-1">The privacy notice could not be loaded just now. You can still make a request below.</p>
          )}
          {wording.length > 0 ? (
            <details className="mt-4">
              <summary className="cursor-pointer">Consent wording used on this platform</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {wording.map((w) => (
                  <li key={w.key} data-consent-wording={w.key} data-consent-wording-state={w.state}>
                    <span className="font-medium text-foreground">{w.key.replace(/_/g, " ")}</span>
                    {w.version ? ` (version ${w.version})` : ""} — {WORDING_STATE_LABEL[w.state]}
                    {w.state === "held" ? `: ${w.reason}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
        <DSARForm />
      </div>
    </div>
  )
}
