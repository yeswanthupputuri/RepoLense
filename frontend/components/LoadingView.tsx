import { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { RepoLensLogo } from './RepoLensLogo';

interface LoadingViewProps {
  repoTarget: string;
  onCancel: () => void;
}

const STAGES = [
  { label: 'Connecting to GitHub API', detail: 'Fetching repository metadata, languages, and default branch' },
  { label: 'Scanning repository tree', detail: 'Prioritizing entry points, manifests, and core source modules' },
  { label: 'Parsing import dependencies', detail: 'Resolving module links, aliases, and circular references' },
  { label: 'Synthesizing architecture map', detail: 'Building system explanation, tech stack, and interactive layers' },
];

export function LoadingView({ repoTarget, onCancel }: LoadingViewProps) {
  const [stageIndex, setStageIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      const sec = Math.floor((Date.now() - start) / 1000);
      setElapsed(sec);
      if (sec >= 11) setStageIndex(3);
      else if (sec >= 6) setStageIndex(2);
      else if (sec >= 2) setStageIndex(1);
    }, 500);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center px-6 bg-slate-50 dark:bg-[#0B1120] graph-canvas-bg">
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <RepoLensLogo size={38} animated className="mt-0.5" />
            <div className="min-w-0">
              <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                Analyzing repository
              </h1>
              <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
                {repoTarget}
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pt-1">
            {elapsed}s
          </span>
        </div>

        <div className="space-y-4">
          {STAGES.map((stage, idx) => {
            const done = idx < stageIndex;
            const active = idx === stageIndex;
            return (
              <div key={stage.label} className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {done ? (
                    <div className="w-5 h-5 rounded-full bg-blue-700 text-white flex items-center justify-center">
                      <Check className="w-3 h-3" />
                    </div>
                  ) : active ? (
                    <Loader2 className="w-5 h-5 text-blue-700 dark:text-blue-400 animate-spin" />
                  ) : (
                    <div className="w-5 h-5 rounded-full border border-slate-300 dark:border-slate-700" />
                  )}
                </div>
                <div className={done || active ? 'opacity-100' : 'opacity-45'}>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{stage.label}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{stage.detail}</div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Usually completes in 10–25 seconds
          </span>
          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
