commit# ShopDesign — Development Plan 01

_Drafted 2026-11-17 · status: proposal_

## Vision

A Docker-based marketplace. Retailers post briefs about their space, their goals and the products they sell. Subscribed designers send back designs with three layers:

1. **Physical layout:** zones, fixtures, shelving, checkout and how customers move through the shop.
2. **Merchandising plan:** which product categories go in which zones and on which fixtures.
3. **Smart-device and AI plan:** XIAO ESP32C6 nodes and sensors connected to an on-site AI computer (the Mac mini hub).

Accepted designs are installed in the shop and keep running there. Data from the shop then shows whether the design is working.

---

## Phase 0: Foundation (done)

- Monorepo: `apps/web`, `apps/api`, `packages/engine`, `edge/`
- Docker Compose with the website (nginx), API (Express 5), Postgres and SeaweedFS file storage
- Database tables for users, designer subscriptions, shops, products, briefs, proposals, hubs and devices
- API for the full brief → proposal → accept flow
- The engine produces the device plan, parts list, ROI and edge configuration (hub Docker setup + ESPHome)
- Reference edge stack: MQTT, Home Assistant, ESPHome, InfluxDB, Grafana, optional Thread border router and Ollama
- Branch: `feat/platform-scaffold`

## Phase 1: Accounts and the core marketplace (next, about 3–4 weeks)

1. **Login and roles:** email or OAuth sign-in. Retailers can only manage their own shops, designers only their own proposals, and admins can approve designers.
   - _Done:_ signup for retailers and designers, email confirmation codes, password login with mandatory 2FA (email code or authenticator app + recovery codes), forgot/reset password, sessions.
   - _Done:_ designer verification: Companies House / EU VIES registry lookup, DNS TXT proof of website ownership, email-domain match, and an admin review queue.
   - _Still to do:_ enforce sessions and ownership on the older shops / briefs / proposals routes; OAuth sign-in.
2. **Connect the interface to the API:** retailers save briefs. Designers get a brief board, a brief detail page and a proposal editor that uses the existing floorplan editor.
3. **Retailer dashboard:** my shops, my briefs, the proposals I've received, and accept or reject.
4. **File uploads:** floorplans and shop photos stored in S3 storage.
5. **Project notes and discussion:** a notes thread on each brief and proposal, where both the retailer and the designer can post.
6. **Voice notes and speech-to-text** (see below).

**Done when** a real retailer and designer can complete a project from start to finish in the browser, including discussing it with typed and spoken notes.

### Voice notes and speech-to-text

**Features**
- **Voice notes:** the browser records from the microphone (MediaRecorder). The audio file is uploaded to S3 storage, so the original can always be played back.
- **Transcription:** a background worker converts the audio to text. The transcript appears under the voice note and can be edited and searched.
- **Dictation into fields:** a mic button on text fields such as the brief goals, proposal summary and notes. Example: a retailer walking through their shop says "the morning queue blocks the bean shelf", and that text lands in the brief.
- **Location tags (optional):** a note can be pinned to a spot on the floorplan, for example "this corner gets glare after 3 pm".

**Data:** a new `notes` table with `id`, `author_id`, `brief_id` / `proposal_id`, `body` (text), `audio_key` (S3), `transcript`, `transcript_status` (pending / done / failed), optional `x_percent` / `y_percent`, and `created_at`.

**Services:** add `stt` (Whisper in Docker) to `docker-compose.yml`. The API stores the audio and queues a transcription job; the worker writes the transcript back to the note.

**Speech-to-text options**

| Option | Pros | Cons |
|---|---|---|
| **Whisper running in our own Docker service** (chosen) | Audio stays on our servers; handles many languages; no cost per minute | Needs CPU or GPU on the server; text appears seconds later, not as you speak |
| Gemini audio transcription | Already planned for the project; can also summarise a note or turn it into a structured brief | Audio goes to Google; costs per use |
| Browser's built-in speech recognition | Free; text appears as you speak | Doesn't work in every browser (Firefox lacks it); Chrome sends the audio to Google |

**Privacy:** recording only starts when the user presses the mic button, and the browser asks for microphone permission first. Audio files are visible only to people on that project.

**Later phases:** Gemini summarises notes and pulls key points into the brief (Phase 5). Shop staff can leave voice notes on the on-site hub, which runs Whisper locally, so the audio never leaves the shop (Phase 4/5).

## Phase 2: Shop design depth (about 3–4 weeks)

1. **Product catalog in the brief:** CSV import, categories and fixture needs.
2. **Layout layer:** zones, fixtures, shelving, checkout and how customers move through the shop.
3. **Merchandising layer:** assign product categories to zones and fixtures.
4. **Bigger device catalog**, with each device tied to products and activities:
   - shelf weight sensors for stock levels
   - chiller temperature monitoring
   - e-ink price tags
   - people counters and footfall heatmaps
   - lighting and air control
5. **The engine reads products as well as space:** for example, chilled goods add fridge monitoring, and high-value shelves add shelf sensors.

**Done when** one proposal shows all three layers together, with a costed parts list.

## Phase 3: Payments (about 1–2 weeks)

- ~~Stripe Billing~~ **PayPal** for designer subscription plans, with a free trial (_done_; gateway interface ready for Alipay)
- Retailers pay the accepted proposal's quote through PayPal, minus platform commission (_done_; designer payouts are manual for now)
- The brief board and proposals are limited to designers with an active subscription
- Admin view of subscriptions and payments
- Later option: a commission on accepted projects

## Phase 4: Edge deployment (about 3–4 weeks)

1. **`edge-agent` container:** the shop's AI hub signs up to the platform with a one-time token.
2. **Configuration delivery:** after a design is accepted, the hub downloads its generated Docker setup and ESPHome firmware files.
3. **Installation checklist:** the installer flashes each XIAO node, and its status moves from planned to provisioned to online.
4. **Health reporting:** device status and firmware versions are reported back to the platform. Only summary figures leave the shop, never raw sensor data.
5. **Security:** MQTT logins with TLS, plus secret handling.

**Done when** an accepted design ends with real XIAO nodes showing as online on the platform.

## Phase 5: Intelligence and results (ongoing)

- **Gemini:** turn a retailer's free-text goals into a structured brief, summarise voice and text notes, suggest layouts, and match designers to briefs.
- **Local AI on the hub:** Ollama forecasts rush hours, suggests staff cues and gives restock alerts.
- **Results dashboard:** footfall, dwell time, conversion and actual ROI against the design's estimate. Designers use it to show their value and improve the design, which gives them a reason to keep subscribing.
- **Visual4Story:** storyboards of proposals for the retailer to review.

## Running alongside every phase

- Tests: unit tests for the engine and integration tests for the API, run against Postgres in Docker
- GitHub Actions to type-check, build the Docker images and run the tests
- Production deployment, backups and monitoring

---

## Open decisions

| Decision | Current assumption | Alternatives |
|---|---|---|
| Who pays | Designers subscribe | Retailers also pay; commission on accepted projects |
| Matching | Open brief board | Platform matches or assigns briefs |
| Who installs the hardware | TBD | The designer, a certified installer network, or the retailer |

## Notes

- Time estimates are rough guesses for one developer working with Claude.
- Phase 1 starts with login and roles, because everything else depends on knowing who the user is.
- Mac mini limits: Docker on macOS has no GPU or USB passthrough, so Ollama should run directly on the Mac, and Thread needs a separate border router (see `edge/README.md`).
