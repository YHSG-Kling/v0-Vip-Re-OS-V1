import { NextRequest, NextResponse } from 'next/server'
import { handleAuthCallback } from '@/app/actions/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { createClient } from '@/lib/supabase/server'
import { acceptUserInvitationOnFirstLogin } from '@/lib/onboarding/state-machine'
import { toMagicLinkMessage, type MagicLinkMessage } from '@/app/types/auth'
import { sentinelWrite } from '@/lib/kernel/write-sentinel'
import { admitSsoSession, productionSsoDnsResolver, ssoIdentityOf, type SsoAdmission } from '@/lib/platform/tenant-sso'

/**
 * `next` is honoured only as a path on THIS origin. A value such as `//evil.example` or `/\evil.example` starts with "/" but
 * resolves to another host (the browser reads a backslash as a slash), so it is refused rather than followed: the callback
 * is not an open redirect (wave 159, lane Y7B — found while adding the SSO admission here).
 */
function sameOriginNext(next: string | null, base: string): URL | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\u0000-\u001f]/.test(next)) return null
  try {
    const origin = new URL(base).origin
    const u = new URL(next, origin)
    return u.origin === origin ? u : null
  } catch {
    return null
  }
}

/** Ends the session this request just created: revoked server-side, and its cookies expired on the response as well, so a
 *  sign-out that fails cannot leave a session standing. `global` (a refused SSO identity) ends every session that identity
 *  holds; `local` (who signed in could not be read) ends only this one, since nothing is known against the others. */
async function endSession(response: NextResponse, request: NextRequest, scope: 'global' | 'local'): Promise<NextResponse> {
  try {
    const supabase = await createClient()
    const { error } = await supabase.auth.signOut({ scope })
    if (error) console.error('[auth/callback] sign-out of a refused session was refused:', error.message)
  } catch (err) {
    console.error('[auth/callback] sign-out of a refused session threw:', (err as Error)?.message ?? String(err))
  }
  for (const c of request.cookies.getAll()) {
    if (c.name.startsWith('sb-')) response.cookies.set(c.name, '', { path: '/', maxAge: 0 })
  }
  return response
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get('code')
  const error = searchParams.get('error')
  const errorDescription = searchParams.get('error_description')
  // `next` is set by invite emails to signal desired post-auth destination
  const next = searchParams.get('next')

  // Handle errors from Supabase.
  //
  // ANNOTATED, NOT INFERRED: this string is read back by app/login/page.tsx
  // through `toMagicLinkMessage`, which refuses anything outside the roster.
  // Before the reader existed nothing noticed a drifted spelling — the page
  // rendered nothing either way. Now a spelling that is not in the vocabulary
  // fails at type-check instead of silently going blank in front of a user.
  if (error) {
    const message: MagicLinkMessage = errorDescription?.includes('expired')
      ? 'link-expired'
      : errorDescription?.includes('used')
      ? 'link-used'
      : 'error'

    return NextResponse.redirect(
      new URL(`/login?message=${message}`, request.url)
    )
  }

  // No code provided
  if (!code) {
    return NextResponse.redirect(new URL('/login?message=error', request.url))
  }

  // Exchange code for session
  const result = await handleAuthCallback(code)

  if (!result.success) {
    // `result.error.code` is whatever supabase-js handed back ('otp_expired',
    // 'flow_state_not_found', …) — a provider vocabulary, not this rail's. Put
    // it through the same gate the reader uses so only a value the login page
    // can actually render reaches the URL; anything else degrades to 'error',
    // which at least says something true to the user.
    const message: MagicLinkMessage = toMagicLinkMessage(result.error?.code) ?? 'error'
    return NextResponse.redirect(
      new URL(`/login?message=${message}`, request.url)
    )
  }

  // ── SSO admission (wave 159, lane Y7B — owner ruling Q3, addendum DG-03 / DG-05) ──────────────────────────────────────
  // BEFORE anything trusts this identity's e-mail (the invitation hook below matches invitations BY E-MAIL): a SAML sign-in
  // stands only when its provider is the pinned provider of exactly one ACTIVE connection, the e-mail's EXACT domain is a
  // domain that tenant PROVED by DNS (or a subdomain its proven parent approved by name), the issuer and audience are the
  // pinned ones, and the proof is fresh — re-checked here through productionSsoDnsResolver, the only resolver this route can
  // reach. Anything else is refused and the session is ended. Password, magic-link and OAuth sign-ins pass straight through.
  // Fail closed: when who signed in cannot be read, the session is ended too.
  let signedIn: any = null
  let service: ReturnType<typeof createServiceClient> | null = null
  try {
    service = createServiceClient()
    const { data, error: readErr } = await service.auth.admin.getUserById(result.userId ?? '')
    if (readErr) throw new Error(readErr.message)
    signedIn = data?.user ?? null
  } catch (err) {
    console.error('[auth/callback] the signed-in identity could not be read:', (err as Error)?.message ?? String(err))
  }
  if (!signedIn || !service) {
    return endSession(NextResponse.redirect(new URL('/login?message=error', request.url)), request, 'local')
  }
  if (ssoIdentityOf(signedIn)) {
    let admission: SsoAdmission
    try {
      admission = await admitSsoSession(service, signedIn, productionSsoDnsResolver, Date.now())
    } catch (err) {
      admission = { sso: true, admitted: false, reason: 'admission_threw', sentence: '' }
      console.error('[auth/callback] SSO admission threw:', (err as Error)?.message ?? String(err))
    }
    if (admission.sso && !admission.admitted) {
      // Evidence of the refusal; a lost write is recorded by the sentinel itself, and never lets the session stand.
      const recorded = await sentinelWrite(service, service.from('audit_log').insert({
        user_id: signedIn.id, action: 'sso_sign_in_refused', entity_type: 'tenant_sso_connection', entity_id: null,
        before: null, after: { reason: admission.reason, provider: ssoIdentityOf(signedIn)?.providerId ?? null },
      }), { table: 'audit_log', flow: 'tenant_sso_admission', reason: 'evidence of a refused SSO sign-in' }).catch(() => false)
      if (!recorded) console.error(`[auth/callback] refused SSO sign-in (${admission.reason}) was not recorded in audit_log`)
      return endSession(NextResponse.redirect(new URL('/login?sso=refused', request.url)), request, 'global')
    }
  }

  // ── Invitation acceptance hook ────────────────────────────────────────────
  // If this user has a pending user_invitations row (created by inviteUser),
  // mark it accepted now and advance the brokerage onboarding state machine.
  // Idempotent — no-ops on subsequent logins.
  try {
    const service = createServiceClient()
    const { data: { user } } = await service.auth.admin.getUserById(result.userId ?? '')
    if (user?.email) {
      const { data: profile } = await service
        .from('users')
        .select('brokerage_id')
        .eq('id', user.id)
        .maybeSingle()
      // A failed acceptance post-condition is REPORTED by the state machine itself (wave 148, lane 148A —
      // reportOperationOutcome `invitation`); the result is logged here so the request log carries it too.
      const accepted = await acceptUserInvitationOnFirstLogin({
        userId:      user.id,
        email:       user.email,
        brokerageId: profile?.brokerage_id ?? null,
      })
      if (accepted.error) console.error(`[auth/callback] invitation acceptance failed for ${user.id}: ${accepted.error}`)
    }
  } catch (err) {
    // Non-fatal for the redirect (the session already exists) — but never SILENT: an empty catch here hid every
    // first-login acceptance failure (wave 148, lane 148A). The state machine reports its own post-condition.
    console.error("[auth/callback] invitation acceptance hook threw:", (err as Error)?.message ?? String(err))
  }

  // ── First-login onboarding redirect ────────────────────────────────────────
  // If the invite email included ?next=/dashboard/onboarding, honour it
  // directly — this is the primary mechanism for new broker/admin accounts.
  const nextUrl = sameOriginNext(next, request.url)
  if (nextUrl) {
    return NextResponse.redirect(nextUrl)
  }

  // Secondary safety net: if the signed-in user is an admin/broker with a
  // not_started onboarding record, send them to onboarding regardless of how
  // they arrived (e.g. old invite link missing the `next` param).
  try {
    const service = createServiceClient()
    const { data: { user } } = await service.auth.admin.getUserById(result.userId ?? '')
    if (user) {
      const { data: profile } = await service
        .from('users')
        .select('user_type')
        .eq('id', user.id)
        .maybeSingle()

      if (profile?.user_type === 'admin' || profile?.user_type === 'broker') {
        const { data: onboarding } = await service
          .from('agent_onboarding')
          .select('status, completion_percentage')
          .eq('user_id', user.id)
          .maybeSingle()

        if (
          !onboarding ||
          onboarding.status === 'not_started' ||
          (onboarding.completion_percentage ?? 0) === 0
        ) {
          return NextResponse.redirect(new URL('/dashboard/onboarding', request.url))
        }
      }
    }
  } catch (err) {
    // Non-fatal — fall through to default dashboard route (which DETECTS an incomplete account and routes a visible
    // setup state). Logged, not silent (wave 148, lane 148A).
    console.warn("[auth/callback] onboarding redirect check failed — routing to /dashboard:", (err as Error)?.message ?? String(err))
  }

  // Default: role-based routing happens at /dashboard
  return NextResponse.redirect(new URL('/dashboard', request.url))
}
