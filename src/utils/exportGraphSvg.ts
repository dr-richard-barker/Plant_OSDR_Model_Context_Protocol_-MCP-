import { Core, EdgeSingular, NodeSingular } from 'cytoscape';
import { EDGE_RELATION_META, LAYER_CONFIGS, NodeLayer } from '../types/graph';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildPolygonPoints(points: Array<[number, number]>): string {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
}

function renderNodeShapeSvg(
  layer: NodeLayer,
  cx: number,
  cy: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  strokeWidth: number
): string {
  const rx = w / 2;
  const ry = h / 2;

  switch (layer) {
    case 'Study': {
      // round-rectangle
      const x = cx - rx;
      const y = cy - ry;
      return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="7" ry="7" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
    }
    case 'Anatomy': {
      // hexagon (flat-top / Cytoscape regular hexagon)
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
      }
      return `<polygon points="${buildPolygonPoints(pts)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`;
    }
    case 'Factor': {
      // diamond
      const pts: Array<[number, number]> = [
        [cx, cy - ry],
        [cx + rx, cy],
        [cx, cy + ry],
        [cx - rx, cy],
      ];
      return `<polygon points="${buildPolygonPoints(pts)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`;
    }
    case 'MGene': {
      // round-triangle
      const pts: Array<[number, number]> = [
        [cx, cy - ry],
        [cx + rx, cy + ry * 0.85],
        [cx - rx, cy + ry * 0.85],
      ];
      return `<polygon points="${buildPolygonPoints(pts)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`;
    }
    case 'Gene':
    default:
      return `<ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
  }
}

function getEdgePath(edge: EdgeSingular): { d: string; midX: number; midY: number } {
  const src = edge.sourceEndpoint();
  const tgt = edge.targetEndpoint();
  const sx = src.x;
  const sy = src.y;
  const tx = tgt.x;
  const ty = tgt.y;

  // Attempt to read Cytoscape bezier control point if curved
  const ctrlPts =
    typeof (edge as unknown as { controlPoints?: () => Array<{ x: number; y: number }> })
      .controlPoints === 'function'
      ? (edge as unknown as { controlPoints: () => Array<{ x: number; y: number }> }).controlPoints()
      : null;

  if (ctrlPts && ctrlPts.length === 1) {
    const cx = ctrlPts[0].x;
    const cy = ctrlPts[0].y;
    const midX = 0.25 * sx + 0.5 * cx + 0.25 * tx;
    const midY = 0.25 * sy + 0.5 * cy + 0.25 * ty;
    return {
      d: `M ${sx.toFixed(2)} ${sy.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${tx.toFixed(2)} ${ty.toFixed(2)}`,
      midX,
      midY,
    };
  }

  return {
    d: `M ${sx.toFixed(2)} ${sy.toFixed(2)} L ${tx.toFixed(2)} ${ty.toFixed(2)}`,
    midX: (sx + tx) / 2,
    midY: (sy + ty) / 2,
  };
}

export function serializeCytoscapeToSvg(
  cy: Core,
  theme: 'dark' | 'light',
  title: string
): string {
  const isDark = theme === 'dark';
  const bgColor = isDark ? '#0f172a' : '#f8fafc';
  const labelColor = isDark ? '#e2e8f0' : '#0f172a';
  const studyLabelColor = isDark ? '#f8fafc' : '#020617';
  const textBg = isDark ? '#0f172a' : '#f8fafc';
  const highlightBorder = isDark ? '#f8fafc' : '#0f172a';
  const selectedStroke = isDark ? '#f8fafc' : '#0f172a';
  const defaultBorder = isDark ? '#94a3b8' : '#334155';

  const bb = cy.elements().boundingBox({ includeLabels: true });
  const pad = 48;
  const minX = Number.isFinite(bb.x1) ? bb.x1 - pad : -400;
  const minY = Number.isFinite(bb.y1) ? bb.y1 - pad : -300;
  const width = Number.isFinite(bb.w) && bb.w > 0 ? bb.w + pad * 2 : 1200;
  const height = Number.isFinite(bb.h) && bb.h > 0 ? bb.h + pad * 2 : 800;

  // Collect unique arrow colors for SVG <marker> definitions
  const arrowColors = new Map<string, string>();
  const registerMarker = (color: string): string => {
    const key = color.toLowerCase();
    if (!arrowColors.has(key)) {
      arrowColors.set(key, `arrow-${arrowColors.size}`);
    }
    return arrowColors.get(key)!;
  };

  const edgeSvgs: string[] = [];
  cy.edges().forEach((edge: EdgeSingular) => {
    const isDimmed = edge.hasClass('dimmed');
    const isHighlighted = edge.hasClass('highlighted');
    const isSelected = edge.hasClass('selected-item');

    const relation = edge.data('relation') as keyof typeof EDGE_RELATION_META;
    const relMeta = EDGE_RELATION_META[relation];
    const baseColor = String(edge.data('edgeColor') || relMeta?.color || '#64748b');
    const strokeColor = isSelected ? selectedStroke : baseColor;
    const strokeWidth = isSelected ? 3.5 : Number(edge.data('edgeWidth') || 1.6);
    const opacity = isSelected ? 1 : isHighlighted ? 0.95 : isDimmed ? 0.1 : isDark ? 0.55 : 0.72;

    const dashArray =
      relation === 'EXPOSED_TO_SeF'
        ? '6,4'
        : relation === 'IS_ORTHOLOG_OF_MGtG'
        ? '2,4'
        : undefined;

    const markerId = registerMarker(strokeColor);
    const { d, midX, midY } = getEdgePath(edge);

    edgeSvgs.push(
      `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth.toFixed(
        2
      )}" stroke-opacity="${opacity}"${
        dashArray ? ` stroke-dasharray="${dashArray}"` : ''
      } marker-end="url(#${markerId})" />`
    );

    if (isHighlighted || isSelected) {
      const edgeLabel = String(edge.data('edgeShortLabel') || '');
      if (edgeLabel) {
        const approxW = Math.max(40, edgeLabel.length * 5.6 + 8);
        edgeSvgs.push(
          `<g opacity="${opacity}">` +
            `<rect x="${(midX - approxW / 2).toFixed(2)}" y="${(midY - 7).toFixed(2)}" width="${approxW.toFixed(
              2
            )}" height="14" rx="3" fill="${textBg}" fill-opacity="0.92" />` +
            `<text x="${midX.toFixed(2)}" y="${(midY + 3).toFixed(
              2
            )}" text-anchor="middle" font-family="'IBM Plex Mono', monospace" font-size="8.5" fill="${
              isSelected ? studyLabelColor : labelColor
            }">${escapeXml(edgeLabel)}</text>` +
            `</g>`
        );
      }
    }
  });

  const nodeSvgs: string[] = [];
  cy.nodes().forEach((node: NodeSingular) => {
    const pos = node.position();
    const layer = (node.data('layer') as NodeLayer) || 'Gene';
    const cfg = LAYER_CONFIGS[layer] || LAYER_CONFIGS.Gene;

    const isDimmed = node.hasClass('dimmed');
    const isHighlighted = node.hasClass('highlighted');
    const isSelected = node.hasClass('selected-item');

    const w = layer === 'Study' ? 48 : layer === 'Gene' ? 34 : 36;
    const h = layer === 'Study' ? 34 : layer === 'Gene' ? 34 : 36;
    const fill = cfg.color;
    const stroke = isSelected
      ? selectedStroke
      : isHighlighted
      ? highlightBorder
      : isDark
      ? cfg.borderColor || defaultBorder
      : '#334155';
    const strokeWidth = isSelected ? 3.5 : isHighlighted ? 3 : 1.75;
    const opacity = isSelected || isHighlighted ? 1 : isDimmed ? 0.16 : 1;

    const shapeEl = renderNodeShapeSvg(layer, pos.x, pos.y, w, h, fill, stroke, strokeWidth);

    const rawLabel = String(node.data('displayLabel') || node.id());
    const lines = rawLabel.split('\n');
    const fontSize = layer === 'Study' ? 10.5 : 9.5;
    const fontWeight = layer === 'Study' ? 600 : 500;
    const maxChars = Math.max(...lines.map((l) => l.length));
    const labelW = Math.max(36, maxChars * (fontSize * 0.62) + 8);
    const lineHeight = fontSize + 3.5;
    const labelBoxH = lines.length * lineHeight + 4;
    const labelTopY = pos.y + h / 2 + 5;

    const textSpans = lines
      .map(
        (line, idx) =>
          `<tspan x="${pos.x.toFixed(2)}" dy="${idx === 0 ? (fontSize + 1).toFixed(2) : lineHeight.toFixed(2)}">${escapeXml(
            line
          )}</tspan>`
      )
      .join('');

    const selectionHalo = isSelected
      ? `<circle cx="${pos.x.toFixed(2)}" cy="${pos.y.toFixed(2)}" r="${(
          Math.max(w, h) / 2 +
          7
        ).toFixed(2)}" fill="#0284c7" fill-opacity="0.2" />`
      : '';

    nodeSvgs.push(
      `<g opacity="${opacity}">` +
        selectionHalo +
        shapeEl +
        `<rect x="${(pos.x - labelW / 2).toFixed(2)}" y="${labelTopY.toFixed(
          2
        )}" width="${labelW.toFixed(2)}" height="${labelBoxH.toFixed(
          2
        )}" rx="3" fill="${textBg}" fill-opacity="${isDark ? 0.85 : 0.92}" />` +
        `<text x="${pos.x.toFixed(2)}" y="${labelTopY.toFixed(
          2
        )}" text-anchor="middle" font-family="'IBM Plex Mono', monospace" font-size="${fontSize}" font-weight="${fontWeight}" fill="${
          layer === 'Study' ? studyLabelColor : labelColor
        }">${textSpans}</text>` +
        `</g>`
    );
  });

  const defsMarkers = Array.from(arrowColors.entries())
    .map(
      ([color, id]) =>
        `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">` +
        `<path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="${color}" />` +
        `</marker>`
    )
    .join('\n    ');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(
      height
    )}" viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}">`,
    `  <title>${escapeXml(title)}</title>`,
    `  <defs>`,
    `    ${defsMarkers}`,
    `  </defs>`,
    `  <rect x="${minX.toFixed(2)}" y="${minY.toFixed(2)}" width="${width.toFixed(
      2
    )}" height="${height.toFixed(2)}" fill="${bgColor}" />`,
    `  <g id="edges">`,
    ...edgeSvgs.map((s) => `    ${s}`),
    `  </g>`,
    `  <g id="nodes">`,
    ...nodeSvgs.map((s) => `    ${s}`),
    `  </g>`,
    `</svg>`,
  ].join('\n');
}
