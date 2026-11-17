import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { buildCalculationResult, generateDockerComposeYaml, generateEsphomeYaml, generateStarterHubComposeYaml } from './spatialEngine';
import type { SpaceConfigInput } from './types';

const config = {
  id: 't', projectName: 'Test Shop', spaceType: 'Café',
  dimensions: { areaSqm: 120, ceilingHeightM: 3, layoutType: 'open-plan', seatingCapacity: 0, floorplanImageUrl: null },
  intents: { tableOccupancy: false, queueForecasting: true, adaptiveAtmosphere: true, equipmentHealth: false },
  targets: { dailyFootfall: 400, peakWindow: 'x', staffCount: 3 },
  surroundings: { streetGlassGlare: false, denseWifiCongestion: false, noisyStreetTraffic: false, quietResidential: false },
  design: { interiorStyle: 'x', materialNotes: 'x', lightingFixture: 'x', concealmentPreference: 'x' },
} as SpaceConfigInput;

/** "host:container" port mappings per service. */
function ports(yaml: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let svc = '';
  let inPorts = false;
  for (const line of yaml.split('\n')) {
    const s = /^  ([a-z-]+):$/.exec(line);
    if (s) { svc = s[1]; inPorts = false; continue; }
    if (/^    ports:$/.test(line)) { inPorts = true; continue; }
    const p = /^      - "([^"]+)"/.exec(line);
    if (inPorts && p) (out[svc] ??= []).push(p[1]);
    else if (!/^      /.test(line)) inPorts = false;
  }
  return out;
}

describe('hub stack', () => {
  const result = buildCalculationResult(config);
  const yaml = generateDockerComposeYaml(config, result.macMini, { protocol: 'Wi-Fi 6 (802.11ax)' });

  it('publishes only what the shop LAN needs', () => {
    assert.deepEqual(ports(yaml), {
      mosquitto: ['8883:8883'], // TLS only; 1883 stays inside Docker
      homeassistant: ['8123:8123'],
      esphome: ['6052:6052'], // not 6055 (remote build)
      influxdb: ['127.0.0.1:8086:8086'],
      grafana: ['3001:3000'],
      ollama: ['127.0.0.1:11434:11434'], // no login of its own
    });
  });

  it('gives every dashboard a login and runs edge-init first', () => {
    assert.match(yaml, /ESPHOME_USERNAME=admin ESPHOME_PASSWORD="\$\$\(cat \/run\/edge-secrets\/esphome-dashboard\.password\)"/);
    assert.doesNotMatch(yaml, /--password/, 'no password on a command line');
    assert.match(yaml, /GF_SECURITY_ADMIN_PASSWORD__FILE/);
    for (const svc of ['edge-agent', 'mosquitto', 'esphome', 'grafana']) {
      const block = yaml.split(`\n  ${svc}:\n`)[1].split(/\n  [a-z-]+:\n/)[0];
      assert.match(block, /edge-init:\n\s+condition: service_completed_successfully/, svc);
    }
  });

  it('the repo starting stack is the generated one', () => {
    const onDisk = readFileSync(new URL('../../../edge/docker-compose.yml', import.meta.url), 'utf8');
    assert.equal(onDisk, generateStarterHubComposeYaml(), 'run `npm run edge:compose`');
  });

  it('node configs use TLS, a login and an OTA password, all via !secret', () => {
    const node = generateEsphomeYaml(result.nodes.find((n) => n.role === 'zone-mmwave')!, 'Wi-Fi 6 (802.11ax)');
    assert.match(node, /port: 8883/);
    assert.match(node, /username: xiao\n\s+password: !secret mqtt_node_password/);
    assert.match(node, /certificate_authority: !secret mqtt_ca_cert/);
    assert.match(node, /client_id: xiao_zone_1/);
    assert.match(node, /password: !secret ota_password/);
    const thread = generateEsphomeYaml(result.nodes.find((n) => n.role === 'zone-mmwave')!, 'Thread (802.15.4)');
    assert.match(thread, /network:\n\s+enable_ipv6: true/);
  });
});
