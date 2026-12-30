import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { redirect } from "next/navigation"
import { AgentSignaturePanel } from "@/app/dashboard/settings/components/os/agent-signature-panel"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { User } from "lucide-react"
import { getAgentSettings } from "@/app/actions/agent-settings"
import { getSocialAccounts } from "@/app/actions/social-publishing"
import { getMyProfile, getMyAgentIdentity } from "@/app/actions/user-profile"
import { AgentIdentityCard } from "./agent-identity-card"
import { AccountDeletionCard } from "./account-deletion-card"
import { VideoSettingsCard, SocialAccountsCard, PersonalWebsiteCard } from "./profile-settings-client"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"

export const metadata = { title: "My Profile" }

export default async function AgentProfilePage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const service = createServiceClient()
  const { data: profile } = await service
    .from("users")
    .select("id, first_name, last_name, email, role, user_type, brokerage_id, email_signature")
    .eq("id", user.id)
    .maybeSingle()

  if (!profile?.brokerage_id) redirect("/dashboard/onboarding")

  const [agentSettings, socialAccounts, myProfile, identityRes, brandSettingsRes] = await Promise.all([
    getAgentSettings(user.id),
    getSocialAccounts(user.id, profile.user_type ?? profile.role ?? "agent"),
    getMyProfile(),
    getMyAgentIdentity(),
    // The brokerage-level fallback AgentSignaturePanel inherits from when the
    // agent has never set their own (hidden-wire census category c, wave 50).
    service
      .from("brokerage_brand_settings")
      .select("email_signature_html")
      .eq("brokerage_id", profile.brokerage_id)
      .maybeSingle(),
  ])

  const resolvedRole = (profile.user_type ?? profile.role ?? "") as string
  const isAgent = ["agent", "team_lead", "isa"].includes(resolvedRole)

  return (
    <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-xl font-semibold">My Profile</h1>
        <p className="text-sm text-muted-foreground">
          Your professional identity — what clients see on presentations, email, and your site.
        </p>
      </div>

      {/* WHO YOU ARE — walkthrough [44]: this card used to be read-only ("edit via
          admin"), which is why Profile read as just another Settings page. An agent's
          name, license, phone and bio are their professional identity; they own them. */}
      {identityRes.success ? (
        <AgentIdentityCard
          identity={identityRes.identity}
          email={profile.email ?? null}
          role={resolvedRole || null}
          isAgent={isAgent}
        />
      ) : (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <User className="h-4 w-4" />
              Who you are
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Couldn&apos;t load your profile: {identityRes.error}
          </CardContent>
        </Card>
      )}

      {/* Personal real-estate website (canonical embed origin + blog byline) */}
      <PersonalWebsiteCard initialUrl={myProfile.profile?.personal_website_url ?? null} />

      {/* Personal email signature */}
      <AgentSignaturePanel
        currentSignature={profile.email_signature ?? null}
        brokerageSignature={brandSettingsRes.data?.email_signature_html ?? null}
      />

      {/* D-ID avatar + ElevenLabs voice IDs */}
      <VideoSettingsCard
        userId={user.id}
        initialAvatarId={agentSettings.avatarId ?? null}
        initialVoiceId={agentSettings.voiceId ?? null}
      />

      {/* Social media account connections */}
      <SocialAccountsCard userId={user.id} initialAccounts={socialAccounts} />

      {/* Ask for the account to be deleted (a request only). */}
      <AccountDeletionCard />
    </main>
  )
}
