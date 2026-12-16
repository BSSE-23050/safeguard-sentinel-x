import React from 'react'
import { ResponsiveContainer, AreaChart, Area } from 'recharts'
import { Badge, Card } from '@/components/ui/primitives'
import { cn, formatRelativeTime } from '@/lib/utils'

interface SensorCardProps {
  title: string
  subtitle: string
  value: string
  unit?: string
  statusLabel: string
  statusVariant: 'safe' | 'warning' | 'critical' | 'offline'
  lastUpdated: string | null | undefined
  icon: React.ReactNode
  sparkData: Array<{ idx: number; val: number }>
  sparkColor: string
  footerNote?: string
  progressPct?: number
}

export function SensorCard({
  title,
  subtitle,
  value,
  unit,
  statusLabel,
  statusVariant,
  lastUpdated,
  icon,
  sparkData,
  sparkColor,
  footerNote,
  progressPct,
}: SensorCardProps) {
  const borderAccent =
    statusVariant === 'critical'
      ? 'border-red-500/60 shadow-md shadow-red-500/10'
      : statusVariant === 'warning'
        ? 'border-amber-500/50'
        : ''

  return (
    <Card className={cn('p-5 flex flex-col justify-between gap-4 relative overflow-hidden', borderAccent)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              'h-10 w-10 rounded-xl flex items-center justify-center',
              statusVariant === 'critical'
                ? 'bg-red-500/15 text-red-500'
                : statusVariant === 'warning'
                  ? 'bg-amber-500/15 text-amber-500'
                  : statusVariant === 'offline'
                    ? 'bg-slate-500/15 text-slate-400'
                    : 'bg-emerald-500/12 text-emerald-500'
            )}
          >
            {icon}
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold">{title}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
        </div>
        <Badge variant={statusVariant}>{statusLabel}</Badge>
      </div>

      <div>
        <div className="flex items-baseline gap-2">
          <span className="font-display text-3xl font-bold tracking-tight font-mono">
            {value}
          </span>
          {unit && (
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              {unit}
            </span>
          )}
        </div>
        {progressPct !== undefined && (
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-300',
                statusVariant === 'critical'
                  ? 'bg-red-500'
                  : statusVariant === 'warning'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              )}
              style={{ width: `${Math.min(100, Math.max(2, progressPct))}%` }}
            />
          </div>
        )}
      </div>

      <div className="h-14 w-full">
        {sparkData.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sparkData}>
              <defs>
                <linearGradient id={`grad-${title.replace(/\W/g, '')}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={sparkColor} stopOpacity={0.35} />
                  <stop offset="95%" stopColor={sparkColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="val"
                stroke={sparkColor}
                strokeWidth={2}
                fill={`url(#grad-${title.replace(/\W/g, '')})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full flex items-center text-xs text-slate-400 font-mono">
            Awaiting telemetry stream...
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-3">
        <span>{footerNote || 'Real-time MQTT'}</span>
        <span className="font-mono">Updated {formatRelativeTime(lastUpdated)}</span>
      </div>
    </Card>
  )
}
