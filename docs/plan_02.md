# ShopDesign — Development Plan 02

_Drafted 2026-11-20 · replaces [plan_01.md](plan_01.md) as the working plan · status: Phases 0–3 done, Phase 4 built (real-hardware test pending), Phase 5 started (camera AI and DGX Spark tier in the engine), Phase 6 (Clawix orchestration) not started. All work is on `main` in `RoboticLego/ShopDesign`._

## What changed since Plan 01

1. **An orchestration layer.** ShopDesign gets an AI agent layer in front of it, built on **Clawix**, an open-source, self-hosted multi-agent orchestration platform ([ClawixAI/clawix](https://github.com/ClawixAI/clawix); see [References and credit](#references-and-credit)). Each client (retailer, designer, shop or hotel operator, admin) gets their own agent. The agent works through ShopDesign's API and reaches people on WhatsApp, Telegram, Slack or the web.
2. **Camera AI and a second hub tier.** Jetson vision nodes analyse RTSP cameras in the shop, and an **NVIDIA DGX Spark** joins the Mac mini as the "Advanced" hub for staffless shops, loss prevention and more than 8 cameras. The first engine step is done (`c6d7bb8`).
3. **Staffless retail, and hotels as the first market.** Self-service food and essentials for travellers in mid-range hotels: in-room smart cabinets plus a 24-hour lobby mini-market, run with fewer staff.

## Vision

ShopDesign is a Docker-based marketplace. Retailers post briefs about their space, their goals and the products they sell. Subscribed designers reply with designs that have three layers:

1. **Physical layout:** zones, fixtures, shelving, checkout and how customers move through the shop.
2. **Merchandising plan:** which product categories go in which zones and on which fixtures.
3. **Smart-device and AI plan:** XIAO ESP32C6 sensor nodes, Jetson camera nodes, and an on-site AI hub (Mac mini or DGX Spark).

Accepted designs are installed in the shop and keep running there. **New in this plan:** each client also gets an AI agent (Clawix) for the work around the shop: writing briefs, comparing proposals, daily reports, restocking and guest help. The agent always goes through the same API and permissions as a person would.

## Architecture

```
  Retailer · Designer · Shop / hotel operator · Admin
  WhatsApp · Telegram · Slack · Web chat · ShopDesign web app
          │                                         │
  ┌───────▼──────────────────────┐                  │
  │ Clawix (orchestration)       │  scoped API token│
  │ primary agent per client     │ ───────────────▶ ┌────────────────────────┐
  │ workers: brief · design ·    │                  │ ShopDesign platform    │
  │   quote · ops · stock        │ ◀── events ───── │ web · API · engine ·   │
  │ skills: shopdesign skill pack│   (webhook/cron) │ Postgres · S3          │
  │ budgets · audit · RBAC       │                  └───────────┬────────────┘
  └──────────────────────────────┘                              │ edge-agent (summaries only)
                                                    ┌───────────▼────────────┐
                                                    │ Shop / hotel hub       │
                                                    │ Mac mini or DGX Spark  │
                                                    │ MQTT · Home Assistant ·│
                                                    │ Ollama/vLLM · Whisper  │
                                                    └──┬──────────────┬──────┘
                                                       │ MQTT/TLS     │ MQTT/TLS
                                              XIAO ESP32C6 nodes   Jetson nodes ◀─ RTSP cameras
```

**Who does what**

| Layer | Owns | Never does |
|---|---|---|
| **Clawix** | Conversations, multi-step tasks, scheduled reports, drafting things for a person to approve | Act in real time in the shop (doors, kiosk, alarms); bypass ShopDesign permissions |
| **ShopDesign platform** | Accounts, briefs, proposals, payments, the engine, device plans, the record of what was agreed | Hold raw video or raw sensor streams |
| **Hub (Mac mini / DGX Spark)** | Real-time automation, local AI models, combining camera events | Send video off site |
| **Jetson nodes** | Detection and tracking per camera; sending events | Store video beyond short clips kept for review |

---

## Phases 0–3: Foundation, marketplace, shop design, payments — done

Details and remaining refinements are in [plan_01.md](plan_01.md). In short:

- **Phase 0:** monorepo, Docker Compose, Postgres, S3 storage, engine, reference edge stack.
- **Phase 1:** accounts with 2FA and Google sign-in, designer verification, brief → proposal → accept flow, files, chat with transcribed voice notes. _Still to do:_ dictation into form fields, notes pinned to a spot on the floorplan, Microsoft sign-in.
- **Phase 2:** catalog import, generated layout and merchandising, product-driven devices, a three-layer proposal with a costed parts list. _Still to do:_ supplier fixture prices, tracing the retailer's uploaded floorplan.
- **Phase 3:** PayPal subscriptions and design fees with commission, plan limits, admin console. _Still to do:_ automated payouts, admin refunds, Alipay, real plan prices.

## Phase 4: Edge deployment — built; real-hardware test pending

Unchanged from Plan 01: hub enrollment, configuration delivery, installation checklist, health reporting and hub security are built and tested against the real containers.

**Still to do:** flash a real XIAO ESP32C6 and see it come online; publish the `edge-agent` image; pin hub image versions; have `edge-init` generate the InfluxDB password; configure Home Assistant's MQTT link automatically; test Thread nodes end to end.

## Phase 5: Camera AI, DGX Spark tier and staffless retail — started

### 5.1 Engine (done, `c6d7bb8`)

- New optional settings: `cameraVision`, `staffless`, `lossPrevention`.
- New node types: `ip-camera`, `vision-jetson` (4 cameras each) and `door-access` (XIAO with a lock that opens if power fails).
- `recommendHub` picks a **DGX Spark** for staffless shops, loss prevention or more than 8 cameras, and the Mac mini tiers otherwise.
- New parts-list lines (Jetson Orin Nano Super, cameras, PoE switch, door kit, kiosk, DGX Spark), a larger installation estimate, and a `monthlyVisionGainUsd` ROI line based on the planning assumptions in `VISION_ROI`.
- On a Spark, Ollama runs in Docker on the GPU and is always on.

### 5.2 Edge vision stack (not started)

- A `vision` container image for the Jetsons: DeepStream or TensorRT YOLO, reading RTSP sub-streams and publishing events over MQTT/TLS.
- A `spark` profile for the hub: vLLM or NIM model servers, a vision-language model, Whisper and text-to-speech, and a service that combines events from all cameras.
- The edge-agent gives each Jetson its own MQTT login and pushes updated TensorRT models from the Spark to the Jetsons.
- The existing Jetson Nano 4 GB (JetPack 4.6) is supported as a 2-camera node, using an image built for L4T r32.7.

### 5.3 Web (not started)

- Wizard switches for camera AI, staffless and loss prevention, plus a choice between wired and Wi-Fi cameras.
- Camera coverage cones on the Studio floorplan; vision events on device health; a review queue for flagged events.

### 5.4 Hotel variant (not started)

The first target market: mid-range hotels selling food and essentials to travellers without staffing a shop.

| Where | What | Sensing |
|---|---|---|
| **Guest rooms** | Locked smart cabinet or fridge; key card or QR unlock; charged to the room bill | Shelf weight sensors. Optionally a camera **inside** the cabinet that sees only the shelves, triggered when the door opens. **No cameras in the room itself.** |
| **Lobby** | 24-hour self-service mini-market with a self-checkout kiosk | Ceiling cameras, Jetsons, door access, kiosk |
| **Whole hotel** | One DGX Spark for every room cabinet and the lobby | Restock routes for housekeeping, demand by floor, guest assistant |

Work: a "Hotel" space type in the engine (cabinets per room, lobby market), room-bill integration with the hotel's property management system (PMS), and housekeeping restock lists.

### 5.5 Exit monitoring with Wi-Fi micro-cameras (not started) — new

_Added 2026-11-24._ A loss-prevention variant for staffed shops: small Wi-Fi cameras spread across the shop watch for concealment gestures, and staff get an alert when a flagged shopper heads for the exit without paying. It builds on 5.1–5.3 (`lossPrevention`, vision nodes, the review queue); what's new is cheap **Wi-Fi micro-cameras** instead of only wired IP cameras.

**How it works**

| Step | Where | What |
|---|---|---|
| 1. Capture | Micro-cameras (e.g. XIAO ESP32-S3 Sense, ~£15) or small Wi-Fi IP cameras | Stream low-resolution video (MJPEG or RTSP, about 1–2 Mbps each) over the shop's **camera Wi-Fi**: its own SSID/VLAN, never the till or guest network. No analysis on the camera: these boards can't run pose models. |
| 2. Detect | Vision node (Jetson; DGX Spark for large shops) | Person detection and tracking across cameras, body-pose estimation, and a short-window action model for concealment (hand to pocket or bag, item picked up and not seen again). |
| 3. Decide | Hub | **Exit-zone rule:** a shopper flagged in step 2 who reaches the exit zone without passing the checkout zone raises an alert. A gesture alone is only logged, not alerted. |
| 4. Alert | Staff phone (and the review queue in 5.3) | A 5–10 s clip and the zone. Staff review it and respond by **offering help**, never by accusing. Each alert is marked *confirmed*, *false alarm* or *unclear*. |

**Rules (built in, not optional)**

- **Alert, never accuse.** The system never acts on its own: no locking doors, no announcements, no lists of people. A person reviews every alert.
- **No face recognition and no identification.** Tracking uses body pose and position only, and track ids are dropped when the person leaves. Faces are biometric data under UK GDPR, so we don't process them for identification.
- **No emotion or "suspicious person" scoring:** only actions involving goods are scored. This also keeps us clear of the EU AI Act's banned uses.
- **Video stays in the shop.** Clips stay on the hub for 30 days (longer only for an incident marked *confirmed*), every viewing is logged, and only counts reach the platform (alerts, confirmed, false alarms).
- **Before installing:** a DPIA, signs at the entrance and by the cameras, and a staff guide for responding to alerts. The platform provides templates; the retailer is the data controller.
- **Measured accuracy.** The confirmed/false-alarm marks give each shop its real precision, and the alert threshold is tuned per shop. If false alarms stay above an agreed rate (e.g. 1 in 3), the shop drops to log-only.

**Work**

- **Engine:** a `wifi-microcam` node type and an `exit-zone` role; coverage cones that must cover the exit, checkout and high-risk aisles; camera-Wi-Fi capacity (roughly 10–20 cameras per access point) and access points in the parts list; a ROI line for shrinkage reduction, using planning assumptions labelled as estimates.
- **Edge:** a micro-camera firmware (ESPHome `esp32_camera` or a small Arduino sketch) with its own camera-network login; in the `vision` container (5.2), multi-camera tracking, pose estimation, the concealment model and the exit-zone rule, publishing `vision/alert` events over MQTT/TLS.
- **Platform and web:** staff alert delivery (web push first, later via Clawix in Phase 6), the review queue with the three outcomes, per-shop precision on the results dashboard, and DPIA, signage and staff-guide templates.

**Testing with the hardware we have:** the Jetson Nano 4 GB (2 cameras) with a USB webcam or a phone acting as an IP camera, filming staged scenes (pocketing, putting an item back, ordinary browsing), to build the tracking and exit-zone logic. Then buy one or two XIAO ESP32-S3 Sense boards for the micro-camera itself.

**Done when** a test shop runs a week with micro-cameras at the exit and two aisles, every alert reaches a staff phone with a clip, every alert gets marked, and the measured precision and recall are reported against the staged test set.

### 5.6 Intelligence and results (carried over from Plan 01)

- **Gemini:** turn free-text goals into a structured brief, summarise notes, suggest layouts. _Many of these move into Clawix agents (Phase 6), with Gemini as one of the model providers they can use._
- **Results dashboard:** footfall, dwell time, conversion and actual ROI against the design's estimate.
- **Visual4Story:** storyboards of proposals for the retailer.

**Done when** a staffless POC shop (or a hotel lobby market) runs a full day: door access, kiosk sales, camera-based restock alerts and a daily summary, with no staff on site.

## Phase 6: Orchestration with Clawix (about 3–4 weeks) — new

Clawix runs as a **separate service next to ShopDesign**, in its own Docker Compose stack, and is not merged into this codebase. It uses NestJS, Prisma and pnpm; ShopDesign uses Express, pg and npm. The two are connected only through ShopDesign's API and events.

### 6.1 Why Clawix

| ShopDesign need | Clawix feature |
|---|---|
| Different help for each kind of client | One primary agent per user, plus specialist worker agents it delegates to |
| Reach clients where they already are | Telegram, WhatsApp, Slack and web channels |
| Teach agents ShopDesign's workflows without code changes | Skills: a `SKILL.md` file with scripts and reference files |
| Control AI spend per client | Token budgets per user and group, audit logs, RBAC |
| Keep shop and guest data private | Self-hosted; works with any OpenAI-compatible endpoint, so it can use Ollama or vLLM on a DGX Spark |
| Recurring jobs | Built-in scheduling and long-term memory |
| Contain mistakes | Each agent runs in its own Docker container with CPU and memory limits |

### 6.2 Agents for each client

| Client | Primary agent does | Workers (sub-agents) |
|---|---|---|
| **Retailer / hotel owner** | Chat-based intake ("60 m² corner shop, want it staffless"), photo and catalog upload, proposal updates, comparing proposals | `brief-writer` (turns the chat into a structured brief), `proposal-explainer` |
| **Designer** | Brief board digest, drafting from the engine, explaining ROI and hub tiers | `design-drafter` (calls `/briefs/:id/design-draft`), `quote-checker` |
| **Shop / hotel operator** | Daily summaries, restock and reorder drafts, guest help desk | `ops-reporter` (device health and vision events), `stock-planner` |
| **Admin** | Queues for designer verification, payouts and refunds | `verification-reviewer` |

Anything that spends money, changes a design or contacts a third party needs a person to approve it, using Clawix's tool-approval workflow.

### 6.3 Work in ShopDesign

1. **Scoped API tokens** (the first step: nothing else works without it). A service-account token tied to one user, with limited permissions (e.g. `briefs:write`, `proposals:read`, `devices:read`). Tokens are stored hashed, can be revoked, and expire. Requests with a token skip CSRF, which applies only to cookie sessions. Tests prove that a token can never do more than its user can.
2. **Event webhooks:** a signed (HMAC) outbound webhook for `proposal.submitted`, `proposal.accepted`, `payment.received`, `hub.offline`, `vision.flagged` and `stock.low`, with retries. Until it exists, agents check on a schedule.
3. **Agent-friendly endpoints:** a summary of a shop's devices and recent events; a daily ROI snapshot (feeds the results dashboard).
4. **Account linking:** a ShopDesign user links their Clawix identity (e.g. their Telegram chat) from Settings. That creates a token for their agent and shows its activity.

### 6.4 Work in Clawix (in the `Phishinf/clawix` fork, contributed upstream where it's useful)

1. **`shopdesign` skill pack:** a `SKILL.md` plus scripts for creating and publishing a brief, uploading photos and the catalog, listing proposals, getting a device plan and reading device health. A `references/` folder holds the API schema.
2. **Agent definitions:** the primary and worker agents in 6.2, each with its own model and token budget. Cheap models for sorting and summaries; a stronger model for drafting designs.
3. **Model routing:** guest and shop data goes to local models on the DGX Spark (OpenAI-compatible endpoint). Cloud models are used only for non-personal work.
4. **Inbound events:** a small endpoint (or skill-triggered schedule) that turns ShopDesign webhooks into an agent run for the right client.

### 6.5 Rules

- Agents act **as their user, never as admin**, and are limited by the token's scope.
- Real-time shop control (doors, kiosk, alarms) stays on the hub; agents can read its state and draft changes, but cannot act on it directly.
- Every agent action is logged in Clawix's audit log and in ShopDesign, with the token id that made it.
- Data protection: no faces or identities in agent context; guest data is processed on local models only.

**Done when** a retailer describes their shop on Telegram, ends up with a published brief in ShopDesign, and gets told by their agent when a designer sends a proposal. All of it runs through a scoped token, with every step in both audit logs.

## Running alongside every phase

- Tests: engine unit tests, API integration tests against Postgres, edge-agent tests against a real MQTT broker, Playwright end-to-end tests. Phase 6 adds token-scope tests and webhook-signature tests in ShopDesign, and skill-script tests in the Clawix fork.
- CI: `.github/workflows/ci.yml` type-checks, builds and tests. _To fix first:_ the uncommitted zod 4 and aedes 1.x upgrades break `signup.ts` and `nodes.test.ts`. Port them or roll them back before they're committed.
- `npm run update:shopdesign` (or `pnpm run`) pulls `main`, installs dependencies and applies migrations.
- Production deployment, backups and monitoring.

---

## Open decisions

| Decision | Current assumption | Alternatives |
|---|---|---|
| Who pays | Designers subscribe; platform takes a commission on each design fee | Retailers also pay a listing fee; operators pay per agent seat |
| Matching | Open brief board | Platform (or an agent) matches briefs to designers |
| Who installs the hardware | TBD — for now the retailer's account runs the hub setup | Designer, certified installer network, or retailer |
| Where Clawix runs | One platform-hosted Clawix for all clients | One per hotel or shop chain, on its DGX Spark |
| Agent models | Local (Ollama/vLLM) for personal data; cloud for the rest | All local on the Spark; all cloud |
| Clawix version | Pin a tested release in our fork | Follow upstream `main` |
| Exit-monitoring cameras (5.5) | XIAO ESP32-S3 Sense with our own firmware | Off-the-shelf Wi-Fi IP cameras (RTSP, better image, less control); a mix |
| Concealment model (5.5) | Pose estimation plus our own action model, trained on staged clips | A licensed commercial model; vision-language model on the Spark checking clips |

## Risks

| Risk | Mitigation |
|---|---|
| Clawix is a young project (created April 2026) | Pin a version in the fork; keep the integration behind ShopDesign's API so it can be replaced |
| Clawix's licence: the README shows an MIT badge, but the repo has no `LICENSE` file (checked 2026-11-20) | Confirm the licence with the maintainers before commercial use |
| An agent does more than intended | Scoped tokens, approval for money and design changes, token budgets, audit logs |
| Cameras in hotels | No cameras in guest rooms; cabinet cameras see only the shelves; signs and a DPIA (data protection impact assessment) for the lobby |
| Exit monitoring wrongly flags innocent shoppers (5.5) | Alert only at the exit, a person reviews every clip, staff offer help rather than accuse, precision measured per shop, log-only mode if false alarms stay high |
| Micro-cameras as a weak point on the network | Separate camera Wi-Fi (SSID/VLAN), per-camera logins, no access from the internet, and video goes only to the vision node |
| Staffless safety | Fail-safe locks, a hard-wired exit button, remote assistance, no age-restricted goods without remote ID checks |

## Notes

- Time estimates are rough guesses for one developer working with Claude.
- Phase 6 can start in parallel with 5.2–5.4: it depends only on the platform API, not on the vision hardware.
- Mac mini limits: Docker on macOS has no GPU or USB passthrough, so Ollama runs directly on the Mac there. On a DGX Spark it runs in Docker on the GPU.

## References and credit

- **Clawix** — open-source, self-hosted multi-agent AI orchestration platform. Repository: <https://github.com/ClawixAI/clawix>, maintained by the **ClawixAI** organisation.
  - **Original author:** JL ([@jasonli0226](https://github.com/jasonli0226)), who made the repository's first commit (`ac034c9`, 2026-04-08: "migrated from crewclaw public repo") and is its main contributor.
  - Other contributors at the time of writing: [@cch-gh](https://github.com/cch-gh), [@enkizan](https://github.com/enkizan), [@EnkiLeeTS](https://github.com/EnkiLeeTS), [@bruce-tecky](https://github.com/bruce-tecky), [@CookedRicer](https://github.com/CookedRicer), [@yt20chill](https://github.com/yt20chill).
  - Version reviewed for this plan: `main` at `ab6bbc5` (2026-10-21). Sources: the repository README and `docs/AGENTS.md` and `docs/SKILLS.md`.
  - ShopDesign uses Clawix as a separate service and does not copy its code. Any changes we make go in the `Phishinf/clawix` fork and are offered back upstream.
- **NVIDIA DGX Spark** and **Jetson Orin Nano Super**: hardware named in Phase 5. Prices are planning estimates.
- **Plan 01:** [plan_01.md](plan_01.md), the record of Phases 0–4.
