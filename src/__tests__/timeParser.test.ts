import { describe, expect, test } from 'bun:test';
import { parseTimestamp } from '../lib/timeParser';

describe('Timestamp Parser Tests', () => {
  test('should parse ISO 8601 with T correctly', () => {
    const res = parseTimestamp('2026-05-20T15:23:00');
    expect(res).not.toBeNull();
    expect(res!.getUTCFullYear()).toBe(2026);
    expect(res!.getUTCMonth()).toBe(4); // May is 4
    expect(res!.getUTCDate()).toBe(20);
    expect(res!.getUTCHours()).toBe(15);
    expect(res!.getUTCMinutes()).toBe(23);
    expect(res!.getUTCSeconds()).toBe(0);
  });

  test('should parse ISO 8601 space separated correctly', () => {
    const res = parseTimestamp('2026-05-11 13:45:00');
    expect(res).not.toBeNull();
    expect(res!.getUTCFullYear()).toBe(2026);
    expect(res!.getUTCMonth()).toBe(4);
    expect(res!.getUTCDate()).toBe(11);
    expect(res!.getUTCHours()).toBe(13);
    expect(res!.getUTCMinutes()).toBe(45);
  });

  test('should parse DD/MM/YYYY HH:mm correctly', () => {
    const res = parseTimestamp('15/05/2026 14:00');
    expect(res).not.toBeNull();
    expect(res!.getUTCFullYear()).toBe(2026);
    expect(res!.getUTCMonth()).toBe(4);
    expect(res!.getUTCDate()).toBe(15);
    expect(res!.getUTCHours()).toBe(14);
    expect(res!.getUTCMinutes()).toBe(0);
  });

  test('should parse DD-Mon-YYYY HH:mm:ss correctly', () => {
    const res = parseTimestamp('15-May-2026 09:38:00');
    expect(res).not.toBeNull();
    expect(res!.getUTCFullYear()).toBe(2026);
    expect(res!.getUTCMonth()).toBe(4);
    expect(res!.getUTCDate()).toBe(15);
    expect(res!.getUTCHours()).toBe(9);
    expect(res!.getUTCMinutes()).toBe(38);
    expect(res!.getUTCSeconds()).toBe(0);
  });

  test('should return null for malformed string', () => {
    expect(parseTimestamp('invalid-date-format')).toBeNull();
    expect(parseTimestamp('')).toBeNull();
    expect(parseTimestamp(null)).toBeNull();
  });
});
