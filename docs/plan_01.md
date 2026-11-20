commit# ShopDesign — Development Plan 01

_Drafted 2026-11-17 · updated 2026-11-17 · status: in progress — Phases 0–3 done, Phase 4 built (waiting on a real-hardware test), Phase 5 not started. All work is on `main`._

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
- Branches `feat/platform-scaffold` (Phases 0–3) and `feat/phase4-edge` (Phase 4), both merged into `main`

## Phase 1: Accounts and the core marketplace — done (refinements listed below)

1. **Login and roles:** email or OAuth sign-in. Retailers can only manage their own shops, designers only their own proposals, and admins can approve designers.
   - _Done:_ signup for retailers and designers, email confirmation codes, password login with mandatory 2FA (email code or authenticator app + recovery codes), forgot/reset password, sessions.
   - _Done:_ designer verification: Companies House / EU VIES registry lookup, DNS TXT proof of website ownership, email-domain match, and an admin review queue.
   - _Done:_ every marketplace route now checks the session. Retailers only see and change their own shops, catalogs, briefs and the proposals sent to them. Designers need to be verified (and subscribed, once payments are configured) to see the brief board, and only see their own proposals. A shop's street address is shown only to the designer whose proposal is accepted. The open "create any user" endpoint was removed.
   - _Done:_ "Continue with Google" for login and signup, using Google's secure server-side sign-in, with the identity token checked on our server. A Google login with the same verified email is linked to the existing account. People who turned on an authenticator app are still asked for its code. New Google users fill in their shop or designer details before going further, and can add a password later through "Forgot your password?".
   - _Still to do:_ Microsoft sign-in, if retailers ask for it.
2. **Connect the interface to the API:** retailers save briefs. Designers get a brief board, a brief detail page and a proposal editor that uses the existing floorplan editor.
   - _Done:_ retailers add shops, import the catalog, and write briefs (title, goals, budget, plus the Space Wizard), save them as drafts and publish.
   - _Done:_ designers get a brief board and brief pages showing the space and catalog. "Design a proposal" opens the studio pre-filled from the brief with the catalog locked. They send a pitch and design fee from the studio, and can revise or withdraw while the brief is open.
3. **Retailer dashboard:** my shops, my briefs, the proposals I've received, and accept or reject.
   - _Done:_ "My shops" lists shops, briefs and the proposals received. The proposal page shows the pitch, fee and all three design layers with the costed parts list. Accept or decline it (with a note), then pay the design fee. Designers and retailers get an email at each step.
4. **File uploads:** floorplans and shop photos stored in S3 storage.
   - _Done:_ a files API backed by S3 (SeaweedFS locally). The file type is checked from the contents, sizes are limited, and every download checks permissions. HTML and SVG are never served. A brief's floorplan is uploaded when the brief is saved, and shops have a photo gallery that designers see on the brief.
5. **Project notes and discussion:** a notes thread on each brief and proposal, where both the retailer and the designer can post.
   - _Done:_ a private chat between the retailer and each designer on a brief. Designers can ask questions before sending a proposal, and the chat continues on the proposal page. It supports image and PDF attachments, has unread counts in the top bar, and sends one email per batch of unread messages.
6. **Voice notes and speech-to-text** (see below).
   - _Done:_ the mic button in the chat records in the browser (up to 5 minutes, only after the person presses it). The audio is stored like any upload, and a background worker sends it to a Whisper server through the standard OpenAI-style transcription API. The transcript appears under the voice note.
   - _Still to do:_ dictation into form fields such as brief goals and the proposal pitch, and pinning a note to a spot on the floorplan. The local Whisper container (`docker compose --profile stt up`) is set up but has not yet been run end to end with real recordings.

**Done when** a real retailer and designer can complete a project from start to finish in the browser, including discussing it with typed and spoken notes.
- _Status:_ **met.** Retailers and designers can complete a project in the browser, from shop and catalog through brief, designer verification, discussion (typed messages, attachments and transcribed voice notes), proposal and acceptance, to payment. It's covered by API tests and two-person browser tests. The remaining items above are refinements.

### Voice notes and speech-to-text

**Features**
- **Voice notes:** the browser records from the microphone (MediaRecorder). The audio file is uploaded to S3 storage, so the original can always be played back.
- **Transcription:** a background worker converts the audio to text. The transcript appears under the voice note and can be edited and searched.
- **Dictation into fields:** a mic button on text fields such as the brief goals, proposal summary and notes. Example: a retailer walking through their shop says "the morning queue blocks the bean shelf", and that text lands in the brief.
- **Location tags (optional):** a note can be pinned to a spot on the floorplan, for example "this corner gets glare after 3 pm".

**Data:** a `notes` table keyed by brief and designer (one private thread each), with `author_id`, `body`, `file_id` (attachment), `audio_file_id` (voice), `audio_seconds`, `transcript`, `transcript_status` (pending / processing / done / failed) and `created_at`. Files live in a `files` table that points to S3 objects. Location pins (`x_percent` / `y_percent`) come later.

**Services:** add `stt` (Whisper in Docker) to `docker-compose.yml`. The API stores the audio and queues a transcription job; the worker writes the transcript back to the note.

**Speech-to-text options**

| Option | Pros | Cons |
|---|---|---|
| **Whisper running in our own Docker service** (chosen) | Audio stays on our servers; handles many languages; no cost per minute | Needs CPU or GPU on the server; text appears seconds later, not as you speak |
| Gemini audio transcription | Already planned for the project; can also summarise a note or turn it into a structured brief | Audio goes to Google; costs per use |
| Browser's built-in speech recognition | Free; text appears as you speak | Doesn't work in every browser (Firefox lacks it); Chrome sends the audio to Google |

**Privacy:** recording only starts when the user presses the mic button, and the browser asks for microphone permission first. Audio files are visible only to people on that project.

**Later phases:** Gemini summarises notes and pulls key points into the brief (Phase 5). Shop staff can leave voice notes on the on-site hub, which runs Whisper locally, so the audio never leaves the shop (Phase 4/5).

## Phase 2: Shop design depth (about 3–4 weeks) — first version done

1. **Product catalog in the brief:** CSV import, categories and fixture needs.
   - _Done:_ CSV import in the studio (file or paste) with flexible column names, row-level error messages and two sample catalogs (coffee shop, grocer). The API stores products per shop, including `temperature` (ambient / chilled / frozen), and can replace the whole catalog on re-import.
   - _Done:_ each category gets a storage temperature, a fixture type and a role: **hero** (high value or best seller), **cold**, **impulse** or **core**.
2. **Layout layer:** zones, fixtures, shelving, checkout and how customers move through the shop.
   - _Done:_ starter layout generated from the catalog: entrance, checkout, power wall, back wall, main floor, seating and back of house, with fixtures sized to the range and a customer route from the door to the till.
   - _Done:_ Layout & merchandising tab: drag fixtures (or move them with the arrow keys), change their type, add or remove them.
3. **Merchandising layer:** assign product categories to zones and fixtures.
   - _Done:_ automatic placement (hero ranges on the power wall, cold ranges at the back, impulse at the till, core on the main floor), with a reason for each. It respects temperature and capacity, so dairy can never go on a dry shelf.
   - _Done:_ designers can tick categories on and off per fixture, or re-run automatic placement after editing the layout. Anything left unplaced is flagged.
4. **Bigger device catalog**, with each device tied to products and activities:
   - _Done:_ chiller temperature and door monitoring (one per chiller, freezer or pastry case)
   - _Done:_ shelf weight sensors under fixtures holding hero ranges
   - _Done:_ e-ink price labels, one per SKU, through an OpenEPaperLink access point on a XIAO (opt-in)
   - _Done:_ footfall heatmap radars (HLK-LD2450) over the trading floor
   - _Done:_ zone lighting control (power wall, main floor, back wall); air control stays in the existing atmosphere node
   - Each new device has ESPHome config, a parts-list line and a share of the monthly ROI (spoilage avoided, stock-outs recovered, layout tuning, repricing labour).
5. **The engine reads products as well as space:** for example, chilled goods add fridge monitoring, and high-value shelves add shelf sensors.
   - _Done:_ `buildShopDesign()` in `packages/engine` builds all three layers from the space plus the catalog, and the designer can switch each device system on or off.

**Done when** one proposal shows all three layers together, with a costed parts list. **Met:**
- The studio's **Proposal** tab shows the floor plan with fixtures coloured by category and device positions overlaid, the merchandising plan with reasons, the device summary, and a parts list covering fixtures, devices and installation with a project total. It can be downloaded as CSV or printed.
- The API saves proposals with all three layers plus `costs` and `fixture_bom`, and `GET /api/proposals/:id` returns them. `GET /api/briefs/:id/design-draft` gives designers a generated starting point.

**Still to do in Phase 2:**
- ~~The studio keeps the catalog and layout in the browser only.~~ Done: the studio loads a brief's saved catalog and sends proposals to the API.
- Fixture prices are indicative; replace them with a supplier price list.
- Uploaded floorplan images: let designers trace walls and zones over the retailer's real plan instead of the standard template.
- Measure actual results against the gains assumed in the ROI once shops are live (Phase 5).

## Phase 3: Payments (about 1–2 weeks) — done (refinements listed below)

- ~~Stripe Billing~~ **PayPal** for designer subscription plans, with a 14-day free trial (_done_; gateway interface ready for Alipay)
- Retailers pay the accepted proposal's quote through PayPal, minus platform commission (_done_; 10% by default, `PLATFORM_COMMISSION_PERCENT`)
- The brief board and proposals are limited to designers with an active subscription (_done_)
- Admin view of subscriptions, payments and payouts (_done_; admin console)
- Plan features: Starter is limited to 5 new proposals a month; Pro is unlimited and its proposals are listed first on a retailer's brief (_done_)
- ~~Later option: a commission on accepted projects~~ Done: the commission is taken from every accepted design fee.

**Still to do in Phase 3:**
- Designer payouts are recorded by hand; automate them with PayPal Payouts.
- Refunds are only recorded when PayPal reports them; add an admin refund action.
- Alipay provider (the `PaymentProvider` interface is ready; `routes/payments.ts` is hard-wired to PayPal).
- Set real plan prices ($29 / $79 are placeholders), then run `npm run paypal:setup` and register the webhook against live PayPal.
- Pro's "Results dashboard" is advertised as coming soon; it arrives in Phase 5.

## Phase 4: Edge deployment (about 3–4 weeks) — built; real-hardware test pending

1. **`edge-agent` container:** the shop's AI hub signs up to the platform with a one-time token. (_done_: `apps/edge-agent`; retailers add a hub and get the token on the shop page; the agent enrolls, keeps its credential on the hub and sends a heartbeat every minute)
2. **Configuration delivery:** after a design is accepted, the hub downloads its generated Docker setup and ESPHome firmware files. (_done_: the heartbeat reply carries the version of the shop's setup; the agent downloads `docker-compose.yml`, one ESPHome config per node and `design.json` into `edge/`, and makes `esphome/secrets.yaml` on the hub from `.env`; the shop page shows whether the hub is up to date)
3. **Installation checklist:** the installer flashes each XIAO node, and its status moves from planned to provisioned to online. (_done_: the shop page's Installation checklist; the installer ticks each node as flashed, or the hub detects it; online/offline come from the hub)
4. **Health reporting:** device status and firmware versions are reported back to the platform. Only summary figures leave the shop, never raw sensor data. (_done_: the agent watches only each node's status and firmware MQTT topics and sends per-node status, firmware and counts every minute)
5. **Security:** MQTT logins with TLS, plus secret handling. (_done_: `edge-init` creates the hub's MQTT logins, certificate authority and broker certificate, ESPHome keys and dashboard logins, all kept on the hub; the broker refuses anonymous clients, nodes use TLS on 8883, and access rules limit the agent to status and firmware topics; ESPHome Device Builder, Grafana need logins and InfluxDB/Ollama are local-only; local edits on the hub are reported as drift and backed up when a new design replaces them; hub credentials rotate every 30 days)

**Done when** an accepted design ends with real XIAO nodes showing as online on the platform.

**Status:** the whole chain is built and tested with the real containers (edge-init, Mosquitto with TLS and access rules, edge-agent, ESPHome Device Builder) and a simulated node publishing ESPHome's status and firmware messages: it shows as online on the platform. The generated node configs pass ESPHome's own validation (2026.10.2, Wi-Fi and Thread). Still to do: flash and connect a real XIAO ESP32C6.

**Still to do in Phase 4:**
- Flash a real XIAO ESP32C6 from a downloaded config and see it come online on the platform (the "done when" test).
- Publish the `edge-agent` image to a registry. Shop hubs currently build it from this repo (`shopdesign/edge-agent:local`), so a hub needs a checkout.
- Pin the hub stack's images (`esphome:stable`, `home-assistant:stable`, `ollama:latest`, `otbr:latest`) to tested versions. ESPHome's move to Device Builder showed how much a moving tag can change underneath us.
- InfluxDB still takes its password from `.env` (default `change-me-please`). It is local-only now; let `edge-init` generate it.
- Home Assistant's MQTT integration is set up by hand (login in `secrets/local.json`); configure it automatically.
- After `HUB_LAN_IP` changes, the broker needs `docker compose restart mosquitto` to load its new certificate.
- The agent doesn't apply a downloaded stack itself (that would need the Docker socket); the installer runs `docker compose up -d`.
- Use the node config hash that ESPHome Device Builder tracks to confirm each node runs the config we delivered.
- Thread nodes: check end to end that they reach the broker's IPv4 address through the border router.

## Phase 5: Intelligence and results (ongoing)

> **See [plan_02.md](plan_02.md) (2026-11-20).** Plan 02 expands this phase: NVIDIA Jetson camera nodes and a DGX Spark hub tier, staffless shops (with hotels as the first market), and a new Phase 6 adding Clawix as the agent orchestration layer. Plan 02 is now the working plan.

- **Gemini:** turn a retailer's free-text goals into a structured brief, summarise voice and text notes, suggest layouts, and match designers to briefs.
- **Local AI on the hub:** Ollama forecasts rush hours, suggests staff cues and gives restock alerts.
- **Results dashboard:** footfall, dwell time, conversion and actual ROI against the design's estimate. Designers use it to show their value and improve the design, which gives them a reason to keep subscribing.
- **Visual4Story:** storyboards of proposals for the retailer to review.

## Running alongside every phase

- Tests: unit tests for the engine and integration tests for the API, run against Postgres in Docker
  - _Done:_ `npm test` runs the engine unit tests and API integration tests (auth, marketplace, files and notes, Google sign-in, payments and admin, rate limits, hubs and devices) against Postgres, plus the edge-agent's tests (enrollment, config delivery, drift, credential rotation, node watching against a real MQTT broker, `edge-init` secrets and certificates). Playwright covers end-to-end flows, including connecting a hub and installing nodes.
  - _Done:_ the built edge-agent bundle is started in CI and in its Docker build, and a test keeps `edge/docker-compose.yml` identical to the generated shop stack.
- GitHub Actions to type-check, build the Docker images and run the tests (_done_: `.github/workflows/ci.yml`)
- Production deployment, backups and monitoring

---

## Open decisions

| Decision | Current assumption | Alternatives |
|---|---|---|
| Who pays | Designers subscribe; platform takes a commission on each design fee | Retailers also pay a listing fee |
| Matching | Open brief board | Platform matches or assigns briefs |
| Who installs the hardware | TBD — for now the retailer's account runs the hub setup and the Installation checklist | The designer, a certified installer network, or the retailer |

## Notes

- Time estimates are rough guesses for one developer working with Claude.
- Phase 1 starts with login and roles, because everything else depends on knowing who the user is.
- Mac mini limits: Docker on macOS has no GPU or USB passthrough, so Ollama should run directly on the Mac, and Thread needs a separate border router (see `edge/README.md`).
