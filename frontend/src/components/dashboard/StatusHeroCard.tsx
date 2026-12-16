import { motion } from 'framer-motion'
import {
  AlertTriangle,
  Flame,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  Wrench,
} from 'lucide-react'
import { cn, formatRelativeTime } from '@/lib/utils'
import type { DeviceStatus, SensorReading } from '@/types'

interface StatusHeroCardProps {
  deviceStatus: DeviceStatus | null
  latestReading: SensorReading | null
}

type BannerState = {
  title: string
  subtitle: string
  tone: 'safe' | 'warning' | 'critical' | 'offline' | 'error'
  icon: typeof ShieldCheck
}

export function StatusHeroCard({ deviceStatus, latestReading }: StatusHeroCardProps) {
  const isOnline = Boolean(deviceStatus?.is_online)
  const rawHazard = !isOnline
    ? 'DEVICE_OFFLINE'
    : latestReading?.hazard_status || deviceStatus?.hazard_status || 'SAFE'

  const getState = (): BannerState => {
    switch (rawHazard) {
      case 'CRITICAL_FLAME_DETECTED':
        return {
          title: 'CRITICAL HAZARD',
          subtitle:
            'Infrared flame signature detected! Local alarm & red indicator active. Inspect area immediately.',
          tone: 'critical',
          icon: Flame,
        }
      case 'GAS_SMOKE_WARNING':
        return {
          title: 'WARNING DETECTED',
          subtitle:
            'Combustible gas / smoke level exceeded configured threshold. Red LED and buzzer engaged.',
          tone: 'warning',
          icon: AlertTriangle,
        }
      case 'HIGH_TEMPERATURE_WARNING':
        return {
          title: 'WARNING DETECTED',
          subtitle:
            'Ambient temperature exceeded configured thermal safety limit. Red LED and buzzer engaged.',
          tone: 'warning',
          icon: AlertTriangle,
        }
      case 'SENSOR_ERROR':
        return {
          title: 'SENSOR ERROR',
          subtitle:
            deviceStatus?.sensor_fault_detail ||
            'One or more physical sensors returned invalid or out-of-range readings.',
          tone: 'error',
          icon: Wrench,
        }
      case 'DEVICE_OFFLINE':
        return {
          title: 'DEVICE OFFLINE',
          subtitle:
            'No live heartbeat or telemetry received from ESP32-S3. Connect physical hardware or run the MQTT simulator to stream data.',
          tone: 'offline',
          icon: WifiOff,
        }
      default:
        return {
          title: 'SYSTEM SAFE',
          subtitle:
            'All monitored environmental parameters are within safe thresholds. Green status LED active.',
          tone: 'safe',
          icon: ShieldCheck,
        }
    }
  }

  const state = getState()
  const Icon = state.icon

  const toneClasses: Record<BannerState['tone'], string> = {
    safe: 'border-emerald-500/30 bg-gradient-to-br from-emerald-500/12 via-white to-teal-500/5 dark:from-emerald-950/50 dark:via-[#0D1424] dark:to-teal-950/30',
    warning:
      'border-amber-500/45 bg-gradient-to-br from-amber-500/15 via-white to-orange-500/5 dark:from-amber-950/50 dark:via-[#0D1424] dark:to-orange-950/30',
    critical:
      'border-red-500/60 bg-gradient-to-br from-red-500/20 via-white to-rose-500/10 dark:from-red-950/70 dark:via-[#160B12] dark:to-rose-950/40 shadow-lg shadow-red-500/10',
    error:
      'border-orange-500/45 bg-gradient-to-br from-orange-500/12 via-white to-slate-50 dark:from-orange-950/40 dark:via-[#0D1424] dark:to-slate-900',
    offline:
      'border-slate-300 dark:border-slate-700/80 bg-gradient-to-br from-slate-100 via-white to-slate-50 dark:from-slate-900/80 dark:via-[#0D1424] dark:to-slate-950',
  }

  const orbClasses: Record<BannerState['tone'], string> = {
    safe: 'bg-emerald-500/20 text-emerald-500 ring-emerald-500/30',
    warning: 'bg-amber-500/20 text-amber-500 ring-amber-500/40',
    critical: 'bg-red-500/25 text-red-500 ring-red-500/50',
    error: 'bg-orange-500/20 text-orange-500 ring-orange-500/40',
    offline: 'bg-slate-500/15 text-slate-400 ring-slate-500/25',
  }

  return (
    <motion.div
      layout
      className={cn(
        'relative overflow-hidden rounded-3xl border p-6 sm:p-7 transition-all',
        toneClasses[state.tone]
      )}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-start sm:items-center gap-5">
          <div className="relative shrink-0">
            {(state.tone === 'safe' || state.tone === 'critical' || state.tone === 'warning') && (
              <span
                className={cn(
                  'absolute inset-0 rounded-2xl animate-ping opacity-30',
                  state.tone === 'safe'
                    ? 'bg-emerald-500'
                    : state.tone === 'critical'
                      ? 'bg-red-500'
                      : 'bg-amber-500'
                )}
              />
            )}
            <div
              className={cn(
                'relative h-16 w-16 rounded-2xl flex items-center justify-center ring-1',
                orbClasses[state.tone]
              )}
            >
              <Icon className="h-8 w-8" />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Environmental Safety State
              </span>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                Code: {rawHazard}
              </span>
            </div>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight">
              {state.title}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {state.subtitle}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-1 gap-3 shrink-0 rounded-2xl border border-slate-200/70 dark:border-slate-800/80 bg-white/70 dark:bg-slate-950/50 p-4 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Last Telemetry</div>
            <div className="font-mono font-semibold mt-0.5">
              {formatRelativeTime(deviceStatus?.last_sensor_update_at || latestReading?.recorded_at)}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Hardware Alarm</div>
            <div className="font-mono font-semibold mt-0.5 flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-slate-400" />
              {state.tone === 'safe'
                ? 'Green LED ON'
                : state.tone === 'offline'
                  ? 'Unknown (Offline)'
                  : 'Red LED + Alarm'}
            </div>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <div className="text-slate-500 dark:text-slate-400">Wi-Fi RSSI</div>
            <div className="font-mono font-semibold mt-0.5">
              {deviceStatus?.wifi_rssi !== null && deviceStatus?.wifi_rssi !== undefined
                ? `${deviceStatus.wifi_rssi} dBm`
                : '—'}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
