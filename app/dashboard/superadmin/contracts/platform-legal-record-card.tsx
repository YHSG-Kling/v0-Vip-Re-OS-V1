"use client"

// LEGAL r4 (P1, P2.5) — the platform company's legal record, kept apart from the brand kit: the registered name, the entity type
// and state, where legal notices go, the state of organization, the main-office county and the federal court. These fill the
// platform's fields in every platform agreement. Superadmin only, after a fresh sign-in (app/actions/superadmin/
// platform-legal-record.ts); a change is recorded with its old and new value, and every approved version that names a changed
// value stops binding until it is approved again below.

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { setPlatformLegalRecordAction } from "@/app/actions/superadmin/platform-legal-record"
import { PLATFORM_LEGAL_RECORD_KEYS, PLATFORM_LEGAL_RECORD_LABELS, type PlatformLegalRecord } from "@/lib/platform/platform-legal-record"

export function PlatformLegalRecordCard({ initialRecord, initialReadAt }: { initialRecord: PlatformLegalRecord; initialReadAt: string | null }) {
  const [saved, setSaved] = useState<PlatformLegalRecord>(initialRecord)
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(PLATFORM_LEGAL_RECORD_KEYS.map((k) => [k, initialRecord[k] ?? ""])))
  const [readAt, setReadAt] = useState<string | null>(initialReadAt)
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const save = () => startTransition(async () => {
    const change: Partial<Record<keyof PlatformLegalRecord, string | null>> = {}
    for (const k of PLATFORM_LEGAL_RECORD_KEYS) if ((draft[k] ?? "").trim() !== (saved[k] ?? "")) change[k] = (draft[k] ?? "").trim() || null
    const r = await setPlatformLegalRecordAction({ change, readAt })
    if (!r.ok) { setMessage({ tone: "error", text: r.error }); return }
    setSaved(r.record); setReadAt(r.updatedAt)
    setDraft(Object.fromEntries(PLATFORM_LEGAL_RECORD_KEYS.map((k) => [k, r.record[k] ?? ""])))
    setMessage({ tone: "ok", text: r.changed.length
      ? `Saved: ${r.changed.map((c) => PLATFORM_LEGAL_RECORD_LABELS[c.key].replace(/ \(.*$/, "").toLowerCase()).join(", ")}. Every approved version that names a changed value no longer binds anyone until it is approved again.`
      : "Nothing changed — the record already holds these values." })
  })

  return (
    <section className="rounded border p-4 space-y-3">
      <div>
        <h2 className="text-lg font-semibold">The company&rsquo;s legal record</h2>
        <p className="text-xs text-muted-foreground mt-1">
          These facts fill the platform&rsquo;s own fields in every platform agreement. A field left empty stays a blank, and an agreement
          that needs it binds no one. Changing a value makes every approved version that names it stop binding until it is approved again.
        </p>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {PLATFORM_LEGAL_RECORD_KEYS.map((k) => (
          <label key={k} className="text-xs space-y-1">
            <span className="block font-medium">{PLATFORM_LEGAL_RECORD_LABELS[k]}</span>
            <input className="w-full rounded border px-2 py-1 text-xs" value={draft[k] ?? ""} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} disabled={pending} />
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save the legal record"}</Button>
        {message && <p className={`text-xs ${message.tone === "ok" ? "text-emerald-700" : "text-red-700"}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
      </div>
    </section>
  )
}
