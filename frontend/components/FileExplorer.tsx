import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Folder,
  FolderOpen,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import type { AnalyzedRepoPayload, FileTreeNode } from '../../shared/types/repo';
import { formatBytes } from '../utils/format';

interface FileExplorerProps {
  repo: AnalyzedRepoPayload;
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
}

interface TreeRowProps {
  node: FileTreeNode;
  depth: number;
  expanded: Set<string>;
  onToggleDir: (path: string) => void;
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
  filter: string;
}

function nodeMatchesFilter(node: FileTreeNode, filter: string): boolean {
  if (!filter) return true;
  if (node.path.toLowerCase().includes(filter)) return true;
  if (node.children) {
    return node.children.some((c) => nodeMatchesFilter(c, filter));
  }
  return false;
}

function TreeRow({ node, depth, expanded, onToggleDir, selectedFile, onSelectFile, filter }: TreeRowProps) {
  if (!nodeMatchesFilter(node, filter)) return null;
  const isDir = node.type === 'tree';
  const isOpen = filter.length > 0 || expanded.has(node.path);
  const isSelected = selectedFile === node.path;

  return (
    <div>
      <button
        type="button"
        onClick={() => (isDir ? onToggleDir(node.path) : onSelectFile(node.path))}
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        className={`w-full pr-3 py-1.5 flex items-center gap-2 text-left text-xs transition-colors cursor-pointer ${
          isSelected
            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 font-medium'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
        }`}
      >
        {isDir ? (
          <>
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            {isOpen ? (
              <FolderOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
          </>
        ) : (
          <>
            <span className="w-3.5 shrink-0" />
            <FileCode2 className={`w-3.5 h-3.5 shrink-0 ${node.analyzed ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
          </>
        )}
        <span className="font-mono truncate flex-1">{node.name}</span>
        {!isDir && node.size !== undefined && node.size > 0 && (
          <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
            {formatBytes(node.size)}
          </span>
        )}
      </button>

      {isDir && isOpen && node.children && (
        <div>
          {node.children.map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggleDir={onToggleDir}
              selectedFile={selectedFile}
              onSelectFile={onSelectFile}
              filter={filter}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function FileExplorer({ repo, selectedFile, onSelectFile }: FileExplorerProps) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const item of repo.tree) {
      if (item.type === 'tree' && ['src', 'app', 'lib', 'server', 'packages'].includes(item.name)) {
        initial.add(item.path);
      }
    }
    return initial;
  });

  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Auto-select parent directories when selectedFile changes
  useEffect(() => {
    if (!selectedFile) return;
    const parts = selectedFile.split('/');
    if (parts.length > 1) {
      setExpanded((prev) => {
        const next = new Set(prev);
        for (let i = 1; i < parts.length; i++) {
          next.add(parts.slice(0, i).join('/'));
        }
        return next;
      });
    }
  }, [selectedFile]);

  // Fetch file content from backend
  useEffect(() => {
    if (!selectedFile) {
      setContent('');
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      owner: repo.metadata.owner,
      repo: repo.metadata.name,
      branch: repo.metadata.defaultBranch,
      path: selectedFile,
    });

    fetch(`/api/file?${params.toString()}`)
      .then(async (res) => {
        const data = (await res.json()) as { content?: string; error?: string };
        if (!res.ok) throw new Error(data.error || 'Could not load file.');
        return data.content ?? '';
      })
      .then((text) => {
        if (!cancelled) {
          setContent(text);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load file.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [repo.metadata.owner, repo.metadata.name, repo.metadata.defaultBranch, selectedFile]);

  const incoming = useMemo(
    () => (selectedFile ? repo.dependencyGraph.edges.filter((e) => e.target === selectedFile) : []),
    [selectedFile, repo.dependencyGraph.edges]
  );
  const outgoing = useMemo(
    () => (selectedFile ? repo.dependencyGraph.edges.filter((e) => e.source === selectedFile) : []),
    [selectedFile, repo.dependencyGraph.edges]
  );

  const lines = useMemo(() => (content ? content.split('\n') : []), [content]);

  const toggleDir = (dirPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const handleCopy = async () => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const githubFileUrl =
    selectedFile && repo.metadata.sourceType !== 'zip'
      ? `https://github.com/${encodeURIComponent(repo.metadata.owner)}/${encodeURIComponent(repo.metadata.name)}/blob/${encodeURIComponent(repo.metadata.defaultBranch)}/${selectedFile.split('/').map(encodeURIComponent).join('/')}`
      : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[680px] flex-1 animate-fade-in">
      {/* Left Directory Tree */}
      <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] flex flex-col max-h-[420px] lg:max-h-[calc(100vh-116px)] lg:sticky lg:top-[116px]">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter files..."
              className="w-full h-8 pl-8 pr-7 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                aria-label="Clear filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between tabular-nums">
            <span>{repo.metadata.totalTreeFiles.toLocaleString()} total files</span>
            <span className="text-blue-700 dark:text-blue-400">Blue = in graph</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-1.5">
          {repo.tree.map((node) => (
            <TreeRow
              key={node.path}
              node={node}
              depth={0}
              expanded={expanded}
              onToggleDir={toggleDir}
              selectedFile={selectedFile}
              onSelectFile={onSelectFile}
              filter={filter.trim().toLowerCase()}
            />
          ))}
        </div>
      </aside>

      {/* Right Code Viewer */}
      <div className="lg:col-span-9 flex flex-col bg-slate-50 dark:bg-[#0B1120] min-w-0">
        {selectedFile ? (
          <>
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <code className="font-mono text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 break-all">
                  {selectedFile}
                </code>
                {!loading && lines.length > 0 && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    {lines.length} lines · {formatBytes(content.length)}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!content}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                {githubFileUrl && (
                  <a
                    href={githubFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    <span>GitHub</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>

            {/* Dependency Links Strip */}
            {(incoming.length > 0 || outgoing.length > 0) && (
              <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex flex-wrap gap-x-6 gap-y-2 text-xs">
                {outgoing.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500 dark:text-slate-400">Imports:</span>
                    {outgoing.slice(0, 6).map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => onSelectFile(e.target)}
                        className="font-mono text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {e.target.split('/').pop()}
                      </button>
                    ))}
                  </div>
                )}
                {incoming.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500 dark:text-slate-400">Used by:</span>
                    {incoming.slice(0, 6).map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => onSelectFile(e.source)}
                        className="font-mono text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:underline cursor-pointer"
                      >
                        {e.source.split('/').pop()}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex-1 overflow-auto p-0">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading file from GitHub...</span>
                </div>
              ) : error ? (
                <div className="p-8 text-sm text-red-700 dark:text-red-400">{error}</div>
              ) : (
                <div className="overflow-x-auto bg-white dark:bg-[#0D1321] min-h-[540px]">
                  <table className="w-full border-collapse font-mono text-xs leading-6">
                    <tbody>
                      {lines.map((line, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="w-12 select-none text-right pr-4 pl-3 text-slate-400 dark:text-slate-600 tabular-nums align-top">
                            {idx + 1}
                          </td>
                          <td className="pr-6 text-slate-800 dark:text-slate-200 whitespace-pre">
                            {line || ' '}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2">
            <FileCode2 className="w-8 h-8 text-slate-300 dark:text-slate-700" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Select a file from the directory tree
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              Inspect source code and check incoming and outgoing module imports across the repository.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
