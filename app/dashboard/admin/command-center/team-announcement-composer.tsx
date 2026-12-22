"use client"

/**
 * TeamAnnouncementComposer — "Announce to my team" on the Command Center.
 *
 * WHY THIS HOME: the Command Center is the tenancy PRINCIPAL's governance seat
 * (the page itself gates entry with the same tier-parity principal rule the
 * server action enforces — broker/admin, solo agent on solo tier, team lead on
 * team tier). An internal announcement is a governance act from that seat, not
 * a roster-management task, so it lives here rather than on the users page.
 *
 * IN-APP ONLY: delivery is notifyBrokerageAgentsAction — one notifications row
 * per active agent/staff user in the in-app rail. Never email/SMS.
 *
 * AUDIENCE (wave 159 round QZ, lane QQ): the choices come from the server
 * (listAnnouncementTeamsAction), which asks the SAME rule the send applies —
 * "Whole brokerage" only for a seat that oversees every office, and only the
 * teams inside the sender's reach (a team lead: the teams they lead; an office
 * broker: their offices' teams). It used to offer every seat "Whole brokerage"
 * and every team of the tenant, which the send then refused or rewrote.
 * Wave 159 round QZ, lane FA: the server also lists the OFFICES the sender
 * oversees (an office broker's own office, every office for the owner) and
 * names the viewer's own scope as `defaultAudience`, which is selected first —
 * an office broker starts on their office, a team lead on their team, the
 * owner on the whole brokerage. Each choice's value says its kind
 * ("brokerage", "office:<id>", "team:<id>"); the send is judged again by the
 * server, which stays the authority.
 */

import { useEffect, useId, useState } from "react"
import {
  notifyBrokerageAgentsAction,
  draftTeamAnnouncementAction,
  listAnnouncementTeamsAction,
} from "@/app/actions/communications"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Megaphone, Sparkles, Loader2 } from "lucide-react"

type Audience = { value: string; label: string }

export function TeamAnnouncementComposer() {
  const fieldId = useId()
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium")
  const [scope, setScope] = useState<string>("") // "brokerage" | "office:<id>" | "team:<id>" — "" until the server says what may be addressed
  const [audiences, setAudiences] = useState<Audience[] | null>(null)
  const [audienceError, setAudienceError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    listAnnouncementTeamsAction()
      .then((r) => {
        if (!r.ok) { setAudiences([]); setAudienceError(r.error ?? "Who you can announce to could not be read right now."); return }
        const list: Audience[] = [
          ...(r.brokerage ? [{ value: "brokerage", label: "Whole brokerage" }] : []),
          ...(r.offices ?? []).map((o) => ({ value: `office:${o.id}`, label: `Office — ${o.name}` })),
          ...(r.teams ?? []).map((t) => ({ value: `team:${t.id}`, label: `Team — ${t.name}` })),
        ]
        setAudiences(list)
        // The viewer's own scope first (the server names it); else the first choice the server listed.
        setScope(list.find((a) => a.value === r.defaultAudience)?.value ?? list[0]?.value ?? "")
      })
      .catch(() => { setAudiences([]); setAudienceError("Who you can announce to could not be read right now.") })
  }, [])

  async function handleDraft() {
    setDrafting(true)
    setResult(null)
    try {
      const r = await draftTeamAnnouncementAction({ subject, body })
      if (r.ok) {
        if (r.subject) setSubject(r.subject)
        if (r.body) setBody(r.body)
      } else {
        setResult({ ok: false, message: r.error ?? "Draft failed" })
      }
    } catch {
      setResult({ ok: false, message: "Draft failed" })
    } finally {
      setDrafting(false)
    }
  }

  async function handleSend() {
    setSending(true)
    setResult(null)
    try {
      const r = await notifyBrokerageAgentsAction({
        subject,
        body,
        priority,
        scope: scope.startsWith("office:") ? "office" : scope.startsWith("team:") ? "team" : "brokerage",
        teamId: scope.startsWith("team:") ? scope.slice("team:".length) : null,
        officeId: scope.startsWith("office:") ? scope.slice("office:".length) : null,
      })
      if (r.ok) {
        setResult({
          ok: true,
          message: `Announced to ${r.notified} ${r.notified === 1 ? "person" : "people"}${r.scope === "team" ? " on the team" : r.scope === "office" ? " in the office" : " in the brokerage"} — in-app rail only.`,
        })
        setSubject("")
        setBody("")
        setPriority("medium")
      } else {
        setResult({ ok: false, message: r.error ?? "Send failed" })
      }
    } catch {
      setResult({ ok: false, message: "Send failed" })
    } finally {
      setSending(false)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-primary" />
          Announce to my team
        </CardTitle>
        <CardDescription className="text-xs">
          One in-app notification to everyone in the audience below. Never email or SMS.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div>
          {/* Each Label is TIED to its field (htmlFor → id). Unbound, the four labels were text beside the fields, and the
              fields were announced by their placeholder or their current value — "Medium, combobox" (wave 159 lane ZP). */}
          <Label htmlFor={`${fieldId}-subject`} className="text-xs">Subject</Label>
          <Input
            id={`${fieldId}-subject`}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Friday sales meeting moved to 9am"
            maxLength={200}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor={`${fieldId}-message`} className="text-xs">Message</Label>
          <Textarea
            id={`${fieldId}-message`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="What does the team need to know?"
            rows={3}
            maxLength={460}
            className="mt-1"
          />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label htmlFor={`${fieldId}-priority`} className="text-xs">Priority</Label>
            <Select value={priority} onValueChange={(v) => setPriority(v as "low" | "medium" | "high")}>
              <SelectTrigger id={`${fieldId}-priority`} className="mt-1 h-8 w-[110px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {audiences && audiences.length > 1 && (
            <div>
              <Label htmlFor={`${fieldId}-audience`} className="text-xs">Audience</Label>
              <Select value={scope} onValueChange={setScope}>
                <SelectTrigger id={`${fieldId}-audience`} className="mt-1 h-8 w-full min-w-[190px] text-xs sm:w-auto">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {audiences.map((a) => (
                    <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {audiences && audiences.length === 1 && (
            <div>
              <p id={`${fieldId}-audience`} className="text-xs font-medium leading-none">Audience</p>
              <p aria-labelledby={`${fieldId}-audience`} className="mt-1 flex h-9 items-center text-xs text-muted-foreground">{audiences[0].label}</p>
            </div>
          )}
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              className="min-h-touch md:min-h-0 gap-1.5 text-xs"
              disabled={drafting || (!subject.trim() && !body.trim())}
              onClick={handleDraft}
              title="Polish in your brand voice — your own words stand if the AI is unavailable"
            >
              {drafting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Polish with AI
            </Button>
            <Button
              size="sm"
              className="min-h-touch md:min-h-0 gap-1.5 text-xs"
              disabled={sending || !scope || !subject.trim() || !body.trim()}
              onClick={handleSend}
            >
              {sending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Announce
            </Button>
          </div>
        </div>
        {audiences && audiences.length === 0 && (
          <p className="text-xs text-muted-foreground">{audienceError ?? "There is no one you can announce to from this seat."}</p>
        )}
        {result && (
          <p className={result.ok ? "text-xs text-emerald-700" : "text-xs text-red-600"}>{result.message}</p>
        )}
      </CardContent>
    </Card>
  )
}
