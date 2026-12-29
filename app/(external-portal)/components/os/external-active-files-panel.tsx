"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FileText, Calendar, ChevronRight } from "lucide-react"
import Link from "next/link"

interface ActiveFile {
  id: string
  transactionId: string
  propertyAddress: string
  clientName?: string
  status: string
  closeDate?: string
  urgency?: "high" | "medium" | "low"
  actionRequired?: boolean
  /**
   * WHAT the file needs, in words — printed in place of a bare "Action" tag (wave 159 round QZ, lane TG: a title file was
   * tagged "Action" with no reason). The caller derives it from the same rule that set `actionRequired`.
   */
  actionLabel?: string
  lastActivity?: string
}

/** "attention_needed" → "Attention needed" — a stored status is read as words, never as its key. */
const statusWords = (v: string) => {
  const s = v.replace(/_/g, " ").trim()
  return s ? s[0].toUpperCase() + s.slice(1) : "Not recorded"
}

interface ExternalActiveFilesPanelProps {
  partnerType: "vendor" | "lender" | "title"
  partnerId: string
  files: ActiveFile[]
}

export function ExternalActiveFilesPanel({
  partnerType,
  partnerId,
  files,
}: ExternalActiveFilesPanelProps) {
  const getStatusColor = (status: string) => {
    switch (status.toLowerCase()) {
      case "active":
      case "in_progress":
        return "bg-blue-100 text-blue-700 border-blue-200"
      case "pending":
      case "awaiting_docs":
        return "bg-yellow-100 text-yellow-700 border-yellow-200"
      case "completed":
      case "closed":
        return "bg-green-100 text-green-700 border-green-200"
      case "urgent":
      case "attention_needed":
        return "bg-red-100 text-red-700 border-red-200"
      default:
        return "bg-gray-100 text-gray-700 border-gray-200"
    }
  }

  const getUrgencyIndicator = (urgency?: string) => {
    if (urgency === "high") return "border-l-4 border-l-red-500"
    if (urgency === "medium") return "border-l-4 border-l-orange-500"
    return ""
  }

  // Each partner's OWN door to a file. The links here were /vendor/<id>/jobs/<id>, /lender/<id>/transactions/<id> and
  // /title/<id>/orders/<id> — none of those routes exists, so every eye button opened a 404. A lender's file is its
  // closing-file page (app/lender/underwriting/[transactionId]); a vendor's is its jobs list; a title company's
  // files are its documents page (there is no per-file title route).
  const getDetailLink = (file: ActiveFile) => {
    switch (partnerType) {
      case "vendor":
        return "/vendor/jobs"
      case "lender":
        return `/lender/underwriting/${file.transactionId}`
      case "title":
        return "/title/documents"
      default:
        return "#"
    }
  }

  const emptyLine =
    partnerType === "vendor"
      ? "No active jobs. When an agent books you, the job appears here."
      : partnerType === "lender"
        ? "No active files. When an agent adds you to a transaction, it appears here."
        : "No open files. When an agent adds your title company to a transaction, it appears here."

  const needAction = files.filter((f) => f.actionRequired).length

  // 390 px (wave 159 round QZ, lane SF): the lender and title dashboards scrolled sideways (472 px) with "2 Nee" and the
  // eye buttons past the edge. The card is a grid item (min-width: auto), and the address was `truncate` inside a flex
  // row that was not itself min-w-0, so the nowrap address set the card's min-content width and pushed the whole grid
  // column — and the documents card beside it — past the viewport. The card is min-w-0, the address wraps instead of
  // being cut, and the status/open pair wraps below it when the row is narrow.
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="min-w-0 text-base flex items-center gap-2">
            <FileText className="h-4 w-4" />
            Active Files ({files.length})
          </CardTitle>
          {needAction > 0 && (
            <Badge variant="destructive" className="text-xs whitespace-nowrap">
              {needAction} need{needAction === 1 ? "s" : ""} action
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {files.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            <FileText className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">{emptyLine}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {files.slice(0, 6).map((file) => (
              <div
                key={file.id}
                className={`p-3 bg-muted/50 rounded-lg hover:bg-muted transition-colors ${getUrgencyIndicator(file.urgency)}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex-1 min-w-0 basis-48">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 break-words text-sm font-medium">{file.propertyAddress}</p>
                      {file.actionRequired && (
                        <Badge variant="outline" className="text-xs px-1.5 py-0 bg-orange-50 text-orange-800 border-orange-200">
                          {file.actionLabel || "Needs action"}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted-foreground">
                      {file.clientName && <span>{file.clientName}</span>}
                      {file.closeDate && (
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {new Date(file.closeDate).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge className={`text-xs ${getStatusColor(file.status)}`}>
                      {statusWords(file.status)}
                    </Badge>
                    {/* A WORD, as ONE link drawn as a button (wave 159 round QZ, lane TG): the bare eye icon was small and
                        unlabelled to the eye at 390, and it was a <button> inside an <a> — two controls for one action. */}
                    <Button asChild variant="outline" size="sm" className="min-h-touch px-3 md:min-h-0">
                      <Link href={getDetailLink(file)} aria-label={`View ${file.propertyAddress || "this file"}`}>View</Link>
                    </Button>
                  </div>
                </div>
              </div>
            ))}
            {files.length > 6 && (
              <Button asChild variant="ghost" size="sm" className="w-full mt-2">
                <Link href={partnerType === "vendor" ? "/vendor/jobs" : partnerType === "lender" ? "/lender/pipeline" : "/title/orders"}>
                  View all {files.length} files
                  <ChevronRight className="h-4 w-4 ml-1" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
