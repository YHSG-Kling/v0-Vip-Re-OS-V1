import { AISetupAssistant } from '@/app/components/features/onboarding/AISetupAssistant'
import { getAgentContext } from '@/lib/identity/get-agent-context'

export const dynamic = 'force-dynamic'

export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { agentId, brokerageId } = await getAgentContext()

  return (
    // On the broker overview (data-onboarding-overview) the button's row joins the title row from sm: it takes the page's
    // max-w-6xl so its right edge meets the cards', and the negative margin pulls the title up beside it (wave 159 round QZ
    // pass 12, lane AD — it sat alone in a blank band). Below sm, and on the agent's own curriculum, it stays in flow.
    <div className="relative sm:[&:has([data-onboarding-overview])>[data-setup-help]]:relative sm:[&:has([data-onboarding-overview])>[data-setup-help]]:z-10 sm:[&:has([data-onboarding-overview])>[data-setup-help]]:-mb-14 sm:[&:has([data-onboarding-overview])>[data-setup-help]]:max-w-6xl sm:[&:has([data-onboarding-overview])>[data-setup-help]]:pt-6 sm:[&:has([data-onboarding-overview])>[data-setup-help]]:pointer-events-none sm:[&:has([data-onboarding-overview])>[data-setup-help]>*]:pointer-events-auto">
      {/* First, so its "Setup help" button sits in flow ABOVE the page (wave 159 round QZ, lane TE) — it floated over the page's
          rows at 390; its panel still opens as a floating layer. */}
      <AISetupAssistant
        brokerageId={brokerageId ?? ""}
        agentId={agentId ?? ""}
      />
      {children}
    </div>
  )
}
