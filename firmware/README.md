# Firmware notes

`uno_drip/` and `esp32_weight/` are the sketches the boards run. `esp32_weight_persistent_tare/` is a proposal and has not been uploaded.

## Arduino UNO (laser + LDR on D7)
No change proposed. Its output format and the 10 s FLOW STOPPED rule are used as-is by the backend.
The UNO resets whenever a program opens its USB port (normal Arduino behaviour). The backend expects this:
it keeps the cumulative drop total across restarts and shows `WAITING` until the next drop.

## ESP32 (load cell + HX711): `esp32_weight_persistent_tare/` (proposal)
Why: the current sketch runs `scale.tare()` in `setup()`, so every reset re-zeroes the scale with the bag hanging.
This was observed on 2026-11-14: opening the port with DTR/RTS low reset the board, and the weight went from 437.24 g to 0.07 g.

The proposal saves the zero offset in flash, never tares at boot, and tares only on a `TARE` serial command.
It keeps the exact `Weight: 437.24 g` line format, so the backend needs no change.
It will not compile until you copy your existing `CALIBRATION_FACTOR` and pin numbers into it. Those values were not available, and they must not be guessed.

The backend already avoids resetting the ESP32 when it opens the port (DTR and RTS held high, HUPCL cleared). This was verified across several open/close cycles.
