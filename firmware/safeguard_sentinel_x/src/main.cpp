/**
 * SAFEGUARD SENTINEL-X - ESP32-S3 N8R2 V1.3 Production Firmware
 *
 * Implements:
 *  - Independent local hazard detection & alarm (works offline without Wi-Fi/MQTT)
 *  - Non-blocking sensor sampling (MQ-2 ADC, IR Flame DO, DHT11/DHT22)
 *  - Debounce, hysteresis, sensor-fault detection, and NVS-persisted thresholds
 *  - Authenticated MQTT telemetry, status heartbeat, instant alerts, LWT, & config sync
 *  - NTP UTC timestamping and automatic non-blocking Wi-Fi/MQTT reconnection
 */

#include <Arduino.h>
#include <WiFi.h>
#if MQTT_USE_TLS
#include <WiFiClientSecure.h>
#endif
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <Preferences.h>
#include <time.h>

#include "config.h"
#if __has_include("secrets.h")
  #include "secrets.h"
#else
  #warning "secrets.h not found! Falling back to secrets.h.example placeholders."
  #include "secrets.h.example"
#endif

// ------------------------------------------------------------------------------
// Hazard State Machine
// ------------------------------------------------------------------------------
enum HazardState {
  HAZARD_SAFE = 0,
  HAZARD_SENSOR_ERROR = 1,
  HAZARD_HIGH_TEMP = 2,
  HAZARD_GAS_SMOKE = 3,
  HAZARD_CRITICAL_FLAME = 4
};

struct RuntimeConfig {
  int gasThreshold = DEFAULT_GAS_THRESHOLD;
  int gasHysteresis = DEFAULT_GAS_HYSTERESIS;
  float tempThreshold = DEFAULT_TEMP_THRESHOLD;
  float tempHysteresis = DEFAULT_TEMP_HYSTERESIS;
  unsigned long sampleIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS;
  bool buzzerEnabled = true;
};

struct SensorSnapshot {
  int gasRaw = 0;
  String gasLevel = "NORMAL";
  bool flameDetected = false;
  float temperature = NAN;
  float humidity = NAN;
  bool dhtFault = false;
  bool gasFault = false;
  String faultDetail = "";
  HazardState hazard = HAZARD_SAFE;
};

// ------------------------------------------------------------------------------
// Global Objects & State
// ------------------------------------------------------------------------------
DHT dht(PIN_DHT_DATA, DHT_MODEL);
Preferences prefs;

#if MQTT_USE_TLS
WiFiClientSecure netClient;
#else
WiFiClient netClient;
#endif
PubSubClient mqttClient(netClient);

RuntimeConfig runtimeCfg;
SensorSnapshot currentSnap;

char topicTelemetry[96];
char topicStatus[96];
char topicAlerts[96];
char topicAvailability[96];
char topicConfig[96];

unsigned long bootMillis = 0;
unsigned long lastFlamePollMs = 0;
unsigned long lastSampleMs = 0;
unsigned long lastHeartbeatMs = 0;
unsigned long lastMqttRetryMs = 0;
unsigned long lastWifiCheckMs = 0;
unsigned long lastBuzzerToggleMs = 0;
bool buzzerPulseState = false;

int flameConsecutive = 0;
int gasConsecutive = 0;
int tempConsecutive = 0;
bool gasAlarmActive = false;
bool tempAlarmActive = false;
bool flameAlarmActive = false;
HazardState prevPublishedHazard = HAZARD_SAFE;

// ------------------------------------------------------------------------------
// Helper Functions
// ------------------------------------------------------------------------------
const char* hazardToString(HazardState state) {
  switch (state) {
    case HAZARD_CRITICAL_FLAME: return "CRITICAL_FLAME_DETECTED";
    case HAZARD_GAS_SMOKE:      return "GAS_SMOKE_WARNING";
    case HAZARD_HIGH_TEMP:      return "HIGH_TEMPERATURE_WARNING";
    case HAZARD_SENSOR_ERROR:   return "SENSOR_ERROR";
    default:                    return "SAFE";
  }
}

String getIsoTimestamp() {
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 10)) {
    char buf[32];
    strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
    return String(buf);
  }
  return "";
}

void loadConfigFromNVS() {
  prefs.begin("safeguard", true);
  runtimeCfg.gasThreshold = prefs.getInt("gas_th", DEFAULT_GAS_THRESHOLD);
  runtimeCfg.gasHysteresis = prefs.getInt("gas_hys", DEFAULT_GAS_HYSTERESIS);
  runtimeCfg.tempThreshold = prefs.getFloat("temp_th", DEFAULT_TEMP_THRESHOLD);
  runtimeCfg.tempHysteresis = prefs.getFloat("temp_hys", DEFAULT_TEMP_HYSTERESIS);
  runtimeCfg.sampleIntervalMs = prefs.getULong("sample_ms", DEFAULT_SAMPLE_INTERVAL_MS);
  runtimeCfg.buzzerEnabled = prefs.getBool("buzzer_en", true);
  prefs.end();

  Serial.printf("[CFG] Loaded NVS: gas=%d (hys=%d), temp=%.1fC (hys=%.1fC), interval=%lums, buzzer=%s\n",
                runtimeCfg.gasThreshold, runtimeCfg.gasHysteresis,
                runtimeCfg.tempThreshold, runtimeCfg.tempHysteresis,
                runtimeCfg.sampleIntervalMs, runtimeCfg.buzzerEnabled ? "ON" : "OFF");
}

void saveConfigToNVS() {
  prefs.begin("safeguard", false);
  prefs.putInt("gas_th", runtimeCfg.gasThreshold);
  prefs.putInt("gas_hys", runtimeCfg.gasHysteresis);
  prefs.putFloat("temp_th", runtimeCfg.tempThreshold);
  prefs.putFloat("temp_hys", runtimeCfg.tempHysteresis);
  prefs.putULong("sample_ms", runtimeCfg.sampleIntervalMs);
  prefs.putBool("buzzer_en", runtimeCfg.buzzerEnabled);
  prefs.end();
}

void driveBuzzerHardware(bool active, uint16_t freqHz) {
  if (!active || !runtimeCfg.buzzerEnabled) {
    if (BUZZER_IS_PASSIVE) {
      noTone(PIN_BUZZER);
    } else {
      digitalWrite(PIN_BUZZER, BUZZER_ACTIVE_HIGH ? LOW : HIGH);
    }
    return;
  }

  if (BUZZER_IS_PASSIVE) {
    tone(PIN_BUZZER, freqHz);
  } else {
    digitalWrite(PIN_BUZZER, BUZZER_ACTIVE_HIGH ? HIGH : LOW);
  }
}

void updateLocalActuators(unsigned long nowMs) {
  HazardState hz = currentSnap.hazard;

  if (hz == HAZARD_SAFE) {
    digitalWrite(PIN_GREEN_LED, HIGH);
    digitalWrite(PIN_RED_LED, LOW);
    driveBuzzerHardware(false, 0);
    buzzerPulseState = false;
    return;
  }

  digitalWrite(PIN_GREEN_LED, LOW);
  digitalWrite(PIN_RED_LED, HIGH);

  if (hz == HAZARD_CRITICAL_FLAME) {
    // Urgent rapid alarm cadence for flame detection
    if (nowMs - lastBuzzerToggleMs >= 150) {
      lastBuzzerToggleMs = nowMs;
      buzzerPulseState = !buzzerPulseState;
      driveBuzzerHardware(buzzerPulseState, BUZZER_CRIT_FREQ_HZ);
    }
  } else if (hz == HAZARD_GAS_SMOKE || hz == HAZARD_HIGH_TEMP) {
    // Steady warning pulse cadence
    if (nowMs - lastBuzzerToggleMs >= 450) {
      lastBuzzerToggleMs = nowMs;
      buzzerPulseState = !buzzerPulseState;
      driveBuzzerHardware(buzzerPulseState, BUZZER_WARN_FREQ_HZ);
    }
  } else {
    // SENSOR_ERROR: Red LED ON, buzzer OFF to distinguish fault from fire/gas alarm
    driveBuzzerHardware(false, 0);
  }
}

int readAveragedMQ2() {
  long sum = 0;
  for (int i = 0; i < MQ2_ADC_SAMPLES; i++) {
    sum += analogRead(PIN_MQ2_AO);
    delayMicroseconds(250);
  }
  return static_cast<int>(sum / MQ2_ADC_SAMPLES);
}

void evaluateHazardState() {
  // Precedence: CRITICAL_FLAME > GAS_SMOKE > HIGH_TEMP > SENSOR_ERROR > SAFE
  if (flameAlarmActive) {
    currentSnap.hazard = HAZARD_CRITICAL_FLAME;
  } else if (gasAlarmActive) {
    currentSnap.hazard = HAZARD_GAS_SMOKE;
  } else if (tempAlarmActive) {
    currentSnap.hazard = HAZARD_HIGH_TEMP;
  } else if (currentSnap.dhtFault || currentSnap.gasFault) {
    currentSnap.hazard = HAZARD_SENSOR_ERROR;
  } else {
    currentSnap.hazard = HAZARD_SAFE;
  }
}

// ------------------------------------------------------------------------------
// MQTT Publishing & Config Subscription
// ------------------------------------------------------------------------------
void publishAlert(const char* alertType, const char* severity, const String& desc,
                  const String& valueStr, const String& threshStr) {
  if (!mqttClient.connected()) return;

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["alert_type"] = alertType;
  doc["severity"] = severity;
  doc["description"] = desc;
  doc["triggered_value"] = valueStr;
  doc["threshold_value"] = threshStr;
  doc["data_source"] = "hardware";
  String ts = getIsoTimestamp();
  if (ts.length() > 0) doc["timestamp"] = ts;

  char buffer[384];
  size_t len = serializeJson(doc, buffer, sizeof(buffer));
  mqttClient.publish(topicAlerts, buffer, len);
}

void publishTelemetry() {
  if (!mqttClient.connected()) return;

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["gas_raw"] = currentSnap.gasRaw;
  doc["gas_level"] = currentSnap.gasLevel;
  doc["flame_detected"] = currentSnap.flameDetected;
  if (!isnan(currentSnap.temperature)) {
    doc["temperature"] = roundf(currentSnap.temperature * 100.0f) / 100.0f;
  } else {
    doc["temperature"] = nullptr;
  }
  if (!isnan(currentSnap.humidity)) {
    doc["humidity"] = roundf(currentSnap.humidity * 100.0f) / 100.0f;
  } else {
    doc["humidity"] = nullptr;
  }
  doc["hazard_status"] = hazardToString(currentSnap.hazard);
  doc["data_source"] = "hardware";
  doc["wifi_rssi"] = WiFi.RSSI();
  doc["uptime_seconds"] = (millis() - bootMillis) / 1000UL;
  doc["firmware_version"] = FIRMWARE_VERSION;
  doc["sensor_fault"] = (currentSnap.dhtFault || currentSnap.gasFault);
  if (currentSnap.faultDetail.length() > 0) {
    doc["sensor_fault_detail"] = currentSnap.faultDetail;
  }
  String ts = getIsoTimestamp();
  if (ts.length() > 0) doc["timestamp"] = ts;

  char buffer[512];
  size_t len = serializeJson(doc, buffer, sizeof(buffer));
  bool ok = mqttClient.publish(topicTelemetry, buffer, len);
  if (!ok) {
    Serial.println("[MQTT] Failed to publish telemetry.");
  }
}

void publishStatusHeartbeat() {
  if (!mqttClient.connected()) return;

  JsonDocument doc;
  doc["device_id"] = DEVICE_ID;
  doc["availability"] = "online";
  doc["wifi_rssi"] = WiFi.RSSI();
  doc["ip_address"] = WiFi.localIP().toString();
  doc["firmware_version"] = FIRMWARE_VERSION;
  doc["uptime_seconds"] = (millis() - bootMillis) / 1000UL;
  doc["dht_model"] = (DHT_MODEL == DHT11) ? "DHT11" : "DHT22";
  doc["gas_threshold"] = runtimeCfg.gasThreshold;
  doc["temp_threshold"] = runtimeCfg.tempThreshold;
  doc["data_source"] = "hardware";
  String ts = getIsoTimestamp();
  if (ts.length() > 0) doc["timestamp"] = ts;

  char buffer[384];
  size_t len = serializeJson(doc, buffer, sizeof(buffer));
  mqttClient.publish(topicStatus, buffer, len);
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, topicConfig) != 0) return;

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (err) {
    Serial.printf("[MQTT] Invalid config JSON: %s\n", err.c_str());
    return;
  }

  bool changed = false;
  if (doc["gas_threshold"].is<int>()) {
    int val = doc["gas_threshold"].as<int>();
    if (val >= 300 && val <= 4095) {
      runtimeCfg.gasThreshold = val;
      changed = true;
    }
  }
  if (doc["gas_hysteresis"].is<int>()) {
    int val = doc["gas_hysteresis"].as<int>();
    if (val >= 20 && val <= 1000) {
      runtimeCfg.gasHysteresis = val;
      changed = true;
    }
  }
  if (doc["temp_threshold"].is<float>() || doc["temp_threshold"].is<int>()) {
    float val = doc["temp_threshold"].as<float>();
    if (val >= 15.0f && val <= 100.0f) {
      runtimeCfg.tempThreshold = val;
      changed = true;
    }
  }
  if (doc["temp_hysteresis"].is<float>() || doc["temp_hysteresis"].is<int>()) {
    float val = doc["temp_hysteresis"].as<float>();
    if (val >= 0.5f && val <= 20.0f) {
      runtimeCfg.tempHysteresis = val;
      changed = true;
    }
  }
  if (doc["sample_interval_ms"].is<unsigned long>()) {
    unsigned long val = doc["sample_interval_ms"].as<unsigned long>();
    if (val >= 500 && val <= 60000) {
      runtimeCfg.sampleIntervalMs = val;
      changed = true;
    }
  }
  if (doc["buzzer_enabled"].is<bool>()) {
    runtimeCfg.buzzerEnabled = doc["buzzer_enabled"].as<bool>();
    changed = true;
  }

  if (changed) {
    saveConfigToNVS();
    Serial.printf("[CFG] Synced from MQTT -> gas=%d, temp=%.1fC, interval=%lums, buzzer=%s\n",
                  runtimeCfg.gasThreshold, runtimeCfg.tempThreshold,
                  runtimeCfg.sampleIntervalMs, runtimeCfg.buzzerEnabled ? "ON" : "OFF");
    publishStatusHeartbeat();
  }
}

void ensureWifiConnected(unsigned long nowMs) {
  if (WiFi.status() == WL_CONNECTED) return;
  if (nowMs - lastWifiCheckMs < 5000) return;
  lastWifiCheckMs = nowMs;

  Serial.printf("[WIFI] Connecting to %s...\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void ensureMqttConnected(unsigned long nowMs) {
  if (WiFi.status() != WL_CONNECTED) return;
  if (mqttClient.connected()) return;
  if (nowMs - lastMqttRetryMs < 5000) return;
  lastMqttRetryMs = nowMs;

  String clientId = String("sentinel-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  Serial.printf("[MQTT] Connecting to %s:%d as %s...\n",
                MQTT_BROKER_HOST, MQTT_BROKER_PORT, MQTT_USERNAME);

  // Configure Last Will and Testament (QoS 1, retained = true)
  bool connected = mqttClient.connect(
      clientId.c_str(),
      MQTT_USERNAME,
      MQTT_PASSWORD,
      topicAvailability,
      1,
      true,
      "offline");

  if (connected) {
    Serial.println("[MQTT] Connected.");
    mqttClient.publish(topicAvailability, "online", true);
    mqttClient.subscribe(topicConfig, 1);
    publishStatusHeartbeat();
  } else {
    Serial.printf("[MQTT] Connect failed, rc=%d\n", mqttClient.state());
  }
}

// ------------------------------------------------------------------------------
// Setup & Non-Blocking Main Loop
// ------------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(200);
  bootMillis = millis();

  Serial.println("\n==============================================");
  Serial.println("  SAFEGUARD SENTINEL-X | ESP32-S3 N8R2 V1.3  ");
  Serial.println("==============================================");

  pinMode(PIN_FLAME_DO, FLAME_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
  pinMode(PIN_GREEN_LED, OUTPUT);
  pinMode(PIN_RED_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  digitalWrite(PIN_GREEN_LED, HIGH);
  digitalWrite(PIN_RED_LED, LOW);
  driveBuzzerHardware(false, 0);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_MQ2_AO, ADC_11db);

  dht.begin();
  loadConfigFromNVS();

  snprintf(topicTelemetry, sizeof(topicTelemetry), "%s/%s/telemetry", MQTT_TOPIC_PREFIX, DEVICE_ID);
  snprintf(topicStatus, sizeof(topicStatus), "%s/%s/status", MQTT_TOPIC_PREFIX, DEVICE_ID);
  snprintf(topicAlerts, sizeof(topicAlerts), "%s/%s/alerts", MQTT_TOPIC_PREFIX, DEVICE_ID);
  snprintf(topicAvailability, sizeof(topicAvailability), "%s/%s/availability", MQTT_TOPIC_PREFIX, DEVICE_ID);
  snprintf(topicConfig, sizeof(topicConfig), "%s/%s/config", MQTT_TOPIC_PREFIX, DEVICE_ID);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);

#if MQTT_USE_TLS
  netClient.setCACert(MQTT_ROOT_CA);
#endif
  mqttClient.setServer(MQTT_BROKER_HOST, MQTT_BROKER_PORT);
  mqttClient.setBufferSize(1024);
  mqttClient.setKeepAlive(20);
  mqttClient.setCallback(onMqttMessage);
}

void loop() {
  unsigned long nowMs = millis();

  // 1. Fast non-blocking Flame sensor poll (works even offline)
  if (nowMs - lastFlamePollMs >= FLAME_POLL_INTERVAL_MS) {
    lastFlamePollMs = nowMs;
    int rawFlame = digitalRead(PIN_FLAME_DO);
    bool flameNow = FLAME_ACTIVE_LOW ? (rawFlame == LOW) : (rawFlame == HIGH);
    currentSnap.flameDetected = flameNow;

    if (flameNow) {
      flameConsecutive = min(flameConsecutive + 1, FLAME_DEBOUNCE_SAMPLES);
      if (flameConsecutive >= FLAME_DEBOUNCE_SAMPLES && !flameAlarmActive) {
        flameAlarmActive = true;
        evaluateHazardState();
        Serial.println("[SAFETY] CRITICAL: Flame detected!");
        publishAlert("CRITICAL_FLAME_DETECTED", "CRITICAL",
                     "Immediate IR flame signature detected by ESP32-S3 hardware.",
                     "FLAME DETECTED", "Active Low Trigger");
        publishTelemetry();
      }
    } else {
      flameConsecutive = 0;
      flameAlarmActive = false;
    }
  }

  // 2. Periodic MQ-2 & DHT sampling + Telemetry publishing
  if (nowMs - lastSampleMs >= runtimeCfg.sampleIntervalMs) {
    lastSampleMs = nowMs;

    // MQ-2 Gas / Smoke reading
    currentSnap.gasRaw = readAveragedMQ2();
    bool pastWarmup = (nowMs - bootMillis) > MQ2_WARMUP_MS;
    currentSnap.gasFault = pastWarmup &&
        (currentSnap.gasRaw <= MQ2_FAULT_LOW_RAIL || currentSnap.gasRaw >= MQ2_FAULT_HIGH_RAIL);

    int gasClearLimit = max(0, runtimeCfg.gasThreshold - runtimeCfg.gasHysteresis);
    if (!currentSnap.gasFault) {
      bool aboveTrig = currentSnap.gasRaw >= runtimeCfg.gasThreshold;
      bool aboveClear = currentSnap.gasRaw >= gasClearLimit;
      if ((!gasAlarmActive && aboveTrig) || (gasAlarmActive && aboveClear)) {
        gasConsecutive = min(gasConsecutive + 1, GAS_DEBOUNCE_SAMPLES);
        if (gasConsecutive >= GAS_DEBOUNCE_SAMPLES) {
          gasAlarmActive = true;
        }
      } else {
        gasConsecutive = 0;
        gasAlarmActive = false;
      }
    } else {
      gasConsecutive = 0;
      gasAlarmActive = false;
    }

    if (currentSnap.gasFault) {
      currentSnap.gasLevel = "FAULT";
    } else if (gasAlarmActive) {
      currentSnap.gasLevel = "WARNING";
    } else if (currentSnap.gasRaw >= static_cast<int>(runtimeCfg.gasThreshold * 0.75f)) {
      currentSnap.gasLevel = "ELEVATED";
    } else {
      currentSnap.gasLevel = "NORMAL";
    }

    // DHT11 / DHT22 reading
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (isnan(t) || isnan(h) || t < -40.0f || t > 125.0f || h < 0.0f || h > 100.0f) {
      currentSnap.dhtFault = true;
      currentSnap.temperature = NAN;
      currentSnap.humidity = NAN;
      tempConsecutive = 0;
      tempAlarmActive = false;
    } else {
      currentSnap.dhtFault = false;
      currentSnap.temperature = t;
      currentSnap.humidity = h;

      float tempClearLimit = max(0.0f, runtimeCfg.tempThreshold - runtimeCfg.tempHysteresis);
      bool tempAboveTrig = t >= runtimeCfg.tempThreshold;
      bool tempAboveClear = t >= tempClearLimit;
      if ((!tempAlarmActive && tempAboveTrig) || (tempAlarmActive && tempAboveClear)) {
        tempConsecutive = min(tempConsecutive + 1, TEMP_DEBOUNCE_SAMPLES);
        if (tempConsecutive >= TEMP_DEBOUNCE_SAMPLES) {
          tempAlarmActive = true;
        }
      } else {
        tempConsecutive = 0;
        tempAlarmActive = false;
      }
    }

    // Fault summary string
    currentSnap.faultDetail = "";
    if (currentSnap.gasFault) currentSnap.faultDetail += "MQ-2 ADC out-of-rail; ";
    if (currentSnap.dhtFault) currentSnap.faultDetail += "DHT sensor read NaN/timeout; ";

    evaluateHazardState();

    Serial.printf("[SENS] Gas=%d (%s) | Flame=%s | Temp=%.1fC | Hum=%.1f%% | State=%s\n",
                  currentSnap.gasRaw, currentSnap.gasLevel.c_str(),
                  currentSnap.flameDetected ? "YES" : "NO",
                  currentSnap.temperature, currentSnap.humidity,
                  hazardToString(currentSnap.hazard));

    publishTelemetry();
    prevPublishedHazard = currentSnap.hazard;
  }

  // 3. Always update local LEDs and buzzer independently of network state
  updateLocalActuators(nowMs);

  // 4. Maintain Wi-Fi & MQTT connections and periodic heartbeat
  ensureWifiConnected(nowMs);
  ensureMqttConnected(nowMs);
  if (mqttClient.connected()) {
    mqttClient.loop();
    if (nowMs - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
      lastHeartbeatMs = nowMs;
      publishStatusHeartbeat();
    }
  }
}
