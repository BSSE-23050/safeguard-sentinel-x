import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  Droplets,
  Flame,
  LogOut,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Thermometer,
  Volume2,
  Wifi,
  WifiOff,
  Wind,
} from 'lucide-react'
import { Sparkline } from './components/Sparkline'
import { triggerMobileAlarm } from './lib/alarm'
import {
  getServerUrl,
  getStoredToken,
  getWebSocketUrl,
  mobileApi,
  setServerUrl,
  setStoredToken,
} from './lib/api'
import type {
  AlertEvent,
  Device,
  DeviceStatus,
  HazardStatus,
  MqttDiagnostics,
  SensorReading,
  SystemSetting,
  User,
} from './types'

type TabKey = 'live' | 'alerts' | 'device' | 'settings'

function formatTimeAgo(iso: string | null | undefined): string {
  if (!iso) return 'Never'
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 5) return 'Just now'
  if (diffSec < 60) return `${diffSec}s ago`
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  return `${Math.floor(diffSec / 3600)}h ago`
}

function hazardStyle(status: HazardStatus | undefined) {
  switch (status) {
    case 'CRITICAL_FLAME_DETECTED':
      return {
        bg: 'from-rose-600/30 to-red-950/80 border-rose-500/60',
        badge: 'bg-rose-500 text-white',
        label: 'CRITICAL: FLAME DETECTED',
        sub: 'Immediate fire hazard! Evacuate and inspect zone.',
        icon: Flame,
      }
    case 'GAS_SMOKE_WARNING':
      return {
        bg: 'from-amber-500/25 to-orange-950/70 border-amber-500/50',
        badge: 'bg-amber-500 text-slate-950',
        label: 'GAS / SMOKE WARNING',
        sub: 'MQ-2 gas/smoke reading exceeded threshold.',
        icon: Wind,
      }
    case 'HIGH_TEMPERATURE_WARNING':
      return {
        bg: 'from-orange-500/25 to-amber-950/70 border-orange-500/50',
        badge: 'bg-orange-500 text-slate-950',
        label: 'HIGH TEMPERATURE',
        sub: 'Ambient temperature exceeded configured limit.',
        icon: Thermometer,
      }
    case 'SENSOR_ERROR':
      return {
        bg: 'from-yellow-500/20 to-slate-900 border-yellow-500/40',
        badge: 'bg-yellow-500 text-slate-950',
        label: 'SENSOR FAULT',
        sub: 'Hardware sensor read validation error detected.',
        icon: AlertTriangle,
      }
    case 'DEVICE_OFFLINE':
      return {
        bg: 'from-slate-800/80 to-slate-950 border-slate-700',
        badge: 'bg-slate-600 text-slate-100',
        label: 'DEVICE OFFLINE',
        sub: 'No telemetry or MQTT heartbeat received.',
        icon: WifiOff,
      }
    default:
      return {
        bg: 'from-emerald-500/20 to-slate-900 border-emerald-500/40',
        badge: 'bg-emerald-500 text-slate-950',
        label: 'ENVIRONMENT SAFE',
        sub: 'All monitored sensors are within normal limits.',
        icon: ShieldCheck,
      }
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authChecking, setAuthChecking] = useState(true)

  // Login & server config state
  const [serverInput, setServerInput] = useState(getServerUrl)
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('SentinelX@2026!')
  const [loginError, setLoginError] = useState<string | null>(null)
  const [loginLoading, setLoginLoading] = useState(false)
  const [healthNote, setHealthNote] = useState<string | null>(null)

  // App state
  const [tab, setTab] = useState<TabKey>('live')
  const [wsConnected, setWsConnected] = useState(false)
  const [device, setDevice] = useState<Device | null>(null)
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null)
  const [latest, setLatest] = useState<SensorReading | null>(null)
  const [history, setHistory] = useState<SensorReading[]>([])
  const [alerts, setAlerts] = useState<AlertEvent[]>([])
  const [alertFilter, setAlertFilter] = useState<'active' | 'unacknowledged' | 'all'>('active')
  const [alertCounts, setAlertCounts] = useState({ active: 0, critical_active: 0, unacknowledged: 0 })
  const [settings, setSettings] = useState<SystemSetting | null>(null)
  const [mqttDiag, setMqttDiag] = useState<MqttDiagnostics | null>(null)
  const [audibleEnabled, setAudibleEnabled] = useState(true)
  const [toast, setToast] = useState<{ title: string; body: string; severity: string } | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  // Editable settings form
  const [gasThresh, setGasThresh] = useState('1800')
  const [gasHys, setGasHys] = useState('150')
  const [tempThresh, setTempThresh] = useState('45')
  const [sampleMs, setSampleMs] = useState('2000')
  const [buzzerOn, setBuzzerOn] = useState(true)
  const [dhtModel, setDhtModel] = useState<'DHT11' | 'DHT22'>('DHT11')
  const [savingSettings, setSavingSettings] = useState(false)
  const [saveBanner, setSaveBanner] = useState<string | null>(null)

  const audibleRef = useRef(audibleEnabled)
  audibleRef.current = audibleEnabled

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [devs, latestRes, histRes, alertList, counts, sysSet, diag] = await Promise.all([
        mobileApi.getDevices(),
        mobileApi.getLatestReading('device01'),
        mobileApi.getHistory('device01', '1h', 40),
        mobileApi.getAlerts('device01', alertFilter),
        mobileApi.getAlertCounts('device01'),
        mobileApi.getSettings('device01'),
        mobileApi.getDeviceDiagnostics('device01'),
      ])
      const primary = devs.find((d) => d.device_id === 'device01') || devs[0] || null
      setDevice(primary)
      setDeviceStatus(primary?.status || null)
      setLatest(latestRes)
      setHistory(histRes)
      setAlerts(alertList)
      setAlertCounts(counts)
      setSettings(sysSet)
      setMqttDiag(diag.mqtt_broker)

      setGasThresh(String(sysSet.gas_threshold))
      setGasHys(String(sysSet.gas_hysteresis))
      setTempThresh(String(sysSet.temp_threshold))
      setSampleMs(String(sysSet.sample_interval_ms))
      setBuzzerOn(sysSet.buzzer_enabled)
      setDhtModel(sysSet.dht_model)
    } catch (err) {
      setToast({
        title: 'Sync Error',
        body: err instanceof Error ? err.message : 'Unable to reach backend',
        severity: 'WARNING',
      })
    } finally {
      setRefreshing(false)
    }
  }, [alertFilter])

  // Check existing JWT session on mount
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null)
      setStoredToken(null)
    }
    window.addEventListener('sg:unauthorized', onUnauthorized)

    const token = getStoredToken()
    if (!token) {
      setAuthChecking(false)
    } else {
      mobileApi
        .getMe()
        .then((u) => setUser(u))
        .catch(() => setStoredToken(null))
        .finally(() => setAuthChecking(false))
    }
    return () => window.removeEventListener('sg:unauthorized', onUnauthorized)
  }, [])

  useEffect(() => {
    if (user) {
      void loadAll()
    }
  }, [user, loadAll])

  // Live WebSocket stream
  useEffect(() => {
    if (!user) return
    const token = getStoredToken()
    if (!token) return

    let ws: WebSocket | null = null
    let closed = false
    let retryMs = 1500
    let pingTimer: number | undefined
    let retryTimer: number | undefined

    const connect = () => {
      if (closed) return
      ws = new WebSocket(`${getWebSocketUrl()}?token=${encodeURIComponent(token)}`)

      ws.onopen = () => {
        setWsConnected(true)
        retryMs = 1500
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) ws.send('ping')
        }, 20000)
      }

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as { type: string; data: unknown }
          if (msg.type === 'telemetry') {
            const r = msg.data as SensorReading
            if (r.device_id === 'device01') {
              setLatest(r)
              setHistory((prev) => [...prev.slice(-39), r])
            }
          } else if (msg.type === 'device_status') {
            const st = msg.data as DeviceStatus
            if (st.device_id === 'device01') setDeviceStatus(st)
          } else if (msg.type === 'alert') {
            const al = msg.data as AlertEvent
            setAlerts((prev) => [al, ...prev.slice(0, 49)])
            setAlertCounts((prev) => ({
              active: prev.active + 1,
              critical_active: prev.critical_active + (al.severity === 'CRITICAL' ? 1 : 0),
              unacknowledged: prev.unacknowledged + 1,
            }))
            setToast({
              title: al.alert_type.replace(/_/g, ' '),
              body: al.description,
              severity: al.severity,
            })
            if (audibleRef.current) {
              void triggerMobileAlarm(al.severity)
            }
          } else if (msg.type === 'alert_updated') {
            const upd = msg.data as AlertEvent
            setAlerts((prev) => prev.map((a) => (a.id === upd.id ? upd : a)))
            void mobileApi.getAlertCounts('device01').then(setAlertCounts).catch(() => {})
          } else if (msg.type === 'settings_synced') {
            const payload = msg.data as { settings: SystemSetting }
            if (payload.settings) setSettings(payload.settings)
          }
        } catch {
          // ignore malformed WS frames
        }
      }

      ws.onclose = () => {
        setWsConnected(false)
        if (pingTimer) window.clearInterval(pingTimer)
        if (!closed) {
          retryTimer = window.setTimeout(connect, retryMs)
          retryMs = Math.min(retryMs * 1.5, 12000)
        }
      }

      ws.onerror = () => ws?.close()
    }

    connect()
    return () => {
      closed = true
      if (pingTimer) window.clearInterval(pingTimer)
      if (retryTimer) window.clearTimeout(retryTimer)
      ws?.close()
    }
  }, [user])

  // Auto-hide toast
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(t)
  }, [toast])

  const handleTestServer = async () => {
    setHealthNote('Checking server...')
    setLoginError(null)
    try {
      const normalized = setServerUrl(serverInput)
      setServerInput(normalized)
      const h = await mobileApi.checkHealth(normalized)
      setHealthNote(
        `Connected! MQTT: ${h.mqtt_connected ? 'Online' : 'Disconnected'} • WS clients: ${h.ws_clients}`
      )
    } catch (err) {
      setHealthNote(null)
      setLoginError(
        err instanceof Error
          ? `${err.message}. Ensure phone & laptop are on the same Wi-Fi and port 8000 is open.`
          : 'Cannot reach server.'
      )
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    setLoginLoading(true)
    try {
      const normalized = setServerUrl(serverInput)
      setServerInput(normalized)
      const res = await mobileApi.login(username.trim(), password)
      setStoredToken(res.access_token)
      setUser(res.user)
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoginLoading(false)
    }
  }

  const handleAckAlert = async (id: number) => {
    try {
      const updated = await mobileApi.acknowledgeAlert(id)
      setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
      setAlertCounts(await mobileApi.getAlertCounts('device01'))
    } catch (err) {
      setToast({ title: 'Action Failed', body: String(err), severity: 'WARNING' })
    }
  }

  const handleResolveAlert = async (id: number) => {
    try {
      const updated = await mobileApi.resolveAlert(id)
      setAlerts((prev) =>
        alertFilter === 'active'
          ? prev.filter((a) => a.id !== updated.id)
          : prev.map((a) => (a.id === updated.id ? updated : a))
      )
      setAlertCounts(await mobileApi.getAlertCounts('device01'))
    } catch (err) {
      setToast({ title: 'Action Failed', body: String(err), severity: 'WARNING' })
    }
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingSettings(true)
    setSaveBanner(null)
    try {
      const res = await mobileApi.updateSettings('device01', {
        gas_threshold: Number(gasThresh),
        gas_hysteresis: Number(gasHys),
        temp_threshold: Number(tempThresh),
        sample_interval_ms: Number(sampleMs),
        buzzer_enabled: buzzerOn,
        dht_model: dhtModel,
      })
      setSettings(res.settings)
      setSaveBanner(
        res.mqtt_published
          ? 'Saved to PostgreSQL & pushed to ESP32 via Mosquitto MQTT!'
          : 'Saved to PostgreSQL (MQTT currently offline).'
      )
    } catch (err) {
      setSaveBanner(err instanceof Error ? err.message : 'Failed to save settings')
    } finally {
      setSavingSettings(false)
    }
  }

  const gasSeries = useMemo(() => history.map((h) => h.gas_raw), [history])
  const tempSeries = useMemo(
    () => history.map((h) => h.temperature).filter((t): t is number => t !== null),
    [history]
  )

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
        Initializing SAFEGUARD SENTINEL-X...
      </div>
    )
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center px-5 py-8 safe-top safe-bottom">
        <div className="max-w-md w-full mx-auto space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center">
              <ShieldAlert className="w-7 h-7 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">SAFEGUARD SENTINEL-X</h1>
              <p className="text-xs text-slate-400">Mobile Safety Command Centre (Android & iOS)</p>
            </div>
          </div>

          <form
            onSubmit={handleLogin}
            className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Laptop Backend URL (Same Wi-Fi)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={serverInput}
                  onChange={(e) => setServerInput(e.target.value)}
                  placeholder="http://192.168.103.238:8000"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                  required
                />
                <button
                  type="button"
                  onClick={handleTestServer}
                  className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300 border border-slate-700"
                >
                  Test
                </button>
              </div>
              {healthNote && <p className="mt-1.5 text-xs text-emerald-400">{healthNote}</p>}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-cyan-500"
                required
              />
            </div>

            {loginError && (
              <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-xl p-3">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition"
            >
              {loginLoading ? 'Signing In...' : 'Connect & Sign In'}
            </button>
          </form>

          <p className="text-center text-xs text-slate-500">
            Default credentials: <span className="text-slate-300 font-mono">admin / SentinelX@2026!</span>
          </p>
        </div>
      </div>
    )
  }

  const effectiveHazard: HazardStatus =
    deviceStatus?.is_online === false
      ? 'DEVICE_OFFLINE'
      : latest?.hazard_status || deviceStatus?.hazard_status || 'DEVICE_OFFLINE'
  const hero = hazardStyle(effectiveHazard)
  const HeroIcon = hero.icon

  const dataSource = deviceStatus?.is_online ? deviceStatus.data_source : 'offline'
  const sourceBadge =
    dataSource === 'hardware'
      ? { text: 'LIVE HARDWARE', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' }
      : dataSource === 'simulator'
        ? { text: 'SIMULATED DATA', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
        : { text: 'OFFLINE', cls: 'bg-slate-800 text-slate-400 border-slate-700' }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top App Bar */}
      <header className="sticky top-0 z-20 bg-slate-950/90 backdrop-blur border-b border-slate-800/80 px-4 pb-3 safe-top flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm tracking-wide">SENTINEL-X</span>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sourceBadge.cls}`}>
              {sourceBadge.text}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
            <span
              className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`}
            />
            <span>{wsConnected ? 'Live WebSocket' : 'Reconnecting WS...'}</span>
            <span>•</span>
            <span>{device?.device_id || 'device01'}</span>
          </div>
        </div>
        <button
          onClick={() => void loadAll()}
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 active:scale-95"
          aria-label="Refresh"
        >
          <RefreshCw className={`w-4 h-4 text-slate-300 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {/* Live Toast */}
      {toast && (
        <div
          className={`mx-4 mt-3 p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
            toast.severity === 'CRITICAL'
              ? 'bg-rose-950/90 border-rose-500 text-rose-100'
              : 'bg-amber-950/90 border-amber-500 text-amber-100'
          }`}
        >
          <div>
            <div className="font-bold">{toast.title}</div>
            <div className="opacity-90 mt-0.5">{toast.body}</div>
          </div>
          <button onClick={() => setToast(null)} className="text-xs opacity-70 px-1">
            ✕
          </button>
        </div>
      )}

      {/* Main Scrollable Content */}
      <main className="flex-1 px-4 py-4 pb-24 space-y-4 max-w-xl w-full mx-auto">
        {tab === 'live' && (
          <>
            {/* Status Hero Card */}
            <div className={`rounded-2xl border bg-gradient-to-br p-4 ${hero.bg}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${hero.badge}`}>
                    {hero.label}
                  </span>
                  <p className="text-xs text-slate-200/90 pt-1">{hero.sub}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950/50 border border-white/10">
                  <HeroIcon className="w-6 h-6 text-white" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300">
                <span>Last packet: {formatTimeAgo(latest?.recorded_at || deviceStatus?.last_message_at)}</span>
                <span>RSSI: {deviceStatus?.wifi_rssi ? `${deviceStatus.wifi_rssi} dBm` : '—'}</span>
              </div>
            </div>

            {/* 2x2 Sensor Cards */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Gas / Smoke</span>
                  <Wind className="w-4 h-4 text-cyan-400" />
                </div>
                <div className="mt-2 text-2xl font-bold font-mono">
                  {dataSource === 'offline' || !latest ? '—' : latest.gas_raw}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  ADC ({latest?.gas_level || '—'}) • Limit {settings?.gas_threshold ?? 1800}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>IR Flame</span>
                  <Flame
                    className={`w-4 h-4 ${latest?.flame_detected && dataSource !== 'offline' ? 'text-rose-500 animate-pulse' : 'text-emerald-400'}`}
                  />
                </div>
                <div
                  className={`mt-2 text-xl font-bold ${
                    dataSource === 'offline' || !latest
                      ? 'text-slate-400'
                      : latest.flame_detected
                        ? 'text-rose-400'
                        : 'text-emerald-400'
                  }`}
                >
                  {dataSource === 'offline' || !latest
                    ? '—'
                    : latest.flame_detected
                      ? 'DETECTED'
                      : 'CLEAR'}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">LM393 IR Digital</div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Temperature</span>
                  <Thermometer className="w-4 h-4 text-amber-400" />
                </div>
                <div className="mt-2 text-2xl font-bold font-mono">
                  {dataSource === 'offline' || latest?.temperature == null
                    ? '—'
                    : `${latest.temperature.toFixed(1)}°C`}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Limit {settings?.temp_threshold ?? 45}°C ({device?.dht_model || 'DHT11'})
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Humidity</span>
                  <Droplets className="w-4 h-4 text-sky-400" />
                </div>
                <div className="mt-2 text-2xl font-bold font-mono">
                  {dataSource === 'offline' || latest?.humidity == null
                    ? '—'
                    : `${latest.humidity.toFixed(0)}%`}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Relative Humidity</div>
              </div>
            </div>

            {/* Live Trend Charts */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">Gas / Smoke Trend (ADC)</span>
                <span className="text-[11px] text-amber-400">
                  Threshold: {settings?.gas_threshold ?? 1800}
                </span>
              </div>
              <Sparkline values={gasSeries} color="#22d3ee" threshold={settings?.gas_threshold ?? 1800} />
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">Temperature Trend (°C)</span>
                <span className="text-[11px] text-amber-400">
                  Limit: {settings?.temp_threshold ?? 45}°C
                </span>
              </div>
              <Sparkline values={tempSeries} color="#f59e0b" threshold={settings?.temp_threshold ?? 45} />
            </div>
          </>
        )}

        {tab === 'alerts' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              {(['active', 'unacknowledged', 'all'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setAlertFilter(f)}
                  className={`flex-1 py-2 rounded-xl text-xs font-semibold capitalize border ${
                    alertFilter === f
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                      : 'bg-slate-900 text-slate-300 border-slate-800'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {alerts.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-400">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                No alerts in this view.
              </div>
            ) : (
              alerts.map((a) => (
                <div key={a.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        a.severity === 'CRITICAL'
                          ? 'bg-rose-500 text-white'
                          : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {a.severity}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(a.created_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-sm font-bold">{a.alert_type.replace(/_/g, ' ')}</div>
                  <p className="text-xs text-slate-300">{a.description}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Value: {a.triggered_value || '—'}</span>
                    <span>Source: {a.data_source}</span>
                  </div>
                  {!a.resolved && (
                    <div className="flex gap-2 pt-1">
                      {!a.acknowledged && (
                        <button
                          onClick={() => void handleAckAlert(a.id)}
                          className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300 border border-slate-700"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        onClick={() => void handleResolveAlert(a.id)}
                        className="flex-1 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-xs font-semibold text-emerald-300 border border-emerald-500/40"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'device' && (
          <div className="space-y-3">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-sm">{device?.name || 'Sentinel-X Primary Unit'}</h2>
                  <p className="text-xs text-slate-400">{device?.model || 'ESP32-S3 N8R2 V1.3'}</p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                    deviceStatus?.is_online
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {deviceStatus?.is_online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {deviceStatus?.is_online ? 'Online' : 'Offline'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-800">
                <div>
                  <span className="text-slate-400">Device ID:</span>{' '}
                  <span className="font-mono">{device?.device_id || 'device01'}</span>
                </div>
                <div>
                  <span className="text-slate-400">DHT Model:</span>{' '}
                  <span className="font-mono">{device?.dht_model || 'DHT11'}</span>
                </div>
                <div>
                  <span className="text-slate-400">IP Address:</span>{' '}
                  <span className="font-mono">{deviceStatus?.ip_address || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400">Wi-Fi RSSI:</span>{' '}
                  <span className="font-mono">
                    {deviceStatus?.wifi_rssi ? `${deviceStatus.wifi_rssi} dBm` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Firmware:</span>{' '}
                  <span className="font-mono">{device?.firmware_version || '1.0.0'}</span>
                </div>
                <div>
                  <span className="text-slate-400">Uptime:</span>{' '}
                  <span className="font-mono">
                    {deviceStatus?.uptime_seconds != null ? `${deviceStatus.uptime_seconds}s` : '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Server className="w-4 h-4 text-cyan-400" />
                <span>Mosquitto MQTT Broker Diagnostics</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400">Status:</span>{' '}
                  <span className={mqttDiag?.connected ? 'text-emerald-400 font-semibold' : 'text-rose-400'}>
                    {mqttDiag?.connected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Port:</span>{' '}
                  <span className="font-mono">{mqttDiag?.broker_port ?? 1883}</span>
                </div>
                <div>
                  <span className="text-slate-400">Messages RX:</span>{' '}
                  <span className="font-mono">{mqttDiag?.messages_received ?? 0}</span>
                </div>
                <div>
                  <span className="text-slate-400">Invalid:</span>{' '}
                  <span className="font-mono">{mqttDiag?.messages_invalid ?? 0}</span>
                </div>
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                Last MQTT topic: <span className="font-mono text-slate-300">{deviceStatus?.last_mqtt_topic || '—'}</span>
              </div>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-4">
            <form
              onSubmit={handleSaveSettings}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
            >
              <div className="text-sm font-bold">ESP32-S3 Thresholds & MQTT Sync</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-400">Gas Threshold (ADC)</label>
                  <input
                    type="number"
                    min={300}
                    max={4095}
                    value={gasThresh}
                    onChange={(e) => setGasThresh(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Gas Hysteresis</label>
                  <input
                    type="number"
                    min={20}
                    max={1000}
                    value={gasHys}
                    onChange={(e) => setGasHys(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Temp Limit (°C)</label>
                  <input
                    type="number"
                    step="0.5"
                    min={15}
                    max={100}
                    value={tempThresh}
                    onChange={(e) => setTempThresh(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Interval (ms)</label>
                  <input
                    type="number"
                    min={500}
                    max={60000}
                    step={500}
                    value={sampleMs}
                    onChange={(e) => setSampleMs(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-300">DHT Sensor Model</span>
                <select
                  value={dhtModel}
                  onChange={(e) => setDhtModel(e.target.value as 'DHT11' | 'DHT22')}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs"
                >
                  <option value="DHT11">DHT11</option>
                  <option value="DHT22">DHT22</option>
                </select>
              </div>

              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-xs text-slate-300">ESP32 Buzzer Enabled</span>
                <input
                  type="checkbox"
                  checked={buzzerOn}
                  onChange={(e) => setBuzzerOn(e.target.checked)}
                  className="w-4 h-4 accent-cyan-500"
                />
              </label>

              {saveBanner && (
                <div className="text-xs text-cyan-300 bg-cyan-950/60 border border-cyan-500/40 rounded-xl p-2.5">
                  {saveBanner}
                </div>
              )}

              <button
                type="submit"
                disabled={savingSettings}
                className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
              >
                {savingSettings ? 'Syncing via MQTT...' : 'Save & Push to ESP32-S3'}
              </button>
            </form>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="text-sm font-bold">Phone Preferences & Connection</div>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-xs text-slate-300">Phone Sound & Vibration on Alert</span>
                <input
                  type="checkbox"
                  checked={audibleEnabled}
                  onChange={(e) => setAudibleEnabled(e.target.checked)}
                  className="w-4 h-4 accent-cyan-500"
                />
              </label>

              <button
                type="button"
                onClick={() => void triggerMobileAlarm('CRITICAL')}
                className="w-full py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold text-amber-300 flex items-center justify-center gap-2"
              >
                <Volume2 className="w-4 h-4" /> Test Phone Alarm & Vibration
              </button>

              <div className="text-[11px] text-slate-400">
                Connected Server: <span className="font-mono text-slate-200">{getServerUrl()}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setStoredToken(null)
                  setUser(null)
                }}
                className="w-full py-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs font-semibold text-rose-300 flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" /> Sign Out / Change Server IP
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-20 bg-slate-950/95 backdrop-blur border-t border-slate-800 safe-bottom">
        <div className="max-w-xl mx-auto grid grid-cols-4 px-2 pt-2">
          <button
            onClick={() => setTab('live')}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] ${
              tab === 'live' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
            }`}
          >
            <Activity className="w-5 h-5" />
            <span>Live</span>
          </button>

          <button
            onClick={() => setTab('alerts')}
            className={`relative flex flex-col items-center gap-1 py-1 text-[11px] ${
              tab === 'alerts' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
            }`}
          >
            <div className="relative">
              <Bell className="w-5 h-5" />
              {alertCounts.active > 0 && (
                <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {alertCounts.active > 9 ? '9+' : alertCounts.active}
                </span>
              )}
            </div>
            <span>Alerts</span>
          </button>

          <button
            onClick={() => setTab('device')}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] ${
              tab === 'device' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
            }`}
          >
            <Cpu className="w-5 h-5" />
            <span>Device</span>
          </button>

          <button
            onClick={() => setTab('settings')}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] ${
              tab === 'settings' ? 'text-cyan-400 font-semibold' : 'text-slate-400'
            }`}
          >
            <Sliders className="w-5 h-5" />
            <span>Settings</span>
          </button>
        </div>
      </nav>
    </div>
  )
}
