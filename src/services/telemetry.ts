import { RawPing, RawVehicle, VehicleUsage } from '../types';
import { parseTimestamp } from '../lib/timeParser';
import { config } from '../config';
import { populateStore, getVehicleUsage as getUsageFromStore } from '../store/usageStore';

export class TelemetryService {
  /**
   * Orchestrates loading raw pings and vehicle datasets, partitioning the workload,
   * running calculations across Web Workers, and caching the computed usage profiles.
   */
  static async bootstrap(rawPings: RawPing[], rawVehicles: RawVehicle[]): Promise<VehicleUsage[]> {
    // 1. Group raw pings by device_id
    const rawPingsMap: Record<string, RawPing[]> = {};
    for (const ping of rawPings) {
      if (!rawPingsMap[ping.device_id]) {
        rawPingsMap[ping.device_id] = [];
      }
      rawPingsMap[ping.device_id].push(ping);
    }

    // 2. Map vehicle registry by device_id
    const vehiclesMap: Record<string, RawVehicle> = {};
    for (const vehicle of rawVehicles) {
      vehiclesMap[vehicle.device_id] = vehicle;
    }

    // 3. Find global period end to determine status cutoff (7 days prior)
    let globalPeriodEnd: Date | null = null;
    for (const ping of rawPings) {
      const parsedTs = parseTimestamp(ping.ts);
      if (parsedTs) {
        if (!globalPeriodEnd || parsedTs > globalPeriodEnd) {
          globalPeriodEnd = parsedTs;
        }
      }
    }

    const periodEnd = globalPeriodEnd || new Date();
    const activeCutoffMs = periodEnd.getTime() - config.ACTIVE_DAYS_WINDOW_DAYS * 24 * 60 * 60 * 1000;

    // Combine all unique device IDs from both registers and pings
    const uniqueDeviceIds = new Set([
      ...Object.keys(rawPingsMap),
      ...Object.keys(vehiclesMap)
    ]);
    const deviceIdsArray = Array.from(uniqueDeviceIds);

    if (deviceIdsArray.length === 0) return [];

    // Spawn NUM_WORKERS parallel Web Workers (configurable via env)
    const numWorkers = config.NUM_WORKERS;
    const workerPromises: Promise<VehicleUsage[]>[] = [];

    for (let i = 0; i < numWorkers; i++) {
      const chunkDeviceIds = deviceIdsArray.filter((_, idx) => idx % numWorkers === i);
      if (chunkDeviceIds.length === 0) continue;

      const workerPingsMap: Record<string, RawPing[]> = {};
      const workerVehiclesMap: Record<string, RawVehicle> = {};

      for (const deviceId of chunkDeviceIds) {
        if (rawPingsMap[deviceId]) {
          workerPingsMap[deviceId] = rawPingsMap[deviceId];
        }
        if (vehiclesMap[deviceId]) {
          workerVehiclesMap[deviceId] = vehiclesMap[deviceId];
        }
      }

      workerPromises.push(new Promise<VehicleUsage[]>((resolve, reject) => {
        try {
          // Resolve worker URL relative to this file
          const workerURL = new URL('../worker.ts', import.meta.url).href;
          const worker = new Worker(workerURL);

          worker.onmessage = (event: MessageEvent) => {
            resolve(event.data);
            worker.terminate();
          };

          worker.onerror = (error) => {
            reject(error);
            worker.terminate();
          };

          worker.postMessage({
            deviceIds: chunkDeviceIds,
            rawPingsMap: workerPingsMap,
            vehiclesMap: workerVehiclesMap,
            activeCutoffMs
          });
        } catch (err) {
          reject(err);
        }
      }));
    }

    const resultsChunks = await Promise.all(workerPromises);
    const usages = resultsChunks.flat();

    // Save to the in-memory cache singleton
    populateStore(usages);

    return usages;
  }

  /**
   * Retrieves computed vehicle usage metrics from storage.
   */
  static getVehicleUsage(deviceId: string): VehicleUsage | undefined {
    return getUsageFromStore(deviceId);
  }
}
