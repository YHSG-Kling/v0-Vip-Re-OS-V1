'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth/useAuth';
import { isResolvedPlatformSuperadmin } from '@/lib/platform/platform-staff-roster';
import { isTenantAdminGrantRole } from '@/lib/auth/resolve-user-role';

// personal: every tier (solo agents too); brokerage: admin/broker/superadmin only.
const menuItems: Array<{ label: string; href: string; personal: boolean }> = [
  { label: 'Dashboard', href: '/settings', personal: true },
  { label: 'General', href: '/settings/general', personal: true },
  { label: 'Integrations', href: '/settings/integrations', personal: true },
  { label: 'Connections', href: '/settings/connections', personal: true },
  { label: 'CRM Sync', href: '/settings/crm', personal: true },
  { label: 'Website and telephone', href: '/settings/phone', personal: true },
  { label: 'Brand Voice', href: '/settings/brand-voice', personal: true },
  { label: 'AI Avatar & Voice', href: '/dashboard/settings/twin-studio', personal: true },
  { label: 'Branding', href: '/settings/branding', personal: true },
  { label: 'Email Templates', href: '/settings/email-templates', personal: true },
  { label: 'Notifications', href: '/settings/notifications', personal: true },
  { label: 'Commission', href: '/settings/commission', personal: false },
  { label: 'Providers', href: '/settings/providers', personal: false },
  // WAVE 159 round QZ (lane FQ7): Billing had no entry here, so an owner on /settings/billing saw a menu with nothing lit —
  // the page was reachable only by URL or the dashboard tile. The page gates SERVER-side (finance admins; others get the
  // in-place notice naming who keeps the plan), exactly like Developers.
  { label: 'Billing', href: '/settings/billing', personal: false },
  { label: 'Developers', href: '/settings/developers', personal: false },
  { label: 'Business administration', href: '/settings/users', personal: false },
];

export function SettingsSidebar() {
  const pathname = usePathname();
  const { userContext } = useAuth();
  // 'superadmin' via roles was a DEAD ARM: platform staff live in
  // users.platform_role (CLAUDE.md §4) — no live row carries the 'superadmin'
  // user_type, so that string can never appear in roles. The platform check
  // reads userContext.platformRole (populated by useAuth from the same
  // resolver the server gates use) through the roster's ONE resolved-role
  // spelling; tenant admin/broker still pass via roles.
  // Lane 90A (89D P1-5): the ONE roster (isTenantAdminGrantRole — the same
  // predicate app/settings/layout.tsx:25 admits with) instead of an
  // `['admin','broker']` literal that hid Commission / Providers / Users from
  // broker_owner, broker_admin, team_lead and compliance_officer seats the
  // layout already let in by URL.
  const isBrokerageRole =
    !!userContext?.roles.some((r) => isTenantAdminGrantRole(r)) ||
    isResolvedPlatformSuperadmin(userContext?.platformRole);
  // Developers is principal-gated SERVER-side (isTenancyPrincipal: a solo-tier
  // agent IS their own principal) — the client can't compute tier/lead
  // membership, so it must not pre-empt the server: always show the link and
  // let the page render the honest denial (mirrors app/settings/layout.tsx).
  const items = menuItems.filter((i) => i.personal || isBrokerageRole || i.href === '/settings/developers');
  // A section is lit on its own page AND on the pages under it (/settings/billing/…); the Settings home only on itself.
  const isActive = (href: string) => href === '/settings' ? pathname === href : pathname === href || !!pathname?.startsWith(`${href}/`);
  // Phones: the strip scrolls sideways, so bring the lit section into view — on a 360 screen it sat past the edge, and the
  // strip's last visible chip was cut mid-word ("Connection|s") with nothing saying more lay beyond it.
  // Wave 159 round QZ (lane SH — SH6: at 390 the lit "Branding" chip still sat past the strip's edge): the strip's OWN scroll is
  // set, never scrollIntoView (which may scroll the page too) — the pattern of app/dashboard/marketing/studio — and it re-runs
  // when the list changes (the admin sections arrive with the session, after the first paint), not only when the path does.
  const stripRef = useRef<HTMLUListElement>(null);
  const stripKey = items.map((i) => i.href).join('|');
  useEffect(() => {
    const strip = stripRef.current;
    const lit = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (strip && lit && strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft = Math.max(0, strip.scrollLeft + lit.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - lit.offsetWidth) / 2);
    }
  }, [pathname, stripKey]);
  // A VISIBLE SCROLL CUE (wave 159 round QZ pass 9, lane WS — the review at 390: the strip's last chip read "A…" at the edge and
  // the fade alone did not say that more sections lie that way). While sections lie past an edge, an arrow sits on that edge and
  // moves the strip by most of its width. Every section is reachable by Tab (focus scrolls the strip to the link), so the arrows
  // are a pointer's affordance: out of the tab order and out of the accessibility tree, never a second way to name a section.
  const [beyond, setBeyond] = useState<{ before: boolean; after: boolean }>({ before: false, after: false });
  // Whether the strip has been measured yet (lane WK): until it is — the server's paint, before hydration — no arrow is drawn,
  // and the right edge keeps the fade it always had (STRIP_FADE below), so a chip cut at the edge still reads "more this way".
  const [measured, setMeasured] = useState(false);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const read = () => {
      const before = strip.scrollLeft > 4;
      const after = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 4;
      setBeyond((prev) => (prev.before === before && prev.after === after ? prev : { before, after }));
      setMeasured(true);
      // ONLY WHOLE LABELS (lane WL — the fade alone left the tail of the section before the lit one, a stray "c", beside the left
      // arrow): a label whose words do not lie wholly between the drawn fades is not drawn until the strip is moved to it.
      const box = strip.getBoundingClientRect();
      const inset = 3.5 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
      const from = before ? box.left + inset : box.left;
      const to = after ? box.right - inset : box.right;
      for (const li of Array.from(strip.children)) {
        const r = li.getBoundingClientRect();
        const a = r.left + 12, b = r.right - 12; // the words: the link's px-3 inside its chip
        const cut = b - a <= to - from && (a < from - 1 || b > to + 1);
        li.toggleAttribute('data-strip-cut', cut);
      }
    };
    read();
    document.fonts?.ready.then(read);
    strip.addEventListener('scroll', read, { passive: true });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    resize?.observe(strip);
    return () => { strip.removeEventListener('scroll', read); resize?.disconnect(); };
  }, [stripKey]);
  const nudge = (direction: 1 | -1) => {
    const strip = stripRef.current;
    if (strip) strip.scrollBy({ left: direction * Math.round(strip.clientWidth * 0.7), behavior: 'smooth' });
  };
  const CUE = 'absolute inset-y-0 flex w-12 items-center text-gray-700';
  const CUE_CHIP = 'grid h-8 w-8 place-items-center rounded-full border border-gray-200 bg-white shadow-sm';
  // THE ARROWS NEVER SIT ON A LABEL (wave 159 round QZ pass 9i, lane WK — the review of /settings/phone at 390: "CRM Sync" read
  // "RM Sync" under the left arrow and "Brand Voice" ran into the right one). The strip FADES OUT before each arrow that is drawn:
  // fully transparent under the arrow's 3rem, back to full at 3.5rem, so a label scrolled toward an arrow fades away beside it and
  // is never drawn beneath it. The fade follows the arrows (none at an edge with nothing past it — the last section is no longer
  // faded at the end of the strip once it is measured; before that, the right edge fades as it always did). Every label stays
  // reachable: the arrows move the strip, a swipe scrolls it, and the strip's scroll padding (4.5rem each side) keeps a label
  // that snaps or takes focus clear of the arrow zones.
  const fadeAfter = beyond.after || !measured;
  const STRIP_FADE = beyond.before && fadeAfter
    ? '[mask-image:linear-gradient(to_right,transparent_3rem,black_3.5rem,black_calc(100%_-_3.5rem),transparent_calc(100%_-_3rem))]'
    : beyond.before
      ? '[mask-image:linear-gradient(to_right,transparent_3rem,black_3.5rem)]'
      : fadeAfter
        ? '[mask-image:linear-gradient(to_right,black_calc(100%_-_3.5rem),transparent_calc(100%_-_3rem))]'
        : '';

  return (
    <>
      {/* Phones and tablets (wave 142, lane 142H; below lg since wave 159 round QZ, lane UF): the same sections as a horizontally
          scrolling strip above the content — the fixed 256px rail is desktop-only (app/settings/layout.tsx stacks below lg). */}
      <nav aria-label="Settings sections" className="lg:hidden border-b border-gray-200 bg-white">
        <div className="relative">
        {/* The fade before each drawn arrow (STRIP_FADE) — a label is never drawn under an arrow; the arrow says "more this way". */}
        <ul
          ref={stripRef}
          className={`flex gap-1 px-3 py-1 whitespace-nowrap overflow-x-auto snap-x scroll-px-[4.5rem] pr-10 ${STRIP_FADE}`}
          data-strip-fade={beyond.before && fadeAfter ? 'both' : beyond.before ? 'before' : fadeAfter ? 'after' : 'none'}
        >
          {/* A cut label is not drawn, not removed: it stays a link in the tab order and shows the moment it takes focus. */}
          {items.map((item) => (
            <li key={item.href} className="snap-start data-[strip-cut]:pointer-events-none data-[strip-cut]:opacity-0 data-[strip-cut]:focus-within:opacity-100">
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? 'page' : undefined}
                className={`inline-flex min-h-touch items-center px-3 rounded-full text-xs font-medium transition-colors ${
                  isActive(item.href) ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        {beyond.before && (
          <button type="button" tabIndex={-1} aria-hidden="true" data-strip-cue="before" onClick={() => nudge(-1)} className={`${CUE} left-0 justify-start bg-gradient-to-r from-white via-white/90 to-transparent pl-2`}>
            <span className={CUE_CHIP}><ChevronLeft className="h-4 w-4" /></span>
          </button>
        )}
        {beyond.after && (
          <button type="button" tabIndex={-1} aria-hidden="true" data-strip-cue="after" onClick={() => nudge(1)} className={`${CUE} right-0 justify-end bg-gradient-to-l from-white via-white/90 to-transparent pr-2`}>
            <span className={CUE_CHIP}><ChevronRight className="h-4 w-4" /></span>
          </button>
        )}
        </div>
      </nav>
    <aside className="hidden lg:block w-64 bg-white border-r border-gray-200 h-full">
      <div className="px-6 py-6 border-b border-gray-200">
        <h1 className="text-xl font-bold text-gray-900">Settings</h1>
      </div>
      <nav className="p-4">
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? 'page' : undefined}
                className={`block px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  isActive(item.href)
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
    </>
  );
}
