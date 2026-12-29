/**
 * app/dashboard/marketing/video-staging/page.tsx — NON-LISTING VIDEOS ARE STAGED (wave 146, lane 146F — owner rulings 4 + 9).
 *
 * Every non-listing broadcast video (market update, education, explainer, social reel, agent intro, testimonial) with its
 * stage: generated → playable → rights/branding checked → audience/channel chosen → approver assigned → approved →
 * published. The assigned approver approves here; nothing reaches YouTube or a public page before that
 * (lib/video/video-staging.ts stagedPublicationVerdict). An empty board says so.
 */
import { listStagedVideosAction } from "./actions"
import { VideoStagingClient } from "./staging-client"
import { ON_CAMERA_RELEASE_TEXT, ON_CAMERA_RELEASE_TEXT_VERSION } from "@/lib/video/video-staging"
import { VIDEO_AD_FORMATS, VIDEO_AD_FORMAT_SPECS } from "@/lib/video/script-structure"

export const dynamic = "force-dynamic"

export default async function VideoStagingPage() {
  const result = await listStagedVideosAction()
  if (!result.success) {
    return (
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-bold text-foreground mb-2">Video staging</h1>
        <p role="alert" className="text-destructive">{result.error}</p>
      </div>
    )
  }
  // The release text in force is shown IN FULL before a person on camera signs (lane ZV); its version travels with the signature.
  // The seven video-ad formats and the person's own ad campaigns feed the paid-ad package (lane ZV) — one vocabulary, read here.
  const adFormats = VIDEO_AD_FORMATS.map((f) => { const s = VIDEO_AD_FORMAT_SPECS[f]; return { format: f, label: s.label, compositionId: s.compositionId, proofKind: s.proofKinds[0], beats: s.beats } })
  return <VideoStagingClient videos={result.videos} userId={result.userId} release={{ text: ON_CAMERA_RELEASE_TEXT, version: ON_CAMERA_RELEASE_TEXT_VERSION }} adFormats={adFormats} adCampaigns={result.adCampaigns} adCampaignsNote={result.adCampaignsNote} />
}
