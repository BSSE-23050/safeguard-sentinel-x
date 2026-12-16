import type {
  AlertEvent,
  Device,
  HealthStatus,
  MqttDiagnostics,
  SensorReading,
  SystemSetting,
  TokenResponse,
  User,
} from '../types'

const TOKEN_KEY = 'sg_mobile_token'
const SERVER_URL_KEY = 'sg_mobile_server_url'
const DEFAULT_LAN_URL = 'http://192.168.103.238:8000'

export function inferDefaultServerUrl(): string {
  const saved = localStorage.getItem(SERVER_URL_KEY)
  if (saved) return saved

  // When opened via FastAPI /mobile/ in iPhone/Android Safari, origin IS the backend server!
  if (
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return `${window.location.protocol}//${window.location.host}`
  }
  return DEFAULT_LAN_URL
}

export function getServerUrl(): string {
  return (localStorage.getItem(SERVER_URL_KEY) || inferDefaultServerUrl()).replace(/\/+$/, '')
}

export function setServerUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '')
  const normalized = /^https?:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`
  localStorage.setItem(SERVER_URL_KEY, normalized)
  return normalized
}

export function getWebSocketUrl(): string {
  const base = getServerUrl()
  if (base.startsWith('https://')) return `${base.replace('https://', 'wss://')}/ws/live`
  return `${base.replace('http://', 'ws://')}/ws/live`
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = getServerUrl()
  const token = getStoredToken()
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 8000)

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    })

    if (res.status === 401 && !path.includes('/api/auth/login')) {
      setStoredToken(null)
      window.dispatchEvent(new Event('sg:unauthorized'))
    }

    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const body = await res.json()
        msg = body.detail || body.message || msg
      } catch {
        // ignore parse errors
      }
      throw new Error(msg)
    }
    return (await res.json()) as T
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Server timeout (${baseUrl}). Check Wi-Fi & Laptop IP.`)
    }
    throw err
  } finally {
    window.clearTimeout(timeout)
  }
}

export const mobileApi = {
  checkHealth: (customUrl?: string) => {
    const target = (customUrl ? customUrl.trim().replace(/\/+$/, '') : getServerUrl())
    const normalized = /^https?:\/\//i.test(target) ? target : `http://${target}`
    return fetch(`${normalized}/api/health`).then(async (r) => {
      if (!r.ok) throw new Error(`Health check failed (${r.status})`)
      return (await r.json()) as HealthStatus
    })
  },
  login: (username: string, password: string) =>
    request<TokenResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  getMe: () => request<User>('/api/auth/me'),
  getDevices: () => request<Device[]>('/api/devices'),
  getDeviceDiagnostics: (deviceId = 'device01') =>
    request<{ device: Device; mqtt_broker: MqttDiagnostics }>(`/api/devices/${deviceId}/diagnostics`),
  getLatestReading: (deviceId = 'device01') =>
    request<SensorReading | null>(`/api/telemetry/latest?device_id=${encodeURIComponent(deviceId)}`),
  getHistory: (deviceId = 'device01', windowName = '1h', limit = 40) =>
    request<SensorReading[]>(
      `/api/telemetry/history?device_id=${encodeURIComponent(deviceId)}&window=${windowName}&limit=${limit}`
    ),
  getAlerts: (deviceId = 'device01', statusFilter?: string) => {
    const qs = new URLSearchParams({ device_id: deviceId, limit: '50' })
    if (statusFilter && statusFilter !== 'all') qs.set('status', statusFilter)
    return request<AlertEvent[]>(`/api/alerts?${qs.toString()}`)
  },
  getAlertCounts: (deviceId = 'device01') =>
    request<{ active: number; critical_active: number; unacknowledged: number }>(
      `/api/alerts/counts?device_id=${encodeURIComponent(deviceId)}`
    ),
  acknowledgeAlert: (id: number) =>
    request<AlertEvent>(`/api/alerts/${id}/acknowledge`, { method: 'POST' }),
  resolveAlert: (id: number, note = 'Resolved from mobile app') =>
    request<AlertEvent>(`/api/alerts/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution_note: note }),
    }),
  getSettings: (deviceId = 'device01') =>
    request<SystemSetting>(`/api/settings?device_id=${encodeURIComponent(deviceId)}`),
  updateSettings: (deviceId: string, payload: Partial<SystemSetting>) =>
    request<{ settings: SystemSetting; mqtt_published: boolean }>(
      `/api/settings?device_id=${encodeURIComponent(deviceId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
}
