/**
 * scripts/preview/canary.ts — the seller-private leak scan (wave 159, round Z, lane ZP). PURE; test:preview-harness drives it.
 *
 * The fixture seeds every seller-private field with a distinctive token (fixtures.ts SELLER_PRIVATE / SELLER_PRIVATE_CANARIES).
 * A page that must show none of them is scanned twice: the text a person sees, and every byte the app server sent the page
 * (the HTML document plus each RSC / server-action answer) — a field shipped to the browser and merely not rendered is still
 * a leak, because anyone can read the payload.
 */
export interface CanaryHit { token: string; where: "text" | "payload" }

export function scanCanaries(tokens: readonly string[], renderedText: string, sentPayload: string): CanaryHit[] {
  const hits: CanaryHit[] = []
  for (const token of tokens) {
    if (!token) continue
    if (renderedText.includes(token)) hits.push({ token, where: "text" })
    else if (sentPayload.includes(token)) hits.push({ token, where: "payload" })
  }
  return hits
}
