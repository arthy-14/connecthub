import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from './config/env.js';
import { globalLimiter } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/validate.js';

import healthRouter from './routes/health.js';
import authRouter from './routes/auth.js';
import profilesRouter from './routes/profiles.js';
import postsRouter from './routes/posts.js';
import storiesRouter from './routes/stories.js';
import reelsRouter from './routes/reels.js';
import chatRouter from './routes/chat.js';
import callsRouter from './routes/calls.js';
import notificationsRouter from './routes/notifications.js';
import exploreRouter from './routes/explore.js';
import reportsRouter from './routes/reports.js';
import settingsRouter from './routes/settings.js';
import uploadRouter from './routes/upload.js';
import adminRouter from './routes/admin.js';
import demoRouter from './routes/demo.js';
import demoMediaRouter from './seed/demoMediaRouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST_DIR = path.resolve(__dirname, '../../client/dist');

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.supabase.co', 'https:'],
          mediaSrc: ["'self'", 'blob:', 'data:', 'https://*.supabase.co', 'https:'],
          connectSrc: [
            "'self'",
            'https://*.supabase.co',
            'wss://*.supabase.co',
            'ws:',
            'wss:',
          ],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors((req, callback) => {
      const origin = String(req.headers.origin || '').replace(/\/$/, '');
      const host = req.headers.host;
      const isSameOrigin = Boolean(
        origin && host && (origin === `http://${host}` || origin === `https://${host}`)
      );
      if (!origin || isSameOrigin || env.corsOrigins.includes(origin)) {
        return callback(null, { origin: true, credentials: true });
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use('/api', globalLimiter);

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/profiles', profilesRouter);
  app.use('/api/posts', postsRouter);
  app.use('/api/stories', storiesRouter);
  app.use('/api/reels', reelsRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/calls', callsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/explore', exploreRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/upload', uploadRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/demo', demoRouter);
  app.use('/demo-media', demoMediaRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve integrated built React frontend from the same origin/port
  if (fs.existsSync(CLIENT_DIST_DIR)) {
    app.use(express.static(CLIENT_DIST_DIR));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      return res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.status(200).json({
        status: 'ok',
        message: 'ConnectHub API is running. Build client first with: npm run build',
      });
    });
  }

  app.use(errorHandler);
  return app;
}
