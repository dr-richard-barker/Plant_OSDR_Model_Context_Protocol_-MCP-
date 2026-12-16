import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Database,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  LAYER_CONFIGS,
  OsdrCatalogEntry,
  OsdrStudyMetadata,
  SpokeGraphData,
} from '../types/graph';
import { CoreStudyFieldKey, UpsertStudyOptions } from '../utils/osdrGraphMutator';

export type CatalogFilterTab = 'plant' | 'microbiome' | 'in_graph' | 'all';

interface OsdrStudyManagerModalProps {
  isOpen: boolean;
  initialAccession?: string | null;
  initialTab?: CatalogFilterTab | null;
  graph: SpokeGraphData;
  onClose: () => void;
  onUpsertStudy: (osdr: OsdrStudyMetadata, options?: UpsertStudyOptions) => void;
  onBatchAddStudies: (items: OsdrStudyMetadata[]) => void;
  onRemoveStudies: (accessions: string[]) => void;
  onClearStudyMetadata: (accession: string) => void;
}

const CORE_FIELD_LABELS: Array<{ key: CoreStudyFieldKey; label: string }> = [
  { key: 'name', label: 'Study Title' },
  { key: 'organism', label: 'Organism' },
  { key: 'mission', label: 'Mission & Dates' },
  { key: 'hardware', label: 'Flight Hardware / Platform' },
  { key: 'assay', label: 'Assay Technology' },
  { key: 'description', label: 'Study Description' },
];

export const OsdrStudyManagerModal: React.FC<OsdrStudyManagerModalProps> = ({
  isOpen,
  initialAccession,
  initialTab,
  graph,
  onClose,
  onUpsertStudy,
  onBatchAddStudies,
  onRemoveStudies,
  onClearStudyMetadata,
}) => {
  const [catalog, setCatalog] = useState<OsdrCatalogEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [tab, setTab] = useState<CatalogFilterTab>('plant');
  const [searchTerm, setSearchTerm] = useState('');
  const [quickAccession, setQuickAccession] = useState('');

  const [checkedAccessions, setCheckedAccessions] = useState<Set<string>>(new Set());
  const [batchLoading, setBatchLoading] = useState(false);

  const [activeAccession, setActiveAccession] = useState<string | null>(null);
  const [studyDetail, setStudyDetail] = useState<OsdrStudyMetadata | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [selectedCoreFields, setSelectedCoreFields] = useState<Set<CoreStudyFieldKey>>(new Set());
  const [selectedExtraKeys, setSelectedExtraKeys] = useState<Set<string>>(new Set());
  const [selectedOntologyIds, setSelectedOntologyIds] = useState<Set<string>>(new Set());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const studiesInGraph = useMemo(() => {
    const map = new Map<string, (typeof graph.nodes)[number]>();
    graph.nodes.forEach((n) => {
      if (n.layer === 'Study') map.set(n.id, n);
    });
    return map;
  }, [graph.nodes]);

  useEffect(() => {
    if (!isOpen || catalog.length > 0) return;

    let cancelled = false;
    const loadCatalog = async () => {
      setCatalogLoading(true);
      setCatalogError(null);
      try {
        const res = await fetch('/api/osdr/catalog');
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Failed to load catalog (${res.status})`);
        if (!cancelled && Array.isArray(data.studies)) {
          setCatalog(data.studies);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setCatalogError(err instanceof Error ? err.message : 'Unable to fetch OSDR catalog.');
        }
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    };

    loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [isOpen, catalog.length]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialTab) {
      setTab(initialTab);
    }
    if (initialAccession) {
      setActiveAccession(initialAccession);
    } else if (initialTab === 'microbiome') {
      const firstMicro = catalog.find((c) => c.isMicrobiome);
      setActiveAccession(firstMicro ? firstMicro.accession : 'OSD-26');
    } else if (!activeAccession) {
      const firstStudy = graph.nodes.find((n) => n.layer === 'Study');
      if (firstStudy) setActiveAccession(firstStudy.id);
    }
  }, [isOpen, initialAccession, initialTab]);

  useEffect(() => {
    if (!isOpen || !activeAccession) return;

    let cancelled = false;
    const loadStudy = async () => {
      setDetailLoading(true);
      setDetailError(null);
      setStatusMessage(null);
      try {
        const res = await fetch(`/api/osdr/study/${encodeURIComponent(activeAccession)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        if (!cancelled) {
          const meta = data as OsdrStudyMetadata;
          setStudyDetail(meta);

          const existing = studiesInGraph.get(meta.accession);
          if (existing) {
            const coreSet = new Set<CoreStudyFieldKey>();
            if (existing.name || meta.title) coreSet.add('name');
            if (existing.organism || meta.organism) coreSet.add('organism');
            if (existing.mission || meta.mission) coreSet.add('mission');
            if (existing.hardware || meta.hardware) coreSet.add('hardware');
            if (existing.assay || meta.assay) coreSet.add('assay');
            if (existing.description || meta.description) coreSet.add('description');
            setSelectedCoreFields(coreSet);
          } else {
            setSelectedCoreFields(
              new Set<CoreStudyFieldKey>([
                'name',
                'organism',
                'mission',
                'hardware',
                'assay',
                'description',
              ])
            );
          }

          setSelectedExtraKeys(new Set(Object.keys(meta.metadataFields || {})));
          setSelectedOntologyIds(new Set(meta.suggestedOntologies.map((s) => s.id)));
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setStudyDetail(null);
          setDetailError(
            err instanceof Error ? err.message : 'Unable to retrieve study metadata from OSDR API.'
          );
        }
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    };

    loadStudy();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeAccession]);

  const filteredCatalog = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return catalog.filter((item) => {
      if (tab === 'plant' && !item.isPlant) return false;
      if (tab === 'microbiome' && !item.isMicrobiome) return false;
      if (tab === 'in_graph' && !studiesInGraph.has(item.accession)) return false;
      if (!q) return true;
      const haystack = [item.accession, ...item.organisms, ...item.materials]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [catalog, tab, searchTerm, studiesInGraph]);

  const plantCount = useMemo(() => catalog.filter((c) => c.isPlant).length, [catalog]);
  const microbiomeCount = useMemo(() => catalog.filter((c) => c.isMicrobiome).length, [catalog]);

  if (!isOpen) return null;

  const toggleChecked = (accession: string) => {
    setCheckedAccessions((prev) => {
      const next = new Set(prev);
      if (next.has(accession)) next.delete(accession);
      else next.add(accession);
      return next;
    });
  };

  const handleQuickLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickAccession.trim().toUpperCase();
    if (!cleaned) return;
    const normalized = /^\d+$/.test(cleaned) ? `OSD-${cleaned}` : cleaned;
    setActiveAccession(normalized);
    setQuickAccession('');
  };

  const handleBatchAdd = async () => {
    const toFetch = Array.from(checkedAccessions);
    if (toFetch.length === 0 || batchLoading) return;
    setBatchLoading(true);
    setStatusMessage(null);
    try {
      const results = await Promise.all(
        toFetch.map(async (acc) => {
          const res = await fetch(`/api/osdr/study/${encodeURIComponent(acc)}`);
          if (!res.ok) return null;
          return (await res.json()) as OsdrStudyMetadata;
        })
      );
      const valid = results.filter((r): r is OsdrStudyMetadata => r !== null);
      if (valid.length > 0) {
        onBatchAddStudies(valid);
        setStatusMessage(
          `Synced ${valid.length} OSDR ${valid.length === 1 ? 'study' : 'studies'} into the knowledge graph.`
        );
        setCheckedAccessions(new Set());
      }
    } finally {
      setBatchLoading(false);
    }
  };

  const handleBatchRemove = () => {
    const toRemove = Array.from(checkedAccessions).filter((acc) => studiesInGraph.has(acc));
    if (toRemove.length === 0) return;
    onRemoveStudies(toRemove);
    setStatusMessage(`Removed ${toRemove.length} study node(s) from the graph.`);
    setCheckedAccessions(new Set());
  };

  const toggleCoreField = (key: CoreStudyFieldKey) => {
    setSelectedCoreFields((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleExtraKey = (key: string) => {
    setSelectedExtraKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleOntology = (id: string) => {
    setSelectedOntologyIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isActiveInGraph = Boolean(studyDetail && studiesInGraph.has(studyDetail.accession));
  const checkedInGraphCount = Array.from(checkedAccessions).filter((a) =>
    studiesInGraph.has(a)
  ).length;

  const getCoreValue = (meta: OsdrStudyMetadata, key: CoreStudyFieldKey): string => {
    switch (key) {
      case 'name':
        return meta.title;
      case 'organism':
        return meta.organism;
      case 'mission':
        return meta.mission;
      case 'hardware':
        return meta.hardware;
      case 'assay':
        return meta.assay;
      case 'description':
        return meta.description;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-slate-950/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Manage NASA OSDR Studies and Metadata"
    >
      <div className="w-full max-w-6xl h-[86vh] bg-white dark:bg-[#1e293b] border border-slate-300 dark:border-slate-700 rounded-lg flex flex-col overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              NASA OSDR Studies & Live Metadata Manager
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live catalog and study metadata from{' '}
              <span className="font-mono text-slate-700 dark:text-slate-300">
                visualization.osdr.nasa.gov/biodata/api/v2/
              </span>
              {' · '}
              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {studiesInGraph.size} active in graph
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-md transition-colors cursor-pointer"
            aria-label="Close OSDR Study Manager"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Feedback Strip */}
        {statusMessage && (
          <div className="px-5 py-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3 shrink-0">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Split Body: Left Catalog Browser | Right Live Metadata & Field Controls */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* LEFT PANE: OSDR Study Catalog */}
          <div className="w-[420px] xl:w-[460px] shrink-0 border-r border-slate-200 dark:border-slate-700/80 flex flex-col bg-slate-50 dark:bg-[#0f172a]/50">
            <div className="p-4 border-b border-slate-200 dark:border-slate-700/80 space-y-3">
              {/* Filter Tabs */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-200/70 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-md">
                <button
                  type="button"
                  onClick={() => setTab('plant')}
                  className={`px-1.5 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'plant'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Plants ({plantCount || '…'})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('microbiome')}
                  className={`px-1.5 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'microbiome'
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Microbiome ({microbiomeCount || '…'})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('in_graph')}
                  className={`px-1.5 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'in_graph'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  In Graph ({studiesInGraph.size})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('all')}
                  className={`px-1.5 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'all'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  All ({catalog.length || '…'})
                </button>
              </div>

              {/* Filter Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter by OSD ID, organism (Arabidopsis, metagenome, fecal)..."
                  className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-md pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    aria-label="Clear filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Direct Accession Fetch */}
              <form onSubmit={handleQuickLookup} className="flex items-center gap-2">
                <input
                  type="text"
                  value={quickAccession}
                  onChange={(e) => setQuickAccession(e.target.value)}
                  placeholder="Fetch any accession directly (e.g. OSD-46)"
                  className="flex-1 bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-md px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500 dark:focus:border-sky-400"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-900 dark:text-slate-100 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  Inspect ID
                </button>
              </form>
            </div>

            {/* Batch Action Bar */}
            {checkedAccessions.size > 0 && (
              <div className="px-4 py-2 bg-sky-50 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-500/30 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono tabular-nums text-sky-800 dark:text-sky-200">
                  {checkedAccessions.size} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={batchLoading}
                    onClick={handleBatchAdd}
                    className="flex items-center gap-1 px-2.5 py-1 bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-semibold rounded transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {batchLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Plus className="w-3 h-3" />
                    )}
                    Sync Selected
                  </button>
                  {checkedInGraphCount > 0 && (
                    <button
                      type="button"
                      onClick={handleBatchRemove}
                      className="flex items-center gap-1 px-2.5 py-1 bg-rose-50 dark:bg-rose-500/20 border border-rose-300 dark:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/30 text-rose-700 dark:text-rose-200 font-medium rounded transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove ({checkedInGraphCount})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Catalog List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/80">
              {catalogLoading && (
                <div className="p-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-5 h-5 text-sky-500 dark:text-sky-400 animate-spin" />
                  <span>Querying NASA OSDR Biodata API catalog…</span>
                </div>
              )}

              {catalogError && !catalogLoading && (
                <div className="p-5 text-xs text-rose-700 dark:text-rose-300 space-y-2">
                  <p>{catalogError}</p>
                  <p className="text-slate-500 dark:text-slate-400">
                    You can still type any study accession (such as OSD-38 or OSD-46) in the direct
                    lookup input above.
                  </p>
                </div>
              )}

              {!catalogLoading &&
                filteredCatalog.slice(0, 250).map((entry) => {
                  const inGraph = studiesInGraph.has(entry.accession);
                  const isActive = activeAccession === entry.accession;
                  const isChecked = checkedAccessions.has(entry.accession);
                  return (
                    <div
                      key={entry.accession}
                      className={`px-4 py-2.5 flex items-start gap-3 transition-colors ${
                        isActive
                          ? 'bg-sky-50 dark:bg-slate-800/90'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800/45'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleChecked(entry.accession)}
                        aria-label={`Select ${entry.accession}`}
                        className="mt-1 accent-sky-600 dark:accent-sky-400 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setActiveAccession(entry.accession)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
                              {entry.accession}
                            </span>
                            {entry.isMicrobiome && (
                              <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                                · Microbiome
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-medium shrink-0 ${
                              inGraph
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {inGraph ? '● In graph' : 'Available'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 dark:text-slate-300 truncate mt-0.5">
                          {entry.organisms.length > 0
                            ? entry.organisms.join(', ')
                            : 'Click to inspect OSDR metadata'}
                        </div>
                        {entry.materials.length > 0 && (
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {entry.materials.slice(0, 3).join(' · ')}
                          </div>
                        )}
                      </button>
                    </div>
                  );
                })}

              {!catalogLoading && !catalogError && filteredCatalog.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No matching OSDR studies found for this filter.
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANE: Live Study Metadata & Field Controls */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-white dark:bg-[#1e293b]">
            {detailLoading && (
              <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-5 h-5 text-sky-500 dark:text-sky-400 animate-spin" />
                <span>Fetching live metadata for {activeAccession} from NASA OSDR API…</span>
              </div>
            )}

            {detailError && !detailLoading && (
              <div className="p-6 text-sm text-rose-700 dark:text-rose-300 space-y-2">
                <div className="font-semibold">Unable to load {activeAccession}</div>
                <p className="text-xs text-rose-600 dark:text-rose-200/80">{detailError}</p>
              </div>
            )}

            {!detailLoading && !detailError && !studyDetail && (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <Database className="w-6 h-6 text-slate-400 dark:text-slate-500" />
                <p>Select a NASA OSDR study on the left to inspect and configure its metadata.</p>
              </div>
            )}

            {!detailLoading && !detailError && studyDetail && (
              <>
                {/* Study Header & Actions */}
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 space-y-3 shrink-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">
                          {studyDetail.accession}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{isActiveInGraph ? 'In current graph' : 'Not yet in graph'}</span>
                        {studyDetail.identifiers && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-700 dark:text-slate-300">
                              {studyDetail.identifiers}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {studyDetail.title}
                      </h3>
                    </div>
                    <a
                      href={studyDetail.externalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-300 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      NASA OSDR
                    </a>
                  </div>

                  {/* Primary Study Graph Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onUpsertStudy(studyDetail, {
                          includedCoreFields: selectedCoreFields,
                          includedExtraKeys: selectedExtraKeys,
                          includedOntologyIds: selectedOntologyIds,
                        });
                        setStatusMessage(
                          isActiveInGraph
                            ? `Updated ${studyDetail.accession} metadata and ontology links from NASA OSDR API.`
                            : `Added ${studyDetail.accession} to the knowledge graph with selected OSDR metadata.`
                        );
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-semibold text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isActiveInGraph ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5" />
                          Apply Selected OSDR Metadata
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          Add Study to Graph
                        </>
                      )}
                    </button>

                    {isActiveInGraph && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onClearStudyMetadata(studyDetail.accession);
                            setSelectedCoreFields(new Set());
                            setSelectedExtraKeys(new Set());
                            setStatusMessage(
                              `Cleared optional metadata fields from ${studyDetail.accession}.`
                            );
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Clear All Metadata
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onRemoveStudies([studyDetail.accession]);
                            setStatusMessage(`Removed ${studyDetail.accession} from the graph.`);
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove Study
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Granular Metadata Checkboxes */}
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6">
                  {/* Core OSDR Metadata Fields */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Core OSDR Metadata Fields (Check to include / uncheck to remove)
                      </h4>
                      <button
                        type="button"
                        onClick={() => {
                          const allKeys: CoreStudyFieldKey[] = [
                            'name',
                            'organism',
                            'mission',
                            'hardware',
                            'assay',
                            'description',
                          ];
                          if (selectedCoreFields.size === allKeys.length) {
                            setSelectedCoreFields(new Set());
                          } else {
                            setSelectedCoreFields(new Set(allKeys));
                          }
                        }}
                        className="text-[11px] text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer"
                      >
                        Toggle all
                      </button>
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                      {CORE_FIELD_LABELS.map(({ key, label }) => {
                        const value = getCoreValue(studyDetail, key);
                        if (!value) return null;
                        const checked = selectedCoreFields.has(key);
                        return (
                          <label
                            key={key}
                            className="py-2.5 flex items-start gap-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCoreField(key)}
                              className="mt-0.5 accent-sky-600 dark:accent-sky-400 cursor-pointer"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="font-medium text-slate-800 dark:text-slate-300">
                                {label}
                              </div>
                              <div className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed line-clamp-3">
                                {value}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Extended OSDR API Metadata Attributes */}
                  {Object.keys(studyDetail.metadataFields).length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Extended OSDR API Attributes
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            const keys = Object.keys(studyDetail.metadataFields);
                            if (selectedExtraKeys.size === keys.length) {
                              setSelectedExtraKeys(new Set());
                            } else {
                              setSelectedExtraKeys(new Set(keys));
                            }
                          }}
                          className="text-[11px] text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer"
                        >
                          Toggle all
                        </button>
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                        {Object.entries(studyDetail.metadataFields).map(([k, v]) => {
                          const checked = selectedExtraKeys.has(k);
                          return (
                            <label
                              key={k}
                              className="py-2 flex items-start gap-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleExtraKey(k)}
                                className="mt-0.5 accent-sky-600 dark:accent-sky-400 cursor-pointer"
                              />
                              <div className="flex-1 min-w-0 flex items-baseline justify-between gap-4">
                                <span className="text-slate-500 dark:text-slate-400 shrink-0">
                                  {k.replace(/_/g, ' ')}
                                </span>
                                <span className="font-mono text-slate-800 dark:text-slate-200 text-right break-words">
                                  {v}
                                </span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Auto-Mapped PO / PECO Ontology Links */}
                  {studyDetail.suggestedOntologies.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                        Auto-Mapped PO & PECO Ontology Links
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border-y border-slate-200 dark:border-slate-700/70">
                        {studyDetail.suggestedOntologies.map((onto) => {
                          const cfg = LAYER_CONFIGS[onto.layer];
                          const checked = selectedOntologyIds.has(onto.id);
                          return (
                            <label
                              key={onto.id}
                              className="py-2.5 flex items-start gap-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleOntology(onto.id)}
                                className="mt-0.5 accent-sky-600 dark:accent-sky-400 cursor-pointer"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span style={{ color: cfg.color }} aria-hidden="true">
                                    {cfg.shapeGlyph}
                                  </span>
                                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    {onto.id}
                                  </span>
                                  <span className="text-slate-700 dark:text-slate-300">
                                    ({onto.name})
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500 ml-auto">
                                    {onto.relation}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {onto.reason}
                                </div>
                              </div>
                              {checked && (
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
