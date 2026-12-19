# Verification notes

Educational prototype, not a certified medical device.

## Checked on the real boards (2026-11-14)

| Check | Result |
| --- | --- |
| Find and identify both USB serial ports | Passed |
| Read both boards at the same time through the backend | Passed |
| API values match the raw serial lines | Passed, for example `Weight: -1.06 g` → `weightGrams = -1.06` |
| Bed 01 shows the live readings on the dashboard | Passed |
| Open and close the ESP32 port without a reset | Passed, 5 cycles, 0 restarts |
| Detect the UNO restart on port open and keep the drop total | Passed |
| Discard serial data buffered before the port was opened | Passed |

## Not done yet

- **Water drip test.** Counting drops, `FLOWING`, `FLOW STOPPED` and resume have not been tried with fluid. The UNO stayed in `WAITING` during the hardware session.
- **Weight accuracy.** The scale has not been compared with a known mass.

## A problem found on the hardware

Opening the ESP32 port with DTR/RTS low reset the board. The sketch calls `tare()` in `setup()`, so the reading dropped from 437.24 g to 0.07 g: the hanging bag became the new zero.

- The backend now opens the port with both lines high and hang-up-on-close disabled.
- Bed 01 shows **CALIBRATION REQUIRED** until the operator confirms the tare, so a re-zeroed scale is not reported as an empty bag.
- [`firmware/esp32_weight_persistent_tare`](../firmware/esp32_weight_persistent_tare) proposes storing the zero offset in flash. It has not been uploaded.

To recover after a reset: remove the bag, press EN on the ESP32, wait about 3 s, hang the bag, then confirm calibration in Settings.

## Checked in software

The simulator emits the same serial lines as the two sketches, and they pass through the same parser and state model as real data.

| Scenario | Status shown |
| --- | --- |
| normal, resume, reset | NORMAL |
| flow_stopped | FLOW STOPPED |
| low_fluid | LOW FLUID |
| weight_disconnected, stale | DISCONNECTED |
| invalid_calibration | CALIBRATION REQUIRED |

Automated tests: `npm run test:backend` (78 pytest tests) and `npm test` (16 Vitest tests).

## Limitations

- Calibration is confirmed once per backend run, because the backend cannot see what happened while it was stopped.
- Remaining time is an estimate from the last 2 minutes of weight readings and never triggers an alert.
- Alert history is held in memory (300 events per bed) and is lost when the backend stops.
- The thresholds (20 % low fluid, 3 s and 5 s stale, 30 s frozen) are prototype values and are not clinically validated.
