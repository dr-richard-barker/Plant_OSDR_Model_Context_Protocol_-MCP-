import { CuratedExample } from '../data/exampleGraphs';
import {
  EDGE_RELATION_META,
  GraphEdgeData,
  GraphNodeData,
  NodeLayer,
} from '../types/graph';
import { formatLog2FC, formatSciNumber } from './graphParser';
import { triggerFileDownload } from './exportSummaryReport';

export type FigurePaletteMode = 'print' | 'dark';

export interface PositionedNode {
  node: GraphNodeData;
  colIndex: number;
  x: number; // left edge of card
  y: number; // top edge of card
  cx: number; // center x
  cy: number; // center y
  w: number;
  h: number;
  primaryText: string;
  secondaryText: string;
}

export interface PositionedEdge {
  edge: GraphEdgeData;
  d: string;
  label?: string;
  labelX: number;
  labelY: number;
  stroke: string;
  strokeWidth: number;
  dashArray?: string;
  arrowColor: string;
  isUp?: boolean;
}

export interface PublicationColumn {
  key: 'context' | 'study' | 'gene' | 'mgene';
  title: string;
  subtitle: string;
  x: number;
  w: number;
}

export interface PublicationLayout {
  width: number;
  height: number;
  headerHeight: number;
  legendY: number;
  legendHeight: number;
  columns: PublicationColumn[];
  nodes: PositionedNode[];
  edges: PositionedEdge[];
  activeLayers: NodeLayer[];
  activeRelations: Set<GraphEdgeData['relation']>;
}

export interface FigurePalette {
  bg: string;
  surface: string;
  headerBg: string;
  border: string;
  subtleBorder: string;
  title: string;
  body: string;
  muted: string;
  badgeBg: string;
  layerColors: Record<NodeLayer, { fill: string; stroke: string; softBg: string }>;
  edgeColors: {
    deUp: string;
    deDown: string;
    anatomy: string;
    factor: string;
    ortholog: string;
  };
}

export function getFigurePalette(mode: FigurePaletteMode): FigurePalette {
  if (mode === 'dark') {
    return {
      bg: '#0b1220',
      surface: '#131d31',
      headerBg: '#0f172a',
      border: '#273549',
      subtleBorder: '#1e293b',
      title: '#f8fafc',
      body: '#e2e8f0',
      muted: '#94a3b8',
      badgeBg: '#0f172a',
      layerColors: {
        Study: { fill: '#38bdf8', stroke: '#7dd3fc', softBg: '#0c2338' },
        Anatomy: { fill: '#4ade80', stroke: '#86efac', softBg: '#0d261a' },
        Factor: { fill: '#fbbf24', stroke: '#fde68a', softBg: '#291d08' },
        Gene: { fill: '#fb7185', stroke: '#fda4af', softBg: '#2b101b' },
        MGene: { fill: '#c084fc', stroke: '#d8b4fe', softBg: '#211232' },
      },
      edgeColors: {
        deUp: '#fb7185',
        deDown: '#38bdf8',
        anatomy: '#4ade80',
        factor: '#fbbf24',
        ortholog: '#c084fc',
      },
    };
  }

  return {
    bg: '#ffffff',
    surface: '#f8fafc',
    headerBg: '#f8fafc',
    border: '#cbd5e1',
    subtleBorder: '#e2e8f0',
    title: '#0f172a',
    body: '#1e293b',
    muted: '#475569',
    badgeBg: '#ffffff',
    layerColors: {
      Study: { fill: '#0284c7', stroke: '#0369a1', softBg: '#f0f9ff' },
      Anatomy: { fill: '#16a34a', stroke: '#15803d', softBg: '#f0fdf4' },
      Factor: { fill: '#d97706', stroke: '#b45309', softBg: '#fffbeb' },
      Gene: { fill: '#e11d48', stroke: '#be123c', softBg: '#fff1f2' },
      MGene: { fill: '#9333ea', stroke: '#7e22ce', softBg: '#faf5ff' },
    },
    edgeColors: {
      deUp: '#e11d48',
      deDown: '#0284c7',
      anatomy: '#16a34a',
      factor: '#d97706',
      ortholog: '#9333ea',
    },
  };
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

function getHumanLabels(node: GraphNodeData): { primary: string; secondary: string } {
  switch (node.layer) {
    case 'Study': {
      const orgShort = node.organism
        ? node.organism
            .replace(/Arabidopsis thaliana.*/i, 'Arabidopsis')
            .replace(/Solanum lycopersicum.*/i, 'Tomato')
            .replace(/Bacterial & Fungal metagenome.*/i, '16S + ITS Microbiome')
            .replace(/Bacterial metagenome.*/i, '16S Microbiome')
            .replace(/Mouse gut metagenome.*/i, '16S + MetaPhlAn')
        : 'NASA OSDR';
      const hwShort = node.hardware
        ? node.hardware.split('(')[0].split('/')[0].trim()
        : '';
      const sub = hwShort && hwShort.length <= 16 ? `${orgShort} · ${hwShort}` : orgShort;
      return {
        primary: node.id,
        secondary: truncateText(sub, 25),
      };
    }
    case 'Anatomy': {
      const cleanName = node.name ? node.name.charAt(0).toUpperCase() + node.name.slice(1) : node.id;
      return {
        primary: truncateText(cleanName, 20),
        secondary: node.curie || node.id,
      };
    }
    case 'Factor': {
      const raw = (node.name || node.id)
        .replace(/\s+exposure$/i, '')
        .replace(/^enclosed hardware \/ /i, '')
        .replace(/^biotic \/ /i, '');
      const cleanName = raw.charAt(0).toUpperCase() + raw.slice(1);
      return {
        primary: truncateText(cleanName, 20),
        secondary: node.curie || node.id,
      };
    }
    case 'Gene': {
      return {
        primary: node.symbol || node.id,
        secondary: node.id,
      };
    }
    case 'MGene': {
      return {
        primary: node.symbol || node.id,
        secondary: truncateText(node.id, 18),
      };
    }
  }
}

export function computePublicationLayout(
  example: CuratedExample,
  mode: FigurePaletteMode
): PublicationLayout {
  const palette = getFigurePalette(mode);
  const { nodes, edges } = example.graph;

  const anatomies = nodes.filter((n) => n.layer === 'Anatomy');
  const factors = nodes.filter((n) => n.layer === 'Factor');
  const contextNodes = [...anatomies, ...factors];
  const studies = nodes.filter((n) => n.layer === 'Study');
  const genes = nodes.filter((n) => n.layer === 'Gene');
  const mgenes = nodes.filter((n) => n.layer === 'MGene');

  interface RawCol {
    key: PublicationColumn['key'];
    title: string;
    subtitle: string;
    items: GraphNodeData[];
    w: number;
  }

  const rawCols: RawCol[] = [];
  if (contextNodes.length > 0) {
    const hasBoth = anatomies.length > 0 && factors.length > 0;
    rawCols.push({
      key: 'context',
      title: hasBoth
        ? 'Ontology Context'
        : anatomies.length > 0
        ? 'Plant Anatomy'
        : 'Experimental Factors',
      subtitle: hasBoth ? 'PO & PECO CURIEs' : anatomies.length > 0 ? 'Plant Ontology (PO)' : 'PECO Conditions',
      items: contextNodes,
      w: 184,
    });
  }
  if (studies.length > 0) {
    rawCols.push({
      key: 'study',
      title: 'NASA OSDR Studies',
      subtitle: 'Spaceflight Datasets',
      items: studies,
      w: 196,
    });
  }
  if (genes.length > 0) {
    rawCols.push({
      key: 'gene',
      title: 'TAIR10 Gene Hubs',
      subtitle: 'Arabidopsis Reference',
      items: genes,
      w: 176,
    });
  }
  if (mgenes.length > 0) {
    rawCols.push({
      key: 'mgene',
      title: 'Crop Orthologs',
      subtitle: 'Solanum MGenes',
      items: mgenes,
      w: 184,
    });
  }

  const width = 1080;
  const padX = 32;
  const headerHeight = 68;
  const colHeaderHeight = 40;
  const topOffset = headerHeight + colHeaderHeight + 14;
  const cardH = 44;
  const minGapY = 14;

  // Determine vertical height based on the tallest column
  const maxItems = Math.max(...rawCols.map((c) => c.items.length), 3);
  const hasContextSplit = anatomies.length > 0 && factors.length > 0;
  const contextExtra =
    hasContextSplit && contextNodes.length === maxItems ? 18 : 0;
  const bodyHeight = Math.max(250, maxItems * cardH + (maxItems - 1) * minGapY + contextExtra + 28);
  const legendHeight = 56;
  const legendY = topOffset + bodyHeight + 16;
  const height = legendY + legendHeight;

  // Distribute column X coordinates evenly across width
  const totalColWidths = rawCols.reduce((sum, c) => sum + c.w, 0);
  const gapX =
    rawCols.length > 1
      ? Math.max(48, (width - padX * 2 - totalColWidths) / (rawCols.length - 1))
      : 0;

  let curX = rawCols.length === 1 ? (width - rawCols[0].w) / 2 : padX;
  const columns: PublicationColumn[] = [];
  const positionedNodes: PositionedNode[] = [];
  const nodePosMap = new Map<string, PositionedNode>();

  rawCols.forEach((col, colIdx) => {
    columns.push({
      key: col.key,
      title: col.title,
      subtitle: col.subtitle,
      x: curX,
      w: col.w,
    });

    const n = col.items.length;
    const extraSplitGap = col.key === 'context' && hasContextSplit ? 18 : 0;
    const availableH = bodyHeight - 24 - extraSplitGap;
    const spacing =
      n > 1
        ? Math.min(82, Math.max(cardH + 10, (availableH - cardH) / (n - 1)))
        : 0;
    const stackH = n > 1 ? (n - 1) * spacing + cardH + extraSplitGap : cardH;
    const startY = topOffset + (bodyHeight - stackH) / 2;

    col.items.forEach((item, idx) => {
      const splitOffset =
        col.key === 'context' && hasContextSplit && idx >= anatomies.length ? extraSplitGap : 0;
      const y = startY + idx * spacing + splitOffset;
      const { primary, secondary } = getHumanLabels(item);
      const pNode: PositionedNode = {
        node: item,
        colIndex: colIdx,
        x: curX,
        y,
        cx: curX + col.w / 2,
        cy: y + cardH / 2,
        w: col.w,
        h: cardH,
        primaryText: primary,
        secondaryText: secondary,
      };
      positionedNodes.push(pNode);
      nodePosMap.set(item.id, pNode);
    });

    curX += col.w + gapX;
  });

  // Track incoming label offsets per target node to prevent fold-change label overlaps
  const targetEdgeCounts = new Map<string, number>();
  const targetEdgeSeen = new Map<string, number>();
  edges.forEach((e) => {
    if (e.relation === 'MEASURED_DE' || e.relation === 'IS_ORTHOLOG_OF_MGtG') {
      targetEdgeCounts.set(e.target, (targetEdgeCounts.get(e.target) || 0) + 1);
    }
  });

  const positionedEdges: PositionedEdge[] = [];
  const activeRelations = new Set<GraphEdgeData['relation']>();

  for (const edge of edges) {
    const src = nodePosMap.get(edge.source);
    const tgt = nodePosMap.get(edge.target);
    if (!src || !tgt) continue;
    activeRelations.add(edge.relation);

    // Connect right-to-left if source is to the left of target, else left-to-right
    const leftToRight = src.cx <= tgt.cx;
    const sx = leftToRight ? src.x + src.w : src.x;
    const sy = src.cy;
    const tx = leftToRight ? tgt.x : tgt.x + tgt.w;
    const ty = tgt.cy;

    const dx = Math.abs(tx - sx);
    const tension = Math.max(44, dx * 0.44);
    const c1x = leftToRight ? sx + tension : sx - tension;
    const c2x = leftToRight ? tx - tension : tx + tension;

    // Slight curve lift when connecting non-adjacent columns (e.g., Study -> MGene skipping Gene)
    const colSpan = Math.abs(tgt.colIndex - src.colIndex);
    const archY = colSpan >= 2 ? (sy <= ty ? -26 : 26) : 0;
    const c1y = sy + archY;
    const c2y = ty + archY;

    const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(
      1
    )}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;

    // Evaluate cubic Bezier at parameter t for crisp edge label placement
    const evalCubic = (t: number) => {
      const mt = 1 - t;
      const x =
        mt * mt * mt * sx +
        3 * mt * mt * t * c1x +
        3 * mt * t * t * c2x +
        t * t * t * tx;
      const y =
        mt * mt * mt * sy +
        3 * mt * mt * t * c1y +
        3 * mt * t * t * c2y +
        t * t * t * ty;
      return { x, y };
    };

    let stroke = palette.edgeColors.anatomy;
    let strokeWidth = 1.6;
    let dashArray: string | undefined;
    let label: string | undefined;
    let isUp: boolean | undefined;
    let tPos = 0.5;

    if (edge.relation === 'MEASURED_DE') {
      isUp = (edge.log2fc ?? 0) >= 0;
      stroke = isUp ? palette.edgeColors.deUp : palette.edgeColors.deDown;
      strokeWidth = Math.min(3.4, 1.4 + Math.abs(edge.log2fc ?? 1) * 0.55);
      if (typeof edge.log2fc === 'number') {
        label = formatLog2FC(edge.log2fc);
      }
      const totalForTarget = targetEdgeCounts.get(edge.target) || 1;
      const idxForTarget = targetEdgeSeen.get(edge.target) || 0;
      targetEdgeSeen.set(edge.target, idxForTarget + 1);
      // Stagger along t when multiple studies point to the same gene so numbers never collide
      if (colSpan >= 2) {
        tPos = 0.78;
      } else if (totalForTarget === 1) {
        tPos = 0.62;
      } else {
        tPos = 0.44 + (idxForTarget / Math.max(1, totalForTarget - 1)) * 0.3;
      }
    } else if (edge.relation === 'IS_ORTHOLOG_OF_MGtG') {
      stroke = palette.edgeColors.ortholog;
      strokeWidth = 1.9;
      dashArray = '3.5,3.5';
      if (typeof edge.sequence_identity === 'number') {
        label = `${edge.sequence_identity.toFixed(0)}% id`;
      }
      tPos = 0.5;
    } else if (edge.relation === 'EXPOSED_TO_SeF') {
      stroke = palette.edgeColors.factor;
      strokeWidth = 1.45;
      dashArray = '5,3.5';
    } else if (edge.relation === 'PERFORMED_ON_SpA') {
      stroke = palette.edgeColors.anatomy;
      strokeWidth = 1.5;
    }

    const pt = evalCubic(tPos);

    positionedEdges.push({
      edge,
      d,
      label,
      labelX: pt.x,
      labelY: pt.y,
      stroke,
      strokeWidth,
      dashArray,
      arrowColor: stroke,
      isUp,
    });
  }

  const activeLayers: NodeLayer[] = (
    ['Study', 'Anatomy', 'Factor', 'Gene', 'MGene'] as NodeLayer[]
  ).filter((layer) => nodes.some((n) => n.layer === layer));

  return {
    width,
    height,
    headerHeight,
    legendY,
    legendHeight,
    columns,
    nodes: positionedNodes,
    edges: positionedEdges,
    activeLayers,
    activeRelations,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderGlyphSvg(
  layer: NodeLayer,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  stroke: string
): string {
  const r = size / 2;
  switch (layer) {
    case 'Study':
      return `<rect x="${(cx - r).toFixed(1)}" y="${(cy - r * 0.78).toFixed(1)}" width="${size.toFixed(
        1
      )}" height="${(size * 0.78).toFixed(1)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />`;
    case 'Anatomy': {
      const pts: string[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round" />`;
    }
    case 'Factor': {
      const pts = [
        `${cx.toFixed(1)},${(cy - r).toFixed(1)}`,
        `${(cx + r).toFixed(1)},${cy.toFixed(1)}`,
        `${cx.toFixed(1)},${(cy + r).toFixed(1)}`,
        `${(cx - r).toFixed(1)},${cy.toFixed(1)}`,
      ].join(' ');
      return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round" />`;
    }
    case 'MGene': {
      const pts = [
        `${cx.toFixed(1)},${(cy - r).toFixed(1)}`,
        `${(cx + r).toFixed(1)},${(cy + r * 0.85).toFixed(1)}`,
        `${(cx - r).toFixed(1)},${(cy + r * 0.85).toFixed(1)}`,
      ].join(' ');
      return `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round" />`;
    }
    case 'Gene':
    default:
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(
        1
      )}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />`;
  }
}

export function serializePublicationGraphSvg(
  example: CuratedExample,
  mode: FigurePaletteMode
): string {
  const layout = computePublicationLayout(example, mode);
  const palette = getFigurePalette(mode);
  const sansFont = `'Plus Jakarta Sans', 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  const monoFont = `'IBM Plex Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`;

  const arrowColors = new Map<string, string>();
  const registerArrow = (color: string) => {
    const key = color.toLowerCase();
    if (!arrowColors.has(key)) {
      arrowColors.set(key, `pub-arrow-${arrowColors.size}`);
    }
    return arrowColors.get(key)!;
  };

  // Edges
  const edgePaths: string[] = [];
  const edgeLabels: string[] = [];
  for (const pe of layout.edges) {
    const markerId = registerArrow(pe.arrowColor);
    edgePaths.push(
      `<path d="${pe.d}" fill="none" stroke="${pe.stroke}" stroke-width="${pe.strokeWidth.toFixed(
        2
      )}" stroke-opacity="${mode === 'dark' ? '0.82' : '0.86'}"${
        pe.dashArray ? ` stroke-dasharray="${pe.dashArray}"` : ''
      } marker-end="url(#${markerId})" />`
    );

    if (pe.label) {
      const bw = Math.max(36, pe.label.length * 6.4 + 10);
      edgeLabels.push(
        `<g>` +
          `<rect x="${(pe.labelX - bw / 2).toFixed(1)}" y="${(pe.labelY - 8.5).toFixed(
            1
          )}" width="${bw.toFixed(1)}" height="17" rx="3.5" fill="${palette.badgeBg}" stroke="${
            pe.stroke
          }" stroke-opacity="0.45" stroke-width="1" />` +
          `<text x="${pe.labelX.toFixed(1)}" y="${(pe.labelY + 3.2).toFixed(
            1
          )}" text-anchor="middle" font-family="${monoFont}" font-size="9.5" font-weight="600" fill="${
            pe.stroke
          }">${escapeXml(pe.label)}</text>` +
          `</g>`
      );
    }
  }

  // Column headers
  const colHeaders = layout.columns.map((col) => {
    const cx = col.x + col.w / 2;
    const y = layout.headerHeight + 22;
    return (
      `<g>` +
      `<text x="${cx.toFixed(1)}" y="${y.toFixed(
        1
      )}" text-anchor="middle" font-family="${sansFont}" font-size="11.5" font-weight="700" fill="${
        palette.title
      }">${escapeXml(col.title)}</text>` +
      `<text x="${cx.toFixed(1)}" y="${(y + 14).toFixed(
        1
      )}" text-anchor="middle" font-family="${monoFont}" font-size="9.5" fill="${
        palette.muted
      }">${escapeXml(col.subtitle)}</text>` +
      `<line x1="${col.x.toFixed(1)}" y1="${(y + 21).toFixed(1)}" x2="${(col.x + col.w).toFixed(
        1
      )}" y2="${(y + 21).toFixed(1)}" stroke="${palette.subtleBorder}" stroke-width="1" />` +
      `</g>`
    );
  });

  // Nodes
  const highlightSet = new Set(example.highlightNodeIds || []);
  const nodeCards = layout.nodes.map((pn) => {
    const lc = palette.layerColors[pn.node.layer];
    const isKey = highlightSet.has(pn.node.id);
    const glyphCx = pn.x + 18;
    const glyphCy = pn.cy;
    const textX = pn.x + 34;

    return (
      `<g>` +
      `<rect x="${pn.x.toFixed(1)}" y="${pn.y.toFixed(1)}" width="${pn.w.toFixed(
        1
      )}" height="${pn.h.toFixed(1)}" rx="6" fill="${
        isKey ? lc.softBg : palette.surface
      }" stroke="${isKey ? lc.fill : palette.border}" stroke-width="${isKey ? '1.6' : '1.1'}" />` +
      renderGlyphSvg(pn.node.layer, glyphCx, glyphCy, 14, lc.fill, lc.stroke) +
      `<text x="${textX.toFixed(1)}" y="${(pn.y + 18.5).toFixed(
        1
      )}" font-family="${sansFont}" font-size="11.5" font-weight="600" fill="${
        palette.title
      }">${escapeXml(pn.primaryText)}</text>` +
      `<text x="${textX.toFixed(1)}" y="${(pn.y + 33.5).toFixed(
        1
      )}" font-family="${monoFont}" font-size="9.5" fill="${palette.muted}">${escapeXml(
        pn.secondaryText
      )}</text>` +
      `</g>`
    );
  });

  // Legend row
  const legendItems: string[] = [];
  let lx = 32;
  const ly1 = layout.legendY + 22;
  for (const layer of layout.activeLayers) {
    const lc = palette.layerColors[layer];
    const label =
      layer === 'Study'
        ? 'OSDR Study'
        : layer === 'Anatomy'
        ? 'Anatomy (PO)'
        : layer === 'Factor'
        ? 'Factor (PECO)'
        : layer === 'Gene'
        ? 'TAIR10 Gene'
        : 'Crop MGene';
    legendItems.push(renderGlyphSvg(layer, lx + 6, ly1 - 3, 10, lc.fill, lc.stroke));
    legendItems.push(
      `<text x="${(lx + 16).toFixed(1)}" y="${ly1.toFixed(
        1
      )}" font-family="${sansFont}" font-size="10" font-weight="500" fill="${
        palette.body
      }">${escapeXml(label)}</text>`
    );
    lx += label.length * 6.3 + 30;
  }

  // Edge legend on second row of legend bar
  let ex = 32;
  const ly2 = layout.legendY + 42;
  const edgeLegendSpec: Array<{ label: string; color: string; dash?: string; show: boolean }> = [
    {
      label: 'DE Upregulated (+log2FC)',
      color: palette.edgeColors.deUp,
      show: layout.activeRelations.has('MEASURED_DE'),
    },
    {
      label: 'DE Downregulated (−log2FC)',
      color: palette.edgeColors.deDown,
      show: layout.activeRelations.has('MEASURED_DE'),
    },
    {
      label: 'Ortholog (% identity)',
      color: palette.edgeColors.ortholog,
      dash: '3,3',
      show: layout.activeRelations.has('IS_ORTHOLOG_OF_MGtG'),
    },
    {
      label: 'Assayed Anatomy (SpA)',
      color: palette.edgeColors.anatomy,
      show: layout.activeRelations.has('PERFORMED_ON_SpA'),
    },
    {
      label: 'Experimental Factor (SeF)',
      color: palette.edgeColors.factor,
      dash: '5,3',
      show: layout.activeRelations.has('EXPOSED_TO_SeF'),
    },
  ];

  for (const item of edgeLegendSpec) {
    if (!item.show) continue;
    legendItems.push(
      `<line x1="${ex.toFixed(1)}" y1="${(ly2 - 3.5).toFixed(1)}" x2="${(ex + 22).toFixed(
        1
      )}" y2="${(ly2 - 3.5).toFixed(1)}" stroke="${item.color}" stroke-width="2"${
        item.dash ? ` stroke-dasharray="${item.dash}"` : ''
      } />`
    );
    legendItems.push(
      `<text x="${(ex + 28).toFixed(1)}" y="${ly2.toFixed(
        1
      )}" font-family="${sansFont}" font-size="10" fill="${palette.muted}">${escapeXml(
        item.label
      )}</text>`
    );
    ex += item.label.length * 5.7 + 44;
  }

  const defs = Array.from(arrowColors.entries())
    .map(
      ([color, id]) =>
        `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">` +
        `<path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="${color}" />` +
        `</marker>`
    )
    .join('\n    ');

  const metaLine = `${example.category}  ·  ${example.graph.nodes.length} nodes  ·  ${example.graph.edges.length} directed edges  ·  SPOKE-Plant-GeneLab FAIR`;

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`,
    `  <title>${escapeXml(`Figure ${example.number}: ${example.title}`)}</title>`,
    `  <defs>`,
    `    ${defs}`,
    `  </defs>`,
    `  <rect x="0" y="0" width="${layout.width}" height="${layout.height}" fill="${palette.bg}" />`,
    `  <!-- Publication Figure Header -->`,
    `  <rect x="0" y="0" width="${layout.width}" height="${layout.headerHeight}" fill="${palette.headerBg}" />`,
    `  <line x1="0" y1="${layout.headerHeight}" x2="${layout.width}" y2="${layout.headerHeight}" stroke="${palette.subtleBorder}" stroke-width="1" />`,
    `  <text x="32" y="28" font-family="${sansFont}" font-size="15" font-weight="700" fill="${palette.title}">${escapeXml(
      `Figure ${Number(example.number)}. ${example.title}`
    )}</text>`,
    `  <text x="32" y="48" font-family="${monoFont}" font-size="10.5" fill="${palette.muted}">${escapeXml(
      metaLine
    )}</text>`,
    `  <!-- Column Headers -->`,
    `  <g id="column-headers">`,
    ...colHeaders.map((s) => `    ${s}`),
    `  </g>`,
    `  <!-- Directed Edges -->`,
    `  <g id="edges">`,
    ...edgePaths.map((s) => `    ${s}`),
    `  </g>`,
    `  <!-- Quantitative Edge Callouts -->`,
    `  <g id="edge-labels">`,
    ...edgeLabels.map((s) => `    ${s}`),
    `  </g>`,
    `  <!-- Nodes -->`,
    `  <g id="nodes">`,
    ...nodeCards.map((s) => `    ${s}`),
    `  </g>`,
    `  <!-- Publication Legend Bar -->`,
    `  <rect x="0" y="${layout.legendY}" width="${layout.width}" height="${layout.legendHeight}" fill="${palette.headerBg}" />`,
    `  <line x1="0" y1="${layout.legendY}" x2="${layout.width}" y2="${layout.legendY}" stroke="${palette.subtleBorder}" stroke-width="1" />`,
    `  <g id="legend">`,
    ...legendItems.map((s) => `    ${s}`),
    `  </g>`,
    `  <text x="${layout.width - 32}" y="${(layout.legendY + 42).toFixed(
      1
    )}" text-anchor="end" font-family="${monoFont}" font-size="9" fill="${
      palette.muted
    }">NASA OSDR · PO · PECO · TAIR10</text>`,
    `</svg>`,
  ].join('\n');
}

export function downloadPublicationSvg(
  example: CuratedExample,
  mode: FigurePaletteMode
): void {
  const svg = serializePublicationGraphSvg(example, mode);
  triggerFileDownload(svg, `${example.id}-${mode}.svg`, 'image/svg+xml;charset=utf-8');
}

export async function downloadPublicationPng(
  example: CuratedExample,
  mode: FigurePaletteMode,
  scale = 3
): Promise<void> {
  const svgString = serializePublicationGraphSvg(example, mode);
  const layout = computePublicationLayout(example, mode);
  const palette = getFigurePalette(mode);

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Unable to rasterize SVG figure for PNG export.'));
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(layout.width * scale);
    canvas.height = Math.round(layout.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, layout.width, layout.height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    if (!pngBlob) throw new Error('Failed to generate PNG binary.');

    const pngUrl = URL.createObjectURL(pngBlob);
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `${example.id}-${mode}-300dpi.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadExampleJson(example: CuratedExample): void {
  triggerFileDownload(
    JSON.stringify(example.graph, null, 2),
    `${example.id}-graph.json`,
    'application/json;charset=utf-8'
  );
}

export function downloadExampleBriefMarkdown(example: CuratedExample): void {
  const lines: string[] = [];
  lines.push(`# Example ${example.number}: ${example.title}`);
  lines.push('');
  lines.push(
    `> **Category:** ${example.category} · **Nodes:** ${example.graph.nodes.length} · **Edges:** ${example.graph.edges.length} · **Source:** ${example.graph.source}`
  );
  lines.push('');
  lines.push('## Research Question');
  lines.push('');
  lines.push(example.question);
  lines.push('');
  lines.push('## Scientific Context & Interpretation');
  lines.push('');
  lines.push(example.rationale);
  lines.push('');
  lines.push(example.interpretation);
  lines.push('');
  lines.push('## Publication Figure Caption');
  lines.push('');
  lines.push(example.figureCaption);
  lines.push('');
  lines.push('## Key Quantitative Findings');
  lines.push('');
  lines.push('| Highlight | Measurement | Biological Context |');
  lines.push('| --- | --- | --- |');
  for (const f of example.findings) {
    lines.push(`| ${f.label} | \`${f.value}\` | ${f.detail} |`);
  }
  lines.push('');
  lines.push('## FAIR Entity Inventory');
  lines.push('');
  lines.push('| Layer | ID | CURIE | Symbol / Name | Organism / Ontology |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const n of example.graph.nodes) {
    const label = n.symbol ? `${n.symbol} — ${n.name || ''}` : n.name || n.label;
    lines.push(
      `| ${n.layer} | \`${n.id}\` | \`${n.curie}\` | ${label.replace(/\|/g, '\\|')} | ${(
        n.organism ||
        n.ontology ||
        ''
      ).replace(/\|/g, '\\|')} |`
    );
  }
  lines.push('');

  const deEdges = example.graph.edges.filter((e) => e.relation === 'MEASURED_DE');
  if (deEdges.length > 0) {
    lines.push('## Differential Expression Measurements (`MEASURED_DE`)');
    lines.push('');
    lines.push('| Study | Target Gene | log2FC | Adjusted p-value | Anatomy |');
    lines.push('| --- | --- | ---: | ---: | --- |');
    for (const e of deEdges) {
      lines.push(
        `| \`${e.source}\` | \`${e.target}\` | \`${formatLog2FC(e.log2fc)}\` | \`${formatSciNumber(
          e.adj_p
        )}\` | ${e.anatomy || '—'} |`
      );
    }
    lines.push('');
  }

  const orthoEdges = example.graph.edges.filter((e) => e.relation === 'IS_ORTHOLOG_OF_MGtG');
  if (orthoEdges.length > 0) {
    lines.push('## Cross-Species Orthology (`IS_ORTHOLOG_OF_MGtG`)');
    lines.push('');
    lines.push('| Crop MGene | TAIR10 Hub | Sequence Identity | Type | Pipeline |');
    lines.push('| --- | --- | ---: | --- | --- |');
    for (const e of orthoEdges) {
      lines.push(
        `| \`${e.source}\` | \`${e.target}\` | \`${
          e.sequence_identity !== undefined ? `${e.sequence_identity.toFixed(1)}%` : '—'
        }\` | ${e.ortholog_type || '—'} | ${e.orthology_source || '—'} |`
      );
    }
    lines.push('');
  }

  const otherEdges = example.graph.edges.filter(
    (e) => e.relation !== 'MEASURED_DE' && e.relation !== 'IS_ORTHOLOG_OF_MGtG'
  );
  if (otherEdges.length > 0) {
    lines.push('## Ontology & Exposure Provenance');
    lines.push('');
    lines.push('| Source | Relation | Target | Context |');
    lines.push('| --- | --- | --- | --- |');
    for (const e of otherEdges) {
      lines.push(
        `| \`${e.source}\` | ${EDGE_RELATION_META[e.relation].shortLabel} | \`${e.target}\` | ${(
          e.notes ||
          e.hardware ||
          '—'
        ).replace(/\|/g, '\\|')} |`
      );
    }
    lines.push('');
  }

  triggerFileDownload(lines.join('\n'), `${example.id}-brief.md`, 'text/markdown;charset=utf-8');
}

export function downloadAllExamplesBundle(examples: CuratedExample[]): void {
  const bundle = {
    title: 'SPOKE-Plant-GeneLab Curated Research Examples Bundle',
    generatedAt: new Date().toISOString(),
    count: examples.length,
    examples: examples.map((ex) => ({
      id: ex.id,
      number: ex.number,
      category: ex.category,
      title: ex.title,
      question: ex.question,
      rationale: ex.rationale,
      interpretation: ex.interpretation,
      figureCaption: ex.figureCaption,
      findings: ex.findings,
      graph: ex.graph,
    })),
  };

  triggerFileDownload(
    JSON.stringify(bundle, null, 2),
    'spoke-plant-genelab-examples-bundle.json',
    'application/json;charset=utf-8'
  );
}
