export interface RawPing {
  device_id: string;
  ts: string;
  ignition: string;
  odometer_km: string;
}

export interface RawVehicle {
  device_id: string;
  registration_no: string;
  model: string;
  region: string;
  owner_type: string;
}

export interface NormalisedPing {
  device_id: string;
  ts: Date;
  ignition: 'ON' | 'OFF';
  odometer_km: number | null;
}

export interface DataQualityReport {
  pings_total: number;
  pings_skipped_invalid_ts: number;
  pings_skipped_invalid_odo: number;
}

export interface VehicleUsage {
  device_id: string;
  registration_no: string | null;
  model: string | null;
  region: string | null;
  owner_type: string | null;
  total_distance_km: number;
  active_days: number;
  status: 'active' | 'inactive' | 'no_data';
  period_start: string | null;
  period_end: string | null;
  data_quality: DataQualityReport;
}
