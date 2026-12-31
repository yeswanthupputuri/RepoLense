import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Clock,
  FileArchive,
  FileText,
  GitBranch,
  Layers,
  Moon,
  Network,
  ShieldAlert,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { RecentRepoSummary } from '../../shared/types/repo';
import { formatBytes, formatCompactNumber, formatRelativeDate } from '../utils/format';
import { InteractiveBlueprint } from './InteractiveBlueprint';
import { RepoLensLogo } from './RepoLensLogo';
import { TechIcon } from './TechIcon';

const MAX_ZIP_BYTES = 25 * 1024 * 1024;

interface LandingViewProps {
  onAnalyze: (url: string) => void;
  onAnalyzeZip: (file: File) => void;
  error: string | null;
  recentRepos: RecentRepoSummary[];
  onClearHistory: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const HIGHLIGHTS = [
  { label: 'Input', value: 'GitHub URLs & ZIP archives' },
  { label: 'Import Graphs', value: '12+ language parsers' },
  { label: 'Security', value: 'OSV, static code & secrets' },
  { label: 'Exports', value: 'SVG, PNG & A4 PDF reports' },
];

const SUPPORTED_STACKS = [
  { name: 'TypeScript', category: 'Language' },
  { name: 'JavaScript', category: 'Language' },
  { name: 'Python', category: 'Language' },
  { name: 'Go', category: 'Language' },
  { name: 'Rust', category: 'Language' },
  { name: 'Java', category: 'Language' },
  { name: 'PHP', category: 'Language' },
  { name: 'Ruby', category: 'Language' },
  { name: 'C++', category: 'Language' },
  { name: 'C#', category: 'Language' },
  { name: 'React', category: 'Frontend' },
  { name: 'Node.js', category: 'Backend' },
  { name: 'Express', category: 'Backend' },
  { name: 'FastAPI', category: 'Backend' },
  { name: 'Next.js', category: 'Frontend' },
  { name: 'PostgreSQL', category: 'Database' },
  { name: 'Docker', category: 'DevOps' },
  { name: 'npm', category: 'Tooling' },
];

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Load source & metadata',
    short: 'GitHub API or in-memory ZIP',
    body: 'Reads repository metadata, language breakdown, package manifests, README, and prioritized source files from any public GitHub URL or uploaded .zip archive.',
    outputs: ['Repository metadata', 'File tree & manifests', 'Prioritized source files'],
  },
  {
    num: '02',
    title: 'Parse imports & scan security',
    short: 'Deterministic static engines',
    body: 'Resolves internal import paths, path aliases, and circular dependencies across languages while running on-demand code checks, redacted secret detection, and live OSV lookups.',
    outputs: ['Directed import graph', 'Circular dependency groups', 'Severity-ranked findings'],
  },
  {
    num: '03',
    title: 'Explore diagrams & export',
    short: 'Interactive maps & A4 PDF',
    body: 'Synthesizes a concise executive briefing and layered architecture diagram with flow highlighting, Mermaid source, high-resolution SVG/PNG exports, and print-ready PDF reports.',
    outputs: ['Layered architecture map', 'SVG & PNG snapshots', 'Classic A4 PDF report'],
  },
];

function RevealSection({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof window === 'undefined' ||
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`reveal-section ${visible ? 'is-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

function MiniArchitectureVisual({ isDark }: { isDark: boolean }) {
  return (
    <div className="mt-6 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#09101E] p-4 overflow-hidden">
      <svg viewBox="0 0 420 148" className="w-full h-auto block" aria-hidden="true">
        {/* Horizontal tier lines */}
        <line x1="12" y1="50" x2="408" y2="50" stroke={isDark ? '#1E293B' : '#E2E8F0'} strokeDasharray="3 4" />
        <line x1="12" y1="98" x2="408" y2="98" stroke={isDark ? '#1E293B' : '#E2E8F0'} strokeDasharray="3 4" />

        {/* Connectors */}
        {[
          'M 122 36 C 122 52, 210 46, 210 62',
          'M 298 36 C 298 52, 210 46, 210 62',
          'M 210 88 C 210 102, 86 98, 86 112',
          'M 210 88 L 210 112',
          'M 210 88 C 210 102, 334 98, 334 112',
        ].map((d, i) => (
          <g key={i}>
            <path d={d} fill="none" stroke={isDark ? '#334155' : '#CBD5E1'} strokeWidth="1.25" />
            <path
              d={d}
              fill="none"
              stroke={isDark ? '#60A5FA' : '#2563EB'}
              strokeWidth="1.6"
              strokeLinecap="round"
              className="blueprint-flow-line"
              style={{ animationDelay: `${i * 180}ms` }}
            />
          </g>
        ))}

        {/* Top tier */}
        {[
          { x: 64, y: 10, w: 116, label: 'Web Client', sub: 'React · UI' },
          { x: 240, y: 10, w: 116, label: 'CLI / SDK', sub: 'TypeScript' },
        ].map((n) => (
          <g key={n.label} transform={`translate(${n.x}, ${n.y})`}>
            <rect width={n.w} height="26" rx="6" fill={isDark ? '#111A2E' : '#FFFFFF'} stroke={isDark ? '#334155' : '#CBD5E1'} />
            <rect x="8" y="9" width="6" height="6" rx="1.5" fill="#2563EB" />
            <text x="19" y="16.5" fontSize="9.5" fontWeight="600" className="font-display" fill={isDark ? '#E2E8F0' : '#0F172A'}>{n.label}</text>
            <text x={n.w - 8} y="16.5" textAnchor="end" fontSize="7.5" className="font-mono" fill={isDark ? '#64748B' : '#94A3B8'}>{n.sub}</text>
          </g>
        ))}

        {/* Middle tier */}
        <g transform="translate(132, 62)">
          <rect width="156" height="26" rx="6" fill={isDark ? '#142038' : '#EFF6FF'} stroke={isDark ? '#2563EB' : '#93C5FD'} />
          <rect x="8" y="9" width="6" height="6" rx="1.5" fill="#0F766E" />
          <text x="19" y="16.5" fontSize="9.5" fontWeight="600" className="font-display" fill={isDark ? '#F1F5F9' : '#1E3A8A'}>API Gateway &amp; Services</text>
        </g>

        {/* Bottom tier */}
        {[
          { x: 30, y: 112, label: 'PostgreSQL', color: '#4338CA' },
          { x: 154, y: 112, label: 'Cache Store', color: '#0284C7' },
          { x: 278, y: 112, label: 'Job Workers', color: '#059669' },
        ].map((n) => (
          <g key={n.label} transform={`translate(${n.x}, ${n.y})`}>
            <rect width="112" height="26" rx="6" fill={isDark ? '#111A2E' : '#FFFFFF'} stroke={isDark ? '#334155' : '#CBD5E1'} />
            <rect x="8" y="9" width="6" height="6" rx="1.5" fill={n.color} />
            <text x="19" y="16.5" fontSize="9.2" fontWeight="600" className="font-display" fill={isDark ? '#E2E8F0' : '#0F172A'}>{n.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function MiniDependencyVisual({ isDark }: { isDark: boolean }) {
  const nodes = [
    { x: 52, y: 40, label: 'main.ts', c: '#2563EB' },
    { x: 146, y: 28, label: 'router.ts', c: '#4338CA' },
    { x: 146, y: 74, label: 'auth.ts', c: '#0F766E' },
    { x: 242, y: 50, label: 'client.ts', c: '#0284C7' },
    { x: 146, y: 120, label: 'schema.ts', c: '#64748B' },
    { x: 52, y: 102, label: 'config.ts', c: '#64748B' },
  ];
  const edges = [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 3],
    [2, 4],
    [5, 2],
    [5, 4],
  ];

  return (
    <div className="mt-6 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#09101E] p-4 overflow-hidden">
      <svg viewBox="0 0 296 148" className="w-full h-auto block" aria-hidden="true">
        {edges.map(([a, b], i) => {
          const s = nodes[a];
          const t = nodes[b];
          const d = `M ${s.x} ${s.y} L ${t.x} ${t.y}`;
          return (
            <g key={i}>
              <path d={d} stroke={isDark ? '#334155' : '#CBD5E1'} strokeWidth="1.2" />
              <path
                d={d}
                stroke={isDark ? '#818CF8' : '#4338CA'}
                strokeWidth="1.4"
                strokeLinecap="round"
                className="blueprint-flow-line"
                style={{ animationDelay: `${i * 220}ms` }}
              />
            </g>
          );
        })}

        {nodes.map((n) => (
          <g key={n.label} transform={`translate(${n.x - 32}, ${n.y - 12})`} className="transition-transform duration-300 group-hover:scale-[1.03]">
            <rect
              width="64"
              height="24"
              rx="6"
              fill={isDark ? '#111A2E' : '#FFFFFF'}
              stroke={isDark ? '#334155' : '#CBD5E1'}
            />
            <circle cx="9" cy="12" r="2.8" fill={n.c} />
            <text x="16" y="15" fontSize="8" className="font-mono" fill={isDark ? '#E2E8F0' : '#0F172A'}>
              {n.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function MiniSecurityVisual() {
  const rows = [
    { label: 'OSV advisories', detail: '10 ecosystems', width: '78%', color: 'bg-amber-500/85 dark:bg-amber-400/85' },
    { label: 'Static patterns', detail: 'Multi-language', width: '62%', color: 'bg-blue-600/85 dark:bg-blue-400/85' },
    { label: 'Secret scanning', detail: 'Redacted output', width: '44%', color: 'bg-teal-600/85 dark:bg-teal-400/85' },
  ];

  return (
    <div className="mt-6 relative rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#09101E] p-4 overflow-hidden">
      {/* Subtle sweeping scanner sheen on hover */}
      <div
        aria-hidden="true"
        className="scan-sweep-bar pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-amber-400/12 to-transparent opacity-0"
      />
      <div className="space-y-3.5 relative">
        {rows.map((row) => (
          <div key={row.label} className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-800 dark:text-slate-200">{row.label}</span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{row.detail}</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${row.color} transition-transform duration-500 origin-left group-hover:scale-x-105`}
                style={{ width: row.width }}
              />
            </div>
          </div>
        ))}
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
          Deterministic checks · Zero AI token usage
        </div>
      </div>
    </div>
  );
}

function MiniPdfVisual() {
  return (
    <div className="mt-6 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#09101E] px-6 pt-6 pb-0 overflow-hidden flex justify-center">
      <div className="w-full max-w-[340px] rounded-t-lg border border-b-0 border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#11192B] p-5 shadow-sm transition-transform duration-300 ease-out group-hover:-translate-y-1.5">
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="space-y-1">
            <div className="font-display text-xs font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Repository Architecture Report
            </div>
            <div className="font-mono text-[9.5px] text-slate-500 dark:text-slate-400">
              A4 Layout · Print &amp; Share Ready
            </div>
          </div>
          <span className="font-mono text-[9px] text-blue-700 dark:text-blue-400 font-semibold">PDF</span>
        </div>

        <div className="mt-3.5 space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            {['Overview', 'Tech Stack', 'Modules'].map((label) => (
              <div
                key={label}
                className="rounded border border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70 px-2 py-1.5 text-[9.5px] font-medium text-slate-700 dark:text-slate-300"
              >
                {label}
              </div>
            ))}
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="h-2 w-11/12 rounded-sm bg-slate-200/90 dark:bg-slate-700/70" />
            <div className="h-2 w-4/5 rounded-sm bg-slate-200/70 dark:bg-slate-800" />
            <div className="h-2 w-9/12 rounded-sm bg-slate-200/60 dark:bg-slate-800/80" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function LandingView({
  onAnalyze,
  onAnalyzeZip,
  error,
  recentRepos,
  onClearHistory,
  isDark,
  onToggleTheme,
}: LandingViewProps) {
  const [inputMode, setInputMode] = useState<'github' | 'zip'>('github');
  const [urlInput, setUrlInput] = useState('');
  const [selectedZip, setSelectedZip] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const validateAndSelectZip = (file: File | null | undefined) => {
    setLocalError(null);
    if (!file) return;
    const isZipName = file.name.toLowerCase().endsWith('.zip');
    const isZipMime =
      file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
    if (!isZipName && !isZipMime) {
      setSelectedZip(null);
      setLocalError('Please choose a .zip archive file.');
      return;
    }
    if (file.size === 0) {
      setSelectedZip(null);
      setLocalError('The selected ZIP file is empty.');
      return;
    }
    if (file.size > MAX_ZIP_BYTES) {
      setSelectedZip(null);
      setLocalError('ZIP archive exceeds the 25 MB upload limit.');
      return;
    }
    setSelectedZip(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    validateAndSelectZip(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    validateAndSelectZip(e.dataTransfer.files?.[0]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (inputMode === 'zip') {
      if (!selectedZip) return;
      onAnalyzeZip(selectedZip);
      return;
    }
    if (!urlInput.trim()) return;
    onAnalyze(urlInput.trim());
  };

  const focusInput = () => {
    const el = document.getElementById(inputMode === 'zip' ? 'zip-upload-trigger' : 'repo-url-input');
    el?.focus();
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const activeError = localError || error;
  const currentStep = WORKFLOW_STEPS[activeStep];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#080E1B] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#080E1B]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 group"
          >
            <RepoLensLogo
              size={30}
              className="transition-transform duration-300 group-hover:scale-105"
            />
            <span className="font-display text-[19px] font-bold tracking-[-0.025em] text-slate-950 dark:text-slate-50">
              RepoLens
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-400">
            {[
              { href: '#capabilities', label: 'Capabilities' },
              { href: '#languages', label: 'Languages' },
              { href: '#workflow', label: 'Workflow' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="relative py-1 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-full after:scale-x-0 after:origin-left after:bg-blue-700 dark:after:bg-blue-400 after:transition-transform after:duration-200 hover:after:scale-x-100"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={focusInput}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Analyze Repository
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1221]">
          {/* Subtle architectural dot grid & gentle ambient cobalt glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-65 dark:opacity-35"
            style={{
              backgroundImage: isDark
                ? 'radial-gradient(rgba(148,163,184,0.22) 1px, transparent 1px)'
                : 'radial-gradient(rgba(15,23,42,0.085) 1px, transparent 1px)',
              backgroundSize: '26px 26px',
              maskImage: 'radial-gradient(ellipse 85% 75% at 50% 35%, black 35%, transparent 100%)',
              WebkitMaskImage: 'radial-gradient(ellipse 85% 75% at 50% 35%, black 35%, transparent 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="ambient-orb pointer-events-none absolute -top-28 right-[-8%] w-[540px] h-[540px] rounded-full bg-blue-500/[0.08] dark:bg-blue-500/[0.13] blur-3xl"
          />
          <div
            aria-hidden="true"
            className="ambient-orb pointer-events-none absolute bottom-[-16%] left-[-6%] w-[400px] h-[400px] rounded-full bg-indigo-500/[0.05] dark:bg-indigo-500/[0.09] blur-3xl"
            style={{ animationDelay: '-6s' }}
          />

          <div className="relative max-w-7xl mx-auto px-6 pt-16 pb-16 lg:pt-24 lg:pb-22 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
            {/* Left column */}
            <div className="lg:col-span-6 space-y-8">
              <div className="space-y-5">
                <p className="hero-rise text-xs font-semibold tracking-[0.1em] uppercase text-blue-700 dark:text-blue-400">
                  Repository Architecture &amp; Dependency Explorer
                </p>
                <h1
                  className="hero-rise hero-delay-1 font-display font-bold tracking-[-0.035em] text-slate-950 dark:text-slate-50 leading-[1.03]"
                  style={{ fontSize: 'clamp(2.55rem, 4.6vw, 4rem)', textWrap: 'balance' }}
                >
                  Understand any codebase in{' '}
                  <span className="bg-gradient-to-r from-blue-700 via-blue-600 to-indigo-600 dark:from-blue-400 dark:via-sky-300 dark:to-indigo-400 bg-clip-text text-transparent">
                    minutes
                  </span>
                  , not days.
                </h1>
                <p className="hero-rise hero-delay-2 text-[15.5px] sm:text-[17px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Paste a public GitHub repository URL or upload a{' '}
                  <span className="font-mono text-[13.5px] text-slate-800 dark:text-slate-100">.zip</span>{' '}
                  archive to explore its layered architecture diagram, real file dependency graph, security findings, and structured PDF reports.
                </p>
              </div>

              {/* Elevated input panel */}
              <div className="hero-rise hero-delay-3 max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1628] p-4 shadow-[0_18px_44px_-22px_rgba(15,23,42,0.18)] dark:shadow-[0_20px_48px_-22px_rgba(0,0,0,0.72)] space-y-3.5 transition-shadow focus-within:border-blue-500/70 focus-within:shadow-[0_18px_48px_-20px_rgba(29,78,216,0.22)]">
                <div className="flex items-center justify-between gap-3">
                  <div
                    role="tablist"
                    aria-label="Codebase source"
                    className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inputMode === 'github'}
                      onClick={() => {
                        setInputMode('github');
                        setLocalError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                        inputMode === 'github'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>GitHub URL</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inputMode === 'zip'}
                      onClick={() => {
                        setInputMode('zip');
                        setLocalError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                        inputMode === 'zip'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload ZIP</span>
                    </button>
                  </div>

                  <span className="hidden sm:inline text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {inputMode === 'github' ? 'Public repos · No sign-in' : 'Max 25 MB · In memory'}
                  </span>
                </div>

                <form onSubmit={handleSubmit} className="space-y-2.5">
                  {inputMode === 'github' ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <GitBranch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="repo-url-input"
                          type="text"
                          value={urlInput}
                          onChange={(e) => setUrlInput(e.target.value)}
                          placeholder="https://github.com/owner/repo"
                          autoComplete="off"
                          spellCheck={false}
                          className="w-full h-11 pl-10 pr-3.5 text-sm font-mono bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/35 focus:border-blue-600 transition-shadow"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={!urlInput.trim()}
                        className="group h-11 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <span>Analyze Repo</span>
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".zip,application/zip,application/x-zip-compressed"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <div
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        className={`rounded-lg border border-dashed transition-colors ${
                          isDragging
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/80'
                        }`}
                      >
                        {selectedZip ? (
                          <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <FileArchive className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
                              <div className="min-w-0">
                                <div className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {selectedZip.name}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {formatBytes(selectedZip.size)} · Ready to extract
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                id="zip-upload-trigger"
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedZip(null);
                                  setLocalError(null);
                                }}
                                aria-label="Remove selected ZIP file"
                                className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            id="zip-upload-trigger"
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-3">
                              <Upload className="w-5 h-5 text-slate-400 shrink-0" />
                              <div>
                                <div className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                  Drop a codebase <span className="font-mono text-xs">.zip</span> here or browse
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  Up to 800 source files · Skips node_modules and binaries
                                </div>
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap shrink-0">
                              Select file
                            </span>
                          </button>
                        )}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={!selectedZip}
                          className="h-10 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <span>Analyze ZIP</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {activeError && (
                    <div role="alert" className="flex items-start gap-2 text-xs text-red-700 dark:text-red-400 pt-1">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{activeError}</span>
                    </div>
                  )}
                </form>
              </div>
            </div>

            {/* Right column: Animated interactive architecture blueprint */}
            <div className="lg:col-span-6 hero-rise hero-delay-3">
              <div className="mini-float">
                <InteractiveBlueprint isDark={isDark} />
              </div>
            </div>
          </div>

          {/* Bottom hero highlights strip */}
          <div className="relative border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-[#0A101E]">
            <div className="max-w-7xl mx-auto px-6 py-5 grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
              {HIGHLIGHTS.map((item, idx) => (
                <div
                  key={item.label}
                  className={`${idx === 0 ? 'lg:pr-7' : 'lg:px-7'} transition-colors`}
                >
                  <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
                    {item.label}
                  </div>
                  <div className="mt-1 font-display text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    {item.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Recent History */}
        {recentRepos.length > 0 && (
          <RevealSection>
            <section className="max-w-7xl mx-auto px-6 pt-16">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  <Clock className="w-4 h-4 text-slate-400" />
                  <span>Recently Analyzed</span>
                </div>
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear history</span>
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {recentRepos.map((item) => (
                  <button
                    key={item.fullName}
                    type="button"
                    onClick={() => onAnalyze(item.fullName)}
                    className="group text-left p-5 rounded-xl bg-white dark:bg-[#0E1525] border border-slate-200 dark:border-slate-800 hover:border-blue-500/70 dark:hover:border-blue-500/60 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors">
                        {item.fullName}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all shrink-0" />
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 min-h-[2rem]">
                      {item.description || 'No description provided'}
                    </p>
                    <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
                      <span>{item.language || 'Code'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatCompactNumber(item.stars)} stars</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeDate(item.analyzedAt)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </RevealSection>
        )}

        {/* Capabilities — Asymmetric Bento Showcase */}
        <section id="capabilities" className="max-w-7xl mx-auto px-6 py-24">
          <RevealSection>
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12">
              <div className="max-w-2xl space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-blue-700 dark:text-blue-400">
                  Capabilities
                </p>
                <h2
                  className="font-display text-3xl sm:text-[38px] font-bold tracking-[-0.03em] leading-[1.08] text-slate-950 dark:text-slate-50"
                  style={{ textWrap: 'balance' }}
                >
                  Everything you need to map a codebase clearly
                </h2>
              </div>
              <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
                Structured system summaries, static import parsing, deterministic security checks, and print-ready reports in one workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Architecture Bento Card */}
              <div className="group lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1322] p-7 flex flex-col justify-between transition-colors hover:border-blue-300 dark:hover:border-blue-800/80">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2.5 text-blue-700 dark:text-blue-400">
                    <Layers className="w-4.5 h-4.5" />
                    <span className="font-display text-xs font-semibold uppercase tracking-[0.08em]">
                      Architecture
                    </span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                    Layered Architecture Diagram
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    Groups services, routes, interfaces, and data layers into a collision-free interactive diagram with flow highlighting, Mermaid source, and full SVG/PNG export.
                  </p>
                </div>
                <MiniArchitectureVisual isDark={isDark} />
              </div>

              {/* Dependency Graph Bento Card */}
              <div className="group lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1322] p-7 flex flex-col justify-between transition-colors hover:border-indigo-300 dark:hover:border-indigo-800/80">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2.5 text-indigo-700 dark:text-indigo-400">
                    <Network className="w-4.5 h-4.5" />
                    <span className="font-display text-xs font-semibold uppercase tracking-[0.08em]">
                      Dependencies
                    </span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                    Real File Dependency Graph
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Statically parses imports across major languages to inspect layered, force-grouped, and radial module graphs alongside circular chains.
                  </p>
                </div>
                <MiniDependencyVisual isDark={isDark} />
              </div>

              {/* Security Bento Card */}
              <div className="group lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1322] p-7 flex flex-col justify-between transition-colors hover:border-amber-300 dark:hover:border-amber-800/70">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2.5 text-amber-700 dark:text-amber-400">
                    <ShieldAlert className="w-4.5 h-4.5" />
                    <span className="font-display text-xs font-semibold uppercase tracking-[0.08em]">
                      Security
                    </span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                    Security &amp; Dependency Scanning
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Runs deterministic static rules, redacted secret leak checks, and live OSV advisory lookups with concise severity explanations.
                  </p>
                </div>
                <MiniSecurityVisual />
              </div>

              {/* PDF Export Bento Card */}
              <div className="group lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1322] p-7 pb-0 flex flex-col justify-between transition-colors hover:border-teal-300 dark:hover:border-teal-800/80 overflow-hidden">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2.5 text-teal-700 dark:text-teal-400">
                    <FileText className="w-4.5 h-4.5" />
                    <span className="font-display text-xs font-semibold uppercase tracking-[0.08em]">
                      Reporting
                    </span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                    Structured PDF Reports
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                    Export a classic multi-page A4 briefing containing the overview, technology stack, architecture diagram, and dependency breakdown with clean pagination.
                  </p>
                </div>
                <MiniPdfVisual />
              </div>
            </div>
          </RevealSection>
        </section>

        {/* Languages & Stack Marquee */}
        <section
          id="languages"
          className="border-y border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B1221] py-14 overflow-hidden"
        >
          <RevealSection>
            <div className="max-w-7xl mx-auto px-6 mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-blue-700 dark:text-blue-400">
                  Stack Coverage
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-slate-950 dark:text-slate-50">
                  Built for every modern tech stack
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm">
                Import parsing, manifest inspection, and advisory lookups across languages and package ecosystems.
              </p>
            </div>

            <div
              className="marquee-viewport relative overflow-hidden"
              style={{
                maskImage: 'linear-gradient(to right, transparent 0%, black 8%, black 92%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 8%, black 92%, transparent 100%)',
              }}
            >
              <div className="marquee-track py-1.5">
                {[...SUPPORTED_STACKS, ...SUPPORTED_STACKS].map((stack, index) => (
                  <div
                    key={`${stack.name}-${index}`}
                    className="mx-2.5 flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#0F172A] shrink-0"
                  >
                    <TechIcon name={stack.name} category={stack.category} isDark={isDark} size="sm" />
                    <span className="font-display text-sm font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {stack.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </RevealSection>
        </section>

        {/* Interactive Workflow Pipeline */}
        <section id="workflow" className="max-w-7xl mx-auto px-6 py-24">
          <RevealSection>
            <div className="max-w-2xl space-y-3 mb-12">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-blue-700 dark:text-blue-400">
                Workflow
              </p>
              <h2 className="font-display text-3xl sm:text-[38px] font-bold tracking-[-0.03em] leading-[1.08] text-slate-950 dark:text-slate-50">
                How RepoLens works
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {WORKFLOW_STEPS.map((step, idx) => {
                const active = activeStep === idx;
                return (
                  <button
                    key={step.num}
                    type="button"
                    onMouseEnter={() => setActiveStep(idx)}
                    onClick={() => setActiveStep(idx)}
                    className={`relative text-left rounded-2xl p-6 border transition-all duration-200 cursor-pointer overflow-hidden ${
                      active
                        ? 'bg-white dark:bg-[#0E1628] border-blue-500/60 dark:border-blue-500/50 shadow-[0_14px_34px_-22px_rgba(29,78,216,0.28)]'
                        : 'bg-white/70 dark:bg-[#0B1221] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`absolute top-0 left-0 right-0 h-[2px] bg-blue-700 dark:bg-blue-400 transition-transform duration-300 origin-left ${
                        active ? 'scale-x-100' : 'scale-x-0'
                      }`}
                    />
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          active
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {step.num}.
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        {step.short}
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">
                      {step.title}
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {step.body}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Active stage output preview strip */}
            <div
              key={currentStep.num}
              className="animate-fade-in mt-5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0C1322] px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <span className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
                Stage {currentStep.num} outputs
              </span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-800 dark:text-slate-200">
                {currentStep.outputs.map((out, i) => (
                  <span key={out} className="inline-flex items-center gap-4">
                    {i > 0 && (
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                    )}
                    <span className="font-medium">{out}</span>
                  </span>
                ))}
              </div>
            </div>
          </RevealSection>
        </section>

        {/* Closing Action Band */}
        <section className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1221]">
          <RevealSection>
            <div className="max-w-7xl mx-auto px-6 py-16 flex flex-col md:flex-row md:items-center justify-between gap-8">
              <div className="space-y-2 max-w-xl">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-slate-950 dark:text-slate-50">
                  Ready to explore your next repository?
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-400">
                  Paste any public GitHub link or drop in a local ZIP archive to generate its architecture map and report.
                </p>
              </div>
              <button
                type="button"
                onClick={focusInput}
                className="group self-start md:self-auto px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Analyze a Repository</span>
                <ArrowUp className="w-4 h-4 transition-transform group-hover:-translate-y-0.5" />
              </button>
            </div>
          </RevealSection>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080E1B]">
        <div className="max-w-7xl mx-auto px-6 py-7 flex flex-col sm:flex-row items-center justify-between gap-5 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2.5">
            <RepoLensLogo size={22} />
            <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              RepoLens
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>Architecture, Dependency &amp; Security Explorer</span>
          </div>

          <div className="flex items-center gap-6">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors">
              Capabilities
            </a>
            <a href="#languages" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors">
              Languages
            </a>
            <a href="#workflow" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors">
              Workflow
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
