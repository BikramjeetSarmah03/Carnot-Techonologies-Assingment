import { Hono } from 'hono';
import { loadPings, loadVehicles } from './lib/csvLoader';
import { config } from './config';
import { TelemetryService } from './services/telemetry';
import vehiclesRouter from './routes/vehicles';

const app = new Hono();

// Start CSV data loading & worker-based processing during app bootstrap
try {
  console.log('[boot] Starting telemetry service v2 bootstrap...');
  
  const pingsPath    = config.PINGS_CSV_PATH;
  const vehiclesPath = config.VEHICLES_CSV_PATH;

  console.log(`[boot] Loading files: \n - Pings: ${pingsPath}\n - Vehicles: ${vehiclesPath}`);

  // Load CSV data in parallel
  const [rawPings, rawVehicles] = await Promise.all([
    loadPings(pingsPath),
    loadVehicles(vehiclesPath),
  ]);

  console.log(`[boot] Raw CSVs loaded. Pings: ${rawPings.length}, Vehicles: ${rawVehicles.length}`);

  // Run calculation and populate cache through the TelemetryService
  await TelemetryService.bootstrap(rawPings, rawVehicles);
  console.log('[boot] Bootstrap completed successfully.');
} catch (error) {
  console.error('[boot] Critical error during bootstrap:', error);
}

// Mount routes
app.route('/vehicles', vehiclesRouter);

// Base status endpoint
app.get('/', (c) => {
  return c.text('Telemetry Service v2 is running. Use GET /vehicles/:device_id/usage to query.');
});

export default app;
