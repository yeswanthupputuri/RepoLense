import { useEffect, useState } from 'react';

interface ArchBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle: string;
  description: string;
  accent: string;
  tier: string;
}

interface ArchLink {
  from: string;
  to: string;
  label: string;
}

const ARCH_BOXES: ArchBox[] = [
  {
    id: 'ui',
    x: 138,
    y: 20,
    w: 196,
    h: 54,
    title: 'Web Client',
    subtitle: 'React · SVG · PDF Export',
    description:
      'Interactive overview, architecture map, file dependency graph, security report, and source file viewer.',
    accent: '#1D4ED8',
    tier: 'Interface',
  },
  {
    id: 'server',
    x: 138,
    y: 112,
    w: 196,
    h: 54,
    title: 'API Server',
    subtitle: 'Node.js · Express',
    description:
      'Validates repository URLs, handles in-memory ZIP extraction, caches results, and coordinates scans and analysis.',
    accent: '#0F766E',
    tier: 'Orchestrator',
  },
  {
    id: 'github',
    x: 12,
    y: 210,
    w: 106,
    h: 56,
    title: 'Source',
    subtitle: 'GitHub / ZIP',
    description:
      'Fetches public GitHub repositories or safely extracts uploaded .zip archives in memory.',
    accent: '#475569',
    tier: 'Engine',
  },
  {
    id: 'parser',
    x: 126,
    y: 210,
    w: 106,
    h: 56,
    title: 'Parser',
    subtitle: 'Import Graph',
    description:
      'Statically resolves multi-language imports, path aliases, external packages, and circular dependencies.',
    accent: '#4338CA',
    tier: 'Engine',
  },
  {
    id: 'security',
    x: 240,
    y: 210,
    w: 106,
    h: 56,
    title: 'Security',
    subtitle: 'OSV · Secrets',
    description:
      'Checks code patterns, redacted secret leaks, and live OSV dependency advisories with zero AI token usage.',
    accent: '#B45309',
    tier: 'Engine',
  },
  {
    id: 'ai',
    x: 354,
    y: 210,
    w: 106,
    h: 56,
    title: 'Synthesis',
    subtitle: 'Briefing · Map',
    description:
      'Synthesizes the executive overview, technology stack summary, and layered architecture diagram.',
    accent: '#15803D',
    tier: 'Engine',
  },
];

const ARCH_LINKS: ArchLink[] = [
  { from: 'ui', to: 'server', label: 'REST API' },
  { from: 'server', to: 'github', label: 'Fetch' },
  { from: 'server', to: 'parser', label: 'Parse' },
  { from: 'server', to: 'security', label: 'Scan' },
  { from: 'server', to: 'ai', label: 'Analyze' },
];

const CYCLE_ORDER = ['github', 'parser', 'security', 'ai', 'server', 'ui'];

interface InteractiveBlueprintProps {
  isDark: boolean;
}

export function InteractiveBlueprint({ isDark }: InteractiveBlueprintProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [cycleIndex, setCycleIndex] = useState(0);

  useEffect(() => {
    if (hovered !== null || pinned !== null) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setCycleIndex((idx) => (idx + 1) % CYCLE_ORDER.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [hovered, pinned]);

  const activeId = hovered ?? pinned ?? CYCLE_ORDER[cycleIndex];
  const isManual = hovered !== null || pinned !== null;
  const activeBox = ARCH_BOXES.find((b) => b.id === activeId) ?? ARCH_BOXES[0];
  const boxById = (id: string) => ARCH_BOXES.find((b) => b.id === id)!;

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#0D1424] shadow-[0_24px_60px_-28px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_60px_-24px_rgba(0,0,0,0.75)] overflow-hidden transition-colors">
      {/* Clean blueprint header */}
      <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-[#0E1628] flex items-center justify-between gap-4 text-xs">
        <span className="font-display text-[13px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
          System Architecture Preview
        </span>
        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          {isManual ? activeBox.tier : 'Auto-inspecting'}
        </span>
      </div>

      {/* Interactive animated SVG diagram */}
      <div className="graph-canvas-bg px-4 py-6 relative">
        <svg
          viewBox="0 0 472 284"
          className="w-full h-auto block select-none"
          role="img"
          aria-label="RepoLens architecture connecting Web Client, API Server, Source fetcher, Import Parser, Security Scanner, and Architecture Synthesis"
        >
          <defs>
            <marker id="repo-arch-arrow" markerWidth="6.5" markerHeight="5.5" refX="5.5" refY="2.75" orient="auto">
              <polygon points="0 0, 6.5 2.75, 0 5.5" fill={isDark ? '#475569' : '#94A3B8'} />
            </marker>
            <marker id="repo-arch-arrow-active" markerWidth="6.5" markerHeight="5.5" refX="5.5" refY="2.75" orient="auto">
              <polygon points="0 0, 6.5 2.75, 0 5.5" fill={isDark ? '#60A5FA' : '#1D4ED8'} />
            </marker>
          </defs>

          {/* Subtle tier guide lines */}
          <g stroke={isDark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)'} strokeWidth="1" strokeDasharray="3 5">
            <line x1="16" y1="93" x2="456" y2="93" />
            <line x1="16" y1="188" x2="456" y2="188" />
          </g>

          {/* Edges with animated data-flow overlay */}
          {ARCH_LINKS.map((link) => {
            const s = boxById(link.from);
            const t = boxById(link.to);
            const x1 = s.x + s.w / 2;
            const y1 = s.y + s.h;
            const x2 = t.x + t.w / 2;
            const y2 = t.y - 2;

            const isActive = activeId === link.from || activeId === link.to;
            const dimmed = isManual && !isActive;

            const isVertical = Math.abs(x2 - x1) < 2;
            const d = isVertical
              ? `M ${x1} ${y1} L ${x2} ${y2}`
              : `M ${x1} ${y1} C ${x1} ${y1 + 26}, ${x2} ${y2 - 26}, ${x2} ${y2}`;

            return (
              <g
                key={`${link.from}-${link.to}`}
                style={{
                  opacity: dimmed ? 0.24 : 1,
                  transition: 'opacity 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                <path
                  d={d}
                  fill="none"
                  stroke={isActive ? (isDark ? '#3B82F6' : '#1D4ED8') : isDark ? '#334155' : '#CBD5E1'}
                  strokeWidth={isActive ? 1.8 : 1.25}
                  markerEnd={isActive ? 'url(#repo-arch-arrow-active)' : 'url(#repo-arch-arrow)'}
                />
                {isActive && (
                  <path
                    d={d}
                    fill="none"
                    stroke={isDark ? '#93C5FD' : '#60A5FA'}
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    className="blueprint-flow-line"
                  />
                )}
                {isVertical && (
                  <g>
                    <rect
                      x={x1 + 10}
                      y={(y1 + y2) / 2 - 8}
                      width="56"
                      height="16"
                      rx="4"
                      fill={isDark ? '#0B1120' : '#F8FAFC'}
                      stroke={isActive ? (isDark ? '#1E3A8A' : '#BFDBFE') : 'transparent'}
                      strokeWidth="1"
                    />
                    <text
                      x={x1 + 38}
                      y={(y1 + y2) / 2 + 3.2}
                      textAnchor="middle"
                      fontSize="9"
                      className="font-mono"
                      fill={isActive ? (isDark ? '#93C5FD' : '#1D4ED8') : isDark ? '#94A3B8' : '#64748B'}
                    >
                      {link.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Component Boxes */}
          {ARCH_BOXES.map((box) => {
            const isSelected = activeId === box.id;
            const isNeighbor = ARCH_LINKS.some(
              (l) =>
                (l.from === activeId && l.to === box.id) ||
                (l.to === activeId && l.from === box.id)
            );
            const dimmed = isManual && !isSelected && !isNeighbor;

            return (
              <g
                key={box.id}
                transform={`translate(${box.x}, ${box.y})`}
                onMouseEnter={() => setHovered(box.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setPinned((cur) => (cur === box.id ? null : box.id))}
                className="cursor-pointer"
                style={{
                  opacity: dimmed ? 0.42 : 1,
                  transition: 'opacity 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                {isSelected && (
                  <rect
                    x="-3"
                    y="-3"
                    width={box.w + 6}
                    height={box.h + 6}
                    rx="11"
                    fill="none"
                    stroke={box.accent}
                    strokeOpacity={isDark ? 0.45 : 0.25}
                    strokeWidth="2"
                  />
                )}
                <rect
                  width={box.w}
                  height={box.h}
                  rx="9"
                  fill={isDark ? (isSelected ? '#151E32' : '#111827') : '#FFFFFF'}
                  stroke={isSelected ? box.accent : isDark ? '#334155' : '#CBD5E1'}
                  strokeWidth={isSelected ? 1.7 : 1}
                />
                {/* Crisp top color indicator */}
                <rect
                  x="12"
                  y="14"
                  width="8"
                  height="8"
                  rx="2.5"
                  fill={box.accent}
                />
                <text
                  x="26"
                  y="22.5"
                  fontSize="11.5"
                  fontWeight="600"
                  className="font-display"
                  fill={isDark ? '#F1F5F9' : '#0F172A'}
                >
                  {box.title}
                </text>
                <text
                  x="12"
                  y="41.5"
                  fontSize="8.8"
                  className="font-mono"
                  fill={isDark ? '#94A3B8' : '#64748B'}
                >
                  {box.subtitle}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Live node inspector strip */}
      <div className="px-5 py-3.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-[#0E1628] min-h-[60px] flex flex-col justify-center gap-2">
        <div key={activeBox.id} className="animate-fade-in text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <span className="font-display font-semibold text-slate-900 dark:text-slate-50">
            {activeBox.title}
          </span>
          <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span>{activeBox.description}</span>
        </div>

        {/* Clickable step bar for manual switching */}
        <div className="flex items-center gap-1.5" role="group" aria-label="Select architecture component">
          {ARCH_BOXES.map((box) => {
            const selected = activeId === box.id;
            return (
              <button
                key={box.id}
                type="button"
                onClick={() => setPinned((cur) => (cur === box.id ? null : box.id))}
                aria-label={`Inspect ${box.title}`}
                className={`h-1 rounded-full transition-all duration-300 cursor-pointer ${
                  selected
                    ? 'w-7 bg-blue-700 dark:bg-blue-400'
                    : 'w-2.5 bg-slate-300/80 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-500'
                }`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
