"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { 
  Mail, 
  MessageSquare, 
  Phone, 
  Plus, 
  Send, 
  Inbox, 
  Users,
  Zap,
  ChevronDown,
  Bell
} from "lucide-react"

interface CommunicationsCommandStripProps {
  onComposeEmail?: () => void
  onComposeSms?: () => void
  onStartCall?: () => void
  onQuickReply?: () => void
  unreadCount?: number
  urgentCount?: number
}

export function CommunicationsCommandStrip({
  onComposeEmail,
  onComposeSms,
  onStartCall,
  onQuickReply,
  unreadCount = 0,
  urgentCount = 0,
}: CommunicationsCommandStripProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 p-3 bg-muted/30 border rounded-lg min-w-0 max-w-full">
      {/* Primary Actions */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="gap-2 min-h-11 sm:min-h-9">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Message
            <ChevronDown className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={onComposeEmail}>
            <Mail className="h-4 w-4 mr-2" />
            Compose Email
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onComposeSms}>
            <MessageSquare className="h-4 w-4 mr-2" />
            Send SMS
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onStartCall}>
            <Phone className="h-4 w-4 mr-2" />
            Start Call
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button variant="outline" size="sm" className="gap-2 min-h-11 sm:min-h-9" onClick={onQuickReply}>
        <Zap className="h-4 w-4" aria-hidden="true" />
        Quick Reply
      </Button>

      {/* Navigation — Inbox and Sequences stay on the bar; the rest live in one "More" menu so the row never leaves a
          390 px viewport (wave 159 QZ, lane R5: seven peer buttons pushed "Intelligence" and "AI Chat" past the right
          edge and made the page scroll sideways). The bar wraps rather than overflows. */}
      <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
        <Button asChild variant="ghost" size="sm" className="gap-2 min-h-11 sm:min-h-9">
          <Link href="/dashboard/communications/inbox">
            <Inbox className="h-4 w-4" aria-hidden="true" />
            Inbox
            {unreadCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 text-xs bg-primary text-primary-foreground rounded-full">
                {unreadCount}
              </span>
            )}
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="gap-2 min-h-11 sm:min-h-9">
          <Link href="/dashboard/communications/sequences">
            <Users className="h-4 w-4" aria-hidden="true" />
            Sequences
          </Link>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-1 min-h-11 sm:min-h-9">
              More
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href="/dashboard/communications/outreach">
                <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                Outreach
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/communications/intelligence">
                <Zap className="h-4 w-4 mr-2" aria-hidden="true" />
                Intelligence
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/dashboard/chat">
                <MessageSquare className="h-4 w-4 mr-2" aria-hidden="true" />
                AI Chat
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Urgent Indicator */}
      {urgentCount > 0 && (
        <div className="flex items-center gap-2 px-3 py-1 bg-destructive/10 text-destructive rounded-md text-sm font-medium">
          <Bell className="h-4 w-4" />
          {urgentCount} urgent
        </div>
      )}
    </div>
  )
}
