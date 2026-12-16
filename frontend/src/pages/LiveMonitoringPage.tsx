import { useCallback, useEffect, useState } from 'react'
import { Activity, Flame, Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { api } from '@/lib/api'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { GasTelemetryChart, TempHumidityChart } from '@/components/charts/TelemetryChart'
import { Badge, Button, Card, EmptyState, Input } from '@/components/ui/primitives'
import { formatRelativeTime, formatTimestamp } from '@/lib/utils'
import type { SensorReading } from '@/types'

const WINDOWS = [
  { id: '15m', label: 'Last 15m' },
  { id: '1h', label: 'Last 1h' },
  { id: '24h', label: 'Last 24h' },
  { id: '7d', label: 'Last 7d' },
  { id: 'custom', label: 'Custom' },
]

export function LiveMonitoringPage() {
  const { activeDeviceId, deviceStatus, latestReading, settings } = useLiveTelemetry()
  const [windowKey, setWindowKey] = useState('1h')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [readings, setReadings] = useState<SensorReading[]>([])
  const [loading, setLoading] = useState(false)

  const loadHistory = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.getHistory({
        deviceId: activeDeviceId,
        window: windowKey === 'custom' ? undefined : windowKey,
        start: windowKey === 'custom' && customStart ? new Date(customStart).toISOString() : undefined,
        end: windowKey === 'custom' && customEnd ? new Date(customEnd).toISOString() : undefined,
        limit: 400,
      })
      setReadings(data)
    } finally {
      setLoading(false)
    }
  }, [activeDeviceId, windowKey, customStart, customEnd])

  useEffect(() => {
    if (windowKey !== 'custom') {
      void loadHistory()
    }
  }, [windowKey, loadHistory])

  // Append live WebSocket updates when viewing non-custom live windows
  useEffect(() => {
    if (!latestReading || windowKey === 'custom') return
    setReadings((prev) => {
      if (prev.some((r) => r.id === latestReading.id)) return prev
      return [...prev.slice(-399), latestReading]
    })
  }, [latestReading, windowKey])

  const isOnline = Boolean(deviceStatus?.is_online)

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Live Monitoring</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time MQTT telemetry stream and selectable historical time windows
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {WINDOWS.map((w) => (
            <Button
              key={w.id}
              size="sm"
              variant={windowKey === w.id ? 'primary' : 'outline'}
              onClick={() => setWindowKey(w.id)}
            >
              {w.label}
            </Button>
          ))}
        </div>
      </div>

      {windowKey === 'custom' && (
        <Card className="p-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Start Date/Time</label>
            <Input
              type="datetime-local"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">End Date/Time</label>
            <Input
              type="datetime-local"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
            />
          </div>
          <Button size="md" onClick={() => void loadHistory()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Apply Range
          </Button>
        </Card>
      )}

      {/* MQTT Connectivity & Live Telemetry Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Device Connectivity</div>
          <div className="mt-1.5 flex items-center gap-2 font-display font-semibold">
            {isOnline ? (
              <>
                <Wifi className="h-4 w-4 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Connected</span>
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4 text-slate-400" />
                <span className="text-slate-500">Disconnected</span>
              </>
            )}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Last MQTT Message</div>
          <div className="mt-1.5 font-mono text-sm font-semibold">
            {formatRelativeTime(deviceStatus?.last_message_at)}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {deviceStatus?.last_mqtt_topic || 'No topic received yet'}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Last Sensor Update</div>
          <div className="mt-1.5 font-mono text-sm font-semibold">
            {formatTimestamp(deviceStatus?.last_sensor_update_at)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Live Flame Sensor</div>
          <div className="mt-1.5 flex items-center gap-2">
            <Flame
              className={`h-4 w-4 ${
                latestReading?.flame_detected ? 'text-red-500 animate-pulse' : 'text-emerald-500'
              }`}
            />
            <Badge variant={latestReading?.flame_detected ? 'critical' : isOnline ? 'safe' : 'offline'}>
              {!latestReading ? 'NO DATA' : latestReading.flame_detected ? 'FLAME DETECTED' : 'CLEAR'}
            </Badge>
          </div>
        </Card>
      </div>

      {readings.length === 0 ? (
        <EmptyState
          icon={<Radio className="h-6 w-6" />}
          title="No Telemetry Readings in Selected Window"
          description="Power on your ESP32-S3 or start the MQTT simulator to see live updating Gas, Flame, Temperature, and Humidity charts."
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold">MQ-2 Gas / Smoke Trend</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Raw 12-bit ADC readings ({readings.length} samples)
                </p>
              </div>
              <Badge variant="default" className="font-mono">
                Now: {latestReading?.gas_raw ?? '—'} ADC
              </Badge>
            </div>
            <GasTelemetryChart
              readings={readings}
              gasThreshold={settings?.gas_threshold ?? 1800}
            />
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold">Temperature & Humidity</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {settings?.dht_model || 'DHT22'} live environmental curves
                </p>
              </div>
              <Badge variant="default" className="font-mono">
                {latestReading?.temperature !== null && latestReading?.temperature !== undefined
                  ? `${latestReading.temperature.toFixed(1)}°C / ${latestReading.humidity?.toFixed(1)}%`
                  : 'N/A'}
              </Badge>
            </div>
            <TempHumidityChart
              readings={readings}
              tempThreshold={settings?.temp_threshold ?? 45.0}
            />
          </Card>
        </div>
      )}

      {/* Live Packet Log */}
      <Card className="p-5 sm:p-6 overflow-hidden">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-500" />
            <h2 className="font-display text-base font-semibold">Recent Telemetry Stream</h2>
          </div>
          <span className="text-xs font-mono text-slate-500">Showing latest 12 packets</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase font-mono">
                <th className="py-2.5 pr-4">Timestamp</th>
                <th className="py-2.5 pr-4">Source</th>
                <th className="py-2.5 pr-4">Gas ADC</th>
                <th className="py-2.5 pr-4">Flame</th>
                <th className="py-2.5 pr-4">Temp</th>
                <th className="py-2.5 pr-4">Humidity</th>
                <th className="py-2.5">Hazard Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
              {readings
                .slice(-12)
                .reverse()
                .map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatTimestamp(r.recorded_at)}</td>
                    <td className="py-2.5 pr-4">
                      <Badge variant={r.data_source === 'simulator' ? 'sim' : 'hardware'}>
                        {r.data_source.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-4">{r.gas_raw} ({r.gas_level})</td>
                    <td className="py-2.5 pr-4">
                      {r.flame_detected ? (
                        <span className="text-red-500 font-bold">DETECTED</span>
                      ) : (
                        <span className="text-emerald-500">CLEAR</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      {r.temperature !== null ? `${r.temperature.toFixed(1)} °C` : 'FAULT'}
                    </td>
                    <td className="py-2.5 pr-4">
                      {r.humidity !== null ? `${r.humidity.toFixed(1)} %` : 'FAULT'}
                    </td>
                    <td className="py-2.5">
                      <Badge
                        variant={
                          r.hazard_status === 'SAFE'
                            ? 'safe'
                            : r.hazard_status === 'CRITICAL_FLAME_DETECTED'
                              ? 'critical'
                              : 'warning'
                        }
                      >
                        {r.hazard_status}
                      </Badge>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
