import { isIPv4, isIPv6 } from 'node:net';

/**
 * Who is calling, for the rate limit.
 *
 * Connected directly, that is the address of the socket. Behind a reverse proxy the socket
 * belongs to the proxy, and every caller would share one allowance; the caller's address is
 * then in `X-Forwarded-For`. Anyone can write that header, so only the entries added by the
 * operator's own proxies are believed: with `trustedProxies` of them in front, the caller is
 * the entry that many places from the right. Whatever is further left was sent by the caller
 * and is ignored.
 */
export function clientAddress(socket: string | undefined, forwardedFor: string | undefined, trustedProxies: number): string {
  if (trustedProxies > 0 && forwardedFor) {
    const hops = forwardedFor
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean);
    // Fewer entries than proxies means the count is set too high; the leftmost is the best there is.
    const hop = hops[Math.max(0, hops.length - trustedProxies)];
    if (hop) return normalise(hop);
  }
  return normalise(socket ?? 'unknown');
}

/**
 * One key per caller: no port, IPv4 written inside IPv6 as plain IPv4, and one key for a whole
 * IPv6 /64, because a single subscriber is handed that many addresses to choose from.
 */
function normalise(raw: string): string {
  let address = raw.toLowerCase();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(address);
  if (bracketed) address = bracketed[1]!;
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(address)) address = address.slice(0, address.lastIndexOf(':'));
  address = address.replace(/%.*$/, '');

  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) address = mapped[1]!;
  if (isIPv4(address)) return address;
  if (isIPv6(address)) return `${expand(address).slice(0, 4).join(':')}::/64`;
  // Not an address at all. Still a usable key, kept short.
  return address.slice(0, 64);
}

/** The eight groups of an IPv6 address, with `::` written out. */
function expand(address: string): string[] {
  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.map((g) => g.replace(/^0+(?=.)/, ''));
}

/** At most `perMinute` requests per key in any sixty seconds. 0 turns the limit off. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private sweptAt = 0;

  constructor(private readonly perMinute: number) {}

  allow(key: string, nowMs: number): boolean {
    if (this.perMinute === 0) return true;
    this.sweep(nowMs);
    const recent = (this.hits.get(key) ?? []).filter((t) => nowMs - t < 60_000);
    const allowed = recent.length < this.perMinute;
    if (allowed) recent.push(nowMs);
    this.hits.set(key, recent);
    return allowed;
  }

  /** Forget callers that have been quiet for a minute, so the table does not grow forever. */
  private sweep(nowMs: number) {
    if (nowMs - this.sweptAt < 60_000) return;
    this.sweptAt = nowMs;
    for (const [key, times] of this.hits) {
      if (times.every((t) => nowMs - t >= 60_000)) this.hits.delete(key);
    }
  }

  get tracked(): number {
    return this.hits.size;
  }
}
