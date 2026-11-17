import { readFile } from 'node:fs/promises';
import path from 'node:path';
import mqtt from 'mqtt';

// Watches the shop's XIAO nodes on the hub's local MQTT broker and turns what
// it sees into a small status report for the platform.
//
// Privacy: the agent subscribes ONLY to these two topics per node, both set up
// by the generated ESPHome configs:
//   spatialforge/<node>/status                       "online" / "offline" (retained birth/will)
//   spatialforge/<node>/text_sensor/firmware/state   ESPHome version, e.g. "2025.10.3"
// Sensor readings (occupancy, temperature, weight…) are never subscribed to,
// so they can't reach the platform.

export const TOPIC_PREFIX = 'spatialforge';
export const SUBSCRIPTIONS = [`${TOPIC_PREFIX}/+/status`, `${TOPIC_PREFIX}/+/text_sensor/firmware/state`];

const STATUS_TOPIC = new RegExp(`^${TOPIC_PREFIX}/([a-z0-9_]{1,64})/status$`);
const FIRMWARE_TOPIC = new RegExp(`^${TOPIC_PREFIX}/([a-z0-9_]{1,64})/text_sensor/firmware/state$`);

interface NodeSeen {
  online: boolean;
  firmwareVersion: string | null;
  lastSeenAt: number;
}

export interface ExpectedNode {
  /** Design node id, e.g. "xiao-zone-1". */
  id: string;
  /** ESPHome name, e.g. "xiao_zone_1" (MQTT topic segment). */
  esphomeName: string;
}

export interface NodeReport {
  nodeId: string;
  /** Has the hub ever heard from this node (since the agent started)? */
  seen: boolean;
  online: boolean;
  firmwareVersion: string | null;
  lastSeenAt: string | null;
}

export interface HubSummary {
  brokerConnected: boolean;
  nodesExpected: number;
  nodesSeen: number;
  nodesOnline: number;
  /** Nodes on the broker that aren't in the design (count only). */
  unknownNodes: number;
}

export class NodeWatcher {
  private nodes = new Map<string, NodeSeen>();
  brokerConnected = false;

  constructor(private now: () => number = Date.now) {}

  /** Feed one MQTT message. Anything but the two known topics is ignored. */
  handle(topic: string, payload: Buffer | string) {
    const text = payload.toString().trim().slice(0, 64);
    const status = STATUS_TOPIC.exec(topic);
    const firmware = FIRMWARE_TOPIC.exec(topic);
    const name = status?.[1] ?? firmware?.[1];
    if (!name || !text) return;
    const prev = this.nodes.get(name);
    const next: NodeSeen = { online: prev?.online ?? false, firmwareVersion: prev?.firmwareVersion ?? null, lastSeenAt: this.now() };
    if (status) {
      if (text !== 'online' && text !== 'offline') return;
      next.online = text === 'online';
    } else {
      next.firmwareVersion = text;
    }
    this.nodes.set(name, next);
  }

  report(expected: ExpectedNode[]): { nodes: NodeReport[]; summary: HubSummary } {
    const names = new Set(expected.map((n) => n.esphomeName));
    const nodes = expected.map((n): NodeReport => {
      const s = this.nodes.get(n.esphomeName);
      // A node that is online now was seen now (ESPHome's will message marks it
      // offline if it drops), so report the current time for it.
      const lastSeen = s ? (s.online ? this.now() : s.lastSeenAt) : null;
      return {
        nodeId: n.id,
        seen: !!s,
        online: s?.online ?? false,
        firmwareVersion: s?.firmwareVersion ?? null,
        lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null,
      };
    });
    return {
      nodes,
      summary: {
        brokerConnected: this.brokerConnected,
        nodesExpected: expected.length,
        nodesSeen: nodes.filter((n) => n.seen).length,
        nodesOnline: nodes.filter((n) => n.online).length,
        unknownNodes: [...this.nodes.keys()].filter((k) => !names.has(k)).length,
      },
    };
  }
}

/** The ESPHome nodes in the downloaded design (.shopdesign/design.json). */
export async function expectedNodes(edgeDir: string): Promise<ExpectedNode[] | null> {
  let design: { nodes?: { id: string; esphomeConfig: string | null }[] };
  try {
    design = JSON.parse(await readFile(path.join(edgeDir, '.shopdesign', 'design.json'), 'utf8'));
  } catch {
    return null;
  }
  return (design.nodes ?? [])
    .filter((n) => typeof n.esphomeConfig === 'string')
    .map((n) => ({ id: n.id, esphomeName: path.basename(n.esphomeConfig!, '.yaml') }));
}

export interface BrokerOptions {
  url: string;
  username?: string | null;
  password?: string | null;
  log: (msg: string) => void;
}

/** Connects to the local broker and feeds the watcher. Reconnects by itself. */
export function watchBroker(watcher: NodeWatcher, opts: BrokerOptions) {
  // Parsed here (WHATWG URL): given a string, mqtt.js falls back to Node's
  // deprecated url.parse().
  const u = new URL(opts.url);
  const client = mqtt.connect({
    protocol: u.protocol.replace(':', '') as 'mqtt' | 'mqtts',
    hostname: u.hostname,
    port: Number(u.port) || (u.protocol === 'mqtts:' ? 8883 : 1883),
    clientId: `shopdesign-edge-agent-${process.pid}`,
    username: opts.username || undefined,
    password: opts.password || undefined,
    reconnectPeriod: 5_000,
    connectTimeout: 10_000,
    clean: true,
  });
  let lastError: string | null = null;
  client.on('connect', () => {
    watcher.brokerConnected = true;
    lastError = null;
    opts.log(`Watching XIAO nodes on ${opts.url}.`);
    client.subscribe(SUBSCRIPTIONS, { qos: 0 }, (err) => err && opts.log(`MQTT subscribe failed: ${err.message}`));
  });
  client.on('message', (topic, payload) => watcher.handle(topic, payload));
  client.on('close', () => (watcher.brokerConnected = false));
  client.on('error', (err) => {
    if (err.message !== lastError) opts.log(`MQTT: ${err.message}`);
    lastError = err.message;
  });
  return { close: () => new Promise<void>((r) => client.end(true, {}, () => r())) };
}
