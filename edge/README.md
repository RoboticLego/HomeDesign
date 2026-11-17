# Edge stack (on-site AI hub)

Runs on each shop's AI computer. XIAO ESP32C6 nodes publish to Mosquitto;
Home Assistant automates; InfluxDB + Grafana store and chart history; Ollama
runs local forecasting models. Raw sensor data stays inside the shop.

```bash
cp .env.example .env
docker compose up -d                      # MQTT, Home Assistant, ESPHome, InfluxDB, Grafana
docker compose --profile thread up -d     # + Thread border router (Linux only)
```

| Service | Port |
|---|---|
| Home Assistant | 8123 |
| ESPHome dashboard | 6052 |
| Mosquitto (MQTT / WS) | 1883 / 9001 |
| InfluxDB | 8086 |
| Grafana | 3001 |

## Mac mini caveats

Docker Desktop on macOS runs containers in a Linux VM, which means:

- **No Metal GPU in containers** — install Ollama natively (`brew install ollama`) for full Apple-silicon speed.
- **No USB passthrough / host networking** — the `otbr` profile won't work. Use a standalone Thread border router (e.g. an Apple TV/HomePod, or a Linux SBC running OTBR), or choose Wi-Fi 6 for the XIAO nodes.

## ESPHome configs

Put per-node YAML in `esphome/`. Generate them from an accepted design via the
platform API (`GET /api/briefs/:id/device-plan` → `edgeConfig.esphome`) or the
web app's **Export Bundle**.
