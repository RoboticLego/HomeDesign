# XIAO MG24 Sense serial node (work in progress)

The Seeed XIAO MG24 Sense has no Wi-Fi and doesn't run ESPHome, so it can't
reach the hub's MQTT broker by itself. `firmware/mg24-serial-node/` is an
Arduino sketch (core `SiliconLabs:silabs`) that prints one JSON line a second
over USB serial:

```json
{"fw":"mg24-serial-node 0.1.0","sound":12,"moving":false,"imu":true}
```

- `sound`: 0–100, loudness from the on-board microphone
- `moving`: true when the motion sensor saw a jolt (e.g. a door opening)
- `imu`: false if the motion sensor didn't answer

**Status:** the sketch hasn't been flashed and tested yet, and `bridge.mjs`,
which would forward these lines to the same MQTT topics an ESPHome node
publishes, isn't written. Until then the board only reports over USB. See
docs/hardware/README.md (XIAO MG24 Sense, "Later use").
