// SSRF guard for server-side fetches of caller-supplied URLs.
// Blocks non-http(s) schemes and hostnames that target the loopback,
// private, link-local, or cloud-metadata ranges. Literal-IP based — it does
// not resolve DNS, so it stops the direct-literal vector (the common case for
// these endpoints); hostnames that resolve to private IPs (DNS rebinding) are
// out of scope and would need a resolving proxy to fully defend.

function ipv4ToParts(host: string): number[] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return null
  const parts = m.slice(1).map(Number)
  if (parts.some((n) => n > 255)) return null
  return parts
}

function isPrivateIpv4([a, b]: number[]): boolean {
  if (a === 10) return true
  if (a === 127) return true // loopback
  if (a === 0) return true
  if (a === 169 && b === 254) return true // link-local + metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  return false
}

// IPv4-mapped/-translated IPv6 literals (::ffff:a9fe:a9fe / ::ffff:169.254.169.254)
// embed a real IPv4 address in the low 32 bits. The WHATWG URL parser normalizes
// bracketed literals to the compressed hex-group form (verified: both dotted-quad
// and hex-group input collapse to e.g. "::ffff:a9fe:a9fe"), so that's the only
// shape that needs handling here — but both are matched in case a caller passes
// an already-normalized string directly. Without this, 169.254.169.254 (cloud
// metadata) and 127.0.0.1 are reachable via their IPv4-mapped-IPv6 spelling even
// though the dotted-quad form is correctly blocked above.
function ipv4FromMappedIpv6(host: string): number[] | null {
  const hexMatch = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i)
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16)
    const lo = parseInt(hexMatch[2], 16)
    return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]
  }
  const dottedMatch = host.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i)
  if (dottedMatch) {
    const parts = dottedMatch.slice(1).map(Number)
    if (parts.some((n) => n > 255)) return null
    return parts
  }
  return null
}

export function assertPublicHttpUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Invalid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Blocked URL scheme: ${url.protocol}`)
  }
  if (url.username || url.password) {
    throw new Error('Blocked URL credentials')
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Blocked URL host (local)')
  }
  // Bare hostnames can resolve through an internal DNS search suffix. Public
  // source URLs must use a qualified host or a literal IP address.
  if (!host.includes('.') && !host.includes(':')) {
    throw new Error('Blocked URL host (unqualified)')
  }
  // IPv6 loopback / unique-local / link-local
  if (host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    throw new Error('Blocked URL host (ipv6 private)')
  }
  const v4 = ipv4ToParts(host)
  if (v4 && isPrivateIpv4(v4)) {
    throw new Error('Blocked URL host (private range)')
  }
  const mappedV4 = ipv4FromMappedIpv6(host)
  if (mappedV4 && isPrivateIpv4(mappedV4)) {
    throw new Error('Blocked URL host (private range, ipv4-mapped ipv6)')
  }
  return url
}
