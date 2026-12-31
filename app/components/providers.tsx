"use client"

import type React from "react"
import { createContext } from "react"
// Import directly from the hook file to avoid a circular barrel reference.
import { useAuth as useCanonicalAuth } from "@/lib/auth/useAuth"
import type { AuthState } from "@/lib/auth/useAuth"
import { Toaster as SonnerToaster } from "@/app/components/ui/sonner"
import { useToast } from "@/hooks/use-toast"
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from "@/components/ui/toast"

// TOMBSTONE: app/components/ui/toaster.tsx merged here (its one importer); this file is the survivor.
export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}


// TOMBSTONE (orphan doctrine §1.1 — a DUPLICATE exists; wave 159 round QZ, lane QB, 2026-12-16):
// contexts/AuthContext.tsx, the "BACKWARD-COMPAT SHIM" whose one remaining importer was THIS file, is deleted.
//   · AuthContext + AuthProvider moved here byte-for-byte (lines 21-31 below). This file was the provider's only
//     consumer, so the survivor is the module already on that path. (The shim's own note named lib/auth/client.ts as
//     the place to inline it; that barrel has no importer at all, is a .ts file, and carries no "use client" — inlining a
//     context provider there would ADD it and lib/auth/permissions-client.ts to the app graph, not remove a module.)
//   · its context-reading `useAuth` (@deprecated, zero callers since every consumer migrated) was a duplicate of the
//     canonical hook — SURVIVOR lib/auth/useAuth.ts:52 (`useAuth`), which every consumer already imports.
// Measured by test:proxy-graph-budget: app union 5299 → 5298 (this module gone; nothing else in the graph moved).

// ─── Context (thin pass-through) ─────────────────────────────────────────────
// The context is kept solely to allow AuthProvider to wrap the tree and satisfy
// any consumers that call useAuth() via context rather than the hook directly.
// Its value is populated by the canonical hook.
const AuthContext = createContext<AuthState | undefined>(undefined)

type AuthProviderProps = { children: React.ReactNode }
const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const auth = useCanonicalAuth()
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
}

interface ProvidersProps {
  children: React.ReactNode
}

export function Providers({ children }: ProvidersProps) {
  return (
    <AuthProvider>
      {children}
      {/* shadcn/ui toast */}
      <Toaster />
      {/* Sonner toast — used by inbox, AI-ISA console, and other modules */}
      <SonnerToaster richColors position="bottom-right" />
    </AuthProvider>
  )
}
