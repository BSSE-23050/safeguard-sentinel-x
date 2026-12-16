import { useCallback, useEffect, useState } from 'react'
import { Download, FileSpreadsheet, FileText, ShieldCheck } from 'lucide-react'
import { api, downloadProtectedFile } from '@/lib/api'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { Button, Card, Skeleton } from '@/components/ui/primitives'
import { formatTimestamp } from '@/lib/utils'
import type { ReportSummary } from '@/types'

export function ReportsPage() {
  const { activeDeviceId, pushToast } = useLiveTelemetry()
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily')
  const [summary, setSummary] = useState<ReportSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [downloading, setDownloading] = useState<string | null>(null)

  const loadSummary = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.getReportSummary(period, activeDeviceId)
      setSummary(data)
    } catch (err) {
      pushToast({
        title: 'Report Load Failed',
        message: err instanceof Error ? err.message : 'Unable to generate summary.',
        severity: 'WARNING',
      })
    } finally {
      setLoading(false)
    }
  }, [period, activeDeviceId, pushToast])

  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  const triggerDownload = async (kind: 'pdf' | 'csv' | 'alerts') => {
    setDownloading(kind)
    try {
      if (kind === 'pdf') {
        await downloadProtectedFile(
          `/api/reports/export/pdf?period=${period}&device_id=${encodeURIComponent(activeDeviceId)}`,
          `safeguard_${activeDeviceId}_${period}_report.pdf`
        )
      } else if (kind === 'csv') {
        await downloadProtectedFile(
          `/api/reports/export/csv?device_id=${encodeURIComponent(activeDeviceId)}`,
          `safeguard_${activeDeviceId}_telemetry.csv`
        )
      } else {
        await downloadProtectedFile(
          `/api/reports/export/alerts-csv?device_id=${encodeURIComponent(activeDeviceId)}`,
          `safeguard_${activeDeviceId}_alerts.csv`
        )
      }
      pushToast({
        title: 'Export Complete',
        message: 'Your safety report has been downloaded.',
        severity: 'INFO',
      })
    } catch (err) {
      pushToast({
        title: 'Export Error',
        message: err instanceof Error ? err.message : 'Download failed.',
        severity: 'WARNING',
      })
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Safety Reports & Exports</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Generate daily, weekly, and monthly environmental audit summaries in PDF and CSV
          </p>
        </div>

        <div className="flex gap-2">
          {(['daily', 'weekly', 'monthly'] as const).map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? 'primary' : 'outline'}
              onClick={() => setPeriod(p)}
              className="capitalize"
            >
              {p}
            </Button>
          ))}
        </div>
      </div>

      {/* Download Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-semibold text-sm">Executive PDF Report</h3>
            <p className="text-xs text-slate-500 mt-0.5">Formatted {period} telemetry & alerts</p>
          </div>
          <Button
            size="sm"
            disabled={downloading === 'pdf'}
            onClick={() => void triggerDownload('pdf')}
          >
            <FileText className="h-4 w-4" /> {downloading === 'pdf' ? 'Building...' : 'PDF'}
          </Button>
        </Card>

        <Card className="p-5 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-semibold text-sm">Sensor Readings CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">Raw PostgreSQL telemetry log</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={downloading === 'csv'}
            onClick={() => void triggerDownload('csv')}
          >
            <FileSpreadsheet className="h-4 w-4" /> CSV
          </Button>
        </Card>

        <Card className="p-5 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-semibold text-sm">Alert History CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">All hazards & acknowledgements</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={downloading === 'alerts'}
            onClick={() => void triggerDownload('alerts')}
          >
            <Download className="h-4 w-4" /> Alerts CSV
          </Button>
        </Card>
      </div>

      {/* System Activity Summary */}
      <Card className="p-6">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-500" />
            <div>
              <h2 className="font-display text-lg font-semibold capitalize">
                {period} System Activity Summary
              </h2>
              {summary && (
                <p className="text-xs font-mono text-slate-500">
                  {formatTimestamp(summary.start_time)} → {formatTimestamp(summary.end_time)}
                </p>
              )}
            </div>
          </div>
        </div>

        {loading || !summary ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Total Telemetry Samples</div>
              <div className="mt-1 font-display text-2xl font-bold font-mono">
                {summary.total_readings.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Safe Condition Rate</div>
              <div className="mt-1 font-display text-2xl font-bold font-mono text-emerald-500">
                {summary.uptime_health_pct}%
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Alerts Triggered</div>
              <div className="mt-1 font-display text-2xl font-bold font-mono">
                {summary.total_alerts}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {summary.critical_alerts} critical · {summary.warning_alerts} warning
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Flame Triggers</div>
              <div className="mt-1 font-display text-2xl font-bold font-mono text-red-500">
                {summary.flame_detections}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Gas ADC (Avg / Max)</div>
              <div className="mt-1 font-mono text-base font-semibold">
                {summary.avg_gas_raw ?? '—'} / {summary.max_gas_raw ?? '—'}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Temp (Min / Avg / Max)</div>
              <div className="mt-1 font-mono text-base font-semibold">
                {summary.min_temperature ?? '—'} / {summary.avg_temperature ?? '—'} /{' '}
                {summary.max_temperature ?? '—'} °C
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Average Humidity</div>
              <div className="mt-1 font-mono text-base font-semibold">
                {summary.avg_humidity ?? '—'} %
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 p-4">
              <div className="text-xs text-slate-500">Alert Resolution</div>
              <div className="mt-1 font-mono text-base font-semibold">
                {summary.resolved_alerts} resolved / {summary.acknowledged_alerts} acked
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
