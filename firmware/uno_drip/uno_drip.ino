
const int ldrPin = 7;

int lastState;

unsigned long drops = 0;
unsigned long lastDrop = 0;
unsigned long lastPrint = 0;

float dripRate = 0;
bool started = false;

const unsigned long stopTimeout = 10000;

void setup() {
  Serial.begin(115200);

  pinMode(ldrPin, INPUT);

  lastState = digitalRead(ldrPin);

  Serial.println("Smart IV Monitor Ready");
}

void loop() {
  unsigned long now = millis();

  int state = digitalRead(ldrPin);

  if (state == HIGH && lastState == LOW) {

    if (!started || now - lastDrop >= 100) {

      if (started) {
        dripRate = 60000.0 / (now - lastDrop);
      }

      drops++;

      lastDrop = now;
      started = true;
    }
  }

  lastState = state;

  bool stopped = started &&
                 now - lastDrop >= stopTimeout;

  if (stopped) {
    dripRate = 0;
  }

  if (now - lastPrint >= 500) {

    lastPrint = now;

    Serial.print("Drops: ");
    Serial.print(drops);

    Serial.print(" | Rate: ");
    Serial.print(dripRate, 1);
    Serial.print(" drops/min");

    Serial.print(" | Status: ");

    if (!started) {
      Serial.println("WAITING");
    }
    else if (stopped) {
      Serial.println("FLOW STOPPED");
    }
    else {
      Serial.println("FLOWING");
    }
  }
}
