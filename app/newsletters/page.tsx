import { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { NewslettersClient } from "./newsletters-client"
import { SubscribersPanel, type SubscribableContact } from "./subscribers-panel"
import { PersonalizePreviewPanel } from "./personalize-preview-panel"
// The ONE contact list a person sees as "my contacts" — the same scope, rule and read as My Contacts (app/crm/page.tsx).
import { getContacts } from "@/app/actions/contacts"

export const metadata: Metadata = {
  title: "Newsletters | Marketing Studio",
  description: "Create, manage, and send professional newsletters to your contacts",
}

export default async function NewslettersPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    redirect("/login")
  }

  // Resolve agent + brokerage — never throw, fall back to empty strings
  let brokerageId = ""
  let agentId = ""

  try {
    const { data: userData } = await supabase
      .from("users")
      .select("brokerage_id, user_type")
      .eq("id", user.id)
      .maybeSingle()

    brokerageId = userData?.brokerage_id ?? ""

    if (brokerageId) {
      const { data: agent } = await supabase
        .from("agents")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle()
      agentId = agent?.id ?? ""
    }
  } catch {
    // non-fatal — page renders with empty state
  }

  // Load stats in parallel — individual failures fall back to empty
  let campaigns: Array<{
    id: string
    status: string
    open_rate: number | null
    campaign_name: string
    subject_line: string
    created_at: string
    send_date: string | null
    defer_reason: string | null
    approval_status: string | null
  }> = []
  let totalSubscribers = 0

  try {
    const [campaignsResult, subscribersResult] = await Promise.all([
      brokerageId
        ? supabase
            .from("newsletter_campaigns")
            .select("id, status, open_rate, campaign_name, subject_line, created_at, send_date, defer_reason, approval_status")
            .eq("brokerage_id", brokerageId)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] as typeof campaigns, error: null }),
      brokerageId
        ? supabase
            .from("newsletter_subscribers")
            .select("id", { count: "exact", head: true })
            .eq("brokerage_id", brokerageId)
            .eq("status", "subscribed")
        : Promise.resolve({ count: 0, error: null }),
    ])

    campaigns = (campaignsResult as { data: typeof campaigns | null }).data ?? []
    totalSubscribers = (subscribersResult as { count: number | null }).count ?? 0
  } catch {
    // non-fatal — renders with empty campaign list
  }

  // Contacts the agent can put on the list by hand. The newsletter screen has
  // always shown a subscriber COUNT with no way to change it — the only writer
  // of newsletter_subscribers was the automatic lifecycle enrolment. This feeds
  // the manual lane (manageSubscribers / manageSubscriberBatch), both of which
  // had no caller anywhere in the tree.
  //
  // WAVE 159 · ROUND QZ · LANE FQ4 — THE PICKER IS MY CONTACTS, NOT "EVERY CONTACTS ROW RLS LETS THROUGH". It used to read
  // `contacts` by brokerage_id alone and lean on row security for the rest, so "From your contacts" could list people who
  // are not on the agent's My Contacts (21+ beside a book of 9 in the capture). The app-level scope My Contacts applies —
  // an agent's own rows (contacts.agent_id), a team lead's teams resolved NOW (teamLeadContactReach, which does not wait on
  // the m1465 RLS twin), the brokerage for its admins, soft-deleted rows out — lives in ONE reader, getContacts
  // (app/actions/contacts.ts), so the picker calls it rather than restating the rule. Tenant and seat come from the SESSION
  // inside it. A refused read is said on the panel (contactsUnavailable), never drawn as "you have no contacts".
  let subscribableContacts: SubscribableContact[] = []
  let contactsUnavailable = false
  if (brokerageId) {
    const result = await getContacts({ limit: 500 })
    if (!result.success) {
      console.error("[newsletters] contact list read failed:", (result as { error?: string }).error ?? "unknown")
      contactsUnavailable = true
    } else {
      const withEmail = ((result.contacts ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null; email_opt_out: boolean | null }>)
        .filter((c) => typeof c.email === "string" && c.email.trim() !== "")
      // Who is already on the list — read for exactly these addresses, so a row can say "Subscribed" and the two buttons
      // can count what each would change. A refused read leaves every row's status unknown (null), never "not subscribed".
      const emails = [...new Set(withEmail.map((c) => (c.email as string).trim().toLowerCase()))]
      const statusByEmail = new Map<string, string>()
      let statusKnown = true
      // In slices of 100 addresses: up to 500 in one `in.(…)` filter is a request URL some proxies refuse.
      for (let i = 0; i < emails.length && statusKnown; i += 100) {
        const { data: subRows, error: subError } = await supabase
          .from("newsletter_subscribers")
          .select("email, status")
          .eq("brokerage_id", brokerageId)
          .in("email", emails.slice(i, i + 100))
        if (subError) {
          console.error("[newsletters] subscriber status read failed:", subError.message)
          statusKnown = false
        } else {
          for (const r of subRows ?? []) {
            if (typeof r.email === "string") statusByEmail.set(r.email.trim().toLowerCase(), String(r.status ?? ""))
          }
        }
      }
      subscribableContacts = withEmail.map((c): SubscribableContact => {
        const status = statusKnown ? (statusByEmail.get((c.email as string).trim().toLowerCase()) ?? "") : null
        return {
          id: c.id,
          name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "Unnamed contact",
          email: c.email,
          optedOut: c.email_opt_out === true,
          subscription: status === null ? null : status === "subscribed" ? "subscribed" : status ? "unsubscribed" : "not_on_list",
        }
      })
    }
  }

  const activeCampaigns = campaigns.filter((c) => c.status === "scheduled").length
  const sentCampaigns = campaigns.filter((c) => c.status === "sent")
  // Averaged over the sent issues whose opens were MEASURED — a sent issue with no open rate on file is unknown, never a 0%
  // that drags the average down (lane FQ4). With none measured the tile says so instead of a number.
  const measured = sentCampaigns.filter((c) => typeof c.open_rate === "number")
  const avgOpenRate =
    measured.length > 0
      ? measured.reduce((sum, c) => sum + (c.open_rate as number), 0) / measured.length
      : null

  return (
    <NewslettersClient
      userId={user.id}
      agentId={agentId}
      brokerageId={brokerageId}
      campaigns={campaigns}
      stats={{
        activeCampaigns,
        totalSubscribers,
        avgOpenRate,
        totalCampaigns: campaigns.length,
        sentCampaigns: sentCampaigns.length,
      }}
      /* Under the campaign list, inside its container (aligned with the campaign cards), and never under the wizard. */
      belowList={
        <>
          <SubscribersPanel
            totalSubscribers={totalSubscribers}
            contacts={subscribableContacts}
            contactsUnavailable={contactsUnavailable}
          />
          {/* aiPersonalizeNewsletter had no caller AND a contact read that named
              two non-existent tables, so it failed on every invocation it never
              received. Both are fixed; this is its surface. */}
          <PersonalizePreviewPanel
            campaigns={campaigns.map((c) => ({
              id: c.id,
              label: c.subject_line || c.campaign_name || "Untitled campaign",
            }))}
            contacts={subscribableContacts.map((c) => ({ id: c.id, name: c.name }))}
          />
        </>
      }
    />
  )
}
