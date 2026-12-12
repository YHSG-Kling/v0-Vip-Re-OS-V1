/**
 * lib/net/public-address.ts — THE one test of whether an IP address is a PUBLIC unicast address (isPublicIpAddress), and
 * of whether a host NAME can be on the public Internet (isPublicHostName).
 *
 * Moved here from lib/assets/screenshot-capture.ts (wave 159, round Y, lane Y7B) so that a module which must not drag the
 * capture pipeline into its graph — lib/platform/tenant-sso.ts, whose authoritative-DNS resolver must never send a query to
 * a private address — can ask the same question. screenshot-capture imports and re-exports it, so its callers are unchanged.
 *
 * PURE and dependency-free: no first-party import, only node:net's `isIP`. Anything that is not an IP literal is not public.
 */
import { isIP } from "node:net"

/** IPv4 dotted quad → its four octets (isIP has already accepted it). */
const octets = (ip: string): number[] => ip.split(".").map(Number)

/**
 * IPv6 text → its eight 16-bit groups, or null. Accepts `::` compression, a trailing dotted IPv4 (`::ffff:127.0.0.1`) and a
 * zone suffix (`fe80::1%eth0`), so every spelling of one address is judged as that address.
 */
function ipv6Groups(text: string): number[] | null {
  let s = text.toLowerCase().replace(/^\[|\]$/g, "")
  const zone = s.indexOf("%")
  if (zone >= 0) s = s.slice(0, zone)
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (dotted) {
    if (isIP(dotted[2]) !== 4) return null
    const [a, b, c, d] = octets(dotted[2])
    s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = s.split("::")
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(":") : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail]
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  return groups.map((g) => parseInt(g, 16))
}

/** The IPv4 address carried in the last 32 bits of an IPv6 address. */
const embeddedV4 = (g: number[]) => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`

/** PURE: is this IP literal a PUBLIC unicast address? Loopback, private
 *  (RFC 1918 / ULA), link-local (cloud metadata 169.254.169.254, fd00:ec2::254), CGNAT,
 *  unspecified, multicast, reserved, documentation and benchmark ranges are
 *  not; an IPv4-mapped IPv6 address is judged as its IPv4 in every spelling
 *  (`::ffff:127.0.0.1` and `::ffff:7f00:1` alike), and the transition forms that carry an
 *  IPv4 inside (IPv4-compatible, NAT64, Teredo) are not public; 6to4 is judged as its IPv4. */
export function isPublicIpAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) {
    const [a, b, c] = octets(ip)
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false
    if (a === 198 && (b === 18 || b === 19)) return false
    if (a === 198 && b === 51 && c === 100) return false
    if (a === 203 && b === 0 && c === 113) return false
    return true
  }
  if (v === 6) {
    const g = ipv6Groups(ip)
    if (!g) return false
    const zeroTo = (n: number) => g.slice(0, n).every((x) => x === 0)
    if (zeroTo(5) && g[5] === 0xffff) return isPublicIpAddress(embeddedV4(g)) // ::ffff:0:0/96 IPv4-mapped
    if (zeroTo(6)) return false // ::, ::1 and the deprecated IPv4-compatible ::a.b.c.d
    if (g[0] === 0x64 && g[1] === 0xff9b) return false // 64:ff9b::/96 and 64:ff9b:1::/48 NAT64
    if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return false // 100::/64 discard
    if (g[0] === 0x2001 && g[1] === 0) return false // 2001::/32 Teredo
    if (g[0] === 0x2001 && g[1] === 0xdb8) return false // 2001:db8::/32 documentation
    if (g[0] === 0x2002) return isPublicIpAddress(`${g[1] >> 8}.${g[1] & 255}.${g[2] >> 8}.${g[2] & 255}`) // 6to4
    if ((g[0] & 0xfe00) === 0xfc00) return false // fc00::/7 unique-local (fd00:ec2::254 is the EC2 metadata address)
    if ((g[0] & 0xffc0) === 0xfe80) return false // fe80::/10 link-local
    if ((g[0] & 0xffc0) === 0xfec0) return false // fec0::/10 site-local (deprecated)
    if ((g[0] & 0xff00) === 0xff00) return false // ff00::/8 multicast
    return true
  }
  return false
}

/** PURE: is this an IPv4-mapped IPv6 address (::ffff:0:0/96), in any spelling? isPublicIpAddress judges one as the IPv4 it
 *  carries; a caller that must refuse the disguise itself — a name server's AAAA answer is never legitimately an IPv4 —
 *  asks this as well. */
export function isIpv4MappedIpv6(ip: string): boolean {
  if (isIP(ip) !== 6) return false
  const g = ipv6Groups(ip)
  return !!g && g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff
}

/** Names that never resolve to the public internet (moved with isPublicIpAddress from lib/assets/screenshot-capture.ts). */
const NON_PUBLIC_NAME_SUFFIXES = ["localhost", "local", "internal", "intranet", "lan", "home", "corp", "localdomain", "home.arpa", "arpa", "test", "invalid", "example"] as const

/** PURE: can this host NAME be on the public Internet? An IP literal is judged by isPublicIpAddress; a bare single label,
 *  or a name under a reserved or internal suffix (localhost, .internal, .local, .test, .example …), is not. */
export function isPublicHostName(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (isIP(h)) return isPublicIpAddress(h)
  return h.includes(".") && !NON_PUBLIC_NAME_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`))
}
