# MQ-2 Sensor Calibration Workflow — SAFEGUARD SENTINEL-X

## Why Raw ADC Values Are Used Initially

The MQ-2 is a tin-dioxide ($\text{SnO}_2$) chemiresistive gas/smoke sensor whose resistance $R_s$ drops in the presence of combustible gases (LPG, propane, methane, smoke, alcohol, CO). Because $R_s$ varies significantly with:

- Individual sensor manufacturing tolerances,
- Ambient temperature and humidity,
- Load resistor $R_L$ and voltage divider ratio, and
- Initial heater burn-in duration (typically 24–48 hours for brand-new sensors),

**uncalibrated MQ-2 analog readings must never be presented as accurate ppm gas concentrations.** SAFEGUARD SENTINEL-X displays raw 12-bit ADC values (`0`–`4095`) alongside clear relative levels (`NORMAL`, `ELEVATED`, `WARNING`, `FAULT`).

---

## Step-by-Step Calibration Procedure (For Future ppm Estimation)

### 1. Burn-In & Stabilization
1. Power the ESP32-S3 and MQ-2 module in clean indoor air for **at least 15–30 minutes** before recording baseline values (24 hours recommended for a brand-new module).
2. Observe the raw ADC reading on the **Overview** or **Live Monitoring** dashboard page.

### 2. Record Clean-Air Baseline (`ADC_clean`)
Once the reading stabilizes in clean air (for example, `620` ADC):
1. Open **Settings → Safety Thresholds & ESP32-S3 Sync**.
2. Enter the observed clean-air value in **MQ-2 Clean-Air Baseline ADC** and save.
3. Set **Gas / Smoke Threshold** comfortably above baseline noise (e.g., `1800` ADC, or `ADC_clean + 600` depending on your voltage divider and onboard potentiometer).

### 3. Calculating $R_s$ and Clean-Air $R_0$

Using your ESP32-S3 ADC voltage ($V_{ref} = 3.3\,\text{V}$, 12-bit resolution $4095$) and voltage divider scale factor $k = \frac{R_1 + R_2}{R_2}$ (e.g. $k = \frac{10+18}{18} = 1.556$):

$$V_{AO} = \left(\frac{\text{ADC}}{4095}\right) \times 3.3\,\text{V} \times k$$

$$R_s = R_L \times \left(\frac{5.0 - V_{AO}}{V_{AO}}\right)$$

In clean air, the MQ-2 datasheet specifies $\frac{R_s}{R_0} \approx 9.8$, therefore:

$$R_0 = \frac{R_{s,\text{clean}}}{9.8}$$

Once $R_0$ is determined and stored in `system_settings.mq2_r0_baseline`, future gas-specific curves from the MQ-2 datasheet ($\log(\text{ppm})$ vs $\log(R_s / R_0)$) can be applied for LPG, Smoke, or CO estimation.
