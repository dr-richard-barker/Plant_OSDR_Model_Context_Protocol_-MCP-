import React, { useMemo } from 'react';
import {
  ArrowRight,
  Crosshair,
  Database,
  ExternalLink,
  FileCode2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  EDGE_RELATION_META,
  GoAspect,
  GraphEdgeData,
  GraphNodeData,
  LAYER_CONFIGS,
  NodeLayer,
  SpokeGraphData,
} from '../types/graph';
import { formatLog2FC, formatSciNumber } from '../utils/graphParser';
import { ExpressionHeatmap } from './ExpressionHeatmap';
import { KeggEnrichmentTable } from './KeggEnrichmentTable';
import { GoEnrichmentTable } from './GoEnrichmentTable';
import { MicrobiomePlots } from './MicrobiomePlots';

interface DetailInspectorProps {
  graph: SpokeGraphData;
  theme: 'dark' | 'light';
  selectedNode: GraphNodeData | null;
  selectedEdge: GraphEdgeData | null;
  focusedNodeId: string | null;
  syncingStudyId: string | null;
  selectedClusterGeneIds: string[];
  clusterLabel: string;
  isManualCluster: boolean;
  activePathwayId: string | null;
  goAspect: GoAspect;
  onGoAspectChange: (aspect: GoAspect) => void;
  exportingReport: 'json' | 'md' | null;
  onExportReport: (format: 'json' | 'md') => void;
  onHighlightPathway: (pathwayId: string | null, graphNodeIds: string[]) => void;
  onClearClusterSelection?: () => void;
  onSelectNodeById: (id: string) => void;
  onSelectEdgeById: (id: string) => void;
  onClearSelection: () => void;
  onFocusNodeNeighborhood: (nodeId: string | null) => void;
  onOpenStudyManager: (accession?: string) => void;
  onOpenMicrobiomeCatalog?: () => void;
  onSyncStudyFromOsdr: (accession: string) => void;
  onRemoveStudy: (accession: string) => void;
  onRemoveStudyMetadataField: (accession: string, fieldKey: string) => void;
  onResetToStarter?: () => void;
  isCustomDataset: boolean;
}

export const DetailInspector: React.FC<DetailInspectorProps> = ({
  graph,
  theme,
  selectedNode,
  selectedEdge,
  focusedNodeId,
  syncingStudyId,
  selectedClusterGeneIds,
  clusterLabel,
  isManualCluster,
  activePathwayId,
  goAspect,
  onGoAspectChange,
  exportingReport,
  onExportReport,
  onHighlightPathway,
  onClearClusterSelection,
  onSelectNodeById,
  onSelectEdgeById,
  onClearSelection,
  onFocusNodeNeighborhood,
  onOpenStudyManager,
  onOpenMicrobiomeCatalog,
  onSyncStudyFromOsdr,
  onRemoveStudy,
  onRemoveStudyMetadataField,
  onResetToStarter,
  isCustomDataset,
}) => {
  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNodeData>();
    graph.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph.nodes]);

  const studies = useMemo(() => graph.nodes.filter((n) => n.layer === 'Study'), [graph.nodes]);

  const topDeEdges = useMemo(() => {
    return graph.edges
      .filter((e) => e.relation === 'MEASURED_DE' && typeof e.log2fc === 'number')
      .sort((a, b) => Math.abs(b.log2fc ?? 0) - Math.abs(a.log2fc ?? 0))
      .slice(0, 8);
  }, [graph.edges]);

  const incidentEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graph.edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id);
  }, [graph.edges, selectedNode]);

  const layerSummary = useMemo(() => {
    const counts: Record<NodeLayer, number> = {
      Study: 0,
      Anatomy: 0,
      Factor: 0,
      Gene: 0,
      MGene: 0,
    };
    graph.nodes.forEach((n) => {
      counts[n.layer] += 1;
    });
    return counts;
  }, [graph.nodes]);

  const reportFooter = (scopeHint: string) => (
    <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-[#0f172a]/90 flex items-center justify-between gap-2 shrink-0">
      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={scopeHint}>
        {scopeHint}
      </span>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={exportingReport !== null}
          onClick={() => onExportReport('md')}
          className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          title="Download Markdown summary report of this neighborhood and KEGG/GO enrichment"
        >
          {exportingReport === 'md' ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <FileText className="w-3 h-3" />
          )}
          MD
        </button>
        <button
          type="button"
          disabled={exportingReport !== null}
          onClick={() => onExportReport('json')}
          className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1e293b] text-slate-700 dark:text-slate-200 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          title="Download structured JSON report of this neighborhood and KEGG/GO enrichment"
        >
          {exportingReport === 'json' ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <FileCode2 className="w-3 h-3" />
          )}
          JSON
        </button>
      </div>
    </div>
  );

  // --- NODE INSPECTOR ---
  if (selectedNode) {
    const cfg = LAYER_CONFIGS[selectedNode.layer];
    const isFocused = focusedNodeId === selectedNode.id;
    const isStudy = selectedNode.layer === 'Study';
    const isSyncing = syncingStudyId === selectedNode.id;

    const deEdges = incidentEdges.filter((e) => e.relation === 'MEASURED_DE');
    const orthoEdges = incidentEdges.filter((e) => e.relation === 'IS_ORTHOLOG_OF_MGtG');
    const contextEdges = incidentEdges.filter(
      (e) => e.relation === 'PERFORMED_ON_SpA' || e.relation === 'EXPOSED_TO_SeF'
    );

    const metadataRows: Array<{ label: string; value: string; removable: boolean; fieldKey: string }> =
      [];
    if (selectedNode.curie) {
      metadataRows.push({
        label: 'Ontology CURIE',
        value: selectedNode.curie,
        removable: false,
        fieldKey: 'curie',
      });
    }
    if (selectedNode.ontology) {
      metadataRows.push({
        label: 'Authority',
        value: selectedNode.ontology,
        removable: false,
        fieldKey: 'ontology',
      });
    }
    if (selectedNode.organism) {
      metadataRows.push({
        label: 'Organism',
        value: selectedNode.organism,
        removable: isStudy,
        fieldKey: 'Organism',
      });
    }
    if (selectedNode.taxon_id) {
      metadataRows.push({
        label: 'NCBI Taxon',
        value: selectedNode.taxon_id,
        removable: isStudy,
        fieldKey: 'NCBI Taxon',
      });
    }
    if (selectedNode.mission) {
      metadataRows.push({
        label: 'Mission',
        value: selectedNode.mission,
        removable: isStudy,
        fieldKey: 'Mission',
      });
    }
    if (selectedNode.hardware) {
      metadataRows.push({
        label: 'Flight Hardware',
        value: selectedNode.hardware,
        removable: isStudy,
        fieldKey: 'Flight Hardware',
      });
    }
    if (selectedNode.assay) {
      metadataRows.push({
        label: 'Assay Technology',
        value: selectedNode.assay,
        removable: isStudy,
        fieldKey: 'Assay Technology',
      });
    }
    if (selectedNode.metadata) {
      for (const [k, v] of Object.entries(selectedNode.metadata)) {
        if (v !== undefined && v !== '') {
          metadataRows.push({
            label: k.replace(/_/g, ' '),
            value: String(v),
            removable: isStudy,
            fieldKey: k,
          });
        }
      }
    }

    return (
      <aside className="w-[360px] xl:w-[400px] shrink-0 bg-white dark:bg-[#1e293b] border-l border-slate-200 dark:border-slate-700/80 flex flex-col h-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span style={{ color: cfg.color }} aria-hidden="true">
                {cfg.shapeGlyph}
              </span>
              <span className="font-medium text-slate-700 dark:text-slate-300">{cfg.label}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-500 dark:text-slate-400 truncate">
                {selectedNode.curie}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tracking-tight break-words">
              {selectedNode.id}
              {selectedNode.symbol ? (
                <span className="ml-2 text-sm font-sans font-normal text-slate-600 dark:text-slate-300">
                  ({selectedNode.symbol})
                </span>
              ) : null}
            </h2>
            {selectedNode.name && (
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-snug">
                {selectedNode.name}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClearSelection}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer shrink-0"
            aria-label="Close detail view"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onFocusNodeNeighborhood(isFocused ? null : selectedNode.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                isFocused
                  ? 'bg-sky-50 dark:bg-sky-500/20 border-sky-500 dark:border-sky-400 text-sky-700 dark:text-sky-200'
                  : 'bg-slate-50 dark:bg-[#0f172a] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              {isFocused ? 'Release Neighborhood' : 'Focus Neighborhood'}
            </button>
            {selectedNode.external_url && (
              <a
                href={selectedNode.external_url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-400 dark:hover:border-slate-500 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                External Record
              </a>
            )}
            {isStudy && (
              <>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => onSyncStudyFromOsdr(selectedNode.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-500/20 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {isSyncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Sync OSDR API
                </button>
                <button
                  type="button"
                  onClick={() => onOpenStudyManager(selectedNode.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" />
                  Edit Metadata
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveStudy(selectedNode.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Study
                </button>
              </>
            )}
          </div>

          {selectedNode.description && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Description
                </h3>
                {isStudy && (
                  <button
                    type="button"
                    onClick={() => onRemoveStudyMetadataField(selectedNode.id, 'Description')}
                    className="text-[11px] text-slate-500 hover:text-rose-600 dark:hover:text-rose-300 cursor-pointer"
                    title="Remove description metadata"
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {selectedNode.description}
              </p>
            </div>
          )}

          {/* Metadata Table */}
          {metadataRows.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Metadata & Identifiers
                </h3>
                {isStudy && (
                  <button
                    type="button"
                    onClick={() => onOpenStudyManager(selectedNode.id)}
                    className="text-[11px] text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer"
                  >
                    Add / toggle fields
                  </button>
                )}
              </div>
              <dl className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                {metadataRows.map((row) => (
                  <div
                    key={row.fieldKey}
                    className="py-2 flex items-baseline justify-between gap-3 text-xs group"
                  >
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</dt>
                    <dd className="text-slate-800 dark:text-slate-200 font-mono text-right break-words flex items-baseline gap-2 min-w-0 justify-end">
                      <span className="break-words">{row.value}</span>
                      {row.removable && (
                        <button
                          type="button"
                          onClick={() => onRemoveStudyMetadataField(selectedNode.id, row.fieldKey)}
                          className="text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-300 opacity-70 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                          title={`Remove ${row.label}`}
                          aria-label={`Remove ${row.label}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {/* Processed Microbiome Data Plots (prioritized at top for microbiome studies without DE edges) */}
          {isStudy && deEdges.length === 0 && (
            <MicrobiomePlots
              studyAccession={selectedNode.id}
              theme={theme}
              onBrowseMicrobiomeStudies={onOpenMicrobiomeCatalog}
            />
          )}

          {/* Cross-Study D3 Expression Heatmap for Study, Gene, or MGene nodes */}
          {(isStudy || selectedNode.layer === 'Gene' || selectedNode.layer === 'MGene') && (
            <ExpressionHeatmap
              graph={graph}
              theme={theme}
              highlightStudyId={isStudy ? selectedNode.id : undefined}
              filterGeneIds={
                selectedNode.layer === 'Gene' || selectedNode.layer === 'MGene'
                  ? [
                      selectedNode.id,
                      ...orthoEdges.map((e) =>
                        e.source === selectedNode.id ? e.target : e.source
                      ),
                    ]
                  : undefined
              }
              title={
                isStudy
                  ? `Cross-Study Expression Comparison (${selectedNode.id})`
                  : `Cross-Study Expression (${selectedNode.symbol || selectedNode.id})`
              }
              onSelectEdgeById={onSelectEdgeById}
              onSelectNodeById={onSelectNodeById}
            />
          )}

          {/* Live KEGG Pathway & GO Biological Process Enrichment Tables */}
          {isStudy && (
            <>
              <KeggEnrichmentTable
                graph={graph}
                clusterLabel={`${selectedNode.id} DE Cluster`}
                clusterStudyId={selectedNode.id}
                activePathwayId={activePathwayId}
                onHighlightPathway={onHighlightPathway}
              />
              <GoEnrichmentTable
                graph={graph}
                theme={theme}
                clusterLabel={`${selectedNode.id} DE Cluster`}
                clusterStudyId={selectedNode.id}
                aspect={goAspect}
                onAspectChange={onGoAspectChange}
                activeTermId={activePathwayId}
                onHighlightTerm={onHighlightPathway}
              />
              {deEdges.length > 0 && (
                <MicrobiomePlots
                  studyAccession={selectedNode.id}
                  theme={theme}
                  onBrowseMicrobiomeStudies={onOpenMicrobiomeCatalog}
                />
              )}
            </>
          )}
          {(selectedNode.layer === 'Gene' || selectedNode.layer === 'MGene') && (
            <>
              <KeggEnrichmentTable
                graph={graph}
                clusterLabel={`${selectedNode.symbol || selectedNode.id} Pathways`}
                explicitGeneIds={[
                  selectedNode.id,
                  ...orthoEdges.map((e) => (e.source === selectedNode.id ? e.target : e.source)),
                ]}
                activePathwayId={activePathwayId}
                onHighlightPathway={onHighlightPathway}
              />
              <GoEnrichmentTable
                graph={graph}
                theme={theme}
                clusterLabel={`${selectedNode.symbol || selectedNode.id} GO Terms`}
                explicitGeneIds={[
                  selectedNode.id,
                  ...orthoEdges.map((e) => (e.source === selectedNode.id ? e.target : e.source)),
                ]}
                aspect={goAspect}
                onAspectChange={onGoAspectChange}
                activeTermId={activePathwayId}
                onHighlightTerm={onHighlightPathway}
              />
            </>
          )}

          {/* Differential Expression Edges */}
          {deEdges.length > 0 && (
            <div>
              <div className="flex items-baseline justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Differential Expression (MEASURED_DE)
                </h3>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {deEdges.length} edges
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                {deEdges
                  .slice()
                  .sort((a, b) => Math.abs(b.log2fc ?? 0) - Math.abs(a.log2fc ?? 0))
                  .map((edge) => {
                    const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
                    const otherNode = nodeMap.get(otherId);
                    const isUp = (edge.log2fc ?? 0) >= 0;
                    return (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => onSelectEdgeById(edge.id)}
                        className="w-full py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                            {otherId}
                            {otherNode?.symbol ? ` (${otherNode.symbol})` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {edge.anatomy || edge.contrast || 'Differential expression'}
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div
                            className={`text-xs font-semibold ${
                              isUp
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-sky-600 dark:text-sky-400'
                            }`}
                          >
                            {isUp ? '▲ ' : '▼ '}
                            {formatLog2FC(edge.log2fc)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            p={formatSciNumber(edge.adj_p)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Orthology Mappings */}
          {orthoEdges.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Cross-Species Orthology (IS_ORTHOLOG_OF_MGtG)
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                {orthoEdges.map((edge) => {
                  const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
                  const otherNode = nodeMap.get(otherId);
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => onSelectEdgeById(edge.id)}
                      className="w-full py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-purple-700 dark:text-purple-300 truncate">
                          {otherId}
                          {otherNode?.symbol ? ` (${otherNode.symbol})` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {otherNode?.organism || edge.orthology_source || 'Ortholog hub'}
                        </div>
                      </div>
                      {edge.sequence_identity !== undefined && (
                        <div className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                          {edge.sequence_identity.toFixed(1)}% id
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Anatomy & Factor Links */}
          {contextEdges.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Assayed Anatomies & Experimental Factors
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                {contextEdges.map((edge) => {
                  const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
                  const otherNode = nodeMap.get(otherId);
                  const otherCfg = otherNode ? LAYER_CONFIGS[otherNode.layer] : null;
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => onSelectNodeById(otherId)}
                      className="w-full py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs">
                          {otherCfg && (
                            <span style={{ color: otherCfg.color }} aria-hidden="true">
                              {otherCfg.shapeGlyph}
                            </span>
                          )}
                          <span className="font-mono text-slate-900 dark:text-slate-100 truncate">
                            {otherId}
                          </span>
                        </div>
                        {otherNode?.name && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {otherNode.name}
                          </div>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        {EDGE_RELATION_META[edge.relation].shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {reportFooter(`Export ${selectedNode.id} neighborhood`)}
      </aside>
    );
  }

  // --- EDGE INSPECTOR ---
  if (selectedEdge) {
    const srcNode = nodeMap.get(selectedEdge.source);
    const tgtNode = nodeMap.get(selectedEdge.target);
    const relMeta = EDGE_RELATION_META[selectedEdge.relation];
    const isDe = selectedEdge.relation === 'MEASURED_DE';
    const isUp = (selectedEdge.log2fc ?? 0) >= 0;
    const fcMagnitudePct = Math.min(100, (Math.abs(selectedEdge.log2fc ?? 0) / 4) * 100);

    return (
      <aside className="w-[360px] xl:w-[400px] shrink-0 bg-white dark:bg-[#1e293b] border-l border-slate-200 dark:border-slate-700/80 flex flex-col h-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span>Directed Edge</span>
              <span aria-hidden="true"> · </span>
              <span style={{ color: relMeta.color }} className="font-mono font-medium">
                {selectedEdge.relation}
              </span>
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
              {relMeta.shortLabel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClearSelection}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer shrink-0"
            aria-label="Close detail view"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Source -> Target interactive endpoints */}
          <div className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-md p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => onSelectNodeById(selectedEdge.source)}
              className="w-full text-left hover:text-sky-600 dark:hover:text-sky-300 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Source · {srcNode?.layer ?? 'Node'}
              </div>
              <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {selectedEdge.source}
                {srcNode?.name ? ` — ${srcNode.name}` : ''}
              </div>
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <span>{selectedEdge.relation}</span>
            </div>
            <button
              type="button"
              onClick={() => onSelectNodeById(selectedEdge.target)}
              className="w-full text-left hover:text-sky-600 dark:hover:text-sky-300 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Target · {tgtNode?.layer ?? 'Node'}
              </div>
              <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {selectedEdge.target}
                {tgtNode?.symbol
                  ? ` (${tgtNode.symbol})`
                  : tgtNode?.name
                  ? ` — ${tgtNode.name}`
                  : ''}
              </div>
            </button>
          </div>

          {/* Differential Expression Stats */}
          {isDe && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-md p-3.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    log2 Fold Change
                  </div>
                  <div
                    className={`mt-1 text-2xl font-mono font-semibold tabular-nums ${
                      isUp ? 'text-rose-600 dark:text-rose-400' : 'text-sky-600 dark:text-sky-400'
                    }`}
                  >
                    {formatLog2FC(selectedEdge.log2fc)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {isUp ? '▲ Upregulated' : '▼ Downregulated'}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-md p-3.5">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Adjusted p-value
                  </div>
                  <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatSciNumber(selectedEdge.adj_p)}
                  </div>
                  <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                    {(selectedEdge.adj_p ?? 1) < 0.05 ? 'Significant (FDR < 0.05)' : 'Nominal'}
                  </div>
                </div>
              </div>

              {/* Magnitude Bar */}
              <div>
                <div className="flex justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1">
                  <span>Effect magnitude (|log2FC|)</span>
                  <span className="tabular-nums">
                    {Math.abs(selectedEdge.log2fc ?? 0).toFixed(2)} / 4.00
                  </span>
                </div>
                <div className="h-1.5 bg-slate-200 dark:bg-[#0f172a] rounded overflow-hidden">
                  <div
                    className={`h-full ${isUp ? 'bg-rose-500 dark:bg-rose-400' : 'bg-sky-500 dark:bg-sky-400'}`}
                    style={{ width: `${fcMagnitudePct}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Edge Attributes Table */}
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
              Edge Properties
            </h3>
            <dl className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
              {selectedEdge.contrast && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Contrast</dt>
                  <dd className="text-slate-800 dark:text-slate-200 text-right">
                    {selectedEdge.contrast}
                  </dd>
                </div>
              )}
              {selectedEdge.anatomy && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Assayed Anatomy</dt>
                  <dd className="text-slate-800 dark:text-slate-200 font-mono text-right">
                    {selectedEdge.anatomy}
                    {selectedEdge.anatomy_curie ? ` (${selectedEdge.anatomy_curie})` : ''}
                  </dd>
                </div>
              )}
              {selectedEdge.base_mean !== undefined && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Base Mean Counts</dt>
                  <dd className="text-slate-800 dark:text-slate-200 font-mono tabular-nums text-right">
                    {selectedEdge.base_mean.toFixed(1)}
                  </dd>
                </div>
              )}
              {selectedEdge.hardware && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Hardware</dt>
                  <dd className="text-slate-800 dark:text-slate-200 text-right">
                    {selectedEdge.hardware}
                  </dd>
                </div>
              )}
              {selectedEdge.duration && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Exposure Duration</dt>
                  <dd className="text-slate-800 dark:text-slate-200 font-mono text-right">
                    {selectedEdge.duration}
                  </dd>
                </div>
              )}
              {selectedEdge.orthology_source && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">
                    Orthology Pipeline
                  </dt>
                  <dd className="text-slate-800 dark:text-slate-200 text-right">
                    {selectedEdge.orthology_source}
                  </dd>
                </div>
              )}
              {selectedEdge.sequence_identity !== undefined && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Sequence Identity</dt>
                  <dd className="text-purple-700 dark:text-purple-300 font-mono tabular-nums text-right">
                    {selectedEdge.sequence_identity.toFixed(1)}%
                  </dd>
                </div>
              )}
              {selectedEdge.ortholog_type && (
                <div className="py-2 flex items-baseline justify-between gap-4 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400 shrink-0">Ortholog Type</dt>
                  <dd className="text-slate-800 dark:text-slate-200 font-mono text-right">
                    {selectedEdge.ortholog_type}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {selectedEdge.notes && (
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Biological Context
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {selectedEdge.notes}
              </p>
            </div>
          )}
        </div>
        {reportFooter(`Export ${selectedEdge.source} → ${selectedEdge.target} report`)}
      </aside>
    );
  }

  // --- DEFAULT GRAPH OVERVIEW INSPECTOR ---
  return (
    <aside className="w-[360px] xl:w-[400px] shrink-0 bg-white dark:bg-[#1e293b] border-l border-slate-200 dark:border-slate-700/80 flex flex-col h-full overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Graph Inspector
          </h2>
          {isCustomDataset && onResetToStarter && (
            <button
              type="button"
              onClick={onResetToStarter}
              className="flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Restore Starter
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate" title={graph.source}>
          {graph.name} · {graph.nodes.length} nodes · {graph.edges.length} edges
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Click any node or directed edge on the canvas to inspect ontology CURIEs, NASA OSDR study
          metadata, differential expression statistics, and cross-species ortholog links.
        </p>

        {/* Layer Inventory */}
        <div>
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Knowledge Graph Layers
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
            {(['Study', 'Anatomy', 'Factor', 'Gene', 'MGene'] as NodeLayer[]).map((layer) => {
              const cfg = LAYER_CONFIGS[layer];
              return (
                <div key={layer} className="py-2 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span style={{ color: cfg.color }} aria-hidden="true">
                      {cfg.shapeGlyph}
                    </span>
                    <span className="text-slate-800 dark:text-slate-200 font-medium">
                      {cfg.label}
                    </span>
                    <span className="text-slate-500 truncate">{cfg.shortDesc}</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 ml-2">
                    {layerSummary[layer]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Studies Quick-Jump & Management */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              NASA OSDR Studies ({studies.length})
            </h3>
            <div className="flex items-center gap-2.5 shrink-0">
              {onOpenMicrobiomeCatalog && (
                <button
                  type="button"
                  onClick={onOpenMicrobiomeCatalog}
                  className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer whitespace-nowrap"
                >
                  Microbiome
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenStudyManager()}
                className="flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add / Manage
              </button>
            </div>
          </div>
          {studies.length === 0 ? (
            <div className="py-4 border-y border-slate-200 dark:border-slate-700/70 text-xs text-slate-500 dark:text-slate-400 text-center">
              No studies loaded. Open the OSDR catalog to add studies.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
              {studies.map((study) => (
                <div
                  key={study.id}
                  className="py-2 flex items-start justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors group"
                >
                  <button
                    type="button"
                    onClick={() => onSelectNodeById(study.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
                        {study.id}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {study.organism || 'OSDR study'}
                      </span>
                    </div>
                    {study.name && (
                      <div className="text-xs text-slate-700 dark:text-slate-300 mt-0.5 line-clamp-1">
                        {study.name}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveStudy(study.id)}
                    className="p-1 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-300 opacity-60 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                    title={`Remove ${study.id} from graph`}
                    aria-label={`Remove ${study.id} from graph`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* D3 Cross-Study Gene Expression Heatmap */}
        <ExpressionHeatmap
          graph={graph}
          theme={theme}
          filterGeneIds={selectedClusterGeneIds.length > 0 ? selectedClusterGeneIds : undefined}
          title={
            selectedClusterGeneIds.length > 0
              ? `Cluster Expression Heatmap (${selectedClusterGeneIds.length} genes)`
              : 'Cross-Study Expression Heatmap (log2FC)'
          }
          onSelectEdgeById={onSelectEdgeById}
          onSelectNodeById={onSelectNodeById}
        />

        {/* KEGG Pathway & GO Biological Process Enrichment Tables for Active / Selected Gene Cluster */}
        <div className="space-y-5">
          <KeggEnrichmentTable
            graph={graph}
            clusterLabel={clusterLabel}
            explicitGeneIds={selectedClusterGeneIds.length > 0 ? selectedClusterGeneIds : undefined}
            activePathwayId={activePathwayId}
            onHighlightPathway={onHighlightPathway}
          />
          <GoEnrichmentTable
            graph={graph}
            theme={theme}
            clusterLabel={clusterLabel}
            explicitGeneIds={selectedClusterGeneIds.length > 0 ? selectedClusterGeneIds : undefined}
            aspect={goAspect}
            onAspectChange={onGoAspectChange}
            activeTermId={activePathwayId}
            onHighlightTerm={onHighlightPathway}
          />
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              Tip: Shift-click or Shift-drag multiple genes on the canvas to enrich a custom cluster.
            </span>
            {isManualCluster && onClearClusterSelection && (
              <button
                type="button"
                onClick={onClearClusterSelection}
                className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0"
              >
                Reset cluster
              </button>
            )}
          </div>
        </div>

        {/* Top Differential Expression Signals */}
        {topDeEdges.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
              Top Differential Expression (|log2FC|)
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
              {topDeEdges.map((edge) => {
                const targetNode = nodeMap.get(edge.target);
                const isUp = (edge.log2fc ?? 0) >= 0;
                return (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => onSelectEdgeById(edge.id)}
                    className="w-full py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                        {edge.source} → {edge.target}
                        {targetNode?.symbol ? ` (${targetNode.symbol})` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {edge.anatomy || 'Assay'} · adj_p {formatSciNumber(edge.adj_p)}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                        isUp
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-sky-600 dark:text-sky-400'
                      }`}
                    >
                      {formatLog2FC(edge.log2fc)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {reportFooter(`Export ${clusterLabel.toLowerCase()} report`)}
    </aside>
  );
};
