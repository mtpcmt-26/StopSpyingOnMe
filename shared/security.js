// Network-security helpers for the local proxy/dashboard.
//
// The server only ever binds to loopback, so remote clients cannot reach it at
// the TCP layer. These helpers are defense in depth: they validate destinations
// before the proxy connects upstream, strip hop-by-hop headers, enforce body
// limits, and check cross-origin state-changing requests.
//
// Everything is synchronous except address resolution, which is intentionally
// done fresh per request so a DNS-rebinding flip-flop cannot slip a private
// address past the check after an initial public lookup.
import { lookup } from "node:dns/promises";

// Hop-by-hop headers that must never be forwarded upstream (RFC 7230 §6.1).
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

// Proxy-specific headers that reveal or alter the proxy itself.
const PROXY_HEADERS = new Set([
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "via",
]);

export function stripHopByHopHeaders(headers) {
  const cleaned = {};
  const connection = (headers && headers.connection) ? String(headers.connection) : "";
  // Headers nominated by the Connection header must also be stripped (RFC 7230 §6.1).
  const nominated = new Set(
    connection
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
  for (const [key, value] of Object.entries(headers || {})) {
    const name = String(key).toLowerCase();
    if (HOP_BY_HOP.has(name) || PROXY_HEADERS.has(name) || name === "host" || nominated.has(name)) {
      continue;
    }
    cleaned[key] = value;
  }
  return cleaned;
}

// IPv4 dotted-quad.
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function parseIPv4(ip) {
  const m = IPV4.exec(ip);
  if (!m) return null;
  const octets = m.slice(1).map(Number);
  if (octets.some((o) => o > 255)) return null;
  return octets;
}

// True when `ip` is private, loopback, link-local, multicast, reserved, or
// otherwise not a public routable address. Proxying to these would expose
// internal network resources or enable DNS-rebinding attacks. Fails closed:
// anything not explicitly known to be public is treated as unsafe.
export function isPrivateOrReservedIP(ip) {
  if (typeof ip !== "string") return true;

  // IPv4-mapped IPv6: ::ffff:a.b.c.d
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) return isPrivateOrReservedIP(mapped[1]);

  const v4 = parseIPv4(ip);
  if (v4) {
    const [a, b, c] = v4;
    // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8,
    // 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16,
    // 198.18.0.0/15, 224.0.0.0/4, 240.0.0.0/4
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && c === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  const lower = ip.toLowerCase();

  // IPv6 literals with zone IDs: strip the zone.
  const zoneStripped = lower.replace(/%.*$/, "");

  // ::1/128 loopback, ::/128 unspecified
  if (zoneStripped === "::1" || zoneStripped === "::") return true;

  // IPv4-mapped IPv6 already handled above.
  if (zoneStripped.startsWith("::ffff:")) return isPrivateOrReservedIP(zoneStripped);

  // fc00::/7 unique local (fc00::/8 and fd00::/8)
  if (zoneStripped.startsWith("fc") || zoneStripped.startsWith("fd")) return true;

  // fe80::/10 link-local (full range: fe80:: through febf:ffff:...)
  if (zoneStripped.startsWith("fe8") || zoneStripped.startsWith("fe9")
    || zoneStripped.startsWith("fea") || zoneStripped.startsWith("feb")) return true;

  // ff00::/8 multicast
  if (zoneStripped.startsWith("ff")) return true;

  // 2001:db8::/32 is documentation-only (RFC 3849) - not routable, fail closed.
  if (zoneStripped.startsWith("2001:db8")) return true;

  // 2000::/3 is global unicast (publicly routable): starts with 2 or 3.
  if (zoneStripped.startsWith("2") || zoneStripped.startsWith("3")) return false;

  // Everything else (unassigned, reserved, etc.) is treated as unsafe - fail closed.
  return true;
}

export function isLoopbackAddress(addr) {
  if (!addr) return false;
  const a = String(addr);
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1" || a === "localhost";
}

// Maximum request body bytes the API will accept.
export const MAX_BODY_BYTES = 64 * 1024;

// Origins the dashboard is served from. Any other Origin/Referer on a
// state-changing request is rejected (CSRF protection).
export function allowedOrigins(port) {
  return new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
    `http://[::1]:${port}`,
  ]);
}

export function originAllowed(origin, port) {
  if (!origin || typeof origin !== "string") return false;
  return allowedOrigins(port).has(origin);
}

// Result of validateDestination: ok + the exact IP address to connect to, or
// a reason string when validation fails. The caller must connect to `address`
// (not re-resolve the hostname) so the validated address is the one used.
export function validateDestinationResult(host) {
  const h = String(host || "").toLowerCase();
  if (!h) return { ok: false, reason: "empty host" };
  // Never proxy to a literal IP address.
  if (parseIPv4(h)) return { ok: false, reason: "literal IP addresses are not allowed" };
  if (h.startsWith("[") || h.includes(":")) {
    // Could be an IPv6 literal; reject literals outright.
    try {
      const inner = h.replace(/^\[|\]$/g, "");
      if (parseIPv4(inner)) return { ok: false, reason: "literal IP addresses are not allowed" };
    } catch {
      return { ok: false, reason: "invalid host" };
    }
    return { ok: false, reason: "literal IP addresses are not allowed" };
  }
  return null; // signals the caller to DNS-resolve
}

// Resolves `host` and returns { ok: true, address } where address is the first
// public, routable IP. Rejects if any resolved address is private/reserved, or
// if resolution fails. All resolved addresses are checked (fail closed against
// DNS rebinding).
export async function validateDestination(host) {
  const pre = validateDestinationResult(host);
  if (pre) return pre;
  const h = String(host || "").toLowerCase();
  let addresses;
  try {
    const result = await lookup(h, { all: true });
    addresses = result.map((entry) => entry.address);
  } catch {
    return { ok: false, reason: "host could not be resolved" };
  }
  if (!addresses.length) return { ok: false, reason: "host resolved to no addresses" };
  for (const ip of addresses) {
    if (isPrivateOrReservedIP(ip)) {
      return { ok: false, reason: "host resolves to a private or reserved address" };
    }
  }
  return { ok: true, address: addresses[0] };
}
