"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import {
  FileText,
  Upload,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  Eye,
} from "lucide-react"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

interface DocumentStatus {
  id: string
  name: string
  type: string
  status: "pending" | "uploaded" | "approved" | "rejected" | "expired"
  required: boolean
  dueDate?: string
  uploadedAt?: string
  fileUrl?: string
  rejectionReason?: string
  /** The transaction this document belongs to — lets the default Upload
   *  action (see uploadHrefFor below) send the caller to the RIGHT deal's
   *  upload page on an aggregate, multi-transaction dashboard mount. */
  transactionId?: string
}

interface ExternalDocStatusPanelProps {
  partnerType: "vendor" | "lender" | "title"
  partnerId: string
  /**
   * optional by design: this scopes the whole panel to ONE transaction. Both
   * live mounts (app/title/dashboard/page.tsx, app/lender/dashboard/page.tsx)
   * are aggregate dashboards showing a partner's documents across ALL of
   * their transactions on purpose — a per-transaction portal view is where
   * this would be passed, and none exists yet for either partner type.
   */
  transactionId?: string
  documents: DocumentStatus[]
  /**
   * optional by design: `void`-returning, so it can never be a Server Action
   * (Next.js only allows an `async` function to cross the Server→Client
   * Component prop boundary), and both live mounts are Server Component
   * pages — there is no working value either page could ever pass here. The
   * component supplies its own default (uploadHrefFor, below) when this is
   * absent; the prop stays for a future Client Component caller.
   */
  onUpload?: (docType: string, context: { partnerId: string; partnerType: string }) => void
  /**
   * optional by design: same `void`-return / Server Component boundary as
   * onUpload. Defaults to the identical signed-URL open that onDownload
   * already falls back to (handleDownload, below) — View and Download are
   * the same safe action, they only differ in icon/intent.
   */
  onView?: (docId: string, context: { partnerId: string; partnerType: string }) => void
  /**
   * optional by design: defaults to the session-authorized
   * GET /api/external-portal/documents/download route (downloadViaPortalRoute,
   * below) when no override is supplied — see that route's own header for why
   * partnerId/partnerType are deliberately not sent back to it. Kept as a
   * Promise-returning override point since, unlike onUpload/onView, this
   * signature COULD cross from a Server Component as a real Server Action.
   */
  onDownload?: (docId: string, context: { partnerId: string; partnerType: string }) => Promise<{ success: boolean; error?: string }>
}

export function ExternalDocStatusPanel({
  partnerType,
  partnerId,
  transactionId,
  documents,
  onUpload,
  onView,
  onDownload,
}: ExternalDocStatusPanelProps) {
  const router = useRouter()
  const [expandedDoc, setExpandedDoc] = useState<string | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)

  // Kernel OS contract: scoped to specific transaction per partner
  // Filter documents to only show those for this transaction if transactionId is provided
  const scopedDocuments = transactionId
    ? documents.filter(doc => doc.transactionId === transactionId)
    : documents

  // Default destination for the Upload button when no onUpload override is
  // supplied (see the prop's own JSDoc — this is the only working path from
  // either live, Server Component mount). Each of these pages already has
  // the real upload UI + storage flow built (LenderDocumentUpload /
  // TitleDocumentUpload — react-dropzone + lib/storage/put-and-sign + the
  // matching uploadXDocument action), so this navigates there rather than
  // re-implementing a second upload surface inline.
  const uploadHrefFor = (doc: DocumentStatus): string | null => {
    if (!doc.transactionId) return null
    switch (partnerType) {
      case "lender": return `/portal/lender/${doc.transactionId}`
      case "title": return `/portal/title/${doc.transactionId}`
      case "vendor": return `/portal/vendor?jobId=${doc.transactionId}`
      default: return null
    }
  }

  // ── THE ROUTE HAD NO CALLER AND THE BUTTON HAD NO HANDLER (wave H5) ───────
  // GET /api/external-portal/documents/download is fully built and hardened —
  // its header records a live-verified IDOR that was closed by making the
  // SESSION the authorization subject, and it writes a document_downloads audit
  // row on every hand-off. Nothing in the tree addressed it, and the Download
  // button here only rendered when an `onDownload` prop was supplied, which
  // NEITHER mount does (app/title/dashboard/page.tsx:218,
  // app/lender/dashboard/page.tsx:184). Two halves of one capability, each
  // waiting on the other.
  //
  // The default path is implemented HERE rather than threaded as a prop from
  // those pages: both are server components, so an async prop would have to
  // become a server action, and the route already IS the server half. The
  // `onDownload` prop is kept and still wins where a mount supplies one.
  //
  // NO partnerId / partnerType IS SENT. The route deliberately removed both
  // query parameters — they named the access SUBJECT without proving the caller
  // was it — so sending them back would reintroduce the exact shape that was
  // repaired. The caller's session is the subject; docId is the only input.
  const downloadViaPortalRoute = async (
    docId: string,
  ): Promise<{ success: boolean; error?: string; fileUrl?: string }> => {
    try {
      const res = await fetch(`/api/external-portal/documents/download?docId=${encodeURIComponent(docId)}`)
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.success) {
        // The route answers 401 / 404 / 503 with distinct meanings and never
        // leaks whether the document exists; its message is passed through as
        // written rather than flattened into "failed".
        return { success: false, error: body?.error ?? `Download refused (${res.status})` }
      }
      return { success: true, fileUrl: body?.document?.fileUrl as string | undefined }
    } catch (error) {
      console.error("[external-portal] download request failed:", error)
      return { success: false, error: "The download request could not be sent." }
    }
  }

  const handleDownload = async (doc: DocumentStatus) => {
    setDownloading(doc.id)
    try {
      // Pass partnerId context to a caller-supplied handler (legacy prop path);
      // otherwise go straight to the session-authorized portal route.
      const result = onDownload
        ? await onDownload(doc.id, { partnerId, partnerType })
        : await downloadViaPortalRoute(doc.id)
      if (result.success) {
        const fileUrl = (result as { fileUrl?: string }).fileUrl
        if (fileUrl) window.open(fileUrl, "_blank", "noopener,noreferrer")
        // "Downloaded" is only claimed when a URL actually came back; a success
        // with no file is reported as what it is.
        toast.success(fileUrl ? "Document opened" : "Document released, but no file URL was returned")
      } else {
        toast.error(result.error || "Failed to download document")
      }
    } catch (error) {
      console.error("[v0] Error downloading document:", error)
      toast.error("An error occurred")
    } finally {
      setDownloading(null)
    }
  }

  const getStatusIcon = (status: DocumentStatus["status"]) => {
    switch (status) {
      case "approved":
        return <CheckCircle2 className="h-4 w-4 text-green-600" />
      case "uploaded":
        return <Clock className="h-4 w-4 text-blue-500" />
      case "rejected":
        return <AlertCircle className="h-4 w-4 text-red-500" />
      case "expired":
        return <AlertCircle className="h-4 w-4 text-orange-600" />
      default:
        return <FileText className="h-4 w-4 text-gray-500" />
    }
  }

  const getStatusBadge = (status: DocumentStatus["status"]) => {
    switch (status) {
      case "approved":
        return <Badge className="bg-green-100 text-green-700 border-green-200">Approved</Badge>
      case "uploaded":
        return <Badge className="bg-blue-100 text-blue-700 border-blue-200">Uploaded</Badge>
      case "rejected":
        return <Badge className="bg-red-100 text-red-700 border-red-200">Rejected</Badge>
      case "expired":
        return <Badge className="bg-orange-100 text-orange-700 border-orange-200">Expired</Badge>
      default:
        return <Badge className="bg-gray-100 text-gray-700 border-gray-200">Pending</Badge>
    }
  }

  const completedCount = documents.filter((d) => d.status === "approved" || d.status === "uploaded").length
  const requiredCount = documents.filter((d) => d.required).length
  const completedRequired = documents.filter((d) => d.required && (d.status === "approved" || d.status === "uploaded")).length
  const progressPercent = requiredCount > 0 ? Math.round((completedRequired / requiredCount) * 100) : 100

  // Partner-specific document title per Kernel OS contract. Not "Required …": no caller models requiredness (every row
  // arrives `required: false`), so a heading that promised a checklist sat over a list that is only what is on file.
  const getDocumentTitle = () => {
    switch (partnerType) {
      case "vendor":
        return "Vendor documents"
      case "lender":
        return "Lender documents"
      case "title":
        return "Title company documents"
      default:
        return "Document status"
    }
  }

  // min-w-0: this card sits in a grid column beside ExternalActiveFilesPanel; a grid item's min-width is auto, so a nowrap
  // file name set its width and the empty-state line ran off a 390 px screen (wave 159 round QZ, lane SF).
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="min-w-0 text-base flex items-center gap-2">
            <FileText className="h-4 w-4" />
            {getDocumentTitle()}
          </CardTitle>
          {/* "0/0 Complete" claimed a checklist with nothing on it. The count says what is ON FILE; the required share is
              shown only when a caller marks a document required. */}
          {documents.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {requiredCount > 0 ? `${completedRequired}/${requiredCount} required uploaded` : `${completedCount} of ${documents.length} on file`}
            </span>
          )}
        </div>
        {/* With nothing marked required, a full bar and "100% uploaded" would claim a check that never ran. */}
        {requiredCount > 0 && (
          <div className="mt-2">
            <Progress value={progressPercent} className="h-2" />
            <p className="text-xs text-muted-foreground mt-1">
              {progressPercent}% of required documents uploaded
            </p>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {documents.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            <FileText className="h-8 w-8 mx-auto mb-2 opacity-50" />
            {/* "on this file" named a file the dashboard never selected — it aggregates every file the partner is on. */}
            <p className="text-sm">No documents are on your files yet. Documents you or the agent upload to a file appear here.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {scopedDocuments.map((doc) => (
              <div key={doc.id}>
                <div
                  className="p-3 bg-muted/50 rounded-lg cursor-pointer hover:bg-muted transition-colors"
                  onClick={() => setExpandedDoc(expandedDoc === doc.id ? null : doc.id)}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0 basis-40">
                      {getStatusIcon(doc.status)}
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-words">
                          {doc.name}
                          {doc.required && <span className="text-red-600 ml-1">*</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">{doc.type}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {getStatusBadge(doc.status)}
                      {doc.status === "pending" && (onUpload || uploadHrefFor(doc)) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 md:h-7"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (onUpload) { onUpload(doc.type, { partnerId, partnerType }); return }
                            const href = uploadHrefFor(doc)
                            if (href) router.push(href)
                          }}
                        >
                          <Upload className="h-3 w-3 mr-1" />
                          Upload
                        </Button>
                      )}
                      {doc.fileUrl && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-9 w-9 p-0 md:h-7 md:w-7"
                            onClick={(e) => {
                              e.stopPropagation()
                              // onView is void-returning (see its own JSDoc) — when a
                              // caller supplies one, it wins; otherwise View opens the
                              // document the SAME safe way Download does (they were a
                              // no-op here before: this button called onView unconditionally
                              // and neither live mount ever passed one).
                              if (onView) { onView(doc.id, { partnerId, partnerType }); return }
                              void handleDownload(doc)
                            }}
                            disabled={downloading === doc.id}
                            title="View document"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          {/* Always rendered now: the panel has its own
                              session-authorized download path, so the control
                              is no longer gated on a prop nothing passes. */}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-9 w-9 p-0 md:h-7 md:w-7"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleDownload(doc)
                            }}
                            disabled={downloading === doc.id}
                            title="Download document"
                          >
                            <Download className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                {expandedDoc === doc.id && (
                  <div className="p-3 border-l-2 border-muted-foreground/30 ml-6 mt-1 bg-muted/25 rounded text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium">Document ID:</span>
                      <span className="text-muted-foreground">{doc.id}</span>
                    </div>
                    {doc.dueDate && (
                      <div className="flex justify-between">
                        <span className="font-medium">Due Date:</span>
                        <span className="text-muted-foreground">{doc.dueDate}</span>
                      </div>
                    )}
                    {doc.uploadedAt && (
                      <div className="flex justify-between">
                        <span className="font-medium">Uploaded:</span>
                        <span className="text-muted-foreground">{doc.uploadedAt}</span>
                      </div>
                    )}
                    {doc.status === "rejected" && doc.rejectionReason && (
                      <div className="p-2 bg-red-50 rounded border border-red-100 mt-2">
                        <p className="font-medium text-red-700">Rejection Reason:</p>
                        <p className="text-red-600 mt-1">{doc.rejectionReason}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
