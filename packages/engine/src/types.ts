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
  | 'mac-mini-hub';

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
  category: 'Edge Compute' | 'Central Hub' | 'Sensors' | 'Accessories & Power';
  quantity: number;
  unitPriceUsd: number;
  totalUsd: number;
  notes: string;
}

export interface MacMiniSpec {
  model: string;
  chip: string;
  ramGb: number;
  storageGb: number;
  unitPriceUsd: number;
  workloads: string[];
  rationale: string;
}

export interface RoiEstimate {
  hardwareSubtotalUsd: number;
  installEstimateUsd: number;
  totalCapexUsd: number;
  monthlyEnergySavingsUsd: number;
  monthlyTurnoverGainUsd: number;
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
