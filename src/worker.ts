declare var self: Worker;

import { computeOdometerStats } from './lib/odometer';
import { parseTimestamp } from './lib/timeParser';
import { config } from './config';
import { RawPing, RawVehicle, VehicleUsage, NormalisedPing } from './types';

self.onmessage = (event: MessageEvent) => {
  const { deviceIds, rawPingsMap, vehiclesMap, activeCutoffMs } = event.data;

  const results: VehicleUsage[] = [];

  for (const deviceId of deviceIds) {
    const rawPings: RawPing[] = rawPingsMap[deviceId] || [];
    const vehicle: RawVehicle | undefined = vehiclesMap[deviceId];

    const quality = {
      pings_total: rawPings.length,
      pings_skipped_invalid_ts: 0,
      pings_skipped_invalid_odo: 0,
    };

    if (rawPings.length === 0) {
      results.push({
        device_id: deviceId,
        registration_no: vehicle?.registration_no || null,
        model: vehicle?.model || null,
        region: vehicle?.region || null,
        owner_type: vehicle?.owner_type || null,
        total_distance_km: 0,
        active_days: 0,
        status: 'no_data',
        period_start: null,
        period_end: null,
        data_quality: quality,
      });
      continue;
    }

    // 1. Parse and deduplicate identical timestamps
    const tsMap = new Map<number, RawPing>();

    for (const ping of rawPings) {
      const parsedTs = parseTimestamp(ping.ts);
      if (!parsedTs) {
        quality.pings_skipped_invalid_ts++;
        continue;
      }

      const tsMs = parsedTs.getTime();
      const existing = tsMap.get(tsMs);

      if (existing) {
        const odoVal = parseFloat(ping.odometer_km);
        const existingOdoVal = parseFloat(existing.odometer_km);
        const isCurrentValid = !isNaN(odoVal) && odoVal > 0 && odoVal <= config.MAX_VALID_ODO;
        const isExistingValid = !isNaN(existingOdoVal) && existingOdoVal > 0 && existingOdoVal <= config.MAX_VALID_ODO;

        if (isCurrentValid && !isExistingValid) {
          tsMap.set(tsMs, ping);
        }
      } else {
        tsMap.set(tsMs, ping);
      }
    }

    // 2. Normalize odometer readings and build valid lists
    const normalisedList: NormalisedPing[] = [];

    for (const [tsMs, ping] of tsMap.entries()) {
      const parsedTs = new Date(tsMs);
      const odoStr = ping.odometer_km.trim();
      let odoKm: number | null = null;

      if (odoStr === '') {
        quality.pings_skipped_invalid_odo++;
      } else {
        const val = parseFloat(odoStr);
        if (isNaN(val) || val < 0 || val === 0 || val > config.MAX_VALID_ODO) {
          quality.pings_skipped_invalid_odo++;
        } else {
          odoKm = val;
        }
      }

      normalisedList.push({
        device_id: deviceId,
        ts: parsedTs,
        ignition: ping.ignition.toUpperCase() === 'ON' ? 'ON' : 'OFF',
        odometer_km: odoKm,
      });
    }

    if (normalisedList.length === 0) {
      results.push({
        device_id: deviceId,
        registration_no: vehicle?.registration_no || null,
        model: vehicle?.model || null,
        region: vehicle?.region || null,
        owner_type: vehicle?.owner_type || null,
        total_distance_km: 0,
        active_days: 0,
        status: 'inactive',
        period_start: null,
        period_end: null,
        data_quality: quality,
      });
      continue;
    }

    // Sort device pings chronologically
    normalisedList.sort((a, b) => a.ts.getTime() - b.ts.getTime());

    // 3. Calculate distance and active days using pure odometer logic
    const { totalDistanceKm, activeDays } = computeOdometerStats(normalisedList);

    // Determine if vehicle was active in the last 7 days of the period
    let isActive = false;
    for (const dayStr of activeDays) {
      const dayDate = new Date(`${dayStr}T00:00:00Z`);
      if (dayDate.getTime() >= activeCutoffMs) {
        isActive = true;
        break;
      }
    }

    const firstPingTs = normalisedList[0].ts.toISOString().split('T')[0];
    const lastPingTs = normalisedList[normalisedList.length - 1].ts.toISOString().split('T')[0];

    results.push({
      device_id: deviceId,
      registration_no: vehicle?.registration_no || null,
      model: vehicle?.model || null,
      region: vehicle?.region || null,
      owner_type: vehicle?.owner_type || null,
      total_distance_km: totalDistanceKm,
      active_days: activeDays.size,
      status: isActive ? 'active' : 'inactive',
      period_start: firstPingTs,
      period_end: lastPingTs,
      data_quality: quality,
    });
  }

  self.postMessage(results);
};
