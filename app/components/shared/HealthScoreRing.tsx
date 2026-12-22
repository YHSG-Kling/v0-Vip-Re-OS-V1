'use client'

import { Badge } from '@/components/ui/badge'
import { dealHealthBand, DEAL_HEALTH_BAND_WORDS } from '@/lib/transactions/transaction-status'

interface HealthScoreRingProps {
  score: number | null
  size?: 'sm' | 'md' | 'lg'
  showLabel?: boolean
}

const sizeMap = {
  sm: { radius: 12, strokeWidth: 2, fontSize: '12px' },
  md: { radius: 18, strokeWidth: 2.5, fontSize: '14px' },
  lg: { radius: 24, strokeWidth: 3, fontSize: '16px' },
}

export function HealthScoreRing({ score, size = 'md', showLabel = false }: HealthScoreRingProps) {
  const config = sizeMap[size]
  const circumference = 2 * Math.PI * config.radius
  const offset = score !== null ? circumference - (score / 100) * circumference : circumference

  // The bands are lib/transactions/transaction-status.ts dealHealthBand — the SAME rule the agent brief counts "Deals at risk" by (wave 159
  // round QZ, fix lane FQ1: the ring's private thresholds said "At Risk" where the brief counted none).
  const STROKE = { healthy: '#22c55e', at_risk: '#f59e0b', critical: '#ef4444', unknown: '#9ca3af' } as const
  const getStrokeColor = (value: number | null) => STROKE[dealHealthBand(value)]

  const getLabel = (value: number | null) => DEAL_HEALTH_BAND_WORDS[dealHealthBand(value)]

  const strokeColor = getStrokeColor(score)
  const diameter = config.radius * 2 + config.strokeWidth * 2
  const viewBox = `0 0 ${diameter} ${diameter}`

  return (
    <div className="flex flex-col items-center gap-2">
      <svg width={diameter} height={diameter} viewBox={viewBox}>
        {/* Background circle */}
        <circle
          cx={diameter / 2}
          cy={diameter / 2}
          r={config.radius}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth={config.strokeWidth}
        />
        {/* Progress circle */}
        <circle
          cx={diameter / 2}
          cy={diameter / 2}
          r={config.radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={config.strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.3s ease' }}
          transform={`rotate(-90 ${diameter / 2} ${diameter / 2})`}
        />
        {/* Center text */}
        <text
          x={diameter / 2}
          y={diameter / 2}
          textAnchor="middle"
          dy="0.3em"
          fontSize={config.fontSize}
          fontWeight="600"
          fill="#1f2937"
        >
          {score !== null ? score : '—'}
        </text>
      </svg>
      {showLabel && <Badge variant="outline">{getLabel(score)}</Badge>}
    </div>
  )
}
