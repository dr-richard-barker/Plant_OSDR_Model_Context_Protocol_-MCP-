import {
  GraphEdgeData,
  GraphNodeData,
  OsdrOntologySuggestion,
  OsdrStudyMetadata,
  SpokeGraphData,
} from '../types/graph';

export type CoreStudyFieldKey =
  | 'name'
  | 'organism'
  | 'mission'
  | 'hardware'
  | 'assay'
  | 'description';

export interface UpsertStudyOptions {
  includedCoreFields?: Set<CoreStudyFieldKey>;
  includedExtraKeys?: Set<string>;
  includedOntologyIds?: Set<string>;
}

const ALL_CORE_FIELDS: CoreStudyFieldKey[] = [
  'name',
  'organism',
  'mission',
  'hardware',
  'assay',
  'description',
];

function buildOntologyNode(suggestion: OsdrOntologySuggestion): GraphNodeData {
  const ontoCode = suggestion.layer === 'Anatomy' ? 'PO' : 'PECO';
  const iriId = suggestion.id.replace(':', '_');
  return {
    id: suggestion.id,
    label: `${suggestion.id} (${suggestion.name})`,
    layer: suggestion.layer,
    curie: suggestion.curie,
    name: suggestion.name,
    ontology: suggestion.ontology,
    description: `${suggestion.name} — added automatically from NASA OSDR study metadata mapping.`,
    external_url: `https://ontobee.org/ontology/${ontoCode}?iri=http://purl.obolibrary.org/obo/${iriId}`,
  };
}

export function upsertStudyFromOsdr(
  graph: SpokeGraphData,
  osdr: OsdrStudyMetadata,
  options?: UpsertStudyOptions
): SpokeGraphData {
  const coreSet = options?.includedCoreFields ?? new Set<CoreStudyFieldKey>(ALL_CORE_FIELDS);
  const extraSet =
    options?.includedExtraKeys ?? new Set<string>(Object.keys(osdr.metadataFields || {}));
  const ontologySet =
    options?.includedOntologyIds ?? new Set<string>(osdr.suggestedOntologies.map((s) => s.id));

  const nextMetadata: Record<string, string> = {};
  for (const [k, v] of Object.entries(osdr.metadataFields || {})) {
    if (extraSet.has(k) && v) {
      nextMetadata[k] = v;
    }
  }

  const existingNode = graph.nodes.find((n) => n.id === osdr.accession);

  const updatedStudyNode: GraphNodeData = {
    id: osdr.accession,
    label: osdr.accession,
    layer: 'Study',
    curie: `OSDR:${osdr.accession}`,
    ontology: 'NASA OSDR / Biodata API',
    external_url: osdr.externalUrl,
    name: coreSet.has('name') ? osdr.title || existingNode?.name : undefined,
    organism: coreSet.has('organism') ? osdr.organism || undefined : undefined,
    mission: coreSet.has('mission') ? osdr.mission || undefined : undefined,
    hardware: coreSet.has('hardware') ? osdr.hardware || undefined : undefined,
    assay: coreSet.has('assay') ? osdr.assay || undefined : undefined,
    description: coreSet.has('description') ? osdr.description || undefined : undefined,
    taxon_id: existingNode?.taxon_id,
    metadata: Object.keys(nextMetadata).length > 0 ? nextMetadata : undefined,
  };

  const nodeMap = new Map<string, GraphNodeData>();
  graph.nodes.forEach((n) => nodeMap.set(n.id, n));
  nodeMap.set(osdr.accession, updatedStudyNode);

  // Add any newly required PO/PECO nodes
  for (const suggestion of osdr.suggestedOntologies) {
    if (ontologySet.has(suggestion.id) && !nodeMap.has(suggestion.id)) {
      nodeMap.set(suggestion.id, buildOntologyNode(suggestion));
    }
  }

  // Update PERFORMED_ON_SpA / EXPOSED_TO_SeF edges for this study while preserving MEASURED_DE
  const suggestedIds = new Set(osdr.suggestedOntologies.map((s) => s.id));
  const nextEdges: GraphEdgeData[] = graph.edges.filter((edge) => {
    if (edge.source !== osdr.accession) return true;
    if (edge.relation !== 'PERFORMED_ON_SpA' && edge.relation !== 'EXPOSED_TO_SeF') return true;
    // If edge target is one of the managed suggestions, keep only if checked
    if (suggestedIds.has(edge.target)) {
      return ontologySet.has(edge.target);
    }
    return true;
  });

  const existingEdgeKeys = new Set(
    nextEdges.map((e) => `${e.source}|${e.relation}|${e.target}`)
  );

  for (const suggestion of osdr.suggestedOntologies) {
    if (!ontologySet.has(suggestion.id)) continue;
    const key = `${osdr.accession}|${suggestion.relation}|${suggestion.id}`;
    if (!existingEdgeKeys.has(key)) {
      nextEdges.push({
        id: `e-osdr-${osdr.accession}-${suggestion.id}`,
        source: osdr.accession,
        target: suggestion.id,
        relation: suggestion.relation,
        hardware: suggestion.layer === 'Factor' ? osdr.hardware || undefined : undefined,
        notes: `${suggestion.reason} (${osdr.accession}).`,
      });
      existingEdgeKeys.add(key);
    }
  }

  return {
    ...graph,
    source: 'Live NASA OSDR Biodata API + SPOKE Knowledge Graph',
    nodes: Array.from(nodeMap.values()),
    edges: nextEdges,
  };
}

export function removeStudiesFromGraph(
  graph: SpokeGraphData,
  accessionsToRemove: string[]
): SpokeGraphData {
  const removeSet = new Set(accessionsToRemove);
  const remainingEdges = graph.edges.filter(
    (e) => !removeSet.has(e.source) && !removeSet.has(e.target)
  );

  // Determine connected node IDs after edge removal so orphaned non-Study nodes are pruned
  const connectedIds = new Set<string>();
  for (const edge of remainingEdges) {
    connectedIds.add(edge.source);
    connectedIds.add(edge.target);
  }

  const remainingNodes = graph.nodes.filter((node) => {
    if (removeSet.has(node.id)) return false;
    if (node.layer === 'Study') return true;
    return connectedIds.has(node.id);
  });

  return {
    ...graph,
    nodes: remainingNodes,
    edges: remainingEdges,
  };
}

export function removeStudyMetadataField(
  graph: SpokeGraphData,
  studyId: string,
  fieldKey: string
): SpokeGraphData {
  const nextNodes = graph.nodes.map((node) => {
    if (node.id !== studyId) return node;
    const updated: GraphNodeData = {
      ...node,
      metadata: node.metadata ? { ...node.metadata } : undefined,
    };

    switch (fieldKey) {
      case 'Organism':
        updated.organism = undefined;
        break;
      case 'NCBI Taxon':
        updated.taxon_id = undefined;
        break;
      case 'Mission':
        updated.mission = undefined;
        break;
      case 'Flight Hardware':
        updated.hardware = undefined;
        break;
      case 'Assay Technology':
        updated.assay = undefined;
        break;
      case 'Description':
        updated.description = undefined;
        break;
      case 'Title':
        updated.name = undefined;
        break;
      default:
        if (updated.metadata) {
          delete updated.metadata[fieldKey];
          // Also handle display key with spaces vs underscores
          delete updated.metadata[fieldKey.replace(/ /g, '_')];
          if (Object.keys(updated.metadata).length === 0) {
            updated.metadata = undefined;
          }
        }
        break;
    }

    return updated;
  });

  return {
    ...graph,
    nodes: nextNodes,
  };
}

export function clearAllStudyMetadata(graph: SpokeGraphData, studyId: string): SpokeGraphData {
  const nextNodes = graph.nodes.map((node) => {
    if (node.id !== studyId) return node;
    return {
      ...node,
      name: undefined,
      organism: undefined,
      taxon_id: undefined,
      mission: undefined,
      hardware: undefined,
      assay: undefined,
      description: undefined,
      metadata: undefined,
    };
  });

  return {
    ...graph,
    nodes: nextNodes,
  };
}
