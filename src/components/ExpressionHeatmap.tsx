import React, { useMemo, useState } from 'react';
import * as d3 from 'd3';
import { GraphEdgeData, GraphNodeData, SpokeGraphData } from '../types/graph';
import { formatLog2FC, formatSciNumber } from '../utils/graphParser';

interface ExpressionHeatmapProps {
  graph: SpokeGraphData;
  theme: 'dark' | 'light';
  highlightStudyId?: string;
  filterGeneIds?: string[];
  title?: string;
  onSelectEdgeById: (edgeId: string) => void;
  onSelectNodeById: (nodeId: string) => void;
}

interface HeatmapCell {
  rowId: string;
  studyId: string;
  edgeId: string;
  log2fc: number;
  adj_p?: number;
  anatomy?: string;
  viaOrtholog?: string;
  viaSymbol?: string;
}

interface HeatmapRow {
  id: string;
  label: string;
  sublabel?: string;
  cells: Map<string, HeatmapCell>;
  maxAbsFc: number;
  studyCount: number;
}

export const ExpressionHeatmap: React.FC<ExpressionHeatmapProps> = ({
  graph,
  theme,
  highlightStudyId,
  filterGeneIds,
  title = 'Expression Heatmap (log2FC)',
  onSelectEdgeById,
  onSelectNodeById,
}) => {
  const [mode, setMode] = useState<'orthologs' | 'direct'>('orthologs');
  const [hoveredCell, setHoveredCell] = useState<{
    row: HeatmapRow;
    studyId: string;
    cell: HeatmapCell | null;
  } | null>(null);

  const isDark = theme === 'dark';

  const studies = useMemo(() => {
    return graph.nodes.filter((n) => n.layer === 'Study');
  }, [graph.nodes]);

  const { rows, maxScale } = useMemo(() => {
    const nodeMap = new Map<string, GraphNodeData>();
    graph.nodes.forEach((n) => nodeMap.set(n.id, n));

    // Build MGene -> Gene ortholog hub lookup
    const mgeneToGeneHub = new Map<string, string>();
    for (const edge of graph.edges) {
      if (edge.relation === 'IS_ORTHOLOG_OF_MGtG') {
        mgeneToGeneHub.set(edge.source, edge.target);
      }
    }

    const rowMap = new Map<string, HeatmapRow>();
    const filterSet = filterGeneIds && filterGeneIds.length > 0 ? new Set(filterGeneIds) : null;

    const getOrCreateRow = (nodeId: string): HeatmapRow => {
      const existing = rowMap.get(nodeId);
      if (existing) return existing;
      const node = nodeMap.get(nodeId);
      const created: HeatmapRow = {
        id: nodeId,
        label: node?.symbol ? `${node.symbol}` : nodeId,
        sublabel: node?.symbol ? nodeId : node?.organism,
        cells: new Map(),
        maxAbsFc: 0,
        studyCount: 0,
      };
      rowMap.set(nodeId, created);
      return created;
    };

    const deEdges = graph.edges.filter(
      (e): e is GraphEdgeData & { log2fc: number } =>
        e.relation === 'MEASURED_DE' && typeof e.log2fc === 'number' && Number.isFinite(e.log2fc)
    );

    for (const edge of deEdges) {
      const studyNode = nodeMap.get(edge.source);
      const targetNode = nodeMap.get(edge.target);
      if (!studyNode || studyNode.layer !== 'Study' || !targetNode) continue;

      let rowKey = targetNode.id;
      let viaOrtholog: string | undefined;
      let viaSymbol: string | undefined;

      if (mode === 'orthologs' && targetNode.layer === 'MGene') {
        const hubId = mgeneToGeneHub.get(targetNode.id);
        if (hubId && nodeMap.has(hubId)) {
          rowKey = hubId;
          viaOrtholog = targetNode.id;
          viaSymbol = targetNode.symbol;
        }
      }

      if (filterSet && !filterSet.has(rowKey) && !filterSet.has(targetNode.id)) {
        continue;
      }

      const row = getOrCreateRow(rowKey);
      const prevCell = row.cells.get(studyNode.id);
      // Keep strongest |log2FC| if multiple contrasts exist for same study-gene pair
      if (!prevCell || Math.abs(edge.log2fc) > Math.abs(prevCell.log2fc)) {
        row.cells.set(studyNode.id, {
          rowId: rowKey,
          studyId: studyNode.id,
          edgeId: edge.id,
          log2fc: edge.log2fc,
          adj_p: edge.adj_p,
          anatomy: edge.anatomy,
          viaOrtholog,
          viaSymbol,
        });
      }
    }

    let observedMax = 3.0;
    const builtRows = Array.from(rowMap.values()).map((row) => {
      let maxAbs = 0;
      row.cells.forEach((c) => {
        const absVal = Math.abs(c.log2fc);
        if (absVal > maxAbs) maxAbs = absVal;
        if (absVal > observedMax) observedMax = Math.ceil(absVal * 2) / 2;
      });
      return {
        ...row,
        maxAbsFc: maxAbs,
        studyCount: row.cells.size,
      };
    });

    // Sort by cross-study coverage first, then strongest |log2FC|
    builtRows.sort((a, b) => {
      if (b.studyCount !== a.studyCount) return b.studyCount - a.studyCount;
      return b.maxAbsFc - a.maxAbsFc;
    });

    return { rows: builtRows, maxScale: Math.min(6, Math.max(3, observedMax)) };
  }, [graph.nodes, graph.edges, mode, filterGeneIds]);

  // D3 diverging color scale calibrated to [-maxScale, 0, +maxScale]
  const colorScale = useMemo(() => {
    const midColor = isDark ? '#1e293b' : '#f1f5f9';
    return d3
      .scaleLinear<string>()
      .domain([-maxScale, -maxScale * 0.45, 0, maxScale * 0.45, maxScale])
      .range(['#0284c7', '#38bdf8', midColor, '#fb7185', '#e11d48'])
      .clamp(true);
  }, [isDark, maxScale]);

  const missingFill = isDark ? '#0f172a' : '#f8fafc';
  const gridStroke = isDark ? '#1e293b' : '#ffffff';

  if (studies.length === 0 || rows.length === 0) {
    return (
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</h3>
        <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-400">
          No differential expression (<span className="font-mono">MEASURED_DE</span>) values are
          present for the active OSDR studies.
        </div>
      </div>
    );
  }

  // Compute precision SVG geometry with D3 band scales
  const leftMargin = 92;
  const topMargin = 34;
  const rightMargin = 8;
  const bottomMargin = 6;
  const rowHeight = 26;
  const minColWidth = 58;

  const plotWidth = Math.max(210, studies.length * minColWidth);
  const plotHeight = rows.length * rowHeight;
  const svgWidth = leftMargin + plotWidth + rightMargin;
  const svgHeight = topMargin + plotHeight + bottomMargin;

  const xScale = d3
    .scaleBand<string>()
    .domain(studies.map((s) => s.id))
    .range([0, plotWidth])
    .paddingInner(0.05)
    .paddingOuter(0.02);

  const yScale = d3
    .scaleBand<string>()
    .domain(rows.map((r) => r.id))
    .range([0, plotHeight])
    .paddingInner(0.08)
    .paddingOuter(0.02);

  const cellWidth = xScale.bandwidth();
  const cellHeight = yScale.bandwidth();
  const showCellValues = cellWidth >= 46;

  const getCellTextColor = (log2fc: number): string => {
    const absNorm = Math.abs(log2fc) / maxScale;
    if (absNorm >= 0.38) return '#ffffff';
    return isDark ? '#e2e8f0' : '#0f172a';
  };

  return (
    <div className="space-y-2.5">
      {/* Header + Mode Switcher */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</h3>
        {!filterGeneIds && (
          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded">
            <button
              type="button"
              onClick={() => setMode('orthologs')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'orthologs'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
              title="Unify crop MGene orthologs onto TAIR10 Gene hubs for cross-species comparison"
            >
              Ortholog Hubs
            </button>
            <button
              type="button"
              onClick={() => setMode('direct')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'direct'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
              title="Show every Gene and MGene locus on its own row"
            >
              Direct Loci
            </button>
          </div>
        )}
      </div>

      {/* Scrollable D3 Matrix Container */}
      <div className="rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 p-2 overflow-x-auto">
        <svg
          width={svgWidth}
          height={svgHeight}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="block max-w-none select-none"
          role="img"
          aria-label="Gene expression log2FC heatmap across selected NASA OSDR studies"
        >
          {/* Study Column Headers */}
          <g transform={`translate(${leftMargin}, 0)`}>
            {studies.map((study) => {
              const x = xScale(study.id) ?? 0;
              const isHighlightedCol = highlightStudyId === study.id;
              return (
                <g
                  key={study.id}
                  transform={`translate(${x + cellWidth / 2}, ${topMargin - 10})`}
                  onClick={() => onSelectNodeById(study.id)}
                  className="cursor-pointer group"
                >
                  <text
                    textAnchor="middle"
                    className={`font-mono text-[10px] ${
                      isHighlightedCol
                        ? 'fill-sky-600 dark:fill-sky-300 font-semibold'
                        : 'fill-slate-600 dark:fill-slate-300 group-hover:fill-sky-600 dark:group-hover:fill-sky-300'
                    }`}
                  >
                    {study.id}
                  </text>
                  {isHighlightedCol && (
                    <line
                      x1={-cellWidth / 2 + 4}
                      x2={cellWidth / 2 - 4}
                      y1={4}
                      y2={4}
                      className="stroke-sky-500 dark:stroke-sky-400"
                      strokeWidth={2}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* Gene Row Labels */}
          <g transform={`translate(0, ${topMargin})`}>
            {rows.map((row) => {
              const y = yScale(row.id) ?? 0;
              const isHoveredRow = hoveredCell?.row.id === row.id;
              return (
                <g
                  key={row.id}
                  transform={`translate(${leftMargin - 8}, ${y + cellHeight / 2})`}
                  onClick={() => onSelectNodeById(row.id)}
                  className="cursor-pointer"
                >
                  <text
                    textAnchor="end"
                    dominantBaseline="central"
                    className={`font-mono text-[10.5px] transition-colors ${
                      isHoveredRow
                        ? 'fill-sky-600 dark:fill-sky-300 font-semibold'
                        : 'fill-slate-700 dark:fill-slate-200 hover:fill-sky-600 dark:hover:fill-sky-300'
                    }`}
                  >
                    {row.label.length > 12 ? `${row.label.slice(0, 11)}…` : row.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Matrix Cells */}
          <g transform={`translate(${leftMargin}, ${topMargin})`}>
            {rows.map((row) => {
              const y = yScale(row.id) ?? 0;
              return studies.map((study) => {
                const x = xScale(study.id) ?? 0;
                const cell = row.cells.get(study.id) ?? null;
                const isHovered =
                  hoveredCell?.row.id === row.id && hoveredCell?.studyId === study.id;
                const isColHighlight = highlightStudyId === study.id;

                return (
                  <g
                    key={`${row.id}-${study.id}`}
                    transform={`translate(${x}, ${y})`}
                    onMouseEnter={() => setHoveredCell({ row, studyId: study.id, cell })}
                    onMouseLeave={() => setHoveredCell(null)}
                    onClick={() => {
                      if (cell) onSelectEdgeById(cell.edgeId);
                    }}
                    className={cell ? 'cursor-pointer' : 'cursor-default'}
                  >
                    <rect
                      width={cellWidth}
                      height={cellHeight}
                      rx={2}
                      fill={cell ? colorScale(cell.log2fc) : missingFill}
                      stroke={
                        isHovered
                          ? isDark
                            ? '#f8fafc'
                            : '#0f172a'
                          : isColHighlight
                          ? isDark
                            ? '#38bdf8'
                            : '#0284c7'
                          : gridStroke
                      }
                      strokeWidth={isHovered ? 1.75 : isColHighlight ? 1 : 0.75}
                    />
                    {cell && showCellValues && (
                      <text
                        x={cellWidth / 2}
                        y={cellHeight / 2}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={getCellTextColor(cell.log2fc)}
                        className="font-mono text-[9.5px] font-medium pointer-events-none"
                      >
                        {formatLog2FC(cell.log2fc)}
                      </text>
                    )}
                    {!cell && (
                      <text
                        x={cellWidth / 2}
                        y={cellHeight / 2}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="font-mono text-[9px] fill-slate-300 dark:fill-slate-700 pointer-events-none"
                      >
                        ·
                      </text>
                    )}
                    {/* Subtle purple corner triangle indicating ortholog-bridged crop DE value */}
                    {cell?.viaOrtholog && (
                      <polygon
                        points={`${cellWidth - 7},0 ${cellWidth},0 ${cellWidth},7`}
                        fill="#a855f7"
                        className="pointer-events-none"
                      />
                    )}
                  </g>
                );
              });
            })}
          </g>
        </svg>

        {/* Continuous Color Scale Legend */}
        <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div
              className="h-2 w-full rounded-xs"
              style={{
                background: `linear-gradient(to right, #0284c7, #38bdf8, ${
                  isDark ? '#1e293b' : '#f1f5f9'
                }, #fb7185, #e11d48)`,
              }}
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>-{maxScale.toFixed(1)}</span>
              <span>0.0 log2FC</span>
              <span>+{maxScale.toFixed(1)}</span>
            </div>
          </div>
          {mode === 'orthologs' && (
            <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
              <span
                className="inline-block w-2 h-2 bg-purple-500"
                style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }}
                aria-hidden="true"
              />
              <span>Ortholog</span>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Cell Readout Strip */}
      <div className="min-h-[42px] px-3 py-2 rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 text-[11px] flex items-center justify-between gap-2">
        {hoveredCell ? (
          hoveredCell.cell ? (
            <>
              <div className="min-w-0">
                <div className="font-mono text-slate-900 dark:text-slate-100 truncate">
                  {hoveredCell.studyId} → {hoveredCell.row.label}
                  {hoveredCell.cell.viaOrtholog
                    ? ` (via ${hoveredCell.cell.viaSymbol || hoveredCell.cell.viaOrtholog})`
                    : ''}
                </div>
                <div className="text-slate-500 dark:text-slate-400 truncate">
                  {hoveredCell.cell.anatomy || 'Assay'} · adj_p{' '}
                  {formatSciNumber(hoveredCell.cell.adj_p)}
                </div>
              </div>
              <div
                className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                  hoveredCell.cell.log2fc >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-sky-600 dark:text-sky-400'
                }`}
              >
                {formatLog2FC(hoveredCell.cell.log2fc)}
              </div>
            </>
          ) : (
            <div className="text-slate-500 dark:text-slate-400 font-mono truncate">
              {hoveredCell.studyId} · {hoveredCell.row.label} — no measured DE edge
            </div>
          )
        ) : (
          <div className="text-slate-500 dark:text-slate-400">
            Hover a cell to read exact stats; click a cell to inspect its edge on the graph.
          </div>
        )}
      </div>
    </div>
  );
};
