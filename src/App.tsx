import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Database,
  Download,
  Moon,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { STARTER_GRAPH } from './data/starterGraph';
import {
  AiQueryResult,
  GoAspect,
  GraphEdgeData,
  GraphLayoutType,
  GraphNodeData,
  NodeLayer,
  OsdrCatalogEntry,
  OsdrStudyMetadata,
  SpokeGraphData,
} from './types/graph';
import { parseUploadedGraphJson } from './utils/graphParser';
import {
  buildSummaryReport,
  formatSummaryReportMarkdown,
  triggerFileDownload,
} from './utils/exportSummaryReport';
import {
  clearAllStudyMetadata,
  removeStudiesFromGraph,
  removeStudyMetadataField,
  upsertStudyFromOsdr,
  UpsertStudyOptions,
} from './utils/osdrGraphMutator';
import { GraphCanvas, GraphCanvasHandle } from './components/GraphCanvas';
import { DetailInspector } from './components/DetailInspector';
import { GeminiAssistantBar } from './components/GeminiAssistantBar';
import {
  CatalogFilterTab,
  OsdrStudyManagerModal,
} from './components/OsdrStudyManagerModal';
import { ExamplesView } from './components/ExamplesView';

const THEME_STORAGE_KEY = 'spoke-plant-genelab-theme';

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return 'dark';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'explorer' | 'examples'>('explorer');
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [graph, setGraph] = useState<SpokeGraphData>(STARTER_GRAPH);
  const [isCustomDataset, setIsCustomDataset] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchCount, setSearchMatchCount] = useState<number | null>(null);
  const [layerFilter, setLayerFilter] = useState<NodeLayer | 'ALL'>('ALL');
  const [layoutType, setLayoutType] = useState<GraphLayoutType>('layered');

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiResult, setAiResult] = useState<AiQueryResult | null>(null);
  const [activePathwayId, setActivePathwayId] = useState<string | null>(null);
  const [pathwayHighlightIds, setPathwayHighlightIds] = useState<string[] | null>(null);
  const [multiSelectedGeneIds, setMultiSelectedGeneIds] = useState<string[]>([]);
  const [goAspect, setGoAspect] = useState<GoAspect>('GO:BP');
  const [exportingReport, setExportingReport] = useState<'json' | 'md' | null>(null);

  const [studyManagerOpen, setStudyManagerOpen] = useState(false);
  const [studyManagerInitialId, setStudyManagerInitialId] = useState<string | null>(null);
  const [studyManagerInitialTab, setStudyManagerInitialTab] = useState<CatalogFilterTab | null>(
    null
  );
  const [syncingStudyId, setSyncingStudyId] = useState<string | null>(null);

  const [microbiomeCatalog, setMicrobiomeCatalog] = useState<OsdrCatalogEntry[]>([]);
  const [microbiomeFilter, setMicrobiomeFilter] = useState<string>('');
  const [loadingMicrobiomeId, setLoadingMicrobiomeId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const canvasRef = useRef<GraphCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  // Sync Tailwind v4 .dark class on <html> and persist preference
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Load microbiome-related OSDR study catalog entries for the header quick filter
  useEffect(() => {
    let cancelled = false;
    const loadMicrobiomeCatalog = async () => {
      try {
        const res = await fetch('/api/osdr/catalog');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.studies)) {
          setMicrobiomeCatalog(
            (data.studies as OsdrCatalogEntry[]).filter((entry) => entry.isMicrobiome)
          );
        }
      } catch {
        // Non-blocking: quick filter still works for loaded studies or browsing OSDR modal
      }
    };
    loadMicrobiomeCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNodeData>();
    graph.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph.nodes]);

  const edgeMap = useMemo(() => {
    const map = new Map<string, GraphEdgeData>();
    graph.edges.forEach((e) => map.set(e.id, e));
    return map;
  }, [graph.edges]);

  const microbiomeCatalogIds = useMemo(
    () => new Set(microbiomeCatalog.map((c) => c.accession)),
    [microbiomeCatalog]
  );

  const loadedMicrobiomeStudies = useMemo(() => {
    const microRe =
      /\b(microbiom|metagenom|16s|amplicon|metatranscriptom|fecal|gut\s+micro|rhizosphere|bacteria|fungi|archaea)\b/i;
    return graph.nodes.filter((n) => {
      if (n.layer !== 'Study') return false;
      if (microbiomeCatalogIds.has(n.id)) return true;
      const hay = [n.name, n.organism, n.assay, n.description].filter(Boolean).join(' ');
      return microRe.test(hay);
    });
  }, [graph.nodes, microbiomeCatalogIds]);

  const loadedMicrobiomeIdSet = useMemo(
    () => new Set(loadedMicrobiomeStudies.map((s) => s.id)),
    [loadedMicrobiomeStudies]
  );

  const studyFilterIds = useMemo(() => {
    if (microbiomeFilter === '__ALL_MICROBIOME__' && loadedMicrobiomeStudies.length > 0) {
      return loadedMicrobiomeStudies.map((s) => s.id);
    }
    return null;
  }, [microbiomeFilter, loadedMicrobiomeStudies]);

  const matchedMicrobiomeBadge = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matchedGraphCount = loadedMicrobiomeStudies.filter((s) => {
      if (!q) return true;
      const hay = [s.id, s.name, s.organism, s.assay, s.hardware, s.mission]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    }).length;

    const matchedCatalogCount = microbiomeCatalog.filter((entry) => {
      if (!q) return true;
      const hay = [entry.accession, ...entry.organisms, ...entry.materials]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    }).length;

    if (layerFilter !== 'ALL' && layerFilter !== 'Study') {
      return {
        count: 0,
        active: false,
        title: `0 microbiome studies matched under the ${layerFilter} layer filter`,
      };
    }

    if (microbiomeFilter && microbiomeFilter !== '__ALL_MICROBIOME__') {
      const present = nodeMap.has(microbiomeFilter) ? 1 : 0;
      return {
        count: present,
        active: present > 0,
        title: `${present} microbiome study matched (${microbiomeFilter}) · ${microbiomeCatalog.length} in NASA OSDR catalog`,
      };
    }

    if (microbiomeFilter === '__ALL_MICROBIOME__') {
      return {
        count: matchedGraphCount,
        active: matchedGraphCount > 0,
        title: `${matchedGraphCount} microbiome ${matchedGraphCount === 1 ? 'study' : 'studies'} matched in graph`,
      };
    }

    if (q) {
      const count = matchedGraphCount > 0 ? matchedGraphCount : matchedCatalogCount;
      return {
        count,
        active: count > 0,
        title: `${matchedGraphCount} in graph · ${matchedCatalogCount} in OSDR microbiome catalog matching "${searchQuery.trim()}"`,
      };
    }

    if (loadedMicrobiomeStudies.length > 0) {
      return {
        count: loadedMicrobiomeStudies.length,
        active: true,
        title: `${loadedMicrobiomeStudies.length} microbiome ${loadedMicrobiomeStudies.length === 1 ? 'study' : 'studies'} in graph · ${microbiomeCatalog.length} available in OSDR catalog`,
      };
    }

    return {
      count: microbiomeCatalog.length,
      active: microbiomeCatalog.length > 0,
      title: `${microbiomeCatalog.length} microbiome studies available in NASA OSDR catalog`,
    };
  }, [
    searchQuery,
    layerFilter,
    microbiomeFilter,
    loadedMicrobiomeStudies,
    microbiomeCatalog,
    nodeMap,
  ]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null),
    [selectedNodeId, nodeMap]
  );

  const selectedEdge = useMemo(
    () => (selectedEdgeId ? edgeMap.get(selectedEdgeId) ?? null : null),
    [selectedEdgeId, edgeMap]
  );

  const selectedElement = useMemo(() => {
    if (selectedNode) return { kind: 'node' as const, id: selectedNode.id };
    if (selectedEdge) return { kind: 'edge' as const, id: selectedEdge.id };
    return null;
  }, [selectedNode, selectedEdge]);

  const aiHighlight = useMemo(() => {
    if (!aiResult) return null;
    return {
      nodeIds: aiResult.highlightedNodeIds,
      edgeIds: aiResult.highlightedEdgeIds,
    };
  }, [aiResult]);

  const { activeClusterGeneIds, activeClusterLabel, isManualCluster } = useMemo(() => {
    if (multiSelectedGeneIds.length >= 2) {
      return {
        activeClusterGeneIds: multiSelectedGeneIds,
        activeClusterLabel: `Canvas Selection (${multiSelectedGeneIds.length} genes)`,
        isManualCluster: true,
      };
    }
    if (aiResult && aiResult.highlightedNodeIds.length > 0) {
      const aiGenes = aiResult.highlightedNodeIds.filter((id) => {
        const layer = nodeMap.get(id)?.layer;
        return layer === 'Gene' || layer === 'MGene';
      });
      if (aiGenes.length > 0) {
        return {
          activeClusterGeneIds: aiGenes,
          activeClusterLabel: `Gemini Highlight Cluster`,
          isManualCluster: false,
        };
      }
    }
    return {
      activeClusterGeneIds: [] as string[],
      activeClusterLabel: 'All Active Graph Genes',
      isManualCluster: false,
    };
  }, [multiSelectedGeneIds, aiResult, nodeMap]);

  const handleSelectNode = useCallback((node: GraphNodeData | null) => {
    setSelectedEdgeId(null);
    setSelectedNodeId(node ? node.id : null);
  }, []);

  const handleSelectEdge = useCallback((edge: GraphEdgeData | null) => {
    setSelectedNodeId(null);
    setSelectedEdgeId(edge ? edge.id : null);
  }, []);

  const handleSelectNodeById = useCallback(
    (id: string) => {
      if (!nodeMap.has(id)) return;
      setSelectedEdgeId(null);
      setSelectedNodeId(id);
      canvasRef.current?.selectElement('node', id);
    },
    [nodeMap]
  );

  const handleSelectEdgeById = useCallback(
    (id: string) => {
      if (!edgeMap.has(id)) return;
      setSelectedNodeId(null);
      setSelectedEdgeId(id);
      canvasRef.current?.selectElement('edge', id);
    },
    [edgeMap]
  );

  const handleResetView = useCallback(() => {
    setSearchQuery('');
    setSearchMatchCount(null);
    setLayerFilter('ALL');
    setMicrobiomeFilter('');
    setFocusedNodeId(null);
    setAiResult(null);
    setActivePathwayId(null);
    setPathwayHighlightIds(null);
    setMultiSelectedGeneIds([]);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    canvasRef.current?.clearSelection();
    canvasRef.current?.fitView();
  }, []);

  const handleMultiSelectGeneNodes = useCallback((geneIds: string[]) => {
    setMultiSelectedGeneIds(geneIds);
    if (geneIds.length >= 2) {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setActivePathwayId(null);
      setPathwayHighlightIds(null);
    }
  }, []);

  const handleHighlightPathway = useCallback((pathwayId: string | null, graphNodeIds: string[]) => {
    setActivePathwayId(pathwayId);
    setPathwayHighlightIds(pathwayId && graphNodeIds.length > 0 ? graphNodeIds : null);
    if (pathwayId) {
      setSearchQuery('');
      setSearchMatchCount(null);
      setFocusedNodeId(null);
    }
  }, []);

  const handleExportReport = useCallback(
    async (format: 'json' | 'md') => {
      if (exportingReport !== null) return;
      setExportingReport(format);
      setNotice(null);
      try {
        const { payload, slug } = await buildSummaryReport({
          graph,
          selectedNode,
          selectedEdge,
          focusedNodeId,
          pathwayHighlightIds,
          activePathwayId,
          aiHighlight,
          multiSelectedGeneIds,
          searchQuery,
          layerFilter,
          goAspect,
        });

        if (format === 'json') {
          triggerFileDownload(
            JSON.stringify(payload, null, 2),
            `${slug}.json`,
            'application/json;charset=utf-8'
          );
        } else {
          const markdown = formatSummaryReportMarkdown(payload);
          triggerFileDownload(markdown, `${slug}.md`, 'text/markdown;charset=utf-8');
        }

        const keggCount = payload.enrichment.kegg?.pathways.length ?? 0;
        const goCount = payload.enrichment.go?.terms.length ?? 0;
        setNotice({
          kind: 'success',
          text: `Downloaded ${format === 'md' ? 'Markdown' : 'JSON'} summary report for ${payload.scope.label} (${payload.scope.nodeCount} nodes, ${payload.scope.edgeCount} edges, ${keggCount} KEGG & ${goCount} ${goAspect} terms).`,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to generate summary report.';
        setNotice({ kind: 'error', text: msg });
      } finally {
        setExportingReport(null);
      }
    },
    [
      exportingReport,
      graph,
      selectedNode,
      selectedEdge,
      focusedNodeId,
      pathwayHighlightIds,
      activePathwayId,
      aiHighlight,
      multiSelectedGeneIds,
      searchQuery,
      layerFilter,
      goAspect,
    ]
  );

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    if (value.trim().length > 0) {
      setAiResult(null);
      setActivePathwayId(null);
      setPathwayHighlightIds(null);
      setFocusedNodeId(null);
      setMicrobiomeFilter('');
    }
  };

  const handleLayerFilterChange = (layer: NodeLayer | 'ALL') => {
    setLayerFilter(layer);
    setMicrobiomeFilter('');
    setAiResult(null);
    setActivePathwayId(null);
    setPathwayHighlightIds(null);
    setFocusedNodeId(null);
  };

  const handleAiResult = (result: AiQueryResult) => {
    setSearchQuery('');
    setSearchMatchCount(null);
    setLayerFilter('ALL');
    setFocusedNodeId(null);
    setActivePathwayId(null);
    setPathwayHighlightIds(null);
    setAiResult(result);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    try {
      const text = await file.text();
      const rawJson = JSON.parse(text);
      const parsed = parseUploadedGraphJson(rawJson, file.name);
      setGraph(parsed);
      setIsCustomDataset(true);
      setSearchQuery('');
      setSearchMatchCount(null);
      setLayerFilter('ALL');
      setFocusedNodeId(null);
      setAiResult(null);
      setActivePathwayId(null);
      setPathwayHighlightIds(null);
      setMultiSelectedGeneIds([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setNotice({
        kind: 'success',
        text: `Loaded ${file.name} (${parsed.nodes.length} nodes, ${parsed.edges.length} edges).`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid graph.json file.';
      setNotice({ kind: 'error', text: msg });
    }
  };

  const handleRestoreStarter = () => {
    setGraph(STARTER_GRAPH);
    setIsCustomDataset(false);
    setNotice(null);
    handleResetView();
  };

  const handleOpenExampleInExplorer = useCallback(
    (exampleGraph: SpokeGraphData, exampleTitle: string) => {
      setGraph(exampleGraph);
      setIsCustomDataset(exampleGraph !== STARTER_GRAPH);
      setSearchQuery('');
      setSearchMatchCount(null);
      setLayerFilter('ALL');
      setMicrobiomeFilter('');
      setFocusedNodeId(null);
      setAiResult(null);
      setActivePathwayId(null);
      setPathwayHighlightIds(null);
      setMultiSelectedGeneIds([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setActiveTab('explorer');
      setNotice({
        kind: 'success',
        text: `Loaded ${exampleTitle} (${exampleGraph.nodes.length} nodes, ${exampleGraph.edges.length} edges) into the Interactive Explorer.`,
      });
    },
    []
  );

  // --- NASA OSDR API Study & Metadata Handlers ---
  const handleOpenStudyManager = useCallback(
    (accession?: string, initialTab?: CatalogFilterTab) => {
      setStudyManagerInitialId(accession ?? null);
      setStudyManagerInitialTab(initialTab ?? null);
      setStudyManagerOpen(true);
    },
    []
  );

  const handleOpenMicrobiomeCatalog = useCallback(() => {
    handleOpenStudyManager(undefined, 'microbiome');
  }, [handleOpenStudyManager]);

  const handleMicrobiomeFilterChange = useCallback(
    async (value: string) => {
      if (value === '__BROWSE_CATALOG__') {
        handleOpenMicrobiomeCatalog();
        return;
      }

      setSearchQuery('');
      setSearchMatchCount(null);
      setLayerFilter('ALL');
      setAiResult(null);
      setActivePathwayId(null);
      setPathwayHighlightIds(null);

      if (!value) {
        setMicrobiomeFilter('');
        setFocusedNodeId(null);
        return;
      }

      if (value === '__ALL_MICROBIOME__') {
        setMicrobiomeFilter('__ALL_MICROBIOME__');
        setFocusedNodeId(null);
        if (loadedMicrobiomeStudies.length === 1) {
          setSelectedEdgeId(null);
          setSelectedNodeId(loadedMicrobiomeStudies[0].id);
        }
        return;
      }

      // Specific microbiome OSDR study accession
      if (nodeMap.has(value)) {
        setMicrobiomeFilter(value);
        setFocusedNodeId(value);
        setSelectedEdgeId(null);
        setSelectedNodeId(value);
        canvasRef.current?.selectElement('node', value);
        return;
      }

      // Not yet in graph: fetch live OSDR study metadata, add to graph, and focus + inspect
      setLoadingMicrobiomeId(value);
      setNotice(null);
      try {
        const res = await fetch(`/api/osdr/study/${encodeURIComponent(value)}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `NASA OSDR API returned HTTP ${res.status}`);
        }
        const meta = data as OsdrStudyMetadata;
        setGraph((prev) => upsertStudyFromOsdr(prev, meta));
        setIsCustomDataset(true);
        setMicrobiomeFilter(meta.accession);
        setFocusedNodeId(meta.accession);
        setSelectedEdgeId(null);
        setSelectedNodeId(meta.accession);
        setNotice({
          kind: 'success',
          text: `Added microbiome study ${meta.accession} to the graph and opened its processed data plots.`,
        });
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : `Unable to load microbiome study ${value}.`;
        setNotice({ kind: 'error', text: msg });
      } finally {
        setLoadingMicrobiomeId(null);
      }
    },
    [handleOpenMicrobiomeCatalog, loadedMicrobiomeStudies, nodeMap]
  );

  const handleUpsertStudy = useCallback((osdr: OsdrStudyMetadata, options?: UpsertStudyOptions) => {
    setGraph((prev) => upsertStudyFromOsdr(prev, osdr, options));
    setIsCustomDataset(true);
    setAiResult(null);
    setSelectedEdgeId(null);
    setSelectedNodeId(osdr.accession);
  }, []);

  const handleBatchAddStudies = useCallback((items: OsdrStudyMetadata[]) => {
    setGraph((prev) => items.reduce((acc, item) => upsertStudyFromOsdr(acc, item), prev));
    setIsCustomDataset(true);
    setAiResult(null);
    if (items.length > 0) {
      setSelectedEdgeId(null);
      setSelectedNodeId(items[0].accession);
    }
  }, []);

  const handleRemoveStudies = useCallback(
    (accessions: string[]) => {
      setGraph((prev) => removeStudiesFromGraph(prev, accessions));
      setIsCustomDataset(true);
      setAiResult(null);
      setActivePathwayId(null);
      setPathwayHighlightIds(null);
      if (selectedNodeId && accessions.includes(selectedNodeId)) {
        setSelectedNodeId(null);
      }
      if (focusedNodeId && accessions.includes(focusedNodeId)) {
        setFocusedNodeId(null);
      }
      if (microbiomeFilter && accessions.includes(microbiomeFilter)) {
        setMicrobiomeFilter('');
      }
    },
    [selectedNodeId, focusedNodeId, microbiomeFilter]
  );

  const handleSyncStudyFromOsdr = useCallback(async (accession: string) => {
    setSyncingStudyId(accession);
    setNotice(null);
    try {
      const res = await fetch(`/api/osdr/study/${encodeURIComponent(accession)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `NASA OSDR API returned HTTP ${res.status}`);
      }
      const meta = data as OsdrStudyMetadata;
      setGraph((prev) => upsertStudyFromOsdr(prev, meta));
      setIsCustomDataset(true);
      setNotice({
        kind: 'success',
        text: `Synced live metadata for ${accession} from NASA OSDR Biodata API.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `Unable to sync ${accession} from OSDR API.`;
      setNotice({ kind: 'error', text: msg });
    } finally {
      setSyncingStudyId(null);
    }
  }, []);

  const handleRemoveStudyMetadataField = useCallback((accession: string, fieldKey: string) => {
    setGraph((prev) => removeStudyMetadataField(prev, accession, fieldKey));
    setIsCustomDataset(true);
  }, []);

  const handleClearStudyMetadata = useCallback((accession: string) => {
    setGraph((prev) => clearAllStudyMetadata(prev, accession));
    setIsCustomDataset(true);
  }, []);

  const studyCount = useMemo(
    () => graph.nodes.filter((n) => n.layer === 'Study').length,
    [graph.nodes]
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Scientific Control Bar */}
      <header className="h-14 shrink-0 bg-white dark:bg-[#1e293b] border-b border-slate-200 dark:border-slate-700/80 px-4 flex items-center justify-between gap-3">
        {/* Brand Wordmark + Primary View Switch (Explorer / Examples) */}
        <div className="flex items-center gap-3 shrink-0">
          <h1 className="text-sm xl:text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
            SPOKE-Plant-GeneLab Explorer
          </h1>

          <nav
            aria-label="Workspace views"
            className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-md shrink-0"
          >
            <button
              type="button"
              onClick={() => setActiveTab('explorer')}
              aria-current={activeTab === 'explorer' ? 'page' : undefined}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'explorer'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Explorer
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('examples')}
              aria-current={activeTab === 'examples' ? 'page' : undefined}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'examples'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Examples
            </button>
          </nav>
        </div>

        {/* Search, Layer Filter, Microbiome Filter, Layout, Reset (Explorer mode only) */}
        {activeTab === 'explorer' && (
        <div className="flex items-center gap-2 flex-1 max-w-3xl min-w-0">
          <div className="relative flex-1 min-w-[150px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search OSD-120, PO:0025025, PECO:0007256, AT1G01010..."
              aria-label="Search nodes by accession, ontology CURIE, or AGI locus"
              className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-md pl-8 pr-20 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400 transition-colors"
            />
            {searchQuery && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {searchMatchCount !== null && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {searchMatchCount} hit{searchMatchCount === 1 ? '' : 's'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  className="text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <select
            value={layerFilter}
            onChange={(e) => handleLayerFilterChange(e.target.value as NodeLayer | 'ALL')}
            aria-label="Filter by node layer"
            className="bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400 cursor-pointer shrink-0"
          >
            <option value="ALL">All Layers</option>
            <option value="Study">Study (OSDR)</option>
            <option value="Anatomy">Anatomy (PO)</option>
            <option value="Factor">Factor (PECO)</option>
            <option value="Gene">Gene (TAIR10)</option>
            <option value="MGene">MGene (Crop)</option>
          </select>

          <div
            className={`flex items-center bg-slate-50 dark:bg-[#0f172a] border rounded-md shrink-0 transition-colors ${
              microbiomeFilter
                ? 'border-emerald-500 dark:border-emerald-400'
                : 'border-slate-300 dark:border-slate-700 focus-within:border-emerald-500 dark:focus-within:border-emerald-400'
            }`}
          >
            <select
              value={microbiomeFilter}
              disabled={loadingMicrobiomeId !== null}
              onChange={(e) => handleMicrobiomeFilterChange(e.target.value)}
              aria-label="Filter microbiome OSDR studies"
              title="Quick filter or load microbiome-related NASA OSDR studies"
              className={`max-w-[165px] bg-transparent pl-2.5 pr-1.5 py-1.5 text-xs focus:outline-none cursor-pointer disabled:opacity-60 ${
                microbiomeFilter
                  ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                  : 'text-slate-800 dark:text-slate-200'
              }`}
            >
              <option value="">
                {loadingMicrobiomeId
                  ? `Loading ${loadingMicrobiomeId}…`
                  : 'Microbiome Studies'}
              </option>
              {loadedMicrobiomeStudies.length > 0 && (
                <option value="__ALL_MICROBIOME__">
                  Filter: In Graph ({loadedMicrobiomeStudies.length})
                </option>
              )}
              {loadedMicrobiomeStudies.length > 0 && (
                <optgroup label="Loaded in Graph">
                  {loadedMicrobiomeStudies.map((study) => {
                    const detail = study.organism || study.name || 'Microbiome study';
                    const shortDetail = detail.length > 28 ? `${detail.slice(0, 27)}…` : detail;
                    return (
                      <option key={study.id} value={study.id}>
                        {study.id} · {shortDetail}
                      </option>
                    );
                  })}
                </optgroup>
              )}
              {microbiomeCatalog.length > 0 && (
                <optgroup label="NASA OSDR Microbiome Catalog">
                  {microbiomeCatalog
                    .filter((entry) => !loadedMicrobiomeIdSet.has(entry.accession))
                    .map((entry) => {
                      const label =
                        entry.organisms[0] || entry.materials[0] || 'Microbiome dataset';
                      const shortLabel = label.length > 28 ? `${label.slice(0, 27)}…` : label;
                      return (
                        <option key={entry.accession} value={entry.accession}>
                          {entry.accession} · {shortLabel}
                        </option>
                      );
                    })}
                </optgroup>
              )}
              <option value="__BROWSE_CATALOG__">Browse All in OSDR Manager…</option>
            </select>

            <button
              type="button"
              onClick={() => {
                if (loadedMicrobiomeStudies.length > 0 && microbiomeFilter !== '__ALL_MICROBIOME__') {
                  handleMicrobiomeFilterChange('__ALL_MICROBIOME__');
                } else {
                  handleOpenMicrobiomeCatalog();
                }
              }}
              title={matchedMicrobiomeBadge.title}
              aria-label={`Matched microbiome studies: ${matchedMicrobiomeBadge.count}`}
              className={`mr-1.5 px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums rounded border leading-none transition-colors cursor-pointer shrink-0 ${
                matchedMicrobiomeBadge.active
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/25'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {matchedMicrobiomeBadge.count}
            </button>
          </div>

          <select
            value={layoutType}
            onChange={(e) => setLayoutType(e.target.value as GraphLayoutType)}
            aria-label="Graph layout algorithm"
            className="hidden xl:block bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400 cursor-pointer shrink-0"
          >
            <option value="layered">Layered Schema</option>
            <option value="cose">Force-Directed</option>
            <option value="concentric">Concentric</option>
            <option value="breadthfirst">Breadth-First</option>
          </select>

          <button
            type="button"
            onClick={handleResetView}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-950 dark:hover:text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset View
          </button>
        </div>
        )}

        {/* OSDR Studies, Upload, AI Assistant & Light/Dark Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'explorer' && (
            <>
          <button
            type="button"
            onClick={() => handleOpenStudyManager()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-200 bg-sky-50 dark:bg-[#0f172a] border border-sky-300 dark:border-sky-500/40 hover:border-sky-500 dark:hover:border-sky-400 hover:text-sky-900 dark:hover:text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>OSDR Studies</span>
            <span className="font-mono tabular-nums text-[11px] text-sky-600 dark:text-sky-400">
              ({studyCount})
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-950 dark:hover:text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Load graph.json
          </button>

          {/* Export High-Res PNG / Vector SVG Dropdown */}
          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-950 dark:hover:text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-60 z-40 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 rounded-md shadow-lg py-1"
              >
                <div className="px-3.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Graph Figure
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    canvasRef.current?.exportPng();
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    High-Res PNG (3×)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Publication raster image
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    canvasRef.current?.exportSvg();
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer border-t border-slate-200 dark:border-slate-700/70"
                >
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Vector SVG
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Editable scalable figure
                  </div>
                </button>

                <div className="mt-1 pt-2 px-3.5 pb-1 border-t border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Neighborhood & Enrichment
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingReport !== null}
                  onClick={() => {
                    setExportMenuOpen(false);
                    handleExportReport('md');
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Summary Report (Markdown)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    .md tables with KEGG & {goAspect} stats
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingReport !== null}
                  onClick={() => {
                    setExportMenuOpen(false);
                    handleExportReport('json');
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer border-t border-slate-200 dark:border-slate-700/70 disabled:opacity-50"
                >
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Summary Report (JSON)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Structured FAIR subgraph & statistics
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setAiOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              aiOpen || aiResult
                ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 hover:bg-sky-500 dark:hover:bg-sky-400'
                : 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-500/40 hover:bg-sky-100 dark:hover:bg-sky-500/25'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Assistant
          </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-950 dark:hover:text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden 2xl:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-700" />
                <span className="hidden 2xl:inline">Dark</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Notification Banner */}
      {notice && (
        <div
          className={`px-4 py-2 text-xs flex items-center justify-between gap-3 border-b shrink-0 ${
            notice.kind === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-500/40 text-rose-800 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-80 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'examples' ? (
        <ExamplesView onOpenExampleInExplorer={handleOpenExampleInExplorer} />
      ) : (
        <>
          {/* Collapsible Gemini Natural-Language Graph Assistant */}
          <GeminiAssistantBar
            isOpen={aiOpen}
            graph={graph}
            activeResult={aiResult}
            onResult={handleAiResult}
            onClearResult={() => setAiResult(null)}
            onSelectEdgeById={handleSelectEdgeById}
            onSelectNodeById={handleSelectNodeById}
            onClose={() => setAiOpen(false)}
          />

          {/* Main Split Workspace: Cytoscape Canvas + Detail Inspector */}
          <main className="flex-1 flex min-h-0 overflow-hidden">
            <GraphCanvas
              ref={canvasRef}
              graph={graph}
              theme={theme}
              searchQuery={searchQuery}
              layerFilter={layerFilter}
              studyFilterIds={studyFilterIds}
              layoutType={layoutType}
              aiHighlight={aiHighlight}
              pathwayHighlightIds={pathwayHighlightIds}
              focusedNodeId={focusedNodeId}
              selectedElement={selectedElement}
              onSelectNode={handleSelectNode}
              onSelectEdge={handleSelectEdge}
              onMultiSelectGeneNodes={handleMultiSelectGeneNodes}
              onLayerFilterChange={handleLayerFilterChange}
              onMatchCountChange={setSearchMatchCount}
            />

            <DetailInspector
              graph={graph}
              theme={theme}
              selectedNode={selectedNode}
              selectedEdge={selectedEdge}
              focusedNodeId={focusedNodeId}
              syncingStudyId={syncingStudyId}
              selectedClusterGeneIds={activeClusterGeneIds}
              clusterLabel={activeClusterLabel}
              isManualCluster={isManualCluster}
              activePathwayId={activePathwayId}
              goAspect={goAspect}
              onGoAspectChange={setGoAspect}
              exportingReport={exportingReport}
              onExportReport={handleExportReport}
              onHighlightPathway={handleHighlightPathway}
              onClearClusterSelection={() => {
                setMultiSelectedGeneIds([]);
                setActivePathwayId(null);
                setPathwayHighlightIds(null);
                canvasRef.current?.clearSelection();
              }}
              onSelectNodeById={handleSelectNodeById}
              onSelectEdgeById={handleSelectEdgeById}
              onClearSelection={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
                setActivePathwayId(null);
                setPathwayHighlightIds(null);
              }}
              onFocusNodeNeighborhood={(nodeId) => {
                setAiResult(null);
                setActivePathwayId(null);
                setPathwayHighlightIds(null);
                setSearchQuery('');
                setFocusedNodeId(nodeId);
              }}
              onOpenStudyManager={(accession) => handleOpenStudyManager(accession)}
              onOpenMicrobiomeCatalog={handleOpenMicrobiomeCatalog}
              onSyncStudyFromOsdr={handleSyncStudyFromOsdr}
              onRemoveStudy={(accession) => handleRemoveStudies([accession])}
              onRemoveStudyMetadataField={handleRemoveStudyMetadataField}
              onResetToStarter={handleRestoreStarter}
              isCustomDataset={isCustomDataset}
            />
          </main>
        </>
      )}

      {/* NASA OSDR Study Catalog & Live Metadata Manager */}
      <OsdrStudyManagerModal
        isOpen={studyManagerOpen}
        initialAccession={studyManagerInitialId}
        initialTab={studyManagerInitialTab}
        graph={graph}
        onClose={() => setStudyManagerOpen(false)}
        onUpsertStudy={handleUpsertStudy}
        onBatchAddStudies={handleBatchAddStudies}
        onRemoveStudies={handleRemoveStudies}
        onClearStudyMetadata={handleClearStudyMetadata}
      />
    </div>
  );
}
