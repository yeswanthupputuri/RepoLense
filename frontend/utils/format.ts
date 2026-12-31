import type { ArchitectureSpec, FileRole } from '../../shared/types/repo';

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return num.toLocaleString();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeDate(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo < 12) return `${diffMo}mo ago`;
  return `${Math.floor(diffMo / 12)}y ago`;
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const ROLE_META: Record<
  FileRole,
  { label: string; dot: string; fillLight: string; strokeLight: string; fillDark: string; strokeDark: string; textHex: string }
> = {
  entry: {
    label: 'Entry',
    dot: '#1D4ED8',
    fillLight: '#EFF6FF',
    strokeLight: '#93C5FD',
    fillDark: '#172554',
    strokeDark: '#3B82F6',
    textHex: '#1D4ED8',
  },
  ui: {
    label: 'UI / View',
    dot: '#0284C7',
    fillLight: '#F0F9FF',
    strokeLight: '#7DD3FC',
    fillDark: '#0C4A6E',
    strokeDark: '#38BDF8',
    textHex: '#0284C7',
  },
  api: {
    label: 'API / Route',
    dot: '#0F766E',
    fillLight: '#F0FDFA',
    strokeLight: '#5EEAD4',
    fillDark: '#134E4A',
    strokeDark: '#2DD4BF',
    textHex: '#0F766E',
  },
  service: {
    label: 'Service / Core',
    dot: '#4338CA',
    fillLight: '#EEF2FF',
    strokeLight: '#A5B4FC',
    fillDark: '#1E1B4B',
    strokeDark: '#818CF8',
    textHex: '#4338CA',
  },
  state: {
    label: 'State',
    dot: '#B45309',
    fillLight: '#FFFBEB',
    strokeLight: '#FCD34D',
    fillDark: '#451A03',
    strokeDark: '#F59E0B',
    textHex: '#B45309',
  },
  data: {
    label: 'Data / Schema',
    dot: '#15803D',
    fillLight: '#F0FDF4',
    strokeLight: '#86EFAC',
    fillDark: '#14532D',
    strokeDark: '#4ADE80',
    textHex: '#15803D',
  },
  util: {
    label: 'Utility',
    dot: '#475569',
    fillLight: '#F8FAFC',
    strokeLight: '#CBD5E1',
    fillDark: '#1E293B',
    strokeDark: '#64748B',
    textHex: '#475569',
  },
  config: {
    label: 'Config',
    dot: '#64748B',
    fillLight: '#F1F5F9',
    strokeLight: '#CBD5E1',
    fillDark: '#1E293B',
    strokeDark: '#475569',
    textHex: '#64748B',
  },
  style: {
    label: 'Style',
    dot: '#BE185D',
    fillLight: '#FDF2F8',
    strokeLight: '#F9A8D4',
    fillDark: '#500724',
    strokeDark: '#F472B6',
    textHex: '#BE185D',
  },
  test: {
    label: 'Test',
    dot: '#7C3AED',
    fillLight: '#F5F3FF',
    strokeLight: '#C4B5FD',
    fillDark: '#2E1065',
    strokeDark: '#A78BFA',
    textHex: '#7C3AED',
  },
  module: {
    label: 'Module',
    dot: '#334155',
    fillLight: '#FFFFFF',
    strokeLight: '#CBD5E1',
    fillDark: '#1E293B',
    strokeDark: '#475569',
    textHex: '#334155',
  },
};

export const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#3178C6',
  TSX: '#2563EB',
  JavaScript: '#EAB308',
  JSX: '#CA8A04',
  Python: '#3572A5',
  Go: '#00ADD8',
  Rust: '#DEA584',
  Java: '#B07219',
  Kotlin: '#A97BFF',
  Ruby: '#CC342D',
  PHP: '#4F5D95',
  'C#': '#178600',
  'C++': '#F34B7D',
  C: '#555555',
  Vue: '#41B883',
  Svelte: '#FF3E00',
  CSS: '#563D7C',
  SCSS: '#C6538C',
  HTML: '#E34C26',
  Shell: '#89E051',
  Dockerfile: '#384D54',
};

export function generateMermaidFromArchitecture(spec: ArchitectureSpec): string {
  const safeId = (id: string) => id.replace(/[^A-Za-z0-9_]/g, '_');
  const safeLabel = (text: string) => text.replace(/"/g, "'").replace(/\n/g, ' ');

  const lines: string[] = ['flowchart TB'];
  const layers = [...spec.layers].sort((a, b) => a.order - b.order);

  for (const layer of layers) {
    lines.push(`  subgraph ${safeId(layer.id)}["${safeLabel(layer.label)}"]`);
    const layerNodes = spec.nodes.filter((n) => n.layerId === layer.id);
    for (const node of layerNodes) {
      lines.push(`    ${safeId(node.id)}["${safeLabel(node.label)}"]`);
    }
    lines.push('  end');
  }

  lines.push('');
  for (const edge of spec.edges) {
    const label = edge.label ? `|"${safeLabel(edge.label)}"|` : '';
    lines.push(`  ${safeId(edge.source)} -->${label} ${safeId(edge.target)}`);
  }

  return lines.join('\n');
}

export interface SvgExportOptions {
  /** Override viewBox as "x y width height" so full un-cropped content is exported. */
  viewBox?: { x: number; y: number; w: number; h: number };
  /** Background color filled behind the diagram. Defaults to #FFFFFF (or #0B1120 if dark). */
  backgroundColor?: string;
  /** Reset transform on the first top-level <g> (removes interactive pan/zoom). */
  resetRootTransform?: boolean;
  /** Remove opacity dimming from nodes and edges so the complete diagram is crisp. */
  resetDimming?: boolean;
  /** Base stroke color for un-highlighted edges when resetting dimming. */
  defaultEdgeOpacity?: number;
  /** Explicit pixel width/height fallback when rasterizing to PNG. */
  isDark?: boolean;
}

const MONO_FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
const SANS_FONT_STACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function prepareCleanSvgClone(
  svgEl: SVGSVGElement,
  options: SvgExportOptions = {}
): { serialized: string; width: number; height: number } {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

  // Determine natural viewBox
  let vb = options.viewBox;
  if (!vb) {
    const rawVb = clone.getAttribute('viewBox');
    if (rawVb) {
      const parts = rawVb.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
        vb = { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
      }
    }
  }
  if (!vb) {
    const w = Number(clone.getAttribute('width')) || svgEl.getBoundingClientRect().width || 1000;
    const h = Number(clone.getAttribute('height')) || svgEl.getBoundingClientRect().height || 640;
    vb = { x: 0, y: 0, w, h };
  }

  const width = Math.max(200, Math.ceil(vb.w));
  const height = Math.max(150, Math.ceil(vb.h));

  clone.setAttribute('viewBox', `${vb.x} ${vb.y} ${width} ${height}`);
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.removeAttribute('class');
  clone.setAttribute('style', `font-family: ${SANS_FONT_STACK};`);

  // Remove interactive pan/zoom transform on the primary wrapper <g>
  if (options.resetRootTransform !== false) {
    const rootGroups = Array.from(clone.children).filter((el) => el.tagName.toLowerCase() === 'g');
    if (rootGroups[0]) {
      rootGroups[0].removeAttribute('transform');
    }
  }

  // Inline font families & strip interactive opacity dimming / animations so full diagram is vivid
  const resetDim = options.resetDimming !== false;
  clone.querySelectorAll('text').forEach((t) => {
    const cls = t.getAttribute('class') ?? '';
    if (cls.includes('font-mono')) {
      t.setAttribute('font-family', MONO_FONT_STACK);
    } else if (!t.getAttribute('font-family')) {
      t.setAttribute('font-family', SANS_FONT_STACK);
    }
  });

  if (resetDim) {
    clone.querySelectorAll<SVGElement>('[style]').forEach((el) => {
      if (el.style.opacity && Number.parseFloat(el.style.opacity) < 1) {
        const isEdgeGroup = el.querySelector('path[marker-end]') !== null;
        el.style.opacity = String(isEdgeGroup ? (options.defaultEdgeOpacity ?? 0.85) : 1);
      }
      if (el.style.transition) {
        el.style.transition = '';
      }
    });
    clone.querySelectorAll('.dep-edge-animated').forEach((el) => {
      el.classList.remove('dep-edge-animated');
    });
  }

  // Strip UI-only helper classes so standalone SVG viewers render cleanly
  clone.querySelectorAll('[class]').forEach((el) => {
    el.removeAttribute('class');
  });

  // Insert solid background rect covering full viewBox
  const bgColor = options.backgroundColor ?? (options.isDark ? '#0B1120' : '#FFFFFF');
  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('x', String(vb.x));
  bgRect.setAttribute('y', String(vb.y));
  bgRect.setAttribute('width', String(width));
  bgRect.setAttribute('height', String(height));
  bgRect.setAttribute('fill', bgColor);
  const defs = clone.querySelector('defs');
  if (defs && defs.nextSibling) {
    clone.insertBefore(bgRect, defs.nextSibling);
  } else {
    clone.insertBefore(bgRect, clone.firstChild);
  }

  const serializer = new XMLSerializer();
  return { serialized: serializer.serializeToString(clone), width, height };
}

export function downloadSvgElement(
  svgEl: SVGSVGElement | null,
  filename: string,
  options: SvgExportOptions = {}
): void {
  if (!svgEl) return;
  const { serialized } = prepareCleanSvgClone(svgEl, options);
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadSvgAsPng(
  svgEl: SVGSVGElement | null,
  filename: string,
  options: SvgExportOptions = {}
): Promise<void> {
  if (!svgEl) return Promise.resolve();
  const { serialized, width, height } = prepareCleanSvgClone(svgEl, options);
  const maxDim = 4200;
  const scale = Math.min(2, maxDim / Math.max(width, height, 1));
  const bgColor = options.backgroundColor ?? (options.isDark ? '#0B1120' : '#FFFFFF');

  return new Promise((resolve, reject) => {
    const img = new Image();
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((pngBlob) => {
          URL.revokeObjectURL(url);
          if (!pngBlob) {
            reject(new Error('Could not encode PNG image.'));
            return;
          }
          const dlUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(dlUrl);
          resolve();
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not render PNG image from diagram.'));
    };

    img.src = url;
  });
}
