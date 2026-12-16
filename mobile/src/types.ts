export type HazardStatus =
  | 'SAFE'
  | 'GAS_SMOKE_WARNING'
  | 'HIGH_TEMPERATURE_WARNING'
  | 'CRITICAL_FLAME_DETECTED'
  | 'SENSOR_ERROR'
  | 'DEVICE_OFFLINE'

export type DataSource = 'hardware' | 'simulator' | 'offline'

export interface User {
  id: number
  username: string
  email: string
  full_name: string | null
  role: string
  is_active: boolean
  theme_preference: 'dark' | 'light'
  created_at: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}

export interface DeviceStatus {
  device_id: string
  is_online: boolean
  mqtt_connected: boolean
  availability: string
  data_source: DataSource
  hazard_status: HazardStatus
  wifi_rssi: number | null
  ip_address: string | null
  uptime_seconds: number | null
  last_heartbeat: string | null
  last_message_at: string | null
  last_sensor_update_at: string | null
  last_mqtt_topic: string | null
  sensor_fault: boolean
  sensor_fault_detail: string | null
  updated_at: string
}

export interface Device {
  id: number
  device_id: string
  name: string
  model: string
  location: string
  firmware_version: string | null
  dht_model: 'DHT11' | 'DHT22'
  is_active: boolean
  created_at: string
  status: DeviceStatus | null
}

export interface SensorReading {
  id: number
  device_id: string
  gas_raw: number
  gas_level: string
  flame_detected: boolean
  temperature: number | null
  humidity: number | null
  hazard_status: HazardStatus
  data_source: 'hardware' | 'simulator'
  device_timestamp: string | null
  recorded_at: string
}

export interface AlertEvent {
  id: number
  alert_uid: string
  device_id: string
  alert_type: string
  severity: 'CRITICAL' | 'WARNING' | 'INFO'
  description: string
  triggered_value: string | null
  threshold_value: string | null
  data_source: string
  acknowledged: boolean
  acknowledged_by: number | null
  acknowledged_at: string | null
  resolved: boolean
  resolved_by: number | null
  resolved_at: string | null
  resolution_note: string | null
  created_at: string
}

export interface SystemSetting {
  device_id: string
  gas_threshold: number
  gas_hysteresis: number
  temp_threshold: number
  temp_hysteresis: number
  sample_interval_ms: number
  buzzer_enabled: boolean
  offline_timeout_sec: number
  dht_model: 'DHT11' | 'DHT22'
  last_synced_at: string | null
  updated_at: string
}

export interface MqttDiagnostics {
  broker_host: string
  broker_port: number
  tls_enabled: boolean
  connected: boolean
  last_connected_at: string | null
  last_message_at: string | null
  last_error: string | null
  messages_received: number
  messages_invalid: number
  topic_prefix: string
}

export interface HealthStatus {
  status: string
  service: string
  version: string
  mqtt_connected: boolean
  ws_clients: number
}
