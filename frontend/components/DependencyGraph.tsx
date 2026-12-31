import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  FileCode2,
  Focus,
  FolderGit2,
  Layers,
  Maximize2,
  RefreshCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DependencyGraphData, EdgeKind, FileRole } from '../../shared/types/repo';
import { downloadSvgAsPng, downloadSvgElement, formatBytes, ROLE_META } from '../utils/format';

interface DependencyGraphProps {
  repoName: string;
  graph: DependencyGraphData;
  isDark: boolean;
  onInspectFile: (filePath: string) => void;
}

type LayoutMode = 'layered' | 'force' | 'radial';
type GroupMode = 'files' | 'folders';
type TraceDepth = 1 | 2 | 99;

interface RenderNode {
  id: string;
  label: string;
  sublabel: string;
  directory: string;
  role: FileRole;
  degreeIn: number;
  degreeOut: number;
  inCycle: boolean;
  sizeBytes: number;
  lineCount: number;
  fileCount: number;
  w: number;
  h: number;
}

interface RenderEdge {
  id: string;
  source: string;
  target: string;
  weight: number;
  kind?: EdgeKind;
  specifier?: string;
  inCycle: boolean;
}

interface Vec2 {
  x: number;
  y: number;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
}

interface FolderHull {
  dir: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  count: number;
  color: string;
}

const FILE_CARD_W = 168;
const FILE_CARD_H = 48;
const FOLDER_CARD_W = 186;
const FOLDER_CARD_H = 54;

const HULL_PALETTE = [
  '#3B82F6', // blue
  '#0D9488', // teal
  '#6366F1', // indigo
  '#D97706', // amber
  '#0284C7', // sky
  '#16A34A', // green
  '#DB2777', // pink
  '#64748B', // slate
];

const KIND_LABELS: Record<EdgeKind, string> = {
  import: 'import',
  reexport: 're-export',
  dynamic: 'dynamic',
  require: 'require',
  style: 'style',
};

function computeFolderColor(dir: string, dirs: string[]): string {
  const idx = dirs.indexOf(dir);
  return HULL_PALETTE[(idx >= 0 ? idx : 0) % HULL_PALETTE.length];
}

function truncateMiddle(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const keepStart = Math.ceil((maxLen - 1) * 0.55);
  const keepEnd = Math.floor((maxLen - 1) * 0.4);
  return `${text.slice(0, keepStart)}…${text.slice(text.length - keepEnd)}`;
}

function truncateStart(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `…${text.slice(text.length - maxLen + 1)}`;
}

/**
 * Sugiyama-inspired left-to-right layered layout with barycenter crossing minimization
 * and dynamic spacing so card nodes never collide.
 */
function computeLayeredLayout(nodes: RenderNode[], edges: RenderEdge[]): { positions: Record<string, Vec2>; colHeaders: Array<{ x: number; y: number; label: string; count: number }> } {
  if (nodes.length === 0) return { positions: {}, colHeaders: [] };

  const inDeg = new Map<string, number>();
  const outAdj = new Map<string, string[]>();
  const inAdj = new Map<string, string[]>();
  const nodeMap = new Map<string, RenderNode>();

  for (const n of nodes) {
    inDeg.set(n.id, 0);
    outAdj.set(n.id, []);
    inAdj.set(n.id, []);
    nodeMap.set(n.id, n);
  }
  for (const e of edges) {
    if (e.source === e.target || !nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    outAdj.get(e.source)!.push(e.target);
    inAdj.get(e.target)!.push(e.source);
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
  }

  // Compute topological rank (longest-path style capped to keep compact width)
  const rank = new Map<string, number>();
  const queue: string[] = [];

  for (const n of nodes) {
    if (n.role === 'entry' || (inDeg.get(n.id) ?? 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    const fallback = [...nodes].sort((a, b) => b.degreeOut - a.degreeOut)[0];
    rank.set(fallback.id, 0);
    queue.push(fallback.id);
  }

  const maxRankCap = Math.min(6, Math.max(3, Math.ceil(Math.sqrt(nodes.length))));
  let head = 0;
  let safety = 0;
  while (head < queue.length && safety < nodes.length * 16) {
    safety++;
    const curr = queue[head++];
    const r = rank.get(curr) ?? 0;
    for (const next of outAdj.get(curr) ?? []) {
      const nextR = Math.min(maxRankCap, r + 1);
      const prev = rank.get(next);
      if (prev === undefined || prev < nextR) {
        rank.set(next, nextR);
        queue.push(next);
      }
    }
  }

  // Any unvisited (pure cycle) nodes get assigned by heuristic degree balance
  for (const n of nodes) {
    if (!rank.has(n.id)) {
      rank.set(n.id, n.degreeIn > n.degreeOut ? 2 : 1);
    }
  }

  // Separate truly isolated nodes into a neat bottom or last column? Better: keep them grouped in a tidy rightmost column
  const columns = new Map<number, RenderNode[]>();
  const isolated: RenderNode[] = [];

  for (const n of nodes) {
    if (n.degreeIn === 0 && n.degreeOut === 0) {
      isolated.push(n);
      continue;
    }
    const r = rank.get(n.id) ?? 0;
    if (!columns.has(r)) columns.set(r, []);
    columns.get(r)!.push(n);
  }

  const colKeys = Array.from(columns.keys()).sort((a, b) => a - b);

  // Initial order within each column by directory then connectivity
  for (const k of colKeys) {
    columns.get(k)!.sort(
      (a, b) => a.directory.localeCompare(b.directory) || b.degreeIn - a.degreeIn || a.label.localeCompare(b.label)
    );
  }

  // 4 passes of barycenter crossing minimization (forward + backward)
  const posIndex = new Map<string, number>();
  const refreshIndices = () => {
    for (const k of colKeys) {
      columns.get(k)!.forEach((n, idx) => posIndex.set(n.id, idx));
    }
  };
  refreshIndices();

  for (let pass = 0; pass < 4; pass++) {
    // Forward pass (sort by mean parent index)
    for (let ci = 1; ci < colKeys.length; ci++) {
      const col = columns.get(colKeys[ci])!;
      const bary = new Map<string, number>();
      col.forEach((n, idx) => {
        const parents = (inAdj.get(n.id) ?? []).filter((pid) => (rank.get(pid) ?? 0) < colKeys[ci]);
        if (parents.length === 0) bary.set(n.id, idx);
        else bary.set(n.id, parents.reduce((s, pid) => s + (posIndex.get(pid) ?? 0), 0) / parents.length);
      });
      col.sort((a, b) => (bary.get(a.id) ?? 0) - (bary.get(b.id) ?? 0));
      refreshIndices();
    }
    // Backward pass (sort by mean child index)
    for (let ci = colKeys.length - 2; ci >= 0; ci--) {
      const col = columns.get(colKeys[ci])!;
      const bary = new Map<string, number>();
      col.forEach((n, idx) => {
        const kids = (outAdj.get(n.id) ?? []).filter((cid) => (rank.get(cid) ?? 0) > colKeys[ci]);
        if (kids.length === 0) bary.set(n.id, idx);
        else bary.set(n.id, kids.reduce((s, cid) => s + (posIndex.get(cid) ?? 0), 0) / kids.length);
      });
      col.sort((a, b) => (bary.get(a.id) ?? 0) - (bary.get(b.id) ?? 0));
      refreshIndices();
    }
  }

  const cardW = nodes[0].w;
  const cardH = nodes[0].h;
  const colGapX = Math.max(96, Math.min(165, 85 + colKeys.length * 10));
  const rowGapY = 20;

  // Max column height for vertical centering
  const maxRows = Math.max(1, ...colKeys.map((k) => columns.get(k)!.length));
  const maxColHeight = maxRows * cardH + (maxRows - 1) * rowGapY;

  const positions: Record<string, Vec2> = {};
  const colHeaders: Array<{ x: number; y: number; label: string; count: number }> = [];

  const getRankLabel = (idx: number, total: number) => {
    if (total === 1) return 'Modules';
    if (idx === 0) return 'Entry / Top';
    if (idx === total - 1) return 'Leaf / Core';
    return `Layer ${idx + 1}`;
  };

  colKeys.forEach((k, colIdx) => {
    const col = columns.get(k)!;
    const x = colIdx * (cardW + colGapX);
    const colHeight = col.length * cardH + (col.length - 1) * rowGapY;
    const startY = (maxColHeight - colHeight) / 2;

    colHeaders.push({
      x,
      y: -38,
      label: getRankLabel(colIdx, colKeys.length),
      count: col.length,
    });

    col.forEach((n, rowIdx) => {
      positions[n.id] = {
        x,
        y: startY + rowIdx * (cardH + rowGapY),
      };
    });
  });

  // Place isolated files neatly in a multi-column grid below or to the right
  if (isolated.length > 0) {
    const baseY = maxColHeight + 76;
    const perRow = Math.max(3, Math.min(6, colKeys.length + 1));
    isolated.sort((a, b) => a.directory.localeCompare(b.directory) || a.label.localeCompare(b.label));
    colHeaders.push({
      x: 0,
      y: baseY - 28,
      label: 'Standalone (no internal edges)',
      count: isolated.length,
    });
    isolated.forEach((n, idx) => {
      const c = idx % perRow;
      const r = Math.floor(idx / perRow);
      positions[n.id] = {
        x: c * (cardW + 24),
        y: baseY + r * (cardH + 16),
      };
    });
  }

  return { positions, colHeaders };
}

/**
 * Collision-free Radial layout with dynamically sized concentric rings so cards never overlap.
 */
function computeRadialLayout(nodes: RenderNode[]): { positions: Record<string, Vec2>; rings: number[] } {
  if (nodes.length === 0) return { positions: {}, rings: [] };

  const sorted = [...nodes].sort(
    (a, b) =>
      b.degreeIn * 1.4 + b.degreeOut - (a.degreeIn * 1.4 + a.degreeOut) ||
      a.directory.localeCompare(b.directory)
  );

  const positions: Record<string, Vec2> = {};
  const rings: number[] = [];
  const cardDiag = Math.hypot(nodes[0].w, nodes[0].h) * 0.72;

  positions[sorted[0].id] = { x: 0, y: 0 };
  let cursor = 1;
  let radius = 195;

  while (cursor < sorted.length) {
    const circumference = 2 * Math.PI * radius;
    const maxFit = Math.max(4, Math.floor(circumference / (cardDiag + 32)));
    const batch = sorted.slice(cursor, cursor + maxFit);
    rings.push(radius);

    // Keep same-directory nodes adjacent on each ring
    batch.sort((a, b) => a.directory.localeCompare(b.directory) || a.label.localeCompare(b.label));

    batch.forEach((item, idx) => {
      const angle = -Math.PI / 2 + (idx / Math.max(1, batch.length)) * Math.PI * 2;
      positions[item.id] = {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius * 0.88,
      };
    });

    cursor += batch.length;
    radius += 170;
  }

  return { positions, rings };
}

function resolveNodeOverlaps(
  list: RenderNode[],
  pos: Record<string, Vec2>,
  padX: number,
  padY: number,
  passes: number
): void {
  for (let p = 0; p < passes; p++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        let dx = pos[b.id].x - pos[a.id].x;
        let dy = pos[b.id].y - pos[a.id].y;
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
          dx = (j - i) * 0.5;
          dy = ((j % 2 === 0 ? 1 : -1) * 0.5);
        }
        const needX = (a.w + b.w) / 2 + padX;
        const needY = (a.h + b.h) / 2 + padY;
        const overlapX = needX - Math.abs(dx);
        const overlapY = needY - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          // Prefer resolving along the axis with the smaller relative push to preserve cluster shape
          if (overlapX / needX < overlapY / needY) {
            const push = (dx >= 0 ? 1 : -1) * (overlapX * 0.52);
            pos[a.id].x -= push;
            pos[b.id].x += push;
          } else {
            const push = (dy >= 0 ? 1 : -1) * (overlapY * 0.52);
            pos[a.id].y -= push;
            pos[b.id].y += push;
          }
        }
      }
    }
    if (!moved) break;
  }
}

/**
 * Conflict-free Force layout:
 * - Directory-grouped mode lays out each folder cleanly, runs gentle intra-cluster springs,
 *   guarantees zero intra-folder card overlap, then separates folder bounding boxes rigidly
 *   so neither cards nor dashed folder hulls ever collide.
 * - Flat/Folder mode uses anisotropic repulsion + final multi-pass AABB separation.
 */
function computeForceLayout(
  nodes: RenderNode[],
  edges: RenderEdge[],
  seed: number,
  groupByDir: boolean
): Record<string, Vec2> {
  if (nodes.length === 0) return {};

  const pos: Record<string, Vec2> = {};

  if (groupByDir) {
    const groups = new Map<string, RenderNode[]>();
    for (const n of nodes) {
      if (!groups.has(n.directory)) groups.set(n.directory, []);
      groups.get(n.directory)!.push(n);
    }

    const dirs = Array.from(groups.keys()).sort((a, b) => {
      const diff = groups.get(b)!.length - groups.get(a)!.length;
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    // Lay out each folder's files cleanly with intra-folder force refinement & zero card overlap
    const dirMembers = new Map<string, RenderNode[]>();
    const dirCenters = new Map<string, Vec2>();
    const dirBounds = new Map<string, { w: number; h: number }>();

    const CARD_PAD_X = 28;
    const CARD_PAD_Y = 24;

    dirs.forEach((dir, dIdx) => {
      const members = [...groups.get(dir)!].sort(
        (a, b) => b.degreeIn + b.degreeOut - (a.degreeIn + a.degreeOut) || a.label.localeCompare(b.label)
      );
      dirMembers.set(dir, members);

      const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(members.length * 0.85))));
      const cellW = members[0].w + CARD_PAD_X + 8;
      const cellH = members[0].h + CARD_PAD_Y + 8;

      members.forEach((n, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        pos[n.id] = {
          x: (c - (cols - 1) / 2) * cellW + ((seed + idx) % 3 - 1) * 4,
          y: r * cellH,
        };
      });

      // Gentle intra-folder spring pull for connected siblings (keeps hub files close)
      if (members.length > 2) {
        const memberSet = new Set(members.map((m) => m.id));
        const localEdges = edges.filter((e) => memberSet.has(e.source) && memberSet.has(e.target) && e.source !== e.target);
        for (let iter = 0; iter < 35; iter++) {
          const cool = (1 - iter / 35) * 0.12;
          for (const e of localEdges) {
            const dx = pos[e.target].x - pos[e.source].x;
            const dy = pos[e.target].y - pos[e.source].y;
            const dist = Math.hypot(dx, dy) || 1;
            const target = Math.max(members[0].w + 48, 220);
            const pull = (dist - target) * cool;
            const fx = (dx / dist) * pull * 0.5;
            const fy = (dy / dist) * pull * 0.5;
            pos[e.source].x += fx;
            pos[e.source].y += fy;
            pos[e.target].x -= fx;
            pos[e.target].y -= fy;
          }
          resolveNodeOverlaps(members, pos, CARD_PAD_X, CARD_PAD_Y, 3);
        }
      }

      // Guaranteed zero-overlap pass within the folder
      resolveNodeOverlaps(members, pos, CARD_PAD_X, CARD_PAD_Y, 32);

      // Center folder around (0,0) and measure full hull box (matches folderHulls padding + label header)
      const b = computeBounds(members, pos, 0);
      const hullW = b.w + 48;
      const hullH = b.h + 68;
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      for (const m of members) {
        pos[m.id].x -= cx;
        pos[m.id].y -= cy;
      }
      dirBounds.set(dir, { w: hullW, h: hullH });

      // Initial macro anchor placement around a generous spiral/ring
      if (dIdx === 0) {
        dirCenters.set(dir, { x: 0, y: 0 });
      } else {
        const angle = dIdx * 2.39996 + seed * 0.55;
        const r = Math.max(360, Math.sqrt(dIdx) * 340);
        dirCenters.set(dir, { x: Math.cos(angle) * r, y: Math.sin(angle) * r * 0.78 });
      }
    });

    // Macro force layout over folder blocks using cross-folder edge weights
    const dirEdgeWeights = new Map<string, { a: string; b: string; weight: number }>();
    const nodeDir = new Map(nodes.map((n) => [n.id, n.directory]));
    for (const e of edges) {
      const da = nodeDir.get(e.source);
      const db = nodeDir.get(e.target);
      if (!da || !db || da === db) continue;
      const key = da < db ? `${da}||${db}` : `${db}||${da}`;
      const existing = dirEdgeWeights.get(key);
      if (existing) existing.weight += 1;
      else dirEdgeWeights.set(key, { a: da, b: db, weight: 1 });
    }

    const dirVel = new Map<string, Vec2>(dirs.map((d) => [d, { x: 0, y: 0 }]));
    const HULL_GAP_X = 56;
    const HULL_GAP_Y = 52;

    for (let iter = 0; iter < 80; iter++) {
      const cool = 1 - iter / 80;

      // Cross-folder attraction pulls heavily connected folders closer
      for (const { a, b, weight } of dirEdgeWeights.values()) {
        const ca = dirCenters.get(a)!;
        const cb = dirCenters.get(b)!;
        const ba = dirBounds.get(a)!;
        const bb = dirBounds.get(b)!;
        const dx = cb.x - ca.x;
        const dy = cb.y - ca.y;
        const dist = Math.hypot(dx, dy) || 1;
        const desired = Math.hypot(ba.w + bb.w, ba.h + bb.h) * 0.42 + 80;
        const pull = (dist - desired) * Math.min(0.14, 0.045 + weight * 0.015) * cool;
        const fx = (dx / dist) * pull;
        const fy = (dy / dist) * pull;
        dirVel.get(a)!.x += fx;
        dirVel.get(a)!.y += fy;
        dirVel.get(b)!.x -= fx;
        dirVel.get(b)!.y -= fy;
      }

      for (const d of dirs) {
        const c = dirCenters.get(d)!;
        const v = dirVel.get(d)!;
        v.x = (v.x - c.x * 0.015 * cool) * 0.72;
        v.y = (v.y - c.y * 0.015 * cool) * 0.72;
        c.x += v.x;
        c.y += v.y;
      }

      // Rigid-body folder hull box separation
      for (let i = 0; i < dirs.length; i++) {
        const da = dirs[i];
        const ca = dirCenters.get(da)!;
        const ba = dirBounds.get(da)!;
        for (let j = i + 1; j < dirs.length; j++) {
          const db = dirs[j];
          const cb = dirCenters.get(db)!;
          const bb = dirBounds.get(db)!;
          const dx = cb.x - ca.x;
          const dy = cb.y - ca.y;
          const needX = (ba.w + bb.w) / 2 + HULL_GAP_X;
          const needY = (ba.h + bb.h) / 2 + HULL_GAP_Y;
          const ox = needX - Math.abs(dx);
          const oy = needY - Math.abs(dy);
          if (ox > 0 && oy > 0) {
            if (ox / needX < oy / needY) {
              const push = (dx >= 0 ? 1 : -1) * (ox * 0.52);
              ca.x -= push;
              cb.x += push;
            } else {
              const push = (dy >= 0 ? 1 : -1) * (oy * 0.52);
              ca.y -= push;
              cb.y += push;
            }
          }
        }
      }
    }

    // Final guaranteed rigid folder-box separation so zero hulls touch
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 0; i < dirs.length; i++) {
        const da = dirs[i];
        const ca = dirCenters.get(da)!;
        const ba = dirBounds.get(da)!;
        for (let j = i + 1; j < dirs.length; j++) {
          const db = dirs[j];
          const cb = dirCenters.get(db)!;
          const bb = dirBounds.get(db)!;
          const dx = cb.x - ca.x;
          const dy = cb.y - ca.y;
          const needX = (ba.w + bb.w) / 2 + HULL_GAP_X;
          const needY = (ba.h + bb.h) / 2 + HULL_GAP_Y;
          const ox = needX - Math.abs(dx);
          const oy = needY - Math.abs(dy);
          if (ox > 0 && oy > 0) {
            moved = true;
            if (ox / needX < oy / needY) {
              const push = (dx >= 0 ? 1 : -1) * (ox * 0.52);
              ca.x -= push;
              cb.x += push;
            } else {
              const push = (dy >= 0 ? 1 : -1) * (oy * 0.52);
              ca.y -= push;
              cb.y += push;
            }
          }
        }
      }
      if (!moved) break;
    }

    // Apply final folder translations to member nodes
    for (const d of dirs) {
      const c = dirCenters.get(d)!;
      for (const m of dirMembers.get(d)!) {
        pos[m.id].x += c.x;
        pos[m.id].y += c.y;
      }
    }

    return pos;
  }

  // Folder-level (flat) force layout with anisotropic repulsion + guaranteed AABB separation
  const vel: Record<string, Vec2> = {};
  nodes.forEach((n, idx) => {
    const angle = idx * 2.39996 + seed * 0.65;
    const r = Math.max(120, Math.sqrt(idx + 1) * 165);
    pos[n.id] = { x: Math.cos(angle) * r, y: Math.sin(angle) * r * 0.78 };
    vel[n.id] = { x: 0, y: 0 };
  });

  const iterations = Math.min(200, 100 + nodes.length * 3);
  for (let iter = 0; iter < iterations; iter++) {
    const cooling = 1 - iter / iterations;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = pos[b.id].x - pos[a.id].x;
        const dy = pos[b.id].y - pos[a.id].y;
        const distSq = dx * dx + dy * dy + 64;
        const dist = Math.sqrt(distSq);
        const minSpace = (a.w + b.w) * 0.78;
        const force = ((minSpace * minSpace * 0.95) / distSq) * cooling;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force * 0.75;
        vel[a.id].x -= fx;
        vel[a.id].y -= fy;
        vel[b.id].x += fx;
        vel[b.id].y += fy;
      }
    }

    for (const e of edges) {
      if (!pos[e.source] || !pos[e.target] || e.source === e.target) continue;
      const dx = pos[e.target].x - pos[e.source].x;
      const dy = pos[e.target].y - pos[e.source].y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const desired = 275;
      const force = (dist - desired) * 0.042 * cooling;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      vel[e.source].x += fx;
      vel[e.source].y += fy;
      vel[e.target].x -= fx;
      vel[e.target].y -= fy;
    }

    for (const n of nodes) {
      vel[n.id].x = (vel[n.id].x - pos[n.id].x * 0.012 * cooling) * 0.76;
      vel[n.id].y = (vel[n.id].y - pos[n.id].y * 0.012 * cooling) * 0.76;
      pos[n.id].x += vel[n.id].x;
      pos[n.id].y += vel[n.id].y;
    }
  }

  resolveNodeOverlaps(nodes, pos, 38, 30, 48);
  return pos;
}

function computeBounds(nodes: RenderNode[], positions: Record<string, Vec2>, pad = 70): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    const pt = positions[n.id];
    if (!pt) continue;
    minX = Math.min(minX, pt.x - n.w / 2);
    minY = Math.min(minY, pt.y - n.h / 2);
    maxX = Math.max(maxX, pt.x + n.w / 2);
    maxY = Math.max(maxY, pt.y + n.h / 2);
  }

  if (!Number.isFinite(minX)) {
    return { minX: -200, minY: -200, maxX: 200, maxY: 200, w: 400, h: 400 };
  }

  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  return { minX, minY, maxX, maxY, w: Math.max(200, maxX - minX), h: Math.max(200, maxY - minY) };
}

/**
 * Computes clipped connection anchor points on rectangular card borders.
 */
function rectAnchor(center: Vec2, w: number, h: number, toward: Vec2): Vec2 {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return { x: center.x, y: center.y };
  const hw = w / 2;
  const hh = h / 2;
  const tx = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: center.x + dx * t, y: center.y + dy * t };
}

export function DependencyGraph({
  repoName,
  graph,
  isDark,
  onInspectFile,
}: DependencyGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [layoutMode, setLayoutMode] = useState<LayoutMode>('layered');
  const [groupMode, setGroupMode] = useState<GroupMode>('files');
  const [roleFilter, setRoleFilter] = useState<'all' | FileRole>('all');
  const [dirFilter, setDirFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [cyclesOnly, setCyclesOnly] = useState(false);
  const [hideIsolated, setHideIsolated] = useState(false);
  const [showFolderHulls, setShowFolderHulls] = useState(true);
  const [traceDepth, setTraceDepth] = useState<TraceDepth>(1);
  const [isolateSelected, setIsolateSelected] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(
    graph.stats.topFanIn?.id ?? graph.nodes[0]?.id ?? null
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [simSeed, setSimSeed] = useState(0);
  const [copiedPath, setCopiedPath] = useState(false);

  // Camera transform in screen-space pixels inside the container
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [canvasSize, setCanvasSize] = useState({ w: 960, h: 620 });
  const [positions, setPositions] = useState<Record<string, Vec2>>({});

  const dragNodeRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const dragPanRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const cycleNodeSet = useMemo(() => new Set(graph.cycles.flat()), [graph.cycles]);

  // Track canvas container dimensions for accurate Fit-to-View & Minimap
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setCanvasSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Build render nodes/edges for either flat Files or collapsed Folders
  const { renderNodes, renderEdges, nodeDirList } = useMemo(() => {
    if (groupMode === 'files') {
      const rNodes: RenderNode[] = graph.nodes.map((n) => ({
        id: n.id,
        label: n.label,
        sublabel: n.directory === '(root)' ? '/' : n.directory,
        directory: n.directory,
        role: n.role,
        degreeIn: n.importedByCount,
        degreeOut: n.importCount,
        inCycle: n.inCycle,
        sizeBytes: n.sizeBytes,
        lineCount: n.lineCount,
        fileCount: 1,
        w: FILE_CARD_W,
        h: FILE_CARD_H,
      }));

      const rEdges: RenderEdge[] = graph.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        weight: 1,
        kind: e.kind,
        specifier: e.specifier,
        inCycle: cycleNodeSet.has(e.source) && cycleNodeSet.has(e.target),
      }));

      return {
        renderNodes: rNodes,
        renderEdges: rEdges,
        nodeDirList: Array.from(new Set(rNodes.map((n) => n.directory))).sort(),
      };
    }

    // Folder-grouped mode
    const dirStats = new Map<string, { files: number; bytes: number; lines: number; inDeg: number; outDeg: number; inCycle: boolean }>();
    const nodeDir = new Map<string, string>();
    for (const n of graph.nodes) {
      nodeDir.set(n.id, n.directory);
      const curr = dirStats.get(n.directory) ?? { files: 0, bytes: 0, lines: 0, inDeg: 0, outDeg: 0, inCycle: false };
      curr.files += 1;
      curr.bytes += n.sizeBytes;
      curr.lines += n.lineCount;
      if (n.inCycle) curr.inCycle = true;
      dirStats.set(n.directory, curr);
    }

    const dirEdgeMap = new Map<string, RenderEdge>();
    for (const e of graph.edges) {
      const sDir = nodeDir.get(e.source);
      const tDir = nodeDir.get(e.target);
      if (!sDir || !tDir || sDir === tDir) continue;
      const key = `${sDir}->${tDir}`;
      const existing = dirEdgeMap.get(key);
      if (existing) {
        existing.weight += 1;
      } else {
        dirEdgeMap.set(key, {
          id: key,
          source: sDir,
          target: tDir,
          weight: 1,
          inCycle: Boolean(dirStats.get(sDir)?.inCycle && dirStats.get(tDir)?.inCycle),
        });
      }
      dirStats.get(sDir)!.outDeg += 1;
      dirStats.get(tDir)!.inDeg += 1;
    }

    const rNodes: RenderNode[] = Array.from(dirStats.entries()).map(([dir, st]) => ({
      id: dir,
      label: dir === '(root)' ? 'root/' : `${dir.split('/').pop()}/`,
      sublabel: dir === '(root)' ? `${st.files} root files` : `${st.files} file${st.files === 1 ? '' : 's'}`,
      directory: dir,
      role: 'module',
      degreeIn: st.inDeg,
      degreeOut: st.outDeg,
      inCycle: st.inCycle,
      sizeBytes: st.bytes,
      lineCount: st.lines,
      fileCount: st.files,
      w: FOLDER_CARD_W,
      h: FOLDER_CARD_H,
    }));

    return {
      renderNodes: rNodes,
      renderEdges: Array.from(dirEdgeMap.values()),
      nodeDirList: rNodes.map((n) => n.id).sort(),
    };
  }, [graph, groupMode, cycleNodeSet]);

  // Compute reachability helper for dual-direction tracing & subgraph isolation
  const collectNeighborhood = useCallback(
    (rootId: string, edges: RenderEdge[], maxDepth: number) => {
      const upstreamNodes = new Set<string>();
      const upstreamEdges = new Set<string>();
      const downstreamNodes = new Set<string>();
      const downstreamEdges = new Set<string>();

      const bfs = (dir: 'in' | 'out') => {
        const visitedNodes = dir === 'in' ? upstreamNodes : downstreamNodes;
        const visitedEdges = dir === 'in' ? upstreamEdges : downstreamEdges;
        const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
        const seen = new Set<string>([rootId]);

        while (queue.length > 0) {
          const { id, depth } = queue.shift()!;
          if (depth >= maxDepth) continue;

          for (const e of edges) {
            if (dir === 'out' && e.source === id) {
              visitedEdges.add(e.id);
              if (e.target !== rootId) visitedNodes.add(e.target);
              if (!seen.has(e.target)) {
                seen.add(e.target);
                queue.push({ id: e.target, depth: depth + 1 });
              }
            } else if (dir === 'in' && e.target === id) {
              visitedEdges.add(e.id);
              if (e.source !== rootId) visitedNodes.add(e.source);
              if (!seen.has(e.source)) {
                seen.add(e.source);
                queue.push({ id: e.source, depth: depth + 1 });
              }
            }
          }
        }
      };

      bfs('in');
      bfs('out');
      return { upstreamNodes, upstreamEdges, downstreamNodes, downstreamEdges };
    },
    []
  );

  // Filter nodes & edges (including optional Isolate Selected Subgraph mode)
  const filtered = useMemo(() => {
    let baseNodes = renderNodes.filter((n) => {
      if (cyclesOnly && !n.inCycle) return false;
      if (hideIsolated && n.degreeIn === 0 && n.degreeOut === 0) return false;
      if (groupMode === 'files' && roleFilter !== 'all' && n.role !== roleFilter) return false;
      if (groupMode === 'files' && dirFilter !== 'all' && n.directory !== dirFilter) return false;
      return true;
    });

    let baseSet = new Set(baseNodes.map((n) => n.id));
    let baseEdges = renderEdges.filter((e) => baseSet.has(e.source) && baseSet.has(e.target));

    if (isolateSelected && selectedId && baseSet.has(selectedId)) {
      const nb = collectNeighborhood(selectedId, baseEdges, traceDepth);
      const keep = new Set<string>([selectedId, ...nb.upstreamNodes, ...nb.downstreamNodes]);
      baseNodes = baseNodes.filter((n) => keep.has(n.id));
      baseSet = keep;
      baseEdges = baseEdges.filter((e) => keep.has(e.source) && keep.has(e.target));
    }

    return { nodes: baseNodes, edges: baseEdges, nodeSet: baseSet };
  }, [renderNodes, renderEdges, cyclesOnly, hideIsolated, groupMode, roleFilter, dirFilter, isolateSelected, selectedId, traceDepth, collectNeighborhood]);

  // Run layout synchronously so frame 1 is already crisp and centered
  const layoutResult = useMemo(() => {
    if (layoutMode === 'layered') {
      const { positions: p, colHeaders } = computeLayeredLayout(filtered.nodes, filtered.edges);
      return { positions: p, colHeaders, rings: [] as number[] };
    }
    if (layoutMode === 'radial') {
      const { positions: p, rings } = computeRadialLayout(filtered.nodes);
      return { positions: p, colHeaders: [], rings };
    }
    return {
      positions: computeForceLayout(filtered.nodes, filtered.edges, simSeed, groupMode === 'files'),
      colHeaders: [],
      rings: [] as number[],
    };
  }, [filtered, layoutMode, simSeed, groupMode]);

  useEffect(() => {
    setPositions(layoutResult.positions);
  }, [layoutResult.positions]);

  const worldBounds = useMemo(
    () => computeBounds(filtered.nodes, positions, 80),
    [filtered.nodes, positions]
  );

  const fitToView = useCallback(
    (targetNodes: RenderNode[] = filtered.nodes, targetPos: Record<string, Vec2> = layoutResult.positions) => {
      if (targetNodes.length === 0) return;
      const b = computeBounds(targetNodes, targetPos, 72);
      const scaleX = (canvasSize.w - 48) / b.w;
      const scaleY = (canvasSize.h - 76) / b.h;
      const zoom = Math.max(0.28, Math.min(1.18, Math.min(scaleX, scaleY)));
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      setCamera({
        x: canvasSize.w / 2 - cx * zoom,
        y: canvasSize.h / 2 - cy * zoom,
        zoom,
      });
    },
    [canvasSize, filtered.nodes, layoutResult.positions]
  );

  // Auto-fit when layout, grouping, filters, or isolation change
  useEffect(() => {
    fitToView(filtered.nodes, layoutResult.positions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutMode, groupMode, isolateSelected, cyclesOnly, hideIsolated, roleFilter, dirFilter, simSeed, canvasSize.w > 100]);

  const focusNode = useCallback(
    (nodeId: string) => {
      setSelectedId(nodeId);
      const pt = positions[nodeId];
      if (!pt) return;
      const targetZoom = Math.max(camera.zoom, 0.85);
      setCamera({
        x: canvasSize.w / 2 - pt.x * targetZoom,
        y: canvasSize.h / 2 - pt.y * targetZoom,
        zoom: targetZoom,
      });
    },
    [positions, camera.zoom, canvasSize]
  );

  // Keyboard shortcuts: Esc clears isolation/search, 0 fits view, +/- zooms
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        if (isolateSelected) setIsolateSelected(false);
        else if (search) setSearch('');
        else setSelectedId(null);
      } else if (e.key === '0') {
        fitToView();
      } else if (e.key === '=' || e.key === '+') {
        setCamera((c) => {
          const nz = Math.min(2.4, c.zoom * 1.18);
          const wx = (canvasSize.w / 2 - c.x) / c.zoom;
          const wy = (canvasSize.h / 2 - c.y) / c.zoom;
          return { zoom: nz, x: canvasSize.w / 2 - wx * nz, y: canvasSize.h / 2 - wy * nz };
        });
      } else if (e.key === '-') {
        setCamera((c) => {
          const nz = Math.max(0.25, c.zoom / 1.18);
          const wx = (canvasSize.w / 2 - c.x) / c.zoom;
          const wy = (canvasSize.h / 2 - c.y) / c.zoom;
          return { zoom: nz, x: canvasSize.w / 2 - wx * nz, y: canvasSize.h / 2 - wy * nz };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isolateSelected, search, fitToView, canvasSize]);

  // Folder backdrop hulls (only in Force mode with Files grouped & toggle enabled)
  const folderHulls = useMemo<FolderHull[]>(() => {
    if (!showFolderHulls || groupMode !== 'files' || layoutMode !== 'force') return [];
    const grouped = new Map<string, RenderNode[]>();
    for (const n of filtered.nodes) {
      if (!positions[n.id]) continue;
      if (!grouped.has(n.directory)) grouped.set(n.directory, []);
      grouped.get(n.directory)!.push(n);
    }

    const hulls: FolderHull[] = [];
    for (const [dir, items] of grouped.entries()) {
      if (items.length < 2) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of items) {
        const pt = positions[n.id];
        minX = Math.min(minX, pt.x - n.w / 2);
        minY = Math.min(minY, pt.y - n.h / 2);
        maxX = Math.max(maxX, pt.x + n.w / 2);
        maxY = Math.max(maxY, pt.y + n.h / 2);
      }
      const pad = 22;
      hulls.push({
        dir,
        label: dir === '(root)' ? 'root/' : dir,
        x: minX - pad,
        y: minY - pad - 18,
        w: maxX - minX + pad * 2,
        h: maxY - minY + pad * 2 + 18,
        count: items.length,
        color: computeFolderColor(dir, nodeDirList),
      });
    }
    return hulls;
  }, [showFolderHulls, groupMode, layoutMode, filtered.nodes, positions, nodeDirList]);

  // Dual-direction active neighborhood highlight
  const activeFocusId = hoveredId ?? selectedId;
  const trace = useMemo(() => {
    if (!activeFocusId || !filtered.nodeSet.has(activeFocusId)) return null;
    return collectNeighborhood(activeFocusId, filtered.edges, traceDepth);
  }, [activeFocusId, filtered, traceDepth, collectNeighborhood]);

  const searchLower = search.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!searchLower) return null;
    const set = new Set<string>();
    for (const n of filtered.nodes) {
      if (n.id.toLowerCase().includes(searchLower) || n.label.toLowerCase().includes(searchLower)) {
        set.add(n.id);
      }
    }
    return set;
  }, [filtered.nodes, searchLower]);

  const nodeById = useMemo(() => new Map(filtered.nodes.map((n) => [n.id, n])), [filtered.nodes]);

  const selectedNode = useMemo(
    () => renderNodes.find((n) => n.id === selectedId) ?? null,
    [renderNodes, selectedId]
  );

  const selectedIncoming = useMemo(
    () => (selectedId ? renderEdges.filter((e) => e.target === selectedId) : []),
    [renderEdges, selectedId]
  );
  const selectedOutgoing = useMemo(
    () => (selectedId ? renderEdges.filter((e) => e.source === selectedId) : []),
    [renderEdges, selectedId]
  );

  const folderFiles = useMemo(() => {
    if (groupMode !== 'folders' || !selectedId) return [];
    return graph.nodes.filter((n) => n.directory === selectedId);
  }, [groupMode, selectedId, graph.nodes]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - camera.x) / camera.zoom,
        y: (sy - camera.y) / camera.zoom,
      };
    },
    [camera]
  );

  const handleMouseDown = (e: ReactMouseEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest?.('[data-dep-node="true"]')) return;
    dragPanRef.current = { startX: e.clientX, startY: e.clientY, origX: camera.x, origY: camera.y };
  };

  const handleMouseMove = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (dragNodeRef.current) {
      const pt = screenToWorld(e.clientX, e.clientY);
      const id = dragNodeRef.current.id;
      setPositions((prev) => ({ ...prev, [id]: pt }));
      return;
    }
    const pan = dragPanRef.current;
    if (pan) {
      const nextX = pan.origX + (e.clientX - pan.startX);
      const nextY = pan.origY + (e.clientY - pan.startY);
      setCamera((c) => ({
        ...c,
        x: nextX,
        y: nextY,
      }));
    }
  };

  const handleMouseUp = () => {
    dragNodeRef.current = null;
    dragPanRef.current = null;
  };

  // Smooth non-passive zoom-to-cursor on mouse wheel
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: globalThis.WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY > 0 ? 0.9 : 1.11;

      setCamera((c) => {
        const nextZoom = Math.max(0.24, Math.min(2.6, c.zoom * factor));
        const wx = (mx - c.x) / c.zoom;
        const wy = (my - c.y) / c.zoom;
        return {
          zoom: nextZoom,
          x: mx - wx * nextZoom,
          y: my - wy * nextZoom,
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoomCenter = (factor: number) => {
    setCamera((c) => {
      const nextZoom = Math.max(0.24, Math.min(2.6, c.zoom * factor));
      const wx = (canvasSize.w / 2 - c.x) / c.zoom;
      const wy = (canvasSize.h / 2 - c.y) / c.zoom;
      return {
        zoom: nextZoom,
        x: canvasSize.w / 2 - wx * nextZoom,
        y: canvasSize.h / 2 - wy * nextZoom,
      };
    });
  };

  const copySelectedPath = async () => {
    if (!selectedNode) return;
    try {
      await navigator.clipboard.writeText(selectedNode.id);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const availableRoles = useMemo(() => Array.from(new Set(graph.nodes.map((n) => n.role))).sort(), [graph.nodes]);

  // Minimap geometry
  const minimap = useMemo(() => {
    const mw = 152;
    const mh = 104;
    const scale = Math.min(mw / worldBounds.w, mh / worldBounds.h);
    const ox = (mw - worldBounds.w * scale) / 2;
    const oy = (mh - worldBounds.h * scale) / 2;

    const visMinX = (-camera.x) / camera.zoom;
    const visMinY = (-camera.y) / camera.zoom;
    const visW = canvasSize.w / camera.zoom;
    const visH = canvasSize.h / camera.zoom;

    return {
      mw,
      mh,
      scale,
      ox,
      oy,
      vx: ox + (visMinX - worldBounds.minX) * scale,
      vy: oy + (visMinY - worldBounds.minY) * scale,
      vw: visW * scale,
      vh: visH * scale,
    };
  }, [worldBounds, camera, canvasSize]);

  const handleMinimapClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = worldBounds.minX + (mx - minimap.ox) / minimap.scale;
    const wy = worldBounds.minY + (my - minimap.oy) / minimap.scale;
    setCamera((c) => ({
      ...c,
      x: canvasSize.w / 2 - wx * c.zoom,
      y: canvasSize.h / 2 - wy * c.zoom,
    }));
  };

  const resetAllFilters = () => {
    setRoleFilter('all');
    setDirFilter('all');
    setCyclesOnly(false);
    setHideIsolated(false);
    setIsolateSelected(false);
    setSearch('');
  };

  const hasActiveFilters =
    roleFilter !== 'all' ||
    dirFilter !== 'all' ||
    cyclesOnly ||
    hideIsolated ||
    isolateSelected ||
    search.trim().length > 0;

  return (
    <div className="flex flex-col flex-1 animate-fade-in">
      {/* Primary Interactive Toolbar */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Group Mode */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setGroupMode('files');
                setIsolateSelected(false);
                setSelectedId(graph.stats.topFanIn?.id ?? graph.nodes[0]?.id ?? null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                groupMode === 'files'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Files
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupMode('folders');
                setIsolateSelected(false);
                setSelectedId(graph.directories[0] ?? null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                groupMode === 'folders'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Folders
            </button>
          </div>

          {/* Layout Mode */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['layered', 'force', 'radial'] as LayoutMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setLayoutMode(mode)}
                className={`px-3 py-1.5 text-xs font-medium capitalize rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  layoutMode === mode
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find file or path..."
              className="h-8 w-44 pl-8 pr-7 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {groupMode === 'files' && (
            <>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | FileRole)}
                aria-label="Filter by role"
                className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="all">All roles</option>
                {availableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>

              <select
                value={dirFilter}
                onChange={(e) => setDirFilter(e.target.value)}
                aria-label="Filter by folder"
                className="h-8 px-2.5 max-w-[160px] text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="all">All folders</option>
                {graph.directories.map((d) => (
                  <option key={d} value={d}>
                    {d === '(root)' ? 'root/' : d}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Trace Depth */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg" title="Highlight depth">
            {([1, 2, 99] as TraceDepth[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setTraceDepth(d)}
                className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  traceDepth === d
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {d === 99 ? 'All hops' : `${d} hop${d > 1 ? 's' : ''}`}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!selectedId}
            onClick={() => setIsolateSelected((v) => !v)}
            className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isolateSelected
                ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Focus className="w-3.5 h-3.5" />
            <span>Isolate</span>
          </button>

          {layoutMode === 'force' && groupMode === 'files' && (
            <button
              type="button"
              onClick={() => setShowFolderHulls((v) => !v)}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showFolderHulls
                  ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Groups</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setHideIsolated((v) => !v)}
            className={`h-8 px-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hideIsolated
                ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
            }`}
          >
            Connected only
          </button>

          {graph.cycles.length > 0 && (
            <button
              type="button"
              onClick={() => setCyclesOnly((v) => !v)}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cyclesOnly
                  ? 'border-red-400 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Cycles ({graph.cycles.length})</span>
            </button>
          )}

          {layoutMode === 'force' && (
            <button
              type="button"
              onClick={() => setSimSeed((s) => s + 1)}
              aria-label="Re-run force layout"
              title="Re-layout graph"
              className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={() => zoomCenter(0.82)}
              aria-label="Zoom out"
              className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums border-x border-slate-200 dark:border-slate-700">
              {Math.round(camera.zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => zoomCenter(1.22)}
              aria-label="Zoom in"
              className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => fitToView()}
              aria-label="Fit to view"
              title="Fit to view (0)"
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
                `${repoName.replace('/', '-')}-dependencies.svg`,
                {
                  viewBox: { x: worldBounds.minX, y: worldBounds.minY, w: worldBounds.w, h: worldBounds.h },
                  resetRootTransform: true,
                  resetDimming: true,
                  defaultEdgeOpacity: 0.85,
                  isDark,
                }
              )
            }
            title="Download complete dependency graph as SVG"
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
                `${repoName.replace('/', '-')}-dependencies.png`,
                {
                  viewBox: { x: worldBounds.minX, y: worldBounds.minY, w: worldBounds.w, h: worldBounds.h },
                  resetRootTransform: true,
                  resetDimming: true,
                  defaultEdgeOpacity: 0.85,
                  isDark,
                }
              )
            }
            title="Download complete dependency graph as PNG image"
            className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Sub-bar: Quick Hub Jumps & Direction Key */}
      <div className="px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0C1322] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400 tabular-nums">
          <span className="font-mono text-[11px] text-slate-500">
            {filtered.nodes.length} {groupMode} · {filtered.edges.length} edges
          </span>

          {groupMode === 'files' && graph.stats.topFanIn && (
            <button
              type="button"
              onClick={() => focusNode(graph.stats.topFanIn!.id)}
              className="inline-flex items-center gap-1.5 hover:text-teal-700 dark:hover:text-teal-300 transition-colors cursor-pointer"
            >
              <span className="text-slate-500">Top hub:</span>
              <code className="font-mono font-medium text-slate-800 dark:text-slate-200">
                {graph.stats.topFanIn.id.split('/').pop()}
              </code>
              <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                ({graph.stats.topFanIn.count} in)
              </span>
            </button>
          )}

          {groupMode === 'files' && graph.stats.topFanOut && graph.stats.topFanOut.id !== graph.stats.topFanIn?.id && (
            <button
              type="button"
              onClick={() => focusNode(graph.stats.topFanOut!.id)}
              className="inline-flex items-center gap-1.5 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer"
            >
              <span className="text-slate-500">Top importer:</span>
              <code className="font-mono font-medium text-slate-800 dark:text-slate-200">
                {graph.stats.topFanOut.id.split('/').pop()}
              </code>
              <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                ({graph.stats.topFanOut.count} out)
              </span>
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Direction Legend */}
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-[2px] bg-teal-600 dark:bg-teal-400 rounded-full" />
            <span>Imported by (dependents)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-[2px] bg-blue-600 dark:bg-blue-400 rounded-full" />
            <span>Imports (dependencies)</span>
          </div>
          {graph.cycles.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-4 h-[2px] bg-red-600 rounded-full" />
              <span>Circular</span>
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Canvas + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 flex-1 min-h-[580px] xl:h-[calc(100vh-158px)]">
        {/* Interactive SVG Canvas */}
        <div
          ref={containerRef}
          className="xl:col-span-9 relative graph-canvas-bg overflow-hidden min-h-[520px] border-b xl:border-b-0 xl:border-r border-slate-200 dark:border-slate-800"
        >
          {filtered.nodes.length === 0 ? (
            <div className="h-full min-h-[520px] flex flex-col items-center justify-center p-8 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No modules match the active filters
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-700 text-white cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <>
              <svg
                ref={svgRef}
                width={canvasSize.w}
                height={canvasSize.h}
                className="w-full h-full block cursor-grab active:cursor-grabbing select-none touch-none"
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                role="img"
                aria-label={`Interactive file dependency graph for ${repoName}`}
              >
                <defs>
                  <marker id="dep-arr-muted" markerWidth="7" markerHeight="6" refX="6" refY="3" orient="auto">
                    <polygon points="0 0, 7 3, 0 6" fill={isDark ? '#64748B' : '#64748B'} />
                  </marker>
                  <marker id="dep-arr-out" markerWidth="8" markerHeight="7" refX="7" refY="3.5" orient="auto">
                    <polygon points="0 0, 8 3.5, 0 7" fill={isDark ? '#60A5FA' : '#2563EB'} />
                  </marker>
                  <marker id="dep-arr-in" markerWidth="8" markerHeight="7" refX="7" refY="3.5" orient="auto">
                    <polygon points="0 0, 8 3.5, 0 7" fill={isDark ? '#2DD4BF' : '#0D9488'} />
                  </marker>
                  <marker id="dep-arr-cycle" markerWidth="8" markerHeight="7" refX="7" refY="3.5" orient="auto">
                    <polygon points="0 0, 8 3.5, 0 7" fill="#DC2626" />
                  </marker>
                </defs>

                <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`}>
                  {/* Concentric Ring Guides (Radial mode) */}
                  {layoutMode === 'radial' &&
                    layoutResult.rings.map((r) => (
                      <ellipse
                        key={r}
                        cx={0}
                        cy={0}
                        rx={r}
                        ry={r * 0.88}
                        fill="none"
                        stroke={isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.07)'}
                        strokeWidth="1"
                        strokeDasharray="4 6"
                      />
                    ))}

                  {/* Column Header Labels (Layered mode) */}
                  {layoutMode === 'layered' &&
                    layoutResult.colHeaders.map((hdr) => {
                      const hdrW = groupMode === 'folders' ? FOLDER_CARD_W : FILE_CARD_W;
                      return (
                        <g key={`${hdr.label}-${hdr.x}-${hdr.y}`} transform={`translate(${hdr.x - hdrW / 2}, ${hdr.y})`}>
                          <text
                            x={8}
                            y={0}
                            fontSize="11"
                            fontWeight="600"
                            fill={isDark ? '#94A3B8' : '#475569'}
                          >
                            {hdr.label}
                          </text>
                          <text
                            x={hdrW - 8}
                            y={0}
                            textAnchor="end"
                            fontSize="10"
                            className="font-mono tabular-nums"
                            fill={isDark ? '#64748B' : '#94A3B8'}
                          >
                            {hdr.count}
                          </text>
                          <line
                            x1={0}
                            y1={8}
                            x2={hdrW}
                            y2={8}
                            stroke={isDark ? '#1E293B' : '#E2E8F0'}
                            strokeWidth="1"
                          />
                        </g>
                      );
                    })}

                  {/* Soft Folder Hull Clusters (Force + Files mode) */}
                  {folderHulls.map((hull) => (
                    <g key={hull.dir}>
                      <rect
                        x={hull.x}
                        y={hull.y}
                        width={hull.w}
                        height={hull.h}
                        rx="14"
                        fill={isDark ? 'rgba(30,41,59,0.28)' : 'rgba(255,255,255,0.62)'}
                        stroke={hull.color}
                        strokeOpacity={isDark ? 0.35 : 0.28}
                        strokeWidth="1.2"
                        strokeDasharray="5 4"
                      />
                      <text
                        x={hull.x + 12}
                        y={hull.y + 15}
                        fontSize="10.5"
                        fontWeight="600"
                        className="font-mono"
                        fill={hull.color}
                        opacity={isDark ? 0.9 : 0.85}
                      >
                        {truncateStart(hull.label, 28)} ({hull.count})
                      </text>
                    </g>
                  ))}

                  {/* Edges (inactive first, active on top) */}
                  {filtered.edges
                    .slice()
                    .sort((a, b) => {
                      const aActive =
                        (trace?.upstreamEdges.has(a.id) ?? false) ||
                        (trace?.downstreamEdges.has(a.id) ?? false)
                          ? 1
                          : 0;
                      const bActive =
                        (trace?.upstreamEdges.has(b.id) ?? false) ||
                        (trace?.downstreamEdges.has(b.id) ?? false)
                          ? 1
                          : 0;
                      return aActive - bActive;
                    })
                    .map((e) => {
                      const sPos = positions[e.source];
                      const tPos = positions[e.target];
                      const sNode = nodeById.get(e.source);
                      const tNode = nodeById.get(e.target);
                      if (!sPos || !tPos || !sNode || !tNode) return null;

                      const isOut = trace?.downstreamEdges.has(e.id) ?? false;
                      const isIn = trace?.upstreamEdges.has(e.id) ?? false;
                      const isActive = isOut || isIn;
                      const isCycle = e.inCycle && (cyclesOnly || isActive);
                      const dimmed = trace !== null && !isActive && !cyclesOnly;

                      // Smooth routing depending on layout mode
                      let d = '';
                      let lx = 0;
                      let ly = 0;

                      if (layoutMode === 'layered') {
                        const goingRight = tPos.x >= sPos.x;
                        const x1 = sPos.x + (goingRight ? sNode.w / 2 : -sNode.w / 2);
                        const y1 = sPos.y;
                        const x2 = tPos.x + (goingRight ? -tNode.w / 2 - 2 : tNode.w / 2 + 2);
                        const y2 = tPos.y;
                        const dx = Math.abs(x2 - x1);

                        if (Math.abs(tPos.x - sPos.x) < 10) {
                          // Same column vertical arc out the side
                          const arcDir = sPos.y < tPos.y ? 1 : -1;
                          const bulge = 46;
                          const sx = sPos.x + sNode.w / 2;
                          const tx = tPos.x + tNode.w / 2 + 2;
                          d = `M ${sx} ${sPos.y} C ${sx + bulge} ${sPos.y}, ${tx + bulge} ${tPos.y}, ${tx} ${tPos.y}`;
                          lx = sx + bulge * 0.72;
                          ly = (sPos.y + tPos.y) / 2 + arcDir * 2;
                        } else if (!goingRight) {
                          // Back-edge (often circular!) arches cleanly above or below
                          const arch = Math.min(95, 42 + dx * 0.14);
                          const midY = Math.min(y1, y2) - arch;
                          d = `M ${sPos.x} ${sPos.y - sNode.h / 2} C ${sPos.x} ${midY}, ${tPos.x} ${midY}, ${tPos.x} ${tPos.y - tNode.h / 2 - 2}`;
                          lx = (sPos.x + tPos.x) / 2;
                          ly = midY + 12;
                        } else {
                          const cp = Math.max(44, dx * 0.45);
                          d = `M ${x1} ${y1} C ${x1 + cp} ${y1}, ${x2 - cp} ${y2}, ${x2} ${y2}`;
                          lx = (x1 + x2) / 2;
                          ly = (y1 + y2) / 2 - 6;
                        }
                      } else {
                        const a = rectAnchor(sPos, sNode.w, sNode.h, tPos);
                        const b = rectAnchor(tPos, tNode.w, tNode.h, sPos);
                        const dx = b.x - a.x;
                        const dy = b.y - a.y;
                        const dist = Math.hypot(dx, dy) || 1;
                        const bx = b.x - (dx / dist) * 2;
                        const by = b.y - (dy / dist) * 2;
                        const curve = Math.min(34, dist * 0.1);
                        const mx = (a.x + bx) / 2 - (dy / dist) * curve;
                        const my = (a.y + by) / 2 + (dx / dist) * curve;
                        d = `M ${a.x} ${a.y} Q ${mx} ${my} ${bx} ${by}`;
                        lx = mx;
                        ly = my - 4;
                      }

                      const stroke = isCycle
                        ? '#DC2626'
                        : isOut
                          ? isDark
                            ? '#60A5FA'
                            : '#2563EB'
                          : isIn
                            ? isDark
                              ? '#2DD4BF'
                              : '#0D9488'
                            : isDark
                              ? '#64748B'
                              : '#94A3B8';

                      const markerEnd = isCycle
                        ? 'url(#dep-arr-cycle)'
                        : isOut
                          ? 'url(#dep-arr-out)'
                          : isIn
                            ? 'url(#dep-arr-in)'
                            : 'url(#dep-arr-muted)';

                      const width = Math.min(
                        3.6,
                        (isActive || isCycle ? 2.1 : 1.25) + (e.weight > 1 ? Math.log2(e.weight) * 0.65 : 0)
                      );

                      return (
                        <g key={e.id} style={{ opacity: dimmed ? 0.14 : isActive || isCycle ? 1 : 0.72, transition: 'opacity 150ms ease' }}>
                          <path
                            d={d}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={width}
                            markerEnd={markerEnd}
                            className={isActive && !isCycle ? 'dep-edge-animated' : undefined}
                          />
                          {e.weight > 1 && (isActive || !dimmed) && (
                            <g transform={`translate(${lx}, ${ly})`}>
                              <rect
                                x={-14}
                                y={-8}
                                width={28}
                                height={16}
                                rx="4"
                                fill={isDark ? '#0B1120' : '#FFFFFF'}
                                stroke={stroke}
                                strokeWidth="0.9"
                              />
                              <text
                                textAnchor="middle"
                                y="3"
                                fontSize="9"
                                fontWeight="600"
                                className="font-mono tabular-nums"
                                fill={isDark ? '#E2E8F0' : '#0F172A'}
                              >
                                ×{e.weight}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}

                  {/* Crisp Card Nodes */}
                  {filtered.nodes.map((n) => {
                    const pt = positions[n.id];
                    if (!pt) return null;

                    const meta = ROLE_META[n.role];
                    const isSelected = selectedId === n.id;
                    const isHovered = hoveredId === n.id;
                    const isIn = trace?.upstreamNodes.has(n.id) ?? false;
                    const isOut = trace?.downstreamNodes.has(n.id) ?? false;
                    const isMatch = searchMatches === null || searchMatches.has(n.id);
                    const dimmed =
                      !isMatch ||
                      (trace !== null && n.id !== activeFocusId && !isIn && !isOut);

                    const borderColor = isSelected
                      ? isDark
                        ? '#60A5FA'
                        : '#1D4ED8'
                      : n.inCycle && (cyclesOnly || isHovered)
                        ? '#DC2626'
                        : isOut
                          ? isDark
                            ? '#60A5FA'
                            : '#2563EB'
                          : isIn
                            ? isDark
                              ? '#2DD4BF'
                              : '#0D9488'
                            : isDark
                              ? '#334155'
                              : '#CBD5E1';

                    const badgeColor = n.inCycle ? '#DC2626' : meta.dot;

                    return (
                      <g
                        key={n.id}
                        data-dep-node="true"
                        transform={`translate(${pt.x - n.w / 2}, ${pt.y - n.h / 2})`}
                        className="cursor-pointer"
                        style={{ opacity: dimmed ? 0.22 : 1, transition: 'opacity 150ms ease' }}
                        onMouseEnter={() => setHoveredId(n.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelectedId(n.id);
                          dragNodeRef.current = {
                            id: n.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: pt.x,
                            origY: pt.y,
                          };
                        }}
                      >
                        {/* Outer focus halo when selected or search-matched */}
                        {(isSelected || (searchMatches !== null && isMatch)) && (
                          <rect
                            x={-3}
                            y={-3}
                            width={n.w + 6}
                            height={n.h + 6}
                            rx="11"
                            fill="none"
                            stroke={isSelected ? (isDark ? '#60A5FA' : '#2563EB') : '#F59E0B'}
                            strokeWidth={isSelected ? 1.5 : 1.5}
                            opacity={0.5}
                          />
                        )}

                        <rect
                          width={n.w}
                          height={n.h}
                          rx="8"
                          fill={
                            isSelected
                              ? isDark
                                ? '#172554'
                                : '#EFF6FF'
                              : isDark
                                ? '#111827'
                                : '#FFFFFF'
                          }
                          stroke={borderColor}
                          strokeWidth={isSelected || isHovered || isIn || isOut ? 1.75 : 1}
                        />

                        {/* Role dot */}
                        <circle cx="12" cy="17" r="4" fill={badgeColor} />

                        {/* Filename / Folder name */}
                        <text
                          x="22"
                          y="20.5"
                          fontSize="11.5"
                          fontWeight="600"
                          className="font-mono pointer-events-none"
                          fill={isDark ? '#F1F5F9' : '#0F172A'}
                        >
                          {truncateMiddle(n.label, groupMode === 'folders' ? 19 : 18)}
                        </text>

                        {/* Folder / count sublabel */}
                        <text
                          x="12"
                          y="37"
                          fontSize="9.5"
                          className="font-mono pointer-events-none"
                          fill={isDark ? '#94A3B8' : '#64748B'}
                        >
                          {truncateStart(n.sublabel, 14)}
                        </text>

                        {/* Compact in / out counters */}
                        <text
                          x={n.w - 10}
                          y="37"
                          textAnchor="end"
                          fontSize="9"
                          className="font-mono tabular-nums pointer-events-none"
                          fill={isDark ? '#94A3B8' : '#64748B'}
                        >
                          {n.degreeIn}↓ {n.degreeOut}↑
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>

              {/* Interactive Minimap */}
              <div className="hidden sm:block absolute bottom-3 right-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur p-1.5 shadow-sm">
                <svg
                  width={minimap.mw}
                  height={minimap.mh}
                  onClick={handleMinimapClick}
                  className="block cursor-pointer"
                  aria-label="Graph minimap — click to jump camera"
                >
                  {filtered.nodes.map((n) => {
                    const pt = positions[n.id];
                    if (!pt) return null;
                    const mx = minimap.ox + (pt.x - worldBounds.minX) * minimap.scale;
                    const my = minimap.oy + (pt.y - worldBounds.minY) * minimap.scale;
                    const active = selectedId === n.id;
                    return (
                      <rect
                        key={n.id}
                        x={mx - (active ? 3 : 2)}
                        y={my - 1.5}
                        width={active ? 6 : 4}
                        height={3}
                        rx="1"
                        fill={
                          active
                            ? '#2563EB'
                            : n.inCycle
                              ? '#DC2626'
                              : isDark
                                ? '#64748B'
                                : '#94A3B8'
                        }
                      />
                    );
                  })}
                  <rect
                    x={minimap.vx}
                    y={minimap.vy}
                    width={Math.max(8, minimap.vw)}
                    height={Math.max(8, minimap.vh)}
                    rx="2"
                    fill="rgba(37,99,235,0.08)"
                    stroke="#2563EB"
                    strokeWidth="1"
                  />
                </svg>
              </div>

              {/* Compact Bottom-Left Hint */}
              <div className="pointer-events-none absolute bottom-3 left-3 text-[11px] text-slate-500 dark:text-slate-400 bg-white/80 dark:bg-slate-900/80 backdrop-blur px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800">
                Scroll to zoom · Drag card or canvas · Press 0 to fit
              </div>
            </>
          )}
        </div>

        {/* Right Node Inspector */}
        <aside className="xl:col-span-3 bg-white dark:bg-[#0E1525] p-5 overflow-y-auto max-h-[640px] xl:max-h-full space-y-5">
          {selectedNode ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    {groupMode === 'folders' ? (
                      <FolderGit2 className="w-3.5 h-3.5" />
                    ) : (
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: selectedNode.inCycle ? '#DC2626' : ROLE_META[selectedNode.role].dot }}
                      />
                    )}
                    <span>{groupMode === 'folders' ? 'Directory' : ROLE_META[selectedNode.role].label}</span>
                    {selectedNode.inCycle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-red-600 dark:text-red-400 font-medium">Cycle</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={copySelectedPath}
                    aria-label="Copy path"
                    title="Copy path"
                    className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedPath ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <h3 className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-50 break-all">
                  {selectedNode.id}
                </h3>

                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                  {groupMode === 'folders' ? (
                    <span>{selectedNode.fileCount} files</span>
                  ) : (
                    <span>{selectedNode.lineCount} lines</span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(selectedNode.sizeBytes)}</span>
                </div>

                {/* Directional Metrics Strip */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                    <div className="flex items-center gap-1 text-[11px] text-teal-700 dark:text-teal-400">
                      <ArrowDownLeft className="w-3 h-3" />
                      <span>Imported by</span>
                    </div>
                    <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                      {selectedIncoming.length}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                    <div className="flex items-center gap-1 text-[11px] text-blue-700 dark:text-blue-400">
                      <ArrowUpRight className="w-3 h-3" />
                      <span>Imports</span>
                    </div>
                    <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                      {selectedOutgoing.length}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setIsolateSelected((v) => !v)}
                  className={`w-full h-9 inline-flex items-center justify-center gap-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    isolateSelected
                      ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Focus className="w-3.5 h-3.5" />
                  <span>{isolateSelected ? 'Show full graph' : 'Isolate dependency chain'}</span>
                </button>

                {groupMode === 'files' && (
                  <button
                    type="button"
                    onClick={() => onInspectFile(selectedNode.id)}
                    className="w-full h-9 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Inspect source code</span>
                  </button>
                )}
              </div>

              {groupMode === 'folders' && folderFiles.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Files in folder ({folderFiles.length})
                  </div>
                  <div className="space-y-1 max-h-44 overflow-y-auto">
                    {folderFiles.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onInspectFile(f.id)}
                        className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <code className="font-mono text-slate-800 dark:text-slate-200 truncate">{f.label}</code>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                          {f.importedByCount}↓
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
                    Imported by ({selectedIncoming.length})
                  </div>
                  {selectedIncoming.length === 0 ? (
                    <p className="text-xs text-slate-400">No internal dependents</p>
                  ) : (
                    <div className="space-y-1 max-h-44 overflow-y-auto">
                      {selectedIncoming.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => focusNode(e.source)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left bg-slate-50 dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                        >
                          <code className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                            {e.source}
                          </code>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {e.weight > 1 ? `×${e.weight}` : e.kind ? KIND_LABELS[e.kind] : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    Imports ({selectedOutgoing.length})
                  </div>
                  {selectedOutgoing.length === 0 ? (
                    <p className="text-xs text-slate-400">No internal imports</p>
                  ) : (
                    <div className="space-y-1 max-h-44 overflow-y-auto">
                      {selectedOutgoing.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => focusNode(e.target)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left bg-slate-50 dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors cursor-pointer"
                        >
                          <code className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                            {e.target}
                          </code>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {e.weight > 1 ? `×${e.weight}` : e.kind ? KIND_LABELS[e.kind] : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="text-sm text-slate-500 dark:text-slate-400 py-8 space-y-2">
              <p className="font-medium text-slate-700 dark:text-slate-200">Select a module</p>
              <p className="text-xs leading-relaxed">
                Click any card to trace incoming dependents in teal and outgoing dependencies in blue. Press Isolate to focus solely on that file&apos;s chain.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
