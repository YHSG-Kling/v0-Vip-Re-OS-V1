import { MobileBottomNav } from "./mobile-bottom-nav"

export default function MobileLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-background">
      {/* A keyboard user skips a long list (60 contacts is 60+ stops) straight to the section's menu (wave 159 round QZ, lane
          SH — SH5). Hidden until focused; below lg only, where the menu is drawn. */}
      <a
        href="#mobile-section-nav"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-xl focus:bg-card focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow-panel focus:outline-none focus:ring-2 focus:ring-ring lg:hidden"
      >
        Skip to the mobile menu
      </a>
      {children}
      <MobileBottomNav />
    </div>
  )
}
