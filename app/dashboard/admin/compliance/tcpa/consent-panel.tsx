"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"
import { ShieldCheck, Loader2, Phone } from "lucide-react"
import { recordContactConsentAction } from "@/app/actions/tcpa-compliance"
// The ONE seam's words and methods (pure module) — the same sentence every door that records an attestation shows.
import { STAFF_ATTESTATION_LIMIT, STAFF_ATTESTATION_METHODS } from "@/lib/contact-pipeline/staff-consent-attestation"

export interface MissingConsentContact {
  id: string
  name: string
  phone: string | null
}

interface Draft { how: string; on: string; ref: string; note: string }
const EMPTY: Draft = { how: "", on: "", ref: "", note: "" }

/**
 * The contacts that are reachable by phone but have NO consent of their own on file (so automated and marketing texts and calls
 * to them are blocked by the gate). WAVE 159 (lane 159E1, review R2D-01): what staff record here is THEIR ATTESTATION that the
 * person agreed — how, when, and where the written record is — never the person's consent. It used to be "Record consent", which
 * set the contact's consent flag and stamped the public check-box wording the person never saw. It now unlocks nothing that needs
 * the person's own consent, and the panel says so before anyone clicks.
 */
export function ConsentPanel({ initialMissing }: { initialMissing: MissingConsentContact[] }) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [attested, setAttested] = useState<Record<string, boolean>>({})
  const today = new Date().toISOString().slice(0, 10)
  const draft = (id: string) => drafts[id] ?? EMPTY
  const edit = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? EMPTY), ...patch } }))

  async function record(contactId: string) {
    const d = draft(contactId)
    if (!d.how || !d.on) {
      toast.error("Say how and on what date the person agreed — both are required.")
      return
    }
    setBusyId(contactId)
    try {
      const res = await recordContactConsentAction({
        contactId,
        consented: true,
        obtainedHow: d.how,
        obtainedOn: d.on,
        artifactRef: d.ref.trim() || undefined,
        note: d.note.trim() || undefined,
      })
      if (res.success) {
        toast.success("Attestation recorded", { description: res.notice ?? STAFF_ATTESTATION_LIMIT })
        setAttested((a) => ({ ...a, [contactId]: true }))
      } else {
        toast.error(res.error ?? "Could not record the attestation")
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          Record a staff attestation
        </CardTitle>
        <CardDescription className="text-xs">
          Contacts with a phone but no consent of their own on file — automated and marketing texts and calls to them are
          blocked. If the person told you, or signed something, saying they agree to be contacted, you can record that here:
          how they agreed, the date, and where the written record is kept. {STAFF_ATTESTATION_LIMIT}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {initialMissing.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Every phone-reachable contact has consent of their own on file.
          </p>
        ) : (
          <div className="divide-y">
            {initialMissing.map((c) => {
              const d = draft(c.id)
              return (
                <div key={c.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{c.name || "Unnamed contact"}</p>
                    {c.phone && (
                      <p className="text-xs text-muted-foreground font-mono flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {c.phone}
                      </p>
                    )}
                  </div>
                  {attested[c.id] ? (
                    <p className="text-xs text-amber-800">
                      Attestation on file — this is not the person&apos;s own consent, so automated and marketing texts and calls stay blocked.
                    </p>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                      <select
                        aria-label="How the person agreed"
                        value={d.how}
                        onChange={(e) => edit(c.id, { how: e.target.value })}
                        className="h-8 rounded-md border bg-background px-2 text-xs sm:w-56"
                      >
                        <option value="">How did they agree?</option>
                        {Object.entries(STAFF_ATTESTATION_METHODS).map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                      <Input
                        type="date"
                        aria-label="The date they agreed"
                        value={d.on}
                        max={today}
                        onChange={(e) => edit(c.id, { on: e.target.value })}
                        className="h-8 text-xs sm:w-40"
                      />
                      <Input
                        value={d.ref}
                        onChange={(e) => edit(c.id, { ref: e.target.value })}
                        placeholder="Where the signed form is kept (optional)"
                        className="h-8 text-xs sm:w-56"
                      />
                      <Input
                        value={d.note}
                        onChange={(e) => edit(c.id, { note: e.target.value })}
                        placeholder="Note (optional)"
                        className="h-8 text-xs sm:w-48"
                      />
                      <Button size="sm" onClick={() => record(c.id)} disabled={busyId === c.id || !d.how || !d.on}>
                        {busyId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Record attestation"}
                      </Button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
