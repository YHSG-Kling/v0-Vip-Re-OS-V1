/** A read-only PostgREST stand-in on localhost over in-memory tables, so the REAL brand resolver runs on fictional rows. */
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

export async function startFakeRest(tables: Record<string, Array<Record<string, unknown>>>): Promise<{ close: () => void }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x")
    const table = url.pathname.replace("/rest/v1/", "")
    const rows = (tables[table] ?? []).filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)))
    const one = String(req.headers.accept ?? "").includes("vnd.pgrst.object")
    res.writeHead(one && rows.length !== 1 ? 406 : 200, { "content-type": "application/json" })
    res.end(JSON.stringify(one ? (rows.length === 1 ? rows[0] : { code: "PGRST116", details: "Results contain 0 rows", message: "no row" }) : rows))
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fictional-local-key"
  return { close: () => { server.closeAllConnections(); server.close() } }
}
