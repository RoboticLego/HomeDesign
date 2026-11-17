import { createHash, randomBytes } from 'node:crypto';
import { access, chmod, constants, copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// edge-agent: runs on the shop's AI hub, next to the rest of the edge stack.
//
// First start: trades the one-time ENROLLMENT_TOKEN for a hub credential and
// keeps it in DATA_DIR/hub.json (mode 0600). After that it sends a heartbeat
// to the platform every minute. Nothing else leaves the shop.
//
// When the shop has an accepted design, the heartbeat reply carries its config
// version. If that's new, the agent downloads the bundle into EDGE_DIR (the
// hub's edge/ folder): docker-compose.yml, esphome/<node>.yaml and
// .shopdesign/design.json. It also keeps esphome/secrets.yaml, which is
// made on the hub from .env values and never sent anywhere. Applying the new
// stack (`docker compose up -d`) and flashing nodes is left to the installer.
//
// Errors the agent can't fix itself (bad token, hub removed on the platform)
// are "fatal": it says what to do in the log and in DATA_DIR/status.json, then
// waits instead of exiting, so Docker doesn't restart it in a loop.

export interface AgentConfig {
  platformUrl: string;
  enrollmentToken: string | null;
  dataDir: string;
  agentVersion: string;
  hostname: string;
  hardwareModel: string | null;
  /** The hub's edge/ folder, mounted into the container. */
  edgeDir: string;
  /** Values for esphome/secrets.yaml; they stay on the hub. */
  localSecrets: Record<string, string>;
  log: (msg: string) => void;
}

/** What the agent last wrote to EDGE_DIR (DATA_DIR/config.json). */
export interface ConfigRecord {
  version: string;
  proposalId: string;
  files: string[];
  downloadedAt: string;
}

export interface HubState {
  platformUrl: string;
  hubId: string;
  hubName: string;
  shopId: string;
  shopName: string;
  hubCredential: string;
  enrolledAt: string;
  /** SHA-256 of the token used, so a new ENROLLMENT_TOKEN triggers re-enrollment. */
  enrollmentTokenSha: string;
}

export interface AgentStatus {
  state: 'starting' | 'ok' | 'retrying' | 'fatal';
  message: string | null;
  hubId: string | null;
  shopName: string | null;
  lastHeartbeatAt: string | null;
  heartbeatIntervalSeconds: number;
  configVersion: string | null;
  configDownloadedAt: string | null;
  updatedAt: string;
}

/** Needs a person: wrong token, hub removed, bad configuration. */
export class FatalError extends Error {}

const DEFAULT_INTERVAL_SECONDS = 60;
const REQUEST_TIMEOUT_MS = 15_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function loadConfig(env: NodeJS.ProcessEnv, agentVersion: string): AgentConfig {
  const raw = env.PLATFORM_URL?.trim();
  if (!raw) throw new FatalError('PLATFORM_URL is not set. Put the platform address (e.g. https://app.shopdesign.example) in edge/.env.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FatalError(`PLATFORM_URL "${raw}" is not a valid URL.`);
  }
  // The credential travels in every request, so plain HTTP is only for
  // development against a platform on the same machine.
  if (url.protocol !== 'https:' && env.EDGE_ALLOW_HTTP !== 'true') {
    throw new FatalError(`PLATFORM_URL must use https:// (got ${url.protocol}//). Set EDGE_ALLOW_HTTP=true only for local development.`);
  }
  return {
    platformUrl: url.origin + url.pathname.replace(/\/+$/, ''),
    enrollmentToken: env.ENROLLMENT_TOKEN?.trim() || null,
    dataDir: env.DATA_DIR?.trim() || '/data',
    agentVersion,
    hostname: env.HUB_HOSTNAME?.trim() || os.hostname(),
    hardwareModel: env.HUB_HARDWARE_MODEL?.trim() || null,
    edgeDir: env.EDGE_DIR?.trim() || '/edge',
    localSecrets: Object.fromEntries(
      Object.entries(SECRET_ENV)
        .map(([key, name]) => [key, env[name]?.trim() ?? ''])
        .filter(([, v]) => v)
    ),
    log: (msg) => console.log(`${new Date().toISOString()} ${msg}`),
  };
}

// ---------------------------------------------------------------- local files

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Write via a temp file + rename, so a crash never leaves half a file. */
async function writeJson(file: string, data: unknown, mode: number) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { mode });
  await chmod(tmp, mode);
  await rename(tmp, file);
}

export const statePath = (dataDir: string) => path.join(dataDir, 'hub.json');
export const configRecordPath = (dataDir: string) => path.join(dataDir, 'config.json');
export const statusPath = (dataDir: string) => path.join(dataDir, 'status.json');

export const readState = (dataDir: string) => readJson<HubState>(statePath(dataDir));
export const readStatus = (dataDir: string) => readJson<AgentStatus>(statusPath(dataDir));
export const readConfigRecord = (dataDir: string) => readJson<ConfigRecord>(configRecordPath(dataDir));

// ---------------------------------------------------------------- platform calls

async function request(cfg: AgentConfig, method: 'GET' | 'POST', route: string, body: unknown, credential?: string) {
  let res: Response;
  try {
    res = await fetch(`${cfg.platformUrl}/api/edge/${route}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        'User-Agent': `shopdesign-edge-agent/${cfg.agentVersion}`,
        ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Can't reach ${cfg.platformUrl}: ${(err as Error).cause ?? (err as Error).message}`);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

const post = (cfg: AgentConfig, route: string, body: unknown, credential?: string) => request(cfg, 'POST', route, body, credential);

/** Returns the stored enrollment, or enrolls with ENROLLMENT_TOKEN. */
export async function ensureEnrolled(cfg: AgentConfig): Promise<HubState> {
  const state = await readState(cfg.dataDir);
  const tokenSha = cfg.enrollmentToken ? sha256(cfg.enrollmentToken) : null;

  if (state && state.platformUrl === cfg.platformUrl && (!tokenSha || tokenSha === state.enrollmentTokenSha)) {
    return state;
  }
  if (!cfg.enrollmentToken) {
    if (state) {
      throw new FatalError(
        `This hub is enrolled with ${state.platformUrl}, but PLATFORM_URL is now ${cfg.platformUrl}. ` +
          'Put the old address back, or set a new ENROLLMENT_TOKEN from the shop page.'
      );
    }
    throw new FatalError('This hub is not enrolled yet. On the platform, open your shop, add an AI hub, and put its enrollment token in edge/.env as ENROLLMENT_TOKEN.');
  }

  cfg.log(state ? 'New ENROLLMENT_TOKEN found — re-enrolling this hub.' : `Enrolling with ${cfg.platformUrl}…`);
  const { status, data } = await post(cfg, 'enroll', {
    enrollmentToken: cfg.enrollmentToken,
    agentVersion: cfg.agentVersion,
    hostname: cfg.hostname,
    ...(cfg.hardwareModel ? { hardwareModel: cfg.hardwareModel } : {}),
  });
  if (status === 201) {
    const next: HubState = {
      platformUrl: cfg.platformUrl,
      hubId: data.hubId,
      hubName: data.hubName,
      shopId: data.shopId,
      shopName: data.shopName,
      hubCredential: data.hubCredential,
      enrolledAt: new Date().toISOString(),
      enrollmentTokenSha: tokenSha!,
    };
    await writeJson(statePath(cfg.dataDir), next, 0o600);
    cfg.log(`Enrolled as "${next.hubName}" for ${next.shopName} (hub ${next.hubId}). You can now remove ENROLLMENT_TOKEN from edge/.env.`);
    return next;
  }
  if (status === 400 || status === 401) throw new FatalError(data.error ?? `Enrollment refused (${status}).`);
  throw new Error(data.error ?? `Enrollment failed with HTTP ${status}.`);
}

export interface HeartbeatReply {
  intervalSeconds: number;
  /** The shop's current config version; null until a design is accepted. */
  configVersion: string | null;
}

/** One heartbeat. Returns the interval the platform asks for and the config version. */
export async function heartbeat(cfg: AgentConfig, state: HubState, startedAt: number): Promise<HeartbeatReply> {
  const { status, data } = await post(
    cfg,
    'heartbeat',
    { agentVersion: cfg.agentVersion, hostname: cfg.hostname, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) },
    state.hubCredential
  );
  if (status === 200) {
    return { intervalSeconds: Number(data.heartbeatIntervalSeconds) || DEFAULT_INTERVAL_SECONDS, configVersion: data.config?.version ?? null };
  }
  if (status === 401) {
    throw new FatalError(
      'The platform no longer recognises this hub (it was removed or given a new enrollment token). ' +
        'Get a new enrollment token from the shop page, put it in edge/.env and restart the agent.'
    );
  }
  throw new Error(data.error ?? `Heartbeat failed with HTTP ${status}.`);
}

// ---------------------------------------------------------------- configuration delivery

// Only these paths may be written, so a bad bundle can't touch anything else.
const ALLOWED_PATH = /^(docker-compose\.yml|esphome\/[a-z0-9_]{1,64}\.yaml|\.shopdesign\/design\.json)$/;
const SECRETS_FILE = 'esphome/secrets.yaml';

/** secrets.yaml key -> .env variable. */
const SECRET_ENV: Record<string, string> = {
  iot_wifi_ssid: 'IOT_WIFI_SSID',
  iot_wifi_password: 'IOT_WIFI_PASSWORD',
  macmini_mqtt_ip: 'HUB_LAN_IP',
  thread_dataset_tlv: 'THREAD_DATASET_TLV',
};
const PLACEHOLDER = 'CHANGE-ME';

interface BundleFile {
  path: string;
  content: string;
  sha256: string;
}

async function exists(file: string) {
  return access(file).then(() => true, () => false);
}

async function readText(file: string) {
  return readFile(file, 'utf8').catch(() => null);
}

/**
 * esphome/secrets.yaml for the node configs' !secret values. Values set in
 * .env win; anything else already in the file is kept; the API key is made
 * here once. Returns the keys still needing a real value.
 */
export async function writeLocalSecrets(cfg: AgentConfig): Promise<string[]> {
  const file = path.join(cfg.edgeDir, SECRETS_FILE);
  const lines = (await readText(file))?.split('\n') ?? [
    '# Local secrets for the ESPHome node configs, kept on this hub only.',
    '# Written by the ShopDesign edge-agent from edge/.env; edit freely.',
  ];
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const values = new Map<string, string>();
  for (const l of lines) {
    const m = /^([a-z0-9_]+):\s*(.*)$/.exec(l);
    if (m) values.set(m[1], m[2].replace(/^"(.*)"$/, '$1'));
  }
  const want: Record<string, string> = {
    ...Object.fromEntries(Object.keys(SECRET_ENV).map((k) => [k, values.get(k) || PLACEHOLDER])),
    esphome_api_key: values.get('esphome_api_key') || randomBytes(32).toString('base64'),
    ...cfg.localSecrets,
  };
  let changed = !(await exists(file));
  for (const [key, value] of Object.entries(want)) {
    const line = `${key}: ${JSON.stringify(value)}`;
    const i = lines.findIndex((l) => l.startsWith(`${key}:`));
    if (i === -1) lines.push(line);
    else if (lines[i] !== line) lines[i] = line;
    else continue;
    changed = true;
  }
  if (changed) {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, lines.join('\n') + '\n', { mode: 0o600 });
    await chmod(tmp, 0o600);
    await rename(tmp, file);
  }
  return Object.entries(want).filter(([k, v]) => v === PLACEHOLDER && !(k === 'thread_dataset_tlv')).map(([k]) => k);
}

/**
 * Downloads the shop's configuration into EDGE_DIR if `latest` is newer than
 * what's there. Returns the record of what's on disk (null: nothing yet).
 */
export async function syncConfig(cfg: AgentConfig, state: HubState, latest: string | null): Promise<ConfigRecord | null> {
  const current = await readConfigRecord(cfg.dataDir);
  if (!latest || current?.version === latest) return current;

  try {
    await access(cfg.edgeDir, constants.W_OK);
  } catch {
    throw new Error(`Can't write to ${cfg.edgeDir}. Mount the hub's edge folder there (see edge/docker-compose.yml) and make it writable.`);
  }

  const { status, data } = await request(cfg, 'GET', 'config', undefined, state.hubCredential);
  if (status === 404) return current;
  if (status === 401) throw new FatalError('The platform no longer recognises this hub. Get a new enrollment token from the shop page.');
  if (status !== 200) throw new Error(data.error ?? `Config download failed with HTTP ${status}.`);

  const files = data.files as BundleFile[];
  for (const f of files) {
    if (!ALLOWED_PATH.test(f.path)) throw new Error(`Refusing config file with unexpected path "${f.path}".`);
    if (sha256(f.content) !== f.sha256) throw new Error(`Config file ${f.path} arrived damaged; will retry.`);
  }

  const managed = new Set(current?.files ?? []);
  for (const f of files) {
    const target = path.join(cfg.edgeDir, f.path);
    const before = await readText(target);
    if (before === f.content) continue;
    // Keep a copy of a file we didn't write (e.g. the starting docker-compose.yml).
    if (before !== null && !managed.has(f.path) && !(await exists(`${target}.orig`))) await copyFile(target, `${target}.orig`);
    await mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, f.content, { mode: 0o644 });
    await rename(tmp, target);
  }
  // Node configs dropped from the design.
  const next = new Set(files.map((f) => f.path));
  for (const old of managed) {
    if (!next.has(old) && ALLOWED_PATH.test(old) && old.startsWith('esphome/')) await unlink(path.join(cfg.edgeDir, old)).catch(() => {});
  }

  const missing = await writeLocalSecrets(cfg);

  const ack = await post(cfg, 'config/downloaded', { version: data.version }, state.hubCredential);
  if (ack.status !== 200) throw new Error(ack.data.error ?? `Config confirmation failed with HTTP ${ack.status}.`);

  const record: ConfigRecord = { version: data.version, proposalId: data.proposalId, files: [...next], downloadedAt: new Date().toISOString() };
  await writeJson(configRecordPath(cfg.dataDir), record, 0o600);
  const nodes = files.filter((f) => f.path.startsWith('esphome/')).length;
  cfg.log(
    `Downloaded the shop's configuration (version ${data.version}): hub stack and ${nodes} ESPHome node config${nodes === 1 ? '' : 's'}. ` +
      'Run `docker compose up -d` in the edge folder to apply it.'
  );
  if (missing.length) cfg.log(`Before flashing nodes, set ${missing.join(', ')} in esphome/secrets.yaml (or the matching values in .env).`);
  return record;
}

// ---------------------------------------------------------------- main loop

export interface RunOptions {
  signal?: AbortSignal;
  /** First retry delay after a network error; doubles up to maxRetryMs. */
  retryBaseMs?: number;
  maxRetryMs?: number;
  /** Override the heartbeat interval (tests). */
  intervalMs?: number;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
  });

export async function run(cfg: AgentConfig, opts: RunOptions = {}): Promise<void> {
  const { signal, retryBaseMs = 5_000, maxRetryMs = 5 * 60_000 } = opts;
  const startedAt = Date.now();
  let status: AgentStatus = {
    state: 'starting', message: null, hubId: null, shopName: null, lastHeartbeatAt: null,
    heartbeatIntervalSeconds: DEFAULT_INTERVAL_SECONDS, configVersion: null, configDownloadedAt: null,
    updatedAt: new Date().toISOString(),
  };
  const report = async (patch: Partial<AgentStatus>) => {
    status = { ...status, ...patch, updatedAt: new Date().toISOString() };
    await writeJson(statusPath(cfg.dataDir), status, 0o644).catch((e) => cfg.log(`Could not write status file: ${e.message}`));
  };
  await report({});

  let state: HubState | null = null;
  let retryMs = retryBaseMs;
  while (!signal?.aborted) {
    try {
      state ??= await ensureEnrolled(cfg);
      const beat = await heartbeat(cfg, state, startedAt);
      const interval = beat.intervalSeconds;
      if (status.state !== 'ok') cfg.log(`Connected to ${cfg.platformUrl} — reporting in every ${interval}s.`);
      await report({ hubId: state.hubId, shopName: state.shopName, lastHeartbeatAt: new Date().toISOString(), heartbeatIntervalSeconds: interval });
      // A config problem mustn't stop the heartbeat: report it and try again next time.
      let config: ConfigRecord | null = null;
      let configError: string | null = null;
      try {
        config = await syncConfig(cfg, state, beat.configVersion);
      } catch (err) {
        if (err instanceof FatalError) throw err;
        config = await readConfigRecord(cfg.dataDir).catch(() => null);
        configError = (err as Error).message;
        if (configError !== status.message) cfg.log(`Configuration not updated: ${configError}`);
      }
      await report({ state: 'ok', message: configError, configVersion: config?.version ?? null, configDownloadedAt: config?.downloadedAt ?? null });
      retryMs = retryBaseMs;
      await sleep(opts.intervalMs ?? interval * 1000, signal);
    } catch (err) {
      const message = (err as Error).message;
      if (err instanceof FatalError) {
        cfg.log(`ERROR: ${message}`);
        await report({ state: 'fatal', message });
        // A fix needs a config change and a restart, so wait for shutdown.
        while (!signal?.aborted) await sleep(2 ** 31 - 1, signal);
        break;
      }
      cfg.log(`${message} Retrying in ${Math.round(retryMs / 1000)}s.`);
      await report({ state: 'retrying', message });
      await sleep(retryMs, signal);
      retryMs = Math.min(retryMs * 2, maxRetryMs);
    }
  }
}

/** For the container HEALTHCHECK: healthy if a heartbeat succeeded recently. */
export async function checkHealth(dataDir: string, now = Date.now()): Promise<{ healthy: boolean; reason: string }> {
  const s = await readStatus(dataDir).catch(() => null);
  if (!s) return { healthy: false, reason: 'agent has not started' };
  if (!s.lastHeartbeatAt) return { healthy: false, reason: s.message ?? s.state };
  const ageS = (now - Date.parse(s.lastHeartbeatAt)) / 1000;
  if (ageS > s.heartbeatIntervalSeconds * 3) return { healthy: false, reason: `last heartbeat ${Math.round(ageS)}s ago${s.message ? `: ${s.message}` : ''}` };
  return { healthy: true, reason: `last heartbeat ${Math.round(ageS)}s ago` };
}
