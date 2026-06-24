/**
 * Telemetry v2 — Benchmark Suite
 *
 * Run with:  bun run benchmark
 *
 * Three progressive tests:
 *  1. Direct O(1) Map store lookup  — raw memory throughput ceiling
 *  2. Programmatic Hono app.request — measures full routing + JSON overhead (no TCP)
 *  3. Live TCP loopback             — real HTTP with concurrency gating
 *
 * Completely independent from normal server startup — bootstraps its own
 * in-memory store by importing src/index.ts (which runs the boot sequence).
 */

import app from '../src/index';
import { getVehicleUsage } from '../src/store/usageStore';

const SAMPLE_DEVICE  = 'D2021';
const LAKH_1         = 100_000;
const LAKH_10        = 1_000_000;
const CRORE_1        = 10_000_000;
const CRORE_5        = 50_000_000;
const CRORE_10       = 100_000_000;
const HTTP_REQUESTS  = 20_000;
const CONCURRENCY    = 100;

// ── helpers ──────────────────────────────────────────────────────────────────

function bench(label: string, iterations: number, fn: () => void): void {
  const start    = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const duration = performance.now() - start;
  const opsPerSec = Math.round(iterations / (duration / 1000)).toLocaleString();
  console.log(`  ${label}: ${duration.toFixed(2)} ms  (${opsPerSec} ops/sec)`);
}

async function httpLoadTest(url: string, total: number, concurrency: number): Promise<Record<number, number>> {
  const statusCounts: Record<number, number> = {};
  let active = 0, completed = 0;

  await new Promise<void>((resolve) => {
    function fire() {
      if (completed >= total) { if (active === 0) resolve(); return; }
      while (active < concurrency && completed + active < total) {
        active++;
        fetch(url)
          .then(async (res) => {
            statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
            await res.body?.cancel(); // release socket immediately
          })
          .catch(() => { statusCounts[0] = (statusCounts[0] || 0) + 1; })
          .finally(() => { active--; completed++; fire(); });
      }
    }
    fire();
  });

  return statusCounts;
}

// ── main ─────────────────────────────────────────────────────────────────────

async function runBenchmarks() {
  console.log('\n==================================================');
  console.log('       Carnot Telematics v2 — Benchmark Suite    ');
  console.log('==================================================');
  console.log(`Targeting device: ${SAMPLE_DEVICE}\n`);

  // Sanity check — store must be populated by the import above
  const sampleData = getVehicleUsage(SAMPLE_DEVICE);
  if (!sampleData) {
    console.error('Error: store is empty. Ensure CSV files are present in telemetry-v2/data/');
    process.exit(1);
  }

  // ── 1. Direct Store Lookup ─────────────────────────────────────────────────
  console.log('─── 1. Direct Store Lookup (O(1) Map.get) ───');
  bench('  1 Lakh  (100k) iterations', LAKH_1,   () => getVehicleUsage(SAMPLE_DEVICE));
  bench(' 10 Lakh   (1M)  iterations', LAKH_10,  () => getVehicleUsage(SAMPLE_DEVICE));
  bench('  1 Crore (10M)  iterations', CRORE_1,  () => getVehicleUsage(SAMPLE_DEVICE));
  bench('  5 Crore (50M)  iterations', CRORE_5,  () => getVehicleUsage(SAMPLE_DEVICE));
  bench(' 10 Crore (100M) iterations', CRORE_10, () => getVehicleUsage(SAMPLE_DEVICE));
  console.log();

  // ── 2. Programmatic Hono Request ──────────────────────────────────────────
  console.log('─── 2. Programmatic Hono app.request() (no TCP) ───');
  console.log('    Measures: routing, parameter parsing, JSON serialisation');
  const start2 = performance.now();
  for (let i = 0; i < LAKH_1; i++) {
    await app.request(`/vehicles/${SAMPLE_DEVICE}/usage`);
  }
  const dur2 = performance.now() - start2;
  console.log(`  1 Lakh (100k) requests: ${dur2.toFixed(2)} ms  (${Math.round(LAKH_1 / (dur2 / 1000)).toLocaleString()} req/sec)`);
  console.log();

  // ── 3. Live TCP Loopback ──────────────────────────────────────────────────
  console.log('─── 3. TCP Loopback Server (real HTTP) ───');
  const server = Bun.serve({ port: 0, fetch: app.fetch });
  const url    = `http://localhost:${server.port}/vehicles/${SAMPLE_DEVICE}/usage`;
  console.log(`  Server: ${url}`);
  console.log(`  Firing ${HTTP_REQUESTS.toLocaleString()} requests  |  concurrency = ${CONCURRENCY}`);

  const start3  = performance.now();
  const results = await httpLoadTest(url, HTTP_REQUESTS, CONCURRENCY);
  const dur3    = performance.now() - start3;

  console.log(`  Result: ${dur3.toFixed(2)} ms  (${Math.round(HTTP_REQUESTS / (dur3 / 1000)).toLocaleString()} req/sec)`);
  console.log('  Status distribution:');
  for (const [status, count] of Object.entries(results)) {
    const label = status === '200' ? 'OK' : status === '0' ? 'network error' : 'other';
    console.log(`    HTTP ${status} (${label}): ${count.toLocaleString()}`);
  }

  server.stop();

  console.log('\n==================================================');
  console.log('All tests complete. Test servers closed.');
  console.log('==================================================\n');
}

runBenchmarks();
