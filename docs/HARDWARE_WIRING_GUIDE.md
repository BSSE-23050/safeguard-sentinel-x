# Hardware Wiring & Safety Guide — SAFEGUARD SENTINEL-X

> **CRITICAL SAFETY NOTICE**: The GPIO pin assignments below match the initial firmware defaults in [`firmware/safeguard_sentinel_x/include/config.h`](../firmware/safeguard_sentinel_x/include/config.h). Verify every module's voltage rating, pinout label, and polarity on your breadboard before applying USB power. **Never allow any ESP32-S3 GPIO pin to receive more than 3.3V.**

---

## 1. Hardware Bill of Materials

| Component | Model / Specification | Purpose |
|---|---|---|
| Microcontroller | ESP32-S3 N8R2 V1.3 (8MB Flash, 2MB PSRAM) | Sensor acquisition, local safety FSM, Wi-Fi/MQTT |
| Gas / Smoke Sensor | MQ-2 Module (5V heater) | Combustible gas & smoke detection (AO) |
| Flame Sensor | IR Flame Detection Module (LM393) | Infrared fire signature detection (DO) |
| Temp / Humidity | DHT11 or DHT22 Module | Ambient temperature & relative humidity |
| Safe Indicator | Green LED + 220 Ω – 330 Ω resistor | Visual indicator for `SAFE` state |
| Hazard Indicator | Red LED + 220 Ω – 330 Ω resistor | Visual indicator for `WARNING` / `CRITICAL` / `FAULT` |
| Audible Alarm | HW-508 Buzzer Module | Local hazard audible warning |
| Prototyping | Breadboard, jumper wires, 10 kΩ & 18 kΩ resistors, NPN transistor (optional) | Safe voltage division & wiring |

---

## 2. Proposed ESP32-S3 GPIO Pin Mapping

All pins can be changed in `firmware/safeguard_sentinel_x/include/config.h`:

| Component Signal | ESP32-S3 Pin | Firmware Constant | Direction | Voltage Notes |
|---|---|---|---|---|
| MQ-2 Analog Output (`AO`) | **GPIO 1** (`ADC1_CH0`) | `PIN_MQ2_AO` | Input (Analog) | **5V sensor -> MUST use voltage divider to <= 3.3V** |
| IR Flame Digital Output (`DO`) | **GPIO 4** | `PIN_FLAME_DO` | Input (Digital) | Power module from **3.3V** so `DO` stays <= 3.3V |
| DHT Data (`DATA` / `OUT`) | **GPIO 5** | `PIN_DHT_DATA` | Bidir Digital | Power from **3.3V**; 4.7 kΩ–10 kΩ pull-up if bare sensor |
| Green LED Anode (+) | **GPIO 6** | `PIN_GREEN_LED` | Output | Through **220 Ω – 330 Ω** resistor to GND |
| Red LED Anode (+) | **GPIO 7** | `PIN_RED_LED` | Output | Through **220 Ω – 330 Ω** resistor to GND |
| HW-508 Buzzer Signal | **GPIO 8** | `PIN_BUZZER` | Output / PWM | Verify active vs passive & use transistor driver if > 15 mA |

> **Why GPIO 1 for MQ-2?** On the ESP32-S3, ADC1 channels (`GPIO 1` – `GPIO 10`) remain fully functional while Wi-Fi is active. Avoid ADC2 pins (`GPIO 11` – `GPIO 20`) for analog reads because Wi-Fi shares ADC2 hardware.

---

## 3. MQ-2 Gas Sensor: Mandatory 5V-to-3.3V Voltage Divider

The MQ-2 heating coil requires a **5V** supply (`VBUS` / `5V` pin on the ESP32-S3 board). Consequently, its `AO` output pin can swing close to **5V** under heavy smoke/gas exposure, which **will damage an ESP32-S3 GPIO pin**.

Wire a resistive voltage divider between MQ-2 `AO` and `GPIO 1`:

```text
MQ-2 AO (0–5V) ────[ R1 = 10 kΩ ]────┬────> ESP32-S3 GPIO 1 (0–3.21V)
                                     │
                                 [ R2 = 18 kΩ ]
                                     │
                                    GND (Common Ground)
```

### Voltage Divider Calculation

$$V_{out} = V_{in} \times \frac{R_2}{R_1 + R_2} = 5.0\,\text{V} \times \frac{18\,\text{k}\Omega}{10\,\text{k}\Omega + 18\,\text{k}\Omega} = 3.21\,\text{V}$$

- **Safe alternative if you only have 10 kΩ resistors**: Use `R1 = 10 kΩ` and `R2 = 20 kΩ` (two `10 kΩ` in series) -> `Vout_max = 3.33 V` (or `R1 = 10 kΩ` + `R2 = 15 kΩ` -> `3.00 V`, very safe!).
- **Do not use `MQ-2 DO` directly on 5V** without level shifting. `DO` is optional and unused in initial firmware.
- Allow **15–60 seconds** of initial heater warm-up after power-on before relying on MQ-2 readings.

---

## 4. IR Flame Sensor Module

1. Inspect the module PCB (`VCC`, `GND`, `DO`, optional `AO`).
2. Most LM393 IR flame comparator modules operate cleanly at **3.3V** (`VCC -> 3V3`, `GND -> GND`). Powering from `3.3V` guarantees `DO` never exceeds `3.3V`.
3. Connect `DO -> GPIO 4`.
4. **Polarity check**: Most LM393 modules pull `DO` **LOW (`0V`)** when IR flame is detected and light an onboard indicator LED. Verify using the onboard potentiometer and a lighter/candle test while watching the serial monitor; adjust `#define FLAME_ACTIVE_LOW true/false` in `config.h` if reversed.

---

## 5. DHT11 / DHT22 Temperature & Humidity Module

1. **Confirm model**:
   - Blue plastic housing = usually **DHT11** (0–50 °C, ±2 °C).
   - White plastic housing = usually **DHT22 / AM2302** (-40–80 °C, ±0.5 °C).
   - Set `#define DHT_MODEL DHT22` (or `DHT11`) in `config.h` and select matching model in the dashboard Settings page.
2. Connect `VCC -> 3V3`, `GND -> GND`, `DATA -> GPIO 5`.
3. **Pull-up resistor**: 3-pin breakout PCBs normally include an onboard `10 kΩ` pull-up resistor between `DATA` and `VCC`. If you have a bare 4-pin sensor, add a **4.7 kΩ – 10 kΩ** resistor between `GPIO 5` and `3V3`.

---

## 6. Green & Red Status LEDs

Never connect an LED directly to a GPIO without a resistor:

```text
GPIO 6 ────[ 220 Ω or 330 Ω ]────|>| (Green LED Anode + / Cathode -) ──── GND
GPIO 7 ────[ 220 Ω or 330 Ω ]────|>| (Red LED Anode + / Cathode -)   ──── GND
```

---

## 7. HW-508 Buzzer Module Verification & Driver Circuit

Before connecting the HW-508 module to GPIO 8:

1. **Check PCB markings**: Verify `VCC` (or `+`), `GND` (or `-`), and `I/O` / `S` pin order.
2. **Determine Active vs Passive**:
   - Connect `VCC` to `3.3V` (or `5V` if labeled 5V-only) and touch `I/O` briefly to `3.3V` (or `GND` if active-low):
   - If it emits a continuous tone from DC voltage alone -> **Active Buzzer** (`#define BUZZER_IS_PASSIVE false` in `config.h`).
   - If it only clicks once and requires a square wave -> **Passive Buzzer** (`#define BUZZER_IS_PASSIVE true` in `config.h`).
3. **Transistor Driver (Recommended for 5V or >15 mA buzzers)**:
   If the HW-508 draws more than 15–20 mA or requires 5V, drive it via an NPN transistor (`2N2222` or `BC547`):

```text
5V / 3.3V ────> Buzzer (+)
                Buzzer (-) ────> Collector (C) of 2N2222/BC547
ESP32 GPIO 8 ──[ 1 kΩ ]────────> Base (B)
                                 Emitter (E) ────> Common GND
```

---

## 8. Common Ground & Pre-Power Checklist

- [ ] **Common Ground**: ESP32-S3 `GND`, breadboard `-` rail, MQ-2 `GND`, Flame `GND`, DHT `GND`, LED cathodes, and Buzzer `GND` are all tied together.
- [ ] **MQ-2 Voltage Divider**: Verified with a multimeter that `GPIO 1` never sees > `3.3V`.
- [ ] **No Shorts**: Checked `5V` to `GND` and `3V3` to `GND` continuity before plugging in USB.
- [ ] **LED Resistors**: Both Green (`GPIO 6`) and Red (`GPIO 7`) LEDs have `220 Ω–330 Ω` series resistors.
- [ ] **DHT Model**: Confirmed `DHT11` vs `DHT22` in `config.h`.
- [ ] **HW-508 Polarity & Mode**: Confirmed `BUZZER_IS_PASSIVE` and `BUZZER_ACTIVE_HIGH` in `config.h`.
