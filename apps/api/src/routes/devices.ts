import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db';
import { requireShopOwner } from '../auth/access';
import { HttpError, idParam, parse } from '../validate';

// Installation checklist and device health.
//
// Every XIAO node in the shop's accepted design is a row in `devices`:
//
//   planned      from the accepted design (briefs.ts, on accept)
//   provisioned  flashed: the installer ticked it, or the hub first heard from it
//   online       the hub reports it connected to the local MQTT broker
//   offline      it was online and dropped off (or its hub stopped reporting)
//   retired      not part of the current design
//
// The hub only ever sends node status and firmware version, and a few counts
// about itself (see edge-agent nodes.ts). Never sensor readings.

/** The hub itself is in the device plan, but it is tracked in edge_hubs, not flashed. */
const NOT_THE_HUB = `d.role <> 'mac-mini-hub'`;

/** A node counts as online only while its hub keeps saying so. */
export const DEVICE_STALE_SECONDS = 180;

const LIVE_STATUS = `CASE
    WHEN d.status = 'online' AND (d.last_seen_at IS NULL OR d.last_seen_at < now() - make_interval(secs => ${DEVICE_STALE_SECONDS}))
    THEN 'offline'::device_status
    ELSE d.status
  END`;

// ---------------------------------------------------------------- retailer: installation checklist
// Mounted at /api/shops.

export const shopDevices = Router();

shopDevices.get('/:id/devices', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  const { rows } = await query(
    `SELECT d.id, d.node_id, d.role, d.label, d.hardware_stack, d.protocol, d.x_percent, d.y_percent,
            ${LIVE_STATUS} AS status, d.firmware_version, d.last_seen_at, d.provisioned_at,
            d.provisioned_by IS NOT NULL AS marked_by_installer, d.status_changed_at,
            d.hub_id, h.name AS hub_name
       FROM devices d LEFT JOIN edge_hubs h ON h.id = d.hub_id
      WHERE d.shop_id = $1 AND d.status <> 'retired' AND ${NOT_THE_HUB}
      ORDER BY d.role, d.node_id`,
    [shop.id]
  );
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  res.json({
    devices: rows,
    summary: { total: rows.length, planned: count('planned'), provisioned: count('provisioned'), online: count('online'), offline: count('offline') },
  });
});

// The installer ticks a node as flashed (or un-ticks a mistake).
shopDevices.patch('/:id/devices/:deviceId', async (req, res) => {
  const { user, shop } = await requireShopOwner(req, idParam(req));
  const { flashed } = parse(z.object({ flashed: z.boolean() }), req.body);
  const { rows } = flashed
    ? await query(
        `UPDATE devices d SET status = 'provisioned', provisioned_at = now(), provisioned_by = $3, status_changed_at = now()
          WHERE id = $1 AND shop_id = $2 AND status = 'planned' AND ${NOT_THE_HUB} RETURNING id, status`,
        [idParam(req, 'deviceId'), shop.id, user.id]
      )
    : await query(
        // Only a tick nobody has confirmed: once the hub has heard from the node it stays provisioned.
        `UPDATE devices SET status = 'planned', provisioned_at = NULL, provisioned_by = NULL, status_changed_at = now()
          WHERE id = $1 AND shop_id = $2 AND status = 'provisioned' AND last_seen_at IS NULL RETURNING id, status`,
        [idParam(req, 'deviceId'), shop.id]
      );
  if (!rows[0]) {
    const exists = await query(`SELECT 1 FROM devices d WHERE id = $1 AND shop_id = $2 AND status <> 'retired' AND ${NOT_THE_HUB}`, [idParam(req, 'deviceId'), shop.id]);
    if (!exists.rowCount) throw new HttpError(404, 'Device not found');
    throw new HttpError(409, flashed ? 'This node is already past the flashing step.' : 'The hub has already heard from this node, so it stays provisioned.');
  }
  res.json(rows[0]);
});

// ---------------------------------------------------------------- hub: device report

export const DeviceReport = z.object({
  nodes: z
    .array(
      z.object({
        nodeId: z.string().min(1).max(80),
        seen: z.boolean(),
        online: z.boolean(),
        firmwareVersion: z.string().trim().max(64).nullable().optional(),
        lastSeenAt: z.string().datetime().nullable().optional(),
      })
    )
    .max(500),
  // Counts only. Unknown keys are dropped, so nothing else can be stored here.
  summary: z.object({
    brokerConnected: z.boolean(),
    nodesExpected: z.number().int().min(0).max(10_000),
    nodesSeen: z.number().int().min(0).max(10_000),
    nodesOnline: z.number().int().min(0).max(10_000),
    unknownNodes: z.number().int().min(0).max(10_000),
    uptimeSeconds: z.number().int().min(0).optional(),
  }),
});

export async function applyDeviceReport(hub: { id: string; shop_id: string }, report: z.infer<typeof DeviceReport>) {
  const client = await pool.connect();
  const changes: { nodeId: string; from: string; to: string }[] = [];
  let matched = 0;
  try {
    await client.query('BEGIN');
    for (const n of report.nodes) {
      const { rows } = await client.query(
        `WITH cur AS (
           SELECT id, status AS was,
                  CASE
                    WHEN $4 THEN 'online'::device_status
                    WHEN status = 'online' THEN 'offline'::device_status
                    WHEN $5 AND status = 'planned' THEN 'provisioned'::device_status
                    ELSE status
                  END AS next
             FROM devices
            WHERE shop_id = $1 AND node_id = $3 AND status <> 'retired' AND role <> 'mac-mini-hub' AND (hub_id IS NULL OR hub_id = $2)
            FOR UPDATE
         )
         UPDATE devices d SET
           hub_id = $2,
           status = cur.next,
           status_changed_at = CASE WHEN cur.next <> cur.was THEN now() ELSE d.status_changed_at END,
           provisioned_at = CASE WHEN $5 THEN coalesce(d.provisioned_at, now()) ELSE d.provisioned_at END,
           firmware_version = coalesce($6, d.firmware_version),
           last_seen_at = CASE WHEN $7::timestamptz IS NULL THEN d.last_seen_at
                               ELSE greatest(d.last_seen_at, least($7::timestamptz, now())) END
          FROM cur
         WHERE d.id = cur.id
         RETURNING cur.was, cur.next`,
        [hub.shop_id, hub.id, n.nodeId, n.online, n.seen || n.online, n.firmwareVersion ?? null, n.lastSeenAt ?? null]
      );
      if (!rows[0]) continue;
      matched++;
      if (rows[0].was !== rows[0].next) changes.push({ nodeId: n.nodeId, from: rows[0].was, to: rows[0].next });
    }
    await client.query(`UPDATE edge_hubs SET health = $2, health_reported_at = now() WHERE id = $1`, [hub.id, report.summary]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return { matched, changes };
}
