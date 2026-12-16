import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Eye,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { Badge, Button, Card, EmptyState, Input } from '@/components/ui/primitives'
import { formatTimestamp } from '@/lib/utils'
import type { AlertEvent } from '@/types'

export function AlertsPage() {
  const { activeDeviceId, recentAlerts, pushToast } = useLiveTelemetry()
  const [alerts, setAlerts] = useState<AlertEvent[]>([])
  const [severity, setSeverity] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [selectedAlert, setSelectedAlert] = useState<AlertEvent | null>(null)
  const [resolveNote, setResolveNote] = useState('')

  const loadAlerts = useCallback(async () => {
    setLoading(true)
    try {
      const data = await api.getAlerts({
        deviceId: activeDeviceId,
        severity: severity === 'ALL' ? undefined : severity,
        status: statusFilter === 'all' ? undefined : statusFilter,
        search: search.trim() || undefined,
        start: startDate ? new Date(startDate).toISOString() : undefined,
        end: endDate ? new Date(`${endDate}T23:59:59`).toISOString() : undefined,
        limit: 200,
      })
      setAlerts(data)
    } finally {
      setLoading(false)
    }
  }, [activeDeviceId, severity, statusFilter, search, startDate, endDate])

  useEffect(() => {
    void loadAlerts()
  }, [loadAlerts])

  // Refresh list smoothly when a live WebSocket alert arrives
  useEffect(() => {
    if (recentAlerts.length > 0 && !search && severity === 'ALL' && statusFilter === 'all') {
      setAlerts((prev) => {
        const latest = recentAlerts[0]
        if (prev.some((a) => a.id === latest.id)) {
          return prev.map((a) => (a.id === latest.id ? latest : a))
        }
        return [latest, ...prev]
      })
    }
  }, [recentAlerts, search, severity, statusFilter])

  const handleAcknowledge = async (id: number) => {
    try {
      const updated = await api.acknowledgeAlert(id)
      setAlerts((prev) => prev.map((a) => (a.id === id ? updated : a)))
      if (selectedAlert?.id === id) setSelectedAlert(updated)
      pushToast({
        title: 'Alert Acknowledged',
        message: `Incident #${id} marked acknowledged.`,
        severity: 'INFO',
      })
    } catch (err) {
      pushToast({
        title: 'Action Failed',
        message: err instanceof Error ? err.message : 'Unable to acknowledge alert.',
        severity: 'WARNING',
      })
    }
  }

  const handleResolve = async (id: number, note?: string) => {
    try {
      const updated = await api.resolveAlert(id, note)
      setAlerts((prev) => prev.map((a) => (a.id === id ? updated : a)))
      setSelectedAlert(null)
      setResolveNote('')
      pushToast({
        title: 'Alert Resolved',
        message: `Incident #${id} marked resolved.`,
        severity: 'INFO',
      })
    } catch (err) {
      pushToast({
        title: 'Action Failed',
        message: err instanceof Error ? err.message : 'Unable to resolve alert.',
        severity: 'WARNING',
      })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Alerts & Event Centre</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Acknowledge, investigate, and resolve critical hazards and system warnings
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAlerts()}>
          Refresh List
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
          <Input
            placeholder="Search type, description, device..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>

        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
        >
          <option value="ALL">All Severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="WARNING">Warning</option>
          <option value="INFO">Informational</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active (Unresolved)</option>
          <option value="unacknowledged">Unacknowledged</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved</option>
        </select>

        <div className="flex gap-2">
          <Input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="Start date"
          />
          <Input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="End date"
          />
        </div>
      </Card>

      {loading ? (
        <Card className="p-10 text-center text-sm text-slate-500">Loading alert history...</Card>
      ) : alerts.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title="No Matching Alert Events"
          description="Adjust your severity/date filters or wait for real-time hazard notifications."
        />
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const isCritActive = alert.severity === 'CRITICAL' && !alert.resolved
            return (
              <Card
                key={alert.id}
                className={`p-4 sm:p-5 transition-all ${
                  isCritActive
                    ? 'border-red-500/60 bg-red-500/[0.04] shadow-md shadow-red-500/10'
                    : ''
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        alert.severity === 'CRITICAL'
                          ? 'bg-red-500/15 text-red-500'
                          : alert.severity === 'WARNING'
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-sky-500/15 text-sky-500'
                      }`}
                    >
                      {alert.severity === 'CRITICAL' ? (
                        <ShieldAlert className="h-5 w-5" />
                      ) : (
                        <AlertTriangle className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-semibold text-base">
                          {alert.alert_type.replace(/_/g, ' ')}
                        </span>
                        <Badge
                          variant={
                            alert.severity === 'CRITICAL'
                              ? 'critical'
                              : alert.severity === 'WARNING'
                                ? 'warning'
                                : 'default'
                          }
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
                        <Badge variant={alert.data_source === 'simulator' ? 'sim' : 'hardware'}>
                          {alert.data_source.toUpperCase()}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        {alert.description}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-4 text-xs font-mono text-slate-500">
                        <span>Time: {formatTimestamp(alert.created_at)}</span>
                        <span>Value: {alert.triggered_value || '—'}</span>
                        <span>Threshold: {alert.threshold_value || '—'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedAlert(alert)}
                    >
                      <Eye className="h-3.5 w-3.5" /> Details
                    </Button>
                    {!alert.acknowledged && !alert.resolved && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleAcknowledge(alert.id)}
                      >
                        <Check className="h-3.5 w-3.5" /> Acknowledge
                      </Button>
                    )}
                    {!alert.resolved && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setSelectedAlert(alert)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {/* Event Details & Resolution Modal */}
      {selectedAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <Card className="w-full max-w-lg p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="font-display text-lg font-bold">
                  {selectedAlert.alert_type.replace(/_/g, ' ')}
                </h2>
                <div className="text-xs font-mono text-slate-500">UID: {selectedAlert.alert_uid}</div>
              </div>
              <button
                onClick={() => setSelectedAlert(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <p className="text-slate-600 dark:text-slate-300">{selectedAlert.description}</p>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 dark:bg-slate-900 p-3.5 font-mono text-xs">
                <div>
                  <span className="text-slate-500 block">Severity</span>
                  <strong>{selectedAlert.severity}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Device</span>
                  <strong>{selectedAlert.device_id}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Triggered Value</span>
                  <strong>{selectedAlert.triggered_value || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Threshold</span>
                  <strong>{selectedAlert.threshold_value || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Created At</span>
                  <strong>{formatTimestamp(selectedAlert.created_at)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Status</span>
                  <strong>
                    {selectedAlert.resolved
                      ? 'Resolved'
                      : selectedAlert.acknowledged
                        ? 'Acknowledged'
                        : 'Active'}
                  </strong>
                </div>
              </div>

              {selectedAlert.resolved ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Resolved at {formatTimestamp(selectedAlert.resolved_at)}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-300">
                    Note: {selectedAlert.resolution_note || '—'}
                  </div>
                </div>
              ) : (
                <div className="pt-2 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">
                      Resolution Note
                    </label>
                    <Input
                      placeholder="e.g., Area ventilated, false trigger cleared..."
                      value={resolveNote}
                      onChange={(e) => setResolveNote(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    {!selectedAlert.acknowledged && (
                      <Button
                        variant="secondary"
                        onClick={() => void handleAcknowledge(selectedAlert.id)}
                      >
                        Acknowledge Only
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      onClick={() => void handleResolve(selectedAlert.id, resolveNote)}
                    >
                      Mark Resolved
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
