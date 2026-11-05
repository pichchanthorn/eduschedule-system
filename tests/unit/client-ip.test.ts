import { describe, expect, it } from "vitest";
import { getClientIp, normalizeIp, parseProxyTrust } from "@/server/rate-limit/client-ip";

const h = (init: Record<string, string>) => new Headers(init);

describe("parseProxyTrust", () => {
  it("defaults to trusting nothing", () => {
    expect(parseProxyTrust({})).toEqual({ mode: "none" });
  });

  it("accepts one header (lower-cased) or a hop count", () => {
    expect(parseProxyTrust({ header: "  CF-Connecting-IP " })).toEqual({ mode: "header", header: "cf-connecting-ip" });
    expect(parseProxyTrust({ hops: 2 })).toEqual({ mode: "hops", hops: 2 });
  });

  it("refuses both at once and unusable values", () => {
    expect(() => parseProxyTrust({ header: "x-real-ip", hops: 1 })).toThrow(/not both/);
    expect(() => parseProxyTrust({ header: "bad header!" })).toThrow();
    for (const hops of [0, 11, 1.5, Number.NaN, -1]) expect(() => parseProxyTrust({ hops })).toThrow();
  });
});

describe("normalizeIp", () => {
  it("accepts IPv4, tolerating whitespace and a port", () => {
    expect(normalizeIp("203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("  203.0.113.7 ")).toBe("203.0.113.7");
    expect(normalizeIp("203.0.113.7:8080")).toBe("203.0.113.7");
  });

  it("folds IPv4-mapped IPv6 (dotted or hex) to IPv4, so both spellings share a bucket", () => {
    expect(normalizeIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("::FFFF:cb00:7107")).toBe("203.0.113.7");
  });

  it("buckets IPv6 by /64, whatever the spelling", () => {
    const a = normalizeIp("2001:db8:abcd:12:1:2:3:4");
    expect(a).toBe("2001:db8:abcd:12::/64");
    expect(normalizeIp("2001:DB8:ABCD:12::9")).toBe(a);
    expect(normalizeIp("2001:db8:abcd:13::1")).not.toBe(a);
    expect(normalizeIp("[2001:db8::1]:443")).toBe("2001:db8:0:0::/64");
  });

  it("rejects anything that is not a plain address", () => {
    for (const bad of ["", "   ", "abc", "1.2.3", "999.1.1.1", "1.2.3.4.5", "01.2.3.4", "fe80::1%eth0", "1.2.3.4, 5.6.7.8", "<script>", "::ffff:"]) {
      expect(normalizeIp(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("getClientIp", () => {
  const spoofed = h({
    "x-forwarded-for": "6.6.6.6",
    "x-real-ip": "6.6.6.7",
    "cf-connecting-ip": "6.6.6.8",
    forwarded: "for=6.6.6.9",
  });

  it("none: ignores every forwarding header", () => {
    expect(getClientIp(spoofed, { mode: "none" })).toBeNull();
  });

  it("header: reads ONLY the named header, a single valid address", () => {
    const trust = { mode: "header", header: "cf-connecting-ip" } as const;
    expect(getClientIp(spoofed, trust)).toBe("6.6.6.8");
    expect(getClientIp(h({ "x-forwarded-for": "1.1.1.1" }), trust)).toBeNull(); // other headers ignored
    expect(getClientIp(h({ "cf-connecting-ip": "1.1.1.1, 2.2.2.2" }), trust)).toBeNull(); // a list is suspicious
    expect(getClientIp(h({ "cf-connecting-ip": "not-an-ip" }), trust)).toBeNull();
    expect(getClientIp(h({}), trust)).toBeNull();
  });

  it("hops: takes the Nth entry from the RIGHT and never reads client-supplied entries on the left", () => {
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" }), { mode: "hops", hops: 1 })).toBe("203.0.113.7");
    // Attacker prepends anything they like: the answer does not change.
    expect(getClientIp(h({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3, 203.0.113.7" }), { mode: "hops", hops: 1 })).toBe("203.0.113.7");
    // Two of our own proxies: [client, proxy1-added-the-client, proxy2-added-proxy1]; with hops=2 the client is 2nd from the right.
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, 198.51.100.1, 10.0.0.1" }), { mode: "hops", hops: 2 })).toBe("198.51.100.1");
  });

  it("hops: unknown when the chain is shorter than expected, empty, or garbled", () => {
    expect(getClientIp(h({ "x-forwarded-for": "203.0.113.7" }), { mode: "hops", hops: 2 })).toBeNull();
    expect(getClientIp(h({}), { mode: "hops", hops: 1 })).toBeNull();
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, garbage" }), { mode: "hops", hops: 1 })).toBeNull();
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6," }), { mode: "hops", hops: 1 })).toBeNull();
  });
});
