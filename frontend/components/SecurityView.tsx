import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Code2,
  ExternalLink,
  KeyRound,
  Loader2,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  AnalyzedRepoPayload,
  SecurityEngine,
  SecurityFinding,
  SecurityScanReport,
  SecuritySeverity,
} from '../../shared/types/repo';

interface SecurityViewProps {
  repo: AnalyzedRepoPayload;
  report: SecurityScanReport | null;
  onReportChange: (report: SecurityScanReport) => void;
  onInspectFile: (filePath: string) => void;
}

const SEVERITY_META: Record<
  SecuritySeverity,
  {
    label: string;
    badge: string;
    dot: string;
    stripe: string;
    countText: string;
  }
> = {
  critical: {
    label: 'Critical',
    badge:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-900',
    dot: 'bg-red-600 dark:bg-red-500',
    stripe: 'bg-red-600 dark:bg-red-500',
    countText: 'text-red-700 dark:text-red-400',
  },
  high: {
    label: 'High',
    badge:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-900',
    dot: 'bg-orange-500 dark:bg-orange-400',
    stripe: 'bg-orange-500 dark:bg-orange-400',
    countText: 'text-orange-700 dark:text-orange-400',
  },
  medium: {
    label: 'Medium',
    badge:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900',
    dot: 'bg-amber-500 dark:bg-amber-400',
    stripe: 'bg-amber-500 dark:bg-amber-400',
    countText: 'text-amber-700 dark:text-amber-400',
  },
  low: {
    label: 'Low',
    badge:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dot: 'bg-slate-400 dark:bg-slate-500',
    stripe: 'bg-slate-400 dark:bg-slate-500',
    countText: 'text-slate-700 dark:text-slate-300',
  },
};

const ENGINE_META: Record<
  SecurityEngine,
  { label: string; icon: typeof Code2; accent: string }
> = {
  code: {
    label: 'Code Analysis',
    icon: Code2,
    accent: 'text-indigo-600 dark:text-indigo-400',
  },
  dependency: {
    label: 'Dependency (OSV)',
    icon: Package,
    accent: 'text-teal-600 dark:text-teal-400',
  },
  secret: {
    label: 'Secret Leak',
    icon: KeyRound,
    accent: 'text-rose-600 dark:text-rose-400',
  },
};

export function SecurityView({
  repo,
  report,
  onReportChange,
  onInspectFile,
}: SecurityViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [engineFilter, setEngineFilter] = useState<'all' | SecurityEngine>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | SecuritySeverity>('all');
  const [query, setQuery] = useState('');

  const runScan = useCallback(
    async (forceRescan = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/security-scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ repoId: repo.id, forceRescan }),
        });
        const data = (await res.json()) as SecurityScanReport & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not complete security scan.');
        }
        onReportChange(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Security scan failed.');
      } finally {
        setLoading(false);
      }
    },
    [repo.id, onReportChange]
  );

  useEffect(() => {
    if (!report || report.repoId !== repo.id) {
      void runScan(false);
    }
  }, [repo.id, report, runScan]);

  const filteredFindings = useMemo<SecurityFinding[]>(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (engineFilter !== 'all' && f.engine !== engineFilter) return false;
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (q) {
        const hay = `${f.title} ${f.explanation} ${f.file} ${f.category} ${f.referenceId ?? ''} ${f.packageName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report, engineFilter, severityFilter, query]);

  const activeFilterCount =
    (engineFilter !== 'all' ? 1 : 0) +
    (severityFilter !== 'all' ? 1 : 0) +
    (query.trim() !== '' ? 1 : 0);

  if (loading && !report) {
    return (
      <div className="flex-1 flex items-center justify-center p-10">
        <div className="max-w-sm w-full text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Scanning repository security
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Checking source files across detected languages, scanning for exposed credentials, and querying live OSV dependency advisories.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-6xl mx-auto px-6 py-8 space-y-7">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-widest">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Security Overview</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50 tracking-tight">
            Vulnerability Report
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Multi-language code analysis, live OSV dependency advisories, and redacted secret leak detection — concise vulnerability explanations and severity classification only.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {report && (
            <span className="hidden md:inline text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
              {new Date(report.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            onClick={() => void runScan(true)}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Scanning...' : 'Re-scan'}</span>
          </button>
        </div>
      </div>

      {/* Verification Disclaimer */}
      <div
        role="note"
        className="rounded-lg border border-amber-200/90 dark:border-amber-900/70 bg-amber-50/75 dark:bg-amber-950/25 px-4 py-3 flex items-start gap-3"
      >
        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs sm:text-[13px] text-amber-900 dark:text-amber-200 leading-relaxed">
          <span className="font-semibold">Check twice before making any changes.</span>{' '}
          Our automated detection algorithms can make mistakes — verify each finding directly in the source code, as results may include false positives or miss real issues.
        </p>
      </div>

      {/* Error Notice */}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {report && (
        <>
          {/* Summary Panel: Total + Severity Distribution + Interactive Severity Counters */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
                    report.counts.total === 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-600 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-400'
                      : report.counts.critical > 0 || report.counts.high > 0
                        ? 'bg-red-50 border-red-200 text-red-600 dark:bg-red-950/40 dark:border-red-900 dark:text-red-400'
                        : 'bg-amber-50 border-amber-200 text-amber-600 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-400'
                  }`}
                >
                  {report.counts.total === 0 ? (
                    <ShieldCheck className="w-5 h-5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-display text-3xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums leading-none">
                      {report.counts.total}
                    </span>
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                      total finding{report.counts.total === 1 ? '' : 's'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {report.filesScanned} files scanned · {report.manifestsScanned} manifest{report.manifestsScanned === 1 ? '' : 's'} · {report.dependenciesChecked} packages checked
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 sm:gap-3">
                {(['critical', 'high', 'medium', 'low'] as SecuritySeverity[]).map((sev) => {
                  const meta = SEVERITY_META[sev];
                  const active = severityFilter === sev;
                  return (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter((curr) => (curr === sev ? 'all' : sev))}
                      className={`text-left rounded-lg border px-3 py-2.5 min-w-[74px] transition-all cursor-pointer ${
                        active
                          ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          {meta.label}
                        </span>
                      </div>
                      <div className={`font-display text-xl font-semibold tabular-nums mt-0.5 ${meta.countText}`}>
                        {report.counts[sev]}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Stacked Severity Distribution Bar */}
            {report.counts.total > 0 && (
              <div className="space-y-1.5">
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                  {(['critical', 'high', 'medium', 'low'] as SecuritySeverity[]).map((sev) => {
                    const count = report.counts[sev];
                    if (count === 0) return null;
                    const pct = (count / report.counts.total) * 100;
                    return (
                      <div
                        key={sev}
                        title={`${SEVERITY_META[sev].label}: ${count}`}
                        className={`h-full transition-all ${SEVERITY_META[sev].dot}`}
                        style={{ width: `${pct}%` }}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 3-Engine Selector Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {([
              {
                id: 'code' as const,
                title: 'Code Analysis',
                subtitle: `Pattern checks across all detected languages (${report.filesScanned} files)`,
                count: report.counts.code,
              },
              {
                id: 'dependency' as const,
                title: 'Dependencies (OSV)',
                subtitle:
                  report.dependenciesChecked > 0
                    ? `${report.dependenciesChecked} checked across ${report.ecosystemsDetected.join(', ')}`
                    : 'No lockfiles or pinned dependencies found',
                count: report.counts.dependency,
              },
              {
                id: 'secret' as const,
                title: 'Secret Leaks',
                subtitle: 'API keys, tokens & credentials (values masked)',
                count: report.counts.secret,
              },
            ]).map((item) => {
              const meta = ENGINE_META[item.id];
              const Icon = meta.icon;
              const active = engineFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setEngineFilter((curr) => (curr === item.id ? 'all' : item.id))}
                  className={`text-left rounded-xl border p-4 flex items-center justify-between gap-4 transition-all cursor-pointer ${
                    active
                      ? 'border-blue-500 dark:border-blue-400 bg-blue-50/40 dark:bg-blue-950/25 ring-1 ring-blue-500/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Icon className={`w-4 h-4 shrink-0 ${meta.accent}`} />
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                      {item.subtitle}
                    </p>
                  </div>
                  <span className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums shrink-0">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* OSV Status Notice (only when unavailable or partial) */}
          {report.osvMessage && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>{report.osvMessage}</span>
            </div>
          )}

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search file path, package, CVE/GHSA ID, or category..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">
                Showing <strong className="font-semibold text-slate-700 dark:text-slate-200">{filteredFindings.length}</strong> of {report.counts.total}
              </span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEngineFilter('all');
                    setSeverityFilter('all');
                    setQuery('');
                  }}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {/* Findings List */}
          {report.counts.total === 0 ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-10 text-center space-y-2.5">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                No vulnerabilities detected
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                No matching code patterns, secret leaks, or known OSV advisories were found in the scanned files. Still review critical code paths manually before deploying.
              </p>
            </div>
          ) : filteredFindings.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No findings match your current filters.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredFindings.map((finding) => {
                const sevMeta = SEVERITY_META[finding.severity];
                const engMeta = ENGINE_META[finding.engine];
                const EngineIcon = engMeta.icon;
                return (
                  <article
                    key={finding.id}
                    className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                  >
                    {/* Left severity stripe */}
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-0 bottom-0 w-1 ${sevMeta.stripe}`}
                    />

                    <div className="pl-5 pr-5 py-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border rounded ${sevMeta.badge}`}
                          >
                            {sevMeta.label}
                          </span>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            {finding.title}
                          </h3>
                          {finding.referenceId && (
                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {finding.referenceId}
                            </span>
                          )}
                        </div>

                        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                          <EngineIcon className={`w-3.5 h-3.5 ${engMeta.accent}`} />
                          <span>{engMeta.label}</span>
                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
                          <span>{finding.category}</span>
                        </div>
                      </div>

                      <p className="text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed max-w-4xl">
                        {finding.explanation}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onInspectFile(finding.file)}
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer text-left break-all"
                        >
                          <span>
                            {finding.file}
                            {typeof finding.line === 'number' ? `:${finding.line}` : ''}
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                        </button>
                      </div>

                      {finding.snippet && (
                        <pre className="mt-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">
                          {finding.snippet}
                        </pre>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
