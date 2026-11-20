import { SpacePreset } from '@shopdesign/engine';

export const SPACE_PRESETS: SpacePreset[] = [
  {
    id: 'nordic-corner-roasters',
    title: 'Nordic Corner Roasters',
    subtitle: 'Neighborhood specialty coffee shop with south-facing street glass and morning rush traffic.',
    thumbnailUrl: '/images/preset_boutique_cafe_1794567192636.jpg',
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
    thumbnailUrl: '/images/preset_coworking_lounge_1794567193338.jpg',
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

/**
 * "02. Autonomous shop concepts": staffless blueprints that use the Phase 5
 * engine settings (camera AI, staffless, DGX Spark hub). The edge vision stack
 * that runs them on site is still being built (plan_02.md 5.2–5.4).
 */
export const AUTONOMOUS_PRESETS: SpacePreset[] = [
  {
    id: 'stayover-24h-market',
    title: 'Stayover 24h Self-Service Market',
    subtitle:
      'Lobby mini-market for a mid-range hotel or student hostel: snacks, drinks and essentials around the clock. Guests unlock the door with a key card or QR code, scan at a kiosk and charge it to their room. No one at the till.',
    thumbnailUrl: '/images/concept_hotel_hostel_selfservice.svg',
    config: {
      id: 'stayover-24h-market',
      projectName: 'Stayover 24h Self-Service Market',
      spaceType: 'Self-Service Mini-Market (Hotel / Student Hostel)',
      dimensions: {
        areaSqm: 45,
        ceilingHeightM: 2.9,
        layoutType: 'open-plan',
        seatingCapacity: 6,
        floorplanImageUrl: null,
      },
      intents: {
        tableOccupancy: false,
        queueForecasting: false,
        adaptiveAtmosphere: true,
        equipmentHealth: true,
        cameraVision: true,
        staffless: true,
        lossPrevention: true,
      },
      targets: {
        dailyFootfall: 140,
        peakWindow: 'Dual Peak (Morning Rush + Afternoon Focus)',
        staffCount: 0,
      },
      surroundings: {
        streetGlassGlare: false,
        denseWifiCongestion: true,
        noisyStreetTraffic: false,
        quietResidential: true,
      },
      design: {
        interiorStyle: 'Minimalist Nordic',
        materialNotes: 'Glass-door fridges, oak shelving, self-checkout kiosk by the door, lockable in-room cabinets',
        lightingFixture: 'Recessed studio downlights',
        concealmentPreference: 'Ceiling canopy',
      },
    },
  },
  {
    id: 'autobyte-robotic-kitchen',
    title: 'AutoByte Robotic Fast-Food Kitchen',
    subtitle:
      'Autonomous fast-food shop: customers order at a kiosk or by phone, a robotic cooking cell makes burgers and fries, and orders go into heated pickup lockers. One remote operator watches several sites. Hardware estimate covers sensors, cameras and hub; the robot cell is quoted separately by a kitchen-robotics supplier.',
    thumbnailUrl: '/images/concept_robotic_fastfood.svg',
    config: {
      id: 'autobyte-robotic-kitchen',
      projectName: 'AutoByte Robotic Fast-Food Kitchen',
      spaceType: 'Robotic Fast-Food Kitchen',
      dimensions: {
        areaSqm: 60,
        ceilingHeightM: 3.4,
        layoutType: 'partitioned',
        seatingCapacity: 12,
        floorplanImageUrl: null,
      },
      intents: {
        tableOccupancy: false,
        queueForecasting: true,
        adaptiveAtmosphere: false,
        equipmentHealth: true,
        cameraVision: true,
        staffless: true,
        lossPrevention: false,
      },
      targets: {
        dailyFootfall: 420,
        peakWindow: '12:00–2:30 PM Lunch & Afternoon Laptops',
        staffCount: 0,
      },
      surroundings: {
        streetGlassGlare: true,
        denseWifiCongestion: true,
        noisyStreetTraffic: true,
        quietResidential: false,
      },
      design: {
        interiorStyle: 'Industrial Brick',
        materialNotes: 'Stainless robot cell behind glass, order kiosks, heated pickup lockers, quick-service counter seating',
        lightingFixture: 'Recessed studio downlights',
        concealmentPreference: 'Behind counter',
      },
    },
  },
];

export const DEFAULT_CUSTOM_CONFIG = SPACE_PRESETS[0].config;
