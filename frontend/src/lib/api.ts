import type {
  AlertEvent,
  AnalyticsStats,
  Device,
  MqttDiagnostics,
  NotificationPreference,
  ReportSummary,
  SensorReading,
  SystemSetting,
  TokenResponse,
  User,
} from '@/types'

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') || 'http://localhost:8000'

export const WS_BASE_URL =
  import.meta.env.VITE_WS_URL?.replace(/\/$/, '') || 'ws://localhost:8000/ws/live'

const TOKEN_KEY = 'safeguard_auth_token'

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(options.headers)
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  })

  if (res.status === 401) {
    setStoredToken(null)
    if (!path.includes('/api/auth/login')) {
      window.dispatchEvent(new Event('safeguard:unauthorized'))
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const errBody = await res.json()
      message = errBody.detail || errBody.message || message
    } catch {
      // ignore json parse error
    }
    throw new Error(message)
  }

  return res.json() as Promise<T>
}

export async function downloadProtectedFile(path: string, fallbackFilename: string): Promise<void> {
  const token = getStoredToken()
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`)
  }
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="([^"]+)"/)
  const filename = match ? match[1] : fallbackFilename

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export const api = {
  login: (username: string, password: string) =>
    request<TokenResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<{ message: string }>('/api/auth/logout', { method: 'POST' }),
  getMe: () => request<User>('/api/auth/me'),
  updateProfile: (payload: Partial<Pick<User, 'full_name' | 'email' | 'theme_preference'>>) =>
    request<User>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ message: string }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ current_password, new_password }),
    }),

  getDevices: () => request<Device[]>('/api/devices'),
  getDeviceDiagnostics: (deviceId: string) =>
    request<{ device: Device; mqtt_broker: MqttDiagnostics }>(
      `/api/devices/${deviceId}/diagnostics`
    ),
  updateDevice: (deviceId: string, payload: { name?: string; location?: string; dht_model?: 'DHT11' | 'DHT22' }) =>
    request<Device>(`/api/devices/${deviceId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getLatestReading: (deviceId = 'device01') =>
    request<SensorReading | null>(`/api/telemetry/latest?device_id=${encodeURIComponent(deviceId)}`),
  getHistory: (params: {
    deviceId?: string
    window?: string
    start?: string
    end?: string
    limit?: number
  }) => {
    const qs = new URLSearchParams()
    qs.set('device_id', params.deviceId || 'device01')
    if (params.window) qs.set('window', params.window)
    if (params.start) qs.set('start', params.start)
    if (params.end) qs.set('end', params.end)
    if (params.limit) qs.set('limit', String(params.limit))
    return request<SensorReading[]>(`/api/telemetry/history?${qs.toString()}`)
  },
  getAnalytics: (params: { deviceId?: string; days?: number; start?: string; end?: string }) => {
    const qs = new URLSearchParams()
    qs.set('device_id', params.deviceId || 'device01')
    if (params.days) qs.set('days', String(params.days))
    if (params.start) qs.set('start', params.start)
    if (params.end) qs.set('end', params.end)
    return request<AnalyticsStats>(`/api/telemetry/analytics?${qs.toString()}`)
  },

  getAlerts: (params: {
    deviceId?: string
    severity?: string
    status?: string
    search?: string
    start?: string
    end?: string
    limit?: number
  }) => {
    const qs = new URLSearchParams()
    if (params.deviceId) qs.set('device_id', params.deviceId)
    if (params.severity) qs.set('severity', params.severity)
    if (params.status) qs.set('status', params.status)
    if (params.search) qs.set('search', params.search)
    if (params.start) qs.set('start', params.start)
    if (params.end) qs.set('end', params.end)
    if (params.limit) qs.set('limit', String(params.limit))
    return request<AlertEvent[]>(`/api/alerts?${qs.toString()}`)
  },
  getAlertCounts: (deviceId = 'device01') =>
    request<{ active: number; critical_active: number; unacknowledged: number }>(
      `/api/alerts/counts?device_id=${encodeURIComponent(deviceId)}`
    ),
  acknowledgeAlert: (id: number) =>
    request<AlertEvent>(`/api/alerts/${id}/acknowledge`, { method: 'POST' }),
  resolveAlert: (id: number, resolution_note?: string) =>
    request<AlertEvent>(`/api/alerts/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution_note }),
    }),

  getSettings: (deviceId = 'device01') =>
    request<SystemSetting>(`/api/settings?device_id=${encodeURIComponent(deviceId)}`),
  updateSettings: (deviceId: string, payload: Partial<SystemSetting>) =>
    request<{ settings: SystemSetting; mqtt_published: boolean }>(
      `/api/settings?device_id=${encodeURIComponent(deviceId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  getNotificationPrefs: () => request<NotificationPreference>('/api/settings/notifications'),
  updateNotificationPrefs: (payload: Partial<NotificationPreference>) =>
    request<NotificationPreference>('/api/settings/notifications', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getMqttDiagnostics: () => request<MqttDiagnostics>('/api/settings/mqtt-diagnostics'),

  getReportSummary: (period: 'daily' | 'weekly' | 'monthly', deviceId = 'device01') =>
    request<ReportSummary>(
      `/api/reports/summary?period=${period}&device_id=${encodeURIComponent(deviceId)}`
    ),
}
