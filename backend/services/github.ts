import type { FileTreeNode, RepoMetadata } from '../../shared/types/repo.ts';

const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,100}$/;

const GITHUB_API = 'https://api.github.com';
const GITHUB_RAW = 'https://raw.githubusercontent.com';

const CODE_EXTENSIONS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'go', 'rs', 'java', 'kt', 'rb', 'php',
  'cs', 'cpp', 'cc', 'c', 'h', 'hpp',
  'vue', 'svelte', 'astro', 'css', 'scss', 'less', 'html', 'htm',
]);

const IGNORED_DIRS = [
  'node_modules/', 'dist/', 'build/', '.next/', '.nuxt/', 'out/',
  'coverage/', '.git/', 'vendor/', 'target/', '__pycache__/',
  '.venv/', 'venv/', '.cache/', 'storybook-static/', '.turbo/',
  'public/assets/', 'docs/_build/',
];

const IGNORED_FILE_PATTERNS = [
  /\.min\.(js|css)$/i,
  /\.bundle\.js$/i,
  /\.map$/i,
  /package-lock\.json$/i,
  /yarn\.lock$/i,
  /pnpm-lock\.yaml$/i,
  /bun\.lockb?$/i,
  /Cargo\.lock$/i,
  /poetry\.lock$/i,
  /\.d\.ts$/i,
  /\.(png|jpg|jpeg|gif|webp|ico|svg|woff|woff2|ttf|eot|pdf|zip|tar|gz|mp4|mp3|wasm)$/i,
];

const MANIFEST_NAMES = new Set([
  'package.json',
  'tsconfig.json',
  'tsconfig.app.json',
  'tsconfig.node.json',
  'tsconfig.base.json',
  'jsconfig.json',
  'pyproject.toml',
  'requirements.txt',
  'cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'gemfile',
  'composer.json',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'next.config.js',
  'next.config.mjs',
  'next.config.ts',
  'vite.config.ts',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.cjs',
  'wrangler.toml',
  'prisma/schema.prisma',
]);

export interface ParsedRepoRef {
  owner: string;
  repo: string;
  branch?: string;
}

export interface RawTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  size?: number;
  sha: string;
}

export interface FetchedRepoBundle {
  metadata: RepoMetadata;
  rawTree: RawTreeItem[];
  tree: FileTreeNode[];
  flatFiles: Array<{ path: string; size: number; analyzed: boolean }>;
  readmeContent: string;
  manifests: Record<string, string>;
  sourceFiles: Record<string, string>;
  tsconfigPaths: Record<string, string[]>;
}

export function parseGitHubUrl(input: string): ParsedRepoRef {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please enter a GitHub repository URL or owner/repo.');
  }

  let candidate = trimmed;
  // Support shorthand owner/repo
  if (!candidate.includes('://') && !candidate.startsWith('github.com/')) {
    const parts = candidate.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length === 2 && SAFE_SEGMENT.test(parts[0]) && SAFE_SEGMENT.test(parts[1])) {
      const repo = parts[1].replace(/\.git$/i, '');
      if (parts[0] === '..' || repo === '..' || !SAFE_SEGMENT.test(repo)) {
        throw new Error('Invalid GitHub repository name.');
      }
      return { owner: parts[0], repo };
    }
    if (parts.length >= 2) {
      throw new Error('Enter a valid GitHub URL like https://github.com/owner/repo or owner/repo.');
    }
  }

  if (!candidate.startsWith('http://') && !candidate.startsWith('https://')) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid URL format. Example: https://github.com/vercel/next.js');
  }

  if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
    throw new Error('Only public github.com repository URLs are supported.');
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new Error('URL must include both owner and repository name (github.com/owner/repo).');
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo) || owner === '..' || repo === '..') {
    throw new Error('Repository owner or name contains invalid characters.');
  }

  let branch: string | undefined;
  if (segments[2] === 'tree' && segments[3]) {
    const candidateBranch = segments[3];
    if (/^[A-Za-z0-9._/-]{1,100}$/.test(candidateBranch) && !candidateBranch.includes('..')) {
      branch = candidateBranch;
    }
  }

  return { owner, repo, branch };
}

function getGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RepoLens-Analyzer/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchGitHubJson<T>(apiPath: string): Promise<T> {
  const url = `${GITHUB_API}${apiPath}`;
  const res = await fetch(url, {
    headers: getGitHubHeaders(),
    signal: AbortSignal.timeout(15000),
  });

  if (res.status === 404) {
    throw new Error('Repository or resource not found. Make sure it is a public GitHub repository.');
  }
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining === '0') {
      const resetTs = res.headers.get('x-ratelimit-reset');
      const resetMin = resetTs ? Math.max(1, Math.ceil((Number(resetTs) * 1000 - Date.now()) / 60000)) : 5;
      throw new Error(`GitHub API rate limit reached. Please retry in ~${resetMin} min or configure GITHUB_TOKEN in server environment.`);
    }
    throw new Error('GitHub API access denied or rate-limited. Please try again shortly.');
  }
  if (!res.ok) {
    throw new Error(`GitHub API error (${res.status}). Please verify the repository URL.`);
  }
  return (await res.json()) as T;
}

export async function fetchRawFileContent(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  parentSignal?: AbortSignal
): Promise<string> {
  if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo)) {
    throw new Error('Invalid repository identifier.');
  }
  if (filePath.includes('..') || filePath.startsWith('/')) {
    throw new Error('Invalid file path.');
  }

  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const url = `${GITHUB_RAW}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}`;

  const perFileSignal = AbortSignal.timeout(7000);
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, perFileSignal])
    : perFileSignal;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'RepoLens-Analyzer/1.0' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Could not fetch file "${filePath}" (HTTP ${res.status}).`);
  }
  const text = await res.text();
  return text.length > 250000 ? `${text.slice(0, 250000)}\n/* ... truncated at 250 KB ... */` : text;
}

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx + 1).toLowerCase() : '';
}

export function detectLanguage(filePath: string): string {
  const ext = getExtension(filePath);
  switch (ext) {
    case 'ts': case 'mts': case 'cts': return 'TypeScript';
    case 'tsx': return 'TSX';
    case 'js': case 'mjs': case 'cjs': return 'JavaScript';
    case 'jsx': return 'JSX';
    case 'py': return 'Python';
    case 'go': return 'Go';
    case 'rs': return 'Rust';
    case 'java': return 'Java';
    case 'kt': return 'Kotlin';
    case 'rb': return 'Ruby';
    case 'php': return 'PHP';
    case 'cs': return 'C#';
    case 'cpp': case 'cc': case 'hpp': return 'C++';
    case 'c': case 'h': return 'C';
    case 'vue': return 'Vue';
    case 'svelte': return 'Svelte';
    case 'astro': return 'Astro';
    case 'css': case 'scss': case 'less': return 'CSS';
    case 'html': return 'HTML';
    case 'json': return 'JSON';
    case 'yaml': case 'yml': return 'YAML';
    case 'toml': return 'TOML';
    case 'md': case 'mdx': return 'Markdown';
    case 'sql': return 'SQL';
    case 'sh': case 'bash': return 'Shell';
    case 'prisma': return 'Prisma';
    default: return 'Text';
  }
}

function isIgnoredPath(filePath: string): boolean {
  const normalized = filePath.toLowerCase();
  if (IGNORED_DIRS.some((dir) => normalized.includes(dir) || normalized.startsWith(dir))) {
    return true;
  }
  if (IGNORED_FILE_PATTERNS.some((re) => re.test(normalized))) {
    return true;
  }
  return false;
}

function scoreFilePriority(filePath: string, size: number): number {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? '';
  const depth = filePath.split('/').length - 1;
  let score = 0;

  // Prefer shallower files slightly
  score += Math.max(0, 20 - depth * 4);

  // Strong boost for entry points & core architecture files
  if (/^(main|index|app|server|cli|mod|lib|init|program|application)\./.test(base)) score += 35;
  if (/route|router|controller|handler|endpoint|middleware/.test(lower)) score += 26;
  if (/service|store|context|provider|hook|client|engine|core|parser|graph|schema|model|db|api/.test(lower)) score += 22;
  if (/^src\/|^app\/|^lib\/|^server\/|^pkg\/|^cmd\/|^internal\/|^packages\/[^/]+\/src\//.test(lower)) score += 16;
  if (/component|page|layout|view|screen/.test(lower)) score += 12;

  // De-prioritize tests, stories, examples, fixtures
  if (/(\.test\.|\.spec\.|__tests__|__mocks__|\.stories\.|fixture|example|demo|benchmark|migration)/.test(lower)) {
    score -= 28;
  }

  // Prefer medium-sized code files (avoid huge generated files or tiny stubs)
  if (size >= 300 && size <= 35000) score += 8;
  if (size > 65000) score -= 20;

  return score;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()));
  return results;
}

function buildFileTree(
  rawTree: RawTreeItem[],
  analyzedSet: Set<string>,
  maxItems = 500
): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const dirMap = new Map<string, FileTreeNode>();

  const filtered = rawTree
    .filter((item) => !isIgnoredPath(item.path))
    .slice(0, maxItems);

  // Ensure directories come first in sort order
  filtered.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'tree' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  function ensureDir(dirPath: string): FileTreeNode {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split('/');
    const name = parts[parts.length - 1];
    const node: FileTreeNode = {
      path: dirPath,
      name,
      type: 'tree',
      children: [],
    };
    dirMap.set(dirPath, node);
    if (parts.length === 1) {
      root.push(node);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join('/'));
      parent.children!.push(node);
    }
    return node;
  }

  for (const item of filtered) {
    if (item.type === 'tree') {
      ensureDir(item.path);
    } else {
      const parts = item.path.split('/');
      const name = parts[parts.length - 1];
      const fileNode: FileTreeNode = {
        path: item.path,
        name,
        type: 'blob',
        size: item.size,
        language: detectLanguage(item.path),
        analyzed: analyzedSet.has(item.path),
      };
      if (parts.length === 1) {
        root.push(fileNode);
      } else {
        const parent = ensureDir(parts.slice(0, -1).join('/'));
        parent.children!.push(fileNode);
      }
    }
  }

  function sortRecursive(nodes: FileTreeNode[]): void {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'tree' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children) sortRecursive(n.children);
    }
  }

  sortRecursive(root);
  return root;
}

function parseTsconfigPaths(content: string): Record<string, string[]> {
  try {
    // Strip JSONC single-line and block comments safely
    const stripped = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,(\s*[}\]])/g, '$1');
    const parsed = JSON.parse(stripped) as {
      compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
    };
    const rawPaths = parsed.compilerOptions?.paths ?? {};
    const baseUrl = (parsed.compilerOptions?.baseUrl ?? '').replace(/^\.\//, '').replace(/\/$/, '');
    const resolved: Record<string, string[]> = {};
    for (const [alias, targets] of Object.entries(rawPaths)) {
      if (Array.isArray(targets)) {
        resolved[alias] = targets.map((t) => {
          const clean = t.replace(/^\.\//, '');
          return baseUrl ? `${baseUrl}/${clean}` : clean;
        });
      }
    }
    return resolved;
  } catch {
    return {};
  }
}

interface GitHubRepoResponse {
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  default_branch: string;
  stargazers_count: number;
  forks_count: number;
  watchers_count: number;
  open_issues_count: number;
  size: number;
  license: { spdx_id?: string; name?: string } | null;
  language: string | null;
  topics?: string[];
  created_at: string;
  updated_at: string;
  pushed_at: string;
  archived: boolean;
  visibility?: string;
  owner: { login: string; avatar_url?: string };
}

interface GitHubTreeResponse {
  tree: RawTreeItem[];
  truncated: boolean;
}

export async function fetchGitHubRepositoryBundle(ref: ParsedRepoRef): Promise<FetchedRepoBundle> {
  const { owner, repo } = ref;
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const [repoData, languagesData] = await Promise.all([
    fetchGitHubJson<GitHubRepoResponse>(repoPath),
    fetchGitHubJson<Record<string, number>>(`${repoPath}/languages`).catch(() => ({})),
  ]);

  const branch = ref.branch || repoData.default_branch || 'main';
  const treeResp = await fetchGitHubJson<GitHubTreeResponse>(
    `${repoPath}/git/trees/${encodeURIComponent(branch)}?recursive=1`
  );

  const rawTree = Array.isArray(treeResp.tree) ? treeResp.tree : [];
  const totalTreeFiles = rawTree.filter((t) => t.type === 'blob').length;
  const totalTreeDirs = rawTree.filter((t) => t.type === 'tree').length;

  const totalLangBytes = Object.values(languagesData).reduce((sum, n) => sum + (n || 0), 0);
  const languages = Object.entries(languagesData)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: totalLangBytes > 0 ? Math.round((bytes / totalLangBytes) * 1000) / 10 : 0,
    }));

  // Locate README and manifest files
  const readmeItem = rawTree.find(
    (item) => item.type === 'blob' && /^readme(\.(md|mdx|rst|txt))?$/i.test(item.path)
  );

  const manifestItems = rawTree
    .filter((item) => {
      if (item.type !== 'blob' || isIgnoredPath(item.path)) return false;
      const lower = item.path.toLowerCase();
      const parts = lower.split('/');
      const base = parts[parts.length - 1] ?? '';
      if (MANIFEST_NAMES.has(lower)) return true;
      if (parts.length === 1 && MANIFEST_NAMES.has(base)) return true;
      if (
        parts.length <= 3 &&
        (base === 'package.json' ||
          base === 'pyproject.toml' ||
          base === 'cargo.toml' ||
          base === 'go.mod' ||
          base === 'jsconfig.json' ||
          base === 'tsconfig.json' ||
          base === 'tsconfig.app.json' ||
          base === 'vite.config.ts' ||
          base === 'vite.config.js')
      ) {
        return true;
      }
      return false;
    })
    .slice(0, 16);

  // Select best code files for real static import graph + AI context
  const codeCandidates = rawTree
    .filter((item) => {
      if (item.type !== 'blob') return false;
      if (isIgnoredPath(item.path)) return false;
      const ext = getExtension(item.path);
      if (!CODE_EXTENSIONS.has(ext)) return false;
      if ((item.size ?? 0) > 120000) return false;
      return true;
    })
    .map((item) => ({
      item,
      score: scoreFilePriority(item.path, item.size ?? 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 96)
    .map((c) => c.item);

  const fetchController = new AbortController();
  const fetchTimer = setTimeout(() => fetchController.abort(), 25_000);
  fetchTimer.unref?.();

  let readmeContent = '';
  let manifestEntries: ReadonlyArray<readonly [string, string]> = [];
  let sourceEntries: ReadonlyArray<readonly [string, string]> = [];

  try {
    [readmeContent, manifestEntries, sourceEntries] = await Promise.all([
      readmeItem
        ? fetchRawFileContent(repoData.owner.login, repoData.name, branch, readmeItem.path, fetchController.signal).catch(() => '')
        : Promise.resolve(''),
      runWithConcurrency(manifestItems, 8, async (item) => {
        if (fetchController.signal.aborted) return [item.path, ''] as const;
        const content = await fetchRawFileContent(repoData.owner.login, repoData.name, branch, item.path, fetchController.signal).catch(() => '');
        return [item.path, content] as const;
      }),
      runWithConcurrency(codeCandidates, 14, async (item) => {
        if (fetchController.signal.aborted) return [item.path, ''] as const;
        const content = await fetchRawFileContent(repoData.owner.login, repoData.name, branch, item.path, fetchController.signal).catch(() => '');
        return [item.path, content] as const;
      }),
    ]);
  } finally {
    clearTimeout(fetchTimer);
  }

  const manifests: Record<string, string> = {};
  for (const [p, c] of manifestEntries) {
    if (c) manifests[p] = c;
  }

  const sourceFiles: Record<string, string> = {};
  for (const [p, c] of sourceEntries) {
    if (c) sourceFiles[p] = c;
  }

  const tsconfigPaths: Record<string, string[]> = {};
  for (const [mPath, mContent] of Object.entries(manifests)) {
    const base = mPath.split('/').pop()?.toLowerCase() ?? '';
    if (/^(tsconfig|jsconfig)(\..+)?\.json$/.test(base)) {
      const parsed = parseTsconfigPaths(mContent);
      const dir = mPath.includes('/') ? `${mPath.slice(0, mPath.lastIndexOf('/'))}/` : '';
      for (const [alias, targets] of Object.entries(parsed)) {
        tsconfigPaths[alias] = [
          ...(tsconfigPaths[alias] ?? []),
          ...targets.map((t) => (dir ? `${dir}${t}` : t)),
        ];
      }
    }
  }

  const analyzedSet = new Set(Object.keys(sourceFiles));
  const tree = buildFileTree(rawTree, analyzedSet, 500);

  const flatFiles = rawTree
    .filter((t) => t.type === 'blob' && !isIgnoredPath(t.path))
    .slice(0, 600)
    .map((t) => ({
      path: t.path,
      size: t.size ?? 0,
      analyzed: analyzedSet.has(t.path),
    }));

  const metadata: RepoMetadata = {
    owner: repoData.owner.login,
    name: repoData.name,
    fullName: repoData.full_name,
    description: repoData.description,
    url: repoData.html_url,
    homepage: repoData.homepage,
    defaultBranch: branch,
    stars: repoData.stargazers_count,
    forks: repoData.forks_count,
    watchers: repoData.watchers_count,
    openIssues: repoData.open_issues_count,
    sizeKb: repoData.size,
    license: repoData.license?.spdx_id && repoData.license.spdx_id !== 'NOASSERTION'
      ? repoData.license.spdx_id
      : repoData.license?.name ?? null,
    language: repoData.language,
    topics: repoData.topics ?? [],
    createdAt: repoData.created_at,
    updatedAt: repoData.updated_at,
    pushedAt: repoData.pushed_at,
    isArchived: repoData.archived,
    visibility: repoData.visibility ?? 'public',
    avatarUrl: repoData.owner.avatar_url ?? null,
    languages,
    totalTreeFiles,
    totalTreeDirs,
    analyzedCodeFiles: analyzedSet.size,
    treeTruncated: Boolean(treeResp.truncated),
  };

  return {
    metadata,
    rawTree,
    tree,
    flatFiles,
    readmeContent: readmeContent.slice(0, 18000),
    manifests,
    sourceFiles,
    tsconfigPaths,
  };
}
