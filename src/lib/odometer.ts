import { NormalisedPing } from '../types';
import { config } from '../config';

/**
 * Pure function to calculate distance and track active calendar days.
 *
 * Cleansing rules applied (all thresholds come from global config):
 *  - Drops readings <= 0 (transient zero-dropouts and negative sensor errors).
 *  - Drops readings > MAX_VALID_ODO (firmware sentinel values like 9999999).
 *  - On negative delta → odometer reset; establish new baseline, don't count the drop.
 *  - On positive delta > MIN_LEG_DISTANCE_KM at speed > MAX_SPEED_KMH → physics-violating
 *    spike; skip without updating baseline.
 */
export function computeOdometerStats(
  sortedPings: NormalisedPing[]
): { totalDistanceKm: number; activeDays: Set<string> } {
  let totalDistanceKm = 0;
  const activeDays = new Set<string>();

  // Pre-filter: only pings with plausible odometer values enter the algorithm
  const validPings = sortedPings.filter(ping => {
    if (ping.odometer_km === null)           return false;
    if (ping.odometer_km <= 0)               return false; // zero-dropout or negative
    if (ping.odometer_km > config.MAX_VALID_ODO) return false; // sentinel spike
    return true;
  });

  if (validPings.length < 2) {
    return { totalDistanceKm: 0, activeDays };
  }

  let lastOdo = validPings[0].odometer_km!;
  let lastTs  = validPings[0].ts;

  for (let i = 1; i < validPings.length; i++) {
    const curr    = validPings[i];
    const currOdo = curr.odometer_km!;
    const currTs  = curr.ts;
    const delta   = currOdo - lastOdo;

    if (delta < 0) {
      // Genuine odometer reset or device replacement → update baseline only
      lastOdo = currOdo;
      lastTs  = currTs;

    } else if (delta > 0) {
      const hours = (currTs.getTime() - lastTs.getTime()) / 3_600_000;

      if (hours > 0) {
        const speed = delta / hours;
        // Physics guard: if speed violates limit AND jump is substantial, skip as spike
        if (speed > config.MAX_SPEED_KMH && delta > config.MIN_LEG_DISTANCE_KM) {
          console.warn(
            `[odometer] Physics-violating speed: ${speed.toFixed(1)} km/h ` +
            `(${delta.toFixed(1)} km in ${(hours * 60).toFixed(1)} min). Skipping ping.`
          );
          continue;
        }
      }

      totalDistanceKm += delta;
      activeDays.add(currTs.toISOString().split('T')[0]); // YYYY-MM-DD in UTC
      lastOdo = currOdo;
      lastTs  = currTs;

    } else {
      // delta === 0: vehicle stationary; advance time baseline only
      lastTs = currTs;
    }
  }

  return {
    totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
    activeDays,
  };
}
