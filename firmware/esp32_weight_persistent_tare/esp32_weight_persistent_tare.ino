/*
  PROPOSED firmware for the ESP32 + HX711 weight monitor.  NOT UPLOADED.  Review before use.

  Problem it solves
  -----------------
  The current firmware calls scale.tare() in setup(). Any reset (power, EN button, or a
  serial program toggling DTR/RTS) re-zeros the scale with whatever is hanging on it,
  so a hanging IV bag suddenly reads ~0 g. This sketch:

    * does NOT tare at boot; it restores the zero offset saved in flash (NVS),
    * tares only when asked: send the line  TARE  over serial (with nothing hanging),
    * keeps the SAME output format the backend already parses:  "Weight: 437.24 g",
    * prints one reading per second instead of flooding the port,
    * prints "HX711 not detected!" if the amplifier does not answer (also already parsed).

  Before compiling
  ----------------
  1. Copy CALIBRATION_FACTOR and the two pin numbers from your CURRENT working sketch.
     They are intentionally left undefined: this file must never invent calibration data.
  2. Upload, remove the bag, send  TARE  once from a serial monitor (115200 baud, newline).
  3. From then on, resets keep the zero point. Re-tare only when the hardware changes.

  Requires the "HX711" library by Bogdan Necula (the usual Arduino library).
*/
#include <Arduino.h>
#include <HX711.h>
#include <Preferences.h>

// ---- COPY THESE FROM YOUR CURRENT FIRMWARE -----------------------------------------
// #define HX711_DOUT_PIN  ??
// #define HX711_SCK_PIN   ??
// #define CALIBRATION_FACTOR  ??f
// -------------------------------------------------------------------------------------
#if !defined(HX711_DOUT_PIN) || !defined(HX711_SCK_PIN) || !defined(CALIBRATION_FACTOR)
#error "Copy HX711_DOUT_PIN, HX711_SCK_PIN and CALIBRATION_FACTOR from your existing working sketch."
#endif

HX711 scale;
Preferences prefs;
String line;

void saveOffset(long offset) {
  prefs.putLong("offset", offset);
  prefs.putBool("tared", true);
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("Smart IV Monitoring System");  // the backend recognises this as a restart
  prefs.begin("ivscale", false);

  scale.begin(HX711_DOUT_PIN, HX711_SCK_PIN);
  scale.set_scale(CALIBRATION_FACTOR);

  if (!scale.wait_ready_timeout(2000)) {
    Serial.println("HX711 not detected!");
  }

  if (prefs.getBool("tared", false)) {
    scale.set_offset(prefs.getLong("offset", 0));
    Serial.println("Zero offset restored from flash (no tare at boot).");
  } else {
    // Never auto-tare: the backend will keep the weight marked as needing calibration.
    Serial.println("No saved zero offset. Remove the bag and send TARE.");
  }
  Serial.println("Ready to measure weight.");
}

void handleCommand(const String &cmd) {
  if (cmd == "TARE") {
    if (scale.wait_ready_timeout(2000)) {
      scale.tare(20);
      saveOffset(scale.get_offset());
      Serial.println("Tare completed!");  // the backend marks calibration for re-confirmation
    } else {
      Serial.println("HX711 not detected!");
    }
  }
}

void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      line.trim();
      if (line.length()) handleCommand(line);
      line = "";
    } else if (line.length() < 32) {
      line += c;
    }
  }

  static unsigned long last = 0;
  if (millis() - last >= 1000) {
    last = millis();
    if (scale.wait_ready_timeout(500)) {
      float w = scale.get_units(5);
      Serial.print("Weight: ");
      Serial.print(w, 2);
      Serial.println(" g");
    } else {
      Serial.println("HX711 not detected!");
    }
  }
}
