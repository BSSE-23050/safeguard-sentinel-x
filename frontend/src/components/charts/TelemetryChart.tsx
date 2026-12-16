import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatShortTime } from '@/lib/utils'
import type { SensorReading } from '@/types'

export function GasTelemetryChart({
  readings,
  gasThreshold,
}: {
  readings: SensorReading[]
  gasThreshold: number
}) {
  const data = readings.map((r) => ({
    time: formatShortTime(r.recorded_at),
    gas_raw: r.gas_raw,
  }))

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="gasGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
          <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#94a3b8" minTickGap={25} />
          <YAxis domain={[0, 4095]} tick={{ fontSize: 11 }} stroke="#94a3b8" />
          <Tooltip
            contentStyle={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              borderColor: 'rgba(148,163,184,0.2)',
              borderRadius: '12px',
              color: '#f8fafc',
              fontSize: '12px',
            }}
          />
          <ReferenceLine
            y={gasThreshold}
            stroke="#f59e0b"
            strokeDasharray="4 4"
            label={{ value: `Threshold (${gasThreshold})`, fill: '#f59e0b', fontSize: 11, position: 'insideTopRight' }}
          />
          <Area
            type="monotone"
            dataKey="gas_raw"
            name="MQ-2 Raw ADC"
            stroke="#10b981"
            strokeWidth={2.2}
            fill="url(#gasGrad)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function TempHumidityChart({
  readings,
  tempThreshold,
}: {
  readings: SensorReading[]
  tempThreshold: number
}) {
  const data = readings.map((r) => ({
    time: formatShortTime(r.recorded_at),
    temperature: r.temperature,
    humidity: r.humidity,
  }))

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
          <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#94a3b8" minTickGap={25} />
          <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" />
          <Tooltip
            contentStyle={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              borderColor: 'rgba(148,163,184,0.2)',
              borderRadius: '12px',
              color: '#f8fafc',
              fontSize: '12px',
            }}
          />
          <Legend />
          <ReferenceLine
            y={tempThreshold}
            stroke="#ef4444"
            strokeDasharray="4 4"
            label={{ value: `Max Temp (${tempThreshold}°C)`, fill: '#ef4444', fontSize: 11, position: 'insideTopRight' }}
          />
          <Line
            type="monotone"
            dataKey="temperature"
            name="Temperature (°C)"
            stroke="#f97316"
            strokeWidth={2.2}
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="humidity"
            name="Humidity (%)"
            stroke="#38bdf8"
            strokeWidth={2.2}
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
