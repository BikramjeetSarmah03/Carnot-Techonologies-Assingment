import { describe, expect, test } from 'bun:test';
import { computeOdometerStats } from '../lib/odometer';
import { NormalisedPing } from '../types';

function createPing(tsStr: string, odo: number | null): NormalisedPing {
  return {
    device_id: 'TEST_DEV',
    ts: new Date(tsStr),
    ignition: 'ON',
    odometer_km: odo,
  };
}

describe('Odometer Calculations Tests', () => {
  test('should accumulate simple monotonic distance', () => {
    const pings = [
      createPing('2026-05-01T08:00:00Z', 1000.0),
      createPing('2026-05-01T09:00:00Z', 1010.5),
      createPing('2026-05-01T10:00:00Z', 1030.0),
    ];
    const { totalDistanceKm, activeDays } = computeOdometerStats(pings);
    expect(totalDistanceKm).toBe(30.0);
    expect(activeDays.size).toBe(1);
    expect(activeDays.has('2026-05-01')).toBe(true);
  });

  test('should handle odometer resets correctly', () => {
    // Drops from 1030 to 100, then goes to 120. Total should be (1030-1000) + (120-100) = 50.
    const pings = [
      createPing('2026-05-01T08:00:00Z', 1000.0),
      createPing('2026-05-01T09:00:00Z', 1030.0),
      createPing('2026-05-01T10:00:00Z', 100.0), // Reset
      createPing('2026-05-01T11:00:00Z', 120.0),
    ];
    const { totalDistanceKm } = computeOdometerStats(pings);
    expect(totalDistanceKm).toBe(50.0);
  });

  test('should skip negative and sentinel values', () => {
    const pings = [
      createPing('2026-05-01T08:00:00Z', 1000.0),
      createPing('2026-05-01T09:00:00Z', -1.0),       // Negative
      createPing('2026-05-01T10:00:00Z', 9999999.0),  // Sentinel
      createPing('2026-05-01T11:00:00Z', 1025.0),     // Next valid ping
    ];
    const { totalDistanceKm } = computeOdometerStats(pings);
    // 1025.0 - 1000.0 = 25.0
    expect(totalDistanceKm).toBe(25.0);
  });

  test('should filter out transient 0.0 dropouts', () => {
    const pings = [
      createPing('2026-05-01T08:00:00Z', 1000.0),
      createPing('2026-05-01T09:00:00Z', 0.0),        // Transient 0
      createPing('2026-05-01T10:00:00Z', 1025.0),
    ];
    const { totalDistanceKm } = computeOdometerStats(pings);
    // 1025.0 - 1000.0 = 25.0 (without filtering 0, this would have added 1025)
    expect(totalDistanceKm).toBe(25.0);
  });

  test('should skip readings violating speed limit (spikes)', () => {
    // Jumps 200 km in 5 minutes (implausible speed > 100 km/h)
    const pings = [
      createPing('2026-05-01T08:00:00Z', 1000.0),
      createPing('2026-05-01T08:05:00Z', 1200.0), // Spike
      createPing('2026-05-01T09:00:00Z', 1015.0), // Valid normal progression
    ];
    const { totalDistanceKm } = computeOdometerStats(pings);
    // 1200.0 is skipped, so baseline remains 1000.0. Next is 1015.0. 1015.0 - 1000.0 = 15.0.
    expect(totalDistanceKm).toBe(15.0);
  });

  test('should handle multi-day active day counts', () => {
    const pings = [
      createPing('2026-05-01T08:00:00Z', 1000.0),
      createPing('2026-05-01T12:00:00Z', 1010.0), // Day 1 active
      createPing('2026-05-02T08:00:00Z', 1010.0), // no movement
      createPing('2026-05-02T12:00:00Z', 1020.0), // Day 2 active
      createPing('2026-05-03T12:00:00Z', 1020.0), // no movement (Day 3 inactive)
    ];
    const { totalDistanceKm, activeDays } = computeOdometerStats(pings);
    expect(totalDistanceKm).toBe(20.0);
    expect(activeDays.size).toBe(2);
    expect(activeDays.has('2026-05-01')).toBe(true);
    expect(activeDays.has('2026-05-02')).toBe(true);
    expect(activeDays.has('2026-05-03')).toBe(false);
  });
});
