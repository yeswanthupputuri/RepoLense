import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileCode2,
  Layers,
  LayoutDashboard,
  Moon,
  Network,
  RefreshCw,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import type {
  AnalyzedRepoPayload,
  RecentRepoSummary,
  SecurityScanReport,
} from '../shared/types/repo';
import { LandingView } from './components/LandingView';
import { LoadingView } from './components/LoadingView';
import { OverviewView } from './components/OverviewView';
import { ArchitectureDiagram } from './components/ArchitectureDiagram';
import { DependencyGraph } from './components/DependencyGraph';
import { FileExplorer } from './components/FileExplorer';
import { SecurityView } from './components/SecurityView';
import { RepoLensLogo } from './components/RepoLensLogo';

type WorkspaceTab = 'overview' | 'architecture' | 'dependencies' | 'security' | 'files';

const HISTORY_KEY = 'repolens_recent_repos_v1';
const THEME_KEY = 'repolens_theme_v1';

function loadRecentRepos(): RecentRepoSummary[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentRepoSummary[];
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecentRepo(repo: AnalyzedRepoPayload): RecentRepoSummary[] {
  const existing = loadRecentRepos().filter(
    (item) => item.fullName.toLowerCase() !== repo.metadata.fullName.toLowerCase()
  );
  const entry: RecentRepoSummary = {
    fullName: repo.metadata.fullName,
    description: repo.metadata.description,
    language: repo.metadata.language,
    stars: repo.metadata.stars,
    analyzedAt: repo.analyzedAt,
    url: repo.metadata.url,
  };
  const updated = [entry, ...existing].slice(0, 6);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [repo, setRepo] = useState<AnalyzedRepoPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingTarget, setLoadingTarget] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [recentRepos, setRecentRepos] = useState<RecentRepoSummary[]>(() => loadRecentRepos());

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [securityReport, setSecurityReport] = useState<SecurityScanReport | null>(null);

  const analyzeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  const toggleTheme = useCallback(() => setIsDark((d) => !d), []);

  const handleAnalyze = useCallback(async (url: string, forceRefresh = false) => {
    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;

    setError(null);
    setIsLoading(true);
    setLoadingTarget(url);

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, forceRefresh }),
        signal: controller.signal,
      });

      const data = (await res.json()) as AnalyzedRepoPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not analyze this repository.');
      }

      setRepo(data);
      setActiveTab('overview');
      setSelectedFile(
        data.analysis.entryPoints[0]?.path ??
          data.dependencyGraph.stats.topFanIn?.id ??
          data.flatFiles[0]?.path ??
          null
      );
      setSecurityReport(null);
      setRecentRepos(saveRecentRepo(data));
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
      if (analyzeAbortRef.current === controller) {
        setIsLoading(false);
        analyzeAbortRef.current = null;
      }
    }
  }, []);

  const handleAnalyzeZip = useCallback(async (file: File) => {
    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;

    setError(null);
    setIsLoading(true);
    setLoadingTarget(file.name);

    try {
      const res = await fetch(`/api/analyze-zip?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: file,
        signal: controller.signal,
      });

      const data = (await res.json()) as AnalyzedRepoPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not extract or analyze this ZIP archive.');
      }

      setRepo(data);
      setActiveTab('overview');
      setSelectedFile(
        data.analysis.entryPoints[0]?.path ??
          data.dependencyGraph.stats.topFanIn?.id ??
          data.flatFiles[0]?.path ??
          null
      );
      setSecurityReport(null);
      if (data.metadata.sourceType !== 'zip') {
        setRecentRepos(saveRecentRepo(data));
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
      if (analyzeAbortRef.current === controller) {
        setIsLoading(false);
        analyzeAbortRef.current = null;
      }
    }
  }, []);

  const handleCancelAnalyze = useCallback(() => {
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setIsLoading(false);
  }, []);

  const handleClearHistory = useCallback(() => {
    setRecentRepos([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const handleInspectFile = useCallback((filePath: string) => {
    setSelectedFile(filePath);
    setActiveTab('files');
  }, []);

  if (isLoading) {
    return <LoadingView repoTarget={loadingTarget} onCancel={handleCancelAnalyze} />;
  }

  if (!repo) {
    return (
      <LandingView
        onAnalyze={(url) => void handleAnalyze(url)}
        onAnalyzeZip={(file) => void handleAnalyzeZip(file)}
        error={error}
        recentRepos={recentRepos}
        onClearHistory={handleClearHistory}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'architecture', label: 'Architecture', icon: Layers },
    { id: 'dependencies', label: 'Dependencies', icon: Network },
    { id: 'security', label: 'Security', icon: ShieldAlert },
    { id: 'files', label: 'Files', icon: FileCode2 },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525]">
        <div className="px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Brand / Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setRepo(null);
                setError(null);
              }}
              className="inline-flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
            >
              <RepoLensLogo size={24} />
              <span>RepoLens</span>
            </button>
            <span className="text-slate-300 dark:text-slate-700 select-none" aria-hidden="true">/</span>
            <span className="font-mono text-xs sm:text-sm text-slate-700 dark:text-slate-200 truncate">
              {repo.metadata.fullName}
            </span>
          </div>

          {/* Zone 2: Primary Workspace Tabs (Desktop) */}
          <nav className="hidden md:flex items-center gap-6 h-full" aria-label="Workspace views">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative h-full inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-blue-700 dark:bg-blue-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action + Theme */}
          <div className="flex items-center gap-2 shrink-0">
            {repo.metadata.sourceType !== 'zip' && (
              <button
                type="button"
                onClick={() => void handleAnalyze(repo.metadata.url, true)}
                title="Refresh repository analysis"
                aria-label="Refresh analysis"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setRepo(null);
                setError(null);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Repo
            </button>
          </div>
        </div>

        {/* Mobile View Switcher */}
        <div className="md:hidden flex items-center gap-1 overflow-x-auto px-4 py-2 border-t border-slate-100 dark:border-slate-800">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Inline error banner for refresh failures */}
      {error && (
        <div role="alert" className="px-6 py-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 flex items-center justify-between gap-4 text-xs text-red-800 dark:text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-medium underline underline-offset-2 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Workspace View */}
      <main className="flex-1 flex flex-col min-w-0">
        {activeTab === 'overview' && (
          <OverviewView
            repo={repo}
            onInspectFile={handleInspectFile}
            onOpenTab={setActiveTab}
          />
        )}

        {activeTab === 'architecture' && (
          <ArchitectureDiagram
            repoName={repo.metadata.fullName}
            spec={repo.analysis.architecture}
            isDark={isDark}
            onInspectFile={handleInspectFile}
          />
        )}

        {activeTab === 'dependencies' && (
          <DependencyGraph
            repoName={repo.metadata.fullName}
            graph={repo.dependencyGraph}
            isDark={isDark}
            onInspectFile={handleInspectFile}
          />
        )}

        {activeTab === 'security' && (
          <SecurityView
            repo={repo}
            report={securityReport}
            onReportChange={setSecurityReport}
            onInspectFile={handleInspectFile}
          />
        )}

        {activeTab === 'files' && (
          <FileExplorer
            repo={repo}
            selectedFile={selectedFile}
            onSelectFile={setSelectedFile}
          />
        )}
      </main>
    </div>
  );
}
