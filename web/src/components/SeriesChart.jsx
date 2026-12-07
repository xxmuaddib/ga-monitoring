// The 90-day line chart. Three series on ONE y-axis — sessions, total users
// and new users are all counts of the same kind, so they share a scale. (Two
// measures of different scale would be two charts, never a second y-axis.)
//
// The no-data rule shows up here as geometry: a day with hasData:false is a
// break in the line, not a point at zero. Drawing it at zero is exactly the
// -100% cliff this app exists to avoid.

import { useMemo, useRef, useState } from "react"

import { METRIC_KEYS, METRIC_LABELS, formatNumber } from "../api.js"

const WIDTH = 900
const HEIGHT = 260
const PAD = { top: 12, right: 74, bottom: 26, left: 48 }
const PLOT_W = WIDTH - PAD.left - PAD.right
const PLOT_H = HEIGHT - PAD.top - PAD.bottom

// Series colours come from the validated three-slot categorical palette, by
// role, so light and dark swap in one place (styles.css).
const SERIES_VAR = {
  sessions: "var(--series-sessions)",
  totalUsers: "var(--series-totalUsers)",
  newUsers: "var(--series-newUsers)",
}

// A round top for the axis. Below 20 it rounds up to a multiple of 4 so the
// quarter ticks land on whole numbers — a site with 5 sessions a day should
// get 0/2/4/6/8, not 0/1.25/2.5/3.75/5.
function niceMax(value) {
  if (value <= 0) return 4
  if (value < 20) return Math.ceil(value / 4) * 4
  const magnitude = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / magnitude) * magnitude
}

export function SeriesChart({ series }) {
  const [hover, setHover] = useState(null)
  const wrapRef = useRef(null)

  const model = useMemo(() => {
    const points = series ?? []
    const max = niceMax(
      Math.max(
        0,
        ...points.filter(p => p.hasData).flatMap(p => METRIC_KEYS.map(k => p[k] ?? 0)),
      ),
    )
    const x = i => (points.length <= 1 ? 0 : (i / (points.length - 1)) * PLOT_W)
    const y = v => PLOT_H - (v / max) * PLOT_H

    // Each series becomes one or more path segments, split wherever a day has
    // no data — that gap is the whole point.
    const paths = {}
    for (const metric of METRIC_KEYS) {
      const segments = []
      let current = []
      points.forEach((point, i) => {
        if (point.hasData) {
          current.push(`${x(i).toFixed(2)},${y(point[metric] ?? 0).toFixed(2)}`)
        } else if (current.length) {
          segments.push(current)
          current = []
        }
      })
      if (current.length) segments.push(current)
      paths[metric] = segments
    }

    const lastWithData = [...points].reverse().find(p => p.hasData)

    // Ticks are whole sessions/users — there is no such thing as 2.5 sessions.
    // Each gridline is positioned from the *rounded* value so the line and its
    // label always agree; on a small range (max 5) the quarters would
    // otherwise round to 0,1,3,4,5 and sit off their own gridlines.
    const ticks = []
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const value = Math.round(max * fraction)
      if (!ticks.some(tick => tick.value === value)) ticks.push({ value, y: y(value) })
    }

    // Direct labels at the end of each line. On a quiet day all three series
    // sit on the same value and their labels land on the same pixel, so they
    // are dodged apart vertically — the labels are the relief the light-mode
    // palette requires, and three of them stacked is no relief at all.
    const MIN_GAP = 13
    const endLabels = []
    if (lastWithData) {
      const candidates = METRIC_KEYS.map(metric => ({
        metric,
        value: lastWithData[metric],
        y: y(lastWithData[metric] ?? 0),
      })).sort((a, b) => a.y - b.y)
      // Each label is pushed below the one already placed, so a run of equal
      // values fans out instead of collapsing onto the first gap.
      for (const candidate of candidates) {
        const previous = endLabels[endLabels.length - 1]
        const minY = previous ? previous.y + MIN_GAP : -Infinity
        endLabels.push({ ...candidate, y: Math.max(candidate.y, minY) })
      }
    }

    return { points, max, x, y, paths, lastWithData, ticks, endLabels }
  }, [series])

  if (!series?.length) {
    return <p className="nodata">No stored days in this range yet.</p>
  }

  const { points, paths, x, y, lastWithData, ticks, endLabels } = model

  function onMove(event) {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientX - rect.left) / rect.width
    const index = Math.round(ratio * (points.length - 1))
    const clamped = Math.min(points.length - 1, Math.max(0, index))
    setHover({ index: clamped, left: ratio * rect.width })
  }

  const hovered = hover ? points[hover.index] : null

  return (
    <div className="chart-wrap" ref={wrapRef}>
      {/* A legend is always present for three series, and each line is also
          direct-labelled at its end — identity never rests on colour alone,
          which the light-mode aqua's sub-3:1 contrast makes mandatory. */}
      <div className="legend">
        {METRIC_KEYS.map(metric => (
          <span className="legend-item" key={metric}>
            <span className="swatch" style={{ background: SERIES_VAR[metric] }} />
            {METRIC_LABELS[metric]}
          </span>
        ))}
      </div>

      <svg
        className="chart"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Daily sessions, total users and new users from ${points[0].date} to ${points[points.length - 1].date}`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <g transform={`translate(${PAD.left},${PAD.top})`}>
          <g className="chart-grid">
            {ticks.map(tick => (
              <line key={tick.value} x1={0} x2={PLOT_W} y1={tick.y} y2={tick.y} />
            ))}
          </g>
          {ticks.map(tick => (
            <text key={tick.value} className="chart-tick" x={-8} y={tick.y + 3} textAnchor="end">
              {formatNumber(tick.value)}
            </text>
          ))}

          <g className="chart-axis">
            <line x1={0} x2={PLOT_W} y1={PLOT_H} y2={PLOT_H} />
          </g>

          {METRIC_KEYS.map(metric =>
            paths[metric].map((segment, i) => (
              <polyline
                key={`${metric}-${i}`}
                points={segment.join(" ")}
                fill="none"
                stroke={SERIES_VAR[metric]}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )),
          )}

          {/* Direct labels at the last day that has data, dodged apart so
              equal values stay readable. */}
          {endLabels.map(label => (
            <text
              key={`label-${label.metric}`}
              className="chart-end-label"
              x={x(points.indexOf(lastWithData)) + 8}
              y={label.y + 4}
              fill={SERIES_VAR[label.metric]}
            >
              {formatNumber(label.value)}
            </text>
          ))}

          {hovered && (
            <>
              <line
                className="crosshair"
                x1={x(hover.index)}
                x2={x(hover.index)}
                y1={0}
                y2={PLOT_H}
              />
              {hovered.hasData &&
                METRIC_KEYS.map(metric => (
                  <circle
                    key={`dot-${metric}`}
                    cx={x(hover.index)}
                    cy={y(hovered[metric] ?? 0)}
                    r={4.5}
                    fill={SERIES_VAR[metric]}
                    stroke="var(--surface-1)"
                    strokeWidth={2}
                  />
                ))}
            </>
          )}

          <text className="chart-tick" x={0} y={PLOT_H + 16}>
            {points[0].date}
          </text>
          <text className="chart-tick" x={PLOT_W} y={PLOT_H + 16} textAnchor="end">
            {points[points.length - 1].date}
          </text>
        </g>
      </svg>

      {hovered && (
        <div
          className="tooltip"
          style={{
            left: Math.min(Math.max(hover.left - 70, 0), (wrapRef.current?.clientWidth ?? 0) - 160),
            top: 24,
          }}
        >
          <div className="tooltip-date">{hovered.date}</div>
          {hovered.hasData ? (
            METRIC_KEYS.map(metric => (
              <div className="tooltip-row" key={metric}>
                <span className="swatch" style={{ background: SERIES_VAR[metric] }} />
                {METRIC_LABELS[metric]}
                <b>{formatNumber(hovered[metric])}</b>
              </div>
            ))
          ) : (
            <div className="nodata">no data for this date</div>
          )}
        </div>
      )}
    </div>
  )
}
