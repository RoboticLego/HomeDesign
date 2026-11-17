import { SpacePreset } from '../types/spaceConfig';

export const SPACE_PRESETS: SpacePreset[] = [
  {
    id: 'nordic-corner-roasters',
    title: 'Nordic Corner Roasters',
    subtitle: 'Neighborhood specialty coffee shop with south-facing street glass and morning rush traffic.',
    thumbnailUrl: '/src/assets/images/preset_boutique_cafe_1794567192636.jpg',
    config: {
      id: 'nordic-corner-roasters',
      projectName: 'Nordic Corner Roasters',
      spaceType: 'Boutique Coffee Shop',
      dimensions: {
        areaSqm: 75,
        ceilingHeightM: 3.2,
        layoutType: 'open-plan',
        seatingCapacity: 28,
        floorplanImageUrl: null,
      },
      intents: {
        tableOccupancy: true,
        queueForecasting: true,
        adaptiveAtmosphere: true,
        equipmentHealth: false,
      },
      targets: {
        dailyFootfall: 260,
        peakWindow: 'Dual Peak (Morning Rush + Afternoon Focus)',
        staffCount: 4,
      },
      surroundings: {
        streetGlassGlare: true,
        denseWifiCongestion: true,
        noisyStreetTraffic: false,
        quietResidential: false,
      },
      design: {
        interiorStyle: 'Warm Japandi',
        materialNotes: 'Pale oak tables, limewash walls, linen pendant shades',
        lightingFixture: 'Warm pendant lights (2700K–3000K)',
        concealmentPreference: 'Under-table mount',
      },
    },
  },
  {
    id: 'birchwork-coworking-lounge',
    title: 'Birchwork Co-working Lounge',
    subtitle: 'Open collaborative workspace with partitioned focus booths, acoustic baffles, and all-day occupancy.',
    thumbnailUrl: '/src/assets/images/preset_coworking_lounge_1794567193338.jpg',
    config: {
      id: 'birchwork-coworking-lounge',
      projectName: 'Birchwork Co-working Lounge',
      spaceType: 'Co-working & Studio Lounge',
      dimensions: {
        areaSqm: 240,
        ceilingHeightM: 4.1,
        layoutType: 'partitioned',
        seatingCapacity: 72,
        floorplanImageUrl: null,
      },
      intents: {
        tableOccupancy: true,
        queueForecasting: false,
        adaptiveAtmosphere: true,
        equipmentHealth: true,
      },
      targets: {
        dailyFootfall: 185,
        peakWindow: 'All-Day Co-working & Evening Events',
        staffCount: 6,
      },
      surroundings: {
        streetGlassGlare: true,
        denseWifiCongestion: true,
        noisyStreetTraffic: true,
        quietResidential: false,
      },
      design: {
        interiorStyle: 'Minimalist Nordic',
        materialNotes: 'Birch communal desks, acoustic felt ceiling baffles, polished concrete',
        lightingFixture: 'Linear architectural track (tunable)',
        concealmentPreference: 'Ceiling canopy',
      },
    },
  },
];

export const DEFAULT_CUSTOM_CONFIG = SPACE_PRESETS[0].config;
