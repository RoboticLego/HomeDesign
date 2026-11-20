import {
  BomLineItem,
  CalculationResult,
  MacMiniSpec,
  RadioProtocol,
  RoiEstimate,
  SensorNode,
  SpaceConfigInput,
  StoryboardScene,
  Visual4StoryPayload,
} from './types';

function buildSurroundingSummary(config: SpaceConfigInput): string {
  const tags: string[] = [];
  if (config.surroundings.streetGlassGlare) tags.push('large street-facing windows with solar glare');
  if (config.surroundings.denseWifiCongestion) tags.push('dense urban Wi-Fi RF environment');
  if (config.surroundings.noisyStreetTraffic) tags.push('active street traffic acoustics');
  if (config.surroundings.quietResidential) tags.push('quiet residential corner');
  return tags.length > 0 ? tags.join(', ') : 'standard indoor commercial frontage';
}

export function determineRfProtocol(config: SpaceConfigInput): {
  primaryProtocol: RadioProtocol;
  channelPlan: string;
  reason: string;
} {
  if (config.surroundings.denseWifiCongestion || config.dimensions.areaSqm > 130) {
    return {
      primaryProtocol: 'Thread (802.15.4)',
      channelPlan: 'IEEE 802.15.4 Ch. 25 (2.475 GHz) + OTBR on Mac mini',
      reason:
        'Dense neighborhood 2.4 GHz Wi-Fi congestion detected. Isolating XIAO ESP32C6 edge nodes onto low-overhead Thread mesh eliminates packet collisions and drops deep-sleep/idle draw.',
    };
  }
  return {
    primaryProtocol: 'Wi-Fi 6 (802.11ax)',
    channelPlan: '802.11ax Target Wake Time (TWT) on 20 MHz isolated IoT VLAN',
    reason:
      'Low ambient RF interference allows direct Wi-Fi 6 TWT telemetry from XIAO ESP32C6 nodes to the Mac mini MQTT broker without an external Thread border router.',
  };
}

// ---------------------------------------------------------------- camera AI & staffless (Phase 5)

/** Cameras one Jetson Orin Nano analyses at 5–15 fps with a small YOLO model (a Jetson Nano 4 GB: 2). */
export const CAMERAS_PER_JETSON = 4;
/** More cameras than this need the DGX Spark to track shoppers across streams. */
export const SPARK_CAMERA_THRESHOLD = 8;

/** Roles that are not XIAO boards: no ESPHome, no XIAO enclosure. */
const NON_XIAO_ROLES: ReadonlySet<SensorNode['role']> = new Set(['mac-mini-hub', 'ip-camera', 'vision-jetson']);

export function isXiaoNode(node: Pick<SensorNode, 'role'>): boolean {
  return !NON_XIAO_ROLES.has(node.role);
}

/** Staffless and loss prevention both run on cameras. */
export function wantsCameraVision(config: SpaceConfigInput): boolean {
  const i = config.intents;
  return !!(i.cameraVision || i.staffless || i.lossPrevention);
}

/**
 * Cameras, the Jetsons that analyse them, and (staffless) the door controller.
 * Placed on the generic floor; designers move them in the Studio.
 */
export function generateVisionNodes(config: SpaceConfigInput, rf: RadioProtocol): SensorNode[] {
  if (!wantsCameraVision(config)) return [];
  const area = Math.max(20, config.dimensions.areaSqm);
  const cameras: SensorNode[] = [];
  const camera = (id: string, label: string, x: number, y: number, coverageRadiusM: number, enclosure: string) =>
    cameras.push({
      id, label, role: 'ip-camera', xPercent: x, yPercent: y, coverageRadiusM,
      protocol: 'Gigabit Ethernet', enclosure,
      hardwareStack: 'RTSP/ONVIF 4MP IP camera (PoE, or mains-powered Wi-Fi)', powerDrawW: 6,
    });

  camera('cam-entrance', 'Entrance camera', 16, 76, 4, 'Ceiling, facing the door');

  // Floor coverage: one ceiling camera per ~30 m², or ~15 m² when every pick is checked.
  const sqmPerCamera = config.intents.lossPrevention ? 15 : 30;
  const floorCount = Math.min(16, Math.max(1, Math.ceil(area / sqmPerCamera)));
  const cols = Math.ceil(Math.sqrt(floorCount));
  const rows = Math.ceil(floorCount / cols);
  for (let i = 0; i < floorCount; i++) {
    const x = Math.round(20 + (((i % cols) + 0.5) / cols) * 60);
    const y = Math.round(18 + ((Math.floor(i / cols) + 0.5) / rows) * 50);
    camera(`cam-floor-${i + 1}`, `Aisle camera ${i + 1}`, x, y, config.intents.lossPrevention ? 3.5 : 5, 'Ceiling, angled at the shelves');
  }

  if (config.intents.staffless) camera('cam-kiosk', 'Self-checkout camera', 70, 86, 1.5, 'Kiosk mast, looking down at the scan area');

  const jetsonCount = Math.ceil(cameras.length / CAMERAS_PER_JETSON);
  const jetsons: SensorNode[] = Array.from({ length: jetsonCount }, (_, i) => ({
    id: `jetson-${i + 1}`,
    label: `Vision node ${i + 1}`,
    role: 'vision-jetson' as const,
    xPercent: 92,
    yPercent: Math.max(10, 62 - i * 12),
    coverageRadiusM: 0,
    protocol: 'Gigabit Ethernet' as const,
    enclosure: 'Comms cabinet or ventilated ceiling void',
    hardwareStack: 'NVIDIA Jetson Orin Nano Super 8GB · DeepStream + TensorRT YOLO · MQTT/TLS to the hub',
    powerDrawW: 15,
  }));

  const door: SensorNode[] = config.intents.staffless
    ? [{
        id: 'xiao-door-1', label: 'Door access', role: 'door-access', xPercent: 8, yPercent: 90,
        coverageRadiusM: 1, protocol: rf, enclosure: 'Door frame, inside',
        hardwareStack: 'XIAO ESP32C6 + relay + door contact + exit button (fail-safe maglock)', powerDrawW: 1.5,
      }]
    : [];

  return [...cameras, ...jetsons, ...door];
}

const DGX_SPARK_PRICE_USD = 3999;

/**
 * The shop's central AI hub: a DGX Spark for staffless shops, loss prevention or
 * many cameras; otherwise the Mac mini tiers.
 */
export function recommendHub(config: SpaceConfigInput, xiaoCount: number, cameraCount = 0): MacMiniSpec {
  const reasons: string[] = [];
  if (config.intents.staffless) reasons.push('staffless operation (kiosk assistant, door access, remote help)');
  if (config.intents.lossPrevention) reasons.push('loss prevention (tracking shoppers across cameras, clip review)');
  if (cameraCount > SPARK_CAMERA_THRESHOLD) reasons.push(`${cameraCount} cameras to combine`);
  if (reasons.length === 0) return recommendMacMini(config, xiaoCount);

  return {
    platform: 'dgx-spark',
    model: 'NVIDIA DGX Spark (128GB Unified Memory)',
    chip: 'NVIDIA GB10 Grace Blackwell (20-core Arm CPU / Blackwell GPU, ~1 PFLOP FP4)',
    ramGb: 128,
    storageGb: 4000,
    unitPriceUsd: DGX_SPARK_PRICE_USD,
    workloads: [
      'Home Assistant Core + Mosquitto MQTT',
      'Multi-camera shopper tracking (DeepStream) on events from the Jetson nodes',
      'Vision-language model checking flagged clips before anyone is alerted',
      'Local 70B-class LLM (vLLM / Ollama) for the operations agent and kiosk assistant',
      'Whisper speech-to-text + text-to-speech for the help desk',
      'Nightly retraining of the product recogniser, pushed to the Jetsons as TensorRT engines',
      'InfluxDB + Grafana telemetry',
    ],
    rationale: `Chosen for ${reasons.join('; ')}. These need large vision and language models running together, which go beyond a Mac mini's memory and GPU. Video stays in the shop: Jetsons send events, and the Spark pulls short clips only to check them.`,
  };
}

export function recommendMacMini(config: SpaceConfigInput, xiaoCount: number): MacMiniSpec {
  const activeCount = [
    config.intents.tableOccupancy,
    config.intents.queueForecasting,
    config.intents.adaptiveAtmosphere,
    config.intents.equipmentHealth,
  ].filter(Boolean).length;

  const needsHeavyAi =
    config.intents.queueForecasting &&
    (config.dimensions.areaSqm >= 160 || activeCount >= 4 || xiaoCount >= 10);

  const needsMidAi =
    activeCount >= 3 || config.intents.queueForecasting || config.dimensions.areaSqm >= 110;

  if (needsHeavyAi) {
    return {
      platform: 'mac-mini',
      model: 'Apple Mac mini M4 Pro (24GB Unified Memory)',
      chip: 'Apple M4 Pro (12-core CPU / 16-core GPU)',
      ramGb: 24,
      storageGb: 512,
      unitPriceUsd: 1399,
      workloads: [
        'Home Assistant Core + Mosquitto MQTT',
        'Local 8B–14B Quantized LLM (Ollama) for rush-hour forecasting',
        'Whisper voice copilot & live counter audio transcription',
        'InfluxDB + Grafana 90-day spatial occupancy telemetry',
      ],
      rationale:
        'Multi-zone floorplan with predictive queue LLM + acoustic/equipment diagnostics requires 24GB unified memory to keep local inference weights pinned in RAM without swap latency.',
    };
  }

  if (needsMidAi) {
    return {
      platform: 'mac-mini',
      model: 'Apple Mac mini M4 (24GB Unified Memory)',
      chip: 'Apple M4 (10-core CPU / 10-core GPU)',
      ramGb: 24,
      storageGb: 512,
      unitPriceUsd: 799,
      workloads: [
        'Home Assistant Core + Mosquitto MQTT',
        'Local 7B LLM (Ollama) for rush-hour alerts & staff cues',
        'Adaptive circadian lighting & HVAC/CO2 PID loops',
      ],
      rationale:
        '24GB M4 provides headroom to run Home Assistant, MQTT, and a local 7B predictive rush model simultaneously while staying completely silent under the counter.',
    };
  }

  return {
    platform: 'mac-mini',
    model: 'Apple Mac mini M4 (16GB Unified Memory)',
    chip: 'Apple M4 (10-core CPU / 10-core GPU)',
    ramGb: 16,
    storageGb: 256,
    unitPriceUsd: 599,
    workloads: [
      'Home Assistant Core + Mosquitto MQTT',
      'Deterministic occupancy & ambient lighting rules',
      'Local SQLite / InfluxDB telemetry store',
    ],
    rationale:
      'Compact space footprint with deterministic sensor automation fits comfortably inside the 16GB M4 base unified memory envelope.',
  };
}

export function generateInitialNodes(config: SpaceConfigInput): SensorNode[] {
  const rf = determineRfProtocol(config);
  const nodes: SensorNode[] = [];
  const area = Math.max(20, config.dimensions.areaSqm);
  const isPartitioned = config.dimensions.layoutType === 'partitioned';
  const sqmPerNode = isPartitioned ? 15 : 19;

  // Zone mmWave occupancy nodes
  const zoneNodeCount = config.intents.tableOccupancy
    ? Math.max(2, Math.ceil(area / sqmPerNode))
    : 1;

  const cols = Math.ceil(Math.sqrt(zoneNodeCount));
  const rows = Math.ceil(zoneNodeCount / cols);

  for (let i = 0; i < zoneNodeCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const xPercent = Math.round(18 + ((col + 0.5) / cols) * 64);
    const yPercent = Math.round(22 + ((row + 0.5) / rows) * 56);

    nodes.push({
      id: `xiao-zone-${i + 1}`,
      label: `Zone ${String.fromCharCode(65 + i)} Presence`,
      role: 'zone-mmwave',
      xPercent,
      yPercent,
      coverageRadiusM: isPartitioned ? 3.5 : 4.5,
      protocol: rf.primaryProtocol,
      enclosure: config.design.concealmentPreference,
      hardwareStack: 'XIAO ESP32C6 + HLK-LD2410C 24GHz mmWave',
      powerDrawW: 0.9,
    });
  }

  // Entrance & Queue node
  if (config.intents.queueForecasting) {
    nodes.push({
      id: 'xiao-entrance-1',
      label: 'Entrance & Queue Counter',
      role: 'entrance-counter',
      xPercent: 14,
      yPercent: 84,
      coverageRadiusM: 3.0,
      protocol: rf.primaryProtocol,
      enclosure: 'Door frame / ceiling canopy',
      hardwareStack: 'XIAO ESP32C6 + Dual VL53L4CD ToF + E-Ink Seat Display',
      powerDrawW: 1.2,
    });
  }

  // Adaptive Atmosphere node(s)
  if (config.intents.adaptiveAtmosphere) {
    const envCount = area > 150 ? 2 : 1;
    for (let j = 0; j < envCount; j++) {
      nodes.push({
        id: `xiao-env-${j + 1}`,
        label: envCount > 1 ? `Atmosphere Hub ${j + 1}` : 'Ambient Lux, CO2 & dB',
        role: 'atmosphere-env',
        xPercent: envCount > 1 ? (j === 0 ? 32 : 68) : 50,
        yPercent: 16,
        coverageRadiusM: 6.0,
        protocol: rf.primaryProtocol,
        enclosure: config.design.concealmentPreference,
        hardwareStack: 'XIAO ESP32C6 + SCD41 CO2 + VEML7700 Lux + I2S Mic',
        powerDrawW: 1.1,
      });
    }
  }

  // Equipment Health node
  if (config.intents.equipmentHealth) {
    nodes.push({
      id: 'xiao-equip-1',
      label: 'Bar / Equipment Telemetry',
      role: 'equipment-ct',
      xPercent: 84,
      yPercent: 24,
      coverageRadiusM: 2.2,
      protocol: rf.primaryProtocol,
      enclosure: 'Behind counter',
      hardwareStack: 'XIAO ESP32C6 + SCT-013 CT Clamp + ADXL345 Vibration',
      powerDrawW: 0.8,
    });
  }

  nodes.push(...generateVisionNodes(config, rf.primaryProtocol));

  // Central AI hub (Mac mini or DGX Spark)
  const hub = recommendHub(
    config,
    nodes.filter(isXiaoNode).length,
    nodes.filter((n) => n.role === 'ip-camera').length
  );
  nodes.push({
    id: 'mac-mini-hub',
    role: 'mac-mini-hub',
    xPercent: 86,
    yPercent: 78,
    coverageRadiusM: 0,
    protocol: 'Gigabit Ethernet',
    enclosure: 'Under-counter ventilated shelf',
    ...hubNodeDetails(hub),
  });

  return nodes;
}

/** Label, hardware and power of the hub node for a hub spec. */
export function hubNodeDetails(hub: MacMiniSpec): Pick<SensorNode, 'label' | 'hardwareStack' | 'powerDrawW'> {
  return hub.platform === 'dgx-spark'
    ? { label: 'DGX Spark Local AI Hub', hardwareStack: 'NVIDIA DGX Spark (GB10) + Sonoff ZBDongle-E (Thread OTBR)', powerDrawW: 140 }
    : { label: 'Mac mini Local AI Hub', hardwareStack: 'Apple Mac mini M4 + Sonoff ZBDongle-E (Thread OTBR)', powerDrawW: 18.0 };
}

/** "DGX Spark" or "Mac mini", for prose. */
export function hubShortName(hub: Pick<MacMiniSpec, 'platform'>): string {
  return hub.platform === 'dgx-spark' ? 'DGX Spark' : 'Mac mini';
}

/**
 * Monthly camera-AI and staffless gains. Planning heuristics, not promises:
 * revenue is approximated from footfall when no catalog is attached.
 */
export const VISION_ROI = {
  /** Share of visitors who buy, and their average basket. */
  conversion: 0.5,
  avgBasketUsd: 12,
  tradingDaysPerMonth: 26,
  /** Sales recovered by spotting empty shelves and queues from cameras. */
  shelfAndQueueGain: 0.005,
  /** Typical small-shop shrink, and the share camera checks recover. */
  shrinkRate: 0.015,
  shrinkRecovered: 0.3,
  /** Staffed hours per person per month, the share that can go unstaffed, and the hourly cost. */
  staffHoursPerMonth: 160,
  unstaffedShare: 0.25,
  hourlyStaffCostUsd: 15,
} as const;

export function estimateVisionGainUsd(config: SpaceConfigInput, cameraCount: number, hasDoorAccess: boolean): number {
  const r = VISION_ROI;
  const monthlyRevenue = config.targets.dailyFootfall * r.conversion * r.avgBasketUsd * r.tradingDaysPerMonth;
  let gain = 0;
  if (cameraCount > 0) gain += monthlyRevenue * r.shelfAndQueueGain;
  if (cameraCount > 0 && config.intents.lossPrevention) gain += monthlyRevenue * r.shrinkRate * r.shrinkRecovered;
  if (hasDoorAccess && config.intents.staffless) {
    gain += config.targets.staffCount * r.staffHoursPerMonth * r.unstaffedShare * r.hourlyStaffCostUsd;
  }
  return Math.round(gain);
}

export interface CalculationExtras {
  /** E-ink shelf labels to cost (one per SKU on a fixture). */
  eslTagCount?: number;
  /** Monthly gains from product-driven devices, computed by buildShopDesign. */
  monthlyRetailGainUsd?: number;
}

export function buildCalculationResult(
  config: SpaceConfigInput,
  customNodes?: SensorNode[],
  extras: CalculationExtras = {}
): CalculationResult {
  const rfProtocolRule = determineRfProtocol(config);

  const placed = customNodes ?? generateInitialNodes(config);
  const zoneNodes = placed.filter((n) => n.role === 'zone-mmwave');
  const entranceNodes = placed.filter((n) => n.role === 'entrance-counter');
  const envNodes = placed.filter((n) => n.role === 'atmosphere-env');
  const equipNodes = placed.filter((n) => n.role === 'equipment-ct');
  const cameraCount = placed.filter((n) => n.role === 'ip-camera').length;
  const jetsonCount = placed.filter((n) => n.role === 'vision-jetson').length;
  const doorNodes = placed.filter((n) => n.role === 'door-access');

  const xiaoNodeCount = placed.filter(isXiaoNode).length;
  const macMini = recommendHub(config, xiaoNodeCount, cameraCount);
  const isSpark = macMini.platform === 'dgx-spark';
  const hubName = hubShortName(macMini);
  // A designer's saved hub node keeps its position but follows the hub tier.
  const nodes = placed.map((n) => (n.role === 'mac-mini-hub' ? { ...n, ...hubNodeDetails(macMini) } : n));

  const bomItems: BomLineItem[] = [
    {
      sku: 'SEEED-XIAO-C6',
      name: 'Seeed Studio XIAO ESP32C6 (Wi-Fi 6 / Thread / Zigbee)',
      category: 'Edge Compute',
      quantity: xiaoNodeCount,
      unitPriceUsd: 5.5,
      totalUsd: +(xiaoNodeCount * 5.5).toFixed(2),
      notes: '1 controller per active spatial/equipment node',
    },
    {
      sku: isSpark ? 'NVIDIA-DGX-SPARK' : 'APPLE-MACMINI-M4',
      name: macMini.model,
      category: 'Central Hub',
      quantity: 1,
      unitPriceUsd: macMini.unitPriceUsd,
      totalUsd: macMini.unitPriceUsd,
      notes: `${macMini.ramGb}GB unified memory · ${macMini.storageGb >= 1000 ? `${macMini.storageGb / 1000}TB` : `${macMini.storageGb}GB`} SSD`,
    },
  ];

  if (jetsonCount > 0) {
    bomItems.push(
      {
        sku: 'NVIDIA-JETSON-ORIN-NANO-S',
        name: 'NVIDIA Jetson Orin Nano Super Developer Kit (8GB)',
        category: 'Edge Compute',
        quantity: jetsonCount,
        unitPriceUsd: 249,
        totalUsd: jetsonCount * 249,
        notes: `Up to ${CAMERAS_PER_JETSON} cameras each; an existing Jetson Nano 4GB can take 2`,
      },
      {
        sku: 'NVME-256-JETSON',
        name: '256GB M.2 NVMe SSD (Jetson model & clip cache)',
        category: 'Accessories & Power',
        quantity: jetsonCount,
        unitPriceUsd: 35,
        totalUsd: jetsonCount * 35,
        notes: 'Holds TensorRT engines and short event clips; clips are deleted after review',
      }
    );
  }

  if (cameraCount > 0) {
    const switches = Math.ceil((cameraCount + jetsonCount + 1) / 8);
    bomItems.push(
      {
        sku: 'CAM-RTSP-ONVIF-4MP',
        name: 'RTSP/ONVIF 4MP IP camera (PoE, or mains-powered Wi-Fi)',
        category: 'Sensors',
        quantity: cameraCount,
        unitPriceUsd: 65,
        totalUsd: cameraCount * 65,
        notes: 'Must stream locally over RTSP: no cloud-only or battery cameras',
      },
      {
        sku: 'POE-SWITCH-8P',
        name: '8-port Gigabit PoE+ switch',
        category: 'Accessories & Power',
        quantity: switches,
        unitPriceUsd: 95,
        totalUsd: switches * 95,
        notes: 'Cameras, Jetsons and hub on one isolated IoT VLAN with no internet route',
      }
    );
  }

  if (doorNodes.length > 0) {
    bomItems.push({
      sku: 'DOOR-ACCESS-KIT',
      name: 'Fail-safe maglock + exit button + door contact + QR/NFC reader',
      category: 'Sensors',
      quantity: doorNodes.length,
      unitPriceUsd: 180,
      totalUsd: doorNodes.length * 180,
      notes: 'Unlocks on power loss; the exit button also cuts lock power directly (fire exit)',
    });
  }

  if (config.intents.staffless) {
    bomItems.push({
      sku: 'KIOSK-SELF-CHECKOUT',
      name: 'Self-checkout kiosk: 15" touchscreen, product camera mount, card reader, speaker + mic',
      category: 'Edge Compute',
      quantity: 1,
      unitPriceUsd: 900,
      totalUsd: 900,
      notes: `Product recognition and voice help run on the ${hubName}`,
    });
  }

  if (rfProtocolRule.primaryProtocol === 'Thread (802.15.4)') {
    bomItems.push({
      sku: 'OTBR-USB-RCP',
      name: 'IEEE 802.15.4 Thread Border Router USB Dongle',
      category: 'Central Hub',
      quantity: 1,
      unitPriceUsd: 29,
      totalUsd: 29,
      notes: 'Flashed with OpenThread RCP firmware on Mac mini',
    });
  }

  if (zoneNodes.length > 0) {
    bomItems.push({
      sku: 'HLK-LD2410C-24G',
      name: 'HLK-LD2410C 24GHz mmWave Human Presence Radar',
      category: 'Sensors',
      quantity: zoneNodes.length,
      unitPriceUsd: 6.5,
      totalUsd: +(zoneNodes.length * 6.5).toFixed(2),
      notes: 'Static micro-motion seat occupancy detection',
    });
  }

  if (entranceNodes.length > 0) {
    bomItems.push({
      sku: 'TOF-EINK-KIT',
      name: 'VL53L4CD Dual ToF Counter + 4.2" E-Ink Seat Sign',
      category: 'Sensors',
      quantity: entranceNodes.length,
      unitPriceUsd: 38,
      totalUsd: +(entranceNodes.length * 38).toFixed(2),
      notes: 'Directional footfall & live entrance availability display',
    });
  }

  if (envNodes.length > 0) {
    bomItems.push({
      sku: 'SCD41-LUX-MIC',
      name: 'Sensirion SCD41 CO2 + VEML7700 Lux + I2S Acoustic Module',
      category: 'Sensors',
      quantity: envNodes.length,
      unitPriceUsd: 26,
      totalUsd: +(envNodes.length * 26).toFixed(2),
      notes: 'HVAC CO2 modulation, daylight harvesting, dB comfort',
    });
  }

  if (equipNodes.length > 0) {
    bomItems.push({
      sku: 'SCT013-ADXL345',
      name: 'SCT-013-030 30A Split-Core CT Clamp + ADXL345 Accelerometer',
      category: 'Sensors',
      quantity: equipNodes.length,
      unitPriceUsd: 18.5,
      totalUsd: +(equipNodes.length * 18.5).toFixed(2),
      notes: 'Non-invasive espresso pump & chiller cycle monitoring',
    });
  }

  const countRole = (role: SensorNode['role']) => nodes.filter((n) => n.role === role).length;
  const retailSensors: [SensorNode['role'], Omit<BomLineItem, 'quantity' | 'totalUsd'>][] = [
    ['chiller-temp', { sku: 'DS18B20-REED-KIT', name: 'Waterproof DS18B20 probe + magnetic door reed switch', category: 'Sensors', unitPriceUsd: 7, notes: 'Cold-chain temperature log & door-left-open alerts' }],
    ['shelf-weight', { sku: 'LOADCELL-HX711-KIT', name: '4× 20 kg load cells + HX711 amplifier', category: 'Sensors', unitPriceUsd: 14, notes: 'Live stock level on high-value shelves' }],
    ['people-counter', { sku: 'HLK-LD2450-24G', name: 'HLK-LD2450 24GHz multi-target tracking radar', category: 'Sensors', unitPriceUsd: 13, notes: 'Anonymous shopper positions for footfall heatmaps' }],
    ['lighting-control', { sku: 'DIM-0-10V-4CH', name: '4-channel 0–10 V dimming interface', category: 'Sensors', unitPriceUsd: 32, notes: 'Zone accent & daylight-linked dimming' }],
  ];
  for (const [role, item] of retailSensors) {
    const qty = countRole(role);
    if (qty > 0) bomItems.push({ ...item, quantity: qty, totalUsd: +(qty * item.unitPriceUsd).toFixed(2) });
  }
  const eslTags = extras.eslTagCount ?? 0;
  if (eslTags > 0) {
    bomItems.push({
      sku: 'ESL-EINK-29',
      name: '2.9" e-ink shelf price label (OpenEPaperLink-compatible)',
      category: 'Sensors',
      quantity: eslTags,
      unitPriceUsd: 12,
      totalUsd: +(eslTags * 12).toFixed(2),
      notes: 'One per SKU on a fixture; prices pushed from the hub',
    });
  }

  bomItems.push({
    sku: 'ENC-USBC-MOUNT',
    name: `Matte Concealed Enclosure + 5V USB-C PD Injector (${config.design.concealmentPreference})`,
    category: 'Accessories & Power',
    quantity: xiaoNodeCount,
    unitPriceUsd: 12,
    totalUsd: +(xiaoNodeCount * 12).toFixed(2),
    notes: `Color-matched to ${config.design.interiorStyle}`,
  });

  const hardwareSubtotalUsd = +bomItems
    .reduce((acc, item) => acc + item.totalUsd, 0)
    .toFixed(2);
  const installEstimateUsd = Math.round(
    180 +
      xiaoNodeCount * 35 +
      cameraCount * 45 + // mount, aim, set the RTSP sub-stream
      jetsonCount * 60 + // flash, enrol, load the TensorRT models
      (isSpark ? 300 : 0) +
      (config.intents.staffless ? 250 : 0) // kiosk + door commissioning and fire-exit test
  );
  const totalCapexUsd = +(hardwareSubtotalUsd + installEstimateUsd).toFixed(2);

  // ROI modeling grounded in seating capacity & footfall
  const monthlyEnergySavingsUsd = config.intents.adaptiveAtmosphere
    ? Math.round(config.dimensions.areaSqm * 1.45)
    : Math.round(config.dimensions.areaSqm * 0.45);

  const monthlyTurnoverGainUsd = config.intents.tableOccupancy
    ? Math.round(config.targets.dailyFootfall * 0.04 * 4.5 * 26)
    : Math.round(config.targets.dailyFootfall * 0.015 * 4.5 * 26);

  const monthlyEquipmentAvoidanceUsd = config.intents.equipmentHealth ? 85 : 0;
  const monthlyRetailGainUsd = Math.round(extras.monthlyRetailGainUsd ?? 0);
  const monthlyVisionGainUsd = estimateVisionGainUsd(config, cameraCount, doorNodes.length > 0);
  const monthlyTotalBenefitUsd =
    monthlyEnergySavingsUsd +
    monthlyTurnoverGainUsd +
    monthlyEquipmentAvoidanceUsd +
    monthlyRetailGainUsd +
    monthlyVisionGainUsd;

  const paybackMonths = Math.max(
    1.5,
    +(totalCapexUsd / Math.max(1, monthlyTotalBenefitUsd)).toFixed(1)
  );

  const roi: RoiEstimate = {
    hardwareSubtotalUsd,
    installEstimateUsd,
    totalCapexUsd,
    monthlyEnergySavingsUsd,
    monthlyTurnoverGainUsd,
    monthlyRetailGainUsd,
    monthlyVisionGainUsd,
    monthlyTotalBenefitUsd,
    paybackMonths,
  };

  const activeIntentsList: string[] = [];
  if (config.intents.tableOccupancy) activeIntentsList.push('table_occupancy');
  if (config.intents.queueForecasting) activeIntentsList.push('rush_hour_alert');
  if (config.intents.adaptiveAtmosphere) activeIntentsList.push('adaptive_lighting_sound');
  if (config.intents.equipmentHealth) activeIntentsList.push('equipment_health');
  if (cameraCount > 0) activeIntentsList.push('camera_vision');
  if (config.intents.staffless) activeIntentsList.push('staffless_operation');
  if (config.intents.lossPrevention) activeIntentsList.push('loss_prevention');

  const surroundingsText = buildSurroundingSummary(config);
  const styleSummary = `${config.design.interiorStyle} (${config.design.materialNotes})`;

  const storyboard: StoryboardScene[] = [
    {
      scene: 1,
      title: 'Morning Commuter Flow',
      timeOfDay: '07:45 AM · Peak Arrival',
      visual_prompt: `Wide architectural interior photograph of ${config.projectName}, a ${config.dimensions.areaSqm} sqm ${config.design.interiorStyle} space with ${config.design.materialNotes}, ${surroundingsText}, ${config.design.lightingFixture}, subtle e-ink seat availability screen by the entrance, ${config.targets.staffCount} staff moving smoothly behind the counter during morning rush, warm editorial photography, 35mm lens`,
      narration: `During the ${config.targets.peakWindow.toLowerCase()} window (~${config.targets.dailyFootfall} daily guests), ${xiaoNodeCount} concealed XIAO ESP32C6 nodes feed ${rfProtocolRule.primaryProtocol} occupancy telemetry to the ${hubName} to cue staff before queues build.`,
      hardware_callout: `${entranceNodes.length > 0 ? 'Entrance ToF + E-Ink Display' : 'Zone mmWave Nodes'} · ${config.design.concealmentPreference}`,
    },
    {
      scene: 2,
      title: 'Afternoon Focus Atmosphere',
      timeOfDay: '02:30 PM · Adaptive Comfort',
      visual_prompt: `Cozy afternoon architectural view inside ${config.projectName}, ${config.design.interiorStyle} interior with ${config.dimensions.seatingCapacity} seats comfortably spaced, ${config.design.lightingFixture} automatically dimmed to warm 2700K amber balancing ${config.surroundings.streetGlassGlare ? 'afternoon window glare' : 'indoor daylight'}, calm acoustic atmosphere, natural documentary photography`,
      narration: `As outdoor light and indoor CO2 shift, ambient sensors on the XIAO ESP32C6 nodes prompt the ${hubName} to balance lighting warmth, background audio gain, and ventilation automatically.`,
      hardware_callout: `${envNodes.length > 0 ? 'SCD41 CO2 + VEML7700 Lux' : `${hubName} Automation Rules`} · Local Privacy`,
    },
    {
      scene: 3,
      title: 'Behind-the-Scenes Spatial Radar & Hub',
      timeOfDay: 'Continuous · Invisible Infrastructure',
      visual_prompt: `Clean architectural cutaway diagram overlay on the ${config.design.interiorStyle} floorplan of ${config.projectName}, subtle translucent cobalt radar coverage arcs emanating from ${config.design.concealmentPreference.toLowerCase()} XIAO ESP32C6 micro-nodes linking wirelessly to ${isSpark ? 'a compact gold-mesh NVIDIA DGX Spark' : 'a brushed aluminum Mac mini'} tucked cleanly beneath the counter${cameraCount > 0 ? `, ${cameraCount} discreet ceiling cameras with soft field-of-view cones` : ''}, crisp technical visualization`,
      narration: `Every sensor stream stays 100% on-premise inside the ${macMini.model}, running Home Assistant, Mosquitto MQTT, and local inference${cameraCount > 0 ? `. ${cameraCount} cameras are analysed on ${jetsonCount} Jetson node${jetsonCount === 1 ? '' : 's'}, and no video leaves the shop.` : ' with zero cloud camera feeds.'}`,
      hardware_callout: `${macMini.model} · ${xiaoNodeCount} Edge Nodes`,
    },
  ];

  const visual4StoryPayload: Visual4StoryPayload = {
    project_name: config.projectName,
    target_studio: 'https://visual4story.aibyml.uk',
    space_profile: {
      area_sqm: config.dimensions.areaSqm,
      ceiling_height_m: config.dimensions.ceilingHeightM,
      seating_capacity: config.dimensions.seatingCapacity,
      interior_style: styleSummary,
      surroundings: surroundingsText,
    },
    ai_hardware_spec: {
      central_brain: macMini.model,
      edge_nodes: xiaoNodeCount,
      controller: `Seeed Studio XIAO ESP32C6 (${rfProtocolRule.primaryProtocol})`,
      rf_protocol: rfProtocolRule.channelPlan,
      active_intents: activeIntentsList,
    },
    visual4story_storyboard: storyboard,
  };

  return {
    nodes,
    xiaoNodeCount,
    cameraCount,
    jetsonCount,
    bomItems,
    macMini,
    rfProtocolRule,
    roi,
    visual4StoryPayload,
  };
}

/** ESPHome device name for a node; also its config file name (<name>.yaml). */
export function esphomeNodeName(node: Pick<SensorNode, 'id'>): string {
  return node.id.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
}

/** Nodes that run ESPHome (the hub, cameras, Jetsons and the ESL access point don't). */
export function esphomeNodes<T extends Pick<SensorNode, 'role'>>(nodes: T[]): T[] {
  return nodes.filter((n) => isXiaoNode(n) && n.role !== 'esl-gateway');
}

export function generateEsphomeYaml(node: SensorNode, protocol: RadioProtocol): string {
  const safeId = esphomeNodeName(node);
  // ESPHome reserves "/" in names (an error from 2027.7).
  node = { ...node, label: node.label.replace(/\s*\/\s*/g, ' - ') };
  const networkBlock =
    protocol === 'Thread (802.15.4)'
      ? `network:
  enable_ipv6: true   # OpenThread needs it

openthread:
  tlv: !secret thread_dataset_tlv
  channel: 25`
      : `wifi:
  ssid: !secret iot_wifi_ssid
  password: !secret iot_wifi_password
  power_save_mode: light`;

  const sensorBlock =
    node.role === 'zone-mmwave'
      ? `uart:
  id: ld2410_uart
  tx_pin: GPIO16
  rx_pin: GPIO17
  baud_rate: 256000

ld2410:
  uart_id: ld2410_uart

binary_sensor:
  - platform: ld2410
    has_target:
      name: "${node.label} Occupancy"
    has_moving_target:
      name: "${node.label} Moving"
    has_still_target:
      name: "${node.label} Seated"`
      : node.role === 'atmosphere-env'
      ? `i2c:
  sda: GPIO22
  scl: GPIO23
  scan: true

sensor:
  - platform: scd4x
    co2:
      name: "${node.label} CO2"
    temperature:
      name: "${node.label} Temp"
    humidity:
      name: "${node.label} Humidity"
  - platform: veml7700
    ambient_light:
      name: "${node.label} Lux"`
      : node.role === 'entrance-counter'
      ? `i2c:
  sda: GPIO22
  scl: GPIO23

sensor:
  - platform: vl53l0x
    name: "${node.label} Queue Distance"
    address: 0x29
    update_interval: 250ms`
      : node.role === 'chiller-temp'
      ? `one_wire:
  - platform: gpio
    pin: GPIO18

sensor:
  - platform: dallas_temp
    name: "${node.label}"
    update_interval: 30s

binary_sensor:
  - platform: gpio
    pin:
      number: GPIO19
      mode: INPUT_PULLUP
    name: "${node.label} Door Open"
    device_class: door
    filters:
      - delayed_on: 60s   # alert only if left open`
      : node.role === 'shelf-weight'
      ? `sensor:
  - platform: hx711
    name: "${node.label}"
    dout_pin: GPIO20
    clk_pin: GPIO21
    gain: 128
    update_interval: 10s
    unit_of_measurement: g
    filters:
      - calibrate_linear:
          - 0 -> 0          # replace with readings from your calibration weights
          - 100000 -> 1000`
      : node.role === 'people-counter'
      ? `uart:
  id: ld2450_uart
  tx_pin: GPIO16
  rx_pin: GPIO17
  baud_rate: 256000

ld2450:
  uart_id: ld2450_uart

sensor:
  - platform: ld2450
    target_count:
      name: "${node.label} People"`
      : node.role === 'lighting-control'
      ? `output:
  - platform: ledc
    pin: GPIO2
    id: dim_ch1
    frequency: 1000Hz

light:
  - platform: monochromatic
    output: dim_ch1
    name: "${node.label}"
    default_transition_length: 2s`
      : node.role === 'door-access'
      ? `# Fail-safe maglock: relay off = lock powered = locked. Power loss unlocks.
# Wire the exit button to cut lock power directly as well (fire exit); this
# input only tells the hub the door was released from inside.
switch:
  - platform: gpio
    pin: GPIO2
    id: door_release
    name: "\${node.label} Release"
    restore_mode: ALWAYS_OFF
    on_turn_on:
      - delay: 5s
      - switch.turn_off: door_release

binary_sensor:
  - platform: gpio
    pin:
      number: GPIO19
      mode: INPUT_PULLUP
    name: "\${node.label} Door Open"
    device_class: door
  - platform: gpio
    pin:
      number: GPIO20
      mode: INPUT_PULLUP
      inverted: true
    name: "\${node.label} Exit Button"
    on_press:
      - switch.turn_on: door_release`
      : node.role === 'esl-gateway'
      ? `# This node runs OpenEPaperLink access-point firmware, not ESPHome.
# Flash it from https://github.com/OpenEPaperLink/OpenEPaperLink and point
# its MQTT/HTTP integration at the hub's Home Assistant instance.`
      : `sensor:
  - platform: ct_clamp
    sensor: adc_ct_pin
    name: "${node.label} Current"
    update_interval: 5s
  - platform: adc
    id: adc_ct_pin
    pin: GPIO0`;

  return `# ESPHome Node Configuration — ${node.label}
# Hardware: ${node.hardwareStack}
# Mount: ${node.enclosure}

esphome:
  name: ${safeId}
  friendly_name: "${node.label}"

esp32:
  board: esp32-c6-devkitc-1
  variant: ESP32C6
  framework:
    type: esp-idf

${networkBlock}

# TLS to the hub's broker, which only accepts logged-in clients. The hub
# creates the login and certificate authority (esphome/secrets.yaml).
mqtt:
  broker: !secret macmini_mqtt_ip
  port: 8883
  username: xiao
  password: !secret mqtt_node_password
  client_id: ${safeId}
  certificate_authority: !secret mqtt_ca_cert
  topic_prefix: spatialforge/${safeId}

api:
  encryption:
    key: !secret esphome_api_key

ota:
  - platform: esphome
    password: !secret ota_password

# Reported to the hub (spatialforge/${safeId}/text_sensor/firmware/state) so the
# platform can show which firmware each node runs.
text_sensor:
  - platform: version
    name: "Firmware"
    hide_timestamp: true

${sensorBlock}
`;
}

export interface HubComposeOptions {
  /** Radio protocol of the XIAO nodes; Thread adds the border-router profile. */
  protocol?: RadioProtocol;
  /** Shown in the header, e.g. "proposal 1a2b… accepted 17 Nov 2026". */
  designRef?: string;
  /**
   * The starting stack in the repo (edge/docker-compose.yml): builds the agent
   * image from source and offers every optional profile.
   */
  starter?: boolean;
}

/**
 * The shop's hub stack (edge/docker-compose.yml). Same services and volume
 * names as the reference stack, so swapping it in keeps the hub's data —
 * including the edge-agent's credential. Secrets come from edge/.env.
 */
export function generateDockerComposeYaml(config: SpaceConfigInput, macMini: MacMiniSpec, opts: HubComposeOptions = {}): string {
  const includeOllama = opts.starter || macMini.ramGb >= 24 || config.intents.queueForecasting;
  // A DGX Spark runs its models in Docker on its own GPU, so Ollama is always on there.
  const sparkOllama = !opts.starter && macMini.platform === 'dgx-spark';
  const thread = opts.starter || opts.protocol === 'Thread (802.15.4)';
  const title = config.projectName.replace(/[\r\n]+/g, ' ');
  const agentImage = opts.starter
    ? `image: \${EDGE_AGENT_IMAGE:-shopdesign/edge-agent:local}
    build:
      context: ..
      dockerfile: apps/edge-agent/Dockerfile`
    : `image: \${EDGE_AGENT_IMAGE:-shopdesign/edge-agent:local}`;
  const header = opts.starter
    ? `# ShopDesign hub stack — the starting stack, before a design is accepted.
# Generated by @shopdesign/engine (generateDockerComposeYaml, starter: true):
# regenerate with \`npm run edge:compose\`, don't edit by hand.
#
#   cp .env.example .env    # PLATFORM_URL, ENROLLMENT_TOKEN, HUB_LAN_IP, Wi-Fi
#   docker compose up -d
#
# Once a design is accepted the edge-agent replaces this file with the shop's
# own stack; run \`docker compose up -d\` again to apply it. Other profiles:`
    : `# ShopDesign hub stack — ${title}
# Target hardware: ${macMini.model}${opts.designRef ? `\n# Design: ${opts.designRef}` : ''}
#
# Managed by the ShopDesign edge-agent: it rewrites this file when a new design
# is accepted. Put local settings in .env, not here. Apply with:
#   docker compose up -d`;

  return `${header}${thread ? '\n#   docker compose --profile thread up -d   # + Thread border router (Linux host only)' : ''}${includeOllama && !sparkOllama ? '\n#   docker compose --profile ollama up -d   # + containerised Ollama (Linux/NVIDIA hosts)' : ''}

name: shopdesign-edge

services:
  # Creates this hub's local secrets before anything else starts: MQTT logins
  # and TLS certificates, ESPHome keys, dashboard passwords (edge/secrets).
  # They never leave the hub. Runs again, harmlessly, on every \`up\`.
  edge-init:
    ${agentImage}
    user: "0:0"
    command: ["node", "agent.js", "init"]
    restart: "no"
    environment:
      HUB_LAN_IP: \${HUB_LAN_IP:-}
      IOT_WIFI_SSID: \${IOT_WIFI_SSID:-}
      IOT_WIFI_PASSWORD: \${IOT_WIFI_PASSWORD:-}
      THREAD_DATASET_TLV: \${THREAD_DATASET_TLV:-}
    volumes:
      - .:/edge

  # Reports to the platform and downloads this shop's configuration.
  edge-agent:
    ${agentImage}
    restart: unless-stopped
    environment:
      PLATFORM_URL: \${PLATFORM_URL:?Set PLATFORM_URL in .env}
      ENROLLMENT_TOKEN: \${ENROLLMENT_TOKEN:-}
      HUB_HARDWARE_MODEL: \${HUB_HARDWARE_MODEL:-}
      HUB_LAN_IP: \${HUB_LAN_IP:-}
      IOT_WIFI_SSID: \${IOT_WIFI_SSID:-}
      IOT_WIFI_PASSWORD: \${IOT_WIFI_PASSWORD:-}
      THREAD_DATASET_TLV: \${THREAD_DATASET_TLV:-}
      EDGE_ALLOW_HTTP: \${EDGE_ALLOW_HTTP:-false}
      MQTT_URL: mqtt://mosquitto:1883
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - edge-agent-data:/data
      - .:/edge
    depends_on:
      edge-init:
        condition: service_completed_successfully
      mosquitto:
        condition: service_started

  # Logins required. XIAO nodes connect over TLS on 8883; the plain listener
  # (1883) is only reachable inside this Docker network.
  mosquitto:
    image: eclipse-mosquitto:2.0
    restart: unless-stopped
    ports:
      - "8883:8883"
    volumes:
      - ./mosquitto/config:/mosquitto/config:ro
      - mosquitto-data:/mosquitto/data
    depends_on:
      edge-init:
        condition: service_completed_successfully

  # Connect its MQTT integration to host "mosquitto", port 1883, user
  # "homeassistant" (password in edge/secrets/local.json).
  homeassistant:
    image: ghcr.io/home-assistant/home-assistant:stable
    restart: unless-stopped
    ports:
      - "8123:8123"
    environment:
      TZ: \${TZ:-UTC}
    volumes:
      - hass-config:/config
    depends_on:
      - mosquitto

  # ESPHome Device Builder: builds and OTA-flashes the XIAO nodes in ./esphome.
  # Log in as "admin" (password in edge/secrets/services/esphome-dashboard.password).
  # The login comes from the environment, not command-line flags, so it never
  # shows in process listings. Only 6052 is published: its remote-build
  # listener (6055) stays unreachable from the LAN.
  esphome:
    image: ghcr.io/esphome/esphome:stable
    restart: unless-stopped
    entrypoint:
      - /bin/bash
      - -c
      - export ESPHOME_USERNAME=admin ESPHOME_PASSWORD="$$(cat /run/edge-secrets/esphome-dashboard.password)" && exec /entrypoint.sh dashboard /config
    ports:
      - "6052:6052"
    volumes:
      - ./esphome:/config
      - ./secrets/services:/run/edge-secrets:ro
    depends_on:
      edge-init:
        condition: service_completed_successfully

  # Only reachable from this computer and inside the Docker network.
  influxdb:
    image: influxdb:2.7
    restart: unless-stopped
    ports:
      - "127.0.0.1:8086:8086"
    environment:
      DOCKER_INFLUXDB_INIT_MODE: setup
      DOCKER_INFLUXDB_INIT_USERNAME: \${INFLUX_USER:-shopdesign}
      DOCKER_INFLUXDB_INIT_PASSWORD: \${INFLUX_PASSWORD:-change-me-please}
      DOCKER_INFLUXDB_INIT_ORG: shopdesign
      DOCKER_INFLUXDB_INIT_BUCKET: telemetry
    volumes:
      - influx-data:/var/lib/influxdb2

  # Log in as "admin" (password in edge/secrets/services/grafana-admin.password).
  grafana:
    image: grafana/grafana-oss:11.6.0
    restart: unless-stopped
    ports:
      - "3001:3000"
    environment:
      GF_SECURITY_ADMIN_PASSWORD__FILE: /run/edge-secrets/grafana-admin.password
    volumes:
      - grafana-data:/var/lib/grafana
      - ./secrets/services:/run/edge-secrets:ro
    depends_on:
      edge-init:
        condition: service_completed_successfully
      influxdb:
        condition: service_started
${
  thread
    ? `
  # Thread border router: needs USB passthrough of the RCP dongle and host
  # networking, so Linux hosts only. On a Mac mini use a standalone border router.
  otbr:
    profiles: ["thread"]
    image: openthread/otbr:latest
    restart: unless-stopped
    privileged: true
    network_mode: host
    devices:
      - \${THREAD_RCP_DEVICE:-/dev/ttyACM0}:/dev/ttyACM0
    command: --radio-url spinel+hdlc+uart:///dev/ttyACM0
`
    : ''
}${
  sparkOllama
    ? `
  # Local language models on the DGX Spark's GPU (DGX OS ships the NVIDIA
  # container toolkit): operations agent, kiosk assistant, clip summaries.
  ollama:
    image: ollama/ollama:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:11434:11434"   # no login of its own: this computer only
    environment:
      OLLAMA_KEEP_ALIVE: 24h
    volumes:
      - ollama-models:/root/.ollama
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]
`
    : includeOllama
    ? `
  # This design uses local forecasting. On a Mac mini run Ollama natively
  # (Docker on macOS has no Metal GPU) and set OLLAMA_URL in .env instead.
  ollama:
    profiles: ["ollama"]
    image: ollama/ollama:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:11434:11434"   # no login of its own: this computer only
    environment:
      OLLAMA_KEEP_ALIVE: 24h
    volumes:
      - ollama-models:/root/.ollama
`
    : ''
}
volumes:
  edge-agent-data:
  mosquitto-data:
  hass-config:
  influx-data:
  grafana-data:${includeOllama ? '\n  ollama-models:' : ''}
`;
}

/** The repo's starting stack, edge/docker-compose.yml (`npm run edge:compose`). */
export function generateStarterHubComposeYaml(): string {
  return generateDockerComposeYaml(
    { projectName: 'starter', intents: { queueForecasting: false } } as SpaceConfigInput,
    { model: '', ramGb: 0 } as MacMiniSpec,
    { starter: true }
  );
}
