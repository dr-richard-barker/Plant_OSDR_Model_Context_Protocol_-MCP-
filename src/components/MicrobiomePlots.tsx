import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Database, ExternalLink, Loader2, RefreshCw, Upload } from 'lucide-react';
import {
  MicrobiomeDatasetResponse,
  MicrobiomeSampleDiversity,
  MicrobiomeTaxRank,
} from '../types/graph';
import { parseProcessedMicrobiomeTable } from '../utils/microbiomeParser';

interface MicrobiomePlotsProps {
  studyAccession: string;
  theme: 'dark' | 'light';
  onBrowseMicrobiomeStudies?: () => void;
}

type PlotTab = 'abundance' | 'diversity' | 'table';
type DiversityMetric = 'shannon' | 'simpson' | 'observedTaxa';

const TAXA_PALETTE = [
  '#0ea5e9', // sky
  '#10b981', // emerald
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#8b5cf6', // violet
  '#14b8a6', // teal
  '#ec4899', // pink
  '#84cc16', // lime
];

const RANK_LABELS: Record<MicrobiomeTaxRank, string> = {
  phylum: 'Phylum',
  class: 'Class',
  order: 'Order',
  family: 'Family',
  genus: 'Genus',
  species: 'Species',
};

function truncateSampleName(name: string, max = 14): string {
  if (name.length <= max) return name;
  return `${name.slice(0, max - 1)}…`;
}

export const MicrobiomePlots: React.FC<MicrobiomePlotsProps> = ({
  studyAccession,
  theme,
  onBrowseMicrobiomeStudies,
}) => {
  const [data, setData] = useState<MicrobiomeDatasetResponse | null>(null);
  const [selectedFilename, setSelectedFilename] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [plotTab, setPlotTab] = useState<PlotTab>('abundance');
  const [rank, setRank] = useState<MicrobiomeTaxRank>('phylum');
  const [diversityMetric, setDiversityMetric] = useState<DiversityMetric>('shannon');
  const [focusedTaxon, setFocusedTaxon] = useState<string | null>(null);

  const [hoveredSegment, setHoveredSegment] = useState<{
    sample: string;
    taxon: string;
    pct: number;
    reads?: number;
  } | null>(null);

  const [hoveredDiv, setHoveredDiv] = useState<MicrobiomeSampleDiversity | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isDark = theme === 'dark';

  // Reset selected file when switching to a different study accession
  useEffect(() => {
    setSelectedFilename('');
    setFocusedTaxon(null);
    setHoveredSegment(null);
    setHoveredDiv(null);
  }, [studyAccession]);

  // Fetch live processed microbiome data from NASA OSDR via backend proxy
  useEffect(() => {
    if (!/^OSD-\d{1,6}$/i.test(studyAccession)) {
      setData(null);
      setError(null);
      return;
    }

    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const qs = selectedFilename ? `?file=${encodeURIComponent(selectedFilename)}` : '';
        const resp = await fetch(
          `/api/osdr/microbiome/${encodeURIComponent(studyAccession)}${qs}`
        );
        const payload = await resp.json();
        if (!resp.ok) {
          throw new Error(payload?.error || `OSDR microbiome API returned HTTP ${resp.status}`);
        }
        if (!cancelled) {
          const parsed = payload as MicrobiomeDatasetResponse;
          setData(parsed);
          if (parsed.availableRanks.length > 0 && !parsed.availableRanks.includes(rank)) {
            setRank(
              parsed.availableRanks.includes('phylum')
                ? 'phylum'
                : parsed.availableRanks.includes('genus')
                ? 'genus'
                : parsed.availableRanks[0]
            );
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to load processed OSDR microbiome data.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [studyAccession, selectedFilename, refreshTick]);

  const handleLocalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      setError(null);
      const text = await file.text();
      const customInfo = {
        filename: file.name,
        pipeline: 'custom' as const,
        marker: 'Uploaded TSV',
      };
      const parsed = parseProcessedMicrobiomeTable(text, studyAccession, customInfo, [
        customInfo,
        ...(data?.availableFiles ?? []),
      ]);
      setData(parsed);
      if (parsed.availableRanks.length > 0) {
        setRank(
          parsed.availableRanks.includes('phylum') ? 'phylum' : parsed.availableRanks[0]
        );
      }
      setFocusedTaxon(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not parse uploaded microbiome TSV/CSV table.'
      );
    }
  };

  const activeRankData = useMemo(() => {
    if (!data) return null;
    return data.ranks[rank] ?? (data.availableRanks[0] ? data.ranks[data.availableRanks[0]] ?? null : null);
  }, [data, rank]);

  const diversityBySample = useMemo(() => {
    const map = new Map<string, MicrobiomeSampleDiversity>();
    data?.diversity.forEach((d) => map.set(d.sample, d));
    return map;
  }, [data]);

  const taxonColorMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!activeRankData) return map;
    let colorIdx = 0;
    for (const taxon of activeRankData.topTaxa) {
      if (taxon === 'Other') {
        map.set(taxon, isDark ? '#475569' : '#94a3b8');
      } else if (taxon === 'Unclassified') {
        map.set(taxon, isDark ? '#334155' : '#cbd5e1');
      } else {
        map.set(taxon, TAXA_PALETTE[colorIdx % TAXA_PALETTE.length]);
        colorIdx += 1;
      }
    }
    return map;
  }, [activeRankData, isDark]);

  const hasProcessedData = Boolean(data && activeRankData && activeRankData.samples.length > 0);

  // --- D3 Stacked Relative Abundance Bar Chart Geometry ---
  const abundanceChart = useMemo(() => {
    if (!activeRankData || activeRankData.samples.length === 0) return null;
    const samples = activeRankData.samples;
    const taxa = activeRankData.topTaxa;

    const leftMargin = 34;
    const rightMargin = 8;
    const topMargin = 10;
    const bottomMargin = 58;
    const barStep = samples.length <= 6 ? 42 : samples.length <= 14 ? 26 : 18;
    const plotWidth = Math.max(250, samples.length * barStep);
    const plotHeight = 148;
    const svgWidth = leftMargin + plotWidth + rightMargin;
    const svgHeight = topMargin + plotHeight + bottomMargin;

    const xScale = d3
      .scaleBand<string>()
      .domain(samples.map((s) => s.sample))
      .range([0, plotWidth])
      .paddingInner(samples.length <= 6 ? 0.34 : 0.2)
      .paddingOuter(0.1);

    const yScale = d3.scaleLinear().domain([0, 100]).range([plotHeight, 0]);

    const stackGen = d3
      .stack<{ sample: string; values: Record<string, number> }>()
      .keys(taxa)
      .value((d, key) => d.values[key] ?? 0);

    const series = stackGen(samples);

    return {
      leftMargin,
      topMargin,
      plotWidth,
      plotHeight,
      svgWidth,
      svgHeight,
      xScale,
      yScale,
      series,
      samples,
    };
  }, [activeRankData]);

  // --- D3 Alpha Diversity Chart Geometry ---
  const diversityChart = useMemo(() => {
    if (!data || data.diversity.length === 0) return null;
    const items = data.diversity;

    const leftMargin = 38;
    const rightMargin = 10;
    const topMargin = 14;
    const bottomMargin = 58;
    const barStep = items.length <= 6 ? 42 : items.length <= 14 ? 26 : 18;
    const plotWidth = Math.max(250, items.length * barStep);
    const plotHeight = 142;
    const svgWidth = leftMargin + plotWidth + rightMargin;
    const svgHeight = topMargin + plotHeight + bottomMargin;

    const getMetricValue = (d: MicrobiomeSampleDiversity) =>
      diversityMetric === 'shannon'
        ? d.shannon
        : diversityMetric === 'simpson'
        ? d.simpson
        : d.observedTaxa;

    const maxVal = d3.max(items, getMetricValue) ?? 1;
    const yMax =
      diversityMetric === 'simpson'
        ? 1.0
        : Math.max(1, maxVal * 1.15);

    const meanVal = d3.mean(items, getMetricValue) ?? 0;

    const xScale = d3
      .scaleBand<string>()
      .domain(items.map((d) => d.sample))
      .range([0, plotWidth])
      .paddingInner(items.length <= 6 ? 0.34 : 0.22)
      .paddingOuter(0.1);

    const yScale = d3.scaleLinear().domain([0, yMax]).range([plotHeight, 0]).nice(4);

    return {
      leftMargin,
      topMargin,
      plotWidth,
      plotHeight,
      svgWidth,
      svgHeight,
      xScale,
      yScale,
      meanVal,
      items,
      getMetricValue,
    };
  }, [data, diversityMetric]);

  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisStroke = isDark ? '#334155' : '#cbd5e1';

  return (
    <div className="space-y-2.5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".tsv,.csv,.txt,text/tab-separated-values,text/csv"
        onChange={handleLocalFileUpload}
        className="hidden"
      />

      {/* Section Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Processed Microbiome Data
          </h3>
          {hasProcessedData && data ? (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              <span className="font-mono tabular-nums">{data.sampleCount}</span> samples ·{' '}
              <span className="font-mono tabular-nums">{data.featureCount.toLocaleString()}</span>{' '}
              {data.pipeline === 'metagenomics' ? 'clades' : 'OTUs/ASVs'}
              {data.selectedFile?.marker ? ` · ${data.selectedFile.marker}` : ''}
            </div>
          ) : (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              NASA OSDR 16S / ITS amplicon & MetaPhlAn profiles
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap"
            title="Upload local processed taxonomy-and-counts.tsv or MetaPhlAn table"
          >
            <Upload className="w-3 h-3" />
            TSV
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
            className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer disabled:opacity-40"
            title="Refresh processed microbiome files from NASA OSDR"
            aria-label="Refresh microbiome data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Card Surface */}
      <div className="rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 overflow-hidden">
        {loading && (
          <div className="p-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 text-teal-500 dark:text-teal-400 animate-spin" />
            <span>Checking NASA OSDR processed microbiome tables for {studyAccession}…</span>
          </div>
        )}

        {error && !loading && (
          <div className="p-3.5 text-xs text-rose-700 dark:text-rose-300">{error}</div>
        )}

        {!loading && !error && !hasProcessedData && (
          <div className="p-3.5 space-y-2.5 text-xs text-slate-500 dark:text-slate-400">
            <p className="leading-relaxed">
              {data?.note ||
                `No processed 16S/ITS amplicon or MetaPhlAn taxonomy tables are published for ${studyAccession}.`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {onBrowseMicrobiomeStudies && (
                <button
                  type="button"
                  onClick={onBrowseMicrobiomeStudies}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-3 h-3" />
                  Browse OSDR Microbiome Studies
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3 h-3" />
                Upload Local TSV
              </button>
            </div>
          </div>
        )}

        {!loading && !error && hasProcessedData && data && activeRankData && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {/* Controls: File Selector (if multiple) + Plot Mode + Rank */}
            <div className="px-3 py-2 bg-white/60 dark:bg-[#0b1220] space-y-2">
              {data.availableFiles.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`mb-file-${studyAccession}`}
                    className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0"
                  >
                    Table
                  </label>
                  <select
                    id={`mb-file-${studyAccession}`}
                    value={data.selectedFile?.filename || ''}
                    onChange={(e) => setSelectedFilename(e.target.value)}
                    className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-teal-500 cursor-pointer"
                  >
                    {data.availableFiles.map((f) => (
                      <option key={f.filename} value={f.filename}>
                        {f.marker ? `[${f.marker}] ` : ''}
                        {f.filename}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                {/* Plot Tab Switcher */}
                <div className="flex items-center p-0.5 bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded">
                  {(
                    [
                      ['abundance', 'Abundance'],
                      ['diversity', 'Diversity'],
                      ['table', 'Top Taxa'],
                    ] as Array<[PlotTab, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPlotTab(id)}
                      className={`px-2 py-0.5 text-[10.5px] font-medium rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                        plotTab === id
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Rank Selector (Abundance / Table) or Diversity Metric Selector */}
                {plotTab === 'diversity' ? (
                  <select
                    value={diversityMetric}
                    onChange={(e) => setDiversityMetric(e.target.value as DiversityMetric)}
                    aria-label="Alpha diversity metric"
                    className="bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-teal-500 cursor-pointer"
                  >
                    <option value="shannon">Shannon (H&apos;)</option>
                    <option value="simpson">Simpson (1-D)</option>
                    <option value="observedTaxa">Observed Taxa</option>
                  </select>
                ) : (
                  <select
                    value={activeRankData.rank}
                    onChange={(e) => {
                      setRank(e.target.value as MicrobiomeTaxRank);
                      setFocusedTaxon(null);
                    }}
                    aria-label="Taxonomic rank"
                    className="bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-teal-500 cursor-pointer"
                  >
                    {data.availableRanks.map((r) => (
                      <option key={r} value={r}>
                        {RANK_LABELS[r]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* VIEW 1: D3 Stacked Relative Abundance Bar Chart */}
            {plotTab === 'abundance' && abundanceChart && (
              <div className="p-2.5 space-y-2.5">
                <div className="overflow-x-auto">
                  <svg
                    width={abundanceChart.svgWidth}
                    height={abundanceChart.svgHeight}
                    viewBox={`0 0 ${abundanceChart.svgWidth} ${abundanceChart.svgHeight}`}
                    className="block max-w-none select-none"
                    role="img"
                    aria-label={`Stacked relative abundance bar chart at ${RANK_LABELS[activeRankData.rank]} rank for ${studyAccession}`}
                  >
                    <g
                      transform={`translate(${abundanceChart.leftMargin}, ${abundanceChart.topMargin})`}
                    >
                      {/* Y-axis gridlines (0, 25, 50, 75, 100%) */}
                      {[0, 25, 50, 75, 100].map((tick) => {
                        const y = abundanceChart.yScale(tick);
                        return (
                          <g key={tick} transform={`translate(0, ${y})`}>
                            <line
                              x1={0}
                              x2={abundanceChart.plotWidth}
                              y1={0}
                              y2={0}
                              stroke={gridStroke}
                              strokeWidth={1}
                            />
                            <text
                              x={-5}
                              y={0}
                              textAnchor="end"
                              dominantBaseline="central"
                              className="font-mono text-[8.5px] fill-slate-500 dark:fill-slate-400"
                            >
                              {tick}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Axes */}
                      <line
                        x1={0}
                        x2={0}
                        y1={0}
                        y2={abundanceChart.plotHeight}
                        stroke={axisStroke}
                        strokeWidth={1}
                      />
                      <line
                        x1={0}
                        x2={abundanceChart.plotWidth}
                        y1={abundanceChart.plotHeight}
                        y2={abundanceChart.plotHeight}
                        stroke={axisStroke}
                        strokeWidth={1}
                      />

                      {/* Stacked Rectangles */}
                      {abundanceChart.series.map((layer) => {
                        const taxon = layer.key;
                        const fill = taxonColorMap.get(taxon) ?? '#64748b';
                        const isDimmed = Boolean(focusedTaxon && focusedTaxon !== taxon);

                        return (
                          <g key={taxon}>
                            {layer.map((pt) => {
                              const sampleName = pt.data.sample;
                              const x = abundanceChart.xScale(sampleName) ?? 0;
                              const w = abundanceChart.xScale.bandwidth();
                              const yTop = abundanceChart.yScale(pt[1]);
                              const yBot = abundanceChart.yScale(pt[0]);
                              const h = Math.max(0, yBot - yTop);
                              if (h <= 0.1) return null;

                              const pct = pt.data.values[taxon] ?? 0;
                              const isHovered =
                                hoveredSegment?.sample === sampleName &&
                                hoveredSegment?.taxon === taxon;

                              return (
                                <rect
                                  key={`${taxon}-${sampleName}`}
                                  x={x}
                                  y={yTop}
                                  width={w}
                                  height={h}
                                  fill={fill}
                                  opacity={isDimmed ? 0.2 : isHovered ? 1 : 0.92}
                                  stroke={
                                    isHovered
                                      ? isDark
                                        ? '#f8fafc'
                                        : '#0f172a'
                                      : 'none'
                                  }
                                  strokeWidth={isHovered ? 1.25 : 0}
                                  className="cursor-pointer transition-opacity"
                                  onMouseEnter={() =>
                                    setHoveredSegment({
                                      sample: sampleName,
                                      taxon,
                                      pct,
                                      reads: diversityBySample.get(sampleName)?.totalReads,
                                    })
                                  }
                                  onMouseLeave={() => setHoveredSegment(null)}
                                  onClick={() =>
                                    setFocusedTaxon((prev) => (prev === taxon ? null : taxon))
                                  }
                                />
                              );
                            })}
                          </g>
                        );
                      })}

                      {/* Sample X-axis labels */}
                      {abundanceChart.samples.map((s) => {
                        const x =
                          (abundanceChart.xScale(s.sample) ?? 0) +
                          abundanceChart.xScale.bandwidth() / 2;
                        const isHov = hoveredSegment?.sample === s.sample;
                        return (
                          <g
                            key={s.sample}
                            transform={`translate(${x}, ${abundanceChart.plotHeight + 6})`}
                          >
                            <text
                              transform="rotate(-38)"
                              textAnchor="end"
                              className={`font-mono text-[8.5px] ${
                                isHov
                                  ? 'fill-teal-600 dark:fill-teal-300 font-semibold'
                                  : 'fill-slate-500 dark:fill-slate-400'
                              }`}
                            >
                              {truncateSampleName(s.sample, 12)}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                </div>

                {/* Interactive Hover Readout */}
                <div className="min-h-[28px] px-2.5 py-1.5 rounded bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 text-[11px] flex items-center justify-between gap-2">
                  {hoveredSegment ? (
                    <>
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-slate-800 dark:text-slate-100">
                          {hoveredSegment.sample}
                        </span>
                        <span className="text-slate-400"> · </span>
                        <span className="font-medium text-teal-700 dark:text-teal-300">
                          {hoveredSegment.taxon}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white shrink-0">
                        {hoveredSegment.pct.toFixed(1)}%
                        {hoveredSegment.reads && data.pipeline !== 'metagenomics'
                          ? ` (${hoveredSegment.reads.toLocaleString()} reads)`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      Hover bars for exact % abundance; click a taxon below to isolate it.
                    </span>
                  )}
                </div>

                {/* Interactive Taxa Legend */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px]">
                  {activeRankData.topTaxa.map((taxon) => {
                    const color = taxonColorMap.get(taxon) ?? '#64748b';
                    const isFocused = focusedTaxon === taxon;
                    const stat = activeRankData.meanAbundance.find((m) => m.taxon === taxon);
                    return (
                      <button
                        key={taxon}
                        type="button"
                        onClick={() => setFocusedTaxon((prev) => (prev === taxon ? null : taxon))}
                        className={`flex items-center gap-1.5 transition-opacity cursor-pointer max-w-[165px] ${
                          focusedTaxon && !isFocused ? 'opacity-35' : 'opacity-100'
                        }`}
                        title={
                          stat
                            ? `${taxon} — Mean ${stat.meanPct.toFixed(1)}%, Max ${stat.maxPct.toFixed(1)}%`
                            : taxon
                        }
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: color }}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${
                            isFocused
                              ? 'text-slate-950 dark:text-white font-semibold underline underline-offset-2'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {taxon}
                        </span>
                        {stat && (
                          <span className="font-mono tabular-nums text-[9.5px] text-slate-400">
                            {stat.meanPct.toFixed(0)}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* VIEW 2: D3 Alpha Diversity Chart */}
            {plotTab === 'diversity' && diversityChart && (
              <div className="p-2.5 space-y-2.5">
                <div className="overflow-x-auto">
                  <svg
                    width={diversityChart.svgWidth}
                    height={diversityChart.svgHeight}
                    viewBox={`0 0 ${diversityChart.svgWidth} ${diversityChart.svgHeight}`}
                    className="block max-w-none select-none"
                    role="img"
                    aria-label={`Alpha diversity chart for ${studyAccession}`}
                  >
                    <g
                      transform={`translate(${diversityChart.leftMargin}, ${diversityChart.topMargin})`}
                    >
                      {/* Y-axis ticks */}
                      {diversityChart.yScale.ticks(4).map((tick) => {
                        const y = diversityChart.yScale(tick);
                        return (
                          <g key={tick} transform={`translate(0, ${y})`}>
                            <line
                              x1={0}
                              x2={diversityChart.plotWidth}
                              y1={0}
                              y2={0}
                              stroke={gridStroke}
                              strokeWidth={1}
                            />
                            <text
                              x={-5}
                              y={0}
                              textAnchor="end"
                              dominantBaseline="central"
                              className="font-mono text-[8.5px] fill-slate-500 dark:fill-slate-400"
                            >
                              {diversityMetric === 'observedTaxa'
                                ? Math.round(tick)
                                : tick.toFixed(1)}
                            </text>
                          </g>
                        );
                      })}

                      {/* Axes */}
                      <line
                        x1={0}
                        x2={0}
                        y1={0}
                        y2={diversityChart.plotHeight}
                        stroke={axisStroke}
                        strokeWidth={1}
                      />
                      <line
                        x1={0}
                        x2={diversityChart.plotWidth}
                        y1={diversityChart.plotHeight}
                        y2={diversityChart.plotHeight}
                        stroke={axisStroke}
                        strokeWidth={1}
                      />

                      {/* Mean dashed reference line */}
                      <g transform={`translate(0, ${diversityChart.yScale(diversityChart.meanVal)})`}>
                        <line
                          x1={0}
                          x2={diversityChart.plotWidth}
                          y1={0}
                          y2={0}
                          stroke={isDark ? '#f59e0b' : '#d97706'}
                          strokeWidth={1}
                          strokeDasharray="3,2.5"
                          opacity={0.85}
                        />
                        <text
                          x={diversityChart.plotWidth - 2}
                          y={-4}
                          textAnchor="end"
                          className="font-mono text-[8.5px] fill-amber-600 dark:fill-amber-400"
                        >
                          Mean:{' '}
                          {diversityMetric === 'observedTaxa'
                            ? Math.round(diversityChart.meanVal)
                            : diversityChart.meanVal.toFixed(2)}
                        </text>
                      </g>

                      {/* Bars */}
                      {diversityChart.items.map((item) => {
                        const val = diversityChart.getMetricValue(item);
                        const x = diversityChart.xScale(item.sample) ?? 0;
                        const w = diversityChart.xScale.bandwidth();
                        const y = diversityChart.yScale(val);
                        const h = Math.max(1, diversityChart.plotHeight - y);
                        const isHov = hoveredDiv?.sample === item.sample;

                        return (
                          <g
                            key={item.sample}
                            onMouseEnter={() => setHoveredDiv(item)}
                            onMouseLeave={() => setHoveredDiv(null)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={x}
                              y={y}
                              width={w}
                              height={h}
                              rx={2}
                              fill={isHov ? '#0ea5e9' : isDark ? '#14b8a6' : '#0d9488'}
                              opacity={isHov ? 1 : 0.86}
                            />
                            <g
                              transform={`translate(${x + w / 2}, ${
                                diversityChart.plotHeight + 6
                              })`}
                            >
                              <text
                                transform="rotate(-38)"
                                textAnchor="end"
                                className={`font-mono text-[8.5px] ${
                                  isHov
                                    ? 'fill-sky-600 dark:fill-sky-300 font-semibold'
                                    : 'fill-slate-500 dark:fill-slate-400'
                                }`}
                              >
                                {truncateSampleName(item.sample, 12)}
                              </text>
                            </g>
                          </g>
                        );
                      })}
                    </g>
                  </svg>
                </div>

                {/* Diversity Hover Readout */}
                <div className="min-h-[28px] px-2.5 py-1.5 rounded bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 text-[11px] flex items-center justify-between gap-2">
                  {hoveredDiv ? (
                    <>
                      <span className="font-mono text-slate-800 dark:text-slate-100 truncate">
                        {hoveredDiv.sample}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                        H&apos;={hoveredDiv.shannon.toFixed(2)} · 1-D={hoveredDiv.simpson.toFixed(2)}{' '}
                        · {hoveredDiv.observedTaxa} taxa
                      </span>
                    </>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      Hover a sample bar to inspect Shannon H&apos;, Simpson 1-D, and richness.
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* VIEW 3: Top Taxa Summary Table */}
            {plotTab === 'table' && (
              <div className="max-h-56 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#0f172a] z-10">
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2 pl-3 pr-2">{RANK_LABELS[activeRankData.rank]}</th>
                      <th className="py-2 px-1.5 text-right whitespace-nowrap">Mean %</th>
                      <th className="py-2 px-1.5 text-right whitespace-nowrap">Max %</th>
                      <th className="py-2 pl-1.5 pr-3 text-right whitespace-nowrap">Prev %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {activeRankData.meanAbundance.map((row) => {
                      const dotColor = taxonColorMap.get(row.taxon);
                      return (
                        <tr
                          key={row.taxon}
                          className="hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                        >
                          <td className="py-1.5 pl-3 pr-2 max-w-[175px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{
                                  backgroundColor: dotColor ?? (isDark ? '#475569' : '#94a3b8'),
                                }}
                                aria-hidden="true"
                              />
                              <span className="text-xs text-slate-900 dark:text-slate-100 truncate">
                                {row.taxon}
                              </span>
                            </div>
                          </td>
                          <td className="py-1.5 px-1.5 text-right font-mono text-[11px] tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {row.meanPct.toFixed(1)}%
                          </td>
                          <td className="py-1.5 px-1.5 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.maxPct.toFixed(1)}%
                          </td>
                          <td className="py-1.5 pl-1.5 pr-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.prevalencePct.toFixed(0)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Footer Source / Note */}
            <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-400">
              <span className="truncate" title={data.note || data.selectedFile?.filename}>
                {data.note || data.selectedFile?.filename}
              </span>
              {data.selectedFile?.downloadUrl && (
                <a
                  href={data.selectedFile.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline shrink-0"
                  title="Download source processed table from NASA OSDR"
                >
                  <span>OSDR TSV</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
