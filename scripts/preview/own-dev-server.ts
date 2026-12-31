/**
 * THE CAPTURE STOPS ONLY ITS OWN DEV SERVER. `memoryGuard` (capture.ts) used to `pkill -f "^node .*next dev"`, which killed every
 * lane's server on the box. start-dev.sh now starts next dev in its own process group and writes its pid to
 * <log-dir>/next-dev.pid; this reads that file and signals that group and nothing else. No pidfile: nothing is killed.
 */
import { readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs"
import { join } from "node:path"

/** The recorded server's pid when it is still running FROM THIS TREE (a reused pid belongs to somebody else). */
export function ownDevServer(logDir: string, treeDir: string): { pid: number | null; reason: string } {
  let pid = 0
  try { pid = Number(readFileSync(join(logDir, "next-dev.pid"), "utf8").trim()) } catch { /* reported below */ }
  if (!Number.isInteger(pid) || pid <= 1) return { pid: null, reason: `no pidfile at ${join(logDir, "next-dev.pid")}: refusing to kill any process` }
  let cwd = ""
  try { cwd = readlinkSync(`/proc/${pid}/cwd`) } catch { return { pid: null, reason: `recorded next dev ${pid} is not running` } }
  const tree = realpathSync(treeDir)
  if (cwd !== tree) return { pid: null, reason: `pid ${pid} is not running from ${treeDir}: refusing to kill it` }
  // a reused pid can run from the tree too: its argv must be `…next dev <tree>` as start-dev.sh writes it
  let argv: string[] = []
  try { argv = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0") } catch { /* refused below */ }
  if (!argv.some((a, i) => /(^|\/)next$/.test(a) && argv[i + 1] === "dev" && argv[i + 2] === tree)) return { pid: null, reason: `pid ${pid} is not this tree's next dev: refusing to kill it` }
  return { pid, reason: `own next dev ${pid}` }
}

/** RSS in GB of the server's process group only. */
export function ownRssGb(pid: number): number {
  let kb = 0
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue
    try {
      // /proc/<pid>/stat: "pid (comm) state ppid pgrp …" — comm may hold spaces, so split after its closing bracket
      const stat = readFileSync(`/proc/${d}/stat`, "utf8")
      if (Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[2]) !== pid) continue
      kb += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${d}/status`, "utf8"))?.[1] ?? 0)
    } catch { /* the process ended while being read */ }
  }
  return kb / 1024 / 1024
}

export async function stopOwnDevServer(logDir: string, treeDir: string): Promise<{ stopped: boolean; reason: string }> {
  const own = ownDevServer(logDir, treeDir)
  if (own.pid === null) return { stopped: false, reason: own.reason }
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    try { process.kill(-own.pid, signal) } catch { break }
    await new Promise((r) => setTimeout(r, 3000))
  }
  return { stopped: true, reason: `stopped own next dev group ${own.pid}` }
}
