import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import {
  GoAspect,
  GoEnrichmentResponse,
  GoTermHit,
  GraphNodeData,
  SpokeGraphData,
} from '../types/graph';
import { formatSciNumber } from '../utils/graphParser';
import { GoEnrichmentBarChart } from './GoEnrichmentBarChart';

interface GoEnrichmentTableProps {
  graph: SpokeGraphData;
  theme: 'dark' | 'light';
  clusterLabel: string;
  clusterStudyId?: string;
  explicitGeneIds?: string[];
  aspect?: GoAspect;
  onAspectChange?: (aspect: GoAspect) => void;
  activeTermId: string | null;
  onHighlightTerm: (termId: string | null, graphNodeIds: string[]) => void;
}

type DirectionFilter = 'all' | 'up' | 'down';

const GO_CATEGORY_META: Record<GoAspect, { label: string; shortLabel: string }> = {
  'GO:BP': { label: 'Biological Process', shortLabel: 'GO:BP' },
  'GO:MF': { label: 'Molecular Function', shortLabel: 'GO:MF' },
  'GO:CC': { label: 'Cellular Component', shortLabel: 'GO:CC' },
};

export const GoEnrichmentTable: React.FC<GoEnrichmentTableProps> = ({
  graph,
  theme,
  clusterLabel,
  clusterStudyId,
  explicitGeneIds,
  aspect: controlledAspect,
  onAspectChange,
  activeTermId,
  onHighlightTerm,
}) => {
  const [localAspect, setLocalAspect] = useState<GoAspect>('GO:BP');
  const aspect = controlledAspect ?? localAspect;
  const handleAspectChange = (next: GoAspect) => {
    setLocalAspect(next);
    onAspectChange?.(next);
  };
  const [direction, setDirection] = useState<DirectionFilter>('all');
  const [showChart, setShowChart] = useState(true);
  const [result, setResult] = useState<GoEnrichmentResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Reset direction filter when the inspected cluster changes
  useEffect(() => {
    setDirection('all');
  }, [clusterStudyId, clusterLabel]);

  // Build lookups for TAIR10 Gene hubs and crop MGene ortholog mappings
  const { nodeMap, mgeneToGeneHub, geneHubToMgenes } = useMemo(() => {
    const nMap = new Map<string, GraphNodeData>();
    graph.nodes.forEach((n) => nMap.set(n.id, n));

    const m2g = new Map<string, string>();
    const g2m = new Map<string, string[]>();
    for (const edge of graph.edges) {
      if (edge.relation === 'IS_ORTHOLOG_OF_MGtG') {
        m2g.set(edge.source, edge.target);
        if (!g2m.has(edge.target)) g2m.set(edge.target, []);
        g2m.get(edge.target)!.push(edge.source);
      }
    }
    return { nodeMap: nMap, mgeneToGeneHub: m2g, geneHubToMgenes: g2m };
  }, [graph.nodes, graph.edges]);

  // Derive the TAIR10 AGI gene cluster (including crop MGene ortholog hubs)
  const { agiGenes, mappedViaOrthologCount } = useMemo(() => {
    const agiSet = new Set<string>();
    let orthoCount = 0;

    const addNodeAsAgi = (nodeId: string) => {
      const node = nodeMap.get(nodeId);
      if (!node) return;
      if (node.layer === 'Gene' && /^AT[1-5MC]G\d{5}$/i.test(node.id)) {
        agiSet.add(node.id.toUpperCase());
      } else if (node.layer === 'MGene') {
        const hub = mgeneToGeneHub.get(node.id);
        if (hub && /^AT[1-5MC]G\d{5}$/i.test(hub)) {
          agiSet.add(hub.toUpperCase());
          orthoCount += 1;
        }
      }
    };

    if (explicitGeneIds && explicitGeneIds.length > 0) {
      if (direction === 'all') {
        explicitGeneIds.forEach(addNodeAsAgi);
      } else {
        const explicitSet = new Set(explicitGeneIds);
        graph.edges.forEach((edge) => {
          if (edge.relation !== 'MEASURED_DE' || typeof edge.log2fc !== 'number') return;
          if (!explicitSet.has(edge.target)) return;
          if (direction === 'up' && edge.log2fc > 0) addNodeAsAgi(edge.target);
          if (direction === 'down' && edge.log2fc < 0) addNodeAsAgi(edge.target);
        });
      }
    } else if (clusterStudyId) {
      graph.edges.forEach((edge) => {
        if (edge.source !== clusterStudyId || edge.relation !== 'MEASURED_DE') return;
        if (direction === 'up' && (edge.log2fc ?? 0) <= 0) return;
        if (direction === 'down' && (edge.log2fc ?? 0) >= 0) return;
        addNodeAsAgi(edge.target);
      });
    } else {
      if (direction === 'all') {
        graph.nodes.forEach((n) => {
          if (n.layer === 'Gene' || n.layer === 'MGene') addNodeAsAgi(n.id);
        });
      } else {
        graph.edges.forEach((edge) => {
          if (edge.relation !== 'MEASURED_DE' || typeof edge.log2fc !== 'number') return;
          if (direction === 'up' && edge.log2fc > 0) addNodeAsAgi(edge.target);
          if (direction === 'down' && edge.log2fc < 0) addNodeAsAgi(edge.target);
        });
      }
    }

    return {
      agiGenes: Array.from(agiSet).sort(),
      mappedViaOrthologCount: orthoCount,
    };
  }, [graph.nodes, graph.edges, nodeMap, mgeneToGeneHub, clusterStudyId, explicitGeneIds, direction]);

  const genesKey = agiGenes.join(',');

  useEffect(() => {
    if (agiGenes.length === 0) {
      setResult(null);
      setError(null);
      return;
    }

    let cancelled = false;
    const fetchGoEnrichment = async () => {
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch('/api/go/enrich', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ genes: agiGenes, aspect }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || `${aspect} API returned HTTP ${resp.status}`);
        }
        if (!cancelled) {
          setResult(data as GoEnrichmentResponse);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : `Unable to compute Gene Ontology (${GO_CATEGORY_META[aspect].label}) enrichment.`
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchGoEnrichment();
    return () => {
      cancelled = true;
    };
  }, [genesKey, aspect, refreshTick]);

  const handleRowClick = (term: GoTermHit) => {
    if (activeTermId === term.goId) {
      onHighlightTerm(null, []);
      return;
    }
    const highlightIds = new Set<string>();
    if (clusterStudyId) highlightIds.add(clusterStudyId);
    for (const agi of term.matchedGenes) {
      if (nodeMap.has(agi)) highlightIds.add(agi);
      const mgenes = geneHubToMgenes.get(agi) || [];
      mgenes.forEach((mg) => {
        if (nodeMap.has(mg)) highlightIds.add(mg);
      });
    }
    onHighlightTerm(term.goId, Array.from(highlightIds));
  };

  const activeCategory = GO_CATEGORY_META[aspect];

  return (
    <div className="space-y-2.5">
      {/* Header + Category Dropdown & Direction Filter */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Gene Ontology Enrichment
            </h3>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {clusterLabel} ·{' '}
              <span className="font-mono tabular-nums">{agiGenes.length} TAIR10 loci</span>
              {mappedViaOrthologCount > 0 ? ' (incl. orthologs)' : ''}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded">
              {(['all', 'up', 'down'] as DirectionFilter[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDirection(mode)}
                  className={`px-1.5 py-0.5 text-[10.5px] font-medium rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                    direction === mode
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {mode === 'all' ? 'All' : mode === 'up' ? 'Up' : 'Down'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowChart((prev) => !prev)}
              className={`p-1 rounded transition-colors cursor-pointer ${
                showChart
                  ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15'
                  : 'text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
              title={showChart ? 'Hide -log10(p) bar chart' : 'Show -log10(p) bar chart'}
              aria-label={showChart ? 'Hide -log10(p) bar chart' : 'Show -log10(p) bar chart'}
              aria-pressed={showChart}
            >
              <BarChart3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              disabled={loading || agiGenes.length === 0}
              className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer disabled:opacity-40"
              title={`Refresh ${activeCategory.shortLabel} enrichment`}
              aria-label={`Refresh ${activeCategory.shortLabel} enrichment`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* GO Ontology Category Dropdown */}
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`go-aspect-${clusterStudyId || 'cluster'}`}
            className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0"
          >
            Category
          </label>
          <select
            id={`go-aspect-${clusterStudyId || 'cluster'}`}
            value={aspect}
            onChange={(e) => handleAspectChange(e.target.value as GoAspect)}
            aria-label="Gene Ontology category filter"
            className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 dark:focus:border-emerald-400 cursor-pointer"
          >
            <option value="GO:BP">Biological Process (GO:BP)</option>
            <option value="GO:MF">Molecular Function (GO:MF)</option>
            <option value="GO:CC">Cellular Component (GO:CC)</option>
          </select>
        </div>
      </div>

      {/* Table Surface */}
      <div className="rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 overflow-hidden">
        {loading && (
          <div className="p-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 animate-spin" />
            <span>Querying live {activeCategory.shortLabel} enrichment (TAIR10)…</span>
          </div>
        )}

        {error && !loading && (
          <div className="p-3.5 text-xs text-rose-700 dark:text-rose-300">{error}</div>
        )}

        {!loading && !error && agiGenes.length === 0 && (
          <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400">
            No TAIR10 or ortholog-mapped genes match the selected cluster filter.
          </div>
        )}

        {!loading && !error && agiGenes.length > 0 && result && result.terms.length === 0 && (
          <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400">
            No enriched GO {activeCategory.label} terms found for the {agiGenes.length} locus ID(s).
          </div>
        )}

        {!loading && !error && result && result.terms.length > 0 && (
          <>
            {showChart && (
              <GoEnrichmentBarChart
                terms={result.terms}
                nodeMap={nodeMap}
                theme={theme}
                aspect={aspect}
                activeTermId={activeTermId}
                onSelectTerm={handleRowClick}
              />
            )}
            <div className="max-h-64 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-[#0f172a] z-10">
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 pl-3 pr-2">GO {activeCategory.label}</th>
                    <th className="py-2 px-1.5 text-right whitespace-nowrap">Hits</th>
                    <th className="py-2 px-1.5 text-right whitespace-nowrap">Fold</th>
                    <th className="py-2 px-1.5 text-right whitespace-nowrap">FDR</th>
                    <th className="py-2 pl-1 pr-2.5 text-right w-6" aria-label="AmiGO Term" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {result.terms.map((term) => {
                    const isActive = activeTermId === term.goId;
                    const isSig = term.fdr < 0.05;
                    const geneSymbols = term.matchedGenes
                      .map((id) => nodeMap.get(id)?.symbol || id)
                      .join(', ');

                    return (
                      <tr
                        key={term.goId}
                        onClick={() => handleRowClick(term)}
                        className={`transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-emerald-100/80 dark:bg-emerald-900/35'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        }`}
                        title={
                          term.description
                            ? `${term.goId}: ${term.description} — Click to highlight ${term.matchedGenes.join(', ')}`
                            : `Click to highlight ${term.matchedGenes.join(', ')} on the graph`
                        }
                      >
                        <td className="py-2 pl-3 pr-2 max-w-[165px]">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-tight truncate">
                            {term.name}
                          </div>
                          <div className="mt-0.5 text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {term.goId} · {geneSymbols}
                          </div>
                        </td>
                        <td className="py-2 px-1.5 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {term.overlapCount}/{term.termSize}
                        </td>
                        <td className="py-2 px-1.5 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {term.foldEnrichment.toFixed(1)}×
                        </td>
                        <td
                          className={`py-2 px-1.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
                            isSig
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatSciNumber(term.fdr)}
                        </td>
                        <td className="py-2 pl-1 pr-2.5 text-right">
                          <a
                            href={term.amigoUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-300 transition-colors"
                            title={`Inspect ${term.goId} on AmiGO 2`}
                            aria-label={`Inspect ${term.goId} on AmiGO 2`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
              <span>
                {result.source} ·{' '}
                <span className="font-mono tabular-nums">
                  {result.annotatedInputCount}/{result.inputCount}
                </span>{' '}
                mapped · N={result.backgroundSize.toLocaleString()}
              </span>
              {activeTermId && activeTermId.startsWith('GO:') && (
                <button
                  type="button"
                  onClick={() => onHighlightTerm(null, [])}
                  className="text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer shrink-0 ml-2"
                >
                  Clear
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
