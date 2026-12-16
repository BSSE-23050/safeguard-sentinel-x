import React, { useEffect, useState } from 'react'
import { Cpu, Gauge, Radio, RefreshCw, Save, Server, Wifi, WifiOff } from 'lucide-react'
import { api } from '@/lib/api'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { Badge, Button, Card, Input } from '@/components/ui/primitives'
import { formatRelativeTime, formatTimestamp, formatUptime } from '@/lib/utils'
import type { MqttDiagnostics } from '@/types'

export function DevicesPage() {
  const { devices, activeDeviceId, refreshAll, pushToast, settings } = useLiveTelemetry()
  const device = devices.find((d) => d.device_id === activeDeviceId) || devices[0]
  const status = device?.status

  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [dhtModel, setDhtModel] = useState<'DHT11' | 'DHT22'>('DHT22')
  const [saving, setSaving] = useState(false)
  const [mqttDiag, setMqttDiag] = useState<MqttDiagnostics | null>(null)

  useEffect(() => {
    if (device) {
      setName(device.name)
      setLocation(device.location)
      setDhtModel(device.dht_model)
    }
  }, [device])

  const loadDiagnostics = async () => {
    try {
      const diag = await api.getDeviceDiagnostics(activeDeviceId)
      setMqttDiag(diag.mqtt_broker)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadDiagnostics()
  }, [activeDeviceId])

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await api.updateDevice(activeDeviceId, { name, location, dht_model: dhtModel })
      await refreshAll()
      pushToast({
        title: 'Device Updated',
        message: 'Hardware profile saved to PostgreSQL.',
        severity: 'INFO',
      })
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        message: err instanceof Error ? err.message : 'Unable to save device.',
        severity: 'WARNING',
      })
    } finally {
      setSaving(false)
    }
  }

  const isOnline = Boolean(status?.is_online)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Device Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time ESP32-S3 hardware health, MQTT availability, and sensor calibration
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void refreshAll()
            void loadDiagnostics()
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Diagnostics
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Hardware Node Overview */}
        <Card className="lg:col-span-2 p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
            <div className="flex items-center gap-4">
              <div
                className={`h-12 w-12 rounded-2xl flex items-center justify-center ${
                  isOnline
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : 'bg-slate-500/15 text-slate-400'
                }`}
              >
                <Cpu className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-bold">
                    {device?.name || 'Sentinel-X Primary Unit'}
                  </h2>
                  <Badge variant={isOnline ? 'safe' : 'offline'}>
                    {isOnline ? 'ONLINE' : 'OFFLINE'}
                  </Badge>
                </div>
                <p className="text-xs font-mono text-slate-500">
                  ID: {device?.device_id || activeDeviceId} · Model: {device?.model || 'ESP32-S3 N8R2 V1.3'}
                </p>
              </div>
            </div>

            {status?.data_source === 'simulator' ? (
              <Badge variant="sim">SIMULATED STREAM</Badge>
            ) : isOnline ? (
              <Badge variant="hardware">PHYSICAL HARDWARE</Badge>
            ) : (
              <Badge variant="offline">NO ACTIVE STREAM</Badge>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5">
              <div className="text-xs text-slate-500">MQTT Status</div>
              <div className="mt-1 font-semibold flex items-center gap-1.5">
                {status?.mqtt_connected ? (
                  <>
                    <Wifi className="h-4 w-4 text-emerald-500" /> Connected
                  </>
                ) : (
                  <>
                    <WifiOff className="h-4 w-4 text-slate-400" /> Disconnected
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5">
              <div className="text-xs text-slate-500">Last Heartbeat</div>
              <div className="mt-1 font-mono font-semibold text-xs">
                {formatRelativeTime(status?.last_heartbeat)}
              </div>
              <div className="text-[11px] text-slate-500">
                {formatTimestamp(status?.last_heartbeat)}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5">
              <div className="text-xs text-slate-500">Last Message</div>
              <div className="mt-1 font-mono font-semibold text-xs">
                {formatRelativeTime(status?.last_message_at)}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {status?.last_mqtt_topic || '—'}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5">
              <div className="text-xs text-slate-500">Wi-Fi Signal Strength</div>
              <div className="mt-1 font-mono font-semibold">
                {status?.wifi_rssi !== null && status?.wifi_rssi !== undefined
                  ? `${status.wifi_rssi} dBm`
                  : '—'}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5">
              <div className="text-xs text-slate-500">Firmware Version</div>
              <div className="mt-1 font-mono font-semibold">
                v{device?.firmware_version || '1.0.0'}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-3.5">
              <div className="text-xs text-slate-500">Device Uptime</div>
              <div className="mt-1 font-mono font-semibold">
                {formatUptime(status?.uptime_seconds)}
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveDevice} className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Device Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Zone / Location</label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} required />
            </div>
            <div className="flex gap-2">
              <select
                value={dhtModel}
                onChange={(e) => setDhtModel(e.target.value as 'DHT11' | 'DHT22')}
                className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm flex-1"
              >
                <option value="DHT22">DHT22</option>
                <option value="DHT11">DHT11</option>
              </select>
              <Button type="submit" disabled={saving}>
                <Save className="h-4 w-4" /> Save
              </Button>
            </div>
          </form>
        </Card>

        {/* Connection Diagnostics + MQ-2 Calibration Guide */}
        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-center gap-2 mb-3">
              <Server className="h-4 w-4 text-emerald-500" />
              <h3 className="font-display text-base font-semibold">Broker Diagnostics</h3>
            </div>
            <div className="space-y-2.5 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-500">Broker</span>
                <span>
                  {mqttDiag ? `${mqttDiag.broker_host}:${mqttDiag.broker_port}` : '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Backend Client</span>
                <span className={mqttDiag?.connected ? 'text-emerald-500' : 'text-red-500'}>
                  {mqttDiag?.connected ? 'CONNECTED' : 'DISCONNECTED'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">TLS Encryption</span>
                <span>{mqttDiag?.tls_enabled ? 'ENABLED (8883)' : 'LAN PLAIN (1883)'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Messages Ingested</span>
                <span>{mqttDiag?.messages_received ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Rejected Payloads</span>
                <span>{mqttDiag?.messages_invalid ?? 0}</span>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2 mb-2">
              <Gauge className="h-4 w-4 text-amber-500" />
              <h3 className="font-display text-base font-semibold">MQ-2 Calibration Workflow</h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Uncalibrated MQ-2 ADC readings represent <strong>relative gas/smoke intensity</strong>,
              not certified ppm. To calibrate for future ppm estimation:
            </p>
            <ol className="mt-2.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
              <li>Power MQ-2 in clean ambient air for at least 15–30 minutes.</li>
              <li>Observe the steady raw ADC baseline ({settings?.mq2_clean_air_raw ?? 'not set'}).</li>
              <li>Record baseline R0 in Settings to compute Rs/R0 curves.</li>
            </ol>
            <div className="mt-3 flex items-center gap-2 text-[11px] font-mono text-slate-500">
              <Radio className="h-3.5 w-3.5" /> Topic: safeguard/{activeDeviceId}/telemetry
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
