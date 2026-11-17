import { checkHealth, FatalError, loadConfig, run } from './agent';

// Set by the esbuild bundle; `tsx src/main.ts` falls back to "dev".
declare const AGENT_VERSION: string | undefined;
const VERSION = typeof AGENT_VERSION === 'string' ? AGENT_VERSION : 'dev';

async function main() {
  if (process.argv[2] === 'health') {
    const { healthy, reason } = await checkHealth(process.env.DATA_DIR?.trim() || '/data');
    console.log(`${healthy ? 'healthy' : 'unhealthy'}: ${reason}`);
    process.exit(healthy ? 0 : 1);
  }

  let cfg;
  try {
    cfg = loadConfig(process.env, VERSION);
  } catch (err) {
    if (!(err instanceof FatalError)) throw err;
    // Configuration errors: say so and wait, rather than restart-looping.
    console.error(`ERROR: ${err.message}`);
    const keepAlive = setInterval(() => {}, 2 ** 30); // signal listeners alone don't keep Node running
    await new Promise<void>((r) => process.once('SIGTERM', r).once('SIGINT', r));
    clearInterval(keepAlive);
    return;
  }

  console.log(`shopdesign edge-agent ${VERSION} starting (data in ${cfg.dataDir})`);
  const stop = new AbortController();
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => stop.abort());
  await run(cfg, { signal: stop.signal });
  console.log('edge-agent stopped');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
