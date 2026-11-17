import { z } from 'zod';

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
  role: z.enum(['zone-mmwave', 'entrance-counter', 'atmosphere-env', 'equipment-ct', 'mac-mini-hub']),
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  coverageRadiusM: z.number().nonnegative(),
  protocol: z.enum(['Thread (802.15.4)', 'Wi-Fi 6 (802.11ax)', 'Gigabit Ethernet']),
  enclosure: z.string(),
  hardwareStack: z.string(),
  powerDrawW: z.number().nonnegative(),
});
