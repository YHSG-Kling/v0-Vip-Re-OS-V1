/**
 * Twin Studio — agent's AI digital-twin library.
 *
 * Tier visibility:
 *   - solo agent: My Twins
 *   - team lead:  My Twins + Approval Queue (team-scoped)
 *   - broker / admin / superadmin: My Twins + Approval Queue (brokerage-scoped)
 *
 * No vendor names ever shown to the user — everything is "Twin", "Voice clone",
 * "Avatar". Internally backed by D-ID + ElevenLabs through platform keys.
 */

import { Suspense } from "react"
import Link from "next/link"
import { listMyTwins, listPendingApprovals } from "@/app/actions/twin-studio"
import { resolveActingContext } from "@/lib/platform/acting-context"
import { TwinStudioClient } from "./twin-studio-client"
import {
  VOICE_CONSENT_WORDING, TWIN_GRANT_WORDING, TWIN_CHANNELS, TWIN_CHANNEL_LABELS, TWIN_RECIPIENT_CLASSES, TWIN_RECIPIENT_CLASS_LABELS,
  TWIN_SCRIPT_CLASSES, TWIN_SCRIPT_CLASS_LABELS, DG02_PURPOSES,
} from "@/lib/did/contract"
import type { TwinGrantVocabulary } from "./components/twin-grant-panel"

/** Wave 159 (Y8, DG-02): the grant vocabulary, read on the server and handed to the client as a prop. */
const GRANT_VOCABULARY: TwinGrantVocabulary = {
  wording: TWIN_GRANT_WORDING,
  consentVersion: VOICE_CONSENT_WORDING.version,
  channels: TWIN_CHANNELS.map((value) => ({ value, label: TWIN_CHANNEL_LABELS[value] })),
  recipients: TWIN_RECIPIENT_CLASSES.map((value) => ({ value, label: TWIN_RECIPIENT_CLASS_LABELS[value] })),
  scripts: TWIN_SCRIPT_CLASSES.map((value) => ({ value, label: TWIN_SCRIPT_CLASS_LABELS[value] })),
  purposes: Object.entries(DG02_PURPOSES).map(([key, p]) => ({ key, label: p.label, uses: [...p.uses], channels: [...p.channels] })),
}
import { LiveFaceBackupCard } from "./live-face-backup-card"
import { liveAgentSpeaksThroughOurKey, voiceSourceRows, twinVoiceNow } from "@/lib/did/speech-route"
import { getLiveFaceProviderSettingAction } from "@/app/actions/settings/brokerage-column-settings"
import { Skeleton } from "@/app/components/ui/skeleton"

export const dynamic = "force-dynamic"

// TRUE ADMIN GATE (operational approval surface, team_lead already included) —
// repointed to the ONE tenant roster below. 'superadmin' was dead: 0 live rows
// store that users.user_type.
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

async function loadData() {
  const ctx = await resolveActingContext()
  if (!ctx.ok) {
    return { ok: false as const, twins: [], twinsError: null, pending: [], canApprove: false, onCamera: null }
  }
  const canApprove = isAdminOrBroker({ user_type: ctx.userType })

  const [{ twins, error: twinsError, onCamera }, pendingRes, liveFaceRes] = await Promise.all([
    listMyTwins(),
    canApprove ? listPendingApprovals() : Promise.resolve({ twins: [] }),
    // Lane 86H — the brokerage's live-avatar fail-over. The action runs its own tenant-admin
    // gate (user_type OR a tenant-pinned grant); `forbidden` just means "no card".
    getLiveFaceProviderSettingAction(),
  ])

  return {
    ok: true as const,
    twins, twinsError: twinsError ?? null, // a refused read is said as such, never shown as "no twins yet"
    onCamera: onCamera ?? null, // lane MD2d (P2-3): the agent's on-camera consent, offered even with no twin
    pending: pendingRes.twins,
    canApprove,
    userType: ctx.userType,
    liveFace: liveFaceRes.ok ? liveFaceRes : null,
    // Any refusal OTHER than "not a tenant admin" is shown, never a silently missing card.
    liveFaceError: !liveFaceRes.ok && !("forbidden" in liveFaceRes && liveFaceRes.forbidden) ? liveFaceRes.error : null,
  }
}

export default async function TwinStudioPage() {
  const data = await loadData()

  if (!data.ok) {
    return <div className="p-6 text-sm text-muted-foreground">Sign in to manage your twins.</div>
  }

  return (
    <div className="container mx-auto px-4 py-6 max-w-5xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Twin Studio</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Your AI digital twin shows up wherever your clients are — in their portal, on your
          embedded chat, in videos, and on calls. Set up several looks for different occasions.
        </p>
      </div>

      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <TwinStudioClient
          twins={data.twins} twinsError={data.twinsError}
          pending={data.pending}
          canApprove={data.canApprove}
          consentWording={VOICE_CONSENT_WORDING}
          grantVocabulary={GRANT_VOCABULARY}
          onCamera={data.onCamera}
        />
      </Suspense>

      {/* WAVE 159 (lane ZD2 — gate Z15): WHERE THE VOICE COMES FROM, per path, for this agent's state. Each path leaves its own
          receipt and bills the voice once at most (lib/did/speech-route.ts speechReceiptPlan) — said here in plain words, with
          no vendor name. "Your own voice" only when a twin's clone has a LIVE recorded consent. */}
      <section className="mt-10 rounded-lg border p-4" aria-labelledby="voice-source-heading">
        <h2 id="voice-source-heading" className="text-sm font-medium">Where your twin&apos;s voice comes from</h2><p className="mt-1 text-sm">Now: {twinVoiceNow(data.twinsError ? null : data.twins).label}</p>
        <ul className="mt-3 grid gap-2">
          {voiceSourceRows({
            ownVoice: data.twins.some((t) => liveAgentSpeaksThroughOurKey(t.voiceId) && t.voiceConsent === "live"),
            backupFaceOn: (data.liveFace?.order?.length ?? 0) > 1,
          }).map((r) => (
            <li key={r.key} className="text-sm">
              <span className="font-medium">{r.title}:</span> <span className="text-muted-foreground">{r.label}</span>
            </li>
          ))}
        </ul>
      </section>

      {data.liveFace && <LiveFaceBackupCard initial={data.liveFace} />}
      {data.liveFaceError && (
        <p className="mt-10 text-sm text-destructive">Live avatar fail-over could not be loaded: {data.liveFaceError}</p>
      )}

      {/* YOUR TWIN IS NOT YOUR ASSISTANT. The twins above are the agent's own
          likeness and voice. The AI assistant is a separate persona with its
          own face and voice, and the agent chooses that one too — it just
          lives on its own pages. Both were unreachable from here, which is how
          an agent ends up believing the assistant has no options at all. */}
      <div className="mt-10 border-t pt-6 grid gap-3 sm:grid-cols-2">
        <Link
          href="/dashboard/agent/ai-identity"
          className="rounded-lg border p-4 hover:bg-muted/40 transition-colors"
        >
          <p className="text-sm font-medium">Your AI assistant&apos;s face &amp; voice</p>
          <p className="text-xs text-muted-foreground mt-1">
            The assistant is its own persona, not your twin. Pick its voice from the stock library
            and generate its headshot.
          </p>
          <p className="mt-2 text-sm font-medium text-primary" aria-hidden="true">Open →</p>
        </Link>
        <Link
          href="/dashboard/settings/assistant"
          className="rounded-lg border p-4 hover:bg-muted/40 transition-colors"
        >
          <p className="text-sm font-medium">What you hear and see</p>
          <p className="text-xs text-muted-foreground mt-1">
            Choose the voice your assistant uses when it talks to <em>you</em>, and which of your
            twins fronts your own brief.
          </p>
          <p className="mt-2 text-sm font-medium text-primary" aria-hidden="true">Open →</p>
        </Link>
      </div>
    </div>
  )
}
