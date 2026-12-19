> Working log from development (2026-11). Some file names it mentions are not part of this repository.

# Project Status: Smart IV Bag Monitoring

_Status as of 2026-11-14. Educational prototype, not a certified medical device._

## Summary

| Area | Result |
| --- | --- |
| Backend (Python, FastAPI, pyserial) | ✅ Implemented, runs in live and simulation mode |
| Both microcontrollers read independently | ✅ Verified with the real devices |
| Monitoring logic (status priority, timers, validity) | ✅ Implemented in the backend; 54 automated tests pass |
| Dashboard integration (Bed 01 live, Beds 02–04 simulated) | ✅ Verified in headless Chromium, dark/light, desktop/phone |
| Frontend tests | ✅ 11 pass |
| Frontend production build | ✅ `vite build` succeeds |
| One-command start / clean stop | ✅ `./start.sh`, verified twice in live mode and once in simulation |
| **Real drop test / flow-stop test with hardware** | ⏳ **Not done.** Needs water flowing (physical action) |
| **ESP32 weight calibration** | ⚠️ **Needs physical action.** See "Calibration incident" below |
| Emergency code display | ℹ️ Not present in the existing project, so nothing was changed or added |

## ⚠️ Calibration incident (read this first)

During the first read of the ESP32 port, before the backend existed, my inspection script opened the port with DTR/RTS **low**.
This **reset the ESP32**. The serial log shows `rst:… POWERON_RESET`, `Tare completed!` and `HX711 not detected!`.
The weight dropped from **437.24 g** to **0.07 g**: the firmware's `tare()` in `setup()` zeroed whatever was hanging on the load cell.
If the IV bag was hanging at the time, the current zero point includes the bag. Since then the weight reads about −0.9 to −1.5 g.

What's in place now:
- The backend opens the ESP32 port with DTR/RTS **high** and the hang-up-on-close flag cleared.
  This was verified across 5 open/close cycles (restart counter 0 every time).
- The backend shows Bed 01 as **CALIBRATION REQUIRED**, not as an empty bag, until the calibration is confirmed.

**What you need to do:** remove the bag → press the ESP32 **EN/reset** button → wait about 3 s → hang the bag →
open Settings → tick the box → **Confirm calibration**. Then enter the **empty supported weight** and the **initial volume** in Settings.
The calibration factor is in the firmware and was not changed.

## What was implemented

**Backend (`backend/`):**
- `ivmon/parsers.py`: parsers for the exact line formats observed on the devices, plus the ESP32 boot banner, `Tare completed!`, `HX711 not detected!` and `Smart IV Monitor Ready`.
- `ivmon/state.py`: the central state model.
  - Separate `WeightChannel` and `DripChannel`.
  - Validity: fresh, stale, frozen, implausible, calibration.
  - Remaining volume, only when calibration is confirmed and the bag is configured.
  - Seven statuses with a fixed priority. All simultaneous conditions are kept.
  - Stopped-duration timer from the transition, which restarts honestly after a data gap.
  - Drip rate trusted only after 2 drops since flow (re)started. Cumulative drops survive UNO restarts.
  - Event log; 1 Hz history.
- `ivmon/serial_reader.py`: one thread per device.
  - Finds ports automatically by USB ID; can be pinned in config.
  - Opens the ESP32 without resetting it and discards input that queued up while closed.
  - Reports busy ports with the process holding them (never kills anything). Reconnects with backoff.
- `ivmon/simulator.py`: emulators for both firmwares (including the UNO's 100 ms debounce, 10 s stop rule and two-drop rate).
  Simulated beds go through the same parser and state code as real hardware. 10 scenarios.
- `ivmon/app.py`: runtime and API on 127.0.0.1 only.
  - CORS limited to the local dashboard origins.
  - Simulation endpoints refuse the live bed (409).
- `ivmon/config.py`: defaults plus `config.json`. Validated Bed 01 settings, saved to disk.
  Unknown values (empty bag weight, initial volume) default to `null`, never a guess.

**Dashboard (`src/`):** existing design kept: layout, tokens, dark default, bed cards, IV bag, charts, Lenis.
The data layer was replaced, because the old dashboard ran its own simulator and its own status rules.
- `useMonitor.jsx` polls `/api/state` once per second and keeps chart history. The backend makes every status decision.
  If the backend is unreachable, beds show **Backend offline** with no values.
- **LIVE / SIMULATED** badges on every bed card and detail page; banner in simulation mode.
- **Bed cards:** primary status plus "Also: …" chips for secondary conditions; stopped timer; drops, rate and weight.
- **New tones:** Disconnected (neutral) and Calibration (blue), so red stays for stopped flow. Every status has an icon and text.
- **Bed detail:**
  - Calibration notice; "Active conditions" list.
  - Flow-stopped panel showing both "stopped alert active for" and "since last detected drop".
  - Possible causes, with a weight-based note.
- **Settings:** calibration confirmation flow; Bed 01 fluid settings saved to the backend; simulation controls for simulated beds.
- **Device Status:** both devices with port, last data, restarts, malformed-line count, last raw serial line; USB device list.
- **Alerts:** backend events for all beds, acknowledgements, CSV export.

**Other:** `start.sh`, `backend/config.example.json`, `backend/requirements.txt` (pinned), `firmware/` (proposal, not uploaded), README, tests.
Dev dependencies added: `vitest`, `jsdom` (for frontend tests).
The original dashboard source is kept in `.original-dashboard-backup/`.

### Files

- **Created:**
  - Backend: `backend/ivmon/{__init__,__main__,app,config,parsers,serial_reader,simulator,state}.py`, `backend/tests/{conftest,test_parsers,test_state,test_simulation_and_api}.py`, `backend/requirements.txt`, `backend/config.example.json`
  - Dashboard: `src/data/api.js`, `src/__tests__/{fixtures.js,logic.test.js,dashboard.test.jsx}`
  - Other: `firmware/README.md`, `firmware/esp32_weight_persistent_tare/esp32_weight_persistent_tare.ino`, `start.sh`, `PROJECT_STATUS.md`, `.original-dashboard-backup/`
- **Modified:**
  - Dashboard: `src/config.js`, `src/hooks/{useMonitor.jsx,useBeds.js}`, `src/lib/{analysis.js,bedState.js}`, `src/views/{Beds,BedDetail,Alerts,Devices,Settings}.jsx`
  - Components: `src/components/{beds/BedGrid.jsx,layout/shell.jsx,ui/primitives.jsx}`, `src/components/monitor/{AlertItem,ChartCard,DemoControls,FlowStopped,ReadingsTable,TrendChart,cards}.jsx`, `src/components/monitor/devices.js`
  - Project: `vite.config.js`, `package.json`, `package-lock.json`, `README.md`, `.gitignore`
- **Removed (replaced by the backend):** `src/data/simulatedSource.js`, `src/data/esp32Sources.js`, `src/data/normalize.js`

## Skills used

- **UI UX Pro Max:** the plugin is **not installed**; the `/plugin install` commands were not run.
  Its guideline database was queried from a downloaded copy. Applied: status by icon and text as well as colour; 4.5:1 contrast; visible save feedback.
  No healthcare-specific match was found, so red-only-for-stopped-flow follows your brief.
- **claude-in-chrome:** loaded, but the Chrome extension didn't respond (Chrome was probably waiting for you).
  Visual QA was done instead with Playwright's headless Chromium (already on this Mac) driven over the DevTools protocol:
  - 12 screenshots: dark and light, 1440 px and 390 px, every status.
  - Horizontal-overflow check on each page: none found.
- Engineering and testing: done directly. Tests were written per requirement, run, failures investigated, and fixes re-run.
  QA found and fixed three bugs: Alerts page showed only Bed 01; beds stuck on "Connecting" when the backend was down at load; `start.sh` left servers running on stop.
  It also cleaned up two smaller issues: start-up noise in the event log and two text glitches.

## Architecture

The two devices stay separate, as specified: ESP32 → USB → backend ← USB ← Arduino UNO. The backend serves `/api` on 127.0.0.1:8000.
The Vite dashboard on 127.0.0.1:5173 proxies `/api` to it. Nothing is sent to any internet service.

## Serial ports detected

| Device | Port | USB ID | Evidence |
| --- | --- | --- | --- |
| ESP32 | `/dev/cu.usbserial-0001` | `10c4:ea60` (Silicon Labs CP2102) | `Weight: -1.28 g` lines at about 1 line/s |
| Arduino UNO R3 | `/dev/cu.usbmodem1301` | `2341:0043` | `Smart IV Monitor Ready`, then `Drops: 0 \| Rate: 0.0 drops/min \| Status: WAITING` every 0.5 s |

Neither port was occupied by another process during testing.

## Real hardware tests

| Test | Result |
| --- | --- |
| Find and identify both ports | ✅ |
| Read both devices at the same time through the backend | ✅ |
| API values match the raw serial lines (`lastRawLine` vs `weightGrams`, `flowStatus`, drops) | ✅ e.g. `Weight: -1.06 g` → `weightGrams = -1.06` |
| Bed 01 shows the live readings in the dashboard | ✅ |
| Open/close the ESP32 port without a reset (backend method) | ✅ 5 cycles, 0 restarts |
| UNO restart on port open is detected; total kept | ✅ |
| Stale/old buffered data not treated as fresh | ✅ input flushed on open |
| Drops counted, FLOWING, FLOW STOPPED, resume, **with water** | ⏳ Not done: needs a physical drip test. The UNO stayed `WAITING` (0 drops) all session |
| Weight accuracy against a known mass | ⏳ Not done: needs the re-tare above first |

## Simulation tests (through the API, same rules as hardware)

Walked through on Bed 01 in `./start.sh sim`:

| Scenario | Result |
| --- | --- |
| normal | NORMAL |
| flow_stopped | FLOW_STOPPED (rate 0, timer counting) |
| resume | NORMAL (timer back to 0, rate valid again) |
| low_fluid | LOW_FLUID |
| weight_disconnected | DISCONNECTED |
| stale | DISCONNECTED (rate and stopped time unknown, not 0) |
| invalid_calibration | CALIBRATION_REQUIRED |
| reset | NORMAL |

The demo beds also showed FLOW_STOPPED, LOW_FLUID and NORMAL at the same time.

## Automated tests

- `npm run test:backend`: **54 passed.** Covers requirements 1–15, 17, 19 and the API contract.
  Includes the exact boot sequence that reset the real ESP32, simultaneous alerts, timer behaviour, restarts, stale data, CORS, and refusal of simulation on the live bed.
- `npm test`: **11 passed.** Covers requirement 16 (dashboard updates on API change without reload), 18 (LIVE vs SIMULATED labels), no values when the backend is down, no invented percentages, and red reserved for stopped flow.
- `npm run build`: **succeeds.** One warning: the JS bundle is about 787 kB (recharts + motion). Harmless for a local prototype.

## Known limitations

- **Firmware source:** not in the project folder. Searching `~/Documents` was blocked by a macOS privacy prompt.
  The output formats were taken from the live devices instead. The proposed ESP32 firmware needs your calibration factor and pin numbers copied in.
- **ESP32 output rate:** seen at about 700 lines/s during the first minutes, then about 1 line/s. The cause can't be confirmed without the firmware.
  The backend handles both: repeated values are deduplicated, and a value frozen for 30 s is flagged as INVALID MEASUREMENT.
- **Calibration after a backend restart:** calibration is confirmed per backend run, because the backend can't see what happened while it wasn't running.
  To skip this, set `weight.calibrationVerifiedAtStartup: true` in `config.json`.
- **Time remaining:** an estimate from the last 2 minutes of weight trend. Display only; it never triggers alerts.
- **Last-drop time:** has the resolution of the UNO's 0.5 s output.
- **Alert history:** kept in backend memory (300 events per bed). It's lost when the backend stops; use Export to keep it.
- **Thresholds:** low fluid 20 %, stale 3 s / 5 s, frozen 30 s. These are prototype values, not clinically validated.

## Physical actions still required

1. Re-tare the ESP32 with nothing hanging, then confirm calibration in Settings (see the calibration incident above).
2. Measure the empty supported weight (empty bag on the hook) and enter it in Settings, together with the initial volume.
3. Run a water drip test and check that Bed 01 shows FLOWING → drops increasing → FLOW STOPPED after 10 s → FLOWING again.
4. Optionally, review and upload `firmware/esp32_weight_persistent_tare` so resets no longer re-zero the scale.

## Start commands

```bash
cd path/to/iv-monitor
./start.sh          # live hardware
./start.sh sim      # simulation only
# Ctrl+C stops both servers and closes the serial ports
```

Dashboard: **http://127.0.0.1:5173**. Backend API: http://127.0.0.1:8000/api/state

Close the Arduino IDE Serial Monitor before starting in live mode.
