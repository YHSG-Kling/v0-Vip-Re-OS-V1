// lib/podcast/transistor-client.ts
// Podcast syndication via Transistor (api.transistor.fm/v1). Publishing one episode to a show
// distributes it to Spotify / Apple Podcasts / etc through Transistor's managed RSS — so a single
// per-tier connection covers every channel. All egress goes through the connector-gateway.
//
// Auth: header `x-api-key`. Transistor uses nested form params (episode[...]) like Stripe, so we
// send x-www-form-urlencoded with bracketed keys (gateway bodyType: "form").

import "server-only"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { withActionLedger, type LedgerClient } from "@/lib/kernel/action-ledger"

const TRANSISTOR_BASE = "https://api.transistor.fm"

export interface SyndicateEpisodeParams {
  apiKey: string
  showId: string
  title: string
  summary: string
  audioUrl: string
}

export interface SyndicateEpisodeResult {
  ok: boolean
  /** Transistor episode id (the real external id — no placeholders). */
  episodeId?: string
  /** Public share URL Transistor returns once published. */
  shareUrl?: string
  error?: string
  /** Transistor may hold the episode and did not confirm it: never created again until a person checks. */
  outcomeUnknown?: boolean
}

/**
 * ONE EPISODE, ONE TRANSISTOR EPISODE (wave 160, lane PUB). The cron and the manual button both come through here, and the claim
 * is on the action ledger keyed by (tenant, episode): a repeat replays the episode already published, and an unconfirmed
 * attempt is held rather than creating a second one.
 */
export async function syndicateEpisode(
  params: SyndicateEpisodeParams,
  ledger: { brokerageId: string; episodeId: string; client?: LedgerClient },
): Promise<SyndicateEpisodeResult> {
  if (!params.apiKey || !params.showId) return { ok: false, error: "Podcast distributor not connected" }
  if (!params.audioUrl) return { ok: false, error: "Episode has no audio to syndicate" }
  return withActionLedger<SyndicateEpisodeResult>(
    {
      brokerageId: ledger.brokerageId, action: "marketing.podcast.syndicate", channel: "social", actor: { type: "system" },
      subject: { type: "podcast_episode", id: ledger.episodeId }, reasonCode: "SCHEDULED_CONTENT_PUBLISH", riskClass: "COMMUNICATION",
      systemSource: "podcast_distributor", idempotencyKey: `podcast:${ledger.brokerageId}:${ledger.episodeId}`,
    },
    () => createAndPublish(params),
    {
      settle: (r) => r.ok
        ? { status: "executed", outcome: "published", provider: "transistor", providerRef: r.episodeId ?? null, costUsd: 0 }
        : { status: r.outcomeUnknown ? "unknown" : "failed", outcome: "publish_failed", provider: "transistor", providerRef: r.episodeId ?? null, error: r.error ?? null },
      replay: (claim) => claim.kind === "replay"
        ? { ok: true, episodeId: claim.entry.provider_ref ?? undefined }
        : { ok: false, outcomeUnknown: claim.kind === "unknown", error: claim.kind === "refused" ? claim.error : claim.kind === "unknown" ? "Outcome unknown — an earlier attempt was not confirmed by Transistor. Check the show there; it was not sent again." : "This episode is already being published — try again shortly." },
    },
    ledger.client ? { client: ledger.client } : undefined,
  )
}

/**
 * Two gateway calls (https://developers.transistor.fm/#episodes-create, #episodes-publish):
 *   1. POST /v1/episodes              — create the episode pointing at the remote audio URL
 *   2. PATCH /v1/episodes/:id/publish — flip it live (triggers RSS syndication)
 */
async function createAndPublish(params: SyndicateEpisodeParams): Promise<SyndicateEpisodeResult> {
  // 1. Create the episode (remote audio_url — Transistor fetches + hosts it).
  const created = await callConnector<{ data?: { id?: string } }>({
    connector: "transistor",
    baseUrl: TRANSISTOR_BASE,
    path: "/v1/episodes",
    method: "POST",
    auth: { style: "header", name: "x-api-key", value: params.apiKey },
    bodyType: "form",
    body: {
      "episode[show_id]": params.showId,
      "episode[title]": params.title,
      "episode[summary]": params.summary,
      "episode[description]": params.summary,
      "episode[audio_url]": params.audioUrl,
    },
  })
  const episodeId = created.data?.data?.id
  if (!created.ok || !episodeId) {
    // No answer at all, or an OK naming no episode: it may exist there.
    if (created.status === null || created.ok) return { ok: false, outcomeUnknown: true, error: `Outcome unknown — Transistor did not confirm creating the episode (${created.error ?? "no id returned"}). Check the show there; it was not sent again.` }
    return { ok: false, error: created.error ?? `Transistor create failed (${created.status})` }
  }

  // 2. Publish it (status=published → syndicates via the show's RSS feed).
  const published = await callConnector<{ data?: { attributes?: { share_url?: string; status?: string } } }>({
    connector: "transistor",
    baseUrl: TRANSISTOR_BASE,
    path: `/v1/episodes/${episodeId}/publish`,
    method: "PATCH",
    auth: { style: "header", name: "x-api-key", value: params.apiKey },
    bodyType: "form",
    body: { "episode[status]": "published" },
  })
  const status = published.data?.data?.attributes?.status
  // A 200 that names no status is not a confirmation.
  if (!published.ok || status !== "published") {
    return { ok: false, episodeId, outcomeUnknown: true, error: `Outcome unknown — Transistor created episode ${episodeId} and did not confirm publishing it (${published.error ?? status ?? "no status returned"}). Publish it in Transistor; a second one will not be created.` }
  }

  return { ok: true, episodeId, shareUrl: published.data?.data?.attributes?.share_url }
}
