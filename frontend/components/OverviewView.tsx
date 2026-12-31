import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  FileCode2,
  GitFork,
  Loader2,
  Network,
  Star,
} from 'lucide-react';
import type { AnalyzedRepoPayload } from '../../shared/types/repo';
import {
  formatCompactNumber,
  formatRelativeDate,
  isSafeHttpUrl,
  LANGUAGE_COLORS,
} from '../utils/format';
import { exportRepoReportPdf } from '../utils/pdfExport';
import { getCategoryIcon, TechIcon } from './TechIcon';

interface OverviewViewProps {
  repo: AnalyzedRepoPayload;
  onInspectFile: (filePath: string) => void;
  onOpenTab: (tab: 'overview' | 'architecture' | 'dependencies' | 'security' | 'files') => void;
}

function parseStructuredSummary(text: string): {
  lead: string;
  sections: Array<{ heading?: string; bullets: string[]; paragraphs: string[] }>;
} {
  const rawBlocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  // If the text is already multi-block or contains markdown bullets, structure it cleanly
  const hasBullets = rawBlocks.some((b) => /^[-*•]\s+/m.test(b));
  if (rawBlocks.length >= 2 || hasBullets) {
    const sections: Array<{ heading?: string; bullets: string[]; paragraphs: string[] }> = [];
    for (const block of rawBlocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const bullets: string[] = [];
      const paragraphs: string[] = [];
      let heading: string | undefined;
      for (const line of lines) {
        if (/^#{1,4}\s+/.test(line)) {
          heading = line.replace(/^#{1,4}\s+/, '').trim();
        } else if (/^[-*•]\s+/.test(line)) {
          bullets.push(line.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim());
        } else {
          paragraphs.push(line.replace(/\*\*/g, ''));
        }
      }
      sections.push({ heading, bullets, paragraphs });
    }
    const lead = sections[0]?.paragraphs.shift() ?? '';
    return {
      lead,
      sections: sections.filter((s) => s.heading || s.bullets.length > 0 || s.paragraphs.length > 0),
    };
  }

  // Fallback for a single dense paragraph: split at sentence boundaries into crisp scannable points
  const sentences = text
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 2) {
    return { lead: text.trim(), sections: [] };
  }

  return {
    lead: sentences[0],
    sections: [
      {
        heading: 'How the codebase works',
        bullets: sentences.slice(1),
        paragraphs: [],
      },
    ],
  };
}

export function OverviewView({ repo, onInspectFile, onOpenTab }: OverviewViewProps) {
  const { metadata, analysis, dependencyGraph } = repo;
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    if (pdfProgress) return;
    setPdfError(null);
    setPdfProgress('Preparing PDF...');
    try {
      await exportRepoReportPdf(repo, {
        onProgress: (label) => setPdfProgress(label),
      });
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Could not generate PDF report.');
    } finally {
      setPdfProgress(null);
    }
  };

  // Group tech stack items by category preserving natural order
  const techByCategory = analysis.techStack.reduce<Record<string, typeof analysis.techStack>>(
    (acc, item) => {
      const cat = item.category || 'Core';
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(item);
      return acc;
    },
    {}
  );

  const structuredOverview = parseStructuredSummary(analysis.whatItDoes);

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-12 animate-fade-in">
      {/* Header Summary Strip */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="font-medium text-slate-700 dark:text-slate-200">{analysis.architecture.pattern}</span>
              <span aria-hidden="true">·</span>
              {metadata.sourceType === 'zip' ? (
                <span>Uploaded ZIP archive</span>
              ) : (
                <>
                  <span>Branch {metadata.defaultBranch}</span>
                  {metadata.license && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{metadata.license} License</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Updated {formatRelativeDate(metadata.pushedAt)}</span>
                </>
              )}
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
              {metadata.fullName}
            </h1>

            <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
              {analysis.executiveSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={Boolean(pdfProgress)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-wait"
            >
              {pdfProgress ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{pdfProgress}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onOpenTab('architecture')}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Architecture Map
            </button>
            <button
              type="button"
              onClick={() => onOpenTab('dependencies')}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dependency Graph
            </button>
            {metadata.sourceType !== 'zip' && isSafeHttpUrl(metadata.url) && (
              <a
                href={metadata.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>GitHub</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        {pdfError && (
          <div role="alert" className="text-xs text-red-700 dark:text-red-400">
            Could not export PDF: {pdfError}
          </div>
        )}

        {/* Clean Single-Row Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-slate-200 dark:border-slate-800 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          {metadata.sourceType === 'zip' ? (
            <>
              <div className="py-4 pr-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Archive Size</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                  {metadata.sizeKb >= 1024 ? `${(metadata.sizeKb / 1024).toFixed(1)} MB` : `${metadata.sizeKb} KB`}
                </div>
              </div>
              <div className="py-4 sm:px-6">
                <div className="text-xs text-slate-500 dark:text-slate-400">Directories</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                  {metadata.totalTreeDirs.toLocaleString()}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="py-4 pr-4">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5" />
                  <span>Stars</span>
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                  {formatCompactNumber(metadata.stars)}
                </div>
              </div>
              <div className="py-4 sm:px-6">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <GitFork className="w-3.5 h-3.5" />
                  <span>Forks</span>
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                  {formatCompactNumber(metadata.forks)}
                </div>
              </div>
            </>
          )}
          <div className="py-4 pr-4 sm:px-6">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Files Indexed</span>
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
              {metadata.totalTreeFiles.toLocaleString()}
              <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                ({metadata.analyzedCodeFiles} parsed)
              </span>
            </div>
          </div>
          <div className="py-4 sm:pl-6">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5" />
              <span>Import Edges</span>
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
              {dependencyGraph.stats.totalEdges}
              {dependencyGraph.stats.cycleCount > 0 && (
                <span className="ml-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                  {dependencyGraph.stats.cycleCount} cycle{dependencyGraph.stats.cycleCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Language Distribution */}
        {metadata.languages.length > 0 && (
          <div className="space-y-2.5">
            <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
              {metadata.languages.map((lang) => (
                <div
                  key={lang.name}
                  style={{
                    width: `${Math.max(lang.percentage, 0.8)}%`,
                    backgroundColor: LANGUAGE_COLORS[lang.name] || '#64748B',
                  }}
                  title={`${lang.name}: ${lang.percentage}%`}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              {metadata.languages.map((lang) => (
                <div key={lang.name} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: LANGUAGE_COLORS[lang.name] || '#64748B' }}
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200">{lang.name}</span>
                  <span>{lang.percentage}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Structured Narrative + Entry Points */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-8 space-y-5">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-50">
            What this repository is about
          </h2>

          {structuredOverview.lead && (
            <p className="text-[15px] leading-[1.7] text-slate-800 dark:text-slate-200 border-l-2 border-blue-600 dark:border-blue-500 pl-4 max-w-[70ch]">
              {structuredOverview.lead}
            </p>
          )}

          {structuredOverview.sections.length > 0 && (
            <div className="space-y-5 max-w-[70ch]">
              {structuredOverview.sections.map((section, sIdx) => (
                <div key={sIdx} className="space-y-2.5">
                  {section.heading && (
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {section.heading}
                    </h3>
                  )}
                  {section.paragraphs.map((p, pIdx) => (
                    <p key={pIdx} className="text-[14.5px] leading-[1.7] text-slate-700 dark:text-slate-300">
                      {p}
                    </p>
                  ))}
                  {section.bullets.length > 0 && (
                    <ul className="space-y-2.5 pt-0.5">
                      {section.bullets.map((bullet, bIdx) => (
                        <li
                          key={bIdx}
                          className="flex items-start gap-2.5 text-[14.5px] leading-[1.65] text-slate-700 dark:text-slate-300"
                        >
                          <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Compact repo profile highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 max-w-[70ch]">
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Architecture style</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {analysis.architecture.pattern}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {analysis.architecture.layers.length} layers · {analysis.architecture.nodes.length} modules · {analysis.architecture.edges.length} links
              </div>
            </div>
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dependency footprint</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {dependencyGraph.stats.totalNodes - dependencyGraph.stats.isolatedNodes} connected of {dependencyGraph.stats.totalNodes} files
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {dependencyGraph.stats.totalEdges} internal edges · {dependencyGraph.externalDependencies.length} external packages
              </div>
            </div>
          </div>

          {dependencyGraph.cycles.length > 0 && (
            <div className="mt-4 p-4 rounded-lg border border-amber-300 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-sm">
                <div className="font-medium text-amber-900 dark:text-amber-200">
                  {dependencyGraph.cycles.length} circular dependency group{dependencyGraph.cycles.length > 1 ? 's' : ''} detected
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300/90">
                  Static import analysis found mutually dependent modules. Open the Dependency Graph and filter by Cycles Only to inspect them.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenTab('dependencies')}
                  className="pt-1 text-xs font-semibold text-amber-900 dark:text-amber-200 underline underline-offset-2 cursor-pointer"
                >
                  Inspect circular dependencies
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 space-y-6">
          {/* Entry Points */}
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Start reading here
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {analysis.entryPoints.slice(0, 6).map((ep) => (
                <button
                  key={ep.path}
                  type="button"
                  onClick={() => onInspectFile(ep.path)}
                  className="w-full py-3 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors cursor-pointer px-2 -mx-2 rounded"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-xs font-medium text-blue-700 dark:text-blue-400 truncate">
                      {ep.path}
                    </code>
                    {ep.startHere && (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                        Entry
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {ep.purpose}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </section>

      {/* Core Features */}
      {analysis.keyFeatures.length > 0 && (
        <section className="space-y-5">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-50">
            Core capabilities &amp; modules
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6 border-t border-slate-200 dark:border-slate-800 pt-6">
            {analysis.keyFeatures.map((feat, idx) => (
              <div key={feat.title} className="space-y-2 pb-5 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}.
                  </span>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {feat.title}
                  </h3>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed pl-7">
                  {feat.description}
                </p>
                {feat.relevantFiles.length > 0 && (
                  <div className="pl-7 pt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {feat.relevantFiles.slice(0, 4).map((fp) => (
                      <button
                        key={fp}
                        type="button"
                        onClick={() => onInspectFile(fp)}
                        className="font-mono text-blue-700 dark:text-blue-400 hover:underline underline-offset-2 cursor-pointer"
                      >
                        {fp}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tech Stack Matrix */}
      <section className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-50">
            Technology stack
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {analysis.techStack.length} identified components
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 w-40">Category</th>
                <th className="py-3 px-4 w-48">Technology</th>
                <th className="py-3 px-4">Role in repository</th>
                <th className="py-3 px-4 w-44">Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {Object.entries(techByCategory).flatMap(([category, items]) => {
                const CategoryIcon = getCategoryIcon(category);
                return items.map((item, idx) => (
                  <tr key={`${category}-${item.name}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 align-middle">
                      {idx === 0 ? (
                        <div className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                          <CategoryIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{category}</span>
                        </div>
                      ) : (
                        ''
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 align-middle">
                      <div className="flex items-center gap-2.5">
                        <TechIcon name={item.name} category={category} size="md" />
                        <span>{item.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 align-middle">
                      {item.role}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 align-middle">
                      {item.evidence}
                    </td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* External Packages */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-50">
          Most imported external packages
        </h2>
        {dependencyGraph.externalDependencies.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No external package imports detected in the analyzed source files.
          </p>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
            {dependencyGraph.externalDependencies.slice(0, 10).map((dep) => {
              const max = dependencyGraph.externalDependencies[0]?.count || 1;
              const widthPct = Math.max(6, Math.round((dep.count / max) * 100));
              return (
                <div key={dep.name} className="flex items-center gap-3">
                  <TechIcon name={dep.name} size="sm" />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <code className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate">
                        {dep.name}
                      </code>
                      <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {dep.count} file{dep.count === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600/80 dark:bg-blue-500/80 rounded-full"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Strengths */}
      {analysis.strengths.length > 0 && (
        <section className="border-t border-slate-200 dark:border-slate-800 pt-10 space-y-3">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
            Architectural strengths
          </h2>
          <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed list-disc pl-5">
            {analysis.strengths.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
