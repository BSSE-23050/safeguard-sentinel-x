import React, { useEffect, useState } from 'react'
import { Bell, Lock, Radio, Save, Sliders, User as UserIcon } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { useTheme } from '@/contexts/ThemeContext'
import { useLiveTelemetry } from '@/contexts/LiveTelemetryContext'
import { Badge, Button, Card, Input, Switch } from '@/components/ui/primitives'
import { formatTimestamp } from '@/lib/utils'
import type { MqttDiagnostics } from '@/types'

export function SettingsPage() {
  const { user, setUser } = useAuth()
  const { theme, setTheme } = useTheme()
  const { activeDeviceId, settings, notifPrefs, refreshAll, pushToast } = useLiveTelemetry()

  const [gasThresh, setGasThresh] = useState(1800)
  const [gasHyst, setGasHyst] = useState(150)
  const [tempThresh, setTempThresh] = useState(45)
  const [tempHyst, setTempHyst] = useState(3)
  const [intervalMs, setIntervalMs] = useState(2000)
  const [buzzerEnabled, setBuzzerEnabled] = useState(true)
  const [offlineSec, setOfflineSec] = useState(30)
  const [dhtModel, setDhtModel] = useState<'DHT11' | 'DHT22'>('DHT22')
  const [cleanAirRaw, setCleanAirRaw] = useState('')
  const [savingThresholds, setSavingThresholds] = useState(false)

  const [prefs, setPrefs] = useState({
    in_app_alerts: true,
    audible_dashboard_alarm: true,
    notify_on_warning: true,
    notify_on_critical: true,
    notify_on_offline: true,
    notify_on_recovery: false,
  })

  const [fullName, setFullName] = useState(user?.full_name || '')
  const [email, setEmail] = useState(user?.email || '')
  const [currPass, setCurrPass] = useState('')
  const [newPass, setNewPass] = useState('')
  const [mqttDiag, setMqttDiag] = useState<MqttDiagnostics | null>(null)

  useEffect(() => {
    if (settings) {
      setGasThresh(settings.gas_threshold)
      setGasHyst(settings.gas_hysteresis)
      setTempThresh(settings.temp_threshold)
      setTempHyst(settings.temp_hysteresis)
      setIntervalMs(settings.sample_interval_ms)
      setBuzzerEnabled(settings.buzzer_enabled)
      setOfflineSec(settings.offline_timeout_sec)
      setDhtModel(settings.dht_model)
      setCleanAirRaw(settings.mq2_clean_air_raw ? String(settings.mq2_clean_air_raw) : '')
    }
  }, [settings])

  useEffect(() => {
    if (notifPrefs) {
      setPrefs({
        in_app_alerts: notifPrefs.in_app_alerts,
        audible_dashboard_alarm: notifPrefs.audible_dashboard_alarm,
        notify_on_warning: notifPrefs.notify_on_warning,
        notify_on_critical: notifPrefs.notify_on_critical,
        notify_on_offline: notifPrefs.notify_on_offline,
        notify_on_recovery: notifPrefs.notify_on_recovery,
      })
    }
  }, [notifPrefs])

  useEffect(() => {
    void api.getMqttDiagnostics().then(setMqttDiag).catch(() => {})
  }, [])

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingThresholds(true)
    try {
      const res = await api.updateSettings(activeDeviceId, {
        gas_threshold: Number(gasThresh),
        gas_hysteresis: Number(gasHyst),
        temp_threshold: Number(tempThresh),
        temp_hysteresis: Number(tempHyst),
        sample_interval_ms: Number(intervalMs),
        buzzer_enabled: buzzerEnabled,
        offline_timeout_sec: Number(offlineSec),
        dht_model: dhtModel,
        mq2_clean_air_raw: cleanAirRaw ? Number(cleanAirRaw) : null,
      })
      await refreshAll()
      pushToast({
        title: 'Thresholds Saved',
        message: res.mqtt_published
          ? 'Saved to PostgreSQL and synced to ESP32-S3 via MQTT.'
          : 'Saved to PostgreSQL (MQTT broker offline; will sync when connected).',
        severity: res.mqtt_published ? 'INFO' : 'WARNING',
      })
    } catch (err) {
      pushToast({
        title: 'Validation Error',
        message: err instanceof Error ? err.message : 'Unable to save thresholds.',
        severity: 'WARNING',
      })
    } finally {
      setSavingThresholds(false)
    }
  }

  const handleSaveNotif = async (next: typeof prefs) => {
    setPrefs(next)
    try {
      await api.updateNotificationPrefs(next)
      await refreshAll()
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save preferences.',
        severity: 'WARNING',
      })
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const updated = await api.updateProfile({
        full_name: fullName,
        email,
        theme_preference: theme,
      })
      setUser(updated)
      pushToast({
        title: 'Profile Updated',
        message: 'Account profile & theme preference saved.',
        severity: 'INFO',
      })
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        message: err instanceof Error ? err.message : 'Unable to update profile.',
        severity: 'WARNING',
      })
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPass.length < 8) {
      pushToast({
        title: 'Weak Password',
        message: 'New password must be at least 8 characters.',
        severity: 'WARNING',
      })
      return
    }
    try {
      await api.changePassword(currPass, newPass)
      setCurrPass('')
      setNewPass('')
      pushToast({
        title: 'Password Updated',
        message: 'Your password has been changed securely.',
        severity: 'INFO',
      })
    } catch (err) {
      pushToast({
        title: 'Password Error',
        message: err instanceof Error ? err.message : 'Failed to change password.',
        severity: 'WARNING',
      })
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">System Settings</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure hazard thresholds synced via MQTT, notifications, theme, and operator security
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Hardware & Threshold Config */}
        <Card className="xl:col-span-2 p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2.5">
              <Sliders className="h-5 w-5 text-emerald-500" />
              <div>
                <h2 className="font-display text-base font-semibold">
                  Safety Thresholds & ESP32-S3 Sync
                </h2>
                <p className="text-xs text-slate-500">
                  Changes persist in PostgreSQL and publish to{' '}
                  <code className="font-mono">safeguard/{activeDeviceId}/config</code>
                </p>
              </div>
            </div>
            {settings?.last_synced_at && (
              <Badge variant="safe">Synced {formatTimestamp(settings.last_synced_at)}</Badge>
            )}
          </div>

          <form onSubmit={handleSaveThresholds} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Gas / Smoke Threshold (300–4095 ADC)
              </label>
              <Input
                type="number"
                min={300}
                max={4095}
                value={gasThresh}
                onChange={(e) => setGasThresh(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Gas Hysteresis Margin (20–1000 ADC)
              </label>
              <Input
                type="number"
                min={20}
                max={1000}
                value={gasHyst}
                onChange={(e) => setGasHyst(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Max Temperature Threshold (15–100 °C)
              </label>
              <Input
                type="number"
                step="0.5"
                min={15}
                max={100}
                value={tempThresh}
                onChange={(e) => setTempThresh(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Temperature Hysteresis (0.5–20 °C)
              </label>
              <Input
                type="number"
                step="0.5"
                min={0.5}
                max={20}
                value={tempHyst}
                onChange={(e) => setTempHyst(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Sampling Interval (500–60000 ms)
              </label>
              <Input
                type="number"
                min={500}
                max={60000}
                step={500}
                value={intervalMs}
                onChange={(e) => setIntervalMs(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Offline Timeout Watchdog (10–600 sec)
              </label>
              <Input
                type="number"
                min={10}
                max={600}
                value={offlineSec}
                onChange={(e) => setOfflineSec(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                DHT Sensor Hardware Model
              </label>
              <select
                value={dhtModel}
                onChange={(e) => setDhtModel(e.target.value as 'DHT11' | 'DHT22')}
                className="h-10 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
              >
                <option value="DHT22">DHT22 (AM2302)</option>
                <option value="DHT11">DHT11</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                MQ-2 Clean-Air Baseline ADC (Calibration)
              </label>
              <Input
                type="number"
                min={1}
                max={4095}
                placeholder="Optional baseline ADC"
                value={cleanAirRaw}
                onChange={(e) => setCleanAirRaw(e.target.value)}
              />
            </div>

            <div className="sm:col-span-2 flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-4">
              <div>
                <div className="text-sm font-semibold">Hardware HW-508 Buzzer Alarm</div>
                <div className="text-xs text-slate-500">
                  Enable or mute the physical buzzer during warning/critical events
                </div>
              </div>
              <Switch checked={buzzerEnabled} onCheckedChange={setBuzzerEnabled} />
            </div>

            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" disabled={savingThresholds}>
                <Save className="h-4 w-4" />
                {savingThresholds ? 'Syncing...' : 'Save & Sync to ESP32-S3'}
              </Button>
            </div>
          </form>
        </Card>

        {/* Notifications + Theme + MQTT Diagnostics */}
        <div className="space-y-6">
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-amber-500" />
              <h2 className="font-display text-base font-semibold">Alert Notifications</h2>
            </div>

            {[
              { key: 'in_app_alerts', label: 'In-App Toast Alerts' },
              { key: 'audible_dashboard_alarm', label: 'Audible Browser Alarm Tone' },
              { key: 'notify_on_critical', label: 'Critical Flame Alerts' },
              { key: 'notify_on_warning', label: 'Gas / Temperature Warnings' },
              { key: 'notify_on_offline', label: 'Device Offline Warnings' },
            ].map((item) => (
              <div key={item.key} className="flex items-center justify-between text-sm">
                <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                <Switch
                  checked={prefs[item.key as keyof typeof prefs]}
                  onCheckedChange={(val) =>
                    void handleSaveNotif({ ...prefs, [item.key]: val })
                  }
                />
              </div>
            ))}
          </Card>

          <Card className="p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-emerald-500" />
              <h2 className="font-display text-base font-semibold">MQTT Broker Status</h2>
            </div>
            <div className="text-xs font-mono space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Endpoint</span>
                <span>
                  {mqttDiag ? `${mqttDiag.broker_host}:${mqttDiag.broker_port}` : 'Loading...'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Status</span>
                <Badge variant={mqttDiag?.connected ? 'safe' : 'critical'}>
                  {mqttDiag?.connected ? 'CONNECTED' : 'DISCONNECTED'}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Messages Processed</span>
                <span>{mqttDiag?.messages_received ?? 0}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* User Profile & Security */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <UserIcon className="h-5 w-5 text-sky-500" />
            <h2 className="font-display text-base font-semibold">Operator Profile & Theme</h2>
          </div>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Full Name</label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Email Address</label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-medium">Interface Theme</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={theme === 'dark' ? 'primary' : 'outline'}
                  onClick={() => setTheme('dark')}
                >
                  Dark
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={theme === 'light' ? 'primary' : 'outline'}
                  onClick={() => setTheme('light')}
                >
                  Light
                </Button>
              </div>
            </div>
            <Button type="submit">Save Profile</Button>
          </form>
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <Lock className="h-5 w-5 text-amber-500" />
            <h2 className="font-display text-base font-semibold">Change Operator Password</h2>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Current Password
              </label>
              <Input
                type="password"
                value={currPass}
                onChange={(e) => setCurrPass(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                New Password (min 8 chars)
              </label>
              <Input
                type="password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                required
              />
            </div>
            <Button type="submit" variant="secondary">
              Update Password
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}
