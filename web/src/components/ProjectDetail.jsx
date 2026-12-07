// Project detail: the 90-day chart, the table view of the same series (the
// relief the light-mode palette's sub-3:1 slot requires, and the thing you
// actually want when a number looks wrong), and the chosen date's breakdowns.

import { useState } from "react"

import { METRIC_KEYS, METRIC_LABELS, formatNumber } from "../api.js"
import { SeriesChart } from "./SeriesChart.jsx"

function TopTable({ title, rows, keyField, valueField, valueLabel }) {
  return (
    <div>
      <h4 style={{ margin: "0 0 6px", fontSize: 13 }}>{title}</h4>
      {rows.length === 0 ? (
        <p className="nodata">no data for this date</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{keyField === "path" ? "Path" : keyField === "sourceMedium" ? "Source / medium" : "Event"}</th>
              <th className="num">{valueLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row[keyField]}>
                <td className="path" title={row[keyField]}>
                  {row[keyField]}
                </td>
                <td className="num">{formatNumber(row[valueField])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function ProjectDetail({ detail, date }) {
  const [showTable, setShowTable] = useState(false)
  if (!detail) return <p className="muted">Loading…</p>

  const { property, series } = detail
  const forDate = series.find(d => d.date === date)
  const daysWithData = series.filter(d => d.hasData).length

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>
            {property.label}{" "}
            <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>
              · {daysWithData} of {series.length} days with data
            </span>
          </h3>
          <a href={property.siteUrl} target="_blank" rel="noreferrer">
            {property.siteUrl} ↗
          </a>
        </div>

        <SeriesChart series={series} />

        <button className="toggle-table" type="button" onClick={() => setShowTable(v => !v)}>
          {showTable ? "Hide" : "Show"} the series as a table
        </button>

        {showTable && (
          <table style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th>Date</th>
                {METRIC_KEYS.map(metric => (
                  <th className="num" key={metric}>
                    {METRIC_LABELS[metric]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...series].reverse().map(day => (
                <tr key={day.date}>
                  <td>{day.date}</td>
                  {day.hasData ? (
                    METRIC_KEYS.map(metric => (
                      <td className="num" key={metric}>
                        {formatNumber(day[metric])}
                      </td>
                    ))
                  ) : (
                    <td className="nodata" colSpan={METRIC_KEYS.length}>
                      no data
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <section className="panel">
        <h2>Breakdowns for {date}</h2>
        {!forDate?.hasData ? (
          <div className="card">
            <p className="nodata">
              No data stored for {property.label} on {date}, so there is nothing to break down.
            </p>
          </div>
        ) : (
          <div className="card">
            <div className="three-up">
              <TopTable
                title="Top landing pages"
                rows={forDate.landingPages}
                keyField="path"
                valueField="sessions"
                valueLabel="Sessions"
              />
              <TopTable
                title="Top sources"
                rows={forDate.sources}
                keyField="sourceMedium"
                valueField="sessions"
                valueLabel="Sessions"
              />
              <TopTable
                title="Top events"
                rows={forDate.events}
                keyField="eventName"
                valueField="eventCount"
                valueLabel="Count"
              />
            </div>
          </div>
        )}
      </section>
    </>
  )
}
