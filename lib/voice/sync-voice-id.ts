/**
 * lib/voice/sync-voice-id.ts
 *
 * Promotes a completed voice clone (elevenlabs_voice_id captured on
 * agent_voice_profiles after ElevenLabs voice-clone training finishes) to the
 * canonical agents.voice_id slot so the AI ISA call-context resolver
 * (lib/ai-isa/build-call-context.ts) actually finds and uses it.
 *
 * Design intent of the two storage locations:
 *   - agent_voice_profiles.elevenlabs_voice_id — training output (rich
 *     profile with sample_count, quality_score, training_status, etc.)
 *   - agents.voice_id — the canonical "use this voice for ISA calls"
 *     pointer that the resolver chain reads.
 *
 * Without this sync the agent could complete a voice clone in their
 * Voice & Avatar Setup and ISA calls would still fall back to the
 * brokerage default — silently broken.
 *
 * Call this from any path that learns a new elevenlabs_voice_id has
 * been issued for an agent's profile (training-complete webhook,
 * manual finalize action, etc).
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

export interface SyncVoiceIdInput {
  agentId:           string  // agents.id — the CALLER'S OWN agent row (every caller passes its session agent)
  /** The SESSION tenant (wave 159, 159F4 — R3-02). The service client bypasses row security, so the agent must be found in it. */
  brokerageId:       string
  elevenlabsVoiceId: string  // the freshly issued voice id from ElevenLabs
}

/**
 * WAVE 159 (159F4 — R3-02): this ran on the service client with no tenant and no ownership predicate, and
 * app/api/elevenlabs/voice-clone passed it whatever agent a caller-named profile pointed at — so one agent could set another
 * agent's agents.voice_id to a voice they chose. Now the tenant is required and enforced on the read and the write, every
 * `{ data, error }` is read, and the update is `.select()`ed and counted: exactly one row, or it reports failure.
 */
export async function syncAgentVoiceId(
  input: SyncVoiceIdInput,
): Promise<{ success: boolean; updated: boolean; error?: string }> {
  if (!input.agentId || !input.brokerageId || !input.elevenlabsVoiceId) {
    return { success: false, updated: false, error: "No agent or tenant was given, so no voice was set." }
  }
  const supabase = createServiceClient()

  // Read current agents.voice_id — only update when it differs to avoid
  // bumping updated_at on every webhook redelivery.
  const { data: agent, error: readErr } = await supabase
    .from("agents")
    .select("voice_id")
    .eq("id", input.agentId)
    .eq("brokerage_id", input.brokerageId)
    .maybeSingle()
  if (readErr) return { success: false, updated: false, error: readErr.message }
  if (!agent) return { success: false, updated: false, error: "That agent is not in this account, so no voice was set." }

  if (agent.voice_id === input.elevenlabsVoiceId) {
    return { success: true, updated: false }
  }

  const { data: written, error } = await supabase
    .from("agents")
    .update({ voice_id: input.elevenlabsVoiceId })
    .eq("id", input.agentId)
    .eq("brokerage_id", input.brokerageId)
    .select("id")

  if (error) return { success: false, updated: false, error: error.message }
  if (!Array.isArray(written) || written.length !== 1) return { success: false, updated: false, error: "The agent's voice was not updated." }
  return { success: true, updated: true }
}
