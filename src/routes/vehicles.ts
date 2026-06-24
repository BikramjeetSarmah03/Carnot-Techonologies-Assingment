import { Hono } from 'hono';
import { VehiclesController } from '../controllers/vehicles';

const vehiclesRouter = new Hono();

// GET /vehicles/:device_id/usage
vehiclesRouter.get('/:device_id/usage', VehiclesController.getUsage);

export default vehiclesRouter;
