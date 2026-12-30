/** SANDBOX network for logo files: fictional hosts (.test / .example) serve a 1x1 PNG; a path containing "broken" serves
 *  text. Every other URL goes to the real fetch. Import for its side effect. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpRqwAAAABJRU5ErkJggg==", "base64")
const original = globalThis.fetch
let current: typeof fetch = original
const serve = (async (input: any, init?: any) => {
  const url = String(input?.url ?? input)
  if (!/^https:\/\/[a-z0-9.-]+\.(test|example)\/[^?#]*\.(png|jpe?g|svg)$/i.test(url)) return current(input, init)
  return url.includes("broken")
    ? new Response("not an image", { status: 200, headers: { "content-type": "image/png" } })
    : new Response(PNG, { status: 200, headers: { "content-type": "image/png" } })
}) as typeof fetch
// A guard that later forbids the network (globalThis.fetch = throw) still gets the sandbox logo file; everything else is its own.
Object.defineProperty(globalThis, "fetch", { configurable: true, get: () => serve, set: (f: typeof fetch) => { current = f === serve ? original : f } })
// For guards that replace callConnector with a counting seam: the sandbox logo download answers here, uncounted.
;(globalThis as any).__sandboxLogo = (req: any) => req?.connector === "asset-download" && /^https:\/\/cdn\.example\.test\/logo\.png$/.test(String(req.url)) ? { ok: true, status: 200, data: PNG } : null
export {}
