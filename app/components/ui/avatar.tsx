'use client'

import * as React from 'react'
import * as AvatarPrimitive from '@radix-ui/react-avatar'

import { cn } from '@/lib/utils'

function Avatar({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        'relative flex size-8 shrink-0 overflow-hidden rounded-full',
        className,
      )}
      {...props}
    />
  )
}

// WAVE 159 round QZ (lane QU0 — the round-Z review: "the seller portal's avatar is an empty circle"). Callers wrote
// `src={avatar_url || "/placeholder.svg"}`; the stock placeholder LOADS, so Radix never showed the fallback and the person
// read as a blank grey disc. A stock placeholder (or an empty src) is not a photo: the image is not rendered and the
// fallback — initials, else the person glyph below — is what shows. One rule here, so every avatar in the app benefits.
const STOCK_PLACEHOLDER = /^\/placeholder(?:-user|-logo)?\.(?:svg|png|jpe?g)(?:[?#].*)?$/i

/** PURE — is this src a real picture of someone (not empty, not a stock placeholder)? Module-private: AvatarImage is the
 *  one door, and scripts/wave159-qu0-guard.ts (C7) proves the rule through it. */
function isRealAvatarSrc(src: unknown): src is string {
  if (typeof src !== 'string') return false
  const t = src.trim()
  return t.length > 0 && !STOCK_PLACEHOLDER.test(t)
}

function AvatarImage({
  className,
  src,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  if (!isRealAvatarSrc(src)) return null
  return (
    <AvatarPrimitive.Image
      src={src}
      data-slot="avatar-image"
      className={cn('aspect-square size-full', className)}
      {...props}
    />
  )
}

/** The neutral person glyph a fallback shows when it was given nothing to say (never an empty circle). */
function PersonGlyph() {
  return (
    <svg data-slot="avatar-glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-[55%] text-muted-foreground">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  )
}

function AvatarFallback({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  const empty = children === null || children === undefined || children === false || (typeof children === 'string' && children.trim() === '')
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        'bg-muted flex size-full items-center justify-center rounded-full',
        className,
      )}
      {...props}
    >
      {empty ? <PersonGlyph /> : children}
    </AvatarPrimitive.Fallback>
  )
}

export { Avatar, AvatarImage, AvatarFallback }
