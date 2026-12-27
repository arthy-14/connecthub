import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './app.js';
import { env, isSupabaseConfigured } from './config/env.js';
import { attachSignalingServer } from './services/signaling.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientIndexHtml = path.resolve(__dirname, '../../client/dist/index.html');

const app = createApp();
const server = http.createServer(app);
attachSignalingServer(server);

server.listen(env.port, () => {
  console.log(`ConnectHub integrated server running at http://localhost:${env.port}`);
  if (!fs.existsSync(clientIndexHtml)) {
    console.warn('Frontend build not found at client/dist. Run "npm run build" in connecthub/ to serve the UI.');
  }
  if (!isSupabaseConfigured()) {
    console.warn('Supabase credentials not configured yet in connecthub/.env');
  }
});
