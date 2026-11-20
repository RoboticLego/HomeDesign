export type LayoutType = 'open-plan' | 'partitioned';

export type InteriorStyle =
  | 'Minimalist Nordic'
  | 'Industrial Brick'
  | 'Warm Japandi'
  | 'Modern Co-working';

export type ConcealmentPreference =
  | 'Under-table mount'
  | 'Ceiling canopy'
  | 'Behind counter'
  | 'Wall sconce recess';

export type LightingFixtureType =
  | 'Warm pendant lights (2700K–3000K)'
  | 'Linear architectural track (tunable)'
  | 'Recessed studio downlights'
  | 'Mixed vintage Edison & ambient strips';

export type PeakWindowType =
  | '7:30–9:30 AM Morning Commuters'
  | '12:00–2:30 PM Lunch & Afternoon Laptops'
  | 'Dual Peak (Morning Rush + Afternoon Focus)'
  | 'All-Day Co-working & Evening Events';

export interface SpaceDimensions {
  areaSqm: number;
  ceilingHeightM: number;
  layoutType: LayoutType;
  seatingCapacity: number;
  floorplanImageUrl: string | null;
}

export interface ConfigurationIntents {
  tableOccupancy: boolean;
  queueForecasting: boolean;
  adaptiveAtmosphere: boolean;
  equipmentHealth: boolean;
  /**
   * Camera AI (Phase 5): RTSP cameras analysed on Jetson nodes — footfall,
   * queues and empty-shelf detection. Optional so older saved configs still load.
   */
  cameraVision?: boolean;
  /**
   * Staffless hours: app/QR door access, self-checkout kiosk and remote help.
   * Implies camera vision and a DGX Spark hub.
   */
  staffless?: boolean;
  /** Pick-vs-paid checks across cameras, queued for a human to review. Implies camera vision. */
  lossPrevention?: boolean;
}

export interface ServingTargets {
  dailyFootfall: number;
  peakWindow: PeakWindowType;
  staffCount: number;
}

export interface SurroundingsEnvironment {
  streetGlassGlare: boolean;
  denseWifiCongestion: boolean;
  noisyStreetTraffic: boolean;
  quietResidential: boolean;
}

export interface InteriorDesignSpec {
  interiorStyle: InteriorStyle;
  materialNotes: string;
  lightingFixture: LightingFixtureType;
  concealmentPreference: ConcealmentPreference;
}

export interface SpaceConfigInput {
  id: string;
  projectName: string;
  spaceType: string;
  dimensions: SpaceDimensions;
  intents: ConfigurationIntents;
  targets: ServingTargets;
  surroundings: SurroundingsEnvironment;
  design: InteriorDesignSpec;
}

export type NodeRole =
  | 'zone-mmwave'
  | 'entrance-counter'
  | 'atmosphere-env'
  | 'equipment-ct'
  /** The shop's central AI hub — a Mac mini or a DGX Spark (the id predates the Spark tier). */
  | 'mac-mini-hub'
  // Product-driven devices (Phase 2)
  | 'shelf-weight'
  | 'chiller-temp'
  | 'people-counter'
  | 'lighting-control'
  | 'esl-gateway'
  // Camera AI & staffless operation (Phase 5)
  | 'ip-camera'
  | 'vision-jetson'
  | 'door-access';

export type RadioProtocol = 'Thread (802.15.4)' | 'Wi-Fi 6 (802.11ax)' | 'Gigabit Ethernet';

export interface SensorNode {
  id: string;
  label: string;
  role: NodeRole;
  xPercent: number;
  yPercent: number;
  coverageRadiusM: number;
  protocol: RadioProtocol;
  enclosure: string;
  hardwareStack: string;
  powerDrawW: number;
}

export interface BomLineItem {
  sku: string;
  name: string;
  category: 'Edge Compute' | 'Central Hub' | 'Sensors' | 'Accessories & Power' | 'Fixtures & Shelving';
  quantity: number;
  unitPriceUsd: number;
  totalUsd: number;
  notes: string;
}

export type HubPlatform = 'mac-mini' | 'dgx-spark';

/** The shop's central AI hub. Named MacMiniSpec before the DGX Spark tier existed. */
export interface MacMiniSpec {
  /** Omitted in plans saved before the DGX Spark tier: treat as 'mac-mini'. */
  platform?: HubPlatform;
  model: string;
  chip: string;
  ramGb: number;
  storageGb: number;
  unitPriceUsd: number;
  workloads: string[];
  rationale: string;
}

export type HubSpec = MacMiniSpec;

export interface RoiEstimate {
  hardwareSubtotalUsd: number;
  installEstimateUsd: number;
  totalCapexUsd: number;
  monthlyEnergySavingsUsd: number;
  monthlyTurnoverGainUsd: number;
  /** Spoilage, stock-out, conversion and repricing gains from product-driven devices. */
  monthlyRetailGainUsd: number;
  /** Camera AI and staffless gains: staffed hours saved, shrink and empty shelves avoided. */
  monthlyVisionGainUsd: number;
  monthlyTotalBenefitUsd: number;
  paybackMonths: number;
}

export interface StoryboardScene {
  scene: number;
  title: string;
  timeOfDay: string;
  visual_prompt: string;
  narration: string;
  hardware_callout: string;
}

export interface Visual4StoryPayload {
  project_name: string;
  target_studio: string;
  space_profile: {
    area_sqm: number;
    ceiling_height_m: number;
    seating_capacity: number;
    interior_style: string;
    surroundings: string;
  };
  ai_hardware_spec: {
    central_brain: string;
    edge_nodes: number;
    controller: string;
    rf_protocol: string;
    active_intents: string[];
  };
  visual4story_storyboard: StoryboardScene[];
}

export interface CalculationResult {
  nodes: SensorNode[];
  xiaoNodeCount: number;
  /** RTSP cameras and the Jetson nodes that analyse them. */
  cameraCount: number;
  jetsonCount: number;
  bomItems: BomLineItem[];
  macMini: MacMiniSpec;
  rfProtocolRule: {
    primaryProtocol: RadioProtocol;
    channelPlan: string;
    reason: string;
  };
  roi: RoiEstimate;
  visual4StoryPayload: Visual4StoryPayload;
}

export interface SpacePreset {
  id: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string;
  config: SpaceConfigInput;
}

// ---------------------------------------------------------------- Phase 2: products, layout, merchandising

export type Temperature = 'ambient' | 'chilled' | 'frozen';

export type FixtureType =
  | 'wall-shelf'
  | 'gondola'
  | 'display-table'
  | 'chiller'
  | 'freezer'
  | 'pastry-case'
  | 'hanging-rail'
  | 'counter-display'
  | 'checkout'
  | 'window-display';

/** One product line from the retailer's catalog (CSV import or API). */
export interface ProductInput {
  sku?: string;
  name: string;
  category: string;
  unitPriceUsd?: number;
  monthlyUnits?: number;
  /** Free text from the retailer ("fridge", "rail", "shelf") or a FixtureType. */
  fixtureNeed?: string;
  isBestSeller?: boolean;
  temperature?: Temperature;
}

/** How a category behaves in the plan. */
export type CategoryRole = 'cold' | 'hero' | 'impulse' | 'core';

export interface CategorySummary {
  category: string;
  skuCount: number;
  monthlyUnits: number;
  monthlyRevenueUsd: number;
  revenueShare: number;
  avgUnitPriceUsd: number;
  bestSellers: number;
  temperature: Temperature;
  fixtureType: FixtureType;
  highValue: boolean;
  role: CategoryRole;
}

export type ZoneKind = 'entrance' | 'checkout' | 'feature' | 'destination' | 'sales' | 'seating' | 'service';

/** Rectangles are in percent of the floor canvas (0–100 on both axes, drawn at 16:10). */
export interface LayoutZone {
  id: string;
  name: string;
  kind: ZoneKind;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Fixture {
  id: string;
  type: FixtureType;
  label: string;
  zoneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShopLayout {
  zones: LayoutZone[];
  fixtures: Fixture[];
  /** Intended customer route, entrance to checkout. */
  circulation: { x: number; y: number }[];
}

export interface MerchAssignment {
  category: string;
  fixtureId: string;
  skuCount: number;
  reason: string;
}

export interface MerchandisingPlan {
  assignments: MerchAssignment[];
  /** Categories with no compatible fixture in the layout. */
  unassigned: string[];
}

/** Which product-driven device systems to include. */
export interface RetailOptions {
  coldChain: boolean;
  stockMonitoring: boolean;
  footfallHeatmap: boolean;
  lightingControl: boolean;
  electronicShelfLabels: boolean;
}

export interface ShopDesign {
  categories: CategorySummary[];
  layout: ShopLayout;
  merchandising: MerchandisingPlan;
  retailOptions: RetailOptions;
  devicePlan: CalculationResult;
  fixtureBom: BomLineItem[];
  costs: {
    fixturesUsd: number;
    fixtureInstallUsd: number;
    devicesUsd: number;
    deviceInstallUsd: number;
    totalUsd: number;
  };
  warnings: string[];
}
