import { describe, expect, it } from 'vitest';
import { formatAmount, formatDuration, isAddress, parseAmount, shortAddress } from '../src/lib/format';

describe('amounts', () => {
  it('formats with the separators of each language', () => {
    expect(formatAmount(12_505_000_000n, 7, 'es')).toBe('1.250,5');
    expect(formatAmount(12_505_000_000n, 7, 'en')).toBe('1,250.5');
    expect(formatAmount(0n, 7, 'es')).toBe('0');
    expect(formatAmount(1n, 7, 'es')).toBe('0');
    expect(formatAmount(1n, 7, 'es', 7)).toBe('0,0000001');
  });

  it('reads what people type, the Chilean way and the English way', () => {
    expect(parseAmount('85', 7)).toBe(850_000_000n);
    expect(parseAmount('1.250', 7)).toBe(12_500_000_000n);
    expect(parseAmount('1.250,50', 7)).toBe(12_505_000_000n);
    expect(parseAmount('1,250.50', 7)).toBe(12_505_000_000n);
    expect(parseAmount('0,5', 7)).toBe(5_000_000n);
    expect(parseAmount('12.5', 7)).toBe(125_000_000n);
  });

  it('rejects what is not an amount', () => {
    for (const bad of ['', 'abc', '-5', '1e9', '1.2.3,4,5', '0,12345678']) expect(parseAmount(bad, 7)).toBeNull();
  });
});

describe('durations', () => {
  it('uses at most two units', () => {
    expect(formatDuration(45, 'es')).toBe('45 s');
    expect(formatDuration(65, 'es')).toBe('1 min 5 s');
    expect(formatDuration(3 * 86_400, 'es')).toBe('3 días');
    expect(formatDuration(86_400 + 3 * 3600, 'en')).toBe('1 day 3 h');
    expect(formatDuration(-10, 'es')).toBe('0 s');
  });
});

describe('addresses', () => {
  it('accepts account and contract addresses, and nothing else', () => {
    expect(isAddress('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF')).toBe(true);
    expect(isAddress('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC')).toBe(true);
    expect(isAddress('GAAAA')).toBe(false);
    expect(isAddress('hola')).toBe(false);
  });
  it('shortens for display', () => {
    expect(shortAddress('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC')).toBe('CDLZ…CYSC');
  });
});
