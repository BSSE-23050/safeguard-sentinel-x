import React, { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Radio,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useTheme } from '@/contexts/ThemeContext'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { Badge } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/monitoring', label: 'Live Monitoring', icon: Activity },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/alerts', label: 'Alerts & Events', icon: Bell },
  { to: '/devices', label: 'Devices', icon: Cpu },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function AppShell() {
  const { user, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const {
    wsConnected,
    devices,
    activeDeviceId,
    deviceStatus,
    alertCounts,
    toasts,
    dismissToast,
  } = useLiveTelemetry()

  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [clock, setClock] = useState(() => new Date())
  const location = useLocation()

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  const activeDevice = devices.find((d) => d.device_id === activeDeviceId)
  const isOnline = Boolean(deviceStatus?.is_online)
  const dataSource = !isOnline
    ? 'offline'
    : deviceStatus?.data_source === 'simulator'
      ? 'simulator'
      : 'hardware'

  const renderDataSourcePill = () => {
    if (dataSource === 'hardware') {
      return (
        <Badge variant="hardware" className="py-1 px-3">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
          LIVE HARDWARE DATA
        </Badge>
      )
    }
    if (dataSource === 'simulator') {
      return (
        <Badge variant="sim" className="py-1 px-3">
          <Radio className="h-3.5 w-3.5 animate-pulse" />
          SIMULATED DATA
        </Badge>
      )
    }
    return (
      <Badge variant="offline" className="py-1 px-3">
        <WifiOff className="h-3.5 w-3.5" />
        DEVICE OFFLINE
      </Badge>
    )
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100 industrial-grid-bg">
      {/* Desktop Collapsible Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 80 : 260 }}
        transition={{ duration: 0.22, ease: 'easeInOut' }}
        className="hidden lg:flex flex-col shrink-0 border-r border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#0A101E]/95 glass-surface sticky top-0 h-screen z-30"
      >
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            {!collapsed && (
              <div className="truncate">
                <div className="font-display text-sm font-bold tracking-wider text-slate-900 dark:text-white">
                  SAFEGUARD
                </div>
                <div className="font-mono text-[10px] tracking-[0.2em] text-emerald-600 dark:text-emerald-400">
                  SENTINEL-X
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                    isActive
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  )
                }
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </div>
                {!collapsed && item.to === '/alerts' && alertCounts.active > 0 && (
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold',
                      alertCounts.critical_active > 0
                        ? 'bg-red-500 text-white'
                        : 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                    )}
                  >
                    {alertCounts.active}
                  </span>
                )}
              </NavLink>
            )
          })}
        </nav>

        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800/80">
          {!collapsed && (
            <div className="mb-2 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 px-3 py-2 text-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Live Stream</span>
                <span
                  className={cn(
                    'font-mono font-semibold',
                    wsConnected ? 'text-emerald-500' : 'text-amber-500'
                  )}
                >
                  {wsConnected ? 'WS CONNECTED' : 'RECONNECTING'}
                </span>
              </div>
            </div>
          )}
          <button
            onClick={() => void logout()}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </motion.aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="relative w-72 max-w-[85vw] bg-white dark:bg-[#0A101E] border-r border-slate-200 dark:border-slate-800 flex flex-col h-full z-10"
            >
              <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
                    <ShieldCheck className="h-5 w-5 text-white" />
                  </div>
                  <div>
                    <div className="font-display text-sm font-bold">SAFEGUARD</div>
                    <div className="font-mono text-[10px] text-emerald-500">SENTINEL-X</div>
                  </div>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium',
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        )
                      }
                    >
                      <div className="flex items-center gap-3">
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </div>
                      {item.to === '/alerts' && alertCounts.active > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-xs bg-red-500 text-white">
                          {alertCounts.active}
                        </span>
                      )}
                    </NavLink>
                  )
                })}
              </nav>
              <div className="p-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => void logout()}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-red-500 hover:bg-red-500/10"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Header */}
        <header className="h-16 sticky top-0 z-20 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#0A101E]/85 glass-surface px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display font-semibold text-sm sm:text-base truncate">
                  {activeDevice?.name || 'Sentinel-X Primary Unit'}
                </span>
                <span className="hidden sm:inline-flex font-mono text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  {activeDeviceId}
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono hidden sm:block">
                {clock.toLocaleDateString(undefined, {
                  weekday: 'short',
                  year: 'numeric',
                  month: 'short',
                  day: '2-digit',
                })}{' '}
                · {clock.toLocaleTimeString()}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden md:block">{renderDataSourcePill()}</div>

            <div
              className={cn(
                'hidden sm:flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border',
                isOnline
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-slate-500'
              )}
              title={isOnline ? 'ESP32 / MQTT Connected' : 'Device Disconnected'}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden xl:inline">{isOnline ? 'MQTT Online' : 'Offline'}</span>
            </div>

            <button
              onClick={toggleTheme}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
              <div className="h-8 w-8 rounded-full bg-gradient-to-br from-slate-700 to-slate-900 dark:from-emerald-600 dark:to-teal-700 text-white flex items-center justify-center text-xs font-bold uppercase">
                {user?.username?.slice(0, 2) || 'OP'}
              </div>
              <div className="hidden md:block text-left leading-tight">
                <div className="text-xs font-semibold">{user?.full_name || user?.username}</div>
                <div className="text-[11px] text-slate-500 capitalize">{user?.role}</div>
              </div>
            </div>
          </div>
        </header>

        {/* Mobile Data Source Banner */}
        <div className="md:hidden px-4 pt-3 flex items-center justify-between">
          {renderDataSourcePill()}
          <span className="text-xs font-mono text-slate-500">{clock.toLocaleTimeString()}</span>
        </div>

        {/* Main View */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Real-time Notification Toasts */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 w-80 sm:w-96 pointer-events-none">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.95 }}
              className={cn(
                'pointer-events-auto rounded-2xl border p-4 shadow-xl backdrop-blur-md',
                toast.severity === 'CRITICAL'
                  ? 'bg-red-950/95 border-red-500/60 text-red-50'
                  : toast.severity === 'WARNING'
                    ? 'bg-amber-950/95 border-amber-500/50 text-amber-50'
                    : 'bg-slate-900/95 border-slate-700 text-slate-100'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-sm font-semibold">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{toast.title}</span>
                </div>
                <button
                  onClick={() => dismissToast(toast.id)}
                  className="opacity-70 hover:opacity-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-xs opacity-90 leading-relaxed">{toast.message}</p>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}
