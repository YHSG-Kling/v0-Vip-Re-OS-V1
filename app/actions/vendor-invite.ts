"use server"

/**
 * Vendor invite-to-platform handshake.
 *
 * inviteVendorToPlatformAction:
 *   Caller: any admin / broker / team_lead / agent within a brokerage (round 15
 *   opened invites to every tier). The gate is the SHARED predicate
 *   lib/vendors/vendor-scope.ts:canInviteVendors — this file no longer keeps a
 *   local INVITE_ALLOWED_ROLES copy, so there is one role list, not two that
 *   have to be kept in step.
 *   Creates a vendor_invitations row with a cryptographically random token,
 *   sends a Supabase invite email pointing the vendor to /vendor-invite/[token].
 *
 *   ROUND 37 (attribution): the vendor row records WHO brought the vendor —
 *   vendors.invited_by_user_id (first inviter wins) + vendors.invited_by_team_id
 *   (the inviter's led team, else membership team) — migration 1106. Pre-migration
 *   the stamp is a logged no-op; the invite itself never fails on attribution.
 *   The invite email is the EXISTING governed send (svc.auth.admin
 *   .inviteUserByEmail — the Supabase auth invite every platform invitation
 *   rides); no new raw sender is introduced here.
 *
 * acceptVendorInviteAction:
 *   Caller: vendor (after authenticating via the magic link in the invite email).
 *   Verifies the token is pending + unexpired, then:
 *     1. Upserts a users row with user_type='vendor', brokerage_id from invitation
 *     2. Creates a user_role_assignments row linking auth user_id ↔ vendor_id
 *     2b. Links the tenant's existing contact row(s) with the invitation's email to the vendor
 *         (contacts.vendor_id — lib/kernel/vendor-seat-contact.ts; wave 103, lane 103D; link only)
 *     3. Marks the invitation 'accepted' with accepted_by + accepted_at
 *
 * The vendor portal (/portal/vendor) already reads user_role_assignments.vendor_id,
 * so once acceptance completes the vendor lands on a working portal.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { siteUrl } from "@/lib/platform/site-url"
import { randomBytes } from "node:crypto"
import { canInviteVendors, resolveVendorActorScope } from "@/lib/vendors/vendor-scope"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

/**
 * Best-effort first-inviter-wins attribution stamp on the vendor row
 * (migration 1106 columns). The `.is("invited_by_user_id", null)` filter makes
 * a second inviter a no-op — the vendor stays attributed to whoever brought
 * them first. Pre-migration (columns absent) this logs and returns; the invite
 * flow never fails on attribution.
 */
async function stampVendorInviteAttribution(
  svc: ReturnType<typeof createServiceClient>,
  args: { vendorId: string; invitedByUserId: string; invitedByTeamId: string | null },
): Promise<void> {
  const { error } = await svc
    .from("vendors")
    .update({
      invited_by_user_id: args.invitedByUserId,
      invited_by_team_id: args.invitedByTeamId,
    })
    .eq("id", args.vendorId)
    .is("invited_by_user_id", null)
  if (error) {
    // 42703 (undefined column) pre-migration — honest log, never fatal.
    console.warn(
      `[vendor-invite] attribution stamp skipped (${error.message}) — apply migration 1106 (vendors.invited_by_user_id / invited_by_team_id) to record who brought each vendor.`,
    )
  }
  // WAVE 159 resume (lane 159A1 — owner ruling OC-10): THE SPONSORING OFFICE. Vendor earnings are shown to the office that
  // sponsors the vendor (app/actions/vendor-payments.ts getVendorEarningsSummary reads vendors.sponsor_location_id), so the
  // invite records it: the inviter's office (lib/kernel/resolve-user-office.ts resolveRecordOffice — the team's office, else
  // the inviter's own office pin), first sponsor wins (`.is("sponsor_location_id", null)`), inside the vendor's own tenant.
  // A separate write from the 1106 stamp: until the owner applies m1365 the column is absent, this logs and the reader fails
  // closed (sponsor unknown → only the tenant owner / finance see the vendor's earnings). Never fatal to the invite.
  const { data: v, error: vErr } = await svc.from("vendors").select("brokerage_id").eq("id", args.vendorId).maybeSingle()
  const brokerageId = (v as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (vErr || !brokerageId) {
    if (vErr) console.warn(`[vendor-invite] sponsoring office not recorded — the vendor could not be read (${vErr.message})`)
    return
  }
  const { data: inviterAgent, error: agentErr } = await svc.from("agents").select("id").eq("user_id", args.invitedByUserId).eq("brokerage_id", brokerageId).maybeSingle()
  if (agentErr) { console.warn(`[vendor-invite] sponsoring office not recorded — the inviter could not be read (${agentErr.message})`); return }
  const { resolveRecordOffice } = await import("@/lib/kernel/resolve-user-office")
  let office = await resolveRecordOffice(svc, brokerageId, { teamId: args.invitedByTeamId, agentId: (inviterAgent as { id?: string } | null)?.id ?? null })
  if (office.ok && !office.locationId) {
    const { data: u, error: uErr } = await svc.from("users").select("location_id").eq("id", args.invitedByUserId).eq("brokerage_id", brokerageId).maybeSingle()
    if (uErr) office = { ok: false, error: uErr.message }
    else office = { ok: true, locationId: (u as { location_id?: string | null } | null)?.location_id ?? null, teamId: office.teamId }
  }
  if (!office.ok) { console.warn(`[vendor-invite] sponsoring office not recorded — ${office.error}`); return }
  if (!office.locationId) return // the inviter has no office: the sponsor stays unknown (tenant owner / finance only)
  const { error: sponsorErr } = await svc.from("vendors").update({ sponsor_location_id: office.locationId })
    .eq("id", args.vendorId).eq("brokerage_id", brokerageId).is("sponsor_location_id", null)
  if (sponsorErr) console.warn(`[vendor-invite] sponsoring office not recorded (${sponsorErr.message}) — apply m1365 (vendors.sponsor_location_id).`)
}

const INVITE_TTL_DAYS = 14

/** Roles that may REVOKE a pending invite — leadership only (an agent may bring
 *  a vendor in, but pulling the invite back is a brokerage decision). Kept here
 *  rather than in vendor-scope because nothing else needs it; the INVITE side
 *  now defers to lib/vendors/vendor-scope.ts:canInviteVendors so the two copies
 *  of that list cannot drift apart. */
function generateInviteToken(): string {
  // 32 random bytes → 43 url-safe base64 chars. Plenty of entropy
  // (~256 bits) and short enough for a clean URL.
  return randomBytes(32).toString("base64url")
}

// ── INVITE ───────────────────────────────────────────────────────────────────

export interface InviteVendorInput {
  vendorId:        string
  customMessage?:  string
}

export interface InviteVendorResult {
  ok:           boolean
  error?:       string
  invitationId?: string
  inviteUrl?:   string
  /** Whether the invitation EMAIL actually went out. The invitation row is the
   *  durable artifact and is created either way, but the send is a separate
   *  provider call that can fail (already-registered address, SMTP outage) —
   *  and a UI that says "invitation sent" over a failed send is exactly the
   *  "reports success without doing the thing" defect. `false` means: the link
   *  is live, hand it over yourself. */
  emailSent?:   boolean
  emailError?:  string
  /** True when an unexpired pending invitation already existed and was reused
   *  instead of minting a second token. */
  reused?:      boolean
}

export async function inviteVendorToPlatformAction(
  input: InviteVendorInput,
): Promise<InviteVendorResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }

  // `error` is read deliberately: supabase-js RESOLVES a refused query, so
  // `data: null` from an RLS denial is indistinguishable from "no such user"
  // unless the error is inspected. Both paths refuse — the gate fails CLOSED —
  // but a denied read must say so rather than blame the brokerage config.
  const { data: caller, error: callerErr } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (callerErr) return { ok: false, error: `Could not verify your account: ${callerErr.message}` }

  if (!caller?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!canInviteVendors(caller.user_type)) {
    return { ok: false, error: "Forbidden — your role cannot invite vendors" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<InviteVendorResult>({ brokerageId: caller.brokerage_id, action: "vendor.invitation.send", actor: { type: "user", userId: user.id }, subject: { type: "vendor", id: input.vendorId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: { custom_message: !!input.customMessage } }, async () => {

  const svc = createServiceClient()

  // Look up vendor — must exist and belong to the caller's brokerage.
  const { data: vendor, error: vendorErr } = await svc
    .from("vendors")
    .select("id, name, email, brokerage_id")
    .eq("id", input.vendorId)
    .maybeSingle()
  if (vendorErr) return { ok: false, error: `Could not read the vendor record: ${vendorErr.message}` }
  if (!vendor) return { ok: false, error: "Vendor not found" }
  if (vendor.brokerage_id !== caller.brokerage_id) {
    return { ok: false, error: "Forbidden — vendor belongs to another brokerage" }
  }
  if (!vendor.email) {
    return { ok: false, error: "Vendor record has no email — add one before inviting" }
  }

  // If a pending invite already exists for this vendor + email, reuse it
  // (idempotent — clicking "Invite" twice should not flood the vendor's inbox).
  const { data: existing, error: existingErr } = await svc
    .from("vendor_invitations")
    .select("id, token, expires_at")
    .eq("vendor_id", vendor.id)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  // A failed lookup must NOT fall through to "no pending invite" — that would
  // mint a second live token for the same vendor on every retry.
  if (existingErr) {
    return { ok: false, error: `Could not check for an existing invitation: ${existingErr.message}` }
  }

  let invitationId: string
  let token: string

  if (existing) {
    invitationId = existing.id as string
    token        = existing.token as string
  } else {
    token = generateInviteToken()
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 3600 * 1000).toISOString()

    const { data: inv, error } = await svc
      .from("vendor_invitations")
      .insert({
        vendor_id:      vendor.id,
        brokerage_id:   caller.brokerage_id,
        invited_by:     user.id,
        email:          vendor.email.toLowerCase(),
        token,
        status:         "pending",
        expires_at:     expiresAt,
        custom_message: input.customMessage ?? null,
      })
      .select("id")
      .single()
    if (error || !inv) {
      return { ok: false, error: `Failed to create invitation: ${error?.message ?? "unknown"}` }
    }
    invitationId = inv.id as string
  }

  // Attribution (round 37): record WHO brought this vendor on the vendor row.
  // Led team wins over membership team (teams.team_lead_id is users.id).
  const actorScope = await resolveVendorActorScope(svc, {
    userId: user.id,
    userType: caller.user_type ?? "",
    brokerageId: caller.brokerage_id,
  })
  await stampVendorInviteAttribution(svc, {
    vendorId: vendor.id,
    invitedByUserId: user.id,
    invitedByTeamId: actorScope.ledTeamId ?? actorScope.membershipTeamId,
  })

  // THE ONE PUBLIC-ORIGIN RESOLVER (wave 148, lane 148A) — NEXT_PUBLIC_APP_URL, else the deployment's VERCEL_URL.
  const appUrl    = siteUrl()
  const inviteUrl = `${appUrl}/vendor-invite/${token}`

  // Send Supabase auth invite. The magic link drops them at /auth/callback;
  // /auth/callback then redirects to /vendor-invite/[token] (next param) where
  // accept-form.tsx finalizes the link to user_role_assignments.
  let emailSent = false
  let emailError: string | undefined
  try {
    // supabase-js resolves this call with { error } rather than throwing on a
    // provider refusal, so the error is read explicitly — a swallowed refusal
    // here is what made "Invitation sent" a claim nobody had checked.
    const { error: sendErr } = await svc.auth.admin.inviteUserByEmail(
      vendor.email.toLowerCase(),
      {
        data: {
          first_name:     vendor.name?.split(" ")[0] ?? "Vendor",
          last_name:      vendor.name?.split(" ").slice(1).join(" ") ?? "",
          user_type:      "vendor",
          brokerage_id:   caller.brokerage_id,
          invitation_id:  invitationId,
          custom_message: input.customMessage ?? null,
        },
        // No origin → no redirect (the auth provider's Site URL), never a relative one.
        redirectTo: appUrl ? `${appUrl}/auth/callback?next=${encodeURIComponent(`/vendor-invite/${token}`)}` : undefined,
      },
    )
    if (sendErr) emailError = sendErr.message
    else emailSent = true
  } catch (err: any) {
    emailError = err?.message ?? "unknown send failure"
  }
  if (!emailSent) {
    console.warn(`[inviteVendor] invitation ${invitationId} created but email not sent: ${emailError}`)
  }

  return { ok: true, invitationId, inviteUrl, emailSent, emailError, reused: !!existing }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}

// ── ACCEPT ───────────────────────────────────────────────────────────────────

export interface AcceptVendorInviteResult {
  ok:        boolean
  error?:    string
  vendorId?: string
  redirectTo?: string
}

export async function acceptVendorInviteAction(
  token: string,
): Promise<AcceptVendorInviteResult> {
  if (!token || token.length < 16) return { ok: false, error: "Invalid invitation token" }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "You must be signed in to accept this invitation" }
  if (!user.email) return { ok: false, error: "Your account has no email on file" }

  const svc = createServiceClient()

  // Read invitation — service client to bypass tenant RLS on read (we'll
  // enforce email match below).
  const { data: invitation } = await svc
    .from("vendor_invitations")
    .select("id, vendor_id, brokerage_id, email, status, expires_at, invited_by")
    .eq("token", token)
    .maybeSingle()
  if (!invitation) return { ok: false, error: "Invitation not found" }
  if (invitation.status !== "pending") {
    return { ok: false, error: `Invitation already ${invitation.status}` }
  }
  if (new Date(invitation.expires_at).getTime() < Date.now()) {
    // Mark expired so admins can clean up
    await sentinelWrite(svc, svc.from("vendor_invitations").update({ status: "expired" }).eq("id", invitation.id), { table: "vendor_invitations", flow: "vendor_invitations_write", reason: "expiry stamp; the expired response is returned regardless" })
    return { ok: false, error: "Invitation has expired — ask the brokerage to send a new one" }
  }

  // Email must match the invitation (defense against forwarded links)
  if (user.email.toLowerCase() !== (invitation.email as string).toLowerCase()) {
    return { ok: false, error: "Sign in with the invited email address" }
  }

  // Upsert the users row — vendor user_type, scoped to inviting brokerage
  const { data: existingUser } = await svc
    .from("users")
    .select("id, user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  if (existingUser) {
    // ── A SHARED VENDOR SHARES ITS BILLING IDENTITY, NOT YET ITS SEAT ────────
    // §5 says a vendor already on the platform MAY be used by other brokerages,
    // and may not be charged for platform use a second time. The BILLING half of
    // that is built and enforced in the database (m549: vendors.platform_vendor_id
    // + vendor_platform_use_already_paid + the enforce_..._single_charge triggers).
    // The LOGIN half is not, and it is not a forgotten `if` — it is unrepresentable
    // twice over, both verified against the live schema:
    //
    //   · `users.brokerage_id` is a single scalar, so a vendor user belongs to
    //     exactly one tenant;
    //   · `user_role_assignments` carries UNIQUE (user_id, role)
    //     (user_role_assignments_user_role_unique), so ONE user can hold exactly
    //     ONE row with role='vendor'. A second bench seat cannot be written even
    //     if this refusal were removed.
    //
    // So this REFUSES rather than half-granting, which is §4's fail-closed rule:
    // widening `users.brokerage_id` without a per-bench seat would give one login
    // a tenant-shaped identity across two brokerages, and §5 also says a vendor
    // sees a contact only where it is ASSIGNED to that contact and sees no
    // financials but its own. A seat that cannot express WHICH bench it is acting
    // as cannot honour either rule.
    //
    // What the message must not do is read as a dead end, because it is not one:
    // the second brokerage adds the same COMPANY to its own bench today and is
    // blocked from double-charging it. Only the shared login is pending.
    if (existingUser.brokerage_id && existingUser.brokerage_id !== invitation.brokerage_id) {
      return {
        ok: false,
        error:
          "This email already has a vendor login with another brokerage. A vendor can work with more than one brokerage — ask this brokerage to add your company to their vendor list, which costs you nothing — but a single login cannot yet be shared across brokerages. Accept this invitation from a different email address to hold a separate seat.",
      }
    }
    // THE SEAT is the invitation's contract (see below) — every half is READ.
    const { error: seatUpdErr } = await svc.from("users").update({
      user_type:    "vendor",
      role:         "vendor",
      brokerage_id: invitation.brokerage_id,
      updated_at:   new Date().toISOString(),
    }).eq("id", user.id)
    if (seatUpdErr) return { ok: false, error: `Could not set up your vendor seat: ${seatUpdErr.message}` }
  } else {
    const { error: seatInsErr } = await svc.from("users").insert({
      id:           user.id,
      email:        user.email.toLowerCase(),
      first_name:   (user.user_metadata?.first_name as string) ?? "",
      last_name:    (user.user_metadata?.last_name as string)  ?? "",
      user_type:    "vendor",
      role:         "vendor",
      brokerage_id: invitation.brokerage_id,
      is_contact:   false,
      created_at:   new Date().toISOString(),
      updated_at:   new Date().toISOString(),
    })
    if (seatInsErr) return { ok: false, error: `Could not create your vendor seat: ${seatInsErr.message}` }
  }

  // Link auth user ↔ vendor record via user_role_assignments
  // Upsert pattern: delete any existing vendor assignment for this user, then insert.
  // A refused delete would make the insert collide on UNIQUE(user_id, role);
  // a refused insert leaves a vendor seat linked to NO vendor (every portal gate
  // then refuses) while acceptance reported success.
  const { error: unlinkErr } = await svc.from("user_role_assignments")
    .delete()
    .eq("user_id", user.id)
    .not("vendor_id", "is", null)
  if (unlinkErr) return { ok: false, error: `Could not replace your previous vendor link: ${unlinkErr.message}` }

  const { error: linkErr } = await svc.from("user_role_assignments").insert({
    user_id:      user.id,
    vendor_id:    invitation.vendor_id,
    brokerage_id: invitation.brokerage_id,
    role:         "vendor",
    created_at:   new Date().toISOString(),
    updated_at:   new Date().toISOString(),
  })
  if (linkErr) return { ok: false, error: `Could not link your login to the vendor company: ${linkErr.message}` }

  // ── THE SEAT'S OWN CONTACT ROW — contacts.vendor_id (wave 103, lane 103D; owner answer 2) ──
  // contacts_vendor_id_fkey is live and had NO writer (102F, R9). The seat activation is the one
  // moment the platform holds the vendor company, the tenant and the human's email, so the tenant's
  // EXISTING contact row(s) with the invitation's email are linked here — link only, never created,
  // never re-pointed off another vendor, provenance stamped (source vendor_seat, actor = this user).
  // Tenant = invitation.brokerage_id (the row the token names, never the body). Non-fatal: the seat
  // is the invitation's contract; a refused link is reported, not thrown.
  try {
    const { linkVendorSeatContact } = await import("@/lib/kernel/vendor-seat-contact")
    const seatContact = await linkVendorSeatContact(svc, {
      brokerageId: invitation.brokerage_id as string,
      vendorId: invitation.vendor_id as string,
      email: invitation.email as string,
      actorUserId: user.id,
    })
    if (!seatContact.ok) console.warn(`[acceptVendorInvite] contacts.vendor_id not linked (${seatContact.reason}): ${seatContact.error ?? ""}`)
    else if (seatContact.errors.length > 0) console.warn(`[acceptVendorInvite] contacts.vendor_id partial link: ${seatContact.errors.join("; ")}`)
  } catch (e) {
    console.warn(`[acceptVendorInvite] contacts.vendor_id link threw (seat unaffected): ${(e as Error).message}`)
  }

  // ── THE VENDOR'S GLOBAL PLATFORM IDENTITY — the writer that never existed ──
  // (§1.2, built 2026-08-27.) vendor_marketplace_profiles is the table the
  // ENTIRE vendor platform rail keys on: requireVendorProfile in
  // app/actions/vendor-billing.ts (Stripe checkout), the /vendor/* pages,
  // app/api/webhooks/stripe/vendor (subscription events), vendor-service-areas,
  // and lib/vendors/vendor-platform-identity.ts (m549's one-charge-per-company
  // rule). Verified live 2026-08-27: the table held 0 rows, NO code path,
  // migration, or trigger ever inserted one (the only trigger touches
  // updated_at) — so every one of those surfaces dead-ended at "No vendor
  // marketplace profile for this account", and the identity module could only
  // ever fall through its fallbacks to null. This acceptance is the one moment
  // the platform holds BOTH halves — the vendor company (invitation.vendor_id)
  // and the human login (user.id) — so the identity is established here.
  //
  // Failure here is LOGGED AND NON-FATAL: the portal seat (users +
  // user_role_assignments above) is the invitation's contract; the platform
  // identity is retried implicitly the next time this company invites a seat.
  try {
    const { data: vendorRow, error: vendorReadErr } = await svc
      .from("vendors")
      .select("id, name, email, platform_vendor_id")
      .eq("id", invitation.vendor_id)
      .maybeSingle()
    if (vendorReadErr) throw new Error(`vendor read refused: ${vendorReadErr.message}`)

    // 1. This login may already carry a profile (a vendor accepting a second
    //    brokerage's bench invite from the same email).
    let profileId: string | null = null
    const { data: byUser, error: byUserErr } = await svc
      .from("vendor_marketplace_profiles")
      .select("id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle()
    if (byUserErr) throw new Error(`profile read refused: ${byUserErr.message}`)
    profileId = (byUser as { id: string } | null)?.id ?? null

    // 2. Else the COMPANY may already hold one under a different login —
    //    UNIQUE(company_name) is the table's global company key, and m549's
    //    ruling is one platform identity per company, never a second. `.eq`
    //    mirrors that constraint's exact-match semantics on purpose.
    const companyName = ((vendorRow as { name?: string | null } | null)?.name ?? "").trim()
    if (!profileId && companyName) {
      const { data: byCompany, error: byCompanyErr } = await svc
        .from("vendor_marketplace_profiles")
        .select("id")
        .eq("company_name", companyName)
        .limit(1)
        .maybeSingle()
      if (byCompanyErr) throw new Error(`profile company read refused: ${byCompanyErr.message}`)
      profileId = (byCompany as { id: string } | null)?.id ?? null
    }

    // 3. Else create it — with EXPLICIT money-facing values, never the column
    //    defaults. The live defaults are subscription_tier 'basic' AND
    //    subscription_status 'active', and 'active' is in
    //    PLATFORM_USE_PAYING_STATUSES (lib/vendors/vendor-platform-identity.ts)
    //    — a defaulted row would read as a vendor already PAYING the platform,
    //    which both exempts its brokerages from platform-use charges they owe
    //    (m549 gate) and misstates the vendor's own billing. 'canceled' is the
    //    one non-paying token in the SubscriptionStatus vocabulary
    //    (lib/kernel/vendor-subscription.ts) and collapses to basic
    //    capabilities until the vendor actually checks out through
    //    createVendorSubscriptionCheckout.
    if (!profileId && companyName) {
      const { data: created, error: createErr } = await svc
        .from("vendor_marketplace_profiles")
        .insert({
          user_id:             user.id,
          company_name:        companyName,
          category:            "service", // bench trades are services (CHECK: api|service|tool|integration)
          support_email:       ((vendorRow as { email?: string | null } | null)?.email ?? user.email).toLowerCase(),
          subscription_tier:   "basic",
          subscription_status: "canceled",
          status:              "pending",
        })
        .select("id")
        .single()
      if (createErr) throw new Error(`profile insert refused: ${createErr.message}`)
      profileId = (created as { id: string }).id
    }

    // 4. Stamp the canonical link vendors.platform_vendor_id → profile (m549's
    //    Fallback-0), so the identity module stops needing its portal-grant and
    //    email fallbacks for this vendor. First-writer-wins: never overwrite an
    //    existing link. The update is COUNTED (§3 — a matched-nothing UPDATE
    //    resolves identically to one that worked).
    if (profileId && vendorRow && !(vendorRow as { platform_vendor_id?: string | null }).platform_vendor_id) {
      const { data: linked, error: linkErr } = await svc
        .from("vendors")
        .update({ platform_vendor_id: profileId, updated_at: new Date().toISOString() })
        .eq("id", invitation.vendor_id)
        .is("platform_vendor_id", null)
        .select("id")
      if (linkErr) {
        console.error(`[acceptVendorInvite] platform_vendor_id link refused for vendor ${invitation.vendor_id}: ${linkErr.message}`)
      } else if (!linked || linked.length === 0) {
        // A concurrent acceptance linked it first — fine, the link exists.
        console.warn(`[acceptVendorInvite] vendor ${invitation.vendor_id} was linked concurrently; kept the first link`)
      }
    }
    if (!companyName && !profileId) {
      console.error(`[acceptVendorInvite] vendor ${invitation.vendor_id} has no company name — platform identity NOT established`)
    }
  } catch (e) {
    console.error(`[acceptVendorInvite] platform identity not established for vendor ${invitation.vendor_id}:`, (e as Error).message)
  }

  // Mark invitation accepted
  const { error: inviteAcceptedErr } = await svc.from("vendor_invitations").update({
    status:      "accepted",
    accepted_by: user.id,
    accepted_at: new Date().toISOString(),
  }).eq("id", invitation.id)
  if (inviteAcceptedErr) console.error(`[vendor-invite] seat created but invitation NOT marked accepted (the link stays usable): ${inviteAcceptedErr.message}`)

  // Legacy-invite attribution catch-up: invitations sent before the round-37
  // stamp still know their inviter (m1057 invited_by). First-inviter-wins; the
  // inviter's team at THAT time is unknowable, so team stays null here.
  if (invitation.invited_by) {
    await stampVendorInviteAttribution(svc, {
      vendorId: invitation.vendor_id as string,
      invitedByUserId: invitation.invited_by as string,
      invitedByTeamId: null,
    })
  }

  return {
    ok:         true,
    vendorId:   invitation.vendor_id as string,
    redirectTo: "/portal/vendor",
  }
}

// ── ADMIN UTILITIES ──────────────────────────────────────────────────────────

export async function revokeVendorInviteAction(
  invitationId: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }

  const { data: caller, error: callerErr } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (callerErr) return { ok: false, error: `Could not verify your account: ${callerErr.message}` }
  if (!caller?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!isAdminOrBroker({ user_type: caller.user_type ?? "" })) {
    return { ok: false, error: "Forbidden — only a broker, admin or team lead can revoke an invitation" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<{ ok: boolean; error?: string }>({ brokerageId: caller.brokerage_id, action: "vendor.invitation.revoke", actor: { type: "user", userId: user.id }, subject: { type: "vendor_invitation", id: invitationId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const svc = createServiceClient()
  // `.select("id")` makes the revocation PROVABLE. Without it this returned
  // {ok:true} whenever the statement executed — including when the tenant
  // filter matched nothing, so revoking another brokerage's invitation, or an
  // already-accepted one, reported success while the token stayed live.
  const { data: revoked, error } = await svc
    .from("vendor_invitations")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("id", invitationId)
    .eq("brokerage_id", caller.brokerage_id)
    .eq("status", "pending")
    .select("id")
  if (error) return { ok: false, error: error.message }
  if (!revoked || revoked.length === 0) {
    return {
      ok: false,
      error: "Nothing was revoked — that invitation is not a pending invitation of your brokerage (it may already be accepted, expired or revoked).",
    }
  }
  return { ok: true }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}
