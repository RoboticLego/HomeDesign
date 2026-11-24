/*
  ShopDesign: XIAO MG24 Sense as a USB serial sensor node.

  The MG24 has no Wi-Fi and doesn't run ESPHome, so it can't reach the hub's
  MQTT broker by itself. This sketch reads the on-board sensors and prints one
  JSON line per second over USB serial. bridge.mjs (next to this folder) turns
  those lines into the same MQTT topics an ESPHome node publishes.

  Output, once a second:
    {"fw":"mg24-serial-node 0.1.0","sound":12,"moving":false,"imu":true}

  sound   0–100, loudness from the MSM381 analog microphone
  moving  true when the LSM6DS3TR-C accelerometer sees a jolt (e.g. a door)
  imu     false if the motion sensor didn't answer

  Board: Seeed Studio XIAO MG24 (Sense), core SiliconLabs:silabs.
*/

#include <SilabsMicrophoneAnalog.h>
#include <Wire.h>

#define FW_VERSION "mg24-serial-node 0.1.0"

// Microphone (from Silicon Labs' MicrophoneVolume example for this board).
#define MIC_DATA_PIN PC9
#define MIC_PWR_PIN PC8
#define NUM_SAMPLES 128
#define MIC_VALUE_MIN 735
#define MIC_VALUE_MAX 900

// Motion sensor: LSM6DS3TR-C on the second I2C bus, powered from PD5.
#define IMU_PWR_PIN PD5
#define IMU_ADDR 0x6A
#define REG_WHO_AM_I 0x0F
#define REG_CTRL1_XL 0x10
#define REG_OUTX_L_XL 0x28
#define MOVE_THRESHOLD 0.08f  // change in g between samples that counts as a jolt

uint32_t mic_buffer[NUM_SAMPLES];
uint32_t mic_local[NUM_SAMPLES];
volatile bool mic_ready = false;
MicrophoneAnalog mic(MIC_DATA_PIN, MIC_PWR_PIN);

bool imu_ok = false;
float last_g = 1.0f;
bool moved_since_report = false;
float sound_peak = 0;
unsigned long last_report = 0;

void mic_cb() {
  memcpy(mic_local, mic_buffer, sizeof(mic_buffer));
  mic_ready = true;
}

uint8_t imu_read8(uint8_t reg) {
  Wire1.beginTransmission(IMU_ADDR);
  Wire1.write(reg);
  if (Wire1.endTransmission(false) != 0) return 0;
  if (Wire1.requestFrom(IMU_ADDR, (uint8_t)1) != 1) return 0;
  return Wire1.read();
}

void imu_write8(uint8_t reg, uint8_t val) {
  Wire1.beginTransmission(IMU_ADDR);
  Wire1.write(reg);
  Wire1.write(val);
  Wire1.endTransmission();
}

bool imu_accel_g(float &g) {
  Wire1.beginTransmission(IMU_ADDR);
  Wire1.write(REG_OUTX_L_XL);
  if (Wire1.endTransmission(false) != 0) return false;
  if (Wire1.requestFrom(IMU_ADDR, (uint8_t)6) != 6) return false;
  int16_t v[3];
  for (int i = 0; i < 3; i++) {
    uint8_t lo = Wire1.read(), hi = Wire1.read();
    v[i] = (int16_t)((hi << 8) | lo);
  }
  // ±2 g range: 0.061 mg per bit.
  float x = v[0] * 0.000061f, y = v[1] * 0.000061f, z = v[2] * 0.000061f;
  g = sqrtf(x * x + y * y + z * z);
  return true;
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LED_BUILTIN_INACTIVE);

  pinMode(IMU_PWR_PIN, OUTPUT);
  digitalWrite(IMU_PWR_PIN, HIGH);
  delay(50);
  Wire1.begin();
  imu_ok = imu_read8(REG_WHO_AM_I) == 0x6A;
  if (imu_ok) imu_write8(REG_CTRL1_XL, 0x40);  // 104 Hz, ±2 g

  mic.begin(mic_buffer, NUM_SAMPLES);
  mic.startSampling(mic_cb);
}

void loop() {
  if (mic_ready) {
    mic_ready = false;
    float avg = mic.getAverage(mic_local, NUM_SAMPLES);
    float level = constrain(avg, MIC_VALUE_MIN, MIC_VALUE_MAX);
    level = (level - MIC_VALUE_MIN) * 100.0f / (MIC_VALUE_MAX - MIC_VALUE_MIN);
    if (level > sound_peak) sound_peak = level;
  }

  if (imu_ok) {
    float g;
    if (imu_accel_g(g)) {
      if (fabsf(g - last_g) > MOVE_THRESHOLD) moved_since_report = true;
      last_g = g;
    }
  }

  unsigned long now = millis();
  if (now - last_report >= 1000) {
    last_report = now;
    Serial.print("{\"fw\":\"" FW_VERSION "\",\"sound\":");
    Serial.print((int)sound_peak);
    Serial.print(",\"moving\":");
    Serial.print(moved_since_report ? "true" : "false");
    Serial.print(",\"imu\":");
    Serial.print(imu_ok ? "true" : "false");
    Serial.println("}");
    // Blink once per report so you can see it's alive.
    digitalWrite(LED_BUILTIN, LED_BUILTIN_ACTIVE);
    delay(20);
    digitalWrite(LED_BUILTIN, LED_BUILTIN_INACTIVE);
    sound_peak = 0;
    moved_since_report = false;
  }
  delay(10);
}
