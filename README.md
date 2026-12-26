# Smart IV Bag Monitoring

![Python](https://img.shields.io/badge/Python-FastAPI-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![ESP32](https://img.shields.io/badge/ESP32-HX711-E7352C?logo=espressif&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino-UNO-00979D?logo=arduino&logoColor=white)

Academic IoT prototype built at university. It weighs an IV fluid bag, watches the drip chamber, and shows the state on a four-bed ward dashboard.

> **This is an academic IoT prototype, not a clinically validated medical device.** It is not certified, its thresholds, measurements and alerts have not been clinically validated, and it must not be used for patient care.

<img src="docs/images/photo-prototype.jpg" alt="The prototype: an IV bag hanging from the load cell on a pipe frame, the laser and LDR on either side of the drip chamber, the wired boards, and the dashboard on a laptop" width="420">

**[Watch the hardware demonstration](https://nawafalmatrafi.vercel.app/previews/iv-hardware.mp4)** (12 seconds, no sound; also in [docs/videos](docs/videos/hardware-demo.mp4)): the frame, the hanging bag, the drip sensor, the boards and the dashboard.

The screenshots below are from simulation mode, so no real IV bag is being measured in them. What has and has not been tried on the real boards:

| Area | Checked on hardware | Checked in software only |
| --- | --- | --- |
| Reading the ESP32 and Arduino UNO together over USB | Yes | |
| Opening the ESP32 port without resetting it | Yes | |
| Drop counting, flow stopped and resume with water | Not yet | Simulator and automated tests |
| Weight accuracy against a known mass | Not yet | |
| Alert priority, timers, stale and invalid data | | Simulator and automated tests |

Details are in [docs/verification-notes.md](docs/verification-notes.md).

![Ward view in simulation mode](docs/images/ward.png)

| Bed detail | Alerts |
| --- | --- |
| ![Bed detail](docs/images/bed-detail.png) | ![Alerts](docs/images/alerts.png) |

```mermaid
flowchart LR
    LC[5 kg load cell + HX711] --> E[ESP32]
    LD[Laser + LDR drip sensor] --> U[Arduino UNO]
    E -->|USB serial| B[FastAPI backend, 127.0.0.1:8000]
    U -->|USB serial| B
    S[Simulator] -.-> B
    B -->|/api| D[React dashboard, 127.0.0.1:5173]
```

The two microcontrollers stay separate. The backend reads both ports independently, one thread per device, and combines the readings in software.
**Bed 01** shows the real hardware. **Beds 02–04** are always simulated, and each is labelled **SIMULATED**.

## Hardware

| Board | Sensor | Wiring (from the sketch) | What it sends |
| --- | --- | --- | --- |
| ESP32 | Load cell with HX711 amplifier | DOUT → GPIO 4, SCK → GPIO 5 | `Weight: 437.24 g` |
| Arduino UNO R3 | Laser and LDR across the drip chamber | LDR → D7 | Drop count, drops/min and `WAITING` / `FLOWING` / `FLOW STOPPED` |

The UNO ignores pulses closer than 100 ms and reports a stop after 10 s without a drop.

## Physical prototype

The photos show the real setup. No patient is involved. The dashboard on the laptop is running in simulation mode, which its header also says (`0 live · 4 simulated`). The [video](docs/videos/hardware-demo.mp4) is cut from original footage, slowed down, and from these photos. Light and colour were corrected, and the room behind the prototype (chairs, a curtain, wall panels, sockets and a bracket) was evened out to a plain wall so the hardware is easier to see. The prototype, its wiring, the laptop and the camera movement are as recorded, and nothing was added.

| Laser and LDR at the drip chamber | ESP32, Arduino UNO and wiring | Dashboard beside the frame |
| --- | --- | --- |
| ![The drip chamber between the laser and the LDR](docs/images/photo-drip-sensor.jpg) | ![The boards on the table, wired to the sensors on the frame](docs/images/photo-boards.jpg) | ![The dashboard on a laptop beside the hanging bag](docs/images/photo-dashboard.jpg) |

---

## Quick start (macOS)

```bash
cd smart-iv-monitor
./start.sh          # live mode: reads the ESP32 and the Arduino UNO
./start.sh sim      # simulation mode: no hardware needed, all beds simulated
```

Open **http://127.0.0.1:5173**. Press **Ctrl+C** in the same terminal to stop both servers. The serial ports are closed cleanly.

On the first run, `start.sh` creates `backend/.venv` and installs `backend/requirements.txt`. It also runs `npm install` if needed.
It needs Python 3.9+ and Node.js 18+. Use Python 3.10 or later: the Starlette release available to 3.9 has published advisories. The server listens on `127.0.0.1` only.

Before starting in live mode, **close the Arduino IDE Serial Monitor**. If you don't, the ports are busy (`Resource busy`).
You don't have to restart the backend if you forget: it reports the busy port, and the process holding it, on the Device Status page, then retries every few seconds.

### Run the pieces separately

```bash
# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # first time only
.venv/bin/python -m ivmon                     # live
.venv/bin/python -m ivmon --mode simulation   # simulation
.venv/bin/python -m ivmon --list-ports        # show USB serial devices
.venv/bin/python -m ivmon --log-level DEBUG   # verbose logs (every drip line)

# dashboard (second terminal)
npm install
npm run dev        # http://127.0.0.1:5173 (proxies /api to the backend)
npm run build      # production build in dist/
```

### Tests

```bash
npm run test:backend   # 78 pytest tests: parsers, state model, simulation, API
npm test               # 16 vitest tests: status mapping, ETA, dashboard updates, labelling
```

---

## Serial ports

By default both ports are detected automatically from their USB IDs:

| Device | USB ID | Port seen on this Mac | Baud |
| --- | --- | --- | --- |
| ESP32 (CP2102) | `10c4:ea60` | `/dev/cu.usbserial-0001` | 115200 |
| Arduino UNO R3 | `2341:0043` | `/dev/cu.usbmodem1301` | 115200 |

To pin them, copy `backend/config.example.json` to `backend/config.json` and set `"port"`:

```json
{ "esp32": { "port": "/dev/cu.usbserial-0001" }, "arduino": { "port": "/dev/cu.usbmodem1301" } }
```

Port names can change if you use a different USB socket. Run `.venv/bin/python -m ivmon --list-ports` to check them.

**ESP32 reset protection.** The ESP32 firmware tares in `setup()`, so a reset with the bag hanging zeroes out the bag.
When a program opens the port with DTR/RTS low, the board resets. This was observed once on this hardware.
The backend opens the port with both lines high and the hang-up-on-close flag off, which was verified not to reset the board.
The Arduino UNO always resets when its port opens. The backend keeps the cumulative drop total across those restarts.

---

## Weight calibration and remaining fluid

The backend never guesses calibration data. Bed 01 weight goes through these checks:

1. **Calibration must be confirmed** (Settings → Weight calibration). The ESP32 tares at every start.
   The backend can't know whether the hook was empty at that moment, so the weight starts as *unverified*.
   It becomes *tare reset* again whenever an ESP32 restart is seen. Until confirmed, the status is **CALIBRATION REQUIRED**.
   The measured weight is still shown, but no remaining volume and no low-fluid alert.
2. **Empty supported weight** (empty bag plus anything on the hook that wasn't tared away) and **initial volume** must be entered in Settings.
   Without them, remaining fluid shows as *not configured*.
3. Remaining fluid = (weight − empty weight) ÷ density (1.0 g/mL for water, configurable). The percentage is limited to 0–100.
   Weights more than 15 g below the empty weight, or far below zero, are reported as **INVALID MEASUREMENT**, never as "empty".
   A weight value that hasn't changed for 30 s is also flagged, because the HX711 may have stopped updating.

Settings are saved to `backend/config.json`.

---

## Status model

Each bed has independent weight and drip channels. All active conditions are kept. The primary status is the highest one in this list:

| Priority | Status | When | Colour + icon |
| --- | --- | --- | --- |
| 1 | **FLOW STOPPED** | UNO reports `FLOW STOPPED` *and* drip data is fresh | red, stop icon |
| 2 | **DISCONNECTED** | a sensor's port is closed or silent (drip > 3 s, weight > 5 s) | neutral, unplug icon |
| 3 | **LOW FLUID** | valid remaining-fluid estimate ≤ threshold (default 20 %) | amber, warning icon |
| 4 | **INVALID MEASUREMENT** | weight implausible or frozen, or below the configured empty weight | blue, scale icon |
| 5 | **CALIBRATION REQUIRED** | calibration unverified, or tare reset by an ESP32 restart | blue, scale icon |
| 6 | **WAITING** | UNO reports `WAITING` (no first drop yet). Never treated as stopped | grey, dashed icon |
| 7 | **NORMAL** | both sensors fresh and valid, flow `FLOWING`, no other condition | green, check icon |

- A disconnected weight sensor can't hide a flow stop, because FLOW STOPPED ranks above it.
  A disconnected drip sensor can never raise FLOW STOPPED, because that requires fresh drip data.
- **Stopped duration** starts when FLOW STOPPED is first received. Repeated lines don't restart it, and it resets when flow resumes.
  If the drip data has a gap, the timer is not carried across it: it restarts and says so.
  The dashboard also shows the time since the last detected drop. That's a different number, because the firmware waits 10 s before declaring a stop.
- **Drip rate:** the firmware's rate is the interval between its last two drops. The backend shows it only when both drops happened after flow (re)started, so a long stop is never shown as a slow rate.
  It's 0 while stopped, and "—" (unknown) while waiting, stale or disconnected. A 30 s average is shown as well.
- **Total drops** survive UNO restarts: the counter offset is kept.
- Missing data is never turned into 0. Stale values are kept only as "last known" and flagged.
- **Possible causes** for a stop are listed as possibilities, never as a diagnosis.

---

## API (localhost only)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/state` | all beds (the dashboard polls this once per second) |
| GET | `/api/beds/{id}` | one bed |
| GET | `/api/beds/{id}/history?since=<ms>` | 1 Hz history (30 min) |
| GET | `/api/events` | raised / cleared / system events |
| GET | `/api/devices` | USB serial devices and the ports in use |
| POST | `/api/beds/1/calibration` | `{"action":"confirm"}` or `{"action":"revoke"}` |
| PATCH | `/api/beds/1/settings` | `emptyBagWeightG`, `initialVolumeMl`, `fluidDensityGPerMl`, `lowFluidThresholdPercent`, `fluidName` |
| POST | `/api/beds/{id}/simulation` | `{"scenario": "...", "speed": 1-120}`. **Simulated beds only**: returns 409 for the live bed |

Main bed fields (see `backend/ivmon/state.py` for all of them):

```jsonc
{
  "bedId": 1, "dataMode": "LIVE",            // or "SIMULATION"
  "primaryStatus": "FLOW_STOPPED",
  "activeAlerts": [{ "code": "FLOW_STOPPED", "status": "FLOW_STOPPED", "severity": "critical", "title": "...", "message": "...", "since": "ISO" },
                   { "code": "LOW_FLUID", ... }],
  "weightGrams": 439.6, "weightDataValid": true, "weightStatus": "OK", "calibrationState": "VERIFIED",
  "remainingFluidMl": 407.6, "remainingPercentage": 81.5, "volumeStatus": "OK",   // null + reason when unavailable
  "totalDrops": 29, "dripRate": 0.0, "dripRateAverage": null, "flowStatus": "FLOW STOPPED",
  "stoppedSince": "ISO", "stoppedDurationSeconds": 42.5, "lastDropAt": "ISO",
  "weightSensorConnected": true, "dripSensorConnected": true, "weightDataFresh": true, "dripDataFresh": true,
  "weightLastUpdated": "ISO", "dripLastUpdated": "ISO", "timestamp": "ISO",
  "devices": { "esp32": { "port": "...", "restarts": 0, "lastRawLine": "Weight: 439.60 g" }, "arduino": { ... } }
}
```

Simulation scenarios: `normal`, `low_fluid`, `flow_stopped`, `resume`, `waiting`, `weight_disconnected`, `drip_disconnected`, `stale`, `invalid_calibration`, `reset`.
The simulator emulates both firmwares and prints the same serial lines they do. Those lines go through the same parser and state model as real hardware.
The live bed is **never** switched to simulated data when a device fails. It shows DISCONNECTED instead.

---

## Where things live

| Path | Purpose |
| --- | --- |
| `start.sh` | One-command start / clean stop |
| `backend/ivmon/parsers.py` | Serial line parsers (formats taken from the real devices) |
| `backend/ivmon/state.py` | Central monitoring state model: channels, alert priority, timers |
| `backend/ivmon/serial_reader.py` | Self-reconnecting serial reader threads, no-reset open |
| `backend/ivmon/simulator.py` | Firmware emulators for simulated beds |
| `backend/ivmon/app.py` | Runtime and HTTP API |
| `backend/config.example.json` | Configuration template |
| `backend/tests/` | Backend tests |
| `src/data/api.js` | Dashboard API client |
| `src/hooks/useMonitor.jsx` | Polls the backend and keeps chart history. Makes no status decisions |
| `src/lib/bedState.js` | Backend status → label, icon and colour |
| `src/views/*` | Beds, Bed detail, Alerts, Device Status, Settings |
| `src/__tests__/` | Dashboard tests |
| `firmware/uno_drip/`, `firmware/esp32_weight/` | The sketches the two boards run |
| `firmware/esp32_weight_persistent_tare/` | A proposed ESP32 change, not uploaded |
| `docs/verification-notes.md` | What was checked on the hardware and what was not |

Logs: `backend/logs/backend-*.log` (one per `start.sh` run).

Themes: dark by default, light mode from the top bar. Colours are semantic tokens in `src/index.css`.
Red is used only for stopped flow, and every status also has an icon and text.
Smooth scrolling (Lenis) and the bed-card hover effect are turned off for users who prefer reduced motion.

## Presentation controls
**Reset Session** (software drop baseline, backend-owned) and **Reconnect Devices** are in the top bar.
API: `POST /api/beds/1/session/reset`, `POST /api/devices/reconnect`.

Developed with AI assistance.
