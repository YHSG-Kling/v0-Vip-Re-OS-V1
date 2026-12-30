/** SANDBOX network for logo files: fictional hosts (.test / .example) serve a 1x1 PNG; a path containing "broken" serves
 *  text. Every other URL goes to the real fetch. Import for its side effect. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpRqwAAAABJRU5ErkJggg==", "base64")
const real = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input?.url ?? input)
  if (!/^https:\/\/[a-z0-9.-]+\.(test|example)\//i.test(url)) return real(input, init)
  return url.includes("broken")
    ? new Response("not an image", { status: 200, headers: { "content-type": "image/png" } })
    : new Response(PNG, { status: 200, headers: { "content-type": "image/png" } })
}) as typeof fetch
export {}
