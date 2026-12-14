import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Plotly from 'plotly.js-basic-dist-min'
import {
  evaluateCalibration,
  type ElisaAnalysisResult,
} from '../lib/elisaAnalysis'
import type { Experiment } from '../lib/experiment'
import { safeName } from '../lib/export'

function Plot({
  data,
  layout,
  name,
  width = 900,
  height = 420,
  exports = true,
  printReport = false,
  onPointClick,
}: {
  data: Record<string, unknown>[]
  layout: Record<string, unknown>
  name: string
  width?: number
  height?: number
  exports?: boolean
  printReport?: boolean
  onPointClick?: (curveNumber: number, pointNumber: number) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [printImage, setPrintImage] = useState<{
    data: typeof data
    layout: typeof layout
    url: string
  } | null>(null)
  const printReady = printImage?.data === data && printImage.layout === layout
  useEffect(() => {
    const div = element.current
    if (!div) return
    let active = true
    const graph = div as HTMLDivElement & {
      on?: (event: string, handler: (event: { points?: { curveNumber?: number; pointNumber?: number }[] }) => void) => void
      removeListener?: (event: string, handler: (event: { points?: { curveNumber?: number; pointNumber?: number }[] }) => void) => void
    }
    const handleClick = (event: { points?: { curveNumber?: number; pointNumber?: number }[] }) => {
      const point = event.points?.[0]
      if (point && Number.isInteger(point.curveNumber) && Number.isInteger(point.pointNumber)) {
        onPointClick?.(point.curveNumber!, point.pointNumber!)
      }
    }
    void Plotly.react(
      div,
      data,
      {
        paper_bgcolor: '#fff',
        plot_bgcolor: '#fff',
        font: { family: 'Arial, sans-serif', size: 13, color: '#172033' },
        margin: { l: 75, r: 25, t: 55, b: 75 },
        ...layout,
        autosize: false,
        width: Math.max(1, div.clientWidth),
        height,
      },
      {
        responsive: false,
        displaylogo: false,
        modeBarButtonsToRemove: ['toImage', 'sendDataToCloud'],
      },
    )
      .then(async () => {
        if (!active) return
        if (onPointClick) graph.on?.('plotly_click', handleClick)
        if (!printReport) return
        // Prepare a vector figure with report dimensions before printing. Export
        // dimensions remain independent, and a stale figure cannot enable Print.
        const url = await Plotly.toImage(div, {
          format: 'svg',
          width: 900,
          height: 300,
        })
        if (active) setPrintImage({ data, layout, url })
      })
      .catch((e: Error) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
      graph.removeListener?.('plotly_click', handleClick)
    }
  }, [data, layout, height, printReport, onPointClick])
  useEffect(() => {
    const div = element.current!
    let previousWidth = 0
    const observer = new ResizeObserver(() => {
      const currentWidth = div.clientWidth
      if (currentWidth > 0 && currentWidth !== previousWidth) {
        previousWidth = currentWidth
        // Explicit sizing avoids Plotly's delayed window-resize debounce.
        void Plotly.relayout(div, { width: currentWidth }).catch(() => {})
      }
    })
    observer.observe(div)
    return () => {
      observer.disconnect()
      Plotly.purge(div)
    }
  }, [])
  const save = async (format: 'png' | 'svg') => {
    try {
      const url = await Plotly.toImage(element.current!, {
        format,
        width,
        height,
      })
      const link = document.createElement('a')
      link.href = url
      link.download = `${safeName(name)}.${format}`
      link.click()
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <div className="plot-card">
      <div
        ref={element}
        className={printReport ? 'plot no-print' : 'plot'}
        aria-label={name}
        role="img"
      />
      {printReport && printReady && (
        <img
          className="print-only print-figure"
          src={printImage.url}
          alt={name}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {exports && (
        <div className="actions no-print">
          <button onClick={() => void save('png')}>Download {name} PNG</button>
          <button onClick={() => void save('svg')}>Download {name} SVG</button>
          {printReport && (
            <button disabled={!printReady} onClick={() => window.print()}>
              Print / save PDF report
            </button>
          )}
        </div>
      )}
    </div>
  )
}
const palette = [
  '#174cf5',
  '#c26935',
  '#6355a4',
  '#418056',
  '#b34d73',
  '#637b8c',
]
export function SamplePlot({
  result,
  exp,
  exports = false,
}: {
  result: ElisaAnalysisResult
  exp: Experiment
  exports?: boolean
}) {
  const graph = useMemo(() => {
    const all = result.samples.filter((s) => s.eligible && s.mean !== null)
    const available = [...new Set(all.map((s) => s.group || 'Ungrouped'))]
    const groups = [
      ...new Set([
        ...exp.graph.groupOrder.filter((g) => available.includes(g)),
        ...available,
      ]),
    ]
    const omitted = all.filter((s) => exp.graph.log && s.mean! <= 0).length
    const traces: Record<string, unknown>[] = []
    groups.forEach((group, i) => {
      const samples = all.filter((s) => (s.group || 'Ungrouped') === group)
      const visible = samples.filter((s) => !exp.graph.log || s.mean! > 0)
      const values = samples.map((s) => s.mean!)
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length
      const sd =
        values.length > 1
          ? Math.sqrt(
              values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
                (values.length - 1),
            )
          : 0
      const stableIndex = [
        ...new Set(result.samples.map((s) => s.group || 'Ungrouped')),
      ].indexOf(group)
      const colour =
        exp.graph.colours[group] ?? palette[stableIndex % palette.length]
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: group,
        x: visible.map(
          (_, j) =>
            i +
            (j - (visible.length - 1) / 2) *
              Math.min(0.1, 0.5 / Math.max(1, visible.length)),
        ),
        y: visible.map((s) => s.mean),
        text: visible.map(
          (s) =>
            `${s.animalId}${s.partial ? ' — partial technical replicates' : ''}`,
        ),
        hovertemplate: '%{text}<br>%{y:.5g}<extra></extra>',
        marker: { size: exp.graph.pointSize, color: colour },
        showlegend: false,
      })
      const error =
        exp.graph.uncertainty === 'sd' ? sd : sd / Math.sqrt(values.length)
      if (!exp.graph.log || mean > 0)
        traces.push({
          type: 'scatter',
          mode: 'lines',
          x: [i - 0.22, i + 0.22],
          y: [mean, mean],
          line: { color: colour, width: 3 },
          showlegend: false,
          hovertemplate: 'Mean %{y:.5g}<extra></extra>',
        })
      if (
        exp.graph.uncertainty !== 'none' &&
        values.length > 1 &&
        (!exp.graph.log || mean - error > 0)
      )
        traces.push({
          type: 'scatter',
          mode: 'markers',
          x: [i],
          y: [mean],
          marker: { size: 1, color: colour },
          error_y: {
            type: 'data',
            array: [error],
            visible: true,
            color: colour,
          },
          showlegend: false,
        })
    })
    return {
      data: traces,
      omitted,
      n: all.length,
      layout: {
        title: { text: exp.graph.title },
        xaxis: {
          title: { text: exp.graph.xLabel },
          tickvals: groups.map((_, i) => i),
          ticktext: groups.map(
            (g) =>
              `${g}<br>n = ${all.filter((s) => (s.group || 'Ungrouped') === g).length}`,
          ),
          range: [-0.5, Math.max(0.5, groups.length - 0.5)],
        },
        yaxis: {
          title: {
            text: exp.graph.yLabel || `Concentration (${exp.settings.units})`,
          },
          type: exp.graph.log ? 'log' : 'linear',
          zeroline: false,
        },
      },
    }
  }, [result, exp.graph, exp.settings.units])
  return (
    <>
      <p>
        {graph.n} biological samples contribute to this figure. Means and
        optional SD/SEM describe these samples; technical wells are averaged
        first.
      </p>
      {graph.omitted > 0 && (
        <p className="warning">
          {graph.omitted} non-positive sample value(s) cannot be displayed on a
          log axis. Exported concentrations are unchanged.
        </p>
      )}
      <Plot
        data={graph.data}
        layout={graph.layout}
        printReport
        name="Sample concentrations"
        width={exp.graph.width}
        height={exp.graph.height}
        exports={exports}
      />
    </>
  )
}
export function CalibrationPlots({
  result,
  units,
  exports = false,
  selectedLevel = null,
  onSelectLevel,
}: {
  result: ElisaAnalysisResult
  units: string
  exports?: boolean
  selectedLevel?: string | null
  onSelectLevel?: (level: string) => void
}) {
  const plots = useMemo(() => {
    const included = result.standards.filter(
      (s) => s.include && s.concentration !== null && s.meanResponse !== null,
    )
    const excluded = result.standards.filter(
      (s) => !s.include && s.concentration !== null && s.meanResponse !== null,
    )
    const curve = result.curve
    const xs =
      curve.model &&
      curve.minConcentration !== null &&
      curve.maxConcentration !== null
        ? Array.from({ length: 150 }, (_, i) =>
            curve.model?.kind === '4pl'
              ? 10 **
                (Math.log10(curve.minConcentration!) +
                  ((Math.log10(curve.maxConcentration!) -
                    Math.log10(curve.minConcentration!)) *
                    i) /
                    149)
              : curve.minConcentration! +
                ((curve.maxConcentration! - curve.minConcentration!) * i) / 149,
          )
        : []
    const markerStyle = (standards: typeof included) => ({
      color: standards.map((standard) => standard.level === selectedLevel ? '#ec8731' : '#174cf5'),
      size: standards.map((standard) => standard.level === selectedLevel ? 14 : 11),
      line: {
        color: standards.map((standard) => standard.level === selectedLevel ? '#7a3a12' : '#ffffff'),
        width: standards.map((standard) => standard.level === selectedLevel ? 2 : 1.5),
      },
    })
    const data = [
      {
        type: 'scatter',
        mode: 'markers+text',
        x: included.map((s) => s.concentration),
        y: included.map((s) => s.meanResponse),
        text: included.map((s) => s.level === selectedLevel ? s.level : ''),
        customdata: included.map((s) => s.level),
        textposition: 'top center',
        textfont: { color: '#29364c', size: 12 },
        name: 'Retained standards',
        marker: markerStyle(included),
        hovertemplate: '<b>%{customdata}</b><br>Concentration %{x:.5g}<br>Mean response %{y:.5g}<extra>Retained standard</extra>',
      },
      {
        type: 'scatter',
        mode: 'markers+text',
        x: excluded.map((s) => s.concentration),
        y: excluded.map((s) => s.meanResponse),
        text: excluded.map((s) => s.level === selectedLevel ? s.level : ''),
        customdata: excluded.map((s) => s.level),
        textposition: 'top center',
        textfont: { color: '#7a3a12', size: 12 },
        name: 'Excluded standards',
        marker: { ...markerStyle(excluded), symbol: 'circle-open' },
        hovertemplate: '<b>%{customdata}</b><br>Concentration %{x:.5g}<br>Mean response %{y:.5g}<extra>Excluded standard</extra>',
      },
      {
        type: 'scatter',
        mode: 'lines',
        x: xs,
        y: xs.map((x) => evaluateCalibration(curve.model!, x)),
        name: 'Fit',
        line: { color: '#174cf5', width: 3 },
        hoverinfo: 'skip',
      },
    ]
    const residualValues = included.map((s) => s.meanResidual).filter((value): value is number => value !== null && Number.isFinite(value))
    const signalScale = Math.max(1, ...included.flatMap((s) => [Math.abs(s.meanResponse ?? 0), Math.abs(s.predictedResponse ?? 0)]))
    // A fitted straight line can leave machine-precision arithmetic noise around zero.
    // Preserve the calculated values and only present those points at the chart's precision.
    const residualDisplayFloor = Number.EPSILON * signalScale * 64
    const residualsAtDisplayPrecision = residualValues.length > 0 && residualValues.every((value) => Math.abs(value) <= residualDisplayFloor)
    const residualRange = Math.max(
      ((curve.observedResponseMax ?? signalScale) - (curve.observedResponseMin ?? 0)) * 0.025,
      signalScale * 0.005,
      0.000001,
    )
    const residualData = [{
      type: 'scatter',
      mode: 'markers',
      x: included.map((s) => s.concentration),
      y: included.map((s) => residualsAtDisplayPrecision ? 0 : s.meanResidual),
      text: included.map((s) => s.level === selectedLevel ? s.level : ''),
      customdata: included.map((s) => s.level),
      textposition: 'top center',
      textfont: { color: '#29364c', size: 12 },
      name: 'Standard means',
      marker: markerStyle(included),
      hovertemplate: '<b>%{customdata}</b><br>Concentration %{x:.5g}<br>Residual %{y:.5g}<extra>Standard mean</extra>',
    }]
    return {
      data,
      residual: residualData,
      pointLevels: [included.map((standard) => standard.level), excluded.map((standard) => standard.level)],
      residualsAtDisplayPrecision,
      layout: {
        title: { text: 'Standard curve', x: 0.02, xanchor: 'left', font: { size: 17 } },
        xaxis: {
          title: { text: `Concentration (${units || 'units required'})` },
          type: curve.model?.kind === '4pl' ? 'log' : 'linear',
          automargin: true,
          showline: true,
          linecolor: '#cbd4e1',
          gridcolor: '#edf0f5',
          tickfont: { size: 12 },
        },
        yaxis: {
          title: { text: 'Corrected absorbance' },
          automargin: true,
          showline: true,
          linecolor: '#cbd4e1',
          gridcolor: '#edf0f5',
          tickfont: { size: 12 },
        },
        legend: { orientation: 'h', y: -0.24, x: 0, font: { size: 12 } },
        hovermode: 'closest',
      },
      residualLayout: {
        title: { text: 'Standard residuals', x: 0.02, xanchor: 'left', font: { size: 15 } },
        xaxis: {
          title: { text: `Concentration (${units || 'units required'})` },
          type: curve.model?.kind === '4pl' ? 'log' : 'linear',
          automargin: true,
          gridcolor: '#edf0f5',
        },
        yaxis: {
          title: { text: 'Observed − fitted absorbance' },
          zeroline: true,
          zerolinecolor: '#708097',
          zerolinewidth: 2,
          gridcolor: '#edf0f5',
          ...(residualsAtDisplayPrecision ? { range: [-residualRange, residualRange], tickformat: '.3f' } : {}),
        },
        hovermode: 'closest',
      },
    }
  }, [result, units, selectedLevel])
  const selectCurvePoint = useCallback((curveNumber: number, pointNumber: number) => {
    const level = plots.pointLevels[curveNumber]?.[pointNumber]
    if (level) onSelectLevel?.(level)
  }, [onSelectLevel, plots.pointLevels])
  return (
    <div className="calibration-figures">
      <Plot
        data={plots.data}
        layout={plots.layout}
        name="Standard curve"
        width={1100}
        height={470}
        exports={exports}
        onPointClick={selectCurvePoint}
      />
      <p className="curve-selection-hint">Select a standard point to inspect one of its plate wells. The selected point stays linked to the Standards list.</p>
      <details className="residual-details">
        <summary>Residual plot <span>{plots.residualsAtDisplayPrecision ? 'Values are within display precision of zero' : 'Review observed minus fitted response'}</span></summary>
        {plots.residualsAtDisplayPrecision && <p className="residual-precision-note" role="status">Residuals are within floating-point display precision for this fit. They are shown on the zero line here. Exact values remain unchanged in fit details.</p>}
        <Plot
          data={plots.residual}
          layout={plots.residualLayout}
          name="Standard residuals"
          width={900}
          height={320}
          exports={exports}
          onPointClick={selectCurvePoint}
        />
      </details>
    </div>
  )
}
