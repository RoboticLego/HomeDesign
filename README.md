# SpatialForge

**Spatial hardware configurator for XIAO ESP32C6 + Apple Mac mini smart spaces.**

SpatialForge turns a description of a physical space (a café, a co-working lounge) into a sensor plan: where the edge nodes go, the bill of materials, the Mac mini to run it, a payback estimate, and ready-to-flash config files. It also writes a storyboard payload for [Visual4Story](https://visual4story.aibyml.uk), so the same config can be turned into narrative visuals of the space.

> **Status:** preliminary / early prototype. Prices, ROI coefficients and hardware choices in the engine are planning heuristics, not quotes.

---

## What it does

| View | Purpose |
|---|---|
| **Overview** | Pick a preset space or start from scratch. |
| **Space Wizard** | 4 steps: Dimensions & Layout → Automation Intents → Targets & RF Environment → Design & Concealment. |
| **Studio** | Drag-and-drop floorplan editor for sensor nodes, live hardware BOM table and ROI summary. |
| **Visual4Story Bridge** | Generates a 3-scene storyboard JSON (visual prompts, narration, hardware callouts) for Visual4Story. |
| **Export Bundle** | Downloads one JSON file with the config, BOM, Mac mini spec, ROI, Visual4Story payload, a `docker-compose.yml` for the hub, and an ESPHome YAML for each edge node. |

### Automation intents → hardware

| Intent | Edge node | Sensor stack |
|---|---|---|
| Table occupancy | `zone-mmwave` (1 per ~15 m² partitioned / ~19 m² open-plan) | XIAO ESP32C6 + HLK-LD2410C 24 GHz mmWave |
| Queue forecasting | `entrance-counter` | XIAO ESP32C6 + dual VL53L4CD ToF + e-ink seat display |
| Adaptive atmosphere | `atmosphere-env` (2 nodes above 150 m²) | XIAO ESP32C6 + SCD41 CO₂ + VEML7700 lux + I²S mic |
| Equipment health | `equipment-ct` | XIAO ESP32C6 + SCT-013 CT clamp + ADXL345 vibration |
| *(always)* | `mac-mini-hub` | Mac mini running Home Assistant, Mosquitto MQTT, local LLM via Ollama |

### Engine rules (`src/engine/spatialEngine.ts`)

- **RF protocol:** Thread (802.15.4) with a USB border router on the Mac mini when there's dense Wi-Fi congestion or the area is over 130 m². Otherwise Wi-Fi 6 with Target Wake Time on an isolated IoT VLAN.
- **Mac mini tier:**
  - M4 16 GB for simple, deterministic automation.
  - M4 24 GB when there are 3 or more intents, queue forecasting is on, or the area is at least 110 m².
  - M4 Pro 24 GB when queue forecasting is on *and* the space is large (≥ 160 m²), all 4 intents are on, or there are 10 or more nodes.
- **ROI:** energy savings scale with area, table-turnover gain scales with daily footfall, plus a flat amount for avoided equipment failures. Payback = total capex ÷ monthly benefit.

### Presets

- **Nordic Corner Roasters:** 75 m² open-plan boutique coffee shop, Warm Japandi, dual peak.
- **Birchwork Co-working Lounge:** 240 m² partitioned co-working space, Minimalist Nordic, all-day occupancy.

---

## Tech stack

React 19 · TypeScript · Vite · Tailwind CSS v4 · lucide-react · motion

The project was scaffolded from Google AI Studio, which is why `@google/genai` and `express` are listed as dependencies and `GEMINI_API_KEY` is in `.env.example`. **No code calls Gemini yet.** All calculations run deterministically in the browser.

## Getting started

**Prerequisites:** Node.js 20+

```bash
npm install
cp .env.example .env.local   # optional for now; set GEMINI_API_KEY when AI features land
npm run dev                  # http://localhost:3000
```

| Script | Description |
|---|---|
| `npm run dev` | Dev server on port 3000 (`0.0.0.0`) |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm run clean` | Remove `dist/` |

## Project structure

```
src/
├── App.tsx                      # View routing, state, export bundle
├── main.tsx / index.css
├── types/spaceConfig.ts         # Input config, nodes, BOM, ROI, Visual4Story types
├── data/presets.ts              # Preset spaces
├── engine/spatialEngine.ts      # Node placement, RF, Mac mini, BOM, ROI, ESPHome & Docker YAML
├── assets/images/               # Preset & hardware imagery
└── components/
    ├── TopBar.tsx
    ├── PresetsOverview.tsx
    ├── wizard/SpaceWizard.tsx
    └── studio/
        ├── SpaceStudio.tsx
        ├── FloorplanEditor.tsx
        ├── HardwareBomTable.tsx
        └── Visual4StoryBridge.tsx
```

## Roadmap (tentative)

- [ ] Use Gemini for floorplan image analysis and storyboard copy
- [ ] Persist projects (local storage / backend)
- [ ] Use floorplan image upload (`floorplanImageUrl`) as the editor background
- [ ] Make BOM pricing and ROI coefficients configurable
- [ ] Add unit tests for `spatialEngine`
- [ ] Rename the npm package from `react-example`

## License

TBD
