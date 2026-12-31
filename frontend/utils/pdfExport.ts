import { jsPDF } from 'jspdf';
import type {
  AnalyzedRepoPayload,
  ArchitectureNode,
  ArchitectureSpec,
  DependencyEdge,
  DependencyNode,
  EdgeKind,
} from '../../shared/types/repo';
import {
  formatBytes,
  formatCompactNumber,
  formatRelativeDate,
  LANGUAGE_COLORS,
  ROLE_META,
} from './format';

// Classic A4 editorial layout constants (mm)
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_X = 18;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 174mm generous print measure
const TOP_Y = 23;
const BOTTOM_Y = PAGE_H - 20; // Safe bottom boundary above footer rule

type PdfFont = 'helvetica' | 'times' | 'courier';
type PdfFontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';

const KIND_ACCENT: Record<ArchitectureNode['kind'], { color: string; label: string }> = {
  client: { color: '#1D4ED8', label: 'Client' },
  api: { color: '#0F766E', label: 'API' },
  service: { color: '#4338CA', label: 'Service' },
  core: { color: '#0284C7', label: 'Core' },
  data: { color: '#15803D', label: 'Data' },
  infra: { color: '#B45309', label: 'Infra' },
  external: { color: '#64748B', label: 'External' },
};

const EDGE_KIND_LABELS: Record<EdgeKind, string> = {
  import: 'import',
  reexport: 're-export',
  dynamic: 'dynamic',
  require: 'require',
  style: 'style',
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * jsPDF built-in fonts only cover Latin-1 glyphs reliably.
 * Normalize common typography & Unicode symbols so text never renders as garbled boxes.
 */
function pdfText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00B7/g, ' | ')
    .replace(/\u2192/g, ' -> ')
    .replace(/\u2190/g, ' <- ')
    .replace(/\u2193/g, ' in ')
    .replace(/\u2191/g, ' out ')
    .replace(/\u2022/g, '-')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');
}

function truncateText(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(1, maxLen - 3))}...`;
}

function truncatePath(filePath: string, maxLen: number): string {
  if (filePath.length <= maxLen) return filePath;
  const keepStart = Math.max(6, Math.floor((maxLen - 3) * 0.35));
  const keepEnd = Math.max(8, maxLen - 3 - keepStart);
  return `${filePath.slice(0, keepStart)}...${filePath.slice(filePath.length - keepEnd)}`;
}

function sanitizeFileSlug(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'repolens-report';
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [100, 116, 139];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Rasterize an SVG string into a high-resolution PNG data URL via HTML Canvas.
 */
async function svgToPngDataUrl(
  svgMarkup: string,
  widthPx: number,
  heightPx: number,
  scale = 2
): Promise<{ dataUrl: string; widthPx: number; heightPx: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        // Clamp extreme dimensions so browser canvas memory never fails
        const safeScale = Math.min(scale, 3600 / Math.max(1, Math.max(widthPx, heightPx)));
        const effScale = Math.max(0.8, safeScale);
        canvas.width = Math.max(1, Math.round(widthPx * effScale));
        canvas.height = Math.max(1, Math.round(heightPx * effScale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not initialize canvas for PDF diagram rendering.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(effScale, effScale);
        ctx.drawImage(img, 0, 0, widthPx, heightPx);
        const dataUrl = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url);
        resolve({ dataUrl, widthPx, heightPx });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to rasterize SVG diagram for PDF export.'));
    };

    img.src = url;
  });
}

/**
 * Render a clean, print-ready Architecture Diagram SVG (light theme, crisp typography).
 */
function buildArchitectureSvg(spec: ArchitectureSpec): { svg: string; w: number; h: number } {
  const NODE_W = 200;
  const NODE_H = 70;
  const NODE_GAP_X = 40;
  const LAYER_GAP_Y = 58;
  const LAYER_PAD_TOP = 42;
  const LAYER_PAD_BOTTOM = 20;
  const LAYER_PAD_X = 28;
  const CANVAS_PAD = 28;

  const sortedLayers = [...spec.layers].sort((a, b) => a.order - b.order);
  const nonEmptyLayers = sortedLayers.filter((l) => spec.nodes.some((n) => n.layerId === l.id));
  const maxCols = Math.max(
    1,
    ...nonEmptyLayers.map((l) => spec.nodes.filter((n) => n.layerId === l.id).length)
  );
  const innerWidth = maxCols * NODE_W + (maxCols - 1) * NODE_GAP_X;
  const layerWidth = Math.max(660, innerWidth + LAYER_PAD_X * 2);

  interface Placed {
    node: ArchitectureNode;
    x: number;
    y: number;
    cx: number;
    cy: number;
  }

  const nodeMap = new Map<string, Placed>();
  const layerShapes: string[] = [];
  let cursorY = CANVAS_PAD;

  for (const layer of nonEmptyLayers) {
    const layerNodes = spec.nodes.filter((n) => n.layerId === layer.id);
    const rowWidth = layerNodes.length * NODE_W + (layerNodes.length - 1) * NODE_GAP_X;
    const startX = CANVAS_PAD + (layerWidth - rowWidth) / 2;
    const layerH = LAYER_PAD_TOP + NODE_H + LAYER_PAD_BOTTOM;

    layerShapes.push(
      `<rect x="${CANVAS_PAD}" y="${cursorY}" width="${layerWidth}" height="${layerH}" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="4 4" />`,
      `<text x="${CANVAS_PAD + 16}" y="${cursorY + 23}" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="700" fill="#1E293B">${escapeXml(truncateText(layer.label, 40))}</text>`,
      `<text x="${CANVAS_PAD + layerWidth - 16}" y="${cursorY + 23}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="#64748B">${escapeXml(truncateText(layer.description, 56))}</text>`
    );

    layerNodes.forEach((node, idx) => {
      const nx = startX + idx * (NODE_W + NODE_GAP_X);
      const ny = cursorY + LAYER_PAD_TOP;
      nodeMap.set(node.id, { node, x: nx, y: ny, cx: nx + NODE_W / 2, cy: ny + NODE_H / 2 });
    });

    cursorY += layerH + LAYER_GAP_Y;
  }

  const totalW = layerWidth + CANVAS_PAD * 2;
  const totalH = Math.max(260, cursorY - LAYER_GAP_Y + CANVAS_PAD);

  const edgeShapes: string[] = [];
  for (const edge of spec.edges) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) continue;

    const sameLayer = Math.abs(src.cy - tgt.cy) < 10;
    let d = '';
    let lx = 0;
    let ly = 0;

    if (sameLayer) {
      const goingRight = tgt.cx > src.cx;
      const x1 = goingRight ? src.x + NODE_W : src.x;
      const x2 = goingRight ? tgt.x : tgt.x + NODE_W;
      const dist = Math.abs(x2 - x1);
      if (dist < NODE_GAP_X + 20) {
        d = `M ${x1} ${src.cy} L ${x2} ${tgt.cy}`;
        lx = (x1 + x2) / 2;
        ly = src.cy - 10;
      } else {
        const arcY = src.y - 22;
        d = `M ${src.cx} ${src.y} C ${src.cx} ${arcY}, ${tgt.cx} ${arcY}, ${tgt.cx} ${tgt.y}`;
        lx = (src.cx + tgt.cx) / 2;
        ly = arcY + 4;
      }
    } else if (tgt.cy > src.cy) {
      const y1 = src.y + NODE_H;
      const y2 = tgt.y;
      const cp = Math.max(28, (y2 - y1) * 0.45);
      d = `M ${src.cx} ${y1} C ${src.cx} ${y1 + cp}, ${tgt.cx} ${y2 - cp}, ${tgt.cx} ${y2}`;
      lx = (src.cx + tgt.cx) / 2;
      ly = (y1 + y2) / 2;
    } else {
      const y1 = src.y;
      const y2 = tgt.y + NODE_H;
      const cp = Math.max(28, (y1 - y2) * 0.45);
      d = `M ${src.cx} ${y1} C ${src.cx} ${y1 - cp}, ${tgt.cx} ${y2 + cp}, ${tgt.cx} ${y2}`;
      lx = (src.cx + tgt.cx) / 2;
      ly = (y1 + y2) / 2;
    }

    edgeShapes.push(`<path d="${d}" fill="none" stroke="#64748B" stroke-width="1.35" marker-end="url(#pdf-arch-arr)" />`);

    if (edge.label) {
      const lbl = truncateText(edge.label, 22);
      const pillW = Math.min(180, lbl.length * 5.6 + 14);
      edgeShapes.push(
        `<g transform="translate(${lx}, ${ly})">`,
        `<rect x="${-pillW / 2}" y="-8" width="${pillW}" height="16" rx="3" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="0.8" />`,
        `<text text-anchor="middle" y="3" font-family="Courier, monospace" font-size="8.8" fill="#334155">${escapeXml(lbl)}</text>`,
        `</g>`
      );
    }
  }

  const nodeShapes: string[] = [];
  for (const { node, x, y } of nodeMap.values()) {
    const accent = KIND_ACCENT[node.kind] ?? { color: '#475569', label: node.kind };
    const sub = node.tech.slice(0, 2).join(' | ') || `${node.keyFiles.length} key file${node.keyFiles.length === 1 ? '' : 's'}`;
    nodeShapes.push(
      `<g transform="translate(${x}, ${y})">`,
      `<rect width="${NODE_W}" height="${NODE_H}" rx="8" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2" />`,
      `<rect x="0" y="0" width="4" height="${NODE_H}" rx="2" fill="${accent.color}" />`,
      `<text x="14" y="18" font-family="Courier, monospace" font-size="9" font-weight="600" fill="${accent.color}">${escapeXml(accent.label.toUpperCase())}</text>`,
      `<text x="14" y="39" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="700" fill="#0F172A">${escapeXml(truncateText(node.label, 23))}</text>`,
      `<text x="14" y="57" font-family="Courier, monospace" font-size="9.2" fill="#64748B">${escapeXml(truncateText(sub, 27))}</text>`,
      `</g>`
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
    `<rect width="100%" height="100%" fill="#FFFFFF" />`,
    `<defs>`,
    `<marker id="pdf-arch-arr" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">`,
    `<polygon points="0 0, 8 3, 0 6" fill="#64748B" />`,
    `</marker>`,
    `</defs>`,
    ...layerShapes,
    ...edgeShapes,
    ...nodeShapes,
    `</svg>`,
  ].join('\n');

  return { svg, w: totalW, h: totalH };
}

/**
 * Render a clean print-ready layered overview of the connected file dependency graph.
 */
function buildDependencyOverviewSvg(
  nodes: DependencyNode[],
  edges: DependencyEdge[]
): { svg: string; w: number; h: number; shownNodes: number; totalConnected: number } {
  const connected = nodes
    .filter((n) => n.importCount > 0 || n.importedByCount > 0)
    .sort((a, b) => b.importedByCount + b.importCount - (a.importedByCount + a.importCount));

  const MAX_OVERVIEW_NODES = 42;
  const subset = connected.slice(0, MAX_OVERVIEW_NODES);
  const subsetIds = new Set(subset.map((n) => n.id));
  const subEdges = edges.filter((e) => subsetIds.has(e.source) && subsetIds.has(e.target));

  if (subset.length === 0) {
    return { svg: '', w: 0, h: 0, shownNodes: 0, totalConnected: 0 };
  }

  const inDeg = new Map<string, number>();
  const outAdj = new Map<string, string[]>();
  for (const n of subset) {
    inDeg.set(n.id, 0);
    outAdj.set(n.id, []);
  }
  for (const e of subEdges) {
    if (e.source === e.target) continue;
    outAdj.get(e.source)?.push(e.target);
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
  }

  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const n of subset) {
    if (n.role === 'entry' || (inDeg.get(n.id) ?? 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    rank.set(subset[0].id, 0);
    queue.push(subset[0].id);
  }
  const maxRankCap = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(subset.length / 2))));
  let head = 0;
  let safety = 0;
  while (head < queue.length && safety < subset.length * 10) {
    safety++;
    const curr = queue[head++];
    const r = rank.get(curr) ?? 0;
    for (const nxt of outAdj.get(curr) ?? []) {
      const nextR = Math.min(maxRankCap, r + 1);
      if ((rank.get(nxt) ?? -1) < nextR) {
        rank.set(nxt, nextR);
        queue.push(nxt);
      }
    }
  }
  for (const n of subset) {
    if (!rank.has(n.id)) rank.set(n.id, n.importedByCount > n.importCount ? 2 : 1);
  }

  const cols = new Map<number, DependencyNode[]>();
  for (const n of subset) {
    const r = rank.get(n.id) ?? 0;
    if (!cols.has(r)) cols.set(r, []);
    cols.get(r)!.push(n);
  }
  const colKeys = Array.from(cols.keys()).sort((a, b) => a - b);
  for (const k of colKeys) {
    cols.get(k)!.sort((a, b) => a.directory.localeCompare(b.directory) || a.label.localeCompare(b.label));
  }

  const CARD_W = 158;
  const CARD_H = 42;
  const COL_GAP = 72;
  const ROW_GAP = 14;
  const PAD = 26;
  const HEADER_H = 26;

  const maxRows = Math.max(1, ...colKeys.map((k) => cols.get(k)!.length));
  const maxColH = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
  const totalW = PAD * 2 + colKeys.length * CARD_W + Math.max(0, colKeys.length - 1) * COL_GAP;
  const totalH = PAD * 2 + HEADER_H + maxColH;

  const pos = new Map<string, { x: number; y: number; cx: number; cy: number }>();
  const colHeaders: string[] = [];

  colKeys.forEach((k, colIdx) => {
    const list = cols.get(k)!;
    const x = PAD + colIdx * (CARD_W + COL_GAP);
    const colH = list.length * CARD_H + (list.length - 1) * ROW_GAP;
    const startY = PAD + HEADER_H + (maxColH - colH) / 2;
    const title =
      colKeys.length === 1 ? 'Modules' : colIdx === 0 ? 'Entry / Top' : colIdx === colKeys.length - 1 ? 'Leaf / Core' : `Layer ${colIdx + 1}`;
    colHeaders.push(
      `<text x="${x + 4}" y="${PAD + 13}" font-family="Helvetica, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#475569">${title} (${list.length})</text>`,
      `<line x1="${x}" y1="${PAD + 19}" x2="${x + CARD_W}" y2="${PAD + 19}" stroke="#E2E8F0" stroke-width="1" />`
    );
    list.forEach((n, rowIdx) => {
      const y = startY + rowIdx * (CARD_H + ROW_GAP);
      pos.set(n.id, { x, y, cx: x + CARD_W / 2, cy: y + CARD_H / 2 });
    });
  });

  const edgeShapes: string[] = [];
  for (const e of subEdges) {
    const s = pos.get(e.source);
    const t = pos.get(e.target);
    if (!s || !t) continue;
    const stroke = e.source === e.target ? '#64748B' : '#94A3B8';
    const goingRight = t.x > s.x;
    let d = '';
    if (Math.abs(t.x - s.x) < 10) {
      const bulge = 32;
      d = `M ${s.x + CARD_W} ${s.cy} C ${s.x + CARD_W + bulge} ${s.cy}, ${t.x + CARD_W + bulge} ${t.cy}, ${t.x + CARD_W + 1} ${t.cy}`;
    } else if (!goingRight) {
      const arch = Math.min(48, 22 + Math.abs(t.x - s.x) * 0.08);
      const midY = Math.min(s.y, t.y) - arch;
      d = `M ${s.cx} ${s.y} C ${s.cx} ${midY}, ${t.cx} ${midY}, ${t.cx} ${t.y - 1}`;
    } else {
      const x1 = s.x + CARD_W;
      const x2 = t.x - 1;
      const cp = Math.max(28, (x2 - x1) * 0.45);
      d = `M ${x1} ${s.cy} C ${x1 + cp} ${s.cy}, ${x2 - cp} ${t.cy}, ${x2} ${t.cy}`;
    }
    edgeShapes.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.15" marker-end="url(#pdf-dep-arr)" opacity="0.78" />`);
  }

  const nodeShapes: string[] = [];
  for (const n of subset) {
    const p = pos.get(n.id)!;
    const dot = n.inCycle ? '#DC2626' : ROLE_META[n.role]?.dot ?? '#334155';
    const dirLabel = n.directory === '(root)' ? '/' : truncatePath(n.directory, 17);
    nodeShapes.push(
      `<g transform="translate(${p.x}, ${p.y})">`,
      `<rect width="${CARD_W}" height="${CARD_H}" rx="6" fill="#FFFFFF" stroke="${n.inCycle ? '#FCA5A5' : '#CBD5E1'}" stroke-width="1" />`,
      `<circle cx="11" cy="15" r="3.3" fill="${dot}" />`,
      `<text x="19" y="18.5" font-family="Courier, monospace" font-size="9.2" font-weight="700" fill="#0F172A">${escapeXml(truncatePath(n.label, 19))}</text>`,
      `<text x="9" y="33" font-family="Courier, monospace" font-size="7.8" fill="#64748B">${escapeXml(dirLabel)}</text>`,
      `<text x="${CARD_W - 8}" y="33" text-anchor="end" font-family="Courier, monospace" font-size="7.5" fill="#475569">${n.importedByCount}in/${n.importCount}out</text>`,
      `</g>`
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
    `<rect width="100%" height="100%" fill="#FFFFFF" />`,
    `<defs>`,
    `<marker id="pdf-dep-arr" markerWidth="6" markerHeight="5" refX="5" refY="2.5" orient="auto">`,
    `<polygon points="0 0, 6 2.5, 0 5" fill="#64748B" />`,
    `</marker>`,
    `</defs>`,
    ...colHeaders,
    ...edgeShapes,
    ...nodeShapes,
    `</svg>`,
  ].join('\n');

  return { svg, w: totalW, h: totalH, shownNodes: subset.length, totalConnected: connected.length };
}

/**
 * Render an individual file's 3-column ego dependency graph:
 *   [Imported by (upstream, teal)] ---> [Target file (center, blue)] ---> [Imports (downstream, blue)]
 */
function buildFileEgoGraphSvg(
  target: DependencyNode,
  incoming: DependencyEdge[],
  outgoing: DependencyEdge[]
): { svg: string; w: number; h: number } {
  const MAX_SIDE = 10;
  const shownIn = incoming.slice(0, MAX_SIDE);
  const shownOut = outgoing.slice(0, MAX_SIDE);
  const extraIn = Math.max(0, incoming.length - MAX_SIDE);
  const extraOut = Math.max(0, outgoing.length - MAX_SIDE);

  const inItems = shownIn.length + (extraIn > 0 ? 1 : 0);
  const outItems = shownOut.length + (extraOut > 0 ? 1 : 0);
  const maxRows = Math.max(1, inItems, outItems);

  const W = 760;
  const HEADER_H = 38;
  const SIDE_W = 205;
  const CENTER_W = 210;
  const CENTER_H = 66;
  const ITEM_H = 30;
  const ITEM_GAP = 8;
  const PAD_X = 20;
  const PAD_BOTTOM = 16;

  const leftX = PAD_X;
  const centerX = (W - CENTER_W) / 2;
  const rightX = W - PAD_X - SIDE_W;

  const bodyNeededH = Math.max(CENTER_H + 22, maxRows * ITEM_H + (maxRows - 1) * ITEM_GAP + 26);
  const H = HEADER_H + bodyNeededH + PAD_BOTTOM;
  const bodyTopY = HEADER_H + 18;
  const centerY = bodyTopY + (bodyNeededH - 22 - CENTER_H) / 2;
  const centerMidY = centerY + CENTER_H / 2;

  const roleInfo = ROLE_META[target.role] ?? { label: target.role, dot: '#334155' };

  const shapes: string[] = [
    `<rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="8" fill="#FFFFFF" stroke="${target.inCycle ? '#FCA5A5' : '#CBD5E1'}" stroke-width="1.2" />`,
    `<rect x="1" y="1" width="${W - 2}" height="${HEADER_H - 1}" rx="7" fill="#F8FAFC" />`,
    `<line x1="1" y1="${HEADER_H}" x2="${W - 1}" y2="${HEADER_H}" stroke="#E2E8F0" stroke-width="1" />`,
    `<circle cx="16" cy="${HEADER_H / 2}" r="4.5" fill="${target.inCycle ? '#DC2626' : roleInfo.dot}" />`,
    `<text x="28" y="${HEADER_H / 2 + 4}" font-family="Courier, monospace" font-size="11" font-weight="700" fill="#0F172A">${escapeXml(truncatePath(target.id, 54))}</text>`,
    `<text x="${W - 14}" y="${HEADER_H / 2 + 3.5}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="${target.inCycle ? '#DC2626' : '#475569'}">${escapeXml(roleInfo.label)}${target.inCycle ? ' | CYCLE' : ''} | ${target.lineCount} lines | ${incoming.length} in / ${outgoing.length} out</text>`,
    `<text x="${leftX + 2}" y="${HEADER_H + 14}" font-family="Helvetica, Arial, sans-serif" font-size="8.5" font-weight="700" fill="#0F766E">IMPORTED BY (${incoming.length})</text>`,
    `<text x="${rightX + 2}" y="${HEADER_H + 14}" font-family="Helvetica, Arial, sans-serif" font-size="8.5" font-weight="700" fill="#1D4ED8">IMPORTS (${outgoing.length})</text>`,
  ];

  if (inItems === 0) {
    shapes.push(
      `<rect x="${leftX}" y="${centerMidY - 14}" width="${SIDE_W}" height="28" rx="5" fill="#F8FAFC" stroke="#E2E8F0" stroke-dasharray="3 3" />`,
      `<text x="${leftX + SIDE_W / 2}" y="${centerMidY + 3.5}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#94A3B8">No internal dependents</text>`
    );
  } else {
    const totalInH = inItems * ITEM_H + (inItems - 1) * ITEM_GAP;
    const startY = bodyTopY + Math.max(0, (bodyNeededH - 22 - totalInH) / 2);
    shownIn.forEach((edge, i) => {
      const y = startY + i * (ITEM_H + ITEM_GAP);
      const midY = y + ITEM_H / 2;
      const x1 = leftX + SIDE_W;
      const x2 = centerX - 2;
      const cp = (x2 - x1) * 0.45;
      shapes.push(
        `<path d="M ${x1} ${midY} C ${x1 + cp} ${midY}, ${x2 - cp} ${centerMidY}, ${x2} ${centerMidY}" fill="none" stroke="#0D9488" stroke-width="1.3" marker-end="url(#ego-in)" />`,
        `<rect x="${leftX}" y="${y}" width="${SIDE_W}" height="${ITEM_H}" rx="5" fill="#F0FDFA" stroke="#5EEAD4" stroke-width="1" />`,
        `<text x="${leftX + 9}" y="${y + 18.5}" font-family="Courier, monospace" font-size="8.8" fill="#134E4A">${escapeXml(truncatePath(edge.source, 27))}</text>`
      );
    });
    if (extraIn > 0) {
      const y = startY + shownIn.length * (ITEM_H + ITEM_GAP);
      const midY = y + ITEM_H / 2;
      const x1 = leftX + SIDE_W;
      const x2 = centerX - 2;
      const cp = (x2 - x1) * 0.45;
      shapes.push(
        `<path d="M ${x1} ${midY} C ${x1 + cp} ${midY}, ${x2 - cp} ${centerMidY}, ${x2} ${centerMidY}" fill="none" stroke="#99F6E4" stroke-width="1.1" stroke-dasharray="3 2" />`,
        `<rect x="${leftX}" y="${y}" width="${SIDE_W}" height="${ITEM_H}" rx="5" fill="#F8FAFC" stroke="#99F6E4" stroke-dasharray="3 2" />`,
        `<text x="${leftX + SIDE_W / 2}" y="${y + 18.5}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9" font-weight="600" fill="#0F766E">+${extraIn} more dependents</text>`
      );
    }
  }

  if (outItems === 0) {
    shapes.push(
      `<rect x="${rightX}" y="${centerMidY - 14}" width="${SIDE_W}" height="28" rx="5" fill="#F8FAFC" stroke="#E2E8F0" stroke-dasharray="3 3" />`,
      `<text x="${rightX + SIDE_W / 2}" y="${centerMidY + 3.5}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#94A3B8">No internal imports</text>`
    );
  } else {
    const totalOutH = outItems * ITEM_H + (outItems - 1) * ITEM_GAP;
    const startY = bodyTopY + Math.max(0, (bodyNeededH - 22 - totalOutH) / 2);
    shownOut.forEach((edge, i) => {
      const y = startY + i * (ITEM_H + ITEM_GAP);
      const midY = y + ITEM_H / 2;
      const x1 = centerX + CENTER_W;
      const x2 = rightX - 2;
      const cp = (x2 - x1) * 0.45;
      const kindLbl = EDGE_KIND_LABELS[edge.kind] ?? edge.kind;
      shapes.push(
        `<path d="M ${x1} ${centerMidY} C ${x1 + cp} ${centerMidY}, ${x2 - cp} ${midY}, ${x2} ${midY}" fill="none" stroke="#2563EB" stroke-width="1.3" marker-end="url(#ego-out)" />`,
        `<rect x="${rightX}" y="${y}" width="${SIDE_W}" height="${ITEM_H}" rx="5" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1" />`,
        `<text x="${rightX + 9}" y="${y + 18.5}" font-family="Courier, monospace" font-size="8.8" fill="#1E3A8A">${escapeXml(truncatePath(edge.target, 22))}</text>`,
        `<text x="${rightX + SIDE_W - 7}" y="${y + 18.5}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="7.2" fill="#64748B">${escapeXml(kindLbl)}</text>`
      );
    });
    if (extraOut > 0) {
      const y = startY + shownOut.length * (ITEM_H + ITEM_GAP);
      const midY = y + ITEM_H / 2;
      const x1 = centerX + CENTER_W;
      const x2 = rightX - 2;
      const cp = (x2 - x1) * 0.45;
      shapes.push(
        `<path d="M ${x1} ${centerMidY} C ${x1 + cp} ${centerMidY}, ${x2 - cp} ${midY}, ${x2} ${midY}" fill="none" stroke="#BFDBFE" stroke-width="1.1" stroke-dasharray="3 2" />`,
        `<rect x="${rightX}" y="${y}" width="${SIDE_W}" height="${ITEM_H}" rx="5" fill="#F8FAFC" stroke="#BFDBFE" stroke-dasharray="3 2" />`,
        `<text x="${rightX + SIDE_W / 2}" y="${y + 18.5}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9" font-weight="600" fill="#1D4ED8">+${extraOut} more imports</text>`
      );
    }
  }

  shapes.push(
    `<g transform="translate(${centerX}, ${centerY})">`,
    `<rect width="${CENTER_W}" height="${CENTER_H}" rx="8" fill="#EFF6FF" stroke="${target.inCycle ? '#DC2626' : '#1D4ED8'}" stroke-width="2" />`,
    `<rect x="0" y="0" width="5" height="${CENTER_H}" rx="2" fill="${target.inCycle ? '#DC2626' : '#1D4ED8'}" />`,
    `<text x="15" y="21" font-family="Helvetica, Arial, sans-serif" font-size="8.5" font-weight="700" fill="${target.inCycle ? '#DC2626' : '#1D4ED8'}">${escapeXml(roleInfo.label.toUpperCase())}</text>`,
    `<text x="15" y="39" font-family="Courier, monospace" font-size="11" font-weight="700" fill="#0F172A">${escapeXml(truncatePath(target.label, 22))}</text>`,
    `<text x="15" y="55" font-family="Courier, monospace" font-size="8.3" fill="#475569">${escapeXml(truncatePath(target.directory === '(root)' ? '/' : target.directory, 28))}</text>`,
    `</g>`
  );

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect width="100%" height="100%" fill="#FFFFFF" />`,
    `<defs>`,
    `<marker id="ego-in" markerWidth="6" markerHeight="5" refX="5" refY="2.5" orient="auto">`,
    `<polygon points="0 0, 6 2.5, 0 5" fill="#0D9488" />`,
    `</marker>`,
    `<marker id="ego-out" markerWidth="6" markerHeight="5" refX="5" refY="2.5" orient="auto">`,
    `<polygon points="0 0, 6 2.5, 0 5" fill="#2563EB" />`,
    `</marker>`,
    `</defs>`,
    ...shapes,
    `</svg>`,
  ].join('\n');

  return { svg, w: W, h: H };
}

export interface PdfExportOptions {
  onProgress?: (label: string) => void;
}

export async function exportRepoReportPdf(
  repo: AnalyzedRepoPayload,
  options: PdfExportOptions = {}
): Promise<void> {
  const { metadata, analysis, dependencyGraph } = repo;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = TOP_Y;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > BOTTOM_Y) {
      doc.addPage();
      y = TOP_Y;
    }
  };

  /**
   * Always set the exact font/style/size BEFORE calling splitTextToSize so line wrapping
   * mathematically matches rendered glyph widths and NEVER overflows the target box.
   */
  const wrapText = (
    raw: string,
    maxWidthMm: number,
    font: PdfFont,
    style: PdfFontStyle,
    size: number
  ): string[] => {
    doc.setFont(font, style);
    doc.setFontSize(size);
    const cleaned = pdfText(raw);
    if (!cleaned) return [];
    const safeWidth = Math.max(10, maxWidthMm);
    const out: string[] = [];
    for (const para of cleaned.split('\n')) {
      if (!para.trim()) continue;
      const lines = doc.splitTextToSize(para, safeWidth) as string[];
      for (const line of lines) {
        // Hard guard against ultra-long unbroken tokens (e.g. URLs or hashed paths)
        if (doc.getTextWidth(line) <= safeWidth + 0.5) {
          out.push(line);
        } else {
          let chunk = '';
          for (const ch of line) {
            if (chunk && doc.getTextWidth(chunk + ch) > safeWidth) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          if (chunk) out.push(chunk);
        }
      }
    }
    return out;
  };

  /**
   * Draw wrapped lines one by one with automatic page breaks so zero lines are ever clipped at bottom.
   */
  const drawLines = (
    lines: string[],
    x: number,
    lineHeight: number,
    font: PdfFont,
    style: PdfFontStyle,
    size: number,
    color: [number, number, number]
  ) => {
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
    for (const line of lines) {
      ensureSpace(lineHeight);
      doc.setFont(font, style);
      doc.setFontSize(size);
      doc.setTextColor(color[0], color[1], color[2]);
      doc.text(line, x, y);
      y += lineHeight;
    }
  };

  /**
   * Fit a single line of text to maxWidthMm by shrinking font size slightly if needed, then truncating as fallback.
   */
  const drawFitSingleLine = (
    raw: string,
    x: number,
    yPos: number,
    maxWidthMm: number,
    font: PdfFont,
    style: PdfFontStyle,
    preferredSize: number,
    minSize: number,
    color: [number, number, number],
    align: 'left' | 'right' = 'left'
  ) => {
    const clean = pdfText(raw);
    let size = preferredSize;
    doc.setFont(font, style);
    doc.setFontSize(size);
    while (size > minSize && doc.getTextWidth(clean) > maxWidthMm) {
      size -= 0.5;
      doc.setFontSize(size);
    }
    let output = clean;
    if (doc.getTextWidth(output) > maxWidthMm) {
      while (output.length > 4 && doc.getTextWidth(`${output}...`) > maxWidthMm) {
        output = output.slice(0, -1);
      }
      output = `${output}...`;
    }
    doc.setTextColor(color[0], color[1], color[2]);
    doc.text(output, x, yPos, { align });
  };

  const addSectionHeading = (numLabel: string, title: string, subtitle?: string) => {
    const titleLines = wrapText(title, CONTENT_W - 10, 'times', 'bold', 14.5);
    const subLines = subtitle ? wrapText(subtitle, CONTENT_W, 'helvetica', 'normal', 8.6) : [];
    const headerNeeded = 6 + titleLines.length * 6.2 + (subLines.length > 0 ? Math.min(subLines.length, 2) * 4.2 + 2 : 0) + 12;
    ensureSpace(headerNeeded);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(29, 78, 216);
    doc.text(numLabel.toUpperCase(), MARGIN_X, y);
    y += 4.6;

    drawLines(titleLines, MARGIN_X, 6.0, 'times', 'bold', 14.5, [15, 23, 42]);
    y -= 2.8;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.55);
    doc.line(MARGIN_X, y, MARGIN_X + 20, y);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X + 20, y, PAGE_W - MARGIN_X, y);
    y += 5;

    if (subLines.length > 0) {
      drawLines(subLines, MARGIN_X, 4.1, 'helvetica', 'normal', 8.6, [100, 116, 139]);
      y += 2.2;
    }
  };

  const writeParagraphs = (text: string, fontSize = 9.5, lineHeight = 4.9) => {
    const blocks = text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const block of blocks) {
      const rawLines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      for (const rawLine of rawLines) {
        if (/^#{1,4}\s+/.test(rawLine)) {
          const heading = rawLine.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '');
          const hLines = wrapText(heading, CONTENT_W, 'helvetica', 'bold', fontSize - 0.1);
          ensureSpace(hLines.length * lineHeight + 6);
          y += 1.5;
          drawLines(hLines, MARGIN_X, lineHeight, 'helvetica', 'bold', fontSize - 0.1, [30, 41, 59]);
          y += 0.6;
          continue;
        }
        if (/^[-*•]\s+/.test(rawLine)) {
          const item = rawLine.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '');
          const wrapped = wrapText(item, CONTENT_W - 6.5, 'helvetica', 'normal', fontSize - 0.2);
          for (let li = 0; li < wrapped.length; li++) {
            ensureSpace(lineHeight);
            if (li === 0) {
              doc.setFillColor(29, 78, 216);
              doc.circle(MARGIN_X + 2.4, y - 1.15, 0.75, 'F');
            }
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(fontSize - 0.2);
            doc.setTextColor(51, 65, 85);
            doc.text(wrapped[li], MARGIN_X + 6, y);
            y += lineHeight - 0.15;
          }
          y += 0.9;
          continue;
        }
        const cleaned = rawLine.replace(/\*\*/g, '');
        const lines = wrapText(cleaned, CONTENT_W, 'helvetica', 'normal', fontSize);
        drawLines(lines, MARGIN_X, lineHeight, 'helvetica', 'normal', fontSize, [51, 65, 85]);
      }
      y += 2.2;
    }
  };

  // --- PRECOMPUTE CONNECTED / STANDALONE COUNTS FOR COVER CONTENTS ---
  const connectedNodes = dependencyGraph.nodes
    .filter((n) => n.importCount > 0 || n.importedByCount > 0)
    .sort((a, b) => b.importedByCount + b.importCount - (a.importedByCount + a.importCount) || a.id.localeCompare(b.id));
  const standaloneNodes = dependencyGraph.nodes
    .filter((n) => n.importCount === 0 && n.importedByCount === 0)
    .sort((a, b) => a.id.localeCompare(b.id));

  // =========================================================================
  // PAGE 1 — CLASSIC EDITORIAL COVER & EXECUTIVE SUMMARY
  // =========================================================================
  options.onProgress?.('Building cover & overview...');

  // Top classic masthead band
  doc.setFillColor(15, 23, 42);
  doc.rect(MARGIN_X, 18, CONTENT_W, 0.9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(29, 78, 216);
  doc.text('REPOLENS  |  CODEBASE BRIEFING', MARGIN_X, 24.5);
  drawFitSingleLine(
    `Generated ${new Date(repo.analyzedAt).toLocaleDateString()}`,
    PAGE_W - MARGIN_X,
    24.5,
    60,
    'helvetica',
    'normal',
    8,
    7,
    [100, 116, 139],
    'right'
  );
  y = 36;

  // Classic Serif Repository Title
  const titleLines = wrapText(metadata.fullName, CONTENT_W, 'times', 'bold', 25);
  drawLines(titleLines, MARGIN_X, 9.6, 'times', 'bold', 25, [15, 23, 42]);
  y += 0.5;

  // Metadata line (properly wrapped!)
  const metaParts: string[] = [analysis.architecture.pattern];
  if (metadata.sourceType === 'zip') {
    metaParts.push('Uploaded ZIP archive');
  } else {
    metaParts.push(`Branch: ${metadata.defaultBranch}`);
    if (metadata.license) metaParts.push(`${metadata.license} License`);
    metaParts.push(`Updated ${formatRelativeDate(metadata.pushedAt)}`);
  }
  const metaLines = wrapText(metaParts.join('  |  '), CONTENT_W, 'helvetica', 'normal', 9.2);
  drawLines(metaLines, MARGIN_X, 4.5, 'helvetica', 'normal', 9.2, [100, 116, 139]);
  y += 5;

  // Executive Summary callout box (wrapped at EXACT matching font & size)
  const summaryLines = wrapText(analysis.executiveSummary, CONTENT_W - 13, 'times', 'normal', 10.8);
  const summaryLineH = 5.4;
  const boxH = Math.max(18, summaryLines.length * summaryLineH + 10);
  ensureSpace(boxH + 8);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN_X, y, CONTENT_W, boxH, 1.5, 1.5, 'FD');
  doc.setFillColor(29, 78, 216);
  doc.rect(MARGIN_X, y, 1.8, boxH, 'F');
  let sy = y + 7.2;
  doc.setFont('times', 'normal');
  doc.setFontSize(10.8);
  doc.setTextColor(30, 41, 59);
  for (const line of summaryLines) {
    doc.text(line, MARGIN_X + 7, sy);
    sy += summaryLineH;
  }
  y += boxH + 8;

  // 4-Column Key Metrics Strip (auto-sized values so nothing overflows borders)
  const metricItems =
    metadata.sourceType === 'zip'
      ? [
          {
            label: 'ARCHIVE SIZE',
            value: metadata.sizeKb >= 1024 ? `${(metadata.sizeKb / 1024).toFixed(1)} MB` : `${metadata.sizeKb} KB`,
            sub: 'uploaded zip',
          },
          { label: 'DIRECTORIES', value: metadata.totalTreeDirs.toLocaleString(), sub: 'folders indexed' },
          { label: 'FILES INDEXED', value: metadata.totalTreeFiles.toLocaleString(), sub: `${metadata.analyzedCodeFiles} parsed` },
          {
            label: 'IMPORT EDGES',
            value: dependencyGraph.stats.totalEdges.toLocaleString(),
            sub: dependencyGraph.stats.cycleCount > 0 ? `${dependencyGraph.stats.cycleCount} cycle(s)` : 'acyclic',
          },
        ]
      : [
          { label: 'STARS', value: formatCompactNumber(metadata.stars), sub: 'GitHub stars' },
          { label: 'FORKS', value: formatCompactNumber(metadata.forks), sub: 'repository forks' },
          { label: 'FILES INDEXED', value: metadata.totalTreeFiles.toLocaleString(), sub: `${metadata.analyzedCodeFiles} parsed` },
          {
            label: 'IMPORT EDGES',
            value: dependencyGraph.stats.totalEdges.toLocaleString(),
            sub: dependencyGraph.stats.cycleCount > 0 ? `${dependencyGraph.stats.cycleCount} cycle(s)` : 'acyclic',
          },
        ];

  const colW = CONTENT_W / 4;
  ensureSpace(24);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
  doc.line(MARGIN_X, y + 20, PAGE_W - MARGIN_X, y + 20);
  metricItems.forEach((m, idx) => {
    const mx = MARGIN_X + idx * colW;
    if (idx > 0) {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(mx, y + 3, mx, y + 17);
    }
    const padX = idx === 0 ? 1 : 4;
    const innerW = colW - padX - 2.5;
    drawFitSingleLine(m.label, mx + padX, y + 5.8, innerW, 'helvetica', 'bold', 6.8, 6, [100, 116, 139]);
    drawFitSingleLine(m.value, mx + padX, y + 12.6, innerW, 'courier', 'bold', 12.5, 8.5, [15, 23, 42]);
    drawFitSingleLine(m.sub, mx + padX, y + 17.2, innerW, 'helvetica', 'normal', 7.2, 6.2, [100, 116, 139]);
  });
  y += 28;

  // Language Distribution Bar
  if (metadata.languages.length > 0) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('LANGUAGE BREAKDOWN', MARGIN_X, y);
    y += 3.2;
    const barW = CONTENT_W;
    const barH = 3.4;
    let cursorX = MARGIN_X;
    for (const lang of metadata.languages) {
      const remaining = MARGIN_X + barW - cursorX;
      if (remaining <= 0) break;
      const segW = Math.max(0.8, (lang.percentage / 100) * barW);
      const [r, g, b] = hexToRgb(LANGUAGE_COLORS[lang.name] || '#64748B');
      doc.setFillColor(r, g, b);
      doc.rect(cursorX, y, Math.min(segW, remaining), barH, 'F');
      cursorX += segW;
    }
    y += 7.5;
    let lx = MARGIN_X;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    for (const lang of metadata.languages) {
      const label = pdfText(`${lang.name} ${lang.percentage}%`);
      const estW = doc.getTextWidth(label) + 9.5;
      if (lx + estW > PAGE_W - MARGIN_X) {
        lx = MARGIN_X;
        y += 4.8;
        ensureSpace(5.5);
      }
      const [r, g, b] = hexToRgb(LANGUAGE_COLORS[lang.name] || '#64748B');
      doc.setFillColor(r, g, b);
      doc.rect(lx, y - 2.3, 2.4, 2.4, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(label, lx + 3.6, y);
      lx += estW;
    }
    y += 9;
  }

  // Clean Contents Outline on Cover Page
  const contentsEntries: Array<{ num: string; title: string; detail: string }> = [
    { num: '01', title: 'Project Overview & Capabilities', detail: 'Summary, entry points & modules' },
    { num: '02', title: 'Technology Stack & Packages', detail: `${analysis.techStack.length} stack items` },
  ];
  if (analysis.strengths.length > 0) {
    contentsEntries.push({ num: '03', title: 'Architectural Strengths', detail: `${analysis.strengths.length} key notes` });
  }
  const archNum = String(contentsEntries.length + 1).padStart(2, '0');
  contentsEntries.push({ num: archNum, title: 'Architecture Diagram & Flows', detail: analysis.architecture.pattern });
  const depNum = String(contentsEntries.length + 1).padStart(2, '0');
  contentsEntries.push({
    num: depNum,
    title: 'File Dependency Graphs',
    detail: `${connectedNodes.length} connected, ${standaloneNodes.length} standalone`,
  });

  ensureSpace(contentsEntries.length * 6.5 + 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('IN THIS REPORT', MARGIN_X, y);
  y += 4;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
  y += 5;
  for (const item of contentsEntries) {
    doc.setFont('courier', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(29, 78, 216);
    doc.text(item.num, MARGIN_X, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(item.title, MARGIN_X + 9, y);
    drawFitSingleLine(
      item.detail,
      PAGE_W - MARGIN_X,
      y,
      68,
      'helvetica',
      'normal',
      8,
      6.8,
      [100, 116, 139],
      'right'
    );
    y += 6.2;
  }

  // =========================================================================
  // SECTION 01 — OVERVIEW, ENTRY POINTS & CORE CAPABILITIES
  // =========================================================================
  doc.addPage();
  y = TOP_Y;

  addSectionHeading('Section 01', 'What this repository is about');
  writeParagraphs(analysis.whatItDoes, 9.6, 5.0);
  y += 2;

  if (analysis.entryPoints.length > 0) {
    addSectionHeading('Entry Points', 'Recommended starting files for reading the codebase.');
    for (const ep of analysis.entryPoints.slice(0, 8)) {
      const epPathText = `${ep.path}${ep.startHere ? '  [START HERE]' : ''}`;
      const pathLines = wrapText(epPathText, CONTENT_W - 6, 'courier', 'bold', 8.6);
      const purposeLines = wrapText(ep.purpose, CONTENT_W - 6, 'helvetica', 'normal', 8.8);
      const blockHeight = pathLines.length * 4.2 + purposeLines.length * 4.3 + 6;
      ensureSpace(blockHeight);

      doc.setFillColor(248, 250, 252);
      doc.rect(MARGIN_X, y - 3.2, 1.3, blockHeight - 2.6, 'F');
      drawLines(pathLines, MARGIN_X + 4, 4.2, 'courier', 'bold', 8.6, [29, 78, 216]);
      drawLines(purposeLines, MARGIN_X + 4, 4.3, 'helvetica', 'normal', 8.8, [71, 85, 105]);
      y += 2.6;
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.25);
      doc.line(MARGIN_X, y - 0.8, PAGE_W - MARGIN_X, y - 0.8);
      y += 2.2;
    }
    y += 2;
  }

  if (analysis.keyFeatures.length > 0) {
    addSectionHeading('Core Capabilities', 'Key modules and functional responsibilities.');
    analysis.keyFeatures.forEach((feat, idx) => {
      const featTitleLines = wrapText(`${String(idx + 1).padStart(2, '0')}. ${feat.title}`, CONTENT_W, 'times', 'bold', 11.2);
      const descLines = wrapText(feat.description, CONTENT_W - 7, 'helvetica', 'normal', 9.0);
      const filesText = feat.relevantFiles.length > 0 ? `Files: ${feat.relevantFiles.slice(0, 6).join(', ')}` : '';
      const fileLines = filesText ? wrapText(filesText, CONTENT_W - 7, 'courier', 'normal', 7.5) : [];

      ensureSpace(Math.min(28, featTitleLines.length * 5.0 + descLines.length * 4.4 + 4));
      drawLines(featTitleLines, MARGIN_X, 5.0, 'times', 'bold', 11.2, [15, 23, 42]);
      drawLines(descLines, MARGIN_X + 6, 4.4, 'helvetica', 'normal', 9.0, [71, 85, 105]);
      if (fileLines.length > 0) {
        y += 0.6;
        drawLines(fileLines, MARGIN_X + 6, 3.8, 'courier', 'normal', 7.5, [29, 78, 216]);
      }
      y += 3.2;
    });
  }

  // =========================================================================
  // SECTION 02 — TECHNOLOGY STACK & EXTERNAL PACKAGES
  // =========================================================================
  if (analysis.techStack.length > 0 || dependencyGraph.externalDependencies.length > 0) {
    addSectionHeading('Section 02', 'Technology Stack & Packages', `${analysis.techStack.length} identified component${analysis.techStack.length === 1 ? '' : 's'}`);
  }

  if (analysis.techStack.length > 0) {
    const colCat = 30;
    const colName = 34;
    const colEv = 36;
    const colRole = CONTENT_W - colCat - colName - colEv; // 74mm

    const drawTableHeader = () => {
      ensureSpace(10);
      doc.setFillColor(241, 245, 249);
      doc.rect(MARGIN_X, y - 3.6, CONTENT_W, 7.2, 'F');
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.line(MARGIN_X, y + 3.6, PAGE_W - MARGIN_X, y + 3.6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text('CATEGORY', MARGIN_X + 2.2, y + 1);
      doc.text('TECHNOLOGY', MARGIN_X + colCat + 2, y + 1);
      doc.text('ROLE', MARGIN_X + colCat + colName + 2, y + 1);
      doc.text('EVIDENCE', MARGIN_X + colCat + colName + colRole + 2, y + 1);
      y += 6.2;
    };

    drawTableHeader();
    analysis.techStack.forEach((item, idx) => {
      const catLines = wrapText(item.category, colCat - 4, 'helvetica', 'normal', 7.4);
      const nameLines = wrapText(item.name, colName - 4, 'helvetica', 'bold', 8.0);
      const roleLines = wrapText(item.role, colRole - 4, 'helvetica', 'normal', 7.8);
      const evLines = wrapText(item.evidence, colEv - 4, 'courier', 'normal', 6.8);

      const lineCount = Math.max(catLines.length, nameLines.length, roleLines.length, evLines.length, 1);
      const rowH = lineCount * 3.85 + 3.8;

      if (y + rowH > BOTTOM_Y) {
        doc.addPage();
        y = TOP_Y;
        drawTableHeader();
      }

      if (idx % 2 === 1) {
        doc.setFillColor(250, 251, 252);
        doc.rect(MARGIN_X, y - 2.3, CONTENT_W, rowH, 'F');
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(100, 116, 139);
      doc.text(catLines, MARGIN_X + 2.2, y + 1.1);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(15, 23, 42);
      doc.text(nameLines, MARGIN_X + colCat + 2, y + 1.1);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text(roleLines, MARGIN_X + colCat + colName + 2, y + 1.1);

      doc.setFont('courier', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(evLines, MARGIN_X + colCat + colName + colRole + 2, y + 1.1);

      y += rowH;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(MARGIN_X, y - 2.3, PAGE_W - MARGIN_X, y - 2.3);
    });
    y += 5;
  }

  if (dependencyGraph.externalDependencies.length > 0) {
    ensureSpace(16);
    doc.setFont('times', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Most imported external packages', MARGIN_X, y);
    y += 5.5;

    const topDeps = dependencyGraph.externalDependencies.slice(0, 12);
    const maxCount = topDeps[0]?.count || 1;
    const labelW = 54;
    const countW = 20;
    const barStart = MARGIN_X + labelW + 2;
    const barMaxW = CONTENT_W - labelW - countW - 4;

    for (const dep of topDeps) {
      ensureSpace(6.2);
      drawFitSingleLine(dep.name, MARGIN_X, y, labelW, 'courier', 'bold', 7.8, 6.5, [30, 41, 59]);
      doc.setFillColor(241, 245, 249);
      doc.rect(barStart, y - 2.5, barMaxW, 2.8, 'F');
      doc.setFillColor(29, 78, 216);
      doc.rect(barStart, y - 2.5, Math.max(2, (dep.count / maxCount) * barMaxW), 2.8, 'F');
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(100, 116, 139);
      doc.text(`${dep.count} file${dep.count === 1 ? '' : 's'}`, PAGE_W - MARGIN_X, y, { align: 'right' });
      y += 5.6;
    }
    y += 4;
  }

  // =========================================================================
  // SECTION 03 — ARCHITECTURAL STRENGTHS
  // =========================================================================
  if (analysis.strengths.length > 0) {
    addSectionHeading('Section 03', 'Architectural Strengths');
    for (const s of analysis.strengths) {
      const lines = wrapText(s, CONTENT_W - 6.5, 'helvetica', 'normal', 9.2);
      for (let li = 0; li < lines.length; li++) {
        ensureSpace(4.8);
        if (li === 0) {
          doc.setFillColor(15, 118, 110);
          doc.circle(MARGIN_X + 2.4, y - 1.15, 0.8, 'F');
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(51, 65, 85);
        doc.text(lines[li], MARGIN_X + 6, y);
        y += 4.6;
      }
      y += 1.5;
    }
  }

  // =========================================================================
  // ARCHITECTURE DIAGRAM & DATA FLOWS
  // =========================================================================
  options.onProgress?.('Rendering architecture diagram...');
  doc.addPage();
  y = TOP_Y;
  addSectionHeading(
    `Section ${archNum}`,
    `Architecture Diagram: ${analysis.architecture.pattern}`,
    analysis.architecture.overview
  );

  if (analysis.architecture.nodes.length > 0) {
    const archSvg = buildArchitectureSvg(analysis.architecture);
    const archPng = await svgToPngDataUrl(archSvg.svg, archSvg.w, archSvg.h, 2);
    const maxImgH = Math.max(60, BOTTOM_Y - y - 6);
    let drawW = CONTENT_W;
    let drawH = (archPng.heightPx / archPng.widthPx) * drawW;
    if (drawH > maxImgH) {
      drawH = maxImgH;
      drawW = (archPng.widthPx / archPng.heightPx) * drawH;
    }
    const offsetX = MARGIN_X + (CONTENT_W - drawW) / 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(offsetX - 1.2, y - 1.2, drawW + 2.4, drawH + 2.4);
    doc.addImage(archPng.dataUrl, 'PNG', offsetX, y, drawW, drawH);
    y += drawH + 9;
  }

  if (analysis.architecture.dataFlows.length > 0) {
    ensureSpace(18);
    doc.setFont('times', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Key execution & data flows', MARGIN_X, y);
    y += 5.5;

    analysis.architecture.dataFlows.forEach((flow, idx) => {
      const fTitleLines = wrapText(`Flow ${String(idx + 1).padStart(2, '0')}: ${flow.title}`, CONTENT_W, 'helvetica', 'bold', 9.5);
      const fSumLines = wrapText(flow.summary, CONTENT_W - 2, 'helvetica', 'normal', 8.6);
      ensureSpace(fTitleLines.length * 4.5 + fSumLines.length * 4.1 + 10);

      drawLines(fTitleLines, MARGIN_X, 4.5, 'helvetica', 'bold', 9.5, [15, 23, 42]);
      drawLines(fSumLines, MARGIN_X, 4.1, 'helvetica', 'normal', 8.6, [100, 116, 139]);
      y += 1.0;

      flow.steps.forEach((step, sIdx) => {
        const sLines = wrapText(`${sIdx + 1}. ${step}`, CONTENT_W - 6, 'helvetica', 'normal', 8.6);
        drawLines(sLines, MARGIN_X + 4, 4.1, 'helvetica', 'normal', 8.6, [51, 65, 85]);
        y += 0.6;
      });
      y += 3.2;
    });
  }

  // =========================================================================
  // FILE DEPENDENCY GRAPH OVERVIEW
  // =========================================================================
  options.onProgress?.('Rendering file dependency overview...');
  doc.addPage();
  y = TOP_Y;

  addSectionHeading(
    `Section ${depNum}`,
    'File Dependency Graph Overview',
    `${dependencyGraph.stats.totalNodes} parsed files | ${dependencyGraph.stats.totalEdges} internal import edges | ${connectedNodes.length} connected | ${standaloneNodes.length} standalone | ${dependencyGraph.stats.cycleCount} circular group${dependencyGraph.stats.cycleCount === 1 ? '' : 's'}`
  );

  if (connectedNodes.length > 0) {
    const depSvg = buildDependencyOverviewSvg(dependencyGraph.nodes, dependencyGraph.edges);
    if (depSvg.svg) {
      const depPng = await svgToPngDataUrl(depSvg.svg, depSvg.w, depSvg.h, 2);
      const maxImgH = Math.min(185, Math.max(60, BOTTOM_Y - y - 16));
      let drawW = CONTENT_W;
      let drawH = (depPng.heightPx / depPng.widthPx) * drawW;
      if (drawH > maxImgH) {
        drawH = maxImgH;
        drawW = (depPng.widthPx / depPng.heightPx) * drawH;
      }
      const offsetX = MARGIN_X + (CONTENT_W - drawW) / 2;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.rect(offsetX - 1.2, y - 1.2, drawW + 2.4, drawH + 2.4);
      doc.addImage(depPng.dataUrl, 'PNG', offsetX, y, drawW, drawH);
      y += drawH + 5.5;

      if (depSvg.totalConnected > depSvg.shownNodes) {
        const noteLines = wrapText(
          `Overview displays the top ${depSvg.shownNodes} most-connected files out of ${depSvg.totalConnected}. Individual graphs for all ${depSvg.totalConnected} connected files follow below.`,
          CONTENT_W,
          'helvetica',
          'italic',
          8.0
        );
        drawLines(noteLines, MARGIN_X, 3.9, 'helvetica', 'italic', 8.0, [100, 116, 139]);
        y += 3;
      }
    }
  } else {
    writeParagraphs(
      'No internal import connections were resolved between the parsed files in this repository. Files may rely primarily on external packages, runtime conventions, or dynamic imports.',
      9.2,
      4.8
    );
  }

  if (dependencyGraph.cycles.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(185, 28, 28);
    doc.text(`Circular Dependencies (${dependencyGraph.cycles.length})`, MARGIN_X, y);
    y += 4.8;
    for (const cycle of dependencyGraph.cycles) {
      const cText = `${cycle.join(' -> ')} -> ${cycle[0]}`;
      const lines = wrapText(cText, CONTENT_W - 6, 'courier', 'normal', 7.3);
      drawLines(lines, MARGIN_X + 3, 3.9, 'courier', 'normal', 7.3, [127, 29, 29]);
      y += 1.6;
    }
  }

  // =========================================================================
  // INDIVIDUAL FILE DEPENDENCY EGO-GRAPHS
  // =========================================================================
  if (connectedNodes.length > 0) {
    doc.addPage();
    y = TOP_Y;
    addSectionHeading(
      'Appendix A',
      'Individual File Dependency Graphs',
      `Direct upstream dependents (teal, left) and downstream imports (blue, right) for all ${connectedNodes.length} connected file${connectedNodes.length === 1 ? '' : 's'}.`
    );

    const incomingMap = new Map<string, DependencyEdge[]>();
    const outgoingMap = new Map<string, DependencyEdge[]>();
    for (const e of dependencyGraph.edges) {
      if (!incomingMap.has(e.target)) incomingMap.set(e.target, []);
      incomingMap.get(e.target)!.push(e);
      if (!outgoingMap.has(e.source)) outgoingMap.set(e.source, []);
      outgoingMap.get(e.source)!.push(e);
    }

    for (let i = 0; i < connectedNodes.length; i++) {
      const node = connectedNodes[i];
      if (i % 4 === 0 || i === connectedNodes.length - 1) {
        options.onProgress?.(`Rendering file graphs (${i + 1}/${connectedNodes.length})...`);
      }

      const incoming = (incomingMap.get(node.id) ?? []).sort((a, b) => a.source.localeCompare(b.source));
      const outgoing = (outgoingMap.get(node.id) ?? []).sort((a, b) => a.target.localeCompare(b.target));
      const ego = buildFileEgoGraphSvg(node, incoming, outgoing);
      const egoPng = await svgToPngDataUrl(ego.svg, ego.w, ego.h, 1.8);

      const maxCardH = BOTTOM_Y - TOP_Y - 10;
      let drawW = CONTENT_W;
      let drawH = (egoPng.heightPx / egoPng.widthPx) * drawW;
      if (drawH > maxCardH) {
        drawH = maxCardH;
        drawW = (egoPng.widthPx / egoPng.heightPx) * drawH;
      }

      const overflowLines: string[] = [];
      if (incoming.length > 10) {
        overflowLines.push(...wrapText(`Additional dependents: ${incoming.slice(10).map((e) => e.source).join(', ')}`, CONTENT_W - 4, 'courier', 'normal', 6.5));
      }
      if (outgoing.length > 10) {
        overflowLines.push(...wrapText(`Additional imports: ${outgoing.slice(10).map((e) => e.target).join(', ')}`, CONTENT_W - 4, 'courier', 'normal', 6.5));
      }

      const previewOverflowH = overflowLines.length > 0 ? Math.min(overflowLines.length, 4) * 3.3 + 2.5 : 0;
      ensureSpace(drawH + previewOverflowH + 3);
      const offsetX = MARGIN_X + (CONTENT_W - drawW) / 2;
      doc.addImage(egoPng.dataUrl, 'PNG', offsetX, y, drawW, drawH);
      y += drawH + 2.5;

      if (overflowLines.length > 0) {
        drawLines(overflowLines, MARGIN_X + 2, 3.3, 'courier', 'normal', 6.5, [100, 116, 139]);
        y += 1.5;
      }

      y += 4;
    }
  }

  // =========================================================================
  // STANDALONE FILES REFERENCE TABLE
  // =========================================================================
  if (standaloneNodes.length > 0) {
    ensureSpace(26);
    addSectionHeading(
      'Appendix B',
      'Standalone Parsed Files',
      `${standaloneNodes.length} file${standaloneNodes.length === 1 ? '' : 's'} with no resolved internal import edges in either direction.`
    );

    const colGap = 6;
    const colWHalf = (CONTENT_W - colGap) / 2; // 84mm each
    const sizeReserve = 16; // 16mm reserved for right-aligned file size
    const pathMaxW = colWHalf - sizeReserve - 2;

    for (let i = 0; i < standaloneNodes.length; i += 2) {
      ensureSpace(5.4);
      if ((i / 2) % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(MARGIN_X, y - 3.3, CONTENT_W, 4.9, 'F');
      }
      const left = standaloneNodes[i];
      const right = standaloneNodes[i + 1];

      drawFitSingleLine(left.id, MARGIN_X + 1.2, y, pathMaxW, 'courier', 'normal', 7.0, 5.8, [51, 65, 85]);
      drawFitSingleLine(formatBytes(left.sizeBytes), MARGIN_X + colWHalf - 1, y, sizeReserve, 'courier', 'normal', 6.6, 5.8, [148, 163, 184], 'right');

      if (right) {
        const rx = MARGIN_X + colWHalf + colGap;
        drawFitSingleLine(right.id, rx + 1.2, y, pathMaxW, 'courier', 'normal', 7.0, 5.8, [51, 65, 85]);
        drawFitSingleLine(formatBytes(right.sizeBytes), PAGE_W - MARGIN_X - 1, y, sizeReserve, 'courier', 'normal', 6.6, 5.8, [148, 163, 184], 'right');
      }
      y += 4.9;
    }
  }

  // =========================================================================
  // STAMP CLASSIC RUNNING HEADERS & FOOTERS ON ALL PAGES
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    if (p > 1) {
      drawFitSingleLine(metadata.fullName, MARGIN_X, 11.5, CONTENT_W - 38, 'times', 'italic', 8.4, 7.2, [100, 116, 139]);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(148, 163, 184);
      doc.text('REPOLENS REPORT', PAGE_W - MARGIN_X, 11.5, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(MARGIN_X, 14, PAGE_W - MARGIN_X, 14);
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, PAGE_H - 13.5, PAGE_W - MARGIN_X, PAGE_H - 13.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(148, 163, 184);
    doc.text('Generated by RepoLens', MARGIN_X, PAGE_H - 9);
    doc.text(`Page ${p} of ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 9, { align: 'right' });
  }

  options.onProgress?.('Saving PDF...');
  doc.save(`${sanitizeFileSlug(metadata.fullName)}-report.pdf`);
}
