import { describe, expect, it } from 'vitest';
import { RateLimiter, clientAddress } from '../src/clients.ts';

describe('who is calling', () => {
  it('is the socket when no proxy is trusted, whatever the header says', () => {
    expect(clientAddress('198.51.100.4', '203.0.113.7', 0)).toBe('198.51.100.4');
    expect(clientAddress(undefined, undefined, 0)).toBe('unknown');
  });

  it('is the entry the last trusted proxy added', () => {
    expect(clientAddress('10.0.0.1', '203.0.113.7', 1)).toBe('203.0.113.7');
    // The caller wrote the first entry itself; the proxy added the second.
    expect(clientAddress('10.0.0.1', '1.1.1.1, 203.0.113.7', 1)).toBe('203.0.113.7');
    // Two proxies: a load balancer added the caller, a second proxy added the load balancer.
    expect(clientAddress('10.0.0.1', '1.1.1.1, 203.0.113.7, 10.0.0.2', 2)).toBe('203.0.113.7');
  });

  it('falls back to what there is when the header is missing or shorter than expected', () => {
    expect(clientAddress('10.0.0.1', undefined, 1)).toBe('10.0.0.1');
    expect(clientAddress('10.0.0.1', '', 1)).toBe('10.0.0.1');
    expect(clientAddress('10.0.0.1', '203.0.113.7', 3)).toBe('203.0.113.7');
  });

  it('writes one caller one way', () => {
    expect(clientAddress('::ffff:192.0.2.9', undefined, 0)).toBe('192.0.2.9');
    expect(clientAddress('10.0.0.1', '192.0.2.9:51234', 1)).toBe('192.0.2.9');
    expect(clientAddress('10.0.0.1', '[2001:db8:1:2::5]:443', 1)).toBe('2001:db8:1:2::/64');
  });

  it('counts a whole IPv6 /64 as one caller', () => {
    const a = clientAddress('2001:db8:aa:bb:1:2:3:4', undefined, 0);
    expect(a).toBe('2001:db8:aa:bb::/64');
    expect(clientAddress('2001:0db8:00aa:00bb:ffff::1', undefined, 0)).toBe(a);
    expect(clientAddress('2001:db8:aa:bc::1', undefined, 0)).not.toBe(a);
    expect(clientAddress('::1', undefined, 0)).toBe('0:0:0:0::/64');
  });

  it('never lets a long header value become a long key', () => {
    expect(clientAddress('10.0.0.1', 'x'.repeat(5000), 1)).toHaveLength(64);
  });
});

describe('the rate limit', () => {
  it('allows a number of requests per minute and per caller', () => {
    const limiter = new RateLimiter(2);
    expect([limiter.allow('a', 0), limiter.allow('a', 1), limiter.allow('a', 2)]).toEqual([true, true, false]);
    expect(limiter.allow('b', 3)).toBe(true);
    expect(limiter.allow('a', 60_001)).toBe(true);
  });

  it('forgets callers that went quiet', () => {
    const limiter = new RateLimiter(5);
    for (let i = 0; i < 100; i++) limiter.allow(`caller-${i}`, 1000);
    expect(limiter.tracked).toBe(100);
    limiter.allow('someone', 200_000);
    expect(limiter.tracked).toBe(1);
  });

  it('is off at zero', () => {
    const limiter = new RateLimiter(0);
    expect(Array.from({ length: 50 }, () => limiter.allow('a', 0)).every(Boolean)).toBe(true);
    expect(limiter.tracked).toBe(0);
  });
});
