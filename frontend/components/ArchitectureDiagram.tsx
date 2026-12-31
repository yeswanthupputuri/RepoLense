import { useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type WheelEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  Maximize2,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ArchitectureNode, ArchitectureSpec } from '../../shared/types/repo';
import { downloadSvgAsPng, downloadSvgElement, generateMermaidFromArchitecture } from '../utils/format';

import { TechIcon } from './TechIcon';

interface ArchitectureDiagramProps {
  repoName: string;
  spec: ArchitectureSpec;
  isDark: boolean;
  onInspectFile: (filePath: string) => void;
}

const NODE_W = 224;
const NODE_H = 88;
const NODE_GAP_X = 96;
const LAYER_GAP_Y = 98;
const LAYER_PAD_TOP = 48;
const LAYER_PAD_BOTTOM = 26;
const LAYER_PAD_X = 44;
const CANVAS_PAD = 44;

const KIND_ACCENT: Record<ArchitectureNode['kind'], { border: string; label: string }> = {
  client: { border: '#1D4ED8', label: 'Client' },
  api: { border: '#0F766E', label: 'API' },
  service: { border: '#4338CA', label: 'Service' },
  core: { border: '#0284C7', label: 'Core' },
  data: { border: '#15803D', label: 'Data' },
  infra: { border: '#B45309', label: 'Infra' },
  external: { border: '#64748B', label: 'External' },
};

interface PositionedNode {
  node: ArchitectureNode;
  x: number;
  y: number;
  cx: number;
  cy: number;
}

interface PositionedLayer {
  id: string;
  label: string;
  description: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ComputedEdge {
  edge: ArchitectureSpec['edges'][number];
  d: string;
  labelText: string;
  labelW: number;
  labelH: number;
  lx: number;
  ly: number;
}

function rectsOverlap(a: RectBox, b: RectBox, pad = 0): boolean {
  return (
    a.x - pad < b.x + b.w &&
    a.x + a.w + pad > b.x &&
    a.y - pad < b.y + b.h &&
    a.y + a.h + pad > b.y
  );
}

function overlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

function cubicPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
    y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
  };
}

function truncateEdgeLabel(label: string, maxLen = 22): string {
  const clean = label.replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trimEnd()}…` : clean;
}

function measureLabelWidth(text: string): number {
  return Math.max(46, Math.min(168, Math.round(text.length * 5.7 + 16)));
}

function wrapTechLines(tech: string[], maxCharsPerLine = 30): string[] {
  const cleaned = tech.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  let used = 0;

  for (const item of cleaned) {
    const candidate = current ? `${current} · ${item}` : item;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      used++;
    } else if (lines.length === 0) {
      if (current) lines.push(current);
      current = item.length > maxCharsPerLine ? `${item.slice(0, maxCharsPerLine - 1).trimEnd()}…` : item;
      used++;
    } else {
      break;
    }
  }
  if (current && lines.length < 2) {
    lines.push(current);
  }
  const extra = Math.max(0, cleaned.length - used);
  if (extra > 0 && lines.length > 0) {
    const suffix = ` +${extra}`;
    const last = lines[lines.length - 1];
    lines[lines.length - 1] =
      last.length + suffix.length <= maxCharsPerLine
        ? `${last}${suffix}`
        : `${last.slice(0, Math.max(8, maxCharsPerLine - suffix.length - 1)).trimEnd()}…${suffix}`;
  }
  return lines;
}

export function ArchitectureDiagram({
  repoName,
  spec,
  isDark,
  onInspectFile,
}: ArchitectureDiagramProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'mermaid'>('diagram');
  const [selectedId, setSelectedId] = useState<string | null>(spec.nodes[0]?.id ?? null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showAllLabels, setShowAllLabels] = useState(true);
  const [copiedMermaid, setCopiedMermaid] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);

  const mermaidCode = useMemo(() => generateMermaidFromArchitecture(spec), [spec]);

  const layout = useMemo(() => {
    const sortedLayers = [...spec.layers].sort((a, b) => a.order - b.order);
    const maxCols = Math.max(
      1,
      ...sortedLayers.map((l) => spec.nodes.filter((n) => n.layerId === l.id).length)
    );
    const innerWidth = maxCols * NODE_W + (maxCols - 1) * NODE_GAP_X;
    const layerWidth = Math.max(760, innerWidth + LAYER_PAD_X * 2);

    const layers: PositionedLayer[] = [];
    const nodeMap = new Map<string, PositionedNode>();
    let cursorY = CANVAS_PAD;

    for (const layer of sortedLayers) {
      const layerNodes = spec.nodes.filter((n) => n.layerId === layer.id);
      if (layerNodes.length === 0) continue;

      const rowWidth = layerNodes.length * NODE_W + (layerNodes.length - 1) * NODE_GAP_X;
      const startX = CANVAS_PAD + (layerWidth - rowWidth) / 2;
      const layerHeight = LAYER_PAD_TOP + NODE_H + LAYER_PAD_BOTTOM;

      layers.push({
        id: layer.id,
        label: layer.label,
        description: layer.description,
        x: CANVAS_PAD,
        y: cursorY,
        w: layerWidth,
        h: layerHeight,
      });

      layerNodes.forEach((node, idx) => {
        const nx = startX + idx * (NODE_W + NODE_GAP_X);
        const ny = cursorY + LAYER_PAD_TOP;
        nodeMap.set(node.id, {
          node,
          x: nx,
          y: ny,
          cx: nx + NODE_W / 2,
          cy: ny + NODE_H / 2,
        });
      });

      cursorY += layerHeight + LAYER_GAP_Y;
    }

    const totalWidth = layerWidth + CANVAS_PAD * 2;
    const totalHeight = Math.max(420, cursorY - LAYER_GAP_Y + CANVAS_PAD);

    // Precompute edge paths and collision-free label placements
    const nodeBoxes: RectBox[] = Array.from(nodeMap.values()).map((n) => ({
      x: n.x,
      y: n.y,
      w: NODE_W,
      h: NODE_H,
    }));
    const placedLabels: RectBox[] = [];
    const computedEdges: ComputedEdge[] = [];
    const LABEL_H = 19;

    spec.edges.forEach((edge, idx) => {
      const src = nodeMap.get(edge.source);
      const tgt = nodeMap.get(edge.target);
      if (!src || !tgt) return;

      const sameLayer = Math.abs(src.cy - tgt.cy) < 10;
      const labelText = edge.label ? truncateEdgeLabel(edge.label, 22) : '';
      const labelW = labelText ? measureLabelWidth(labelText) : 0;

      let d = '';
      const candidates: Array<{ x: number; y: number }> = [];

      if (sameLayer) {
        const goingRight = tgt.cx > src.cx;
        const x1 = goingRight ? src.x + NODE_W : src.x;
        const y1 = src.cy;
        const x2 = goingRight ? tgt.x : tgt.x + NODE_W;
        const y2 = tgt.cy;
        const dist = Math.abs(x2 - x1);

        if (dist < NODE_GAP_X + 24) {
          d = `M ${x1} ${y1} L ${x2} ${y2}`;
          const midX = (x1 + x2) / 2;
          if (labelW <= dist - 10) {
            candidates.push({ x: midX, y: y1 - 15 });
            candidates.push({ x: midX, y: y1 + 15 });
          }
          // Safe fallback above or below the row if label is wider than horizontal gap
          candidates.push({ x: midX, y: src.y - 16 });
          candidates.push({ x: midX, y: src.y + NODE_H + 16 });
          candidates.push({ x: midX, y: src.y - 38 });
        } else {
          const arcY = src.y - 30;
          const p0 = { x: src.cx, y: src.y };
          const p1 = { x: src.cx, y: arcY };
          const p2 = { x: tgt.cx, y: arcY };
          const p3 = { x: tgt.cx, y: tgt.y };
          d = `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;
          for (const t of [0.5, 0.36, 0.64]) {
            const pt = cubicPoint(p0, p1, p2, p3, t);
            candidates.push({ x: pt.x, y: pt.y - 12 });
            candidates.push({ x: pt.x, y: pt.y + 16 });
          }
        }
      } else {
        const downward = tgt.cy > src.cy;
        const p0 = { x: src.cx, y: downward ? src.y + NODE_H : src.y };
        const p3 = { x: tgt.cx, y: downward ? tgt.y : tgt.y + NODE_H };
        const dy = Math.abs(p3.y - p0.y);
        const cp = Math.max(42, dy * 0.45);
        const p1 = { x: p0.x, y: downward ? p0.y + cp : p0.y - cp };
        const p2 = { x: p3.x, y: downward ? p3.y - cp : p3.y + cp };
        d = `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;

        // Stagger initial preference across adjacent edges so parallel vertical links naturally fan out
        const tOrder =
          idx % 3 === 0
            ? [0.5, 0.33, 0.67, 0.24, 0.76]
            : idx % 3 === 1
              ? [0.33, 0.67, 0.5, 0.24, 0.76]
              : [0.67, 0.33, 0.5, 0.76, 0.24];

        for (const t of tOrder) {
          const pt = cubicPoint(p0, p1, p2, p3, t);
          candidates.push({ x: pt.x, y: pt.y });
        }
        const mid = cubicPoint(p0, p1, p2, p3, 0.5);
        for (const oy of [-24, 24, -46, 46]) {
          candidates.push({ x: mid.x, y: mid.y + oy });
        }
        for (const ox of [-48, 48]) {
          candidates.push({ x: mid.x + ox, y: mid.y });
        }
      }

      let bestX = candidates[0]?.x ?? (src.cx + tgt.cx) / 2;
      let bestY = candidates[0]?.y ?? (src.cy + tgt.cy) / 2;

      if (labelText && candidates.length > 0) {
        let bestPenalty = Infinity;
        for (const cand of candidates) {
          const clampedX = Math.max(
            CANVAS_PAD + labelW / 2 + 4,
            Math.min(totalWidth - CANVAS_PAD - labelW / 2 - 4, cand.x)
          );
          const clampedY = Math.max(
            CANVAS_PAD - 8,
            Math.min(totalHeight - CANVAS_PAD + 8, cand.y)
          );
          const box: RectBox = {
            x: clampedX - labelW / 2,
            y: clampedY - LABEL_H / 2,
            w: labelW,
            h: LABEL_H,
          };

          const hitsNode = nodeBoxes.some((nb) => rectsOverlap(box, nb, 4));
          const hitsLabel = placedLabels.some((lb) => rectsOverlap(box, lb, 6));
          if (!hitsNode && !hitsLabel) {
            bestX = clampedX;
            bestY = clampedY;
            bestPenalty = 0;
            break;
          }

          let penalty = 0;
          for (const nb of nodeBoxes) {
            if (rectsOverlap(box, nb, 4)) penalty += 5000 + overlapArea(box, nb);
          }
          for (const lb of placedLabels) {
            if (rectsOverlap(box, lb, 6)) penalty += 2000 + overlapArea(box, lb);
          }
          if (penalty < bestPenalty) {
            bestPenalty = penalty;
            bestX = clampedX;
            bestY = clampedY;
          }
        }

        placedLabels.push({
          x: bestX - labelW / 2,
          y: bestY - LABEL_H / 2,
          w: labelW,
          h: LABEL_H,
        });
      }

      computedEdges.push({
        edge,
        d,
        labelText,
        labelW,
        labelH: LABEL_H,
        lx: bestX,
        ly: bestY,
      });
    });

    return {
      layers,
      nodeMap,
      nodes: Array.from(nodeMap.values()),
      computedEdges,
      totalWidth,
      totalHeight,
    };
  }, [spec]);

  // Highlight flow ONLY while pointing/hovering on a node; keep entire diagram bright at rest
  const activeFocusId = hoveredId;
  const selectedNode = selectedId ? layout.nodeMap.get(selectedId)?.node ?? null : null;

  const searchLower = search.trim().toLowerCase();
  const matchingIds = useMemo(() => {
    if (!searchLower) return null;
    const set = new Set<string>();
    for (const n of spec.nodes) {
      if (
        n.label.toLowerCase().includes(searchLower) ||
        n.description.toLowerCase().includes(searchLower) ||
        n.tech.some((t) => t.toLowerCase().includes(searchLower)) ||
        n.keyFiles.some((f) => f.toLowerCase().includes(searchLower))
      ) {
        set.add(n.id);
      }
    }
    return set;
  }, [spec.nodes, searchLower]);

  const incomingEdges = useMemo(
    () => (selectedId ? spec.edges.filter((e) => e.target === selectedId) : []),
    [selectedId, spec.edges]
  );
  const outgoingEdges = useMemo(
    () => (selectedId ? spec.edges.filter((e) => e.source === selectedId) : []),
    [selectedId, spec.edges]
  );

  const handleMouseDown = (e: ReactMouseEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest?.('[data-arch-node="true"]')) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: pan.x, originY: pan.y };
  };

  const handleMouseMove = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    setPan({
      x: dragRef.current.originX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.originY + (e.clientY - dragRef.current.startY),
    });
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: WheelEvent<SVGSVGElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      setZoom((z) => Math.max(0.45, Math.min(2.2, Number((z * delta).toFixed(2)))));
    }
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const copyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(mermaidCode);
      setCopiedMermaid(true);
      setTimeout(() => setCopiedMermaid(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="flex flex-col h-full animate-fade-in">
      {/* Architecture Header & Toolbar */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50 truncate">
              {spec.pattern}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
              {spec.layers.length} layers · {spec.nodes.length} modules · {spec.edges.length} links
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 max-w-3xl truncate sm:whitespace-normal">
            {spec.overview}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Diagram vs Mermaid Toggle */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'diagram'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Diagram
            </button>
            <button
              type="button"
              onClick={() => setViewMode('mermaid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'mermaid'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Mermaid</span>
            </button>
          </div>

          {viewMode === 'diagram' && (
            <>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter modules..."
                  className="h-8 w-44 pl-8 pr-7 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear filter"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAllLabels((v) => !v)}
                className={`h-8 px-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showAllLabels
                    ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                }`}
              >
                Edge labels
              </button>

              <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
                  aria-label="Zoom out"
                  className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums border-x border-slate-200 dark:border-slate-700">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                  aria-label="Zoom in"
                  className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetView}
                  aria-label="Reset view"
                  className="p-1.5 border-l border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  downloadSvgElement(
                    svgRef.current,
                    `${repoName.replace('/', '-')}-architecture.svg`,
                    {
                      viewBox: { x: 0, y: 0, w: layout.totalWidth, h: layout.totalHeight },
                      resetRootTransform: true,
                      resetDimming: true,
                      defaultEdgeOpacity: 0.9,
                      isDark,
                    }
                  )
                }
                title="Download complete architecture diagram as SVG"
                className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>SVG</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadSvgAsPng(
                    svgRef.current,
                    `${repoName.replace('/', '-')}-architecture.png`,
                    {
                      viewBox: { x: 0, y: 0, w: layout.totalWidth, h: layout.totalHeight },
                      resetRootTransform: true,
                      resetDimming: true,
                      defaultEdgeOpacity: 0.9,
                      isDark,
                    }
                  )
                }
                title="Download complete architecture diagram as PNG image"
                className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PNG</span>
              </button>
            </>
          )}
        </div>
      </div>

      {viewMode === 'mermaid' ? (
        <div className="max-w-4xl mx-auto w-full p-6 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Drop this Mermaid definition straight into GitHub READMEs, Notion, or architecture docs.
            </p>
            <button
              type="button"
              onClick={copyMermaid}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white transition-colors cursor-pointer"
            >
              {copiedMermaid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedMermaid ? 'Copied' : 'Copy Mermaid'}</span>
            </button>
          </div>
          <pre className="p-5 rounded-lg bg-slate-950 text-slate-100 border border-slate-800 font-mono text-xs leading-relaxed overflow-x-auto">
            <code>{mermaidCode}</code>
          </pre>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 flex-1 min-h-[580px]">
          {/* Diagram Canvas */}
          <div className="xl:col-span-9 relative graph-canvas-bg overflow-hidden min-h-[520px] border-b xl:border-b-0 xl:border-r border-slate-200 dark:border-slate-800">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${layout.totalWidth} ${layout.totalHeight}`}
              className="w-full h-full min-h-[520px] cursor-grab active:cursor-grabbing select-none"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onWheel={handleWheel}
              role="img"
              aria-label={`Architecture diagram for ${repoName}`}
            >
              <defs>
                <marker id="arch-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                  <polygon points="0 0, 8 3, 0 6" fill={isDark ? '#94A3B8' : '#64748B'} />
                </marker>
                <marker id="arch-arrow-active" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
                  <polygon points="0 0, 9 3.5, 0 7" fill={isDark ? '#60A5FA' : '#1D4ED8'} />
                </marker>
              </defs>

              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Horizontal Layer Swimlanes */}
                {layout.layers.map((layer) => (
                  <g key={layer.id}>
                    <rect
                      x={layer.x}
                      y={layer.y}
                      width={layer.w}
                      height={layer.h}
                      rx="12"
                      fill={isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.72)'}
                      stroke={isDark ? '#1E293B' : '#E2E8F0'}
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={layer.x + 18}
                      y={layer.y + 24}
                      fontSize="12"
                      fontWeight="600"
                      fill={isDark ? '#CBD5E1' : '#334155'}
                    >
                      {layer.label}
                    </text>
                    <text
                      x={layer.x + layer.w - 18}
                      y={layer.y + 24}
                      textAnchor="end"
                      fontSize="10.5"
                      fill={isDark ? '#64748B' : '#94A3B8'}
                    >
                      {layer.description.length > 68 ? `${layer.description.slice(0, 65)}…` : layer.description}
                    </text>
                  </g>
                ))}

                {/* Layer 2: Edge Paths (behind nodes) */}
                {layout.computedEdges.map(({ edge, d }) => {
                  const isConnected =
                    activeFocusId === edge.source || activeFocusId === edge.target;
                  const dimmed =
                    (activeFocusId !== null && !isConnected) ||
                    (matchingIds !== null && !matchingIds.has(edge.source) && !matchingIds.has(edge.target));

                  return (
                    <path
                      key={edge.id}
                      d={d}
                      fill="none"
                      stroke={isConnected ? (isDark ? '#60A5FA' : '#1D4ED8') : isDark ? '#64748B' : '#64748B'}
                      strokeWidth={isConnected ? 2.2 : 1.45}
                      markerEnd={isConnected ? 'url(#arch-arrow-active)' : 'url(#arch-arrow)'}
                      style={{
                        opacity: dimmed ? 0.14 : isConnected ? 1 : 0.85,
                        transition: 'opacity 160ms ease',
                      }}
                    />
                  );
                })}

                {/* Layer 3: Architecture Nodes */}
                {layout.nodes.map(({ node, x, y }) => {
                  const isSelected = selectedId === node.id;
                  const isHovered = hoveredId === node.id;
                  const isNeighbor =
                    activeFocusId !== null &&
                    spec.edges.some(
                      (e) =>
                        (e.source === activeFocusId && e.target === node.id) ||
                        (e.target === activeFocusId && e.source === node.id)
                    );
                  const matchesSearch = matchingIds === null || matchingIds.has(node.id);
                  const dimmed =
                    !matchesSearch ||
                    (activeFocusId !== null && node.id !== activeFocusId && !isNeighbor);
                  const accent = KIND_ACCENT[node.kind]?.border ?? '#334155';
                  const techLines = wrapTechLines(node.tech, 31);

                  return (
                    <g
                      key={node.id}
                      data-arch-node="true"
                      transform={`translate(${x}, ${y})`}
                      onClick={() => setSelectedId(node.id)}
                      onMouseEnter={() => setHoveredId(node.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      className="cursor-pointer"
                      style={{
                        opacity: dimmed ? 0.28 : 1,
                        transition: 'opacity 160ms ease',
                      }}
                    >
                      <title>{`${node.label}${node.tech.length ? ` — ${node.tech.join(', ')}` : ''}`}</title>
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx="9"
                        fill={isDark ? '#111827' : '#FFFFFF'}
                        stroke={isSelected || isHovered ? accent : isDark ? '#334155' : '#CBD5E1'}
                        strokeWidth={isSelected ? 2.2 : isHovered ? 1.8 : 1}
                      />
                      <rect
                        x="13"
                        y="11"
                        width="8"
                        height="8"
                        rx="2"
                        fill={accent}
                      />
                      <text
                        x="27"
                        y="19"
                        fontSize="10"
                        className="font-mono"
                        fill={isDark ? '#94A3B8' : '#64748B'}
                      >
                        {KIND_ACCENT[node.kind]?.label ?? node.kind}
                      </text>
                      <text
                        x="13"
                        y="39"
                        fontSize="12.5"
                        fontWeight="600"
                        fill={isDark ? '#F8FAFC' : '#0F172A'}
                      >
                        {node.label.length > 26 ? `${node.label.slice(0, 24)}…` : node.label}
                      </text>
                      {techLines.length > 0 ? (
                        techLines.map((line, lIdx) => (
                          <text
                            key={lIdx}
                            x="13"
                            y={58 + lIdx * 14}
                            fontSize="9.5"
                            className="font-mono"
                            fill={isDark ? '#94A3B8' : '#64748B'}
                          >
                            {line}
                          </text>
                        ))
                      ) : (
                        <text
                          x="13"
                          y="58"
                          fontSize="9.5"
                          className="font-mono"
                          fill={isDark ? '#64748B' : '#64748B'}
                        >
                          {`${node.keyFiles.length} key files`}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Layer 4: Edge Labels (always painted on top, collision-resolved) */}
                {layout.computedEdges.map(({ edge, labelText, labelW, labelH, lx, ly }) => {
                  if (!labelText) return null;
                  const isConnected =
                    activeFocusId === edge.source || activeFocusId === edge.target;
                  const dimmed =
                    (activeFocusId !== null && !isConnected) ||
                    (matchingIds !== null && !matchingIds.has(edge.source) && !matchingIds.has(edge.target));
                  const showLabel = isConnected || (showAllLabels && !dimmed);
                  if (!showLabel) return null;

                  return (
                    <g
                      key={`lbl-${edge.id}`}
                      transform={`translate(${lx}, ${ly})`}
                      style={{
                        pointerEvents: 'none',
                        opacity: isConnected ? 1 : 0.96,
                        transition: 'opacity 160ms ease',
                      }}
                    >
                      <title>{edge.label}</title>
                      <rect
                        x={-labelW / 2}
                        y={-labelH / 2}
                        width={labelW}
                        height={labelH}
                        rx="4"
                        fill={isDark ? '#0B1120' : '#FFFFFF'}
                        stroke={isConnected ? (isDark ? '#3B82F6' : '#93C5FD') : isDark ? '#334155' : '#CBD5E1'}
                        strokeWidth={isConnected ? 1.2 : 0.9}
                      />
                      <text
                        textAnchor="middle"
                        y="3.3"
                        fontSize="9.5"
                        className="font-mono"
                        fill={isConnected ? (isDark ? '#93C5FD' : '#1D4ED8') : isDark ? '#CBD5E1' : '#334155'}
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>

            <div className="pointer-events-none absolute bottom-3 left-4 text-[11px] text-slate-500 dark:text-slate-400">
              Hover any node to highlight its flow · Click to inspect details · Drag to pan · Ctrl/Cmd + scroll to zoom
            </div>
          </div>

          {/* Right Module Inspector */}
          <aside className="xl:col-span-3 bg-white dark:bg-[#0E1525] p-5 overflow-y-auto max-h-[680px] space-y-6">
            {selectedNode ? (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {KIND_ACCENT[selectedNode.kind]?.label ?? selectedNode.kind} module
                  </div>
                  <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-50">
                    {selectedNode.label}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedNode.description}
                  </p>
                </div>

                {selectedNode.tech.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Technologies ({selectedNode.tech.length})
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {selectedNode.tech.map((techName) => (
                        <div
                          key={techName}
                          className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800"
                        >
                          <TechIcon name={techName} size="sm" isDark={isDark} />
                          <span className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                            {techName}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedNode.keyFiles.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Key files</div>
                    <div className="space-y-1">
                      {selectedNode.keyFiles.map((fp) => (
                        <button
                          key={fp}
                          type="button"
                          onClick={() => onInspectFile(fp)}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <FileCode2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                          <code className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                            {fp}
                          </code>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {(incomingEdges.length > 0 || outgoingEdges.length > 0) && (
                  <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                    {incomingEdges.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Incoming ({incomingEdges.length})
                        </div>
                        {incomingEdges.map((e) => {
                          const src = layout.nodeMap.get(e.source)?.node;
                          return (
                            <button
                              key={e.id}
                              type="button"
                              onClick={() => setSelectedId(e.source)}
                              className="w-full text-left text-xs px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {src?.label ?? e.source}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{e.label}</div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {outgoingEdges.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Outgoing ({outgoingEdges.length})
                        </div>
                        {outgoingEdges.map((e) => {
                          const tgt = layout.nodeMap.get(e.target)?.node;
                          return (
                            <button
                              key={e.id}
                              type="button"
                              onClick={() => setSelectedId(e.target)}
                              className="w-full text-left text-xs px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {tgt?.label ?? e.target}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{e.label}</div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="text-sm text-slate-500 dark:text-slate-400 py-8">
                Select any module on the diagram to inspect its responsibilities, key files, and connections.
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Key Data & Execution Flows */}
      {spec.dataFlows.length > 0 && (
        <section className="max-w-7xl mx-auto w-full px-6 py-8 space-y-5">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Key execution &amp; data flows
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Step-by-step walkthroughs of how core operations move through the layers above.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {spec.dataFlows.map((flow, idx) => (
              <div
                key={flow.title}
                className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div>
                  <span className="font-mono text-xs text-blue-700 dark:text-blue-400">
                    Flow {String(idx + 1).padStart(2, '0')}
                  </span>
                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {flow.title}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{flow.summary}</p>
                </div>
                <ol className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {flow.steps.map((step, sIdx) => (
                    <li key={sIdx} className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums mt-0.5 shrink-0">
                        {sIdx + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
