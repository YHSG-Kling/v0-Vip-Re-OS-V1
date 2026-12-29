/**
 * scripts/wave159-vc-guard.ts (npm run test:wave159-vc)
 *
 * WAVE 159 ROUND QZ, screen pass 8 — FIX LANE VC (settings-users). The review (scores-p7/score-T3.md): the People table's Name
 * column broke the "email · office · team" line mid-word at 1280/1440, and the Adopt, departing-agent and SSO cards used a
 * different card and heading style and had no jump chip. Read from comment-stripped source (scripts/strip-comments.ts).
 *
 * Every NEGATIVE is red before (d98c45103) and green after; the POSITIVE CONTROLs prove the finders still see the defect.
 * Blind spots: no browser — widths are read from the classes that decide them, not measured; the cards are not rendered.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159VC_ROOT || process.cwd()
const code = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${JSON.stringify(detail).slice(0, 500)}`}`) }
}

/** The people list's name cell (table) and name card (below lg), cut from the source. */
const nameCell = (src: string) => /<TableRow key=\{r\.userId\}>\s*(<TableCell[\s\S]*?<\/TableCell>)/.exec(src)?.[1] ?? ""
const nameCard = (src: string) => /<li key=\{r\.userId\}[\s\S]*?\{rolesText\(r\)\}/.exec(src)?.[0] ?? ""
const breaksAll = (s: string) => /\bbreak-all\b/.test(s)
const placeOnOwnLine = (s: string) => /\{place && <p[^>]*>\{place\}<\/p>\}/.test(s)

const UM = code("app/settings/users/users-management-client.tsx")
const cell = nameCell(UM), card = nameCard(UM)
const OLD = `<TableRow key={r.userId}>
  <TableCell className="max-w-[22rem] whitespace-normal align-top"><p className="break-all text-xs">{r.email}{place ? \` · \${place}\` : ""}</p></TableCell>`
check("P0 POSITIVE CONTROL — the finder cuts the name cell and recognises break-all and a joined email/place line in the old shape",
  breaksAll(nameCell(OLD)) && !placeOnOwnLine(nameCell(OLD)))
check("P1 POSITIVE CONTROL — the name cell and the stacked card are both found", /r\.email/.test(cell) && /r\.email/.test(card), { cell: cell.length, card: card.length })
check("N1 — no break-all on the name, in the table or the stacked card", !!cell && !!card && !breaksAll(cell) && !breaksAll(card))
check("N2 — the table puts Office · Team on its own line under the email, as the cards do", placeOnOwnLine(cell) && placeOnOwnLine(card), cell.slice(0, 400))
check("N3 — the email may wrap only where it cannot fit (overflow-wrap: anywhere)", /\[overflow-wrap:anywhere\][^>]*>\{r\.email/.test(cell) && /\[overflow-wrap:anywhere\][^>]*>\{r\.email/.test(card))
check("N4 — the Name column holds 18rem from xl (a block inside the cell; auto layout ignores max-width on a td) and less at lg, where the card is narrow",
  /<div className="min-w-\[11rem\] xl:min-w-\[18rem\]">/.test(cell) && !/max-w-/.test(cell), cell.slice(0, 200))

const PAGE = code("app/settings/users/page.tsx")
for (const id of ["adoption", "departing-deals", "sso"]) {
  check(`N5 — chip and anchor "${id}": the page lists the section and mounts its target`, new RegExp(`\\["${id}", "`).test(PAGE) && new RegExp(`<div id="${id}"><`).test(PAGE))
}
check("N6 — the hub's chips include the page's sections", /\["structure", structureTitle\], \.\.\.moreSections\]\.map/.test(UM) && /moreSections=\{moreSections\}/.test(PAGE))
check("N7 — no adoption chip on a solo plan (the adoption door hides that card), and none for a scoped viewer",
  /const offersAdoption = tenantWide && planTier !== "solo_agent"/.test(PAGE) && /!tenantWide \? \[\]/.test(PAGE))

const cards = code("app/settings/users/brokerage-adoption-card.tsx") + code("app/settings/users/sso-connection-card.tsx")
const titles = cards.match(/<CardTitle\b[^>]*>/g) ?? []
check("P2 POSITIVE CONTROL — the title finder sees the three card titles", titles.length === 3, titles)
check("N8 — the three titles wear the section heading style and are level-2 headings",
  titles.length === 3 && titles.every((t) => /font-display text-lg font-semibold text-vip-midnight/.test(t) && /aria-level=\{2\}/.test(t)), titles)
check("N9 — the three cards wear the section box (sand border, rounded-lg, no shadow)", (cards.match(/<Card\b[^>]*rounded-lg border-vip-sand bg-white shadow-none/g) ?? []).length === 3)

console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_VC_PASS" : "WAVE159_VC_FAIL"}`)
console.log("BLIND SPOTS: no browser (column widths are read from classes, not measured); cards are read as source, not rendered.")
process.exit(failed === 0 ? 0 : 1)
