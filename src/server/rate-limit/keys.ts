import { createHmac } from "node:crypto";

/**
 * Bucket ids are keyed HMACs, so the rate-limit table never contains an email address or an IP address,
 * and ids have a fixed, bounded length whatever the client sends.
 */
export function bucketKey(secret: string, kind: string, value: string): string {
  const digest = createHmac("sha256", secret).update(`${kind}\u0000${value}`).digest("hex");
  return `rl:${kind}:${digest}`;
}
