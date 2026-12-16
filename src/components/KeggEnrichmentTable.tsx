import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, Search, X } from 'lucide-react';
import {
  GraphNodeData,
  KeggEnrichmentResponse,
  KeggPathwayHit,
  SpokeGraphData,
} from '../types/graph';
import { formatSciNumber } from '../utils/graphParser';

interface KeggEnrichmentTableProps {
  graph: SpokeGraphData;
  clusterLabel: string;
  clusterStudyId?: string;
  explicitGeneIds?: string[];
  activePathwayId: string | null;
  onHighlightPathway: (pathwayId: string | null, graphNodeIds: string[]) => void;
}

type DirectionFilter = 'all' | 'up' | 'down';

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        className="bg-amber-200/80 dark:bg-amber-400/25 text-slate-950 dark:text-amber-200 rounded-xs px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const KeggEnrichmentTable: React.FC<KeggEnrichmentTableProps> = ({
  graph,
  clusterLabel,
  clusterStudyId,
  explicitGeneIds,
  activePathwayId,
  onHighlightPathway,
}) => {
  const [direction, setDirection] = useState<DirectionFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [result, setResult] = useState<KeggEnrichmentResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Reset direction filter when cluster source changes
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

  // Derive the TAIR10 AGI gene cluster to submit to KEGG REST API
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
      // Overview: all active genes (filtered by DE direction if up/down)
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
    const fetchEnrichment = async () => {
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch('/api/kegg/enrich', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ genes: agiGenes }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || `KEGG API returned HTTP ${resp.status}`);
        }
        if (!cancelled) {
          setResult(data as KeggEnrichmentResponse);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to compute KEGG pathway enrichment.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchEnrichment();
    return () => {
      cancelled = true;
    };
  }, [genesKey, refreshTick]);

  const trimmedKeyword = keyword.trim();

  const filteredPathways = useMemo(() => {
    if (!result) return [];
    if (!trimmedKeyword) return result.pathways;
    const q = trimmedKeyword.toLowerCase();
    return result.pathways.filter((pathway) => {
      const symbols = pathway.matchedGenes.map((id) => nodeMap.get(id)?.symbol || '').join(' ');
      const haystack = `${pathway.name} ${pathway.pathwayId} ${pathway.matchedGenes.join(' ')} ${symbols}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [result, trimmedKeyword, nodeMap]);

  const handleRowClick = (pathway: KeggPathwayHit) => {
    if (activePathwayId === pathway.pathwayId) {
      onHighlightPathway(null, []);
      return;
    }
    const highlightIds = new Set<string>();
    if (clusterStudyId) highlightIds.add(clusterStudyId);
    for (const agi of pathway.matchedGenes) {
      if (nodeMap.has(agi)) highlightIds.add(agi);
      const mgenes = geneHubToMgenes.get(agi) || [];
      mgenes.forEach((mg) => {
        if (nodeMap.has(mg)) highlightIds.add(mg);
      });
    }
    onHighlightPathway(pathway.pathwayId, Array.from(highlightIds));
  };

  const handleHighlightFiltered = () => {
    if (filteredPathways.length === 0) return;
    if (filteredPathways.length === 1) {
      handleRowClick(filteredPathways[0]);
      return;
    }
    const highlightIds = new Set<string>();
    if (clusterStudyId) highlightIds.add(clusterStudyId);
    for (const pathway of filteredPathways) {
      for (const agi of pathway.matchedGenes) {
        if (nodeMap.has(agi)) highlightIds.add(agi);
        const mgenes = geneHubToMgenes.get(agi) || [];
        mgenes.forEach((mg) => {
          if (nodeMap.has(mg)) highlightIds.add(mg);
        });
      }
    }
    onHighlightPathway(`kegg-filter:${trimmedKeyword}`, Array.from(highlightIds));
  };

  return (
    <div className="space-y-2.5">
      {/* Header + Direction Filter */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            KEGG Pathway Enrichment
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
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading || agiGenes.length === 0}
            className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer disabled:opacity-40"
            title="Refresh KEGG enrichment"
            aria-label="Refresh KEGG enrichment"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Table Surface */}
      <div className="rounded-md bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 overflow-hidden">
        {loading && (
          <div className="p-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 text-sky-500 dark:text-sky-400 animate-spin" />
            <span>Querying live KEGG REST API (ath)…</span>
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

        {!loading && !error && agiGenes.length > 0 && result && result.pathways.length === 0 && (
          <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400">
            No KEGG pathways annotated for the {agiGenes.length} locus ID(s) in this cluster.
          </div>
        )}

        {!loading && !error && result && result.pathways.length > 0 && (
          <>
            {/* Quick-Filter Input Bar */}
            <div className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-[#0b1220] flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="Filter pathways (e.g. MAPK, hormone, ath04016)..."
                  aria-label="Filter KEGG pathways by keyword, ID, or gene"
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded pl-6 pr-12 py-1 text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400 transition-colors"
                />
                {trimmedKeyword && (
                  <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      {filteredPathways.length}/{result.pathways.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setKeyword('')}
                      className="text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                      aria-label="Clear KEGG pathway filter"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
              {trimmedKeyword && filteredPathways.length > 0 && (
                <button
                  type="button"
                  onClick={handleHighlightFiltered}
                  className="px-2 py-1 text-[10.5px] font-medium rounded border border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-500/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="Highlight genes from all matching KEGG pathways on the graph canvas"
                >
                  Highlight
                </button>
              )}
            </div>

            {filteredPathways.length === 0 ? (
              <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                <span className="truncate">
                  No KEGG pathways match &ldquo;{trimmedKeyword}&rdquo;.
                </span>
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0"
                >
                  Clear filter
                </button>
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#0f172a] z-10">
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2 pl-3 pr-2">Pathway</th>
                      <th className="py-2 px-1.5 text-right whitespace-nowrap">Hits</th>
                      <th className="py-2 px-1.5 text-right whitespace-nowrap">Fold</th>
                      <th className="py-2 px-1.5 text-right whitespace-nowrap">FDR</th>
                      <th className="py-2 pl-1 pr-2.5 text-right w-6" aria-label="KEGG Map" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {filteredPathways.map((pathway) => {
                      const isActive = activePathwayId === pathway.pathwayId;
                      const isSig = pathway.fdr < 0.05;
                      const geneSymbols = pathway.matchedGenes
                        .map((id) => nodeMap.get(id)?.symbol || id)
                        .join(', ');

                      return (
                        <tr
                          key={pathway.pathwayId}
                          onClick={() => handleRowClick(pathway)}
                          className={`transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-sky-100/80 dark:bg-sky-900/35'
                              : trimmedKeyword
                              ? 'bg-amber-50/40 dark:bg-amber-500/5 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                          }`}
                          title={`Click to highlight ${pathway.matchedGenes.join(', ')} on the graph`}
                        >
                          <td className="py-2 pl-3 pr-2 max-w-[160px]">
                            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-tight truncate">
                              {renderHighlightedText(pathway.name, trimmedKeyword)}
                            </div>
                            <div className="mt-0.5 text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {renderHighlightedText(pathway.pathwayId, trimmedKeyword)} ·{' '}
                              {renderHighlightedText(geneSymbols, trimmedKeyword)}
                            </div>
                          </td>
                          <td className="py-2 px-1.5 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {pathway.overlapCount}/{pathway.pathwaySize}
                          </td>
                          <td className="py-2 px-1.5 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {pathway.foldEnrichment.toFixed(1)}×
                          </td>
                          <td
                            className={`py-2 px-1.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
                              isSig
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {formatSciNumber(pathway.fdr)}
                          </td>
                          <td className="py-2 pl-1 pr-2.5 text-right">
                            <a
                              href={pathway.keggUrl}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex text-slate-400 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                              title={`Open ${pathway.pathwayId} diagram on KEGG`}
                              aria-label={`Open ${pathway.pathwayId} on KEGG`}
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
            )}

            <div className="px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
              <span>
                Hypergeometric test ·{' '}
                <span className="font-mono tabular-nums">
                  {result.annotatedInputCount}/{result.inputCount}
                </span>{' '}
                mapped · N={result.backgroundSize.toLocaleString()}
              </span>
              {activePathwayId && !activePathwayId.startsWith('GO:') && (
                <button
                  type="button"
                  onClick={() => onHighlightPathway(null, [])}
                  className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0 ml-2"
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
