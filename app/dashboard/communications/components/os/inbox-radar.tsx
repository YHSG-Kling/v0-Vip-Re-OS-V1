"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { 
  Inbox, 
  Mail, 
  MessageSquare, 
  Phone, 
  Clock, 
  TrendingUp,
  TrendingDown,
  Facebook,
  Instagram,
  Linkedin,
  Twitter,
  Youtube,
  Globe,
  Reply
} from "lucide-react"
import { formatWaitTime } from "./response-pressure-panel"

// Social platform icons mapping
const SOCIAL_ICONS: Record<string, typeof Facebook> = {
  facebook: Facebook,
  instagram: Instagram,
  linkedin: Linkedin,
  twitter: Twitter,
  youtube: Youtube,
  tiktok: Globe, // Using Globe as fallback
  pinterest: Globe,
  google_business: Globe,
}

interface SocialChannelCount {
  platform: string
  unread: number
  label: string
}

interface InboxRadarProps {
  totalUnread: number
  emailUnread: number
  smsUnread: number
  /** null: voicemail is not tracked for this inbox — "—", never a reassuring 0. */
  voicemailCount: number | null
  /** Minutes; null when no reply was measured in the window — "—" and "no replies in 30 days", never an invented number. */
  avgResponseTime: number | null
  responseTimeTrend: "up" | "down" | "stable" | null
  /**
   * The awaiting-reply queue the Response Pressure panel draws (wave 159 round QZ, lane SF): how many threads wait on the
   * agent and the longest wait, both read from THAT list so the tile and the panel say one thing. null: the read failed.
   */
  awaitingReply: { count: number; oldestHours: number | null } | null
  // Social media channel counts
  socialChannels?: SocialChannelCount[]
  totalSocialUnread?: number
}

export function InboxRadar({
  totalUnread,
  emailUnread,
  smsUnread,
  voicemailCount,
  avgResponseTime,
  responseTimeTrend,
  awaitingReply,
  socialChannels = [],
  totalSocialUnread = 0,
}: InboxRadarProps) {
  const getUrgencyColor = (hours: number) => {
    if (hours > 24) return "text-destructive"
    if (hours > 4) return "text-amber-700"
    return "text-muted-foreground"
  }

  const formatResponseTime = (minutes: number) => {
    if (minutes < 60) return `${minutes}m`
    if (minutes < 1440) return `${Math.round(minutes / 60)}h`
    return `${Math.round(minutes / 1440)}d`
  }

  const getSocialIcon = (platform: string) => {
    return SOCIAL_ICONS[platform.toLowerCase()] || Globe
  }

  // Calculate combined total including social
  const grandTotal = totalUnread + totalSocialUnread

  return (
    <div className="space-y-4">
      {/* Primary Channels */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        {/* Unread — conversations.unread_count, every channel. It is NOT the awaiting-reply count: a message can be read
            and still unanswered, so the two tiles are named for what each counts (wave 159 round QZ, lane SF — this tile
            read "Total Inbox", which a person took for the size of the queue below it). */}
        <Card className="border-l-4 border-l-primary">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Inbox className="h-4 w-4" />
              Unread
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{grandTotal}</div>
            <p className="text-xs text-muted-foreground mt-1">all channels</p>
          </CardContent>
        </Card>

        {/* Email Unread */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Mail className="h-4 w-4" />
              Email
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{emailUnread}</div>
            <p className="text-xs text-muted-foreground mt-1">unread emails</p>
          </CardContent>
        </Card>

        {/* SMS Unread */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <MessageSquare className="h-4 w-4" />
              SMS
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{smsUnread}</div>
            <p className="text-xs text-muted-foreground mt-1">unread texts</p>
          </CardContent>
        </Card>

        {/* Voicemail */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Phone className="h-4 w-4" />
              Voicemail
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{voicemailCount ?? "—"}</div>
            <p className="text-xs text-muted-foreground mt-1">{voicemailCount === null ? "voicemail not tracked here" : "new voicemails"}</p>
          </CardContent>
        </Card>

        {/* Awaiting your reply — the SAME list the Response Pressure panel draws, with its one age. It replaced an "Urgent"
            tile whose 0 was printed whether or not any message had been read for urgency; urgency now lives where it is
            measured — the Critical count in Sentiment & Urgency and the strip's "N urgent" badge. */}
        <Card className={awaitingReply && awaitingReply.count > 0 ? "border-amber-500/60" : ""}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Reply className="h-4 w-4" />
              Awaiting your reply
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold" data-awaiting-reply={awaitingReply ? awaitingReply.count : "unread"}>
              {awaitingReply ? awaitingReply.count : "—"}
            </div>
            <p className={`text-xs mt-1 ${awaitingReply?.oldestHours != null ? getUrgencyColor(awaitingReply.oldestHours) : "text-muted-foreground"}`}>
              {awaitingReply == null
                ? "could not be read just now"
                : awaitingReply.oldestHours != null
                  ? `oldest waiting ${formatWaitTime(awaitingReply.oldestHours)}`
                  : "nobody is waiting on you"}
            </p>
          </CardContent>
        </Card>

        {/* Response Time */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Avg Response
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <span className="text-3xl font-bold" data-avg-response={avgResponseTime ?? "none"}>
                {avgResponseTime === null ? "—" : formatResponseTime(avgResponseTime)}
              </span>
              {responseTimeTrend === "down" && <TrendingDown className="h-4 w-4 text-green-600" />}
              {responseTimeTrend === "up" && <TrendingUp className="h-4 w-4 text-destructive" />}
            </div>
            <p className="text-xs text-muted-foreground mt-1">{avgResponseTime === null ? "no replies in 30 days" : "last 30 days"}</p>
          </CardContent>
        </Card>
      </div>

      {/* Social Media Channels */}
      {(socialChannels.length > 0 || totalSocialUnread > 0) && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
            <Globe className="h-4 w-4" />
            Social Media DMs
          </h3>
          <div className="grid grid-cols-3 md:grid-cols-6 lg:grid-cols-8 gap-3">
            {/* Total Social */}
            <Card className="border-l-4 border-l-blue-500">
              <CardHeader className="pb-1 pt-3">
                <CardTitle className="text-xs font-medium text-muted-foreground">All Social</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="text-2xl font-bold">{totalSocialUnread}</div>
              </CardContent>
            </Card>

            {/* Individual platforms */}
            {socialChannels.map((channel) => {
              const Icon = getSocialIcon(channel.platform)
              return (
                <Card key={channel.platform} className={channel.unread > 0 ? "bg-accent/50" : ""}>
                  <CardHeader className="pb-1 pt-3">
                    <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                      <Icon className="h-3 w-3" />
                      {channel.label}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="text-2xl font-bold">{channel.unread}</div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
