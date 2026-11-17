import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import * as aedesModule from 'aedes';
import mqtt from 'mqtt';
import { expectedNodes, NodeWatcher, SUBSCRIPTIONS, watchBroker } from './nodes';

// aedes is CommonJS: under Node's ESM loader its exports sit on `default`.
const { createBroker } = (aedesModule as unknown as { default?: typeof aedesModule }).default ?? aedesModule;

const EXPECTED = [
  { id: 'xiao-zone-1', esphomeName: 'xiao_zone_1' },
  { id: 'xiao-env-1', esphomeName: 'xiao_env_1' },
  { id: 'xiao-door', esphomeName: 'xiao_door' },
];

describe('NodeWatcher', () => {
  it('tracks status and firmware, and ignores everything else', () => {
    let now = Date.parse('2026-11-17T10:00:00Z');
    const w = new NodeWatcher(() => now);
    w.brokerConnected = true;
    w.handle('spatialforge/xiao_zone_1/status', 'online');
    w.handle('spatialforge/xiao_zone_1/text_sensor/firmware/state', '2025.10.3');
    w.handle('spatialforge/xiao_env_1/text_sensor/firmware/state', '2025.10.2');
    w.handle('spatialforge/xiao_env_1/status', 'offline');
    w.handle('spatialforge/xiao_ghost/status', 'online'); // not in the design
    // Sensor data and junk are dropped.
    w.handle('spatialforge/xiao_door/sensor/xiao_door_temp/state', '4.2');
    w.handle('spatialforge/xiao_door/status', 'rebooting');
    w.handle('spatialforge/../status', 'online');

    now += 60_000;
    const { nodes, summary } = w.report(EXPECTED);
    assert.deepEqual(nodes, [
      { nodeId: 'xiao-zone-1', seen: true, online: true, firmwareVersion: '2025.10.3', lastSeenAt: '2026-11-17T10:01:00.000Z' },
      { nodeId: 'xiao-env-1', seen: true, online: false, firmwareVersion: '2025.10.2', lastSeenAt: '2026-11-17T10:00:00.000Z' },
      { nodeId: 'xiao-door', seen: false, online: false, firmwareVersion: null, lastSeenAt: null },
    ]);
    assert.deepEqual(summary, { brokerConnected: true, nodesExpected: 3, nodesSeen: 2, nodesOnline: 1, unknownNodes: 1 });
  });

  it('reads the expected nodes from the downloaded design', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'edge-nodes-'));
    try {
      assert.equal(await expectedNodes(dir), null);
      await mkdir(path.join(dir, '.shopdesign'));
      await writeFile(
        path.join(dir, '.shopdesign/design.json'),
        JSON.stringify({ nodes: [
          { id: 'mac-mini-hub', esphomeConfig: null },
          { id: 'xiao-zone-1', esphomeConfig: 'esphome/xiao_zone_1.yaml' },
        ] })
      );
      assert.deepEqual(await expectedNodes(dir), [{ id: 'xiao-zone-1', esphomeName: 'xiao_zone_1' }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('watching a real MQTT broker', () => {
  it('subscribes only to status and firmware topics and picks up retained state', async () => {
    const broker = createBroker();
    const subscribed: string[] = [];
    broker.on('subscribe', (subs, client) => client?.id.startsWith('shopdesign-edge-agent') && subscribed.push(...subs.map((s) => s.topic)));
    const server = net.createServer(broker.handle as any);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // A node that connected before the agent: ESPHome's birth message is retained.
    const node = await mqtt.connectAsync(url, { clientId: 'xiao_zone_1' });
    await node.publishAsync('spatialforge/xiao_zone_1/status', 'online', { retain: true });
    await node.publishAsync('spatialforge/xiao_zone_1/text_sensor/firmware/state', '2025.10.3', { retain: true });

    const w = new NodeWatcher();
    const logs: string[] = [];
    const watch = watchBroker(w, { url, log: (m) => logs.push(m) });
    try {
      for (let i = 0; i < 100 && w.report(EXPECTED).summary.nodesOnline < 1; i++) await new Promise((r) => setTimeout(r, 20));
      await node.publishAsync('spatialforge/xiao_zone_1/sensor/xiao_zone_1_co2/state', '612');
      await node.publishAsync('spatialforge/xiao_env_1/status', 'online');
      for (let i = 0; i < 100 && w.report(EXPECTED).summary.nodesOnline < 2; i++) await new Promise((r) => setTimeout(r, 20));

      assert.deepEqual(subscribed.sort(), [...SUBSCRIPTIONS].sort());
      const r = w.report(EXPECTED);
      assert.equal(r.summary.brokerConnected, true);
      assert.equal(r.nodes[0].firmwareVersion, '2025.10.3');
      assert.equal(r.summary.nodesOnline, 2);
      assert.match(logs.join('\n'), /Watching XIAO nodes/);
    } finally {
      await watch.close();
      await node.endAsync();
      await new Promise<void>((r) => broker.close(() => r()));
      await new Promise<void>((r) => server.close(() => r()));
    }
    assert.equal(w.brokerConnected, false);
  });
});
