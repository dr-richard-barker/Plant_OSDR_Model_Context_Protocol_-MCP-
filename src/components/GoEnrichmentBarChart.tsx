import React, { useMemo, useState } from 'react';
import * as d3 from 'd3';
import { GoAspect, GoTermHit, GraphNodeData } from '../types/graph';
import { formatSciNumber } from '../utils/graphParser';

interface GoEnrichmentBarChartProps {
  terms: GoTermHit[];
  nodeMap: Map<string, GraphNodeData>;
  theme: 'dark' | 'light';
  aspect?: GoAspect;
  activeTermId: string | null;
  onSelectTerm: (term: GoTermHit) => void;
  maxTerms?: number;
}

const SIG_THRESHOLD = -Math.log10(0.05); // ~1.30103

function calcNegLog10(p: number): number {
  const safeP = Math.max(Number.isFinite(p) ? p : 1, 1e-300);
  return Math.max(0, -Math.log10(safeP));
}

function truncateLabel(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

export const GoEnrichmentBarChart: React.FC<GoEnrichmentBarChartProps> = ({
  terms,
  nodeMap,
  theme,
  aspect = 'GO:BP',
  activeTermId,
  onSelectTerm,
  maxTerms = 8,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const isDark = theme === 'dark';

  const chartItems = useMemo(() => {
    return terms.slice(0, maxTerms).map((term) => ({
      term,
      score: calcNegLog10(term.fdr),
    }));
  }, [terms, maxTerms]);

  const hoveredItem = useMemo(
    () => (hoveredId ? chartItems.find((item) => item.term.goId === hoveredId) ?? null : null),
    [hoveredId, chartItems]
  );

  if (chartItems.length === 0) return null;

  const leftMargin = 136;
  const rightMargin = 38;
  const topMargin = 18;
  const bottomMargin = 28;
  const rowStep = 22;

  const svgWidth = 340;
  const plotWidth = svgWidth - leftMargin - rightMargin;
  const plotHeight = chartItems.length * rowStep;
  const svgHeight = topMargin + plotHeight + bottomMargin;

  const maxScore = d3.max(chartItems, (d) => d.score) ?? 1.5;
  const xDomainMax = Math.max(2.0, maxScore * 1.15);

  const xScale = d3.scaleLinear().domain([0, xDomainMax]).range([0, plotWidth]).nice(4);

  const yScale = d3
    .scaleBand<string>()
    .domain(chartItems.map((d) => d.term.goId))
    .range([0, plotHeight])
    .paddingInner(0.32)
    .paddingOuter(0.14);

  const barHeight = Math.max(10, yScale.bandwidth());
  const ticks = xScale.ticks(4);
  const sigX = xScale(SIG_THRESHOLD);
  const showSigLine = sigX >= 0 && sigX <= plotWidth;

  // D3 intensity color scale for statistically significant GO:BP terms
  const sigColorScale = d3
    .scaleLinear<string>()
    .domain([SIG_THRESHOLD, Math.max(SIG_THRESHOLD + 1.5, maxScore)])
    .range(isDark ? ['#34d399', '#059669'] : ['#10b981', '#047857'])
    .clamp(true);

  const nonSigFill = isDark ? '#475569' : '#94a3b8';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const axisColor = isDark ? '#334155' : '#cbd5e1';

  return (
    <div className="px-3 pt-2.5 pb-2 border-b border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-[#0b1220]">
      <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400 mb-1">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          Top {chartItems.length} Enriched {aspect} Terms
        </span>
        <span className="font-mono tabular-nums">-log10(FDR)</span>
      </div>

      <svg
        width="100%"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="block w-full h-auto select-none overflow-visible"
        role="img"
        aria-label={`Horizontal bar chart of top enriched ${aspect} terms ranked by negative log10 p-value`}
      >
        <g transform={`translate(${leftMargin}, ${topMargin})`}>
          {/* Vertical Gridlines & X-Axis Ticks */}
          {ticks.map((tick) => {
            const x = xScale(tick);
            return (
              <g key={tick} transform={`translate(${x}, 0)`}>
                <line
                  x1={0}
                  x2={0}
                  y1={0}
                  y2={plotHeight}
                  stroke={gridColor}
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={plotHeight + 13}
                  textAnchor="middle"
                  className="font-mono text-[9px] fill-slate-500 dark:fill-slate-400"
                >
                  {Number.isInteger(tick) ? tick : tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Baseline Axes */}
          <line x1={0} x2={plotWidth} y1={plotHeight} y2={plotHeight} stroke={axisColor} strokeWidth={1} />
          <line x1={0} x2={0} y1={0} y2={plotHeight} stroke={axisColor} strokeWidth={1} />

          {/* FDR = 0.05 Significance Threshold Line (-log10(0.05) ≈ 1.30) */}
          {showSigLine && (
            <g transform={`translate(${sigX}, 0)`}>
              <line
                x1={0}
                x2={0}
                y1={-4}
                y2={plotHeight}
                stroke={isDark ? '#f59e0b' : '#d97706'}
                strokeWidth={1}
                strokeDasharray="3,2.5"
                opacity={0.85}
              />
              <text
                x={0}
                y={-7}
                textAnchor="middle"
                className="font-mono text-[8.5px] fill-amber-600 dark:fill-amber-400"
              >
                FDR 0.05
              </text>
            </g>
          )}

          {/* Bars + Labels */}
          {chartItems.map(({ term, score }) => {
            const y = yScale(term.goId) ?? 0;
            const barW = Math.max(2, xScale(score));
            const isSig = term.fdr < 0.05;
            const isActive = activeTermId === term.goId;
            const isHovered = hoveredId === term.goId;
            const fill = isSig ? sigColorScale(score) : nonSigFill;

            return (
              <g
                key={term.goId}
                transform={`translate(0, ${y})`}
                onMouseEnter={() => setHoveredId(term.goId)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onSelectTerm(term)}
                className="cursor-pointer"
              >
                {/* Invisible full-row hit target for effortless clicking/hovering */}
                <rect
                  x={-leftMargin}
                  y={-2}
                  width={svgWidth}
                  height={barHeight + 4}
                  fill={
                    isActive
                      ? isDark
                        ? 'rgba(16, 185, 129, 0.16)'
                        : 'rgba(16, 185, 129, 0.12)'
                      : isHovered
                      ? isDark
                        ? 'rgba(148, 163, 184, 0.08)'
                        : 'rgba(15, 23, 42, 0.04)'
                      : 'transparent'
                  }
                  rx={2}
                />

                {/* Term Label */}
                <text
                  x={-7}
                  y={barHeight / 2}
                  textAnchor="end"
                  dominantBaseline="central"
                  className={`text-[9.5px] transition-colors ${
                    isActive
                      ? 'fill-emerald-700 dark:fill-emerald-300 font-semibold'
                      : isHovered
                      ? 'fill-slate-950 dark:fill-white font-medium'
                      : 'fill-slate-700 dark:fill-slate-300'
                  }`}
                >
                  {truncateLabel(term.name, 22)}
                </text>

                {/* Horizontal Bar */}
                <rect
                  x={0}
                  y={0}
                  width={barW}
                  height={barHeight}
                  rx={2}
                  fill={fill}
                  opacity={isActive || isHovered ? 1 : 0.88}
                  stroke={isActive ? (isDark ? '#f8fafc' : '#0f172a') : 'none'}
                  strokeWidth={isActive ? 1.25 : 0}
                />

                {/* Numeric -log10(FDR) Value */}
                <text
                  x={barW + 4}
                  y={barHeight / 2}
                  textAnchor="start"
                  dominantBaseline="central"
                  className={`font-mono text-[9px] tabular-nums ${
                    isActive || isHovered
                      ? 'fill-slate-900 dark:fill-white font-semibold'
                      : 'fill-slate-500 dark:fill-slate-400'
                  }`}
                >
                  {score.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* X-Axis Caption */}
          <text
            x={plotWidth / 2}
            y={plotHeight + 24}
            textAnchor="middle"
            className="font-mono text-[8.5px] fill-slate-500 dark:fill-slate-400"
          >
            -log10(adjusted p-value)
          </text>
        </g>
      </svg>

      {/* Compact Hover Readout */}
      <div className="mt-1.5 min-h-[28px] text-[10.5px] leading-tight text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
        {hoveredItem ? (
          <>
            <div className="min-w-0 truncate">
              <span className="font-mono text-emerald-700 dark:text-emerald-400">
                {hoveredItem.term.goId}
              </span>{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {hoveredItem.term.name}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                ·{' '}
                {hoveredItem.term.matchedGenes
                  .map((id) => nodeMap.get(id)?.symbol || id)
                  .join(', ')}
              </span>
            </div>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
              FDR {formatSciNumber(hoveredItem.term.fdr)}
            </span>
          </>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            Hover a bar for details; click to highlight its genes on the graph.
          </span>
        )}
      </div>
    </div>
  );
};
