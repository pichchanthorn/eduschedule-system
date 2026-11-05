import { isIP } from "node:net";

/**
 * Where the client IP may come from. NOTHING is trusted by default.
 *
 * Why: Next.js only fills `x-forwarded-for` from the socket when the header is MISSING, so when it is
 * present the app cannot tell a proxy-written value from an attacker-written one. A header is therefore
 * trusted only when the operator states, explicitly, that their own infrastructure sets it.
 */
export type ProxyTrust =
  | { mode: "none" } // ignore every forwarding header: the client IP is unknown
  | { mode: "header"; header: string } // one header that the platform overwrites (single IP)
  | { mode: "hops"; hops: number }; // x-forwarded-for with this many TRUSTED proxies appended on the right

const HEADER_NAME = /^[a-z0-9-]+$/;
export const MAX_TRUSTED_HOPS = 10;

/** Builds the trust setting from raw configuration. Throws on an unusable combination. */
export function parseProxyTrust(input: { header?: string | undefined; hops?: number | undefined }): ProxyTrust {
  const header = input.header?.trim().toLowerCase() || undefined;
  const hops = input.hops;
  if (header && hops !== undefined) {
    throw new Error("Set either TRUSTED_PROXY_HEADER or TRUSTED_PROXY_HOPS, not both.");
  }
  if (header) {
    if (!HEADER_NAME.test(header)) throw new Error(`TRUSTED_PROXY_HEADER "${header}" is not a valid header name.`);
    return { mode: "header", header };
  }
  if (hops !== undefined) {
    if (!Number.isInteger(hops) || hops < 1 || hops > MAX_TRUSTED_HOPS) {
      throw new Error(`TRUSTED_PROXY_HOPS must be a whole number from 1 to ${MAX_TRUSTED_HOPS}.`);
    }
    return { mode: "hops", hops };
  }
  return { mode: "none" };
}

function parseIPv6Groups(address: string): number[] | null {
  // The WHATWG URL parser canonicalizes IPv6 (lower-case, compressed, embedded IPv4 as hex groups).
  let canonical: string;
  try {
    canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  let groups: string[];
  if (canonical.includes("::")) {
    const [left = "", right = ""] = canonical.split("::");
    const l = left ? left.split(":") : [];
    const r = right ? right.split(":") : [];
    const missing = 8 - l.length - r.length;
    if (missing < 0) return null;
    groups = [...l, ...Array<string>(missing).fill("0"), ...r];
  } else {
    groups = canonical.split(":");
  }
  if (groups.length !== 8) return null;
  const numbers = groups.map((g) => Number.parseInt(g, 16));
  return numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? numbers : null;
}

/**
 * Validates and canonicalizes one address so that equivalent spellings share a bucket:
 * IPv4 as dotted decimal, IPv4-mapped IPv6 folded to IPv4, other IPv6 reduced to its /64 prefix
 * (an attacker usually controls a whole /64, so per-address buckets would be trivially bypassed).
 * Returns null for anything that is not a plain IP address.
 */
export function normalizeIp(raw: string): string | null {
  let value = raw.trim();
  if (!value) return null;

  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(value); // [v6] or [v6]:port
  if (bracketed?.[1]) value = bracketed[1];
  else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(value)) value = value.slice(0, value.lastIndexOf(":")); // v4:port

  const family = isIP(value);
  if (family === 4) return value.split(".").map((o) => String(Number(o))).join(".");
  if (family !== 6) return null;

  const groups = parseIPv6Groups(value);
  if (!groups) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;
    return `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}

/**
 * The client IP as far as it can be trusted, or null when unknown.
 * Anything that is not explicitly trusted (see ProxyTrust) is ignored.
 */
export function getClientIp(headers: Headers, trust: ProxyTrust): string | null {
  if (trust.mode === "none") return null;

  if (trust.mode === "header") {
    const value = headers.get(trust.header);
    if (!value || value.includes(",")) return null; // a single address only; a list means something is wrong
    return normalizeIp(value);
  }

  const forwarded = headers.get("x-forwarded-for");
  if (!forwarded) return null;
  const entries = forwarded.split(",");
  // Entries are appended on the right by each proxy, so the trusted ones are at the end.
  // The left side is client-controlled and is never read.
  const index = entries.length - trust.hops;
  if (index < 0) return null; // fewer hops than expected: the request did not come through our proxies
  const entry = entries[index];
  return entry === undefined ? null : normalizeIp(entry);
}
