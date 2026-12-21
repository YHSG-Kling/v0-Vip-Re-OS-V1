import Link from "next/link"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { AlertTriangle, Clock, CheckCircle, FileText, ArrowRight, HelpCircle } from "lucide-react"
import type { TitleBanner } from "./title-operations-panel"

// The banner over the title dashboard. It ran three client-side `title_orders` reads keyed on the vendor, DISCARDED all
// three errors, and drew "All orders on track — no pending issues" whenever they came back empty — beside a KPI tile
// that said "1 Pending" from a different table. It now draws the banner the page derived from the SAME buckets as the
// tiles (title-operations-panel.tsx titleBanner), and an unreadable check is drawn as unknown, never green.

const TONE: Record<TitleBanner["tone"], { card: string; icon: React.ReactElement; title: string }> = {
  urgent: { card: "border-destructive/30 bg-destructive/5", icon: <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden="true" />, title: "text-foreground" },
  warning: { card: "border-yellow-500/30 bg-yellow-500/5", icon: <Clock className="h-6 w-6 text-yellow-700" aria-hidden="true" />, title: "text-foreground" },
  info: { card: "border-primary/20 bg-primary/5", icon: <FileText className="h-6 w-6 text-primary" aria-hidden="true" />, title: "text-foreground" },
  clear: { card: "border-green-500/20 bg-green-500/5", icon: <CheckCircle className="h-6 w-6 text-green-600" aria-hidden="true" />, title: "text-green-700" },
  unknown: { card: "border-border bg-muted/40", icon: <HelpCircle className="h-6 w-6 text-muted-foreground" aria-hidden="true" />, title: "text-foreground" },
}

export function TitleCommandStrip({ banner }: { banner: TitleBanner }) {
  const tone = TONE[banner.tone]
  return (
    <Card className={tone.card} data-title-banner={banner.tone}>
      <CardContent className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            {tone.icon}
            <div className="min-w-0">
              <h2 className={`font-semibold ${tone.title}`}>{banner.title}</h2>
              <p className="text-sm text-muted-foreground">{banner.detail}</p>
            </div>
          </div>
          {banner.cta && (
            <Link href={banner.cta.href} className="self-start sm:self-auto">
              <Button variant={banner.tone === "urgent" ? "destructive" : "default"} size="sm">
                {banner.cta.label}
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
