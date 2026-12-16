export type NodeLayer = 'Study' | 'Anatomy' | 'Factor' | 'Gene' | 'MGene';

export type EdgeRelation =
  | 'PERFORMED_ON_SpA'
  | 'EXPOSED_TO_SeF'
  | 'MEASURED_DE'
  | 'IS_ORTHOLOG_OF_MGtG';

export interface GraphNodeData {
  id: string;
  label: string;
  layer: NodeLayer;
  curie: string;
  name?: string;
  symbol?: string;
  organism?: string;
  taxon_id?: string;
  mission?: string;
  hardware?: string;
  assay?: string;
  ontology?: string;
  description?: string;
  external_url?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}

export interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  relation: EdgeRelation;
  label?: string;
  log2fc?: number;
  adj_p?: number;
  base_mean?: number;
  contrast?: string;
  anatomy?: string;
  anatomy_curie?: string;
  hardware?: string;
  duration?: string;
  orthology_source?: string;
  sequence_identity?: number;
  ortholog_type?: string;
  notes?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}

export interface SpokeGraphData {
  name: string;
  source: string;
  generatedAt?: string;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
}

export interface AiQueryFinding {
  title: string;
  relation: string;
  detail: string;
  nodeIds: string[];
  edgeId?: string;
}

export interface AiQueryResult {
  question: string;
  summary: string;
  highlightedNodeIds: string[];
  highlightedEdgeIds: string[];
  matchingFindings: AiQueryFinding[];
}

export type ChatPersonaRole = 'analyst' | 'pathway' | 'designer';

export interface ChatThreadMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  personaRole?: ChatPersonaRole;
  result?: AiQueryResult;
}

export interface KeggPathwayHit {
  pathwayId: string;
  name: string;
  overlapCount: number;
  pathwaySize: number;
  queryAnnotatedCount: number;
  backgroundSize: number;
  foldEnrichment: number;
  pValue: number;
  fdr: number;
  matchedGenes: string[];
  keggUrl: string;
}

export interface KeggEnrichmentResponse {
  organism: string;
  inputCount: number;
  annotatedInputCount: number;
  backgroundSize: number;
  pathways: KeggPathwayHit[];
}

export interface GoTermHit {
  goId: string;
  name: string;
  description: string;
  overlapCount: number;
  termSize: number;
  queryAnnotatedCount: number;
  backgroundSize: number;
  foldEnrichment: number;
  fdr: number;
  matchedGenes: string[];
  evidenceCodes: string[];
  amigoUrl: string;
}

export type GoAspect = 'GO:BP' | 'GO:MF' | 'GO:CC';

export interface GoEnrichmentResponse {
  organism: string;
  aspect: GoAspect;
  source: string;
  inputCount: number;
  annotatedInputCount: number;
  backgroundSize: number;
  terms: GoTermHit[];
}

export interface OsdrCatalogEntry {
  accession: string;
  organisms: string[];
  materials: string[];
  isPlant: boolean;
  isMicrobiome?: boolean;
}

export type MicrobiomeTaxRank = 'phylum' | 'class' | 'order' | 'family' | 'genus' | 'species';

export interface MicrobiomeFileInfo {
  filename: string;
  pipeline: 'amplicon' | 'metagenomics' | 'custom';
  marker?: string;
  downloadUrl?: string;
}

export interface MicrobiomeSampleDiversity {
  sample: string;
  totalReads: number;
  observedTaxa: number;
  shannon: number;
  simpson: number;
}

export interface MicrobiomeTaxonStat {
  taxon: string;
  meanPct: number;
  maxPct: number;
  prevalencePct: number;
}

export interface MicrobiomeRankSummary {
  rank: MicrobiomeTaxRank;
  topTaxa: string[];
  samples: Array<{
    sample: string;
    values: Record<string, number>;
  }>;
  meanAbundance: MicrobiomeTaxonStat[];
}

export interface MicrobiomeDatasetResponse {
  accession: string;
  availableFiles: MicrobiomeFileInfo[];
  selectedFile: MicrobiomeFileInfo | null;
  pipeline: 'amplicon' | 'metagenomics' | 'custom';
  featureCount: number;
  sampleCount: number;
  displayedSampleCount: number;
  availableRanks: MicrobiomeTaxRank[];
  diversity: MicrobiomeSampleDiversity[];
  ranks: Partial<Record<MicrobiomeTaxRank, MicrobiomeRankSummary>>;
  note?: string;
}

export interface OsdrOntologySuggestion {
  id: string;
  curie: string;
  name: string;
  layer: 'Anatomy' | 'Factor';
  relation: 'PERFORMED_ON_SpA' | 'EXPOSED_TO_SeF';
  ontology: string;
  reason: string;
}

export interface OsdrStudyMetadata {
  accession: string;
  title: string;
  description: string;
  organism: string;
  mission: string;
  hardware: string;
  assay: string;
  flightProgram: string;
  identifiers: string;
  projectType: string;
  managingCenter: string;
  materialType: string;
  factorNames: string[];
  publicationTitle: string;
  releaseDate: string;
  fundingAgency: string;
  externalUrl: string;
  metadataFields: Record<string, string>;
  suggestedOntologies: OsdrOntologySuggestion[];
}

export type GraphLayoutType = 'layered' | 'cose' | 'concentric' | 'breadthfirst';

export interface LayerConfig {
  layer: NodeLayer;
  label: string;
  shortDesc: string;
  color: string;
  borderColor: string;
  shape: 'round-rectangle' | 'hexagon' | 'diamond' | 'ellipse' | 'round-triangle';
  shapeGlyph: string;
}

export const LAYER_CONFIGS: Record<NodeLayer, LayerConfig> = {
  Study: {
    layer: 'Study',
    label: 'Study',
    shortDesc: 'NASA OSDR accessions',
    color: '#38bdf8',
    borderColor: '#7dd3fc',
    shape: 'round-rectangle',
    shapeGlyph: '■',
  },
  Anatomy: {
    layer: 'Anatomy',
    label: 'Anatomy',
    shortDesc: 'Plant Ontology (PO)',
    color: '#4ade80',
    borderColor: '#86efac',
    shape: 'hexagon',
    shapeGlyph: '⬡',
  },
  Factor: {
    layer: 'Factor',
    label: 'Factor',
    shortDesc: 'PECO stress / hardware',
    color: '#f59e0b',
    borderColor: '#fcd34d',
    shape: 'diamond',
    shapeGlyph: '◆',
  },
  Gene: {
    layer: 'Gene',
    label: 'Gene',
    shortDesc: 'TAIR10 AGI locus hubs',
    color: '#f43f5e',
    borderColor: '#fda4af',
    shape: 'ellipse',
    shapeGlyph: '●',
  },
  MGene: {
    layer: 'MGene',
    label: 'MGene',
    shortDesc: 'Model / crop genes',
    color: '#a855f7',
    borderColor: '#d8b4fe',
    shape: 'round-triangle',
    shapeGlyph: '▲',
  },
};

export const EDGE_RELATION_META: Record<
  EdgeRelation,
  { label: string; shortLabel: string; color: string; lineStyle: 'solid' | 'dashed' | 'dotted' }
> = {
  PERFORMED_ON_SpA: {
    label: 'PERFORMED_ON_SpA',
    shortLabel: 'Assayed Anatomy',
    color: '#4ade80',
    lineStyle: 'solid',
  },
  EXPOSED_TO_SeF: {
    label: 'EXPOSED_TO_SeF',
    shortLabel: 'Exposure Factor',
    color: '#f59e0b',
    lineStyle: 'dashed',
  },
  MEASURED_DE: {
    label: 'MEASURED_DE',
    shortLabel: 'Differential Expression',
    color: '#f43f5e',
    lineStyle: 'solid',
  },
  IS_ORTHOLOG_OF_MGtG: {
    label: 'IS_ORTHOLOG_OF_MGtG',
    shortLabel: 'Ortholog Mapping',
    color: '#a855f7',
    lineStyle: 'dotted',
  },
};
