import { useCallback, useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { BarChart3, Download, Flame, Thermometer, Wind } from 'lucide-react'
import { api, downloadProtectedFile } from '@/lib/api'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { Button, Card, EmptyState, Input, Skeleton } from '@/components/ui/primitives'
import type { AnalyticsStats } from '@/types'

const PIE_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#6366f1']

export function AnalyticsPage() {
  const { activeDeviceId, pushToast } = useLiveTelemetry()
  const [days, setDays] = useState(7)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [stats, setStats] = useState<AnalyticsStats | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchAnalytics = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.getAnalytics({
        deviceId: activeDeviceId,
        days,
        start: start ? new Date(start).toISOString() : undefined,
        end: end ? new Date(end).toISOString() : undefined,
      })
      setStats(data)
    } catch (err) {
      pushToast({
        title: 'Analytics Load Failed',
        message: err instanceof Error ? err.message : 'Unable to fetch analytics.',
        severity: 'WARNING',
      })
    } finally {
      setLoading(false)
    }
  }, [activeDeviceId, days, start, end, pushToast])

  useEffect(() => {
    void fetchAnalytics()
  }, [fetchAnalytics])

  const handleExportCsv = async () => {
    try {
      const qs = new URLSearchParams({ device_id: activeDeviceId })
      if (start) qs.set('start', new Date(start).toISOString())
      if (end) qs.set('end', new Date(end).toISOString())
      await downloadProtectedFile(`/api/reports/export/csv?${qs.toString()}`, 'safeguard_telemetry.csv')
    } catch (err) {
      pushToast({
        title: 'Export Failed',
        message: err instanceof Error ? err.message : 'CSV export failed.',
        severity: 'WARNING',
      })
    }
  }

  const hazardFreqData = stats
    ? Object.entries(stats.hazard_distribution).map(([name, count]) => ({
        name: name.replace(/_/g, ' '),
        count,
      }))
    : []

  const alertDistData = stats
    ? Object.entries(stats.alert_severity_distribution).map(([name, value]) => ({
        name,
        value,
      }))
    : []

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Historical Analytics</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            PostgreSQL-backed environmental trends, hazard frequencies, and statistical summaries
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[1, 7, 30].map((d) => (
            <Button
              key={d}
              size="sm"
              variant={days === d && !start ? 'primary' : 'outline'}
              onClick={() => {
                setStart('')
                setEnd('')
                setDays(d)
              }}
            >
              {d === 1 ? '24 Hours' : `${d} Days`}
            </Button>
          ))}
          <Button size="sm" variant="secondary" onClick={() => void handleExportCsv()}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Custom Date Filter Bar */}
      <Card className="p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs text-slate-500 mb-1">From Date</label>
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">To Date</label>
          <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <Button size="md" onClick={() => void fetchAnalytics()}>
          Apply Filter
        </Button>
      </Card>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : !stats || stats.total_readings === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="No Historical Telemetry Yet"
          description="Once your ESP32-S3 or MQTT simulator publishes readings into PostgreSQL, daily trends, min/max/avg aggregations, and alert distributions will populate here."
        />
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Gas / Smoke (ADC)</span>
                <Wind className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="mt-2 font-display text-2xl font-bold font-mono">
                {stats.gas_avg ?? '—'} <span className="text-xs font-normal text-slate-500">avg</span>
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500">
                Min: {stats.gas_min ?? '—'} · Max: {stats.gas_max ?? '—'}
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Temperature (°C)</span>
                <Thermometer className="h-4 w-4 text-orange-500" />
              </div>
              <div className="mt-2 font-display text-2xl font-bold font-mono">
                {stats.temp_avg ?? '—'}°C <span className="text-xs font-normal text-slate-500">avg</span>
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500">
                Min: {stats.temp_min ?? '—'}°C · Max: {stats.temp_max ?? '—'}°C
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Humidity (% RH)</span>
                <BarChart3 className="h-4 w-4 text-sky-500" />
              </div>
              <div className="mt-2 font-display text-2xl font-bold font-mono">
                {stats.humidity_avg ?? '—'}% <span className="text-xs font-normal text-slate-500">avg</span>
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500">
                Min: {stats.humidity_min ?? '—'}% · Max: {stats.humidity_max ?? '—'}%
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Total Samples / Flames</span>
                <Flame className="h-4 w-4 text-red-500" />
              </div>
              <div className="mt-2 font-display text-2xl font-bold font-mono">
                {stats.total_readings.toLocaleString()}
              </div>
              <div className="mt-1 text-xs font-mono text-red-500">
                Flame detections: {stats.flame_events_count}
              </div>
            </Card>
          </div>

          {/* Trend Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-base font-semibold mb-1">Daily Gas / Smoke Trend</h2>
              <p className="text-xs text-slate-500 mb-4">Average vs Peak ADC per day</p>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.daily_breakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="avg_gas" name="Avg ADC" stroke="#10b981" strokeWidth={2} />
                    <Line type="monotone" dataKey="max_gas" name="Peak ADC" stroke="#f59e0b" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-base font-semibold mb-1">Daily Temperature & Humidity</h2>
              <p className="text-xs text-slate-500 mb-4">Daily thermal and humidity averages</p>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.daily_breakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="avg_temp" name="Avg Temp (°C)" stroke="#f97316" strokeWidth={2} />
                    <Line type="monotone" dataKey="max_temp" name="Peak Temp (°C)" stroke="#ef4444" strokeWidth={2} />
                    <Line type="monotone" dataKey="avg_humidity" name="Avg Humidity (%)" stroke="#38bdf8" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-base font-semibold mb-1">Hazard State Frequency</h2>
              <p className="text-xs text-slate-500 mb-4">Telemetry sample distribution by state</p>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hazardFreqData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="#94a3b8" />
                    <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <Tooltip />
                    <Bar dataKey="count" name="Samples" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="font-display text-base font-semibold mb-1">Alert Severity Distribution</h2>
              <p className="text-xs text-slate-500 mb-4">Recorded alert events by severity</p>
              {alertDistData.length === 0 ? (
                <div className="h-72 flex items-center justify-center text-sm text-slate-500">
                  No alerts triggered in this date window.
                </div>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={alertDistData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={95}
                        paddingAngle={4}
                        label
                      >
                        {alertDistData.map((_, i) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
