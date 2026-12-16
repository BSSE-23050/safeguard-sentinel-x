interface SparklineProps {
  values: number[]
  color: string
  threshold?: number
  height?: number
}

export function Sparkline({ values, color, threshold, height = 64 }: SparklineProps) {
  if (values.length < 2) {
    return (
      <div className="h-16 flex items-center justify-center text-xs text-slate-500">
        Waiting for live samples...
      </div>
    )
  }

  const w = 300
  const h = height
  const allVals = threshold !== undefined ? [...values, threshold] : values
  const min = Math.min(...allVals)
  const max = Math.max(...allVals)
  const span = max - min || 1

  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w
    const y = h - 6 - ((v - min) / span) * (h - 12)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })

  const threshY =
    threshold !== undefined ? h - 6 - ((threshold - min) / span) * (h - 12) : null

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-16 overflow-visible">
      {threshY !== null && (
        <line
          x1={0}
          x2={w}
          y1={threshY}
          y2={threshY}
          stroke="#f59e0b"
          strokeDasharray="4 4"
          strokeWidth={1.2}
          opacity={0.7}
        />
      )}
      <polyline
        fill="none"
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts.join(' ')}
      />
    </svg>
  )
}
