// The Command Center's ONE count-and-noun helper (wave 159 round QZ, lane FA — the reviewer read "1 agents" on the skill board).
// It was a local of exceptions-first-panel.tsx; it moved here, unchanged, so the client board (command-center-client.tsx, a
// "use client" file that must not import the server panel's module graph) prints counts with the same words. Pure, no imports.

/** "1 agent", "2 agents", "1,204 actions" — the number in en-US digits and the noun that agrees with it. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`

// ─── The scope, by NAME (wave 159 round QZ, lane FA) ──────────────────────────────────────────────────────────────────────
// The reviewer read "One office" / "My team" in the scope pill and the Viewing select of an office broker and a team lead whose
// office and team have names. The header chip keeps the shell's one scope vocabulary (lib/kernel/egress-scope.ts describeScope
// — app/config/navigation-config.ts scopeWords, lane FC's); the Command Center's own pill, select and "Showing:" line say the
// NAME, once. An id with no name falls back to the vocabulary's words — a UUID is never printed.

const officeWords = (name: string) => (/\boffice\b/i.test(name) ? name : `${name} office`)
const teamWords = (name: string) => (/\bteam\b/i.test(name) ? name : `${name} team`)
const listed = (names: readonly string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`

/**
 * PURE — the scope this view shows, by name: "Harbor Office", "Coastline Collective team", "North office and South office",
 * "Dana Reyes's work". `fallback` (the scope vocabulary's own words) when any id in it has no name, or the scope is the whole
 * brokerage.
 */
export function namedScopeLabel(
  scope: { kind: "brokerage" | "location" | "team" | "agent"; officeIds: readonly string[]; teamIds: readonly string[]; agentName?: string | null },
  names: Readonly<Record<string, string>>,
  fallback: string,
): string {
  const named = (ids: readonly string[], words: (n: string) => string) => {
    const out = ids.map((id) => String(names[id] ?? "").trim())
    return ids.length > 0 && out.every(Boolean) ? listed(out.map(words)) : null
  }
  if (scope.kind === "location") return named(scope.officeIds, officeWords) ?? fallback
  if (scope.kind === "team") return named(scope.teamIds, teamWords) ?? fallback
  if (scope.kind === "agent") return scope.agentName?.trim() ? `${scope.agentName.trim()}'s work` : fallback
  return fallback
}

/**
 * PURE — the "Showing:" line's reasons with the scope's own name said ONCE (the reviewer read the team's name in the label and
 * twice more in the reasons). Each name the label already carries becomes "this office" / "this team" in the reasons, and two
 * reasons that then read alike collapse to one.
 */
export function basisOnce(words: readonly string[], labelNames: readonly string[], kind: "office" | "team"): string[] {
  const out: string[] = []
  for (const w of words) {
    let said = w
    for (const n of labelNames) if (n.trim()) said = said.split(n).join(`this ${kind}`)
    if (!out.includes(said)) out.push(said)
  }
  return out
}
