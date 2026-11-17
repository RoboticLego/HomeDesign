import express, { type ErrorRequestHandler } from 'express';
import { pool } from './db';
import { briefs, proposals } from './routes/briefs';
import { engine } from './routes/engine';
import { shops } from './routes/shops';
import { users } from './routes/users';
import { HttpError } from './validate';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });

  app.use('/api/users', users);
  app.use('/api/shops', shops);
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
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(onError);
  return app;
}
