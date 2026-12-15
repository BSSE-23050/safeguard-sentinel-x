#pragma once

// ==============================================================================
// SAFEGUARD SENTINEL-X - Centralized Firmware Configuration
// Modify GPIO assignments, sensor types, and default safety parameters here
// without altering core application logic.
// ==============================================================================

#define DEVICE_ID "device01"
#define FIRMWARE_VERSION "1.0.0"
#define MQTT_TOPIC_PREFIX "safeguard"

// ------------------------------------------------------------------------------
// Proposed ESP32-S3 N8R2 V1.3 GPIO Configuration (Verify wiring before power-on)
// ------------------------------------------------------------------------------
// IMPORTANT:
// - MQ-2 AO (GPIO 1, ADC1_CH0) MUST use a 5V -> 3.3V voltage divider!
//   Never exceed 3.3V on any ESP32-S3 GPIO.
// - LEDs MUST use current-limiting resistors (e.g. 220 Ohm - 330 Ohm).
// - Confirm HW-508 operating voltage/current and use an NPN transistor driver if
//   module current exceeds safe GPIO sink/source limits (~20 mA).
#define PIN_MQ2_AO      1   // Analog Input (ADC1_CH0)
#define PIN_FLAME_DO    4   // Digital Input from IR Flame module DO
#define PIN_DHT_DATA    5   // Digital I/O for DHT11 / DHT22 (use 4.7k-10k pull-up if bare)
#define PIN_GREEN_LED   6   // Safe Status Indicator LED
#define PIN_RED_LED     7   // Hazard / Alarm Indicator LED
#define PIN_BUZZER      8   // HW-508 Buzzer Signal

// ------------------------------------------------------------------------------
// Sensor Model & Electrical Polarity Configuration
// ------------------------------------------------------------------------------
// Confirm physical module before flashing: DHT22 or DHT11
#define DHT_MODEL DHT11

// Most LM393 IR flame sensor modules output LOW (0V) when flame is detected
#define FLAME_ACTIVE_LOW true

// HW-508 Buzzer Configuration:
// Set BUZZER_IS_PASSIVE true if HW-508 requires PWM/tone; false if DC active buzzer
#define BUZZER_IS_PASSIVE true
// Set BUZZER_ACTIVE_HIGH true if HIGH turns buzzer ON (false for active-low modules)
#define BUZZER_ACTIVE_HIGH true
#define BUZZER_WARN_FREQ_HZ 2200
#define BUZZER_CRIT_FREQ_HZ 3100

// ------------------------------------------------------------------------------
// Default Safety Thresholds, Hysteresis & Debounce (Overridable via MQTT / NVS)
// ------------------------------------------------------------------------------
#define DEFAULT_GAS_THRESHOLD      1800    // Raw 12-bit ADC (0..4095)
#define DEFAULT_GAS_HYSTERESIS     150     // Recovery = threshold - hysteresis
#define DEFAULT_TEMP_THRESHOLD     45.0f   // Degrees Celsius
#define DEFAULT_TEMP_HYSTERESIS    3.0f    // Degrees Celsius
#define DEFAULT_SAMPLE_INTERVAL_MS 2000UL  // Telemetry & DHT/MQ-2 read interval
#define HEARTBEAT_INTERVAL_MS      10000UL // Device status & RSSI heartbeat
#define FLAME_POLL_INTERVAL_MS     100UL   // Fast local flame polling interval

#define FLAME_DEBOUNCE_SAMPLES     2       // 2 x 100ms = 200ms verification
#define GAS_DEBOUNCE_SAMPLES       2       // 2 consecutive samples above threshold
#define TEMP_DEBOUNCE_SAMPLES      2       // 2 consecutive samples above threshold

// MQ-2 Warmup & Fault Guard
#define MQ2_WARMUP_MS              15000UL // Allow heater stabilization at boot
#define MQ2_ADC_SAMPLES            8       // Oversampling average count
#define MQ2_FAULT_LOW_RAIL         5       // Raw ADC <= 5 may indicate open/shorted GND
#define MQ2_FAULT_HIGH_RAIL        4090    // Raw ADC >= 4090 may indicate 3.3V short

// NTP Time Synchronization (for ISO-8601 UTC telemetry timestamps)
#define NTP_SERVER_1 "pool.ntp.org"
#define NTP_SERVER_2 "time.nist.gov"
