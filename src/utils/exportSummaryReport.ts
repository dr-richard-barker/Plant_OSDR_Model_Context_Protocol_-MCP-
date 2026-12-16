import {
  GoAspect,
  GoEnrichmentResponse,
  GraphEdgeData,
  GraphNodeData,
  KeggEnrichmentResponse,
  NodeLayer,
  SpokeGraphData,
} from '../types/graph';
import { formatLog2FC, formatSciNumber } from './graphParser';

export interface NeighborhoodSelectionContext {
  graph: SpokeGraphData;
  selectedNode: GraphNodeData | null;
  selectedEdge: GraphEdgeData | null;
  focusedNodeId: string | null;
  pathwayHighlightIds: string[] | null;
  activePathwayId: string | null;
  aiHighlight: { nodeIds: string[]; edgeIds: string[] } | null;
  multiSelectedGeneIds: string[];
  searchQuery: string;
  layerFilter: NodeLayer | 'ALL';
  goAspect: GoAspect;
}

export interface NeighborhoodSubgraph {
  scopeKind:
    | 'node'
    | 'edge'
    | 'cluster'
    | 'enrichment'
    | 'ai'
    | 'search'
    | 'layer'
    | 'full';
  scopeLabel: string;
  slug: string;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  agiGenes: string[];
  orthologMappedCount: number;
}

export interface SummaryReportPayload {
  schema: 'spoke-plant-genelab-report/v1';
  generatedAt: string;
  dataset: {
    name: string;
    source: string;
    totalGraphNodes: number;
    totalGraphEdges: number;
  };
  scope: {
    kind: NeighborhoodSubgraph['scopeKind'];
    label: string;
    nodeCount: number;
    edgeCount: number;
    layerCounts: Record<NodeLayer, number>;
    relationCounts: Record<string, number>;
  };
  focalElement?: {
    kind: 'node' | 'edge';
    data: GraphNodeData | GraphEdgeData;
  };
  neighborhood: {
    nodes: GraphNodeData[];
    edges: GraphEdgeData[];
  };
  enrichment: {
    agiGenes: string[];
    orthologMappedCount: number;
    kegg: KeggEnrichmentResponse | null;
    go: GoEnrichmentResponse | null;
    errors: string[];
  };
}

const AGI_RE = /^AT[1-5MC]G\d{5}$/i;

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || 'spoke-neighborhood'
  );
}

function escapeMdCell(value: string | number | undefined | null): string {
  if (value === undefined || value === null || value === '') return '—';
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function extractActiveNeighborhood(ctx: NeighborhoodSelectionContext): NeighborhoodSubgraph {
  const {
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
  } = ctx;

  const nodeMap = new Map<string, GraphNodeData>();
  graph.nodes.forEach((n) => nodeMap.set(n.id, n));

  const mgeneToGeneHub = new Map<string, string>();
  for (const edge of graph.edges) {
    if (edge.relation === 'IS_ORTHOLOG_OF_MGtG') {
      mgeneToGeneHub.set(edge.source, edge.target);
    }
  }

  let scopeKind: NeighborhoodSubgraph['scopeKind'] = 'full';
  let scopeLabel = `Full Active Graph (${graph.name})`;
  const keptNodeIds = new Set<string>();
  const keptEdgeIds = new Set<string>();

  const includeClosedNeighborhood = (seedIds: Iterable<string>) => {
    const seeds = new Set(seedIds);
    seeds.forEach((id) => {
      if (nodeMap.has(id)) keptNodeIds.add(id);
    });
    for (const edge of graph.edges) {
      if (seeds.has(edge.source) || seeds.has(edge.target)) {
        keptEdgeIds.add(edge.id);
        keptNodeIds.add(edge.source);
        keptNodeIds.add(edge.target);
      }
    }
  };

  if (selectedNode) {
    scopeKind = 'node';
    scopeLabel = `${selectedNode.layer} Neighborhood: ${selectedNode.id}${
      selectedNode.symbol ? ` (${selectedNode.symbol})` : selectedNode.name ? ` — ${selectedNode.name}` : ''
    }`;
    includeClosedNeighborhood([selectedNode.id]);

    // If inspecting a Study, also include IS_ORTHOLOG_OF_MGtG bridges from its crop MGenes to TAIR10 hubs
    if (selectedNode.layer === 'Study') {
      const mgenesInHood = new Set(
        Array.from(keptNodeIds).filter((id) => nodeMap.get(id)?.layer === 'MGene')
      );
      for (const edge of graph.edges) {
        if (edge.relation === 'IS_ORTHOLOG_OF_MGtG' && mgenesInHood.has(edge.source)) {
          keptEdgeIds.add(edge.id);
          keptNodeIds.add(edge.target);
        }
      }
    }
  } else if (selectedEdge) {
    scopeKind = 'edge';
    scopeLabel = `Edge Neighborhood: ${selectedEdge.source} -> ${selectedEdge.target} (${selectedEdge.relation})`;
    includeClosedNeighborhood([selectedEdge.source, selectedEdge.target]);
  } else if (multiSelectedGeneIds.length >= 2) {
    scopeKind = 'cluster';
    scopeLabel = `Selected Gene Cluster (${multiSelectedGeneIds.length} genes)`;
    includeClosedNeighborhood(multiSelectedGeneIds);
  } else if (pathwayHighlightIds && pathwayHighlightIds.length > 0) {
    scopeKind = 'enrichment';
    scopeLabel = activePathwayId
      ? `Enrichment Subgraph: ${activePathwayId}`
      : 'Highlighted Enrichment Subgraph';
    includeClosedNeighborhood(pathwayHighlightIds);
  } else if (aiHighlight && (aiHighlight.nodeIds.length > 0 || aiHighlight.edgeIds.length > 0)) {
    scopeKind = 'ai';
    scopeLabel = 'Gemini Query Subgraph';
    aiHighlight.nodeIds.forEach((id) => {
      if (nodeMap.has(id)) keptNodeIds.add(id);
    });
    const edgeSet = new Set(aiHighlight.edgeIds);
    for (const edge of graph.edges) {
      if (
        edgeSet.has(edge.id) ||
        (edgeSet.size === 0 && keptNodeIds.has(edge.source) && keptNodeIds.has(edge.target))
      ) {
        keptEdgeIds.add(edge.id);
        keptNodeIds.add(edge.source);
        keptNodeIds.add(edge.target);
      }
    }
  } else if (focusedNodeId && nodeMap.has(focusedNodeId)) {
    const fNode = nodeMap.get(focusedNodeId)!;
    scopeKind = 'node';
    scopeLabel = `Focused Neighborhood: ${fNode.id}`;
    includeClosedNeighborhood([focusedNodeId]);
  } else if (searchQuery.trim().length > 0) {
    const q = searchQuery.trim().toLowerCase();
    const matched = graph.nodes
      .filter((d) => {
        if (layerFilter !== 'ALL' && d.layer !== layerFilter) return false;
        const hay = [d.id, d.curie, d.label, d.name, d.symbol, d.organism, d.hardware, d.mission, d.ontology]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .map((n) => n.id);
    scopeKind = 'search';
    scopeLabel = `Search Neighborhood: "${searchQuery.trim()}"`;
    includeClosedNeighborhood(matched);
  } else if (layerFilter !== 'ALL') {
    scopeKind = 'layer';
    scopeLabel = `Layer Subgraph: ${layerFilter}`;
    const matched = graph.nodes.filter((n) => n.layer === layerFilter).map((n) => n.id);
    includeClosedNeighborhood(matched);
  } else {
    graph.nodes.forEach((n) => keptNodeIds.add(n.id));
    graph.edges.forEach((e) => keptEdgeIds.add(e.id));
  }

  const nodes = graph.nodes.filter((n) => keptNodeIds.has(n.id));
  const edges = graph.edges.filter((e) => keptEdgeIds.has(e.id));

  // Derive TAIR10 AGI genes from neighborhood Gene nodes + ortholog-mapped MGene hubs
  const agiSet = new Set<string>();
  let orthologMappedCount = 0;
  for (const node of nodes) {
    if (node.layer === 'Gene' && AGI_RE.test(node.id)) {
      agiSet.add(node.id.toUpperCase());
    } else if (node.layer === 'MGene') {
      const hub = mgeneToGeneHub.get(node.id);
      if (hub && AGI_RE.test(hub)) {
        agiSet.add(hub.toUpperCase());
        orthologMappedCount += 1;
      }
    }
  }

  const slug =
    selectedNode?.id
      ? `spoke-report-${slugify(selectedNode.id)}`
      : selectedEdge
      ? `spoke-report-${slugify(`${selectedEdge.source}-${selectedEdge.target}`)}`
      : activePathwayId
      ? `spoke-report-${slugify(activePathwayId)}`
      : `spoke-report-${slugify(scopeKind)}`;

  return {
    scopeKind,
    scopeLabel,
    slug,
    nodes,
    edges,
    agiGenes: Array.from(agiSet).sort(),
    orthologMappedCount,
  };
}

export async function buildSummaryReport(
  ctx: NeighborhoodSelectionContext
): Promise<{ payload: SummaryReportPayload; slug: string }> {
  const hood = extractActiveNeighborhood(ctx);

  const layerCounts: Record<NodeLayer, number> = {
    Study: 0,
    Anatomy: 0,
    Factor: 0,
    Gene: 0,
    MGene: 0,
  };
  hood.nodes.forEach((n) => {
    layerCounts[n.layer] += 1;
  });

  const relationCounts: Record<string, number> = {};
  hood.edges.forEach((e) => {
    relationCounts[e.relation] = (relationCounts[e.relation] ?? 0) + 1;
  });

  let kegg: KeggEnrichmentResponse | null = null;
  let go: GoEnrichmentResponse | null = null;
  const errors: string[] = [];

  if (hood.agiGenes.length > 0) {
    const [keggRes, goRes] = await Promise.allSettled([
      fetch('/api/kegg/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ genes: hood.agiGenes }),
      }).then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.error || `KEGG HTTP ${r.status}`);
        return d as KeggEnrichmentResponse;
      }),
      fetch('/api/go/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ genes: hood.agiGenes, aspect: ctx.goAspect }),
      }).then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.error || `GO HTTP ${r.status}`);
        return d as GoEnrichmentResponse;
      }),
    ]);

    if (keggRes.status === 'fulfilled') {
      kegg = keggRes.value;
    } else {
      errors.push(`KEGG enrichment unavailable: ${keggRes.reason?.message || 'request failed'}`);
    }

    if (goRes.status === 'fulfilled') {
      go = goRes.value;
    } else {
      errors.push(`GO (${ctx.goAspect}) enrichment unavailable: ${goRes.reason?.message || 'request failed'}`);
    }
  }

  const focalElement = ctx.selectedNode
    ? { kind: 'node' as const, data: ctx.selectedNode }
    : ctx.selectedEdge
    ? { kind: 'edge' as const, data: ctx.selectedEdge }
    : undefined;

  const payload: SummaryReportPayload = {
    schema: 'spoke-plant-genelab-report/v1',
    generatedAt: new Date().toISOString(),
    dataset: {
      name: ctx.graph.name,
      source: ctx.graph.source,
      totalGraphNodes: ctx.graph.nodes.length,
      totalGraphEdges: ctx.graph.edges.length,
    },
    scope: {
      kind: hood.scopeKind,
      label: hood.scopeLabel,
      nodeCount: hood.nodes.length,
      edgeCount: hood.edges.length,
      layerCounts,
      relationCounts,
    },
    focalElement,
    neighborhood: {
      nodes: hood.nodes,
      edges: hood.edges,
    },
    enrichment: {
      agiGenes: hood.agiGenes,
      orthologMappedCount: hood.orthologMappedCount,
      kegg,
      go,
      errors,
    },
  };

  return { payload, slug: hood.slug };
}

export function formatSummaryReportMarkdown(report: SummaryReportPayload): string {
  const nodeMap = new Map<string, GraphNodeData>();
  report.neighborhood.nodes.forEach((n) => nodeMap.set(n.id, n));

  const lines: string[] = [];
  lines.push(`# SPOKE-Plant-GeneLab Summary Report`);
  lines.push('');
  lines.push(`- **Scope:** ${report.scope.label}`);
  lines.push(`- **Dataset:** ${report.dataset.name} (${report.dataset.source})`);
  lines.push(`- **Generated:** ${report.generatedAt}`);
  lines.push(
    `- **Neighborhood Size:** ${report.scope.nodeCount} nodes, ${report.scope.edgeCount} edges (out of ${report.dataset.totalGraphNodes} nodes / ${report.dataset.totalGraphEdges} edges total)`
  );
  lines.push(
    `- **Layer Breakdown:** Study (${report.scope.layerCounts.Study}), Anatomy (${report.scope.layerCounts.Anatomy}), Factor (${report.scope.layerCounts.Factor}), Gene (${report.scope.layerCounts.Gene}), MGene (${report.scope.layerCounts.MGene})`
  );
  lines.push('');

  // Focal node or edge details
  if (report.focalElement?.kind === 'node') {
    const n = report.focalElement.data as GraphNodeData;
    lines.push(`## Focal Node: \`${n.id}\`${n.symbol ? ` (${n.symbol})` : ''}`);
    lines.push('');
    lines.push(`- **Layer:** ${n.layer}`);
    lines.push(`- **Ontology CURIE:** \`${n.curie}\``);
    if (n.name) lines.push(`- **Name:** ${n.name}`);
    if (n.organism) lines.push(`- **Organism:** ${n.organism}`);
    if (n.mission) lines.push(`- **Mission:** ${n.mission}`);
    if (n.hardware) lines.push(`- **Flight Hardware:** ${n.hardware}`);
    if (n.assay) lines.push(`- **Assay Technology:** ${n.assay}`);
    if (n.external_url) lines.push(`- **External Record:** ${n.external_url}`);
    if (n.description) {
      lines.push('');
      lines.push(`> ${n.description}`);
    }
    lines.push('');
  } else if (report.focalElement?.kind === 'edge') {
    const e = report.focalElement.data as GraphEdgeData;
    lines.push(`## Focal Edge: \`${e.source}\` → \`${e.target}\` (\`${e.relation}\`)`);
    lines.push('');
    if (typeof e.log2fc === 'number') lines.push(`- **log2 Fold Change:** ${formatLog2FC(e.log2fc)}`);
    if (typeof e.adj_p === 'number') lines.push(`- **Adjusted p-value:** ${formatSciNumber(e.adj_p)}`);
    if (e.anatomy) lines.push(`- **Assayed Anatomy:** ${e.anatomy}`);
    if (e.contrast) lines.push(`- **Contrast:** ${e.contrast}`);
    if (typeof e.sequence_identity === 'number') {
      lines.push(`- **Sequence Identity:** ${e.sequence_identity.toFixed(1)}%`);
    }
    if (e.notes) lines.push(`- **Notes:** ${e.notes}`);
    lines.push('');
  }

  // Studies in neighborhood
  const studies = report.neighborhood.nodes.filter((n) => n.layer === 'Study');
  if (studies.length > 0) {
    lines.push(`## NASA OSDR Studies (${studies.length})`);
    lines.push('');
    lines.push('| Accession | Organism | Hardware / Mission | Title |');
    lines.push('| --- | --- | --- | --- |');
    for (const s of studies) {
      const hw = [s.hardware, s.mission].filter(Boolean).join(' · ');
      lines.push(
        `| \`${escapeMdCell(s.id)}\` | ${escapeMdCell(s.organism)} | ${escapeMdCell(hw)} | ${escapeMdCell(s.name)} |`
      );
    }
    lines.push('');
  }

  // Anatomy & Exposure Factors
  const contextNodes = report.neighborhood.nodes.filter(
    (n) => n.layer === 'Anatomy' || n.layer === 'Factor'
  );
  if (contextNodes.length > 0) {
    lines.push(`## Plant Ontology & Experimental Conditions (${contextNodes.length})`);
    lines.push('');
    lines.push('| Layer | CURIE | Term | Authority |');
    lines.push('| --- | --- | --- | --- |');
    for (const c of contextNodes) {
      lines.push(
        `| ${escapeMdCell(c.layer)} | \`${escapeMdCell(c.curie)}\` | ${escapeMdCell(c.name)} | ${escapeMdCell(c.ontology)} |`
      );
    }
    lines.push('');
  }

  // Differential Expression edges
  const deEdges = report.neighborhood.edges
    .filter((e) => e.relation === 'MEASURED_DE')
    .sort((a, b) => Math.abs(b.log2fc ?? 0) - Math.abs(a.log2fc ?? 0));
  if (deEdges.length > 0) {
    lines.push(`## Differential Expression (\`MEASURED_DE\`, ${deEdges.length} edges)`);
    lines.push('');
    lines.push('| Study | Locus | Symbol | Anatomy | log2FC | adj_p | Contrast |');
    lines.push('| --- | --- | --- | --- | ---: | ---: | --- |');
    for (const e of deEdges) {
      const target = nodeMap.get(e.target);
      lines.push(
        `| \`${escapeMdCell(e.source)}\` | \`${escapeMdCell(e.target)}\` | ${escapeMdCell(target?.symbol)} | ${escapeMdCell(e.anatomy)} | ${formatLog2FC(e.log2fc)} | ${formatSciNumber(e.adj_p)} | ${escapeMdCell(e.contrast)} |`
      );
    }
    lines.push('');
  }

  // Cross-species orthology edges
  const orthoEdges = report.neighborhood.edges.filter((e) => e.relation === 'IS_ORTHOLOG_OF_MGtG');
  if (orthoEdges.length > 0) {
    lines.push(`## Cross-Species Orthology (\`IS_ORTHOLOG_OF_MGtG\`, ${orthoEdges.length} edges)`);
    lines.push('');
    lines.push('| Crop MGene | TAIR10 Hub | Identity | Type | Pipeline |');
    lines.push('| --- | --- | ---: | --- | --- |');
    for (const e of orthoEdges) {
      const src = nodeMap.get(e.source);
      const tgt = nodeMap.get(e.target);
      lines.push(
        `| \`${escapeMdCell(e.source)}\`${src?.symbol ? ` (${escapeMdCell(src.symbol)})` : ''} | \`${escapeMdCell(e.target)}\`${tgt?.symbol ? ` (${escapeMdCell(tgt.symbol)})` : ''} | ${
          typeof e.sequence_identity === 'number' ? `${e.sequence_identity.toFixed(1)}%` : '—'
        } | ${escapeMdCell(e.ortholog_type)} | ${escapeMdCell(e.orthology_source)} |`
      );
    }
    lines.push('');
  }

  // Functional Enrichment Statistics
  lines.push(`## Functional Enrichment Statistics`);
  lines.push('');
  lines.push(
    `- **Query TAIR10 Loci (${report.enrichment.agiGenes.length}):** ${
      report.enrichment.agiGenes.length > 0
        ? report.enrichment.agiGenes.map((g) => `\`${g}\``).join(', ')
        : 'None in selected neighborhood'
    }${report.enrichment.orthologMappedCount > 0 ? ` *(includes ${report.enrichment.orthologMappedCount} ortholog-mapped crop loci)*` : ''}`
  );
  if (report.enrichment.errors.length > 0) {
    for (const err of report.enrichment.errors) {
      lines.push(`- **Warning:** ${err}`);
    }
  }
  lines.push('');

  // KEGG Table
  const kegg = report.enrichment.kegg;
  if (kegg) {
    lines.push(
      `### KEGG Pathway Enrichment (${kegg.organism} · ${kegg.annotatedInputCount}/${kegg.inputCount} mapped · N=${kegg.backgroundSize.toLocaleString()})`
    );
    lines.push('');
    if (kegg.pathways.length === 0) {
      lines.push('_No KEGG pathways annotated for the TAIR10 loci in this neighborhood._');
    } else {
      lines.push('| Pathway ID | Pathway Name | Hits (k/K) | Fold | p-value | FDR | Matched Genes |');
      lines.push('| --- | --- | ---: | ---: | ---: | ---: | --- |');
      for (const p of kegg.pathways) {
        lines.push(
          `| [\`${escapeMdCell(p.pathwayId)}\`](${p.keggUrl}) | ${escapeMdCell(p.name)} | ${p.overlapCount}/${p.pathwaySize} | ${p.foldEnrichment.toFixed(2)}× | ${formatSciNumber(p.pValue)} | ${formatSciNumber(p.fdr)} | ${escapeMdCell(p.matchedGenes.join(', '))} |`
        );
      }
    }
    lines.push('');
  }

  // GO Table
  const go = report.enrichment.go;
  if (go) {
    lines.push(
      `### Gene Ontology Enrichment — ${go.aspect} (${go.source} · ${go.annotatedInputCount}/${go.inputCount} mapped · N=${go.backgroundSize.toLocaleString()})`
    );
    lines.push('');
    if (go.terms.length === 0) {
      lines.push(`_No ${go.aspect} terms returned for the TAIR10 loci in this neighborhood._`);
    } else {
      lines.push('| GO ID | Term | Hits (k/K) | Fold | -log10(FDR) | FDR | Matched Genes |');
      lines.push('| --- | --- | ---: | ---: | ---: | ---: | --- |');
      for (const t of go.terms) {
        const negLog10 = -Math.log10(Math.max(t.fdr, 1e-300));
        lines.push(
          `| [\`${escapeMdCell(t.goId)}\`](${t.amigoUrl}) | ${escapeMdCell(t.name)} | ${t.overlapCount}/${t.termSize} | ${t.foldEnrichment.toFixed(2)}× | ${negLog10.toFixed(2)} | ${formatSciNumber(t.fdr)} | ${escapeMdCell(t.matchedGenes.join(', '))} |`
        );
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
