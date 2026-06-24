import { Context } from 'hono';
import { TelemetryService } from '../services/telemetry';

export class VehiclesController {
  /**
   * GET /vehicles/:device_id/usage
   * Handlers HTTP request parameter validation and maps to TelemetryService.
   */
  static getUsage(c: Context) {
    const deviceId = c.req.param('device_id');
    
    if (!deviceId || deviceId.trim() === '') {
      return c.json({ error: 'Device ID parameter is required' }, 400);
    }

    const usage = TelemetryService.getVehicleUsage(deviceId);
    
    if (!usage) {
      return c.json({
        error: 'Not Found',
        message: `No usage data found for device: ${deviceId}`
      }, 404);
    }

    return c.json(usage);
  }
}
