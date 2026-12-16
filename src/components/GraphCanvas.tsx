import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import cytoscape, { Core, EdgeSingular, ElementDefinition, NodeSingular } from 'cytoscape';
import { Download, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  EDGE_RELATION_META,
  GraphEdgeData,
  GraphLayoutType,
  GraphNodeData,
  LAYER_CONFIGS,
  NodeLayer,
  SpokeGraphData,
} from '../types/graph';
import { formatLog2FC, formatSciNumber } from '../utils/graphParser';
import { serializeCytoscapeToSvg } from '../utils/exportGraphSvg';

export interface GraphCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitView: () => void;
  focusNodes: (nodeIds: string[]) => void;
  selectElement: (kind: 'node' | 'edge', id: string) => void;
  clearSelection: () => void;
  exportPng: () => void;
  exportSvg: () => void;
}

interface GraphCanvasProps {
  graph: SpokeGraphData;
  theme: 'dark' | 'light';
  searchQuery: string;
  layerFilter: NodeLayer | 'ALL';
  studyFilterIds?: string[] | null;
  layoutType: GraphLayoutType;
  aiHighlight: { nodeIds: string[]; edgeIds: string[] } | null;
  pathwayHighlightIds?: string[] | null;
  focusedNodeId: string | null;
  selectedElement: { kind: 'node' | 'edge'; id: string } | null;
  onSelectNode: (node: GraphNodeData | null) => void;
  onSelectEdge: (edge: GraphEdgeData | null) => void;
  onMultiSelectGeneNodes?: (geneIds: string[]) => void;
  onLayerFilterChange: (layer: NodeLayer | 'ALL') => void;
  onMatchCountChange: (count: number | null) => void;
}

interface HoverTooltip {
  x: number;
  y: number;
  title: string;
  subtitle: string;
  metric?: string;
}

function computeLayeredPositions(nodes: GraphNodeData[]): Record<string, { x: number; y: number }> {
  const groups: Record<NodeLayer, GraphNodeData[]> = {
    Factor: [],
    Anatomy: [],
    Study: [],
    Gene: [],
    MGene: [],
  };

  for (const n of nodes) {
    groups[n.layer].push(n);
  }

  const positions: Record<string, { x: number; y: number }> = {};

  // Column 0 (x = 0): Anatomy (top half) & Factor (bottom half)
  const leftColNodes = [...groups.Anatomy, ...groups.Factor];
  const leftSpacing = 96;
  const leftTotalH = (leftColNodes.length - 1) * leftSpacing;
  leftColNodes.forEach((node, idx) => {
    const gapOffset = idx >= groups.Anatomy.length ? 36 : 0;
    positions[node.id] = {
      x: 0,
      y: idx * leftSpacing - leftTotalH / 2 + gapOffset,
    };
  });

  // Column 1 (x = 310): Study hubs
  const studySpacing = 175;
  const studyTotalH = (groups.Study.length - 1) * studySpacing;
  groups.Study.forEach((node, idx) => {
    positions[node.id] = {
      x: 310,
      y: idx * studySpacing - studyTotalH / 2,
    };
  });

  // Column 2 (x = 660): TAIR10 Gene hubs
  const geneSpacing = 82;
  const geneTotalH = (groups.Gene.length - 1) * geneSpacing;
  groups.Gene.forEach((node, idx) => {
    positions[node.id] = {
      x: 660,
      y: idx * geneSpacing - geneTotalH / 2,
    };
  });

  // Column 3 (x = 980): Crop / Model MGenes
  const mgeneSpacing = 98;
  const mgeneTotalH = (groups.MGene.length - 1) * mgeneSpacing;
  groups.MGene.forEach((node, idx) => {
    positions[node.id] = {
      x: 980,
      y: idx * mgeneSpacing - mgeneTotalH / 2,
    };
  });

  return positions;
}

function buildCytoscapeElements(graph: SpokeGraphData): ElementDefinition[] {
  const nodeEls: ElementDefinition[] = graph.nodes.map((node) => ({
    group: 'nodes',
    data: {
      ...node,
      displayLabel:
        node.layer === 'Study'
          ? node.id
          : node.layer === 'Gene' || node.layer === 'MGene'
          ? node.symbol
            ? `${node.id}\n${node.symbol}`
            : node.id
          : node.name
          ? `${node.id}\n${node.name}`
          : node.id,
      nodeColor: LAYER_CONFIGS[node.layer].color,
      nodeBorder: LAYER_CONFIGS[node.layer].borderColor,
      nodeShape: LAYER_CONFIGS[node.layer].shape,
    },
  }));

  const edgeEls: ElementDefinition[] = graph.edges.map((edge) => {
    const meta = EDGE_RELATION_META[edge.relation];
    let edgeColor = meta.color;
    let edgeWidth = 1.6;
    if (edge.relation === 'MEASURED_DE' && typeof edge.log2fc === 'number') {
      edgeColor = edge.log2fc >= 0 ? '#fb7185' : '#38bdf8';
      edgeWidth = Math.min(4.2, Math.max(1.5, 1.2 + Math.abs(edge.log2fc) * 0.75));
    }

    return {
      group: 'edges',
      data: {
        ...edge,
        edgeColor,
        edgeWidth,
        edgeLineStyle: meta.lineStyle,
        edgeShortLabel:
          edge.relation === 'MEASURED_DE' && typeof edge.log2fc === 'number'
            ? `log2FC ${formatLog2FC(edge.log2fc)}`
            : meta.shortLabel,
      },
    };
  });

  return [...nodeEls, ...edgeEls];
}

function getCytoscapeStylesheet(theme: 'dark' | 'light'): cytoscape.StylesheetStyle[] {
  const isDark = theme === 'dark';
  const labelColor = isDark ? '#e2e8f0' : '#0f172a';
  const studyLabelColor = isDark ? '#f8fafc' : '#020617';
  const textBg = isDark ? '#0f172a' : '#f8fafc';
  const highlightBorder = isDark ? '#f8fafc' : '#0f172a';
  const selectedStroke = isDark ? '#f8fafc' : '#0f172a';
  const selectedEdgeText = isDark ? '#ffffff' : '#020617';
  const baseEdgeOpacity = isDark ? 0.52 : 0.72;

  return [
    {
      selector: 'node',
      style: {
        'background-color': 'data(nodeColor)',
        'border-color': isDark ? 'data(nodeBorder)' : '#334155',
        'border-width': isDark ? 1.5 : 1.75,
        shape: 'ellipse',
        width: 34,
        height: 34,
        label: 'data(displayLabel)',
        color: labelColor,
        'font-family': '"IBM Plex Mono", monospace',
        'font-size': 9.5,
        'font-weight': 500,
        'text-valign': 'bottom',
        'text-halign': 'center',
        'text-margin-y': 6,
        'text-wrap': 'wrap',
        'text-max-width': '130px',
        'text-background-color': textBg,
        'text-background-opacity': isDark ? 0.82 : 0.9,
        'text-background-padding': '2px',
        'text-background-shape': 'roundrectangle',
        'transition-property': 'opacity, border-width, border-color, width, height',
        'transition-duration': 180,
      },
    },
    {
      selector: 'node[layer = "Study"]',
      style: {
        shape: 'round-rectangle',
        width: 48,
        height: 34,
        'font-size': 10.5,
        'font-weight': 600,
        color: studyLabelColor,
      },
    },
    {
      selector: 'node[layer = "Anatomy"]',
      style: {
        shape: 'hexagon',
        width: 36,
        height: 36,
      },
    },
    {
      selector: 'node[layer = "Factor"]',
      style: {
        shape: 'diamond',
        width: 36,
        height: 36,
      },
    },
    {
      selector: 'node[layer = "MGene"]',
      style: {
        shape: 'round-triangle',
        width: 36,
        height: 36,
      },
    },
    {
      selector: 'edge',
      style: {
        width: 'data(edgeWidth)',
        'line-color': 'data(edgeColor)',
        'line-style': 'solid',
        'target-arrow-color': 'data(edgeColor)',
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.85,
        'curve-style': 'bezier',
        opacity: baseEdgeOpacity,
        'transition-property': 'opacity, width, line-color',
        'transition-duration': 180,
      },
    },
    {
      selector: 'edge[relation = "EXPOSED_TO_SeF"]',
      style: {
        'line-style': 'dashed',
      },
    },
    {
      selector: 'edge[relation = "IS_ORTHOLOG_OF_MGtG"]',
      style: {
        'line-style': 'dotted',
      },
    },
    {
      selector: 'node.dimmed',
      style: {
        opacity: isDark ? 0.14 : 0.18,
      },
    },
    {
      selector: 'edge.dimmed',
      style: {
        opacity: isDark ? 0.06 : 0.1,
      },
    },
    {
      selector: 'node.highlighted',
      style: {
        opacity: 1,
        'border-width': 3,
        'border-color': highlightBorder,
        'z-index': 20,
      },
    },
    {
      selector: 'edge.highlighted',
      style: {
        opacity: 0.95,
        'z-index': 15,
        label: 'data(edgeShortLabel)',
        color: labelColor,
        'font-family': '"IBM Plex Mono", monospace',
        'font-size': 8.5,
        'text-rotation': 'autorotate',
        'text-background-color': textBg,
        'text-background-opacity': 0.92,
        'text-background-padding': '2px',
      },
    },
    {
      selector: 'node.selected-item',
      style: {
        opacity: 1,
        'border-width': 3.5,
        'border-color': selectedStroke,
        'overlay-color': '#0284c7',
        'overlay-padding': 6,
        'overlay-opacity': 0.22,
        'z-index': 30,
      },
    },
    {
      selector: 'node:selected',
      style: {
        'border-width': 3.5,
        'border-color': selectedStroke,
        'overlay-color': '#38bdf8',
        'overlay-padding': 5,
        'overlay-opacity': 0.2,
      },
    },
    {
      selector: 'edge.selected-item',
      style: {
        opacity: 1,
        width: 4,
        'line-color': selectedStroke,
        'target-arrow-color': selectedStroke,
        label: 'data(edgeShortLabel)',
        color: selectedEdgeText,
        'font-family': '"IBM Plex Mono", monospace',
        'font-size': 9,
        'text-rotation': 'autorotate',
        'text-background-color': textBg,
        'text-background-opacity': 0.96,
        'text-background-padding': '3px',
        'z-index': 30,
      },
    },
  ];
}

export const GraphCanvas = React.forwardRef<GraphCanvasHandle, GraphCanvasProps>(
  (
    {
      graph,
      theme,
      searchQuery,
      layerFilter,
      studyFilterIds,
      layoutType,
      aiHighlight,
      pathwayHighlightIds,
      focusedNodeId,
      selectedElement,
      onSelectNode,
      onSelectEdge,
      onMultiSelectGeneNodes,
      onLayerFilterChange,
      onMatchCountChange,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const cyRef = useRef<Core | null>(null);
    const onMultiSelectRef = useRef(onMultiSelectGeneNodes);
    onMultiSelectRef.current = onMultiSelectGeneNodes;
    const [tooltip, setTooltip] = useState<HoverTooltip | null>(null);

    const nodeLookup = useMemo(() => {
      const map = new Map<string, GraphNodeData>();
      graph.nodes.forEach((n) => map.set(n.id, n));
      return map;
    }, [graph.nodes]);

    const edgeLookup = useMemo(() => {
      const map = new Map<string, GraphEdgeData>();
      graph.edges.forEach((e) => map.set(e.id, e));
      return map;
    }, [graph.edges]);

    const layerCounts = useMemo(() => {
      const counts: Record<NodeLayer, number> = {
        Study: 0,
        Anatomy: 0,
        Factor: 0,
        Gene: 0,
        MGene: 0,
      };
      for (const n of graph.nodes) {
        counts[n.layer] += 1;
      }
      return counts;
    }, [graph.nodes]);

    const runLayout = (cy: Core, mode: GraphLayoutType, nodes: GraphNodeData[]) => {
      if (mode === 'layered') {
        const positions = computeLayeredPositions(nodes);
        cy.layout({
          name: 'preset',
          positions,
          animate: true,
          animationDuration: 360,
          fit: true,
          padding: 46,
        }).run();
      } else if (mode === 'cose') {
        cy.layout({
          name: 'cose',
          animate: true,
          animationDuration: 420,
          nodeRepulsion: () => 18000,
          idealEdgeLength: () => 125,
          gravity: 0.25,
          fit: true,
          padding: 46,
        }).run();
      } else if (mode === 'concentric') {
        const priority: Record<NodeLayer, number> = {
          Study: 4,
          Gene: 3,
          Anatomy: 2,
          Factor: 2,
          MGene: 1,
        };
        cy.layout({
          name: 'concentric',
          concentric: (node: NodeSingular) => priority[node.data('layer') as NodeLayer] ?? 1,
          levelWidth: () => 1,
          minNodeSpacing: 52,
          animate: true,
          animationDuration: 380,
          fit: true,
          padding: 46,
        }).run();
      } else {
        const roots = nodes.filter((n) => n.layer === 'Study').map((n) => `#${CSS.escape(n.id)}`);
        cy.layout({
          name: 'breadthfirst',
          directed: true,
          roots: roots.length > 0 ? roots : undefined,
          spacingFactor: 1.35,
          animate: true,
          animationDuration: 380,
          fit: true,
          padding: 46,
        }).run();
      }
    };

    // Initialize / rebuild Cytoscape instance when graph changes
    useEffect(() => {
      if (!containerRef.current) return;

      const elements = buildCytoscapeElements(graph);
      const positions = computeLayeredPositions(graph.nodes);

      const cy = cytoscape({
        container: containerRef.current,
        elements,
        minZoom: 0.22,
        maxZoom: 3.2,
        wheelSensitivity: 0.22,
        boxSelectionEnabled: true,
        selectionType: 'single',
        layout: {
          name: 'preset',
          positions,
          fit: true,
          padding: 46,
        },
        style: getCytoscapeStylesheet(theme),
      });

      const emitMultiGeneSelection = () => {
        const selectedGeneIds: string[] = [];
        cy.nodes(':selected').forEach((n) => {
          const layer = n.data('layer') as NodeLayer | undefined;
          if (layer === 'Gene' || layer === 'MGene') {
            selectedGeneIds.push(n.id());
          }
        });
        onMultiSelectRef.current?.(selectedGeneIds.length >= 2 ? selectedGeneIds : []);
      };

      cy.on('tap', 'node', (evt) => {
        const node = evt.target as NodeSingular;
        const originalEvt = evt.originalEvent as MouseEvent | undefined;
        const isMultiGesture = Boolean(
          originalEvt?.shiftKey || originalEvt?.metaKey || originalEvt?.ctrlKey
        );

        if (!isMultiGesture) {
          onMultiSelectRef.current?.([]);
          const data = nodeLookup.get(node.id()) ?? null;
          onSelectEdge(null);
          onSelectNode(data);
        }
      });

      cy.on('select unselect', 'node', () => {
        emitMultiGeneSelection();
      });

      cy.on('tap', 'edge', (evt) => {
        const edge = evt.target as EdgeSingular;
        const data = edgeLookup.get(edge.id()) ?? null;
        onMultiSelectRef.current?.([]);
        onSelectNode(null);
        onSelectEdge(data);
      });

      cy.on('tap', (evt) => {
        if (evt.target === cy) {
          onMultiSelectRef.current?.([]);
          onSelectNode(null);
          onSelectEdge(null);
        }
      });

      cy.on('mouseover', 'node', (evt) => {
        const node = evt.target as NodeSingular;
        const d = nodeLookup.get(node.id());
        if (!d) return;
        const pos = evt.renderedPosition;
        setTooltip({
          x: pos.x,
          y: pos.y,
          title: `${d.id}${d.symbol ? ` (${d.symbol})` : ''}`,
          subtitle: `${d.layer} · ${d.name || d.curie}`,
          metric: d.organism ? d.organism : d.ontology,
        });
      });

      cy.on('mouseover', 'edge', (evt) => {
        const edge = evt.target as EdgeSingular;
        const d = edgeLookup.get(edge.id());
        if (!d) return;
        const pos = evt.renderedPosition;
        const metric =
          d.relation === 'MEASURED_DE'
            ? `log2FC ${formatLog2FC(d.log2fc)} · adj_p ${formatSciNumber(d.adj_p)}`
            : d.relation === 'IS_ORTHOLOG_OF_MGtG' && d.sequence_identity
            ? `${d.sequence_identity.toFixed(1)}% identity · ${d.ortholog_type || 'ortholog'}`
            : d.anatomy || d.hardware || d.notes;
        setTooltip({
          x: pos.x,
          y: pos.y,
          title: `${d.source} → ${d.target}`,
          subtitle: d.relation,
          metric,
        });
      });

      cy.on('mouseout', 'node, edge', () => {
        setTooltip(null);
      });

      cy.on('pan zoom', () => {
        setTooltip(null);
      });

      cyRef.current = cy;

      return () => {
        cy.destroy();
        cyRef.current = null;
      };
    }, [graph, nodeLookup, edgeLookup, onSelectNode, onSelectEdge]);

    // Update Cytoscape stylesheet dynamically without resetting pan/zoom when switching light/dark theme
    useEffect(() => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.style(getCytoscapeStylesheet(theme));
    }, [theme]);

    // Apply layout changes
    const prevLayoutRef = useRef<GraphLayoutType>(layoutType);
    useEffect(() => {
      if (prevLayoutRef.current !== layoutType && cyRef.current) {
        runLayout(cyRef.current, layoutType, graph.nodes);
        prevLayoutRef.current = layoutType;
      }
    }, [layoutType, graph.nodes]);

    // Apply visual highlight / filter / search / AI / KEGG pathway highlight state
    useEffect(() => {
      const cy = cyRef.current;
      if (!cy) return;

      cy.batch(() => {
        cy.elements().removeClass('dimmed highlighted selected-item');

        const trimmedSearch = searchQuery.trim().toLowerCase();
        const hasSearch = trimmedSearch.length > 0;
        const hasLayer = layerFilter !== 'ALL';
        const hasStudyFilter = Boolean(studyFilterIds && studyFilterIds.length > 0);
        const hasPathway = Boolean(pathwayHighlightIds && pathwayHighlightIds.length > 0);
        const hasAi = Boolean(aiHighlight && (aiHighlight.nodeIds.length > 0 || aiHighlight.edgeIds.length > 0));
        const hasFocus = Boolean(focusedNodeId);

        if (hasPathway && pathwayHighlightIds) {
          const nodeSet = new Set(pathwayHighlightIds);
          const studyIdsInSet = new Set(
            pathwayHighlightIds.filter((id) => nodeLookup.get(id)?.layer === 'Study')
          );

          const matchedNodes = cy.nodes().filter((n) => nodeSet.has(n.id()));
          const matchedEdges = cy.edges().filter((e) => {
            const src = e.source().id();
            const tgt = e.target().id();
            const rel = e.data('relation');
            if (rel === 'IS_ORTHOLOG_OF_MGtG') {
              return nodeSet.has(src) || nodeSet.has(tgt);
            }
            if (rel === 'MEASURED_DE') {
              if (studyIdsInSet.size > 0) {
                return studyIdsInSet.has(src) && nodeSet.has(tgt);
              }
              return nodeSet.has(tgt);
            }
            return nodeSet.has(src) && nodeSet.has(tgt);
          });

          const keep = matchedNodes.union(matchedEdges).union(matchedEdges.connectedNodes());
          cy.elements().difference(keep).addClass('dimmed');
          keep.addClass('highlighted');
          onMatchCountChange(null);
        } else if (hasAi && aiHighlight) {
          const nodeSet = new Set(aiHighlight.nodeIds);
          const edgeSet = new Set(aiHighlight.edgeIds);

          const matchedNodes = cy.nodes().filter((n) => nodeSet.has(n.id()));
          const matchedEdges = cy.edges().filter((e) => {
            if (edgeSet.size > 0) return edgeSet.has(e.id());
            return nodeSet.has(e.source().id()) && nodeSet.has(e.target().id());
          });

          const keep = matchedNodes.union(matchedEdges).union(matchedEdges.connectedNodes());
          cy.elements().difference(keep).addClass('dimmed');
          keep.addClass('highlighted');
          onMatchCountChange(null);
        } else if (hasSearch) {
          const matchedNodes = cy.nodes().filter((n) => {
            const d = nodeLookup.get(n.id());
            if (!d) return false;
            if (hasLayer && d.layer !== layerFilter) return false;
            const haystack = [
              d.id,
              d.curie,
              d.label,
              d.name,
              d.symbol,
              d.organism,
              d.hardware,
              d.mission,
              d.ontology,
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return haystack.includes(trimmedSearch);
          });

          onMatchCountChange(matchedNodes.length);

          if (matchedNodes.length > 0) {
            const closedNeighborhood = matchedNodes.closedNeighborhood();
            cy.elements().difference(closedNeighborhood).addClass('dimmed');
            closedNeighborhood.addClass('highlighted');
          } else {
            cy.elements().addClass('dimmed');
          }
        } else if (hasFocus && focusedNodeId) {
          const target = cy.getElementById(focusedNodeId);
          if (target.nonempty()) {
            const closed = target.closedNeighborhood();
            cy.elements().difference(closed).addClass('dimmed');
            closed.addClass('highlighted');
          }
          onMatchCountChange(null);
        } else if (hasStudyFilter && studyFilterIds) {
          const idSet = new Set(studyFilterIds);
          const matchedStudies = cy.nodes().filter((n) => idSet.has(n.id()));
          const connectedEdges = matchedStudies.connectedEdges();
          const keep = matchedStudies.union(connectedEdges).union(connectedEdges.connectedNodes());
          cy.elements().difference(keep).addClass('dimmed');
          matchedStudies.addClass('highlighted');
          connectedEdges.addClass('highlighted');
          onMatchCountChange(null);
        } else if (hasLayer) {
          const layerNodes = cy.nodes().filter((n) => n.data('layer') === layerFilter);
          const connectedEdges = layerNodes.connectedEdges();
          const keep = layerNodes.union(connectedEdges).union(connectedEdges.connectedNodes());
          cy.elements().difference(keep).addClass('dimmed');
          layerNodes.addClass('highlighted');
          connectedEdges.addClass('highlighted');
          onMatchCountChange(null);
        } else {
          onMatchCountChange(null);
        }

        if (selectedElement) {
          const el = cy.getElementById(selectedElement.id);
          if (el.nonempty()) {
            el.addClass('selected-item');
          }
        }
      });

      if (pathwayHighlightIds && pathwayHighlightIds.length > 0) {
        const targets = cy.nodes().filter((n) => pathwayHighlightIds.includes(n.id()));
        if (targets.nonempty()) {
          cy.animate({ fit: { eles: targets.union(targets.connectedEdges()), padding: 68 } }, { duration: 340 });
        }
      } else if (aiHighlight && aiHighlight.nodeIds.length > 0) {
        const targets = cy.nodes().filter((n) => aiHighlight.nodeIds.includes(n.id()));
        if (targets.nonempty()) {
          cy.animate({ fit: { eles: targets.union(targets.connectedEdges()), padding: 68 } }, { duration: 360 });
        }
      } else if (focusedNodeId) {
        const target = cy.getElementById(focusedNodeId);
        if (target.nonempty()) {
          cy.animate({ fit: { eles: target.closedNeighborhood(), padding: 72 } }, { duration: 340 });
        }
      } else if (studyFilterIds && studyFilterIds.length > 0) {
        const targets = cy.nodes().filter((n) => studyFilterIds.includes(n.id()));
        if (targets.nonempty()) {
          cy.animate({ fit: { eles: targets.closedNeighborhood(), padding: 72 } }, { duration: 340 });
        }
      }
    }, [searchQuery, layerFilter, studyFilterIds, aiHighlight, pathwayHighlightIds, focusedNodeId, selectedElement, nodeLookup, onMatchCountChange]);

    const getExportSlug = () =>
      graph.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
      'spoke-plant-genelab-graph';

    const handleExportPng = () => {
      const cy = cyRef.current;
      if (!cy) return;
      const pngData = cy.png({ bg: theme === 'dark' ? '#0f172a' : '#f8fafc', full: true, scale: 3 });
      const link = document.createElement('a');
      link.href = pngData;
      link.download = `${getExportSlug()}.png`;
      link.click();
    };

    const handleExportSvg = () => {
      const cy = cyRef.current;
      if (!cy) return;
      const svgContent = serializeCytoscapeToSvg(cy, theme, graph.name);
      const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${getExportSlug()}.svg`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    useImperativeHandle(ref, () => ({
      zoomIn: () => {
        const cy = cyRef.current;
        if (!cy) return;
        cy.animate({
          zoom: {
            level: Math.min(cy.maxZoom(), cy.zoom() * 1.25),
            renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
          },
          duration: 180,
        });
      },
      zoomOut: () => {
        const cy = cyRef.current;
        if (!cy) return;
        cy.animate({
          zoom: {
            level: Math.max(cy.minZoom(), cy.zoom() * 0.8),
            renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
          },
          duration: 180,
        });
      },
      fitView: () => {
        const cy = cyRef.current;
        if (!cy) return;
        cy.animate({ fit: { eles: cy.elements(), padding: 46 } }, { duration: 280 });
      },
      focusNodes: (nodeIds: string[]) => {
        const cy = cyRef.current;
        if (!cy || nodeIds.length === 0) return;
        const targets = cy.nodes().filter((n) => nodeIds.includes(n.id()));
        if (targets.nonempty()) {
          cy.animate({ fit: { eles: targets.closedNeighborhood(), padding: 72 } }, { duration: 320 });
        }
      },
      selectElement: (_kind: 'node' | 'edge', id: string) => {
        const cy = cyRef.current;
        if (!cy) return;
        const el = cy.getElementById(id);
        if (el.nonempty()) {
          cy.animate({ center: { eles: el } }, { duration: 260 });
        }
      },
      clearSelection: () => {
        const cy = cyRef.current;
        if (!cy) return;
        cy.elements(':selected').unselect();
      },
      exportPng: handleExportPng,
      exportSvg: handleExportSvg,
    }));

    const orderedLayers: NodeLayer[] = ['Study', 'Anatomy', 'Factor', 'Gene', 'MGene'];

    return (
      <div className="relative flex-1 min-w-0 h-full graph-canvas-grid overflow-hidden select-none">
        <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Hover Tooltip */}
        {tooltip && (
          <div
            className="pointer-events-none absolute z-30 max-w-xs bg-white/95 dark:bg-[#1e293b]/95 border border-slate-300 dark:border-slate-600/90 px-3 py-2 rounded-md shadow-lg"
            style={{
              left: Math.min(tooltip.x + 14, (containerRef.current?.clientWidth ?? 800) - 260),
              top: Math.max(12, tooltip.y - 12),
            }}
          >
            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">
              {tooltip.title}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
              {tooltip.subtitle}
            </div>
            {tooltip.metric && (
              <div className="font-mono text-[11px] text-sky-600 dark:text-sky-300 mt-1 tabular-nums">
                {tooltip.metric}
              </div>
            )}
          </div>
        )}

        {/* Bottom-left Interactive Layer & Edge Legend */}
        <div className="absolute bottom-4 left-4 z-20 bg-white/95 dark:bg-[#1e293b]/92 border border-slate-200 dark:border-slate-700/90 rounded-md px-3.5 py-2.5 max-w-md shadow-sm dark:shadow-none">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
            {orderedLayers.map((layer) => {
              const cfg = LAYER_CONFIGS[layer];
              const isActive = layerFilter === layer;
              return (
                <button
                  key={layer}
                  type="button"
                  onClick={() => onLayerFilterChange(isActive ? 'ALL' : layer)}
                  className={`flex items-center gap-1.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-slate-950 dark:text-white font-semibold underline underline-offset-4'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                  title={`Filter by ${cfg.label} (${cfg.shortDesc})`}
                >
                  <span style={{ color: cfg.color }} aria-hidden="true" className="text-sm leading-none">
                    {cfg.shapeGlyph}
                  </span>
                  <span>{cfg.label}</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    {layerCounts[layer]}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-4 h-0.5 bg-[#4ade80]" />
              PERFORMED_ON_SpA
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-4 border-t border-dashed border-[#f59e0b]" />
              EXPOSED_TO_SeF
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-4 h-0.5 bg-[#fb7185]" />
              MEASURED_DE (+ / <span className="text-sky-600 dark:text-[#38bdf8]">−</span>)
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-4 border-t border-dotted border-[#a855f7]" />
              IS_ORTHOLOG_OF_MGtG
            </span>
          </div>
        </div>

        {/* Bottom-right Precision Canvas Controls */}
        <div className="absolute bottom-4 right-4 z-20 flex items-center bg-white/95 dark:bg-[#1e293b]/92 border border-slate-200 dark:border-slate-700/90 rounded-md divide-x divide-slate-200 dark:divide-slate-700/80 shadow-sm dark:shadow-none">
          <button
            type="button"
            onClick={() => {
              const cy = cyRef.current;
              if (cy) {
                cy.animate({
                  zoom: {
                    level: Math.min(cy.maxZoom(), cy.zoom() * 1.25),
                    renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
                  },
                  duration: 160,
                });
              }
            }}
            className="p-2 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50 transition-colors cursor-pointer"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const cy = cyRef.current;
              if (cy) {
                cy.animate({
                  zoom: {
                    level: Math.max(cy.minZoom(), cy.zoom() * 0.8),
                    renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
                  },
                  duration: 160,
                });
              }
            }}
            className="p-2 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50 transition-colors cursor-pointer"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const cy = cyRef.current;
              if (cy) cy.animate({ fit: { eles: cy.elements(), padding: 46 } }, { duration: 240 });
            }}
            className="p-2 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50 transition-colors cursor-pointer"
            title="Fit entire graph"
            aria-label="Fit entire graph"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="p-2 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/50 transition-colors cursor-pointer"
            title="Export PNG snapshot"
            aria-label="Export PNG snapshot"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }
);

GraphCanvas.displayName = 'GraphCanvas';
