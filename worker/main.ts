import { Hono } from 'hono';
import { apiApp } from './routes/auth';
import { WebSocketApp } from './routes/websocket';
import { RoomDO } from './room/room-do';
import { logger } from 'hono/logger';

const customLogger = (message: string, ...rest: string[]) => {
  console.log(message, ...rest);
};

const APP = new Hono()
  .use(logger(customLogger))
  .route('/api', apiApp)
  .route('/ws', WebSocketApp);

console.log('Started webserver and websocket server');
export default APP;
export type appType = typeof APP;

// Export the Durable Object class so the Cloudflare runtime can register it
export { RoomDO };
