"use client"

import { useState, useTransition } from "react"
import { useToast } from "@/hooks/use-toast"
import { handleVoiceCommand } from "@/app/actions/voice-assistant/handle-voice-command"
import { WakeWordCard } from "@/app/components/dashboard/voice/WakeWordCard"
import { QuickCommandGrid } from "@/app/components/dashboard/voice/QuickCommandGrid"
// The KERNEL lane's door (POST /api/agentic-os/voice → planVoiceCommand). The direct
// lane below it (handleVoiceCommand → COMMAND_EXECUTORS, one verb) is untouched.
import { IntentAffordance } from "@/app/components/shared/intent-affordance" // for KernelPlanCard, folded to the end of this file
import { RecentCommandsFeed, type VoiceCommandRow } from "@/app/components/dashboard/voice/RecentCommandsFeed"
import { AiOutboundCallPanel } from "@/app/components/dashboard/voice/AiOutboundCallPanel"
import { VoiceAnalytics } from "@/app/components/dashboard/voice/VoiceAnalytics"
import { VoiceCallHistoryTable, type VoiceCallRow } from "@/app/components/dashboard/voice/VoiceCallHistoryTable"
import type {
  VoiceCommandRequest,
} from "@/app/actions/voice-assistant/handle-voice-command"

interface Props {
  wakeName: string
  userId: string
  userRole: VoiceCommandRequest["user_role"]
  brokerageId: string
  initialCommands: VoiceCommandRow[]
  contacts: Array<{ id: string; first_name: string | null; last_name: string | null; phone: string | null }>
  scripts: Array<{ id: string; title: string }>
  summaryCards: Array<{ label: string; value: string | number }>
  commandTypeData: Array<{ name: string; value: number }>
  avgConfidence: number
  callHistory: VoiceCallRow[]
}

export function VoiceCommandCenterClient({
  wakeName,
  userId,
  userRole,
  brokerageId,
  initialCommands,
  contacts,
  scripts,
  summaryCards,
  commandTypeData,
  avgConfidence,
  callHistory,
}: Props) {
  const { toast } = useToast()
  const [commands, setCommands] = useState<VoiceCommandRow[]>(initialCommands)
  const [isPending, startTransition] = useTransition()

  /**
   * Central command handler — called by WakeWordCard (full voice flow)
   * and QuickCommandGrid (text shortcut).
   */
  async function executeCommand(transcript: string) {
    const result = await handleVoiceCommand({
      voice_input: transcript,
      user_id: userId,
      user_role: userRole,
      brokerage_id: brokerageId,
    })

    // Optimistically prepend to recent commands feed
    const newRow: VoiceCommandRow = {
      id: crypto.randomUUID(),
      command_type: result.action_taken ?? null,
      raw_transcript: transcript,
      action_taken: result.action_taken ?? null,
      success: result.success,
      confidence_score: null,
      created_at: new Date().toISOString(),
    }
    setCommands((prev) => [newRow, ...prev.slice(0, 9)])

    return {
      success: result.success,
      spoken_response: result.spoken_response,
      text_response: result.text_response,
    }
  }

  /** QuickCommandGrid tap handler — shows result as toast */
  function handleQuickCommand(command: string) {
    startTransition(async () => {
      const result = await executeCommand(command)
      toast({
        title: result.success ? "Command executed" : "Command failed",
        description: result.text_response,
        variant: result.success ? "default" : "destructive",
      })
    })
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {/* ── LEFT COLUMN ── */}
      <div className="space-y-4">
        <WakeWordCard
          wakeName={wakeName}
          onCommand={executeCommand}
        />

        <QuickCommandGrid
          onCommand={handleQuickCommand}
          isDisabled={isPending}
        />

        {/* One utterance → several capabilities → one governed signal per step,
            each attributed to the manager whose charter owns it. */}
        <KernelPlanCard />

        <RecentCommandsFeed commands={commands} />

        <AiOutboundCallPanel
          contacts={contacts}
          scripts={scripts}
          agentId={userId}
          brokerageId={brokerageId}
        />
      </div>

      {/* ── RIGHT COLUMN ── */}
      <div className="space-y-4">
        <VoiceAnalytics
          summaryCards={summaryCards}
          commandTypeData={commandTypeData}
          avgConfidence={avgConfidence}
        />

        <VoiceCallHistoryTable calls={callHistory} />
      </div>
    </div>
  )
}

// ─── folded from app/components/dashboard/voice/KernelPlanCard.tsx, wave 159 round QZ: one module per domain / import cap ─────────
// TOMBSTONE: app/components/dashboard/voice/KernelPlanCard.tsx is gone. Its header said it only "keeps the page's import stable
// and binds the one component to the voice_center screen" — a file whose whole job was to be imported by this one. The binding
// moved here unchanged (same name, still exported, same props to the one affordance); this file was its only importer.
// scripts/intent-interface-guard.ts 6c/6f read it here.
/**
 * <KernelPlanCard> — the Voice Command Center's binding of THE ONE AFFORDANCE (wave 148, lane 148D).
 *
 * MERGED (CLAUDE.md §1.1): this card was the kernel lane's human door — utterance → plan → confirm,
 * with the planner's `error` and the failed dispatches rendered rather than swallowed. Everything it did
 * now lives in app/components/shared/intent-affordance.tsx:IntentAffordance (the plan in words, the
 * confirmation turn, every refusal shown, nothing mutating without a yes) — which also speaks, asks for
 * missing information and reaches the whole OS through /api/agentic-os/voice (C17). The implementation
 * that was here is gone; this file keeps the page's import stable and binds the one component to the
 * voice_center screen. No second affordance exists.
 */
export function KernelPlanCard() {
  return <IntentAffordance screen="voice_center" title="Say what you want the team to do" />
}
