// What the person is told about a note's / call's mirror to their own CRM (wave 157, lane 157O.3). The note or call is always saved
// here; this only says what happened outward:
//   · failed → a warning with the reason (the person can fix their connection);
//   · skipped because their CRM is connected but this product has no note / call push for it yet (Follow Up Boss, Lofty,
//     HubSpot) → said ONCE per browser session, not on every save, and never silently;
//   · anything else (synced, private, no CRM connected) → nothing extra.
// Browser storage is a per-viewer convenience only: when it is unavailable the notice is simply shown again.
export type CrmSyncOutcome = { status?: string; reason?: string; unsupportedProvider?: boolean; providerKey?: string } | null | undefined

export function announceCrmSync(
  crmSync: CrmSyncOutcome,
  toast: { warning: (m: string) => unknown; info: (m: string) => unknown },
  what: "note" | "call",
): void {
  if (!crmSync) return
  if (crmSync.status === "failed") {
    toast.warning(crmSync.reason ?? `The ${what} was saved, but it did not reach your CRM.`)
    return
  }
  if (crmSync.status === "skipped" && crmSync.unsupportedProvider) {
    const key = `crm-mirror-unsupported:${crmSync.providerKey ?? "crm"}`
    let seen = false
    try { seen = window.sessionStorage.getItem(key) === "1"; window.sessionStorage.setItem(key, "1") } catch { /* storage unavailable — show it */ }
    if (!seen) toast.info(crmSync.reason ?? "Your CRM connection does not accept notes from here yet.")
  }
}
