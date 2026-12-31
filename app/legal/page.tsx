// app/legal/page.tsx — /legal (public; classifyProxyPath reads it as an open route, no sign-in)
//
// THE DISPLAYED COPYRIGHT + LICENSING NOTICE (wave 144, lane 144H; owner ruling 18: "copyright/licensing prohibitions for
// this platform must be DISPLAYED (notice/terms) so no one can copy it"). The text is the ONE notice in
// lib/branding/platform-rights-notice.ts; the holder's name is the platform's product brand (platform_settings.product_brand
// — never hardcoded, the app's name is still a setting). An unreadable brand falls back to the brand kit's default name.
//
// WAVE 159 (lane 159L resumed) — THE SUBSCRIBER LEGAL DOCUMENTS, by exact version. `?document=<key>&version=<label>` renders that
// one version (the sign-up boxes and the re-acceptance banner link here, lib/legal/subscription-agreement.ts legalDocumentHref);
// any other version answers "not published here", never a neighboring text. The words come from the ONE generated module
// (lib/legal/platform-legal-texts.generated.ts) through loadLegalDocumentState, which also says whether each version binds.
// PUBLICATION IS HELD: where a binding version is required (production) an unapproved version is NOT shown as published — the
// page says it is not yet in force; elsewhere (preview, local) the draft renders under its draft label. The publish switch is the
// existing approval record (an approved + active platform_contract_templates row for the exact version and fingerprint); the
// flip procedure is the 00 index of the document set.
//
// EARLIER VERSIONS (review of d415cee67, P2): every earlier version in the published record whose words the generator kept
// (lib/legal/platform-legal-previous-texts.generated.ts) is listed under "Previous versions" and opens at the same
// `?document=&version=` address, labeled "Previous version — no longer current". Under the publication hold (production) only an
// earlier version that was APPROVED is listed — an unapproved draft is never published there, current or earlier.

import ReactMarkdown from "react-markdown"
import { platformRightsNotice, type PlatformRightsNotice } from "@/lib/branding/platform-rights-notice"
import { DEFAULT_PRODUCT_BRAND, loadProductBrand } from "@/lib/platform/product-brand"

export const dynamic = "force-dynamic"
export const metadata = { title: "Legal documents and copyright notice" }

async function productName(): Promise<string> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    return (await loadProductBrand(createServiceClient())).name
  } catch {
    return DEFAULT_PRODUCT_BRAND.name
  }
}

type LegalModule = typeof import("@/lib/legal/subscription-agreement")
type LegalState = Awaited<ReturnType<LegalModule["loadLegalDocumentState"]>>
type PreviousState = Awaited<ReturnType<LegalModule["loadPreviousLegalVersions"]>>

/** The document set as it stands, or the reason it cannot be shown (never a guess). */
async function legalDocuments(): Promise<{ legal: LegalModule; state: LegalState; previous: PreviousState } | null> {
  try {
    const [legal, { createServiceClient }] = await Promise.all([import("@/lib/legal/subscription-agreement"), import("@/lib/supabase/service")])
    const svc = createServiceClient()
    const [state, previous] = await Promise.all([legal.loadLegalDocumentState(svc), legal.loadPreviousLegalVersions(svc)])
    return { legal, state, previous }
  } catch {
    return null
  }
}

/** A blank the owner still has to fill, in words: [[EFFECTIVE_DATE]] → "[to be decided: effective date]". Legal r3b: the platform
 *  operator's fields are filled first from its record (lib/legal/subscription-agreement.ts fillLegalRunTimeFields — the one filler);
 *  what is left is a field filled from the reader's own account when they accept, or a business term not yet decided. */
function readableBlanks(text: string): string {
  return text.replace(/\[\[([A-Z0-9_]+)\]\]/g, (_m, v: string) => `[to be decided: ${v.toLowerCase().replace(/_/g, " ")}]`)
}

export default async function LegalNoticePage({ searchParams }: { searchParams?: Promise<{ document?: string; version?: string }> }) {
  const params = (await searchParams) ?? {}
  const [name, loaded] = await Promise.all([productName(), legalDocuments()])
  const notice: PlatformRightsNotice = platformRightsNotice({ holder: name, product: name, year: new Date().getUTCFullYear() })
  const state = loaded?.state ?? null
  const legal = loaded?.legal ?? null
  const docs = state?.ok ? state.documents : []
  // Published = binding, or (where binding is not required) the labeled draft. In production a draft is never shown as published.
  const published = docs.filter((d) => d.binding || !state?.bindingRequired)
  const asked = typeof params.document === "string" ? params.document : null
  const askedVersion = typeof params.version === "string" ? params.version : null
  const selected = asked ? published.find((d) => d.key === asked && d.versionLabel === askedVersion) ?? null : null
  // Earlier versions under the same publication rule: an unapproved one is not published where a binding version is required.
  const earlier = loaded?.previous?.ok && legal ? legal.listablePreviousVersions(loaded.previous.versions, state?.bindingRequired) : []
  const earlierSelected = asked && !selected ? earlier.find((p) => p.key === asked && p.versionLabel === askedVersion) ?? null : null
  const allBinding = docs.length > 0 && docs.every((d) => d.binding)
  const responsibility = (key: string): string[] => {
    if (!legal) return []
    const platform = legal.resolvePrivacyController({ kind: "platform" })
    const tenant = legal.resolvePrivacyController({ kind: "tenant", brokerageName: null }).sentence
    if (key === "consumer_privacy_notice") return [tenant, "This is the notice a brokerage publishes on its own website; there, the brokerage is named."]
    if (key === "data_processing_addendum") return [tenant, `For your own subscriber account, ${platform.controller} is responsible for the information it keeps about you.`]
    return [platform.sentence]
  }
  const company = legal ? legal.resolvePrivacyController({ kind: "platform" }).controller : null

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-12">
        {asked && (
          <section id="document" aria-labelledby="document-title" className="space-y-5 text-slate-800">
            {selected && legal ? (
              <>
                <h1 id="document-title" className="text-3xl font-bold">{selected.title}</h1>
                <div className={`rounded-md border p-4 text-sm space-y-1 ${selected.binding ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`} data-legal-status={selected.binding ? "approved" : "draft"}>
                  <p className="font-semibold">{selected.binding ? "Approved version" : legal.LEGAL_DRAFT_STATUS_LABEL}</p>
                  <p>{selected.bindingReason}</p>
                  <p className="text-slate-600">Version {selected.versionLabel} · Document ID {selected.documentId}</p>
                  <p className="text-slate-600 break-all">Text fingerprint (SHA-256): <span className="font-mono text-xs">{selected.sha256}</span></p>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-4 text-sm space-y-1">
                  <p className="font-semibold">Who is responsible</p>
                  {responsibility(selected.key).map((s) => <p key={s}>{s}</p>)}
                  <p className="text-slate-600">{company} is the company that provides the software. The product is offered under the name {name}.</p>
                </div>
                <article className="space-y-3 leading-relaxed [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:mt-6 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mt-1 [&_blockquote]:border-l-4 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600">
                  <ReactMarkdown>{readableBlanks(legal ? legal.fillLegalRunTimeFields(selected.text, selected.key, state?.ok ? state.platformValues ?? {} : {}).text : selected.text)}</ReactMarkdown>
                </article>
              </>
            ) : earlierSelected ? (
              <>
                <h1 id="document-title" className="text-3xl font-bold">{earlierSelected.title}</h1>
                <div className="rounded-md border border-slate-300 bg-slate-100 p-4 text-sm space-y-1" data-legal-status="previous">
                  <p className="font-semibold">Previous version — no longer current</p>
                  <p>{earlierSelected.approved
                    ? "This version was approved and was in force until it was replaced. It still governs anyone who accepted it and has not accepted a later version."
                    : "This version was never approved, so it did not bind anyone. It is kept here so anyone who saw it can read its exact words."}</p>
                  <p className="text-slate-600">Version {earlierSelected.versionLabel} · Document ID {earlierSelected.documentId}</p>
                  <p className="text-slate-600 break-all">Text fingerprint (SHA-256): <span className="font-mono text-xs">{earlierSelected.sha256}</span></p>
                </div>
                <article className="space-y-3 leading-relaxed [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:mt-6 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mt-1 [&_blockquote]:border-l-4 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600">
                  <ReactMarkdown>{readableBlanks(earlierSelected.text)}</ReactMarkdown>
                </article>
              </>
            ) : (
              <>
                <h1 id="document-title" className="text-2xl font-bold">That version is not published here</h1>
                <p>
                  {state?.ok && state.bindingRequired && docs.some((d) => d.key === asked && d.versionLabel === askedVersion)
                    ? `This version is not yet in force, so it is not published here. It binds no one until ${company ?? "the company that provides the software"} records its approval of the exact words.`
                    : "No document with that name and version is published on this page. The documents that are published are listed below."}
                </p>
              </>
            )}
          </section>
        )}

        <section id="documents" aria-labelledby="documents-title" className="space-y-4 text-slate-800">
          <h2 id="documents-title" className="text-2xl font-bold">Subscriber legal documents</h2>
          {!state || !state.ok || !legal ? (
            <p role="status">The legal documents could not be verified right now, so none is shown. Please try again later.</p>
          ) : published.length === 0 ? (
            <p role="status">These documents are not yet in force. Nothing here binds anyone until {company} records its approval of the exact words.</p>
          ) : (
            <>
              {!allBinding && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">The wording of these documents has been cleared, and they are not yet in force. Each is labeled with its status; a version binds no one until {company} records its approval.</p>}
              <ul className="divide-y rounded-md border bg-white">
                {published.map((d) => (
                  <li key={d.key} className="p-3 text-sm">
                    <a href={legal.legalDocumentHref(d)} className="font-medium underline underline-offset-2">{d.title}</a>
                    <span className="block text-slate-600">Version {d.versionLabel} · Document ID {d.documentId} · {d.binding ? "Approved version" : legal.LEGAL_DRAFT_STATUS_LABEL}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section id="previous-versions" aria-labelledby="previous-versions-title" className="space-y-3 text-slate-800">
          <h2 id="previous-versions-title" className="text-xl font-bold">Previous versions</h2>
          {!loaded?.previous?.ok ? (
            <p role="status" className="text-sm">The earlier versions could not be verified right now, so none is shown. Please try again later.</p>
          ) : earlier.length === 0 ? (
            <p className="text-sm text-slate-600">{state?.bindingRequired ? "No earlier version has been in force." : "There is no earlier version."}</p>
          ) : (
            <ul className="divide-y rounded-md border bg-white">
              {earlier.map((p) => (
                <li key={`${p.key}:${p.versionLabel}:${p.sha256}`} className="p-3 text-sm">
                  <a href={p.href} className="font-medium underline underline-offset-2">{p.title}</a>
                  <span className="block text-slate-600">Version {p.versionLabel} · Document ID {p.documentId} · {p.approved ? "Previous version — was in force" : "Previous version — never in force"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section id="copyright" aria-labelledby="copyright-title" className="space-y-5 text-slate-800">
          <h2 id="copyright-title" className="text-3xl font-bold">{notice.title}</h2>
          <p className="font-medium">{notice.copyrightLine}</p>
          {notice.intro.map((p) => <p key={p} className="leading-relaxed">{p}</p>)}
          <div>
            <p className="font-medium">Unless a written agreement with {name} expressly allows it, you may not:</p>
            <ul className="list-disc pl-6 mt-2 space-y-1">
              {notice.prohibited.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </div>
          {notice.closing.map((p) => <p key={p} className="leading-relaxed">{p}</p>)}
          <p className="text-xs text-slate-500">Notice version {notice.version}.</p>
        </section>
        <footer className="border-t pt-4 text-xs text-slate-500">{notice.footerLine}</footer>
      </div>
    </main>
  )
}
