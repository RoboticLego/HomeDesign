# Edge stack (on-site AI hub)

Runs on each shop's AI computer. XIAO ESP32C6 nodes publish to Mosquitto;
Home Assistant automates; InfluxDB + Grafana store and chart history; Ollama
runs local forecasting models. Raw sensor data stays inside the shop.

```bash
cp .env.example .env                      # set PLATFORM_URL and ENROLLMENT_TOKEN
docker compose up -d                      # edge-agent, MQTT, Home Assistant, ESPHome, InfluxDB, Grafana
docker compose --profile thread up -d     # + Thread border router (Linux only)
```

| Service | Port |
|---|---|
| Home Assistant | 8123 |
| ESPHome dashboard | 6052 |
| Mosquitto (MQTT / WS) | 1883 / 9001 |
| InfluxDB | 8086 |
| Grafana | 3001 |

## Connecting the hub to the platform (edge-agent)

1. On the platform, open **My shops**, pick the shop, and under **AI hub** choose
   **Add hub**. Copy the two lines it shows (`PLATFORM_URL`, `ENROLLMENT_TOKEN`)
   into `edge/.env`. The token works once and expires after 24 hours.
2. `docker compose up -d`. The `edge-agent` container trades the token for a
   hub credential, stores it in the `edge-agent-data` volume (`/data/hub.json`,
   readable only by the agent) and reports in every minute.
3. The hub shows as **Online** on the shop page. You can now delete
   `ENROLLMENT_TOKEN` from `.env`.

```bash
docker compose logs -f edge-agent           # what the agent is doing
docker compose ps edge-agent                # "healthy" once heartbeats succeed
```

- **Replacing the hub hardware**, or the token expired: choose **New token** on
  the shop page, put it in `.env` and run `docker compose up -d` again. The
  old credential stops working straight away.
- **Removed on the platform**: the agent logs what to do and shows as
  unhealthy, but it doesn't restart in a loop.
- Only the hub's status (agent version, hostname, uptime) is sent. Device
  status and summary figures follow later in Phase 4; raw sensor data never
  leaves the shop.

## The shop's setup (configuration delivery)

When the retailer accepts a design, the agent downloads the shop's setup into
this folder within a minute:

| File | What it is |
|---|---|
| `docker-compose.yml` | The shop's hub stack. Replaces the starting one, which is kept as `docker-compose.yml.orig`. |
| `esphome/<node>.yaml` | One ESPHome config per XIAO node in the design. |
| `esphome/secrets.yaml` | Wi-Fi, MQTT address, Thread dataset and an API key for the nodes. **Made on the hub** from `.env` (`IOT_WIFI_SSID`, `IOT_WIFI_PASSWORD`, `HUB_LAN_IP`, `THREAD_DATASET_TLV`); never sent to the platform. Values in `.env` win; the API key is generated once and kept. |
| `.shopdesign/design.json` | Which design this is, and every node with its position and role. |

Then, on the hub:

```bash
docker compose up -d        # apply the new stack (the agent keeps its credential)
```

and open the ESPHome dashboard (port 6052) to flash each node. If the design
changes later, the agent downloads the new version; node configs removed from
the design are deleted, other files you add to `esphome/` are left alone.

The agent writes here through the `.:/edge` mount, so this folder must be
writable by the container's user (uid 1000). It only ever writes the paths in
the table above.
- `PLATFORM_URL` must be `https://`. For local development against a platform
  on the same machine, use `PLATFORM_URL=http://host.docker.internal:8080` with
  `EDGE_ALLOW_HTTP=true`.

## Mac mini caveats

Docker Desktop on macOS runs containers in a Linux VM, which means:

- **No Metal GPU in containers** — install Ollama natively (`brew install ollama`) for full Apple-silicon speed.
- **No USB passthrough / host networking** — the `otbr` profile won't work. Use a standalone Thread border router (e.g. an Apple TV/HomePod, or a Linux SBC running OTBR), or choose Wi-Fi 6 for the XIAO nodes.

## ESPHome configs

Put per-node YAML in `esphome/`. Generate them from an accepted design via the
platform API (`GET /api/briefs/:id/device-plan` → `edgeConfig.esphome`) or the
web app's **Export Bundle**.
