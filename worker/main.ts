import { Hono } from 'hono';
import { apiApp } from './routes/auth';
import { WebSocketApp } from './routes/websocket';
import { RoomDO } from './room/room-do';

const APP = new Hono()
  .route('/api', apiApp)
  .route('/ws', WebSocketApp);

export default APP;
export type appType = typeof APP;

// Export the Durable Object class so the Cloudflare runtime can register it
export { RoomDO };
