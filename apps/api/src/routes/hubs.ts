import { Router, type Request } from 'express';
import { z } from 'zod';
import { pool, query } from '../db';
import { requireShopOwner } from '../auth/access';
import { shopEdgeBundle } from '../edgeBundle';
import { applyDeviceReport, DeviceReport } from './devices';
import { randomToken, sha256 } from '../auth/crypto';
import { rateLimit } from '../auth/rateLimit';
import { HttpError, idParam, parse } from '../validate';

// The shop's AI hub (e.g. a Mac mini running the edge stack) signs up to the
// platform with a one-time enrollment token:
//
//  1. The retailer adds a hub on their shop page and gets a token (shown once,
//     valid for 24 hours).
//  2. They put it in the hub's edge/.env and start the edge-agent container.
//  3. The agent calls POST /api/edge/enroll, which uses up the token and
//     returns a long-lived hub credential. The agent keeps it on the hub.
//  4. The agent sends POST /api/edge/heartbeat with that credential. The reply
//     carries the version of the shop's configuration (from its accepted
//     design); when it changes, the agent downloads GET /api/edge/config and
//     confirms with POST /api/edge/config/downloaded.
//
// Only SHA-256 hashes of the token and the credential are stored.

export const ENROLLMENT_TTL_HOURS = 24;
export const HEARTBEAT_INTERVAL_SECONDS = 60;
/** A hub is "online" if it has been heard from within three heartbeats. */
const ONLINE_WINDOW_SECONDS = HEARTBEAT_INTERVAL_SECONDS * 3;

// Prefixes make leaked secrets easy to recognise (and to grep logs for).
const ENROLLMENT_PREFIX = 'sdhe_';
const CREDENTIAL_PREFIX = 'sdhk_';

type HubState = 'awaiting_enrollment' | 'enrollment_expired' | 'online' | 'offline' | 'revoked';

const HUB_COLUMNS = `h.id, h.shop_id, h.name, h.hardware_model, h.hostname, h.agent_version,
  h.created_at, h.enrolled_at, h.enrollment_expires_at, h.last_seen_at, h.revoked_at,
  h.config_version, h.config_downloaded_at, h.health, h.health_reported_at, h.config_drift, h.credential_rotated_at,
  CASE
    WHEN h.revoked_at IS NOT NULL THEN 'revoked'
    WHEN h.credential_hash IS NULL AND h.enrollment_expires_at > now() THEN 'awaiting_enrollment'
    WHEN h.credential_hash IS NULL THEN 'enrollment_expired'
    WHEN h.last_seen_at > now() - make_interval(secs => ${ONLINE_WINDOW_SECONDS}) THEN 'online'
    ELSE 'offline'
  END AS state`;

export interface HubRow {
  id: string;
  shop_id: string;
  name: string;
  state: HubState;
  [k: string]: unknown;
}

function newEnrollmentToken() {
  const token = ENROLLMENT_PREFIX + randomToken();
  return { token, hash: sha256(token) };
}

// ---------------------------------------------------------------- retailer: manage a shop's hubs
// Mounted at /api/shops, next to the shops router.

export const shopHubs = Router();

const NewHub = z.object({
  name: z.string().trim().min(1).max(80),
  hardwareModel: z.string().trim().max(120).optional(),
});

async function loadHub(shopId: string, hubId: string): Promise<HubRow> {
  const { rows } = await query(`SELECT ${HUB_COLUMNS} FROM edge_hubs h WHERE h.id = $1 AND h.shop_id = $2`, [hubId, shopId]);
  if (!rows[0]) throw new HttpError(404, 'Hub not found');
  return rows[0];
}

type ConfigState = 'no_design' | 'not_downloaded' | 'current' | 'modified' | 'outdated';

const hasDrift = (d: { modified?: string[]; missing?: string[] } | null) => !!d && ((d.modified?.length ?? 0) + (d.missing?.length ?? 0)) > 0;

shopHubs.get('/:id/hubs', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  const [{ rows }, bundle] = await Promise.all([
    query(`SELECT ${HUB_COLUMNS} FROM edge_hubs h WHERE h.shop_id = $1 ORDER BY h.revoked_at IS NOT NULL, h.created_at DESC`, [shop.id]),
    shopEdgeBundle(shop.id),
  ]);
  const latest = bundle?.version ?? null;
  res.json(
    rows.map((h) => ({
      ...h,
      latest_config_version: latest,
      config_state: (!latest
        ? 'no_design'
        : !h.config_version
          ? 'not_downloaded'
          : h.config_version !== latest
            ? 'outdated'
            : hasDrift(h.config_drift)
              ? 'modified'
              : 'current') as ConfigState,
    }))
  );
});

// Add a hub. The response carries the enrollment token; it is never shown again.
shopHubs.post('/:id/hubs', async (req, res) => {
  const { user, shop } = await requireShopOwner(req, idParam(req));
  const b = parse(NewHub, req.body);
  rateLimit(`hub-create:${user.id}`, 20, 60 * 60_000);
  const { token, hash } = newEnrollmentToken();
  const { rows } = await query(
    `INSERT INTO edge_hubs (shop_id, name, hardware_model, enrollment_token_hash, enrollment_expires_at, created_by)
     VALUES ($1, $2, $3, $4, now() + make_interval(hours => ${ENROLLMENT_TTL_HOURS}), $5) RETURNING id`,
    [shop.id, b.name, b.hardwareModel ?? null, hash, user.id]
  );
  const hub = await loadHub(shop.id, rows[0].id);
  res.status(201).json({ hub, enrollmentToken: token });
});

// New enrollment token: when the first one expired or was lost, or to move the
// hub to replacement hardware. The current credential stops working at once.
shopHubs.post('/:id/hubs/:hubId/enrollment-token', async (req, res) => {
  const { user, shop } = await requireShopOwner(req, idParam(req));
  const hub = await loadHub(shop.id, idParam(req, 'hubId'));
  if (hub.state === 'revoked') throw new HttpError(409, 'This hub was removed. Add a new hub instead.');
  rateLimit(`hub-create:${user.id}`, 20, 60 * 60_000);
  const { token, hash } = newEnrollmentToken();
  await query(
    `UPDATE edge_hubs
        SET enrollment_token_hash = $2, enrollment_expires_at = now() + make_interval(hours => ${ENROLLMENT_TTL_HOURS}),
            credential_hash = NULL, previous_credential_hash = NULL, enrolled_at = NULL
      WHERE id = $1`,
    [hub.id, hash]
  );
  res.json({ hub: await loadHub(shop.id, hub.id), enrollmentToken: token });
});

// Remove a hub: its token and credential stop working. Kept for history.
shopHubs.delete('/:id/hubs/:hubId', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  const hub = await loadHub(shop.id, idParam(req, 'hubId'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE edge_hubs SET revoked_at = coalesce(revoked_at, now()), enrollment_token_hash = NULL,
              credential_hash = NULL, previous_credential_hash = NULL WHERE id = $1`,
      [hub.id]
    );
    await client.query(`UPDATE devices SET hub_id = NULL WHERE hub_id = $1`, [hub.id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  res.json(await loadHub(shop.id, hub.id));
});

// ---------------------------------------------------------------- hub-facing API
// Mounted at /api/edge. The agent authenticates with a bearer credential, not a
// browser session, so these routes never read cookies.

export const edge = Router();

const AgentInfo = z.object({
  agentVersion: z.string().trim().min(1).max(40),
  hostname: z.string().trim().max(120).optional(),
  hardwareModel: z.string().trim().max(120).optional(),
});

const Enroll = AgentInfo.extend({ enrollmentToken: z.string().trim().min(10).max(200) });

edge.post('/enroll', async (req, res) => {
  rateLimit(`hub-enroll:${req.ip}`, 10, 15 * 60_000);
  const b = parse(Enroll, req.body);
  const credential = CREDENTIAL_PREFIX + randomToken();
  // One statement: the token is used up by exactly one caller.
  const { rows } = await query(
    `UPDATE edge_hubs h
        SET enrollment_token_hash = NULL, enrollment_expires_at = NULL,
            credential_hash = $2, enrolled_at = now(), last_seen_at = now(),
            agent_version = $3, hostname = $4, hardware_model = coalesce($5, h.hardware_model)
       FROM shops s
      WHERE h.enrollment_token_hash = $1 AND h.enrollment_expires_at > now() AND h.revoked_at IS NULL
        AND s.id = h.shop_id
      RETURNING h.id, h.shop_id, h.name, s.name AS shop_name`,
    [sha256(b.enrollmentToken), sha256(credential), b.agentVersion, b.hostname ?? null, b.hardwareModel ?? null]
  );
  const hub = rows[0];
  if (!hub) throw new HttpError(401, 'This enrollment token is not valid. It may have expired or already been used — get a new one from the shop page.');
  res.status(201).json({
    hubId: hub.id,
    hubName: hub.name,
    shopId: hub.shop_id,
    shopName: hub.shop_name,
    hubCredential: credential,
    heartbeatIntervalSeconds: HEARTBEAT_INTERVAL_SECONDS,
  });
});

/**
 * The hub calling, from its `Authorization: Bearer sdhk_…` credential. The
 * previous credential still works until the hub first uses its new one.
 */
export async function requireHub(req: Request) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') ?? '');
  if (!m || !m[1].startsWith(CREDENTIAL_PREFIX)) throw new HttpError(401, 'Hub credential required');
  const hash = sha256(m[1]);
  const { rows } = await query(
    `SELECT h.id, h.shop_id, h.name, h.credential_hash = $1 AS current, h.previous_credential_hash IS NOT NULL AS has_previous
       FROM edge_hubs h
      WHERE (h.credential_hash = $1 OR h.previous_credential_hash = $1) AND h.revoked_at IS NULL`,
    [hash]
  );
  const hub = rows[0];
  if (!hub) throw new HttpError(401, 'This hub is not registered. It may have been removed or re-enrolled elsewhere.');
  // The new credential arrived safely: retire the old one.
  if (hub.current && hub.has_previous) await query(`UPDATE edge_hubs SET previous_credential_hash = NULL WHERE id = $1 AND credential_hash = $2`, [hub.id, hash]);
  return { id: hub.id as string, shop_id: hub.shop_id as string, name: hub.name as string, credentialHash: hash };
}

// A fresh credential for this hub (the agent rotates every 30 days).
edge.post('/credential/rotate', async (req, res) => {
  const hub = await requireHub(req);
  rateLimit(`hub-rotate:${hub.id}`, 5, 60 * 60_000);
  const credential = CREDENTIAL_PREFIX + randomToken();
  // The credential presented becomes the fallback until the new one is used.
  await query(
    `UPDATE edge_hubs SET previous_credential_hash = $2, credential_hash = $3, credential_rotated_at = now() WHERE id = $1`,
    [hub.id, hub.credentialHash, sha256(credential)]
  );
  res.json({ hubCredential: credential, rotatedAt: new Date().toISOString() });
});

const DriftPaths = z.array(z.string().max(160).regex(/^[\w./-]+$/)).max(200);
const Heartbeat = AgentInfo.partial().extend({
  uptimeSeconds: z.number().int().nonnegative().optional(),
  // Managed files edited or missing on the hub. Paths only, never contents.
  configDrift: z.object({ modified: DriftPaths, missing: DriftPaths }).optional(),
});

edge.post('/heartbeat', async (req, res) => {
  const hub = await requireHub(req);
  const b = parse(Heartbeat, req.body ?? {});
  await query(
    `UPDATE edge_hubs SET last_seen_at = now(), agent_version = coalesce($2, agent_version), hostname = coalesce($3, hostname),
            config_drift = coalesce($4, config_drift) WHERE id = $1`,
    [hub.id, b.agentVersion ?? null, b.hostname ?? null, b.configDrift ?? null]
  );
  const bundle = await shopEdgeBundle(hub.shop_id);
  res.json({
    hubId: hub.id,
    shopId: hub.shop_id,
    serverTime: new Date().toISOString(),
    heartbeatIntervalSeconds: HEARTBEAT_INTERVAL_SECONDS,
    config: bundle ? { version: bundle.version, proposalId: bundle.proposalId } : null,
  });
});

// The shop's configuration bundle (see edgeBundle.ts). Supports If-None-Match.
edge.get('/config', async (req, res) => {
  const hub = await requireHub(req);
  const bundle = await shopEdgeBundle(hub.shop_id);
  if (!bundle) throw new HttpError(404, 'No design has been accepted for this shop yet.');
  const etag = `"${bundle.version}"`;
  res.set('ETag', etag).set('Cache-Control', 'no-store');
  if (req.get('if-none-match') === etag) return void res.status(304).end();
  res.json(bundle);
});

// The hub wrote the bundle to disk. Its planned devices now belong to this hub.
edge.post('/config/downloaded', async (req, res) => {
  const hub = await requireHub(req);
  const { version } = parse(z.object({ version: z.string().regex(/^[0-9a-f]{16}$/) }), req.body);
  const bundle = await shopEdgeBundle(hub.shop_id);
  if (!bundle || bundle.version !== version) {
    throw new HttpError(409, 'That configuration is out of date. Download the current one.');
  }
  await query(`UPDATE edge_hubs SET config_version = $2, config_downloaded_at = now(), config_drift = NULL WHERE id = $1`, [hub.id, version]);
  const { rowCount } = await query(
    `UPDATE devices SET hub_id = $1 WHERE shop_id = $2 AND proposal_id = $3 AND hub_id IS DISTINCT FROM $1`,
    [hub.id, hub.shop_id, bundle.proposalId]
  );
  res.json({ ok: true, version, devicesAssigned: rowCount });
});

// Node status and firmware from the hub's local MQTT broker, plus counts.
edge.post('/devices', async (req, res) => {
  const hub = await requireHub(req);
  const report = parse(DeviceReport, req.body);
  res.json(await applyDeviceReport(hub, report));
});
