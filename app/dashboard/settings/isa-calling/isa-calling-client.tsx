"use client"

import { useState, useTransition } from "react"
import {
  Phone,
  Plus,
  Trash2,
  PhoneCall,
  PhoneIncoming,
  PhoneForwarded,
  Loader2,
  Check,
  X,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog"
import {
  createIsaPhoneNumber,
  deleteIsaPhoneNumber,
  toggleIsaPhoneNumber,
  type PhoneNumberRow,
} from "@/app/actions/isa-phone-numbers"
import { saveAIISASettings } from "@/app/actions/ai-isa-settings"
import type { IsaCapability, IsaCapabilityDescriptor } from "@/lib/ai-isa/settings-types"
import { ShieldCheck, ShieldAlert, ShieldX } from "lucide-react"

interface DutyAgent {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
}

interface Props {
  brokerageId: string
  phoneNumbers: PhoneNumberRow[]
  dutyAgent: DutyAgent | null
  currentUserRole: string | null
  capabilityCatalog: IsaCapabilityDescriptor[]
  enabledCapabilities: IsaCapability[]
  /** The stored choice (owner ruling B7: the DEFAULT is off — the arbiter's routine follow-up sends without a click). */
  requireBrokerApproval: boolean
}

// Only the two sources this OS produces. The list used to offer VAPI Native,
// Vonage and Call Forwarding — a retired provider, a carrier with no
// integration, and a mode nothing implements (inbound resolves by the digits of
// OUR numbers, and a forwarded row holds someone else's).
const NUMBER_SOURCE_LABELS: Record<string, string> = {
  byoc_twilio: "Your own Twilio number",
  ported: "Ported in (an existing number moved to Twilio)",
}

const DEPARTMENTS = [
  { value: "sales_isa", label: "Sales / ISA" },
  { value: "transaction_coordinator", label: "Transaction Coordinator" },
  { value: "showings", label: "Showings" },
  { value: "front_desk", label: "Front Desk" },
  { value: "main", label: "Main Line" },
]

export function IsaCallingClient(props: Props) {
  const { brokerageId, phoneNumbers: initialNumbers, dutyAgent, capabilityCatalog, enabledCapabilities: initialEnabledCapabilities } = props
  const [isPending, startTransition] = useTransition()
  const [numbers, setNumbers] = useState(initialNumbers)
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enabledCapabilities, setEnabledCapabilities] = useState<Set<IsaCapability>>(
    new Set(initialEnabledCapabilities)
  )
  const [requireApproval, setRequireApproval] = useState(props.requireBrokerApproval)
  const [approvalNote, setApprovalNote] = useState<string | null>(null)

  // The broker's own switch (wave 153, owner ruling B7). The server's verdict is shown — no optimistic success: a refused save
  // puts the switch back and says so.
  function handleToggleApproval(next: boolean) {
    setApprovalNote(null)
    setRequireApproval(next)
    startTransition(async () => {
      const r = await saveAIISASettings(brokerageId, { require_broker_approval: next })
      if (!r.success) {
        setRequireApproval(!next)
        setApprovalNote("That change could not be saved, so nothing changed. Try again in a moment.")
      } else {
        setApprovalNote(next ? "Saved. Lead follow-ups now wait for your approval." : "Saved. Lead follow-ups send when the AI decides the time is right.")
      }
    })
  }

  function handleToggleCapability(capability: IsaCapability) {
    const next = new Set(enabledCapabilities)
    if (next.has(capability)) next.delete(capability)
    else next.add(capability)
    setEnabledCapabilities(next)

    startTransition(async () => {
      await saveAIISASettings(brokerageId, {
        enabled_capabilities: Array.from(next),
      })
    })
  }

  // New phone number form state
  const [newPhoneNumber, setNewPhoneNumber] = useState("")
  const [newSource, setNewSource] = useState<PhoneNumberRow["number_source"]>("byoc_twilio")
  const [newDepartment, setNewDepartment] = useState("sales_isa")
  const [newTwilioSid, setNewTwilioSid] = useState("")

  const dutyAgentDisplay = dutyAgent
    ? `${dutyAgent.first_name ?? ""} ${dutyAgent.last_name ?? ""}`.trim() ||
      dutyAgent.email ||
      "Admin"
    : "No admin assigned"

  function resetForm() {
    setNewPhoneNumber("")
    setNewSource("byoc_twilio")
    setNewDepartment("sales_isa")
    setNewTwilioSid("")
    setError(null)
  }

  function handleAdd() {
    if (!newPhoneNumber) {
      setError("Enter the phone number in E.164 form, e.g. +15551234567")
      return
    }
    startTransition(async () => {
      const result = await createIsaPhoneNumber({
        brokerageId,
        scopeType: "brokerage",
        phoneNumber: newPhoneNumber,
        numberSource: newSource,
        department: newDepartment,
        twilioNumberSid: newTwilioSid || undefined,
      })
      if (!result.success) {
        setError(result.error ?? "Failed to add number")
        return
      }
      // Optimistic add
      setNumbers([
        {
          id: result.id ?? crypto.randomUUID(),
          brokerage_id: brokerageId,
          team_id: null,
          agent_user_id: null,
          scope_type: "brokerage",
          phone_number: newPhoneNumber,
          phone_digits: newPhoneNumber.replace(/\D/g, "").slice(-10),
          number_source: newSource,
          // Wave 159 round Y (Y7A): the ID your telephony account reported for this number — never just what was typed.
          twilio_number_sid: result.twilioNumberSid ?? null,
          department: newDepartment,
          is_active: true,
          created_at: new Date().toISOString(),
        },
        ...numbers,
      ])
      setAddDialogOpen(false)
      resetForm()
    })
  }

  function handleToggle(id: string, current: boolean) {
    startTransition(async () => {
      const result = await toggleIsaPhoneNumber({
        id,
        brokerageId,
        active: !current,
      })
      if (result.success) {
        setNumbers(numbers.map((n) => (n.id === id ? { ...n, is_active: !current } : n)))
      }
    })
  }

  function handleDelete(id: string) {
    if (!confirm("Remove this phone number from ISA routing?")) return
    startTransition(async () => {
      const result = await deleteIsaPhoneNumber({ id, brokerageId })
      if (result.success) {
        setNumbers(numbers.filter((n) => n.id !== id))
      }
    })
  }

  return (
    <div className="container mx-auto p-6 max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">ISA Calling</h1>
        <p className="text-muted-foreground text-sm">
          Register inbound + outbound phone numbers for the AI ISA — numbers your
          brokerage already owns on Twilio, or ones you ported in. To buy a new
          one instead, use Add a Number under phone settings.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Lead follow-up approval</CardTitle>
          <CardDescription>
            By default the AI ISA sends a routine lead follow-up when it decides the time is right, in your voice, and only on the
            channels a lead may receive. Consent, do-not-contact and quiet-hours rules always apply. Turn this on if you want every
            lead follow-up to wait for your approval first.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="require-broker-approval">Require my approval before the AI ISA sends a lead follow-up</Label>
            <Switch id="require-broker-approval" checked={requireApproval} onCheckedChange={handleToggleApproval} disabled={isPending} />
          </div>
          {approvalNote && <p className="text-sm text-muted-foreground" role="status">{approvalNote}</p>}
        </CardContent>
      </Card>

      <Tabs defaultValue="numbers" className="space-y-4">
        <TabsList>
          <TabsTrigger value="numbers" className="gap-1.5">
            <Phone className="h-4 w-4" />
            Phone Numbers
          </TabsTrigger>
          <TabsTrigger value="capabilities" className="gap-1.5">
            <ShieldCheck className="h-4 w-4" />
            Capabilities
          </TabsTrigger>
          <TabsTrigger value="duty" className="gap-1.5">
            <PhoneForwarded className="h-4 w-4" />
            Transfer & Duty Agent
          </TabsTrigger>
          <TabsTrigger value="voice" className="gap-1.5">
            <PhoneCall className="h-4 w-4" />
            Voice Provider
          </TabsTrigger>
        </TabsList>

        <TabsContent value="numbers" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Brokerage Phone Numbers</CardTitle>
                <CardDescription>
                  {numbers.length === 0
                    ? "No numbers configured yet."
                    : `${numbers.length} number${numbers.length === 1 ? "" : "s"} active in routing.`}
                </CardDescription>
              </div>
              <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" className="gap-1.5">
                    <Plus className="h-4 w-4" />
                    Add Number
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Add Phone Number</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3 py-2">
                    <div>
                      <label className="text-xs font-medium block mb-1">
                        Number Source
                      </label>
                      <Select value={newSource} onValueChange={(v) => setNewSource(v as PhoneNumberRow["number_source"])}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(NUMBER_SOURCE_LABELS).map(([k, v]) => (
                            <SelectItem key={k} value={k}>
                              {v}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <label className="text-xs font-medium block mb-1">
                        Phone Number (E.164: +15551234567)
                      </label>
                      <Input
                        placeholder="+15551234567"
                        value={newPhoneNumber}
                        onChange={(e) => setNewPhoneNumber(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="text-xs font-medium block mb-1">
                        Twilio Number SID <span className="text-muted-foreground font-normal">(optional)</span>
                      </label>
                      <Input
                        placeholder="PN32 hex characters — from the number's page in the Twilio console"
                        value={newTwilioSid}
                        onChange={(e) => setNewTwilioSid(e.target.value)}
                      />
                      <p className="text-[11px] text-muted-foreground mt-1">
                        Before a number is added we confirm it is in your own telephony
                        account and read its ID from there. A number that isn&apos;t in your
                        account yet — including a transfer that hasn&apos;t finished — can&apos;t be
                        added. If you enter an ID, it must match the one your account reports.
                      </p>
                    </div>

                    <div>
                      <label className="text-xs font-medium block mb-1">
                        Department
                      </label>
                      <Select value={newDepartment} onValueChange={setNewDepartment}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DEPARTMENTS.map((d) => (
                            <SelectItem key={d.value} value={d.value}>
                              {d.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {error && (
                      <p className="text-xs text-red-600">{error}</p>
                    )}
                  </div>
                  <DialogFooter>
                    <Button variant="ghost" onClick={() => setAddDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button onClick={handleAdd} disabled={isPending}>
                      {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add Number"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardHeader>
            <CardContent className="space-y-2">
              {numbers.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  <PhoneIncoming className="h-8 w-8 mx-auto mb-2 opacity-40" />
                  <p>No phone numbers configured.</p>
                  <p className="text-xs mt-1">
                    Click <span className="font-medium">Add Number</span> to wire one up.
                  </p>
                </div>
              ) : (
                numbers.map((num) => (
                  <div
                    key={num.id}
                    className="flex items-center justify-between p-3 border rounded-lg bg-card"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-medium">
                          {num.phone_number}
                        </span>
                        <Badge variant={num.is_active ? "default" : "secondary"} className="text-[10px]">
                          {num.is_active ? "active" : "paused"}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {(NUMBER_SOURCE_LABELS[num.number_source] ?? num.number_source).split(" ")[0]}
                        </Badge>
                        {num.department && (
                          <Badge variant="outline" className="text-[10px]">
                            {num.department}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {num.twilio_number_sid ? (
                          <>Twilio SID: <span className="font-mono">{num.twilio_number_sid}</span></>
                        ) : (
                          <span className="text-amber-700">
                            No Twilio SID — webhooks not registered, so this number cannot receive calls or texts.
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={num.is_active}
                        onCheckedChange={() => handleToggle(num.id, num.is_active)}
                        disabled={isPending}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Remove number" onClick={() => handleDelete(num.id)}
                        disabled={isPending}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="capabilities" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>AI ISA Capabilities</CardTitle>
              <CardDescription>
                Approve which actions the AI ISA can take on calls and conversations.
                Disabled capabilities are politely declined with a fallback message
                ("I'll have someone reach out shortly"). Brokerage admins control
                this setting.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {(["core", "compliance", "outreach", "booking", "information", "ghost", "reputation"] as const).map((category) => {
                const items = capabilityCatalog.filter((c) => c.category === category)
                if (items.length === 0) return null
                return (
                  <div key={category}>
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium mb-2">
                      {category === "core"
                        ? "Core (recommended always on)"
                        : category === "compliance"
                        ? "Compliance & DNC (recommended always on)"
                        : category === "outreach"
                        ? "Outreach actions"
                        : category === "booking"
                        ? "Booking & scheduling"
                        : category === "information"
                        ? "Information lookups (existing contacts)"
                        : category === "ghost"
                        ? "Ghost re-engagement"
                        : "Reputation & reviews"}
                    </p>
                    <div className="space-y-2">
                      {items.map((cap) => {
                        const isEnabled = enabledCapabilities.has(cap.key)
                        const RiskIcon = cap.riskLevel === "high"
                          ? ShieldX
                          : cap.riskLevel === "medium"
                          ? ShieldAlert
                          : ShieldCheck
                        const riskColor = cap.riskLevel === "high"
                          ? "text-red-600 dark:text-red-400"
                          : cap.riskLevel === "medium"
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-green-700 dark:text-green-400"
                        return (
                          <div
                            key={cap.key}
                            className="flex items-start justify-between gap-3 p-3 border rounded-lg bg-card"
                          >
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              <RiskIcon className={`h-4 w-4 mt-0.5 shrink-0 ${riskColor}`} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-sm">{cap.label}</span>
                                  {cap.requiresConsent && (
                                    <Badge variant="outline" className="text-[10px]">consent required</Badge>
                                  )}
                                  {!cap.defaultEnabled && (
                                    <Badge variant="outline" className="text-[10px]">opt-in</Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {cap.description}
                                </p>
                              </div>
                            </div>
                            <Switch
                              checked={isEnabled}
                              onCheckedChange={() => handleToggleCapability(cap.key)}
                              disabled={isPending}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              <div className="text-xs text-muted-foreground border-t pt-3">
                Changes take effect on the AI ISA's next call. Existing call logs
                and recordings are not affected. TCPA, DNC, and Fair Housing rules
                are enforced regardless of these toggles.
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="duty" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Transfer & Duty Agent</CardTitle>
              <CardDescription>
                When the AI ISA can't resolve a caller's request, it transfers
                the call to the duty agent. Duty agent = brokerage admin (or
                team admin / solo agent for those scopes).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="p-3 rounded-lg border bg-muted/40">
                <p className="text-xs text-muted-foreground mb-1">Current Duty Agent</p>
                <div className="flex items-center gap-2">
                  {dutyAgent ? (
                    <Check className="h-4 w-4 text-green-600" />
                  ) : (
                    <X className="h-4 w-4 text-amber-600" />
                  )}
                  <span className="font-medium text-sm">{dutyAgentDisplay}</span>
                  {dutyAgent?.email && (
                    <span className="text-xs text-muted-foreground">({dutyAgent.email})</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Duty agent is the user with role <code>Admin</code> in this
                  brokerage. To change, update that user's role in Settings →
                  Team.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="voice" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Voice Provider</CardTitle>
              <CardDescription>
                The AI ISA speaks with your default twin's voice clone. Set up
                or switch your default twin in Twin Studio.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <a
                href="/dashboard/settings/twin-studio"
                className="block p-3 border rounded-lg hover:bg-muted/40 transition"
              >
                <p className="font-medium text-sm">Twin Studio →</p>
                <p className="text-xs text-muted-foreground">
                  Manage your AI digital twins — look, voice, personality.
                  Pick which one represents you on calls.
                </p>
              </a>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
