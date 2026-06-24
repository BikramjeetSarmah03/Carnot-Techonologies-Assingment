import path from 'path';

/**
 * Global application configuration.
 * Reads environment variables with sensible defaults.
 * 12-factor compliant — every value is overridable without a code change.
 */
export const config = {
  // ── Server ──────────────────────────────────────────────────────────────
  PORT: parseInt(process.env.PORT || '3000', 10),

  // ── Data paths ───────────────────────────────────────────────────────────
  PINGS_CSV_PATH:    process.env.PINGS_CSV_PATH    || path.join(process.cwd(), 'data', 'pings.csv'),
  VEHICLES_CSV_PATH: process.env.VEHICLES_CSV_PATH || path.join(process.cwd(), 'data', 'vehicles.csv'),

  // ── Odometer cleansing rules ─────────────────────────────────────────────
  MAX_VALID_ODO:      parseFloat(process.env.MAX_VALID_ODO      || '500000'), // km cap for sentinel values
  MAX_SPEED_KMH:      parseFloat(process.env.MAX_SPEED_KMH      || '100'),    // tractor speed limit
  MIN_LEG_DISTANCE_KM: parseFloat(process.env.MIN_LEG_DISTANCE_KM || '2.0'), // spike guard minimum delta

  // ── Business rules ───────────────────────────────────────────────────────
  ACTIVE_DAYS_WINDOW_DAYS: parseInt(process.env.ACTIVE_DAYS_WINDOW_DAYS || '7', 10), // activity lookback window

  // ── Concurrency ──────────────────────────────────────────────────────────
  NUM_WORKERS: parseInt(process.env.NUM_WORKERS || '2', 10), // number of Web Workers for parallel processing
} as const;
