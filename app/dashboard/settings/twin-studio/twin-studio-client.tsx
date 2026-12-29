"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/app/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { Badge } from "@/app/components/ui/badge"
import type { Twin } from "@/app/actions/twin-studio"
import { TwinCard } from "./components/twin-card"
import { TwinWizard } from "./components/twin-wizard"
import type { VoiceConsentWording } from "@/lib/did/contract"
import { ApprovalQueue } from "./components/approval-queue"
import { OnCameraConsentStandalone, type TwinGrantVocabulary } from "./components/twin-grant-panel"

interface Props {
  twins: Twin[]
  /** The read's refusal, when listMyTwins could not run — the screen says so instead of "No twins yet". */
  twinsError?: string | null
  pending: Twin[]
  canApprove: boolean
  /** The ONE consent wording (lib/did/contract.ts VOICE_CONSENT_WORDING), read by the server page and handed down. */
  consentWording: VoiceConsentWording
  /** Wave 159 (Y8, DG-02): the twin grant vocabulary (lib/did/contract.ts), read by the server page and handed down. */
  grantVocabulary: TwinGrantVocabulary
  /** Lane MD2d (P2-3): the agent's own on-camera consent (listMyTwins) — offered on its own when no twin card carries it. */
  onCamera?: { state: "verified" | "withdrawn" | "missing" | "unknown"; withdrawnAt?: string } | null
}

export function TwinStudioClient({ twins, twinsError = null, pending, canApprove, consentWording, grantVocabulary, onCamera = null }: Props) {
  const [wizardOpen, setWizardOpen] = useState(false)

  // One primary action at a time: while there are no twins the empty state owns "Create your first twin";
  // "New twin" appears only once a twin exists. A refused read offers neither — nobody checked is not "none".
  const newTwinButton = !twinsError && twins.length > 0 && (
    <Button onClick={() => setWizardOpen(true)} size="sm">
      <Plus className="h-4 w-4 mr-1.5" />
      New twin
    </Button>
  )

  const myTwins = twinsError ? (
    <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">
      <p className="font-medium">Your twins could not be loaded right now.</p>
      <p className="mt-1 text-muted-foreground">Refresh the page to try again. Nothing was changed.</p>
    </div>
  ) : twins.length === 0 ? (
    // No twin card to carry it: the agent's on-camera consent (a profile-photo presenter's) is offered on its own (lane MD2d, P2-3).
    <div className="space-y-3">
      <OnCameraConsentStandalone onCamera={onCamera} />
      <EmptyState onStart={() => setWizardOpen(true)} />
    </div>
  ) : (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {twins.map((twin) => (
        <TwinCard key={twin.id} twin={twin} canEdit consentWording={consentWording} grantVocabulary={grantVocabulary} />
      ))}
    </div>
  )

  const wizard = <TwinWizard open={wizardOpen} onOpenChange={setWizardOpen} consentWording={consentWording} />

  // An agent with no approval duty has one view, so no one-tab strip.
  if (!canApprove) {
    return (
      <div className="space-y-4">
        {newTwinButton && <div className="flex justify-end">{newTwinButton}</div>}
        {myTwins}
        {wizard}
      </div>
    )
  }

  return (
    <Tabs defaultValue="my-twins" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="my-twins">
            My twins
            {twins.length > 0 && (
              <Badge variant="secondary" className="ml-2 h-5">{twins.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="approvals">
            Approval queue
            {pending.length > 0 && (
              <Badge variant="destructive" className="ml-2 h-5">{pending.length}</Badge>
            )}
          </TabsTrigger>
        </TabsList>
        {newTwinButton}
      </div>

      <TabsContent value="my-twins" className="space-y-4">
        {myTwins}
      </TabsContent>

      <TabsContent value="approvals">
        <ApprovalQueue twins={pending} grantVocabulary={grantVocabulary} />
      </TabsContent>

      {wizard}
    </Tabs>
  )
}

/** The steps in the order the wizard asks for them (components/twin-wizard.tsx: look → consent → voice → personality). */
const FIRST_TWIN_STEPS = [
  "Upload a photo or a short video of yourself.",
  "Record your spoken consent — a short statement, saved with the date. A video twin and a clone of your own voice are never made without it.",
  "Choose a voice: a stock AI voice, or your own cloned voice once your consent is recorded.",
  "Choose a personality.",
] as const

function EmptyState({ onStart }: { onStart: () => void }) {
  return (
    <div className="rounded-lg border border-dashed px-6 py-6 bg-muted/20">
      <p className="text-sm font-medium">No twins yet</p>
      <ol className="mt-2 max-w-xl list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        {FIRST_TWIN_STEPS.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <Button onClick={onStart} className="mt-4">
        <Plus className="h-4 w-4 mr-1.5" />
        Create your first twin
      </Button>
    </div>
  )
}
