import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCalculationResult,
  CAMERAS_PER_JETSON,
  esphomeNodes,
  generateDockerComposeYaml,
  generateEsphomeYaml,
  SPARK_CAMERA_THRESHOLD,
  VISION_ROI,
} from './spatialEngine';
import { buildShopDesign } from './retail';
import type { ConfigurationIntents, SpaceConfigInput } from './types';

function shop(intents: Partial<ConfigurationIntents> = {}, areaSqm = 60): SpaceConfigInput {
  return {
    id: 't', projectName: 'Corner Shop', spaceType: 'Convenience store',
    dimensions: { areaSqm, ceilingHeightM: 3, layoutType: 'open-plan', seatingCapacity: 0, floorplanImageUrl: null },
    intents: { tableOccupancy: false, queueForecasting: false, adaptiveAtmosphere: false, equipmentHealth: false, ...intents },
    targets: { dailyFootfall: 300, peakWindow: '7:30–9:30 AM Morning Commuters', staffCount: 2 },
    surroundings: { streetGlassGlare: false, denseWifiCongestion: false, noisyStreetTraffic: false, quietResidential: false },
    design: { interiorStyle: 'Minimalist Nordic', materialNotes: 'x', lightingFixture: 'Recessed studio downlights', concealmentPreference: 'Ceiling canopy' },
  };
}

const roles = (r: ReturnType<typeof buildCalculationResult>, role: string) => r.nodes.filter((n) => n.role === role);
const sku = (r: ReturnType<typeof buildCalculationResult>, s: string) => r.bomItems.find((i) => i.sku === s);

describe('camera vision', () => {
  it('adds nothing unless asked for (existing plans unchanged)', () => {
    const r = buildCalculationResult(shop());
    assert.equal(r.cameraCount, 0);
    assert.equal(r.jetsonCount, 0);
    assert.equal(r.macMini.platform, 'mac-mini');
    assert.equal(r.roi.monthlyVisionGainUsd, 0);
    assert.ok(!r.bomItems.some((i) => i.sku.startsWith('CAM-') || i.sku.startsWith('NVIDIA-')));
  });

  it('places an entrance camera plus one per ~30 m² and enough Jetsons for them', () => {
    const r = buildCalculationResult(shop({ cameraVision: true }, 100));
    assert.equal(r.cameraCount, 1 + Math.ceil(100 / 30));
    assert.equal(r.jetsonCount, Math.ceil(r.cameraCount / CAMERAS_PER_JETSON));
    assert.equal(sku(r, 'CAM-RTSP-ONVIF-4MP')?.quantity, r.cameraCount);
    assert.equal(sku(r, 'NVIDIA-JETSON-ORIN-NANO-S')?.quantity, r.jetsonCount);
    assert.ok(sku(r, 'POE-SWITCH-8P'));
    // A few cameras without staffless or loss prevention stay on a Mac mini.
    assert.equal(r.macMini.platform, 'mac-mini');
  });

  it('does not count cameras or Jetsons as XIAO boards or ESPHome nodes', () => {
    const r = buildCalculationResult(shop({ cameraVision: true }, 100));
    const xiao = r.nodes.filter((n) => !['mac-mini-hub', 'ip-camera', 'vision-jetson'].includes(n.role));
    assert.equal(r.xiaoNodeCount, xiao.length);
    assert.equal(sku(r, 'ENC-USBC-MOUNT')?.quantity, xiao.length);
    assert.ok(esphomeNodes(r.nodes).every((n) => n.role !== 'ip-camera' && n.role !== 'vision-jetson'));
  });

  it('moves to a DGX Spark above the camera threshold', () => {
    const r = buildCalculationResult(shop({ cameraVision: true }, 400));
    assert.ok(r.cameraCount > SPARK_CAMERA_THRESHOLD);
    assert.equal(r.macMini.platform, 'dgx-spark');
    assert.equal(sku(r, 'NVIDIA-DGX-SPARK')?.quantity, 1);
    assert.ok(!sku(r, 'APPLE-MACMINI-M4'));
  });
});

describe('staffless shop', () => {
  const r = buildCalculationResult(shop({ staffless: true }));

  it('uses a DGX Spark hub and labels the hub node to match', () => {
    assert.equal(r.macMini.platform, 'dgx-spark');
    assert.equal(r.macMini.ramGb, 128);
    const hub = roles(r, 'mac-mini-hub');
    assert.equal(hub.length, 1);
    assert.match(hub[0].label, /DGX Spark/);
    assert.match(r.macMini.rationale, /staffless/);
  });

  it('adds cameras (incl. the kiosk), a door controller, the door kit and a kiosk', () => {
    assert.ok(r.cameraCount >= 3);
    assert.ok(roles(r, 'ip-camera').some((n) => n.id === 'cam-kiosk'));
    assert.equal(roles(r, 'door-access').length, 1);
    assert.equal(sku(r, 'DOOR-ACCESS-KIT')?.quantity, 1);
    assert.equal(sku(r, 'KIOSK-SELF-CHECKOUT')?.quantity, 1);
  });

  it('counts saved staff hours in the ROI', () => {
    const v = VISION_ROI;
    const revenue = 300 * v.conversion * v.avgBasketUsd * v.tradingDaysPerMonth;
    const expected = Math.round(revenue * v.shelfAndQueueGain + 2 * v.staffHoursPerMonth * v.unstaffedShare * v.hourlyStaffCostUsd);
    assert.equal(r.roi.monthlyVisionGainUsd, expected);
    const { monthlyEnergySavingsUsd, monthlyTurnoverGainUsd, monthlyRetailGainUsd, monthlyVisionGainUsd } = r.roi;
    assert.equal(r.roi.monthlyTotalBenefitUsd, monthlyEnergySavingsUsd + monthlyTurnoverGainUsd + monthlyRetailGainUsd + monthlyVisionGainUsd);
  });

  it('gives the door a fail-safe ESPHome config (relay off = locked)', () => {
    const yaml = generateEsphomeYaml(roles(r, 'door-access')[0], r.rfProtocolRule.primaryProtocol);
    assert.match(yaml, /restore_mode: ALWAYS_OFF/);
    assert.match(yaml, /switch\.turn_off: door_release/);
    assert.match(yaml, /device_class: door/);
    assert.ok(!/ct_clamp/.test(yaml));
  });

  it('runs Ollama on the Spark GPU without a profile', () => {
    const yaml = generateDockerComposeYaml(shop({ staffless: true }), r.macMini);
    assert.match(yaml, /Target hardware: NVIDIA DGX Spark/);
    const ollama = yaml.slice(yaml.indexOf('\n  ollama:'));
    assert.ok(!/profiles:/.test(ollama.split('\n\n')[0]));
    assert.match(ollama, /driver: nvidia/);
    assert.ok(!/--profile ollama/.test(yaml));
  });

  it('flows through the full shop design', () => {
    const d = buildShopDesign({ config: shop({ staffless: true }), products: [] });
    assert.equal(d.devicePlan.macMini.platform, 'dgx-spark');
    assert.ok(d.devicePlan.cameraCount > 0);
    assert.equal(d.devicePlan.nodes.at(-1)?.role, 'mac-mini-hub');
  });
});

describe('loss prevention', () => {
  it('doubles camera density, needs the Spark and adds shrink savings', () => {
    const base = buildCalculationResult(shop({ cameraVision: true }, 90));
    const lp = buildCalculationResult(shop({ lossPrevention: true }, 90));
    assert.ok(lp.cameraCount > base.cameraCount);
    assert.equal(lp.macMini.platform, 'dgx-spark');
    assert.ok(lp.roi.monthlyVisionGainUsd > base.roi.monthlyVisionGainUsd);
  });
});

describe('designer-edited plans', () => {
  it('relabels a saved Mac mini hub node when the tier becomes a DGX Spark', () => {
    const before = buildCalculationResult(shop());
    const after = buildCalculationResult(shop({ staffless: true }), before.nodes);
    const hub = after.nodes.find((n) => n.role === 'mac-mini-hub')!;
    assert.match(hub.label, /DGX Spark/);
    assert.equal(hub.xPercent, before.nodes.find((n) => n.role === 'mac-mini-hub')!.xPercent);
  });
});
