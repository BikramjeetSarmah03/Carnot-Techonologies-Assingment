import { VehicleUsage } from '../types';

const store = new Map<string, VehicleUsage>();

export function populateStore(usages: VehicleUsage[]): void {
  store.clear();
  for (const usage of usages) {
    store.set(usage.device_id, usage);
  }
  console.log(`[usageStore] Cached ${store.size} vehicle profiles.`);
}

export function getVehicleUsage(deviceId: string): VehicleUsage | undefined {
  return store.get(deviceId);
}

export function getAllVehicleUsages(): VehicleUsage[] {
  return Array.from(store.values());
}
