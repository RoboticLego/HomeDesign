import express, { type ErrorRequestHandler } from 'express';
import { pool } from './db';
import { assertAuthConfig } from './auth/crypto';
import { csrfGuard, loadSession } from './auth/session';
import { admin } from './routes/admin';
import { auth } from './routes/auth';
import { files } from './routes/files';
import { google } from './routes/google';
import { shopDevices } from './routes/devices';
import { edge, shopHubs } from './routes/hubs';
import { notes } from './routes/notes';
import { payments } from './routes/payments';
import { signup } from './routes/signup';
import { briefs, proposals } from './routes/briefs';
import { engine } from './routes/engine';
import { shops } from './routes/shops';
import { users } from './routes/users';
import { HttpError } from './validate';

export function createApp() {
  assertAuthConfig();
  const app = express();
  app.set('trust proxy', 1); // behind nginx: req.ip is the client, not the proxy
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', csrfGuard, loadSession);

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });

  app.use('/api/auth/google', google);
  app.use('/api/auth', auth);
  app.use('/api/files', files);
  app.use('/api', notes);
  app.use('/api/signup', signup);
  app.use('/api/admin', admin);
  app.use('/api/payments', payments);
  app.use('/api/users', users);
  app.use('/api/shops', shopHubs, shopDevices, shops);
  app.use('/api/edge', edge);
  app.use('/api/briefs', briefs);
  app.use('/api/proposals', proposals);
  app.use('/api/engine', engine);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    // Postgres: unique violation / FK violation
    if (err?.code === '23505') return void res.status(409).json({ error: 'Already exists', detail: err.detail });
    if (err?.code === '23503') return void res.status(400).json({ error: 'Referenced record not found', detail: err.detail });
    if (err?.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Malformed JSON' });
    if (err?.type === 'entity.too.large') return void res.status(413).json({ error: 'That file is too large' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(onError);
  return app;
}
