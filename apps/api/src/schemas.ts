import { z } from 'zod';
import { FIXTURE_TYPES, type FixtureType } from '@shopdesign/engine';

// Runtime mirror of @shopdesign/engine SpaceConfigInput.
export const SpaceConfigSchema = z.object({
  id: z.string(),
  projectName: z.string().min(1),
  spaceType: z.string(),
  dimensions: z.object({
    areaSqm: z.number().positive(),
    ceilingHeightM: z.number().positive(),
    layoutType: z.enum(['open-plan', 'partitioned']),
    seatingCapacity: z.number().int().nonnegative(),
    floorplanImageUrl: z.string().nullable(),
  }),
  intents: z.object({
    tableOccupancy: z.boolean(),
    queueForecasting: z.boolean(),
    adaptiveAtmosphere: z.boolean(),
    equipmentHealth: z.boolean(),
    cameraVision: z.boolean().optional(),
    staffless: z.boolean().optional(),
    lossPrevention: z.boolean().optional(),
  }),
  targets: z.object({
    dailyFootfall: z.number().int().nonnegative(),
    peakWindow: z.enum([
      '7:30–9:30 AM Morning Commuters',
      '12:00–2:30 PM Lunch & Afternoon Laptops',
      'Dual Peak (Morning Rush + Afternoon Focus)',
      'All-Day Co-working & Evening Events',
    ]),
    staffCount: z.number().int().nonnegative(),
  }),
  surroundings: z.object({
    streetGlassGlare: z.boolean(),
    denseWifiCongestion: z.boolean(),
    noisyStreetTraffic: z.boolean(),
    quietResidential: z.boolean(),
  }),
  design: z.object({
    interiorStyle: z.enum([
      'Minimalist Nordic',
      'Industrial Brick',
      'Warm Japandi',
      'Modern Co-working',
    ]),
    materialNotes: z.string(),
    lightingFixture: z.enum([
      'Warm pendant lights (2700K–3000K)',
      'Linear architectural track (tunable)',
      'Recessed studio downlights',
      'Mixed vintage Edison & ambient strips',
    ]),
    concealmentPreference: z.enum([
      'Under-table mount',
      'Ceiling canopy',
      'Behind counter',
      'Wall sconce recess',
    ]),
  }),
});

export const SensorNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  role: z.enum([
    'zone-mmwave', 'entrance-counter', 'atmosphere-env', 'equipment-ct', 'mac-mini-hub',
    'shelf-weight', 'chiller-temp', 'people-counter', 'lighting-control', 'esl-gateway',
    'ip-camera', 'vision-jetson', 'door-access',
  ]),
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  coverageRadiusM: z.number().nonnegative(),
  protocol: z.enum(['Thread (802.15.4)', 'Wi-Fi 6 (802.11ax)', 'Gigabit Ethernet']),
  enclosure: z.string(),
  hardwareStack: z.string(),
  powerDrawW: z.number().nonnegative(),
});

const Pct = z.number().min(0).max(100);

export const ShopLayoutSchema = z.object({
  zones: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        name: z.string().min(1).max(60),
        kind: z.enum(['entrance', 'checkout', 'feature', 'destination', 'sales', 'seating', 'service']),
        x: Pct, y: Pct, w: Pct, h: Pct,
      })
    )
    .max(30),
  fixtures: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        type: z.enum(FIXTURE_TYPES as [FixtureType, ...FixtureType[]]),
        label: z.string().min(1).max(80),
        zoneId: z.string().min(1).max(60),
        x: Pct, y: Pct, w: Pct, h: Pct,
      })
    )
    .max(200),
  circulation: z.array(z.object({ x: Pct, y: Pct })).max(50),
});

export const MerchandisingSchema = z.object({
  assignments: z
    .array(
      z.object({
        category: z.string().min(1).max(80),
        fixtureId: z.string().min(1).max(60),
        skuCount: z.number().int().nonnegative().max(10000),
        reason: z.string().max(300),
      })
    )
    .max(1000),
  unassigned: z.array(z.string().max(80)).max(500),
});

export const RetailOptionsSchema = z
  .object({
    coldChain: z.boolean(),
    stockMonitoring: z.boolean(),
    footfallHeatmap: z.boolean(),
    lightingControl: z.boolean(),
    electronicShelfLabels: z.boolean(),
  })
  .partial();

export const ProductSchema = z.object({
  sku: z.string().max(60).optional(),
  name: z.string().min(1).max(200),
  category: z.string().min(1).max(80),
  unitPriceUsd: z.number().nonnegative().max(1_000_000).optional(),
  monthlyUnits: z.number().int().nonnegative().max(10_000_000).optional(),
  fixtureNeed: z.string().max(60).optional(),
  isBestSeller: z.boolean().default(false),
  temperature: z.enum(['ambient', 'chilled', 'frozen']).optional(),
});
