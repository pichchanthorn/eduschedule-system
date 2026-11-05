export interface RateLimitHit {
  /** Attempts counted in the current window, INCLUDING this one. */
  count: number;
  /** Whole seconds until the window ends. */
  retryAfterSeconds: number;
}

/**
 * Shared, atomic counter store. Every method must be safe under concurrent callers on many instances.
 */
export interface RateLimitStore {
  /** Count one attempt; starts a new window if none is active. Atomic. */
  hit(key: string, windowSeconds: number): Promise<RateLimitHit>;
  /** Hand one attempt back (never below zero). */
  refund(key: string): Promise<void>;
  /** Forget the bucket entirely. */
  reset(key: string): Promise<void>;
  /** Current count without counting (0 when no active window). */
  peek(key: string): Promise<number>;
}
