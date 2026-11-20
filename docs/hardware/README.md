# Test hardware inventory

_Updated 2026-11-20._ The boards we have (or have ordered) for testing ShopDesign on real hardware, and which plan step each one is for. See [plan_01.md](../plan_01.md) (Phase 4) and [plan_02.md](../plan_02.md) (Phase 5).

| Device | Status | Used for | Plan step |
|---|---|---|---|
| [Seeed XIAO ESP32C6](#seeed-xiao-esp32c6) | **Ordered** 2026-11-20 | The reference sensor node: Wi-Fi and Thread | Phase 4 "done when" test; Thread end-to-end test |
| [ESP32 DEMO board V3.2 (ESP32-WROVER-IE)](#esp32-demo-board-v32-esp32-wrover-ie) | In hand | Stand-in node until the C6 arrives (Wi-Fi only) | Phase 4 real-device test over Wi-Fi |
| [NVIDIA Jetson Nano 4 GB (B01)](#nvidia-jetson-nano-4-gb-developer-kit-b01) | In hand | Camera AI vision node, 1–2 cameras | Phase 5.2 edge vision stack |
| [Seeed XIAO MG24 Sense](#seeed-xiao-mg24-sense) | In hand | Thread / Matter sensor node (sound, motion) | Later: a second node type |

---

## Seeed XIAO ESP32C6

_Ordered 2026-11-20. Add a photo when it arrives._

- **Chip:** Espressif ESP32-C6: Wi-Fi 6, Bluetooth LE, and Thread / Zigbee (802.15.4).
- **Why:** it's the board the engine's generated ESPHome configs target (`board: esp32-c6-devkitc-1`, `variant: ESP32C6` in `packages/engine/src/spatialEngine.ts`). The configs run on it unchanged.
- **Tests:** flash a downloaded node config and see the node come online on the shop page (Phase 4 "done when"); then the Thread path through the hub's border router.
- **On arrival:** it should show over USB as an Espressif device (vendor ID `0x303a`).
- **Pair it with:** an HLK-LD2410C 24 GHz mmWave radar for presence sensing, as in the generated configs.

## ESP32 DEMO board V3.2 (ESP32-WROVER-IE)

![ESP32 DEMO board V3.2 with an ESP32-WROVER-IE module](photos/esp32-demo-v3.2-wrover-ie.jpg)

- **Chip:** original ESP32 (ESP32-WROVER-IE module): Wi-Fi, Bluetooth, PSRAM. **No Thread.**
- **On the board:** USB-C with a USB-serial chip for flashing, Li-ion battery charging and an on/off switch, RGB LED on IO13, IO0 (boot) and EN (reset) buttons, a TFT screen header with touch, and a 40-pin header.
- **Antenna:** the "-IE" module has **no antenna on the board**, only an IPEX (u.FL) socket next to the module. Fit an external 2.4 GHz antenna before using Wi-Fi.
- **Use:** stand-in for the C6 in the Phase 4 test over Wi-Fi. Change the generated config's `esp32:` block to `board: esp-wrover-kit` (no `variant: ESP32C6`); the Wi-Fi, MQTT/TLS and status parts stay the same.
- **Not for:** Thread tests, or anything needing the mmWave radar (not fitted).

## NVIDIA Jetson Nano 4 GB Developer Kit (B01)

![Underside of the NVIDIA Jetson Nano developer kit carrier board P3450](photos/jetson-nano-4gb-b01-p3450.jpg)

- **Identified from the board:** carrier board model P3450, part number 945-13450-0000-100 (Jetson Nano 4 GB Developer Kit, B01).
- **Software:** JetPack 4.6 (Ubuntu 18.04, L4T r32.7). Newer JetPack versions don't support the Nano.
- **Use:** the "existing Jetson Nano 4 GB" in plan_02 §5.2: a vision node for **up to 2 cameras** (the Jetson Orin Nano Super takes 4). It runs object detection on the camera stream and sends events over MQTT/TLS to the hub. Video stays on the device.
- **Power:** use a 5 V 4 A barrel-jack supply (fit the J48 jumper). Micro-USB power isn't enough for camera AI and can make it shut down.
- **Still needed:** microSD card with JetPack 4.6, a camera (USB webcam, Raspberry Pi CSI camera, or an RTSP IP camera), and Ethernet or a USB Wi-Fi adapter.

## Seeed XIAO MG24 Sense

![Seeed Studio XIAO MG24 Sense, label Model XIAO-MG24, FCC ID Z4T-XIAOMG24](photos/xiao-mg24-sense.jpg)

- **Confirmed from the board:** label "Model: XIAO-MG24", FCC ID Z4T-XIAOMG24. The small metal MEMS microphone below the shield marks it as the **Sense** version. It has an on-board antenna plus an IPEX (u.FL) socket for an external one.
- **Chip:** Silicon Labs EFR32MG24: Thread, Zigbee, Matter and Bluetooth LE. **No Wi-Fi.** Built-in microphone and 6-axis motion sensor (IMU).
- **Seen on this Mac** over USB as "Seeed Studio XIAO MG24 (Sense) CMSIS-DAP" (vendor `0x2886`, product `0x0062`).
- **Not for the Phase 4 test:** ESPHome doesn't support it, so the generated configs won't run on it.
- **Later use:** a Thread / Matter sensor node, e.g. noise level or a fridge or cabinet door opening (smart cabinet in the hotel concept). Needs Arduino or Silicon Labs firmware and a new node type in the engine.

## Not part of ShopDesign

- Two LEGO hubs show up as Bluetooth serial ports (`/dev/cu.LEGOHub…`) on this Mac. They aren't used here.
