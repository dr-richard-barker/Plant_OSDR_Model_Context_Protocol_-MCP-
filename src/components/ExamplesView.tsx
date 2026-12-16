import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  FileCode2,
  FileImage,
  FileText,
  Loader2,
  Maximize2,
  Package,
  X,
} from 'lucide-react';
import { CURATED_EXAMPLES, CuratedExample } from '../data/exampleGraphs';
import { GraphNodeData, NodeLayer, SpokeGraphData } from '../types/graph';
import { formatLog2FC } from '../utils/graphParser';
import {
  computePublicationLayout,
  downloadAllExamplesBundle,
  downloadExampleBriefMarkdown,
  downloadExampleJson,
  downloadPublicationPng,
  downloadPublicationSvg,
  FigurePaletteMode,
  getFigurePalette,
} from '../utils/publicationGraphRenderer';

interface ExamplesViewProps {
  onOpenExampleInExplorer: (graph: SpokeGraphData, exampleTitle: string) => void;
}

function renderInteractiveGlyph(
  layer: NodeLayer,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  stroke: string
) {
  const r = size / 2;
  switch (layer) {
    case 'Study':
      return (
        <rect
          x={cx - r}
          y={cy - r * 0.78}
          width={size}
          height={size * 0.78}
          rx={3}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.2}
        />
      );
    case 'Anatomy': {
      const pts: string[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
      }
      return (
        <polygon
          points={pts.join(' ')}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      );
    }
    case 'Factor': {
      const pts = `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
      return (
        <polygon
          points={pts}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      );
    }
    case 'MGene': {
      const pts = `${cx},${cy - r} ${cx + r},${cy + r * 0.85} ${cx - r},${cy + r * 0.85}`;
      return (
        <polygon
          points={pts}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      );
    }
    case 'Gene':
    default:
      return <circle cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} strokeWidth={1.2} />;
  }
}

interface PublicationFigureProps {
  example: CuratedExample;
  paletteMode: FigurePaletteMode;
  onExpand?: () => void;
}

const PublicationFigure: React.FC<PublicationFigureProps> = ({
  example,
  paletteMode,
  onExpand,
}) => {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const layout = useMemo(
    () => computePublicationLayout(example, paletteMode),
    [example, paletteMode]
  );
  const palette = useMemo(() => getFigurePalette(paletteMode), [paletteMode]);
  const highlightSet = useMemo(
    () => new Set(example.highlightNodeIds || []),
    [example.highlightNodeIds]
  );

  const connectedToHovered = useMemo(() => {
    if (!hoveredNodeId) return null;
    const nodeIds = new Set<string>([hoveredNodeId]);
    const edgeIds = new Set<string>();
    for (const e of example.graph.edges) {
      if (e.source === hoveredNodeId || e.target === hoveredNodeId) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        nodeIds.add(e.target);
      }
    }
    return { nodeIds, edgeIds };
  }, [hoveredNodeId, example.graph.edges]);

  const hoveredNode: GraphNodeData | null = useMemo(() => {
    if (!hoveredNodeId) return null;
    return example.graph.nodes.find((n) => n.id === hoveredNodeId) ?? null;
  }, [hoveredNodeId, example.graph.nodes]);

  const hoveredDeSummary = useMemo(() => {
    if (!hoveredNodeId) return '';
    const relEdges = example.graph.edges.filter(
      (e) =>
        (e.source === hoveredNodeId || e.target === hoveredNodeId) &&
        e.relation === 'MEASURED_DE' &&
        typeof e.log2fc === 'number'
    );
    if (relEdges.length === 0) return '';
    return relEdges
      .slice(0, 3)
      .map((e) => {
        const peer = e.source === hoveredNodeId ? e.target : e.source;
        return `${peer}: ${formatLog2FC(e.log2fc)}`;
      })
      .join(' · ');
  }, [hoveredNodeId, example.graph.edges]);

  const arrowColors = useMemo(() => {
    const map = new Map<string, string>();
    for (const pe of layout.edges) {
      const key = pe.arrowColor.toLowerCase();
      if (!map.has(key)) {
        map.set(key, `fig-${example.number}-${paletteMode}-arr-${map.size}`);
      }
    }
    return map;
  }, [layout.edges, example.number, paletteMode]);

  const legendEdgeItems = useMemo(
    () =>
      [
        {
          label: 'DE Upregulated (+log2FC)',
          color: palette.edgeColors.deUp,
          show: layout.activeRelations.has('MEASURED_DE'),
        },
        {
          label: 'DE Downregulated (−log2FC)',
          color: palette.edgeColors.deDown,
          show: layout.activeRelations.has('MEASURED_DE'),
        },
        {
          label: 'Ortholog (% id)',
          color: palette.edgeColors.ortholog,
          dash: '3,3',
          show: layout.activeRelations.has('IS_ORTHOLOG_OF_MGtG'),
        },
        {
          label: 'Assayed Anatomy (SpA)',
          color: palette.edgeColors.anatomy,
          show: layout.activeRelations.has('PERFORMED_ON_SpA'),
        },
        {
          label: 'Experimental Factor (SeF)',
          color: palette.edgeColors.factor,
          dash: '5,3',
          show: layout.activeRelations.has('EXPOSED_TO_SeF'),
        },
      ].filter((item) => item.show),
    [palette, layout.activeRelations]
  );

  const metaLine = `${example.category}  ·  ${example.graph.nodes.length} nodes  ·  ${example.graph.edges.length} directed edges  ·  SPOKE-Plant-GeneLab FAIR`;

  return (
    <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden bg-white dark:bg-[#0b1220]">
      <div className="relative">
        {onExpand && (
          <button
            type="button"
            onClick={onExpand}
            title="Inspect publication figure full-screen"
            aria-label={`Inspect Figure ${example.number} full-screen`}
            className={`absolute top-3 right-3 z-10 flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
              paletteMode === 'print'
                ? 'bg-white/95 border-slate-300 text-slate-700 hover:border-slate-500 hover:text-slate-950'
                : 'bg-[#0f172a]/90 border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
            Enlarge
          </button>
        )}

        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Figure ${example.number}: ${example.title}`}
        >
          <defs>
            {Array.from(arrowColors.entries()).map(([color, id]) => (
              <marker
                key={id}
                id={id}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={color} />
              </marker>
            ))}
          </defs>

          <rect x={0} y={0} width={layout.width} height={layout.height} fill={palette.bg} />

          {/* Publication Figure Header */}
          <rect x={0} y={0} width={layout.width} height={layout.headerHeight} fill={palette.headerBg} />
          <line
            x1={0}
            y1={layout.headerHeight}
            x2={layout.width}
            y2={layout.headerHeight}
            stroke={palette.subtleBorder}
            strokeWidth={1}
          />
          <text
            x={32}
            y={28}
            fontSize={15}
            fontWeight={700}
            fill={palette.title}
            className="font-sans"
          >
            {`Figure ${Number(example.number)}. ${example.title}`}
          </text>
          <text
            x={32}
            y={48}
            fontSize={10.5}
            fill={palette.muted}
            className="font-mono"
          >
            {metaLine}
          </text>

          {/* Column Headers */}
          {layout.columns.map((col) => {
            const cx = col.x + col.w / 2;
            const y = layout.headerHeight + 22;
            return (
              <g key={col.key}>
                <text
                  x={cx}
                  y={y}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={700}
                  fill={palette.title}
                  className="font-sans"
                >
                  {col.title}
                </text>
                <text
                  x={cx}
                  y={y + 14}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill={palette.muted}
                  className="font-mono"
                >
                  {col.subtitle}
                </text>
                <line
                  x1={col.x}
                  y1={y + 21}
                  x2={col.x + col.w}
                  y2={y + 21}
                  stroke={palette.subtleBorder}
                  strokeWidth={1}
                />
              </g>
            );
          })}

          {/* Directed Edges */}
          <g>
            {layout.edges.map((pe) => {
              const markerId = arrowColors.get(pe.arrowColor.toLowerCase());
              const isDimmed = connectedToHovered && !connectedToHovered.edgeIds.has(pe.edge.id);
              const isFocused = connectedToHovered && connectedToHovered.edgeIds.has(pe.edge.id);
              return (
                <path
                  key={pe.edge.id}
                  d={pe.d}
                  fill="none"
                  stroke={pe.stroke}
                  strokeWidth={isFocused ? pe.strokeWidth + 0.8 : pe.strokeWidth}
                  strokeOpacity={isDimmed ? 0.14 : isFocused ? 1 : paletteMode === 'dark' ? 0.8 : 0.84}
                  strokeDasharray={pe.dashArray}
                  markerEnd={markerId ? `url(#${markerId})` : undefined}
                  style={{ transition: 'opacity 140ms ease' }}
                />
              );
            })}
          </g>

          {/* Edge Quantitative Callout Labels */}
          <g>
            {layout.edges.map((pe) => {
              if (!pe.label) return null;
              const bw = Math.max(36, pe.label.length * 6.4 + 10);
              const isDimmed = connectedToHovered && !connectedToHovered.edgeIds.has(pe.edge.id);
              return (
                <g
                  key={`lbl-${pe.edge.id}`}
                  opacity={isDimmed ? 0.16 : 1}
                  style={{ transition: 'opacity 140ms ease' }}
                >
                  <rect
                    x={pe.labelX - bw / 2}
                    y={pe.labelY - 8.5}
                    width={bw}
                    height={17}
                    rx={3.5}
                    fill={palette.badgeBg}
                    stroke={pe.stroke}
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                  <text
                    x={pe.labelX}
                    y={pe.labelY + 3.2}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={600}
                    fill={pe.stroke}
                    className="font-mono"
                  >
                    {pe.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Human-Readable Node Cards */}
          <g>
            {layout.nodes.map((pn) => {
              const lc = palette.layerColors[pn.node.layer];
              const isKey = highlightSet.has(pn.node.id);
              const isHovered = hoveredNodeId === pn.node.id;
              const isDimmed = connectedToHovered && !connectedToHovered.nodeIds.has(pn.node.id);
              return (
                <g
                  key={pn.node.id}
                  opacity={isDimmed ? 0.25 : 1}
                  onMouseEnter={() => setHoveredNodeId(pn.node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  className="cursor-pointer"
                  style={{ transition: 'opacity 140ms ease' }}
                >
                  <rect
                    x={pn.x}
                    y={pn.y}
                    width={pn.w}
                    height={pn.h}
                    rx={6}
                    fill={isHovered || isKey ? lc.softBg : palette.surface}
                    stroke={isHovered || isKey ? lc.fill : palette.border}
                    strokeWidth={isHovered ? 2.2 : isKey ? 1.6 : 1.1}
                  />
                  {renderInteractiveGlyph(
                    pn.node.layer,
                    pn.x + 18,
                    pn.cy,
                    14,
                    lc.fill,
                    lc.stroke
                  )}
                  <text
                    x={pn.x + 34}
                    y={pn.y + 18.5}
                    fontSize={11.5}
                    fontWeight={600}
                    fill={palette.title}
                    className="font-sans"
                  >
                    {pn.primaryText}
                  </text>
                  <text
                    x={pn.x + 34}
                    y={pn.y + 33.5}
                    fontSize={9.5}
                    fill={palette.muted}
                    className="font-mono"
                  >
                    {pn.secondaryText}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Publication Legend Bar */}
          <rect
            x={0}
            y={layout.legendY}
            width={layout.width}
            height={layout.legendHeight}
            fill={palette.headerBg}
          />
          <line
            x1={0}
            y1={layout.legendY}
            x2={layout.width}
            y2={layout.legendY}
            stroke={palette.subtleBorder}
            strokeWidth={1}
          />

          {/* Node Layer Key */}
          {(() => {
            let lx = 32;
            const ly = layout.legendY + 22;
            return layout.activeLayers.map((layer) => {
              const lc = palette.layerColors[layer];
              const label =
                layer === 'Study'
                  ? 'OSDR Study'
                  : layer === 'Anatomy'
                  ? 'Anatomy (PO)'
                  : layer === 'Factor'
                  ? 'Factor (PECO)'
                  : layer === 'Gene'
                  ? 'TAIR10 Gene'
                  : 'Crop MGene';
              const cur = lx;
              lx += label.length * 6.3 + 30;
              return (
                <g key={`leg-node-${layer}`}>
                  {renderInteractiveGlyph(layer, cur + 6, ly - 3, 10, lc.fill, lc.stroke)}
                  <text x={cur + 16} y={ly} fontSize={10} fontWeight={500} fill={palette.body}>
                    {label}
                  </text>
                </g>
              );
            });
          })()}

          {/* Edge Relation Key */}
          {(() => {
            let ex = 32;
            const ly = layout.legendY + 42;
            return legendEdgeItems.map((item) => {
              const cur = ex;
              ex += item.label.length * 5.7 + 44;
              return (
                <g key={`leg-edge-${item.label}`}>
                  <line
                    x1={cur}
                    y1={ly - 3.5}
                    x2={cur + 22}
                    y2={ly - 3.5}
                    stroke={item.color}
                    strokeWidth={2}
                    strokeDasharray={item.dash}
                  />
                  <text x={cur + 28} y={ly} fontSize={10} fill={palette.muted}>
                    {item.label}
                  </text>
                </g>
              );
            });
          })()}

          <text
            x={layout.width - 32}
            y={layout.legendY + 42}
            textAnchor="end"
            fontSize={9}
            fill={palette.muted}
            className="font-mono"
          >
            NASA OSDR · PO · PECO · TAIR10
          </text>
        </svg>
      </div>

      {/* Interactive Node Hover Readout Strip */}
      <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0f172a] text-xs flex items-center justify-between gap-4 min-h-[34px]">
        {hoveredNode ? (
          <>
            <div className="min-w-0 truncate text-slate-700 dark:text-slate-300">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {hoveredNode.id}
              </span>
              {hoveredNode.symbol ? (
                <span className="ml-1.5 font-medium text-slate-800 dark:text-slate-200">
                  ({hoveredNode.symbol})
                </span>
              ) : null}
              <span className="mx-1.5 text-slate-400">·</span>
              <span>{hoveredNode.name || hoveredNode.description}</span>
            </div>
            {hoveredDeSummary && (
              <span className="font-mono tabular-nums text-[11px] text-sky-700 dark:text-sky-300 shrink-0">
                {hoveredDeSummary}
              </span>
            )}
          </>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            Hover any node in the figure above to trace its directed connections and inspect CURIE details.
          </span>
        )}
      </div>
    </div>
  );
};

export const ExamplesView: React.FC<ExamplesViewProps> = ({
  onOpenExampleInExplorer,
}) => {
  const [figureMode, setFigureMode] = useState<FigurePaletteMode>('print');
  const [activeId, setActiveId] = useState<string>(CURATED_EXAMPLES[0].id);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [expandedExample, setExpandedExample] = useState<CuratedExample | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const sections = CURATED_EXAMPLES.map((ex) => document.getElementById(ex.id)).filter(
      (el): el is HTMLElement => el !== null
    );
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        root: container,
        rootMargin: '-12% 0px -65% 0px',
        threshold: [0.1, 0.25, 0.5],
      }
    );

    sections.forEach((sec) => observer.observe(sec));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!expandedExample) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpandedExample(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedExample]);

  const scrollToExample = (id: string) => {
    setActiveId(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDownloadPng = async (example: CuratedExample) => {
    const key = `${example.id}-png`;
    setDownloadingKey(key);
    try {
      await downloadPublicationPng(example, figureMode, 3);
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-slate-50 dark:bg-[#0f172a]">
      {/* Left Navigation Rail (Table of Contents + Export Controls) */}
      <aside className="w-64 xl:w-72 shrink-0 hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#1e293b] overflow-y-auto">
        <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-700/80 space-y-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Research Examples
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Six curated spaceflight questions with publication-ready figures and FAIR graphs.
            </p>
          </div>

          {/* Figure Palette Switch: Journal Print (White) vs Screen Dark */}
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Figure Export Style
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-md">
              <button
                type="button"
                onClick={() => setFigureMode('print')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  figureMode === 'print'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Journal White
              </button>
              <button
                type="button"
                onClick={() => setFigureMode('dark')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  figureMode === 'dark'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Dark Screen
              </button>
            </div>
          </div>
        </div>

        {/* 6 Examples Quick Jump */}
        <nav aria-label="Curated research examples" className="flex-1 px-3 py-3 space-y-1">
          {CURATED_EXAMPLES.map((ex) => {
            const isActive = activeId === ex.id;
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => scrollToExample(ex.id)}
                className={`w-full text-left px-3 py-2.5 rounded-md transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-200'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-sky-600 dark:text-sky-400 shrink-0">
                    {ex.number}.
                  </span>
                  <span className="text-xs font-medium truncate">{ex.shortTitle}</span>
                </div>
                <div className="pl-6 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {ex.graph.nodes.length} nodes · {ex.graph.edges.length} edges
                </div>
              </button>
            );
          })}
        </nav>

        {/* Download All Bundle */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
          <button
            type="button"
            onClick={() => downloadAllExamplesBundle(CURATED_EXAMPLES)}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Package className="w-3.5 h-3.5" />
            Download All 6 Graphs (JSON)
          </button>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            Figures default to crisp white print background for manuscripts, posters, and slides.
          </p>
        </div>
      </aside>

      {/* Main Scrollable Publication Gallery */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto scroll-smooth">
        <div className="max-w-5xl mx-auto px-6 sm:px-10 py-10 space-y-14">
          {/* Page Header */}
          <header className="pb-8 border-b border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                Curated Multi-Omics Showcase · 6 Publication-Ready Knowledge Graphs · NASA OSDR &amp; OBO FAIR
              </div>
              <div className="flex items-center gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => setFigureMode((m) => (m === 'print' ? 'dark' : 'print'))}
                  className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  Figure: {figureMode === 'print' ? 'Journal White' : 'Dark Screen'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadAllExamplesBundle(CURATED_EXAMPLES)}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Package className="w-3.5 h-3.5" />
                  All 6 JSON
                </button>
              </div>
            </div>

            <h2
              className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 max-w-3xl"
              style={{ textWrap: 'balance' }}
            >
              Six Core Space Biology Questions Answered with SPOKE-Plant-GeneLab
            </h2>

            <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              Scroll through six pre-built knowledge graph case studies spanning cross-hardware
              microgravity transcriptomics, Arabidopsis-to-tomato crop orthology, KEGG and Gene
              Ontology enrichment, organ-resolved Plant Ontology anatomy, live NASA OSDR
              microbiome shifts, and end-to-end FAIR reporting. Every figure is formatted for human
              readers with clear semantic columns, non-overlapping fold-change annotations, and
              one-click downloads in vector SVG, 300-DPI PNG, FAIR JSON, and Markdown.
            </p>

            {/* Mobile / Tablet Quick Jump Links */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs lg:hidden">
              {CURATED_EXAMPLES.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => scrollToExample(ex.id)}
                  className="text-sky-700 dark:text-sky-400 hover:underline font-medium cursor-pointer whitespace-nowrap"
                >
                  {ex.number}. {ex.shortTitle}
                </button>
              ))}
            </div>
          </header>

          {/* 6 Scrollable Publication Case Studies */}
          <div className="space-y-16 pb-16">
            {CURATED_EXAMPLES.map((example) => {
              const isPngBusy = downloadingKey === `${example.id}-png`;
              return (
                <article
                  key={example.id}
                  id={example.id}
                  className="scroll-mt-8 pb-14 border-b border-slate-200 dark:border-slate-800 last:border-b-0 space-y-6"
                >
                  {/* Editorial Metadata Line (Unboxed, Zero-Pill) */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span className="font-semibold text-sky-700 dark:text-sky-400">
                        Figure {example.number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        {example.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{example.graph.nodes.length} nodes</span>
                      <span aria-hidden="true">·</span>
                      <span>{example.graph.edges.length} directed edges</span>
                    </div>

                    <h3
                      className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
                      style={{ textWrap: 'balance' }}
                    >
                      {example.number}. {example.title}
                    </h3>
                  </div>

                  {/* Research Question Box (Clean 1px hairline border, no thick left bar) */}
                  <div className="p-4 sm:p-5 rounded-lg bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 space-y-2">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Research Question
                    </div>
                    <p className="text-sm sm:text-[15px] font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                      {example.question}
                    </p>
                  </div>

                  {/* Narrative Context & Interpretation (Readable 2-column prose on desktop) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Experimental Rationale
                      </div>
                      <p>{example.rationale}</p>
                    </div>
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Biological Takeaway
                      </div>
                      <p>{example.interpretation}</p>
                    </div>
                  </div>

                  {/* Publication-Ready Interactive Figure */}
                  <div className="space-y-2.5">
                    <PublicationFigure
                      example={example}
                      paletteMode={figureMode}
                      onExpand={() => setExpandedExample(example)}
                    />
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {example.figureCaption}
                    </p>
                  </div>

                  {/* Quantitative Findings Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                    {example.findings.map((finding) => (
                      <div
                        key={finding.label}
                        className="p-3.5 rounded-md bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 space-y-1"
                      >
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {finding.label}
                        </div>
                        <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {finding.value}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                          {finding.detail}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Download & Open in Explorer Action Bar */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenExampleInExplorer(
                            example.graph,
                            `Example ${example.number}: ${example.shortTitle}`
                          )
                        }
                        className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        Open in Interactive Explorer
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadPublicationSvg(example, figureMode)}
                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                        title="Download editable publication vector SVG figure"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download SVG
                      </button>

                      <button
                        type="button"
                        disabled={isPngBusy}
                        onClick={() => handleDownloadPng(example)}
                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                        title="Download 300-DPI (3×) publication PNG raster figure"
                      >
                        {isPngBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileImage className="w-3.5 h-3.5" />
                        )}
                        PNG (300 DPI)
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadExampleJson(example)}
                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                        title="Download FAIR graph.json (compatible with Load graph.json)"
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                        FAIR JSON
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadExampleBriefMarkdown(example)}
                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-800 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
                        title="Download manuscript figure brief and quantitative tables in Markdown"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Brief (.md)
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Next step: {example.workflowTip}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </div>

      {/* Full-Screen Publication Figure Lightbox */}
      {expandedExample && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Figure ${expandedExample.number} full-screen preview`}
          onClick={() => setExpandedExample(null)}
        >
          <div
            className="w-full max-w-6xl max-h-[92vh] bg-white dark:bg-[#1e293b] border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-mono text-sky-600 dark:text-sky-400">
                  Figure {expandedExample.number} · {expandedExample.category}
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {expandedExample.title}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFigureMode((m) => (m === 'print' ? 'dark' : 'print'))}
                  className="px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {figureMode === 'print' ? 'Journal White' : 'Dark Screen'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadPublicationSvg(expandedExample, figureMode)}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-slate-200 hover:border-sky-500 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadPng(expandedExample)}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 font-semibold cursor-pointer whitespace-nowrap"
                >
                  <FileImage className="w-3.5 h-3.5" />
                  PNG (300 DPI)
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedExample(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded cursor-pointer"
                  aria-label="Close full-screen preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100 dark:bg-[#0b1220]">
              <PublicationFigure example={expandedExample} paletteMode={figureMode} />
              <p className="mt-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-4xl">
                {expandedExample.figureCaption}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
