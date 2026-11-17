# SpatialForge

**A platform where designers subscribe to help retailers design smarter shops — layout, merchandising, and a built-in network of smart devices (XIAO ESP32C6) run by an on-site AI computer.**

Retailers post a brief describing their space, goals and the products they sell. Designers answer with a proposal that covers three layers: the **physical layout**, the **product/merchandising plan**, and the **device & AI plan**. Once a proposal is accepted, the platform generates the hardware list and the edge configuration for the shop.

The device-planning core started as the SpatialForge configurator: it turns a description of a physical space (a café, a co-working lounge) into a sensor plan: where the edge nodes go, the bill of materials, the Mac mini to run it, a payback estimate, and ready-to-flash config files. It also writes a storyboard payload for [Visual4Story](https://visual4story.aibyml.uk), so the same config can be turned into narrative visuals of the space.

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

### Engine rules (`packages/engine/src/spatialEngine.ts`)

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

## Architecture

```
Cloud platform (docker-compose.yml)              Each shop (edge/docker-compose.yml)
┌─────────┐   ┌─────────┐   ┌──────────┐          ┌────────────────────────────────┐
│ web     │──▶│ api     │──▶│ db       │          │ AI computer (e.g. Mac mini)    │
│ nginx + │   │ Node/TS │   │ Postgres │          │ Mosquitto · Home Assistant ·   │
│ React   │   │ Express │   └──────────┘          │ ESPHome · InfluxDB · Grafana · │
└─────────┘   │         │──▶ storage (S3,         │ Ollama · Thread border router  │
              └─────────┘    SeaweedFS)           └──────────────▲─────────────────┘
                   ▲                                             │ MQTT
                   └──── edge-agent (planned) ◀──────── XIAO ESP32C6 nodes
```

| Path | What it is |
|---|---|
| `apps/web` | React 19 + Vite + Tailwind v4 UI (wizard, floorplan studio, Visual4Story bridge) |
| `apps/api` | Express 5 API, Postgres via `pg`, request validation with `zod`, SQL migrations run on startup |
| `packages/engine` | Shared `@shopdesign/engine`: node placement, RF choice, hub sizing, BOM/ROI, ESPHome + hub compose generation |
| `edge/` | Reference Docker stack for a shop's on-site AI hub |
| `infra/` | Config for local infrastructure (SeaweedFS S3 credentials) |

## Getting started

**Prerequisites:** Node.js 22+, Docker with Compose.

### Run everything in Docker

```bash
docker compose up --build
```

- App: http://localhost:8080
- API: http://localhost:8080/api (also exposed directly on :4000)
- Postgres: localhost:5432 · S3 storage: localhost:8333

### Local development (hot reload)

```bash
npm install
cp .env.example .env
npm run db:up        # Postgres + storage in Docker
npm run dev:api      # http://localhost:4000 (applies migrations on start)
npm run dev:web      # http://localhost:3000, proxies /api to :4000
```

| Script | Description |
|---|---|
| `npm run dev:web` / `dev:api` | Dev servers |
| `npm run build` | Production build of web + api |
| `npm run lint` | Type-check all workspaces |
| `npm run migrate -w @shopdesign/api` | Apply DB migrations manually |

## API (v0, no auth yet)

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Liveness + DB check |
| `POST /api/users` · `GET /api/users/:id` | Retailer / designer / admin accounts |
| `POST /api/shops` · `GET /api/shops?ownerId=` · `GET /api/shops/:id` | Retailer shops |
| `POST /api/shops/:id/products` · `GET /api/shops/:id/products` | Product catalog (bulk insert) |
| `POST /api/briefs` · `GET /api/briefs?status=open` · `GET /api/briefs/:id` | Briefs and the designer brief board |
| `PATCH /api/briefs/:id/status` | draft → open → in_progress → closed |
| `GET /api/briefs/:id/device-plan` | Engine-generated nodes, BOM, hub spec, ROI, ESPHome + hub compose |
| `POST /api/briefs/:id/proposals` · `GET /api/briefs/:id/proposals` | Designer proposals (layout, merchandising, device plan, quote) |
| `POST /api/proposals/:id/accept` | Accept a proposal; its devices become the shop's planned devices |
| `POST /api/engine/calculate` | Stateless device-plan preview |

Schema: `apps/api/migrations/001_init.sql` (users, designer_subscriptions, shops, products, briefs, proposals, edge_hubs, devices).

## Roadmap (tentative)

- [ ] Authentication and roles (retailer owns shop, designer needs an active subscription)
- [ ] Stripe Billing for designer subscriptions
- [ ] Wire the web UI to the API (save briefs, brief board, proposal editor)
- [ ] Product and merchandising steps in the brief wizard
- [ ] Floorplan/photo uploads to S3 storage
- [ ] Device catalog beyond the current sensors (shelf weight, chiller temp, e-ink price tags, people counters)
- [ ] `edge-agent`: hub enrollment, pulling device plans, health + aggregate metrics reporting
- [ ] Gemini: brief analysis, layout suggestions, designer matching
- [ ] Tests for `@shopdesign/engine` and the API

## License

TBD
