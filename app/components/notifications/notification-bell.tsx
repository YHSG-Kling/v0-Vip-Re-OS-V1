"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import {
  Bell,
  AlertCircle,
  TrendingUp,
  MessageSquare,
  CheckSquare,
  Info,
  BarChart2,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { shellTip } from "@/app/components/layout/shell-context"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  getNotifications,
  markNotificationRead,
  markAllRead,
  revokeWeekReviewAudioLinkAction,
  confirmPaidLeadWorking,
} from "@/app/actions/notifications"
import type { Notification } from "@/app/actions/notifications"

// WAVE 159 RESUME (owner ruling OC-9): the weekly brief carries a 48-hour link to the agent's own audio through the sign-in
// door (lib/kernel/week-in-review.ts). The bell offers it as "Listen" and lets the recipient revoke it at once.
const BRIEF_DOOR_LINK = /\/api\/documents\/open\?ref=[^\s"'<>]+/
function briefAudioLink(n: Notification): string | null {
  if (n.type !== "week_in_review" || !n.body) return null
  return BRIEF_DOOR_LINK.exec(n.body)?.[0] ?? null
}

// ── Type icon map ─────────────────────────────────────────────────────────────

function NotificationIcon({ type }: { type: string }) {
  const cls = "w-4 h-4 shrink-0 mt-0.5"
  switch (type) {
    case "lead_alert":
      return <AlertCircle className={`${cls} text-blue-500`} />
    case "qualified_lead_unassigned":
      return <AlertCircle className={`${cls} text-red-500`} />
    case "ghost_lead_exhausted":
      return <AlertCircle className={`${cls} text-amber-600`} />
    case "deal_update":
      return <TrendingUp className={`${cls} text-green-600`} />
    case "task_due":
      return <CheckSquare className={`${cls} text-orange-600`} />
    case "message_received":
      return <MessageSquare className={`${cls} text-purple-500`} />
    case "system_alert":
      return <Info className={`${cls} text-red-500`} />
    case "market_update":
      return <BarChart2 className={`${cls} text-cyan-600`} />
    case "ai_insight":
      return <Sparkles className={`${cls} text-yellow-700`} />
    default:
      return <Bell className={`${cls} text-gray-500`} />
  }
}

// ── Time ago helper ───────────────────────────────────────────────────────────

function timeAgo(isoString: string): string {
  const seconds = Math.floor(
    (Date.now() - new Date(isoString).getTime()) / 1000,
  )
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

// ── Entity URL resolver ───────────────────────────────────────────────────────

function resolveNotificationUrl(entityType: string | null, entityId: string | null): string | null {
  if (!entityType || !entityId) return null
  const id = encodeURIComponent(entityId)
  switch (entityType) {
    case "contact": return `/crm?contact=${id}`
    case "lead": return `/leads/${id}`
    case "transaction": return `/dashboard/transactions/${id}`
    case "listing": return `/dashboard/listings/${id}`
    case "open_house": return `/dashboard/open-houses?event=${id}`
    case "deal": return `/dashboard/transactions/${id}`
    case "showing": return `/dashboard/showings/prep/${id}`
    case "ad_campaign": return `/dashboard/campaigns/ads?campaign=${id}`
    default: return null
  }
}

// ── NotificationBell ──────────────────────────────────────────────────────────

export function NotificationBell() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(false)
  // Per-notification outcome of "Revoke link" — what the server said, never assumed.
  const [revoked, setRevoked] = useState<Record<string, string>>({})

  const [working, setWorking] = useState<Record<string, string>>({})
  const handleWorkingIt = async (notification: Notification) => {
    if (!notification.entity_id) return
    const result = await confirmPaidLeadWorking(notification.entity_id).catch(() => ({ success: false as const, error: "That could not be recorded — try again." }))
    setWorking((prev) => ({ ...prev, [notification.id]: result.success ? "Recorded. They stay with you." : (result.error ?? "That could not be recorded — try again.") }))
  }

  const handleRevokeBriefLink = async (notification: Notification, link: string) => {
    const result = await revokeWeekReviewAudioLinkAction(link).catch(() => ({ success: false as const, error: "The link could not be revoked — try again." }))
    setRevoked((prev) => ({ ...prev, [notification.id]: result.success ? "Link revoked — it no longer opens." : (result.error ?? "The link could not be revoked — try again.") }))
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length
  const displayCount = unreadCount > 99 ? "99+" : String(unreadCount)

  // Fetch notifications from server action
  const fetchNotifications = useCallback(async () => {
    try {
      const result = await getNotifications(20)
      if (result.success) {
        setNotifications(result.notifications)
      }
    } catch {
      // Silently ignore — empty state is shown
    }
  }, [])

  // Initial fetch + 60-second polling
  useEffect(() => {
    void fetchNotifications()
    const interval = setInterval(() => {
      void fetchNotifications()
    }, 60_000)
    return () => clearInterval(interval)
  }, [fetchNotifications])

  // Refresh when popover opens
  useEffect(() => {
    if (open) {
      void fetchNotifications()
    }
  }, [open, fetchNotifications])

  const handleMarkAllRead = async () => {
    setLoading(true)
    try {
      const result = await markAllRead()
      if (result.success) {
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
      }
    } finally {
      setLoading(false)
    }
  }

  const handleClickNotification = async (notification: Notification) => {
    if (!notification.is_read) {
      const result = await markNotificationRead(notification.id).catch(() => ({ success: false as const }))
      if (result.success) {
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notification.id ? { ...n, is_read: true } : n,
          ),
        )
      }
    }
    setOpen(false)
    const url = resolveNotificationUrl(notification.entity_type, notification.entity_id)
    if (url) router.push(url)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {/* The top bar's icon controls name themselves on hover and on keyboard focus (shellTip, wave 159 round QZ pass 9,
            lane WS); the bell sits near the bar's right edge, so its name is drawn right-aligned. */}
        <Button
          variant="ghost"
          size="icon"
          className={shellTip("end")}
          aria-label={`Notifications${unreadCount > 0 ? `, ${displayCount} unread` : ""}`}
          data-tip="Notifications"
        >
          <Bell className="w-5 h-5 text-gray-700" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 h-5 min-w-[1.25rem] px-1 rounded-full bg-red-600 text-white text-xs flex items-center justify-center font-semibold leading-none">
              {displayCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-[380px] p-0"
        sideOffset={8}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <h3 className="font-semibold text-sm text-gray-900">
            Notifications
            {unreadCount > 0 && (
              <span className="ml-2 text-xs font-normal text-gray-500">
                {unreadCount} unread
              </span>
            )}
          </h3>
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-blue-600 hover:text-blue-700 h-auto py-0.5 px-2"
              onClick={handleMarkAllRead}
              disabled={loading}
            >
              Mark all read
            </Button>
          )}
        </div>

        {/* Notification list */}
        <ScrollArea className="h-[360px]">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-[320px] text-center px-6">
              <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mb-3">
                <Bell className="w-5 h-5 text-gray-500" />
              </div>
              <p className="text-sm font-medium text-gray-900 mb-1">
                All caught up!
              </p>
              <p className="text-xs text-gray-500">
                You have no new notifications. We&apos;ll let you know when
                something needs your attention.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-gray-50">
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    className={`w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors flex gap-3 ${
                      !notification.is_read ? "bg-blue-50/40" : ""
                    }`}
                    onClick={() => void handleClickNotification(notification)}
                  >
                    {/* Unread indicator */}
                    <div className="flex flex-col items-center pt-0.5 gap-1">
                      <NotificationIcon type={notification.type} />
                      {!notification.is_read && (
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-sm leading-snug truncate ${
                            !notification.is_read
                              ? "font-semibold text-gray-900"
                              : "font-medium text-gray-700"
                          }`}
                        >
                          {notification.title}
                        </p>
                        <span className="text-xs text-gray-500 whitespace-nowrap shrink-0">
                          {timeAgo(notification.created_at)}
                        </span>
                      </div>
                      {notification.body && (
                        <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                          {notification.body}
                        </p>
                      )}
                    </div>
                  </button>
                  {notification.type === "paid_lead_watch_ask" && (
                    <div className="px-4 pb-3 pl-11 text-xs">
                      {working[notification.id] ? (
                        <span className="text-gray-600" role="status">{working[notification.id]}</span>
                      ) : (
                        <button type="button" className="text-blue-600 hover:text-blue-700 font-medium" onClick={() => void handleWorkingIt(notification)}>
                          I&apos;m working it
                        </button>
                      )}
                    </div>
                  )}
                  {(() => {
                    const link = briefAudioLink(notification)
                    if (!link) return null
                    return (
                      <div className="flex items-center gap-3 px-4 pb-3 pl-11 text-xs">
                        {revoked[notification.id] ? (
                          <span className="text-gray-600" role="status">{revoked[notification.id]}</span>
                        ) : (
                          <>
                            <a href={link} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-700 font-medium">
                              Listen
                            </a>
                            <button
                              type="button"
                              className="text-gray-600 hover:text-red-700 underline-offset-2 hover:underline"
                              onClick={() => void handleRevokeBriefLink(notification, link)}
                            >
                              Revoke link
                            </button>
                          </>
                        )}
                      </div>
                    )
                  })()}
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
