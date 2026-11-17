# Edge stack (on-site AI hub)

Runs on each shop's AI computer. XIAO ESP32C6 nodes publish to Mosquitto;
Home Assistant automates; InfluxDB + Grafana store and chart history; Ollama
runs local forecasting models. Raw sensor data stays inside the shop.

```bash
cp .env.example .env                      # set PLATFORM_URL and ENROLLMENT_TOKEN
docker compose up -d                      # edge-agent, MQTT, Home Assistant, ESPHome, InfluxDB, Grafana
docker compose --profile thread up -d     # + Thread border router (Linux only)
```

| Service | Port | Reachable from | Login |
|---|---|---|---|
| Mosquitto (MQTT over TLS) | 8883 | shop LAN | per service, see below |
| Mosquitto (plain MQTT) | 1883 | Docker network only | per service |
| Home Assistant | 8123 | shop LAN | its own accounts |
| ESPHome Device Builder | 6052 | shop LAN | `admin` / `secrets/services/esphome-dashboard.password` |
| Grafana | 3001 | shop LAN | `admin` / `secrets/services/grafana-admin.password` |
| InfluxDB | 8086 | this computer only | `.env` |
| Ollama (profile) | 11434 | this computer only | none, hence local only |

`edge/docker-compose.yml` is generated (`npm run edge:compose`) from the same
code the platform uses for each shop's stack; a test keeps them identical.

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

## Installing the nodes, and their health

The shop page's **Installation** checklist lists every XIAO node in the design:

1. **To flash** — from the accepted design.
2. **Flashed** — the installer ticked it after flashing it from the ESPHome
   dashboard (port 6052), or the hub heard from it first.
3. **Online / Offline** — reported by the hub. A node shows offline if it
   drops off, or if the hub itself stops reporting for 3 minutes.

The agent connects to the local broker (`MQTT_URL`, default
`mqtt://mosquitto:1883`) and subscribes to **only** two topics per node, both
set up by the generated ESPHome configs:

| Topic | Payload |
|---|---|
| `spatialforge/<node>/status` | `online` / `offline` (ESPHome's retained birth and will messages) |
| `spatialforge/<node>/text_sensor/firmware/state` | ESPHome version, e.g. `2025.10.3` |

Every minute it sends the platform each node's online state, firmware version
and last-seen time, plus counts (nodes expected / seen / online, unknown nodes,
whether the broker is reachable, agent uptime). Sensor readings are never
subscribed to, so they can't leave the shop. While the broker is unreachable
only the counts are sent, so nodes aren't marked offline because of the hub.

The agent writes here through the `.:/edge` mount, so this folder must be
writable by the container's user (uid 1000). It only ever writes the paths in
the table above.
- `PLATFORM_URL` must be `https://`. For local development against a platform
  on the same machine, use `PLATFORM_URL=http://host.docker.internal:8080` with
  `EDGE_ALLOW_HTTP=true`.

## Security: logins, TLS and secrets

Everything below is created **on the hub** by the one-shot `edge-init`
container, which runs before the broker on every `docker compose up -d`. None
of it is sent to the platform.

| File | What |
|---|---|
| `secrets/local.json` | Generated passwords: MQTT logins (`edge-agent`, `homeassistant`, `xiao`), ESPHome API key and OTA password, dashboard logins. Kept across runs. |
| `secrets/mqtt-ca.key` | The hub's own certificate authority. Nodes are flashed with its certificate, so it is kept for good. |
| `secrets/services/*.password` | Dashboard logins, mounted read-only into ESPHome and Grafana. |
| `mosquitto/config/passwd`, `acl` | Password hashes (no plain passwords) and who may use which topics. |
| `mosquitto/config/certs/` | `ca.crt`, and the broker's certificate for `mosquitto`, `localhost` and `HUB_LAN_IP`. Renewed when the IP changes or it nears expiry; the CA stays, so nodes need no reflash. |
| `esphome/secrets.yaml` | What the node configs' `!secret` values resolve to: Wi-Fi from `.env`, the `xiao` login, OTA password, API key, CA certificate. |

**What the broker allows**

- No anonymous clients. XIAO nodes connect over TLS (8883) with the shared
  `xiao` login and may only use their own topics (`spatialforge/<client id>/…`)
  plus Home Assistant and ESPHome discovery.
- The `edge-agent` login can read only node **status** and **firmware**
  topics. The broker refuses it sensor readings, so they can't leave the shop
  even if the agent were compromised.
- Home Assistant (`homeassistant` login, password in `secrets/local.json`) can
  use everything; point its MQTT integration at host `mosquitto`, port 1883.

**ESPHome Device Builder** needs its login (above). It also logs in to the
broker with the `xiao` login from `secrets.yaml` to find nodes; that is
expected. Its remote-build listener (6055) is not published. Editing node
files there is fine, e.g. shelf calibration: the shop page shows the hub as
*modified* (file names only are reported), and the next accepted design
replaces those files, keeping your edit as `<file>.local-<date>`.

**After changing `HUB_LAN_IP`:** run `docker compose up -d` (a new broker
certificate is issued) and `docker compose restart mosquitto`.

**Hub credential:** the agent swaps its platform credential for a new one
every 30 days (`CREDENTIAL_ROTATE_DAYS`). The old one keeps working until the
new one is first used, so an interrupted rotation can't lock the hub out.

## Mac mini caveats

Docker Desktop on macOS runs containers in a Linux VM, which means:

- **No Metal GPU in containers** — install Ollama natively (`brew install ollama`) for full Apple-silicon speed.
- **No USB passthrough / host networking** — the `otbr` profile won't work. Use a standalone Thread border router (e.g. an Apple TV/HomePod, or a Linux SBC running OTBR), or choose Wi-Fi 6 for the XIAO nodes.

## ESPHome configs

Put per-node YAML in `esphome/`. Generate them from an accepted design via the
platform API (`GET /api/briefs/:id/device-plan` → `edgeConfig.esphome`) or the
web app's **Export Bundle**.
