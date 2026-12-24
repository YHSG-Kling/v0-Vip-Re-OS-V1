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
    <div className="relative">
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
