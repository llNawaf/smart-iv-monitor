
#include "HX711.h"

#define DOUT 4
#define SCK 5

HX711 scale;

float calibrationFactor = 55.5;
void setup() {
  Serial.begin(115200);

  scale.begin(DOUT, SCK);

  Serial.println("Smart IV Monitoring System");
  Serial.println("Starting...");

  delay(2000);

  scale.set_scale(calibrationFactor);

  if (scale.wait_ready_timeout(3000)) {
    scale.tare(20);
    Serial.println("Tare completed!");
    Serial.println("Ready to measure weight.");
  } else {
    Serial.println("HX711 not detected!");
    while (true) {
      delay(1000);
    }
  }
}

void loop() {
  if (scale.is_ready()) {
    float weight = scale.get_units(10);

    Serial.print("Weight: ");
    Serial.print(weight, 2);
    Serial.println(" g");
  } else {
    Serial.println("HX711 not detected!");
  }

  delay(500);
}
