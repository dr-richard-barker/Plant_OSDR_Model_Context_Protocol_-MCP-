import { EdgeRelation, GraphEdgeData, GraphNodeData, NodeLayer, SpokeGraphData } from '../types/graph';

function normalizeLayer(raw: unknown, id: string): NodeLayer {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'study' || s === 'osdr' || s === 'glds' || s === 'dataset') return 'Study';
  if (s === 'anatomy' || s === 'po' || s === 'tissue' || s === 'organ' || s === 'plantanatomy') {
    return 'Anatomy';
  }
  if (
    s === 'factor' ||
    s === 'peco' ||
    s === 'condition' ||
    s === 'exposure' ||
    s === 'stress' ||
    s === 'environment'
  ) {
    return 'Factor';
  }
  if (s === 'mgene' || s === 'modelgene' || s === 'cropgene' || s === 'crop_gene' || s === 'ortholog') {
    return 'MGene';
  }
  if (s === 'gene' || s === 'tair' || s === 'tair10' || s === 'agi') return 'Gene';

  // Fallback heuristics from identifier prefix
  const upperId = id.toUpperCase();
  if (upperId.startsWith('OSD-') || upperId.startsWith('GLDS-') || upperId.startsWith('OSDR:')) {
    return 'Study';
  }
  if (upperId.startsWith('PO:') || upperId.startsWith('PO_')) return 'Anatomy';
  if (upperId.startsWith('PECO:') || upperId.startsWith('PECO_')) return 'Factor';
  if (/^AT[1-5MC]G\d{5}/i.test(id)) return 'Gene';
  return 'MGene';
}

function normalizeRelation(raw: unknown): EdgeRelation {
  const s = String(raw || '').trim().toUpperCase();
  if (s.includes('PERFORMED_ON') || s.includes('SPA') || s.includes('ANATOMY')) {
    return 'PERFORMED_ON_SpA';
  }
  if (s.includes('EXPOSED_TO') || s.includes('SEF') || s.includes('FACTOR')) {
    return 'EXPOSED_TO_SeF';
  }
  if (s.includes('ORTHOLOG') || s.includes('MGTG')) {
    return 'IS_ORTHOLOG_OF_MGtG';
  }
  return 'MEASURED_DE';
}

function toFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function extractNode(rawItem: Record<string, unknown>, idx: number): GraphNodeData {
  const d =
    rawItem.data && typeof rawItem.data === 'object'
      ? (rawItem.data as Record<string, unknown>)
      : rawItem;

  const id = String(d.id ?? d.curie ?? d.accession ?? `node_${idx}`).trim();
  const layer = normalizeLayer(d.layer ?? d.type ?? d.node_type ?? d.group ?? d.category, id);
  const curie = String(d.curie ?? d.identifier ?? id).trim();
  const symbol = d.symbol ? String(d.symbol) : undefined;
  const name = d.name ? String(d.name) : d.title ? String(d.title) : undefined;

  let label = d.label ? String(d.label) : id;
  if (!d.label && symbol && symbol !== id) {
    label = `${id} (${symbol})`;
  } else if (!d.label && name && (layer === 'Anatomy' || layer === 'Factor')) {
    label = `${id} (${name})`;
  }

  const knownKeys = new Set([
    'id',
    'label',
    'layer',
    'type',
    'node_type',
    'group',
    'category',
    'curie',
    'identifier',
    'name',
    'title',
    'symbol',
    'organism',
    'species',
    'taxon_id',
    'mission',
    'hardware',
    'assay',
    'ontology',
    'description',
    'external_url',
    'url',
    'metadata',
  ]);

  const extraMeta: Record<string, string | number | boolean | undefined> =
    d.metadata && typeof d.metadata === 'object'
      ? { ...(d.metadata as Record<string, string | number | boolean | undefined>) }
      : {};

  for (const [k, v] of Object.entries(d)) {
    if (!knownKeys.has(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) {
      extraMeta[k] = v;
    }
  }

  return {
    id,
    label,
    layer,
    curie,
    name,
    symbol,
    organism: d.organism ? String(d.organism) : d.species ? String(d.species) : undefined,
    taxon_id: d.taxon_id ? String(d.taxon_id) : undefined,
    mission: d.mission ? String(d.mission) : undefined,
    hardware: d.hardware ? String(d.hardware) : undefined,
    assay: d.assay ? String(d.assay) : undefined,
    ontology: d.ontology ? String(d.ontology) : undefined,
    description: d.description ? String(d.description) : undefined,
    external_url: d.external_url ? String(d.external_url) : d.url ? String(d.url) : undefined,
    metadata: Object.keys(extraMeta).length > 0 ? extraMeta : undefined,
  };
}

function extractEdge(rawItem: Record<string, unknown>, idx: number): GraphEdgeData | null {
  const d =
    rawItem.data && typeof rawItem.data === 'object'
      ? (rawItem.data as Record<string, unknown>)
      : rawItem;

  const source = d.source != null ? String(d.source).trim() : '';
  const target = d.target != null ? String(d.target).trim() : '';
  if (!source || !target) return null;

  const relation = normalizeRelation(d.relation ?? d.type ?? d.edge_type ?? d.interaction ?? d.label);
  const id = d.id ? String(d.id).trim() : `e-${relation}-${source}-${target}-${idx}`;

  const log2fc = toFiniteNumber(d.log2fc ?? d.log2FC ?? d.log2FoldChange ?? d.lfc);
  const adj_p = toFiniteNumber(d.adj_p ?? d.padj ?? d.adj_pval ?? d.fdr ?? d.p_adj);
  const base_mean = toFiniteNumber(d.base_mean ?? d.baseMean);
  const sequence_identity = toFiniteNumber(d.sequence_identity ?? d.identity ?? d.pct_identity);

  return {
    id,
    source,
    target,
    relation,
    label: d.label ? String(d.label) : relation,
    log2fc,
    adj_p,
    base_mean,
    contrast: d.contrast ? String(d.contrast) : undefined,
    anatomy: d.anatomy ? String(d.anatomy) : d.tissue ? String(d.tissue) : undefined,
    anatomy_curie: d.anatomy_curie ? String(d.anatomy_curie) : undefined,
    hardware: d.hardware ? String(d.hardware) : undefined,
    duration: d.duration ? String(d.duration) : undefined,
    orthology_source: d.orthology_source ? String(d.orthology_source) : undefined,
    sequence_identity,
    ortholog_type: d.ortholog_type ? String(d.ortholog_type) : undefined,
    notes: d.notes ? String(d.notes) : d.description ? String(d.description) : undefined,
  };
}

export function parseUploadedGraphJson(rawJson: unknown, fileName: string): SpokeGraphData {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Uploaded file must contain a valid JSON object.');
  }

  const obj = rawJson as Record<string, unknown>;
  let rawNodes: Record<string, unknown>[] = [];
  let rawEdges: Record<string, unknown>[] = [];

  // Format 1: Cytoscape.js { elements: { nodes: [...], edges: [...] } }
  if (obj.elements && !Array.isArray(obj.elements) && typeof obj.elements === 'object') {
    const el = obj.elements as Record<string, unknown>;
    if (Array.isArray(el.nodes)) rawNodes = el.nodes as Record<string, unknown>[];
    if (Array.isArray(el.edges)) rawEdges = el.edges as Record<string, unknown>[];
  }
  // Format 2: Cytoscape.js flat { elements: [...] }
  else if (Array.isArray(obj.elements)) {
    for (const item of obj.elements as Record<string, unknown>[]) {
      const d = (item.data as Record<string, unknown>) || item;
      if (d.source != null && d.target != null) {
        rawEdges.push(item);
      } else {
        rawNodes.push(item);
      }
    }
  }
  // Format 3: Standard pipeline / NetworkX { nodes: [...], edges: [...] | links: [...] }
  else if (Array.isArray(obj.nodes)) {
    rawNodes = obj.nodes as Record<string, unknown>[];
    if (Array.isArray(obj.edges)) {
      rawEdges = obj.edges as Record<string, unknown>[];
    } else if (Array.isArray(obj.links)) {
      rawEdges = obj.links as Record<string, unknown>[];
    }
  } else {
    throw new Error(
      'Unrecognized graph.json structure. Expected { nodes, edges }, { nodes, links }, or Cytoscape { elements: { nodes, edges } }.'
    );
  }

  if (rawNodes.length === 0) {
    throw new Error('The uploaded graph.json contains zero nodes.');
  }

  const nodeMap = new Map<string, GraphNodeData>();
  rawNodes.forEach((rn, idx) => {
    const parsed = extractNode(rn, idx);
    if (!nodeMap.has(parsed.id)) {
      nodeMap.set(parsed.id, parsed);
    }
  });

  const edges: GraphEdgeData[] = [];
  const edgeIds = new Set<string>();
  rawEdges.forEach((re, idx) => {
    const parsed = extractEdge(re, idx);
    if (!parsed) return;
    // Only keep edges whose endpoints exist in the node set
    if (!nodeMap.has(parsed.source) || !nodeMap.has(parsed.target)) return;
    let uniqueId = parsed.id;
    if (edgeIds.has(uniqueId)) {
      uniqueId = `${parsed.id}-${idx}`;
    }
    edgeIds.add(uniqueId);
    edges.push({ ...parsed, id: uniqueId });
  });

  return {
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name : fileName,
    source: `Loaded from ${fileName}`,
    generatedAt: typeof obj.generatedAt === 'string' ? obj.generatedAt : new Date().toISOString().slice(0, 10),
    nodes: Array.from(nodeMap.values()),
    edges,
  };
}

export function formatSciNumber(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  if (Math.abs(n) < 0.001) return n.toExponential(2);
  return n.toFixed(4);
}

export function formatLog2FC(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}
