import { describe, expect, test } from 'bun:test';
import { TelemetryService } from '../services/telemetry';
import { RawPing, RawVehicle } from '../types';

describe('Usage Computer Integration Tests', () => {
  test('should compute correct usage stats and statuses', async () => {
    // We set up a 10-day period from 2026-05-01 to 2026-05-11
    // Cutoff for "active" is 2026-05-04 (11 minus 7 days)
    const rawPings: RawPing[] = [
      // Vehicle 1: Active (moved on May 10, which is >= May 4)
      { device_id: 'V1', ts: '01/05/2026 08:00', ignition: 'ON', odometer_km: '1000.0' },
      { device_id: 'V1', ts: '10/05/2026 08:00', ignition: 'ON', odometer_km: '1050.0' },

      // Vehicle 2: Inactive (moved on May 2, but has no movement after May 4)
      { device_id: 'V2', ts: '01/05/2026 08:00', ignition: 'ON', odometer_km: '2000.0' },
      { device_id: 'V2', ts: '02/05/2026 08:00', ignition: 'ON', odometer_km: '2020.0' },
      { device_id: 'V2', ts: '11/05/2026 08:00', ignition: 'OFF', odometer_km: '2020.0' }, // no movement here

      // Orphan Vehicle: V_ORPHAN (has pings but not in vehicles list)
      { device_id: 'V_ORPHAN', ts: '05/05/2026 08:00', ignition: 'ON', odometer_km: '500.0' },
      { device_id: 'V_ORPHAN', ts: '06/05/2026 08:00', ignition: 'ON', odometer_km: '510.0' },
    ];

    const rawVehicles: RawVehicle[] = [
      { device_id: 'V1', registration_no: 'REG-1', model: 'Model A', region: 'Region X', owner_type: 'fleet' },
      { device_id: 'V2', registration_no: 'REG-2', model: 'Model B', region: 'Region Y', owner_type: 'individual' },
      // Vehicle 3: No data (in vehicle list but no pings)
      { device_id: 'V3', registration_no: 'REG-3', model: 'Model C', region: 'Region Z', owner_type: 'dealer' },
    ];

    const results = await TelemetryService.bootstrap(rawPings, rawVehicles);

    expect(results.length).toBe(4); // V1, V2, V3, and V_ORPHAN

    const v1 = results.find(r => r.device_id === 'V1')!;
    expect(v1).toBeDefined();
    expect(v1.registration_no).toBe('REG-1');
    expect(v1.total_distance_km).toBe(50.0);
    expect(v1.active_days).toBe(1);
    expect(v1.status).toBe('active');

    const v2 = results.find(r => r.device_id === 'V2')!;
    expect(v2).toBeDefined();
    expect(v2.registration_no).toBe('REG-2');
    expect(v2.total_distance_km).toBe(20.0);
    expect(v2.active_days).toBe(1);
    expect(v2.status).toBe('inactive');

    const v3 = results.find(r => r.device_id === 'V3')!;
    expect(v3).toBeDefined();
    expect(v3.registration_no).toBe('REG-3');
    expect(v3.total_distance_km).toBe(0);
    expect(v3.active_days).toBe(0);
    expect(v3.status).toBe('no_data');

    const vOrphan = results.find(r => r.device_id === 'V_ORPHAN')!;
    expect(vOrphan).toBeDefined();
    expect(vOrphan.registration_no).toBeNull();
    expect(vOrphan.total_distance_km).toBe(10.0);
    expect(vOrphan.active_days).toBe(1);
    expect(vOrphan.status).toBe('active');
  });

  test('should handle duplicate timestamps correctly, picking the one with valid odometer', async () => {
    const rawPings: RawPing[] = [
      // Duplicate timestamp, one has -1.0, one has 100.5
      { device_id: 'V1', ts: '01/05/2026 08:00', ignition: 'ON', odometer_km: '-1.0' },
      { device_id: 'V1', ts: '01/05/2026 08:00', ignition: 'ON', odometer_km: '100.5' },
      { device_id: 'V1', ts: '01/05/2026 09:00', ignition: 'ON', odometer_km: '110.5' },
    ];
    
    const rawVehicles: RawVehicle[] = [
      { device_id: 'V1', registration_no: 'REG-1', model: 'Model A', region: 'Region X', owner_type: 'fleet' }
    ];

    const results = await TelemetryService.bootstrap(rawPings, rawVehicles);
    const v1 = results.find(r => r.device_id === 'V1')!;
    expect(v1.total_distance_km).toBe(10.0);
    expect(v1.data_quality.pings_skipped_invalid_ts).toBe(0);
  });
});
