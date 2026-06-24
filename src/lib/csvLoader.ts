import { RawPing, RawVehicle } from '../types';

/**
 * Loads vehicles.csv and parses it.
 * Note: Keeps the first occurrence of a device_id and logs a warning for duplicates.
 */
export async function loadVehicles(filePath: string): Promise<RawVehicle[]> {
  const file = Bun.file(filePath);
  const text = await file.text();
  const lines = text.split(/\r?\n/);
  
  if (lines.length <= 1) return [];

  const headers = lines[0].split(',').map(h => h.trim());
  const deviceIdIndex = headers.indexOf('device_id');
  const regIndex = headers.indexOf('registration_no');
  const modelIndex = headers.indexOf('model');
  const regionIndex = headers.indexOf('region');
  const ownerTypeIndex = headers.indexOf('owner_type');

  if (deviceIdIndex === -1) {
    throw new Error(`CSV is missing device_id column: ${filePath}`);
  }

  const seenDevices = new Set<string>();
  const vehicles: RawVehicle[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const cols = line.split(',').map(c => c.trim());
    if (cols.length < headers.length) {
      console.warn(`[csvLoader] Skipping malformed vehicle line ${i + 1}`);
      continue;
    }

    const deviceId = cols[deviceIdIndex];
    if (!deviceId) continue;

    if (seenDevices.has(deviceId)) {
      console.warn(`[csvLoader] Warning: Duplicate registration for device_id: ${deviceId}. Keeping first.`);
      continue;
    }

    seenDevices.add(deviceId);
    vehicles.push({
      device_id: deviceId,
      registration_no: cols[regIndex] || '',
      model: cols[modelIndex] || '',
      region: cols[regionIndex] || '',
      owner_type: cols[ownerTypeIndex] || '',
    });
  }

  return vehicles;
}

/**
 * Loads pings.csv and parses it.
 */
export async function loadPings(filePath: string): Promise<RawPing[]> {
  const file = Bun.file(filePath);
  const text = await file.text();
  const lines = text.split(/\r?\n/);

  if (lines.length <= 1) return [];

  const headers = lines[0].split(',').map(h => h.trim());
  const deviceIdIndex = headers.indexOf('device_id');
  const tsIndex = headers.indexOf('ts');
  const ignitionIndex = headers.indexOf('ignition');
  const odoIndex = headers.indexOf('odometer_km');

  if (deviceIdIndex === -1 || tsIndex === -1 || ignitionIndex === -1 || odoIndex === -1) {
    throw new Error(`pings CSV is missing required columns.`);
  }

  const pings: RawPing[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const cols = line.split(',').map(c => c.trim());
    if (cols.length < headers.length) {
      continue;
    }

    const deviceId = cols[deviceIdIndex];
    if (!deviceId) continue;

    pings.push({
      device_id: deviceId,
      ts: cols[tsIndex],
      ignition: cols[ignitionIndex],
      odometer_km: cols[odoIndex],
    });
  }

  return pings;
}
