import { createApp } from './app';
import { pool } from './db';
import { migrate } from './migrate';
import { startTranscriber } from './transcription';

const port = Number(process.env.PORT ?? 4000);

// Test-only switches must never reach production.
if (process.env.NODE_ENV === 'production') {
  const unsafe = ['RATE_LIMIT_SCALE', 'MAIL_TRANSPORT', 'STORAGE_DRIVER'].filter((k) => process.env[k]);
  if (unsafe.length) throw new Error(`Refusing to start: test-only settings present (${unsafe.join(', ')})`);
}

await migrate();
await startTranscriber();
const server = createApp().listen(port, () => {
  console.log(`[api] listening on :${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => pool.end().then(() => process.exit(0)));
  });
}
