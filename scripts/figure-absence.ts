/**
 * scripts/figure-absence.ts — "THIS FIGURE APPEARS NOWHERE IN THE DATA", WITHOUT CHANCE (wave 157).
 *
 * A guard that proves a private figure did not leak usually serialises what a viewer received and asserts the figure's digits are
 * not in it: `!JSON.stringify(view).includes("360000")`. That is sound only while everything in the serialised text is DATA. Rows
 * minted by a run carry things that are not data — a random UUID, an ISO timestamp, an epoch-millisecond number — and their
 * digits are in the text too. So the assertion is also a lottery: it fails whenever a random id happens to contain the digits.
 *
 * MEASURED (2026-12-01): a three-digit search over one random UUID is hit 0.5–0.7% of the time. That is what failed
 * test:wave153-canaries in CI (a 32-hex visitor key containing "203") and stopped the chain at test:ledger-receipts-round5 (an
 * error message quoting an id containing "504"). Five- and six-digit figures collide far less often (about 1 in 100,000 and
 * 1 in 1,700,000 per id), which is why those checks had never been seen to fail — not because they could not.
 *
 * `mentionsFigure` asks the question the check means: is the figure in the DATA? It removes every UUID, ISO timestamp and
 * epoch-millisecond number first, then looks.
 *
 * BLIND SPOT, stated: a figure that leaked INTO an id or a timestamp field would not be seen. No check here looks for that — a
 * leaked amount arrives as a number or inside prose, never as part of a generated identifier.
 */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const ISO_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g
/** An epoch-millisecond clock reading: thirteen digits standing alone, 2017 – 2033. */
const EPOCH_MS = /(?<![0-9.])1[5-9]\d{11}(?![0-9])/g

/** PURE — the text with every run-minted identifier and clock reading replaced by a word (so nothing joins across the gap). */
export function withoutMintedTokens(text: string): string {
  return text.replace(UUID, "<id>").replace(ISO_TIME, "<time>").replace(EPOCH_MS, "<epoch>")
}

/** PURE — is this figure in the DATA of the text (ids and clock readings are not data)? A string is searched as a substring; a
 *  RegExp is tested as given (do not pass one with the `g` flag). */
export function mentionsFigure(text: string, figure: string | RegExp): boolean {
  const data = withoutMintedTokens(text)
  return typeof figure === "string" ? data.includes(figure) : figure.test(data)
}

/** PURE — the finder's own controls, for every guard that uses it (CLAUDE.md §2: an absence assertion needs a positive control):
 *  it SEES a figure that is in the data — as a number, inside prose, and beside an id — and it does NOT see the same digits inside
 *  a UUID, an ISO timestamp or an epoch-millisecond number, where a plain substring search does. */
export function figureFinderControl(): boolean {
  const inId = `{"id":"00999999-aaaa-4bbb-8ccc-dddddddddddd","created_at":"2026-12-01T09:59:59.999Z","at":1796199999999}`
  const sees = mentionsFigure(`{"amount":999999}`, "999999") && mentionsFigure("the seller owes $360,000 (360000 cents short)", "360000")
    && mentionsFigure(`{"id":"00999999-aaaa-4bbb-8ccc-dddddddddddd","amount":999999}`, "999999") && mentionsFigure(`{"fee":3500}`, /\b3500\b/)
  const blindToMinted = !mentionsFigure(inId, "999999") && !mentionsFigure(`{"id":"1a2b3c4d-3500-4abc-8def-001122334455"}`, /\b3500\b/) && !mentionsFigure(`{"id":"3f504a12-7c1e-4b2a-9d3e-0a1b2c3d4e5f"}`, "504")
  const plainSearchIsFooled = inId.includes("999999") && /\b3500\b/.test(`{"id":"1a2b3c4d-3500-4abc-8def-001122334455"}`)
  return sees && blindToMinted && plainSearchIsFooled
}
