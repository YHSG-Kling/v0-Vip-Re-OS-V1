'use client'

import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useEffect, Suspense } from 'react'
import { Mail, Lock, Loader2, KeyRound } from 'lucide-react'
import { checkSsoDomainAction } from '@/app/actions/tenant-sso'
import { loginUser } from '@/app/actions/auth'
import { MAGIC_LINK_MESSAGE_COPY, toMagicLinkMessage, ACTIVATION_COPY } from '@/app/types/auth'
// WAVE 159 (159I, owner OC-27): the product's ONE configurable name (its neutral default here — a client page), never a retired one.
import { DEFAULT_PRODUCT_BRAND } from '@/lib/platform/product-brand'

/** The one sentence for a refused SSO sign-in (wave 159, lane Y7B) — read by the ?sso=refused rail below. */
const SSO_REFUSED_COPY =
  'Single sign-on could not sign you in. Your workspace has not proven it owns this e-mail domain, or the proof needs renewing. ' +
  'Sign in with your password or a magic link, and ask your workspace administrator to check the single sign-on settings.'

function LoginContent() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [mounted, setMounted] = useState(false)
  // SSO (SAML): when the typed email's domain has an ACTIVE brokerage SSO
  // connection, an additive "Sign in with SSO" button appears. Password and
  // magic-link stay the default — nothing is taken away.
  const [ssoAvailable, setSsoAvailable] = useState(false)
  const [ssoCheckedDomain, setSsoCheckedDomain] = useState<string | null>(null)
  const [ssoLoading, setSsoLoading] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()

  // Prevent hydration mismatch by only rendering tabs after mount
  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    const errorParam = searchParams.get('error')
    if (errorParam) {
      setError(decodeURIComponent(errorParam))
    }

    // ── THE ?message= RAIL, WHICH HAD NO READER ─────────────────────────────
    // app/auth/callback/route.ts bounces every failed magic-link exchange here
    // as `/login?message=<code>` (link-expired, link-used, error), and
    // app/auth/error/page.tsx forwards into the same rail. Nothing on this page
    // ever read that parameter, so an expired link landed the user back on a
    // blank sign-in form with no explanation and no instruction to request
    // another. The codes are the one vocabulary in app/types/auth.ts; an
    // unrecognised value narrows to null and renders nothing rather than
    // echoing arbitrary query text as if the product had said it.
    const magic = toMagicLinkMessage(searchParams.get('message'))
    if (magic) {
      if (magic === 'check-email') setMessage(MAGIC_LINK_MESSAGE_COPY[magic])
      else setError(MAGIC_LINK_MESSAGE_COPY[magic])
    }

    // ── THE ?activated=1 RAIL (wave 79A) ────────────────────────────────────
    // The hosted activation checkout (lib/kernel/tenant-creation.ts →
    // lib/billing/subscription-activation.ts createActivationCheckout) sends
    // the payer back here with `activated=1` on success and
    // `activation=cancelled` when they abandoned it. Neither had a reader, so a
    // subscriber who had just paid saw a blank sign-in form. Fixed copy per
    // outcome; nothing from the query string is echoed.
    if (searchParams.get('activated') === '1') {
      setMessage(ACTIVATION_COPY.activated)
    } else if (searchParams.get('activation') === 'cancelled') {
      setError(ACTIVATION_COPY.cancelled)
    }

    // ── THE ?sso=refused RAIL (wave 159, lane Y7B) ──────────────────────────
    // app/auth/callback/route.ts ends an SSO session whose domain is not proven
    // for that identity provider (or whose proof lapsed) and lands here. Fixed
    // copy; nothing from the query string is echoed, and no reason is given
    // that would tell a stranger which domains are connected.
    if (searchParams.get('sso') === 'refused') {
      setError(SSO_REFUSED_COPY)
    }
  }, [searchParams])

  // Cheap availability probe on email blur — the server action returns ONLY
  // { ssoAvailable } for an active connection; it never enumerates domains.
  const checkSsoAvailability = async () => {
    const domain = email.trim().toLowerCase().split('@')[1] ?? ''
    if (!domain || !domain.includes('.')) {
      setSsoAvailable(false)
      setSsoCheckedDomain(null)
      return
    }
    if (domain === ssoCheckedDomain) return
    setSsoCheckedDomain(domain)
    try {
      const { ssoAvailable: available } = await checkSsoDomainAction(email)
      setSsoAvailable(available)
    } catch {
      setSsoAvailable(false)
    }
  }

  const handleSsoLogin = async () => {
    // The EXACT domain the server checked, in its ASCII (punycode) form — the
    // spelling the connection was proven and registered under.
    let domain = ''
    try {
      domain = new URL(`http://${email.trim().split('@').pop() ?? ''}`).hostname.replace(/\.$/, '')
    } catch {
      domain = ''
    }
    if (!domain || !ssoAvailable) return
    setSsoLoading(true)
    setError(null)
    try {
      const supabase = createClient()
      const { data, error } = await supabase.auth.signInWithSSO({
        domain,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })
      if (error) {
        setError('SSO sign-in could not start — try password sign-in instead')
        setSsoLoading(false)
        return
      }
      if (data?.url) {
        window.location.href = data.url // hand off to the identity provider
        return
      }
      setError('SSO sign-in could not start — try password sign-in instead')
      setSsoLoading(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred')
      setSsoLoading(false)
    }
  }

  // Password sign-in goes through the SERVER action, not the browser client.
  //
  // `loginUser` is the only sign-in path that runs `rejectIfSuspended` — the
  // gate that reads the same `users.status` flag the tenant admin edit form
  // (updateUser) and the superadmin suspend action (setTenantUserStatusAction)
  // write. Calling `supabase.auth.signInWithPassword` from the browser skipped
  // it entirely, so deactivating a user removed nothing: they could sign back
  // in at this form and keep a live session until the token expired. The magic
  // link and SSO lanes already land on /auth/callback, which runs the same gate
  // via handleAuthCallback; password sign-in was the one door left open.
  //
  // The session still arrives in the browser: @supabase/ssr's server client
  // stores the session in cookies (it forces persistSession + cookie storage
  // regardless of the auth options lib/supabase/server.ts passes), and the
  // browser client reads those same cookies. router.refresh() re-renders the
  // server tree with the new session before we navigate.
  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)

    try {
      const result = await loginUser(email, password)

      if (!result.success) {
        setError(result.error)
        setIsLoading(false)
        return
      }

      router.refresh()
      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred')
      setIsLoading(false)
    }
  }

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)
    setMessage(null)

    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      })

      if (error) {
        setError(error.message)
        setIsLoading(false)
        return
      }

      // One wording per outcome (§6) — the same copy the ?message=check-email
      // rail renders, so the two paths cannot drift apart.
      setMessage(MAGIC_LINK_MESSAGE_COPY['check-email'])
      setIsLoading(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred')
      setIsLoading(false)
    }
  }

  // Password reset had a working endpoint (/api/auth/reset-password) and no way
  // to reach it — no control on any login page, and the confirm page its email
  // linked to did not exist. Both halves are wired now.
  //
  // The response is deliberately the same whether or not the address is
  // registered: telling an anonymous caller "no account with that email" turns
  // this form into an account-enumeration oracle.
  const handleForgotPassword = async () => {
    const address = email.trim()
    if (!address) {
      setError('Enter your email address first, then choose Forgot password')
      return
    }
    setIsLoading(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.success) {
        setError(body?.error || `Could not send the reset email (HTTP ${res.status})`)
        setIsLoading(false)
        return
      }
      setMessage(`If an account exists for ${address}, a password reset link is on its way.`)
      setIsLoading(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred')
      setIsLoading(false)
    }
  }

  // Show loading placeholder until client-side mounted to prevent hydration mismatch
  if (!mounted) {
    return (
      <Card className="w-full max-w-md">
        <LoginCardHeader />
        <CardContent>
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-label="Loading" />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md">
      <LoginCardHeader />
      <CardContent>
        <Tabs defaultValue="password" className="w-full">
          <TabsList className="grid w-full grid-cols-2 mb-6">
            <TabsTrigger value="password">Email &amp; password</TabsTrigger>
            <TabsTrigger value="magic">Magic link</TabsTrigger>
          </TabsList>

          <TabsContent value="password">
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email-password">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
                  <Input
                    id="email-password"
                    type="email"
                    placeholder="you@example.com"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={checkSsoAvailability}
                    className="pl-10"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
                  <Input
                    id="password"
                    type="password"
                    placeholder="Enter your password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md">
                  <p className="text-sm text-red-600">{error}</p>
                </div>
              )}
              {message && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
                  <p className="text-sm text-blue-700">{message}</p>
                </div>
              )}
              <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700" disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in…
                  </>
                ) : (
                  'Sign in'
                )}
              </Button>

              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={isLoading}
                className="w-full text-sm text-blue-600 hover:underline disabled:opacity-50"
              >
                Forgot password?
              </button>

              {/* Additive SSO path — appears only when the typed email's
                  domain has an active brokerage SSO connection. */}
              {ssoAvailable && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleSsoLogin}
                  disabled={isLoading || ssoLoading}
                >
                  {ssoLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Redirecting to your identity provider...
                    </>
                  ) : (
                    <>
                      <KeyRound className="mr-2 h-4 w-4" />
                      Sign in with SSO
                    </>
                  )}
                </Button>
              )}
            </form>
          </TabsContent>

          <TabsContent value="magic">
            <form onSubmit={handleMagicLink} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email-magic">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
                  <Input
                    id="email-magic"
                    type="email"
                    placeholder="you@example.com"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md">
                  <p className="text-sm text-red-600">{error}</p>
                </div>
              )}
              {message && (
                <div className="p-3 bg-green-50 border border-green-200 rounded-md">
                  <p className="text-sm text-green-700">{message}</p>
                </div>
              )}
              <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700" disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending link…
                  </>
                ) : (
                  'Send magic link'
                )}
              </Button>
            </form>
          </TabsContent>
        </Tabs>
        {/* The newcomer's way in (wave 159 round QZ, lane FC — the review found none): there is no self-serve staff sign-up; a
            seat is an invitation from the brokerage. */}
        <p data-login-newcomer="" className="mt-6 text-center text-sm text-muted-foreground">No account? Ask your brokerage admin for an invite.</p>
        {/* WAVE 158 (158J): the notice at collection on the staff sign-in (both tabs collect an email). */}
        <p className="mt-4 text-center text-xs text-muted-foreground"><a href="/privacy/request#notice" className="underline underline-offset-2" data-privacy-notice-link="account_login">Privacy notice and requests</a></p>
      </CardContent>
    </Card>
  )
}

/**
 * The card's heading — one component for all three states (the pre-mount placeholder, the form, the Suspense fallback), so
 * they cannot drift. Wave 159 round QZ (lane FC — the review: no heading at all, the product's name over a subtitle that said
 * the same thing again, "Sign In" in title case): the product's mark and its ONE configurable name
 * (lib/platform/product-brand.ts) appear once, inside the page's one <h1>, which says what the page is for.
 */
function LoginCardHeader() {
  return (
    <CardHeader className="justify-items-center gap-3 text-center">
      <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-brand-cyan text-lg font-bold text-primary-foreground">
        {DEFAULT_PRODUCT_BRAND.name.charAt(0)}
      </span>
      <h1 className="text-2xl font-bold text-gray-900">Sign in to {DEFAULT_PRODUCT_BRAND.name}</h1>
    </CardHeader>
  )
}

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4">
      <Suspense fallback={
        <Card className="w-full max-w-md">
          <LoginCardHeader />
        </Card>
      }>
        <LoginContent />
      </Suspense>
    </div>
  )
}
