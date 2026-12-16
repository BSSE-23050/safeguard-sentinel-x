import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Droplets,
  Flame,
  RefreshCw,
  ShieldAlert,
  Thermometer,
  Wind,
} from 'lucide-react'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { StatusHeroCard } from '@/components/dashboard/StatusHeroCard'
import { SensorCard } from '@/components/dashboard/SensorCard'
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/primitives'
import { formatRelativeTime } from '@/lib/utils'

export function OverviewPage() {
  const {
    deviceStatus,
    latestReading,
    recentReadings,
    recentAlerts,
    settings,
    loadingInitial,
    initialError,
    refreshAll,
  } = useLiveTelemetry()

  if (loadingInitial && !latestReading && recentReadings.length === 0) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 w-full rounded-3xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
        </div>
      </div>
    )
  }

  const isOnline = Boolean(deviceStatus?.is_online)
  const gasThresh = settings?.gas_threshold ?? 1800
  const tempThresh = settings?.temp_threshold ?? 45.0

  const gasSpark = recentReadings.slice(-24).map((r, idx) => ({ idx, val: r.gas_raw }))
  const flameSpark = recentReadings
    .slice(-24)
    .map((r, idx) => ({ idx, val: r.flame_detected ? 1 : 0 }))
  const tempSpark = recentReadings
    .slice(-24)
    .filter((r) => r.temperature !== null)
    .map((r, idx) => ({ idx, val: r.temperature as number }))
  const humSpark = recentReadings
    .slice(-24)
    .filter((r) => r.humidity !== null)
    .map((r, idx) => ({ idx, val: r.humidity as number }))

  const gasVariant = !isOnline
    ? 'offline'
    : !latestReading || latestReading.gas_level === 'FAULT'
      ? 'warning'
      : latestReading.gas_raw >= gasThresh
        ? 'warning'
        : 'safe'

  const flameVariant = !isOnline
    ? 'offline'
    : latestReading?.flame_detected
      ? 'critical'
      : 'safe'

  const tempVariant = !isOnline
    ? 'offline'
    : latestReading?.temperature === null || latestReading?.temperature === undefined
      ? 'warning'
      : latestReading.temperature >= tempThresh
        ? 'warning'
        : 'safe'

  const humVariant = !isOnline
    ? 'offline'
    : latestReading?.humidity === null || latestReading?.humidity === undefined
      ? 'warning'
      : 'safe'

  return (
    <div className="space-y-6">
      {initialError && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 flex items-center justify-between gap-4 text-sm text-red-500">
          <span>{initialError}</span>
          <Button size="sm" variant="outline" onClick={() => void refreshAll()}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        </div>
      )}

      <StatusHeroCard deviceStatus={deviceStatus} latestReading={latestReading} />

      {/* 4 Sensor Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <SensorCard
          title="Gas / Smoke (MQ-2)"
          subtitle="Relative 12-bit ADC level"
          value={latestReading ? String(latestReading.gas_raw) : '—'}
          unit="ADC"
          statusLabel={
            !isOnline
              ? 'OFFLINE'
              : latestReading?.gas_level || 'WAITING'
          }
          statusVariant={gasVariant}
          lastUpdated={latestReading?.recorded_at}
          icon={<Wind className="h-5 w-5" />}
          sparkData={gasSpark}
          sparkColor={gasVariant === 'warning' ? '#f59e0b' : '#10b981'}
          progressPct={latestReading ? (latestReading.gas_raw / 4095) * 100 : undefined}
          footerNote={`Threshold: ${gasThresh} ADC`}
        />

        <SensorCard
          title="Flame Detection"
          subtitle="IR Flame Sensor (DO)"
          value={
            !latestReading
              ? '—'
              : latestReading.flame_detected
                ? 'DETECTED'
                : 'CLEAR'
          }
          statusLabel={
            !isOnline
              ? 'OFFLINE'
              : latestReading?.flame_detected
                ? 'CRITICAL'
                : 'SAFE'
          }
          statusVariant={flameVariant}
          lastUpdated={latestReading?.recorded_at}
          icon={<Flame className="h-5 w-5" />}
          sparkData={flameSpark}
          sparkColor={latestReading?.flame_detected ? '#ef4444' : '#10b981'}
          footerNote="Fast 100ms hardware poll"
        />

        <SensorCard
          title="Temperature"
          subtitle={`${settings?.dht_model || 'DHT22'} Thermal Sensor`}
          value={
            latestReading?.temperature !== null && latestReading?.temperature !== undefined
              ? latestReading.temperature.toFixed(1)
              : '—'
          }
          unit="°C"
          statusLabel={
            !isOnline
              ? 'OFFLINE'
              : latestReading?.temperature === null || latestReading?.temperature === undefined
                ? 'FAULT / N/A'
                : latestReading.temperature >= tempThresh
                  ? 'HIGH TEMP'
                  : 'NORMAL'
          }
          statusVariant={tempVariant}
          lastUpdated={latestReading?.recorded_at}
          icon={<Thermometer className="h-5 w-5" />}
          sparkData={tempSpark}
          sparkColor={tempVariant === 'warning' ? '#f59e0b' : '#f97316'}
          progressPct={
            latestReading?.temperature !== null && latestReading?.temperature !== undefined
              ? (latestReading.temperature / 80) * 100
              : undefined
          }
          footerNote={`Max limit: ${tempThresh.toFixed(1)} °C`}
        />

        <SensorCard
          title="Humidity"
          subtitle={`${settings?.dht_model || 'DHT22'} Relative Humidity`}
          value={
            latestReading?.humidity !== null && latestReading?.humidity !== undefined
              ? latestReading.humidity.toFixed(1)
              : '—'
          }
          unit="% RH"
          statusLabel={
            !isOnline
              ? 'OFFLINE'
              : latestReading?.humidity === null || latestReading?.humidity === undefined
                ? 'FAULT / N/A'
                : 'NORMAL'
          }
          statusVariant={humVariant}
          lastUpdated={latestReading?.recorded_at}
          icon={<Droplets className="h-5 w-5" />}
          sparkData={humSpark}
          sparkColor="#38bdf8"
          progressPct={latestReading?.humidity ?? undefined}
          footerNote="Valid range: 0–100% RH"
        />
      </div>

      {/* Bottom Grid: Recent Alerts + Configured Safety Thresholds */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold">Recent Alert Events</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time PostgreSQL-persisted safety incidents
              </p>
            </div>
            <Link
              to="/alerts"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Open Alert Centre <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentAlerts.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-500" />}
              title="No Hazard Events Recorded"
              description="All monitored readings are clean. Real alerts will appear here immediately if smoke, gas, flame, or high temperature is detected."
            />
          ) : (
            <div className="space-y-3">
              {recentAlerts.slice(0, 6).map((alert) => (
                <div
                  key={alert.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 p-3.5"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 p-2 rounded-lg ${
                        alert.severity === 'CRITICAL'
                          ? 'bg-red-500/15 text-red-500'
                          : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {alert.severity === 'CRITICAL' ? (
                        <ShieldAlert className="h-4 w-4" />
                      ) : (
                        <AlertTriangle className="h-4 w-4" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold">
                          {alert.alert_type.replace(/_/g, ' ')}
                        </span>
                        <Badge
                          variant={alert.severity === 'CRITICAL' ? 'critical' : 'warning'}
                        >
                          {alert.severity}
                        </Badge>
                        {alert.resolved ? (
                          <Badge variant="safe">Resolved</Badge>
                        ) : alert.acknowledged ? (
                          <Badge variant="default">Acknowledged</Badge>
                        ) : (
                          <Badge variant="critical">Active</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        {alert.description}
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs text-slate-500 shrink-0">
                    <div>{alert.triggered_value || '—'}</div>
                    <div className="text-[11px]">{formatRelativeTime(alert.created_at)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold">Active Safety Guardrails</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Synchronized between PostgreSQL & ESP32-S3 NVS
            </p>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Gas / Smoke Limit</span>
                <span className="font-mono font-semibold">{gasThresh} ADC</span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Gas Hysteresis</span>
                <span className="font-mono font-semibold">±{settings?.gas_hysteresis ?? 150} ADC</span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Max Temperature</span>
                <span className="font-mono font-semibold">{tempThresh.toFixed(1)} °C</span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Sampling Interval</span>
                <span className="font-mono font-semibold">
                  {((settings?.sample_interval_ms ?? 2000) / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">HW-508 Buzzer</span>
                <Badge variant={settings?.buzzer_enabled !== false ? 'safe' : 'offline'}>
                  {settings?.buzzer_enabled !== false ? 'ARMED' : 'MUTED'}
                </Badge>
              </div>
            </div>
          </div>

          <div className="mt-6 flex gap-2">
            <Link to="/monitoring" className="flex-1">
              <Button variant="secondary" className="w-full" size="sm">
                Live Charts
              </Button>
            </Link>
            <Link to="/settings" className="flex-1">
              <Button variant="outline" className="w-full" size="sm">
                Tune Thresholds
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  )
}
