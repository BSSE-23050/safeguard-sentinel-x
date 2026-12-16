import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, getStoredToken, WS_BASE_URL } from '@/lib/api'
import { playAudibleAlertTone } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import type {
  AlertEvent,
  Device,
  DeviceStatus,
  NotificationPreference,
  SensorReading,
  SystemSetting,
} from '@/types'

export interface LiveToast {
  id: string
  title: string
  message: string
  severity: 'CRITICAL' | 'WARNING' | 'INFO'
  createdAt: string
}

interface LiveTelemetryContextValue {
  wsConnected: boolean
  activeDeviceId: string
  setActiveDeviceId: (id: string) => void
  devices: Device[]
  deviceStatus: DeviceStatus | null
  latestReading: SensorReading | null
  recentReadings: SensorReading[]
  recentAlerts: AlertEvent[]
  alertCounts: { active: number; critical_active: number; unacknowledged: number }
  settings: SystemSetting | null
  notifPrefs: NotificationPreference | null
  toasts: LiveToast[]
  dismissToast: (id: string) => void
  pushToast: (toast: Omit<LiveToast, 'id' | 'createdAt'>) => void
  refreshAll: () => Promise<void>
  loadingInitial: boolean
  initialError: string | null
}

const LiveTelemetryContext = createContext<LiveTelemetryContextValue | undefined>(undefined)

export function LiveTelemetryProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const [activeDeviceId, setActiveDeviceId] = useState('device01')
  const [wsConnected, setWsConnected] = useState(false)
  const [devices, setDevices] = useState<Device[]>([])
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null)
  const [latestReading, setLatestReading] = useState<SensorReading | null>(null)
  const [recentReadings, setRecentReadings] = useState<SensorReading[]>([])
  const [recentAlerts, setRecentAlerts] = useState<AlertEvent[]>([])
  const [alertCounts, setAlertCounts] = useState({
    active: 0,
    critical_active: 0,
    unacknowledged: 0,
  })
  const [settings, setSettings] = useState<SystemSetting | null>(null)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreference | null>(null)
  const [toasts, setToasts] = useState<LiveToast[]>([])
  const [loadingInitial, setLoadingInitial] = useState(false)
  const [initialError, setInitialError] = useState<string | null>(null)

  const notifPrefsRef = useRef<NotificationPreference | null>(null)
  notifPrefsRef.current = notifPrefs

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const pushToast = useCallback(
    (toast: Omit<LiveToast, 'id' | 'createdAt'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [
        { ...toast, id, createdAt: new Date().toISOString() },
        ...prev.slice(0, 4),
      ])
      setTimeout(() => dismissToast(id), 8000)
    },
    [dismissToast]
  )

  const refreshAll = useCallback(async () => {
    if (!user) return
    setLoadingInitial(true)
    setInitialError(null)
    try {
      const [devs, latest, history, alerts, counts, sysSet, prefs] = await Promise.all([
        api.getDevices(),
        api.getLatestReading(activeDeviceId),
        api.getHistory({ deviceId: activeDeviceId, window: '1h', limit: 60 }),
        api.getAlerts({ deviceId: activeDeviceId, limit: 25 }),
        api.getAlertCounts(activeDeviceId),
        api.getSettings(activeDeviceId),
        api.getNotificationPrefs(),
      ])
      setDevices(devs)
      const activeDev = devs.find((d) => d.device_id === activeDeviceId) || devs[0]
      setDeviceStatus(activeDev?.status || null)
      setLatestReading(latest)
      setRecentReadings(history)
      setRecentAlerts(alerts)
      setAlertCounts(counts)
      setSettings(sysSet)
      setNotifPrefs(prefs)
    } catch (err) {
      setInitialError(err instanceof Error ? err.message : 'Failed to load telemetry state.')
    } finally {
      setLoadingInitial(false)
    }
  }, [user, activeDeviceId])

  useEffect(() => {
    if (user) {
      void refreshAll()
    } else {
      setLatestReading(null)
      setRecentReadings([])
      setRecentAlerts([])
      setDeviceStatus(null)
    }
  }, [user, refreshAll])

  // Real-time WebSocket stream with exponential backoff reconnect
  useEffect(() => {
    if (!user) return
    const token = getStoredToken()
    if (!token) return

    let ws: WebSocket | null = null
    let closedByCleanup = false
    let retryMs = 1500
    let reconnectTimer: number | undefined
    let pingTimer: number | undefined

    const connect = () => {
      if (closedByCleanup) return
      const url = `${WS_BASE_URL}?token=${encodeURIComponent(token)}`
      ws = new WebSocket(url)

      ws.onopen = () => {
        setWsConnected(true)
        retryMs = 1500
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send('ping')
          }
        }, 20000)
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type: string; data: unknown }
          if (msg.type === 'telemetry') {
            const reading = msg.data as SensorReading
            if (reading.device_id === activeDeviceId) {
              setLatestReading(reading)
              setRecentReadings((prev) => [...prev.slice(-119), reading])
            }
          } else if (msg.type === 'device_status') {
            const status = msg.data as DeviceStatus
            if (status.device_id === activeDeviceId) {
              setDeviceStatus(status)
            }
            setDevices((prev) =>
              prev.map((d) => (d.device_id === status.device_id ? { ...d, status } : d))
            )
          } else if (msg.type === 'alert') {
            const alert = msg.data as AlertEvent
            if (alert.device_id === activeDeviceId) {
              setRecentAlerts((prev) => [alert, ...prev.slice(0, 49)])
              setAlertCounts((prev) => ({
                active: prev.active + 1,
                critical_active:
                  prev.critical_active + (alert.severity === 'CRITICAL' ? 1 : 0),
                unacknowledged: prev.unacknowledged + 1,
              }))
              const prefs = notifPrefsRef.current
              const shouldShow =
                !prefs ||
                (prefs.in_app_alerts &&
                  ((alert.severity === 'CRITICAL' && prefs.notify_on_critical) ||
                    (alert.severity === 'WARNING' && prefs.notify_on_warning) ||
                    (alert.alert_type === 'DEVICE_OFFLINE' && prefs.notify_on_offline)))
              if (shouldShow) {
                pushToast({
                  title: alert.alert_type.replace(/_/g, ' '),
                  message: alert.description,
                  severity: alert.severity,
                })
                if (prefs?.audible_dashboard_alarm) {
                  playAudibleAlertTone(alert.severity)
                }
              }
            }
          } else if (msg.type === 'alert_updated') {
            const updated = msg.data as AlertEvent
            setRecentAlerts((prev) =>
              prev.map((a) => (a.id === updated.id ? updated : a))
            )
            void api.getAlertCounts(activeDeviceId).then(setAlertCounts).catch(() => {})
          } else if (msg.type === 'settings_synced') {
            const payload = msg.data as { settings: SystemSetting }
            if (payload.settings?.device_id === activeDeviceId) {
              setSettings(payload.settings)
            }
          }
        } catch {
          // ignore malformed messages
        }
      }

      ws.onclose = () => {
        setWsConnected(false)
        if (pingTimer) window.clearInterval(pingTimer)
        if (!closedByCleanup) {
          reconnectTimer = window.setTimeout(connect, retryMs)
          retryMs = Math.min(retryMs * 1.5, 15000)
        }
      }

      ws.onerror = () => {
        ws?.close()
      }
    }

    connect()
    return () => {
      closedByCleanup = true
      if (pingTimer) window.clearInterval(pingTimer)
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      ws?.close()
    }
  }, [user, activeDeviceId, pushToast])

  return (
    <LiveTelemetryContext.Provider
      value={{
        wsConnected,
        activeDeviceId,
        setActiveDeviceId,
        devices,
        deviceStatus,
        latestReading,
        recentReadings,
        recentAlerts,
        alertCounts,
        settings,
        notifPrefs,
        toasts,
        dismissToast,
        pushToast,
        refreshAll,
        loadingInitial,
        initialError,
      }}
    >
      {children}
    </LiveTelemetryContext.Provider>
  )
}

export function useLiveTelemetry() {
  const ctx = useContext(LiveTelemetryContext)
  if (!ctx) throw new Error('useLiveTelemetry must be used inside LiveTelemetryProvider')
  return ctx
}
