import { createApp } from './app';
import { pool } from './db';
import { migrate } from './migrate';

const port = Number(process.env.PORT ?? 4000);

await migrate();
const server = createApp().listen(port, () => {
  console.log(`[api] listening on :${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => pool.end().then(() => process.exit(0)));
  });
}
