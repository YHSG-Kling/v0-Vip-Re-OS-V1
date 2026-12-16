// lib/branding/tenant-mark.ts — WAVE 159 round QZ (lane FQ3).
//
// The tenant's MARK on a client-facing surface where no photo or logo was supplied: its logo when it has a safe one, else
// its initials over its brand color. PURE and client-safe (no imports), so the portal's server pages, its client cards and
// scripts/wave159-fq3-guard.ts all call the same code.
//
// Why: every home card on the buyer portal drew an empty grey box with a house glyph where the photo belongs (the owner's
// "incomplete placeholder art"), and the portal header named the brokerage in grey text with no mark at all. The owner's
// rule for placeholder art: a real image, or a TITLED cover — the title over the brand color, plus the tenant logo or
// initials — never a grey box with an icon.
//
// The initials rule is the rail brand tile's (app/components/layout/sidebar.tsx brandTileInitials, the round-QZ rail fix):
// the first letters of the first two words. That file is the integrator's, so the rule is restated here once for every
// client-facing surface; the report names it as a merge onto this leaf.

/** What a cover or a header needs to draw the tenant's mark. Plain data — it crosses from a server page to a client card. */
export interface TenantMark {
  name: string
  /** https or same-origin only, else null (a tenant-supplied URL is never trusted as a scheme). */
  logoUrl: string | null
  /** A #rgb / #rrggbb brand color; the neutral navy when none was set or the value is not a color. */
  color: string
}

const DEFAULT_MARK_COLOR = "#0F172A"

/** "Larkhaven Realty Group" → "LR"; "" → "". */
export function tenantInitials(name: string | null | undefined): string {
  const words = String(name ?? "").trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w))
  return words.slice(0, 2).map((w) => w.replace(/[^A-Za-z0-9]/g, "").charAt(0).toUpperCase()).join("")
}

/** A logo URL the page may load: an https URL or a same-origin path — never another scheme. */
function safeLogoUrl(url: unknown): string | null {
  const s = typeof url === "string" ? url.trim() : ""
  return /^https:\/\/\S+$/i.test(s) || /^\/(?!\/)\S*$/.test(s) ? s : null
}

/** A brand color the page may paint: #rgb or #rrggbb, else the neutral navy. */
export function safeBrandColor(color: unknown): string {
  const s = typeof color === "string" ? color.trim() : ""
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s) ? s : DEFAULT_MARK_COLOR
}

/** The text color that reads on `hex` (WCAG relative luminance): white on a dark brand color, near-black on a light one. */
export function readableTextOn(hex: string): "#FFFFFF" | "#0F172A" {
  const c = safeBrandColor(hex).slice(1)
  const full = c.length === 3 ? c.split("").map((x) => x + x).join("") : c
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  // white wins when its contrast is at least the dark text's: (1.05)/(L+0.05) ≥ (L+0.05)/(0.0089+0.05)
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0589 ? "#FFFFFF" : "#0F172A"
}

/** The mark from the one brand cascade's answer (lib/branding/resolve-brand-context.ts) — null when there was none. */
export function tenantMarkFrom(brand: { displayName?: string | null; visual?: { logoUrl?: string | null; primaryColor?: string | null } | null } | null | undefined): TenantMark | null {
  const name = String(brand?.displayName ?? "").trim()
  if (!brand || !name) return null
  return { name, logoUrl: safeLogoUrl(brand.visual?.logoUrl), color: safeBrandColor(brand.visual?.primaryColor) }
}
