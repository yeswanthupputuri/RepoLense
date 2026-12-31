import JSZip from 'jszip';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FileTreeNode, RepoMetadata } from '../../shared/types/repo.ts';
import { detectLanguage, type FetchedRepoBundle, type RawTreeItem } from './github.ts';

const MAX_COMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_DECOMPRESSED_BYTES = 40 * 1024 * 1024; // 40 MB safety cap against zip bombs
const MAX_EXTRACTED_FILES = 800;
const MAX_SINGLE_FILE_BYTES = 180 * 1024; // 180 KB per text file kept in memory

const CODE_EXTENSIONS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'go', 'rs', 'java', 'kt', 'rb', 'php',
  'cs', 'cpp', 'cc', 'c', 'h', 'hpp',
  'vue', 'svelte', 'astro', 'css', 'scss', 'less', 'html', 'htm',
]);

const TEXT_EXTENSIONS = new Set([
  ...CODE_EXTENSIONS,
  'json', 'yaml', 'yml', 'toml', 'md', 'mdx', 'txt', 'rst',
  'html', 'xml', 'sql', 'sh', 'bash', 'zsh', 'prisma', 'graphql', 'gql',
  'env', 'example', 'gitignore', 'dockerfile', 'makefile', 'gradle', 'properties',
]);

const IGNORED_DIRS = [
  'node_modules/', 'dist/', 'build/', '.next/', '.nuxt/', 'out/',
  'coverage/', '.git/', 'vendor/', 'target/', '__pycache__/',
  '.venv/', 'venv/', '.cache/', 'storybook-static/', '.turbo/',
  '__macosx/', '.idea/', '.vscode/', 'bin/', 'obj/',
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
  /\.ds_store$/i,
  /\.(png|jpg|jpeg|gif|webp|ico|svg|woff|woff2|ttf|eot|pdf|zip|tar|gz|rar|7z|mp4|mp3|wav|wasm|exe|dll|so|dylib|pyc|class|jar|bin)$/i,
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
  'cmakelists.txt',
]);

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx + 1).toLowerCase() : '';
}

function isIgnoredEntry(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (IGNORED_DIRS.some((dir) => lower.startsWith(dir) || lower.includes(`/${dir}`))) {
    return true;
  }
  if (IGNORED_FILE_PATTERNS.some((re) => re.test(lower))) {
    return true;
  }
  return false;
}

function sanitizeZipPath(rawName: string): string | null {
  if (!rawName || rawName.includes('\0')) return null;
  const slashNorm = rawName.replace(/\\/g, '/').trim();
  if (slashNorm.startsWith('/') || /^[A-Za-z]:/.test(slashNorm)) return null;
  const normalized = path.posix.normalize(slashNorm).replace(/^(\.\/)+/, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    return null;
  }
  return normalized.replace(/\/+$/, '');
}

function isProbablyText(filePath: string): boolean {
  const base = (filePath.split('/').pop() ?? '').toLowerCase();
  if (MANIFEST_NAMES.has(base) || /^readme(\.|$)/.test(base) || /^license(\.|$)/.test(base) || base === 'dockerfile' || base === 'makefile') {
    return true;
  }
  const ext = getExtension(filePath);
  if (!ext) return false;
  return TEXT_EXTENSIONS.has(ext);
}

function hasBinaryBytes(buf: Buffer): boolean {
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function scoreFilePriority(filePath: string, size: number): number {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? '';
  const depth = filePath.split('/').length - 1;
  let score = Math.max(0, 20 - depth * 4);

  if (/^(main|index|app|server|cli|mod|lib|init|program|application)\./.test(base)) score += 35;
  if (/route|router|controller|handler|endpoint|middleware/.test(lower)) score += 26;
  if (/service|store|context|provider|hook|client|engine|core|parser|graph|schema|model|db|api/.test(lower)) score += 22;
  if (/^src\/|^app\/|^lib\/|^server\/|^pkg\/|^cmd\/|^internal\/|^packages\/[^/]+\/src\//.test(lower)) score += 16;
  if (/component|page|layout|view|screen/.test(lower)) score += 12;
  if (/(\.test\.|\.spec\.|__tests__|__mocks__|\.stories\.|fixture|example|demo|benchmark|migration)/.test(lower)) score -= 28;
  if (size >= 300 && size <= 35000) score += 8;
  if (size > 65000) score -= 20;
  return score;
}

function buildFileTree(files: Array<{ path: string; size: number }>, analyzedSet: Set<string>, maxItems = 500): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const dirMap = new Map<string, FileTreeNode>();

  const ensureDir = (dirPath: string): FileTreeNode => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split('/');
    const node: FileTreeNode = {
      path: dirPath,
      name: parts[parts.length - 1],
      type: 'tree',
      children: [],
    };
    dirMap.set(dirPath, node);
    if (parts.length === 1) {
      root.push(node);
    } else {
      ensureDir(parts.slice(0, -1).join('/')).children!.push(node);
    }
    return node;
  };

  for (const file of files.slice(0, maxItems)) {
    const parts = file.path.split('/');
    const node: FileTreeNode = {
      path: file.path,
      name: parts[parts.length - 1],
      type: 'blob',
      size: file.size,
      language: detectLanguage(file.path),
      analyzed: analyzedSet.has(file.path),
    };
    if (parts.length === 1) {
      root.push(node);
    } else {
      ensureDir(parts.slice(0, -1).join('/')).children!.push(node);
    }
  }

  const sortRecursive = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'tree' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children) sortRecursive(n.children);
    }
  };
  sortRecursive(root);
  return root;
}

function parseTsconfigPaths(content: string): Record<string, string[]> {
  try {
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

function sanitizeArchiveName(rawName: string): string {
  const base = rawName.replace(/\.zip$/i, '').replace(/[^A-Za-z0-9._-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (base || 'uploaded-codebase').slice(0, 64);
}

export async function extractZipRepositoryBundle(
  buffer: Buffer,
  rawFileName: string
): Promise<FetchedRepoBundle & { allTextFiles: Record<string, string> }> {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded ZIP file is empty.');
  }
  if (buffer.length > MAX_COMPRESSED_BYTES) {
    throw new Error('ZIP file exceeds the 25 MB upload limit.');
  }
  // Check PK ZIP signature (0x50 0x4B)
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Invalid file format. Please upload a valid .zip archive.');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Could not read the ZIP archive. Ensure it is not corrupted or password-protected.');
  }

  // Collect valid non-directory paths first
  const rawEntries: Array<{ entry: JSZip.JSZipObject; cleanPath: string }> = [];
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const cleanPath = sanitizeZipPath(name);
    if (!cleanPath) continue;
    rawEntries.push({ entry, cleanPath });
  }

  if (rawEntries.length === 0) {
    throw new Error('No readable files were found inside the ZIP archive.');
  }

  // Strip a single shared top-level wrapper folder (common in GitHub downloads / folder zips)
  const firstSegments = new Set(
    rawEntries
      .filter((e) => !isIgnoredEntry(e.cleanPath))
      .map((e) => (e.cleanPath.includes('/') ? e.cleanPath.split('/')[0] : ''))
  );
  const sharedRoot =
    firstSegments.size === 1 && !firstSegments.has('')
      ? Array.from(firstSegments)[0]
      : null;

  const normalizedEntries = rawEntries
    .map(({ entry, cleanPath }) => {
      const stripped =
        sharedRoot && cleanPath.startsWith(`${sharedRoot}/`)
          ? cleanPath.slice(sharedRoot.length + 1)
          : cleanPath;
      return { entry, relPath: stripped };
    })
    .filter(({ relPath }) => relPath && !isIgnoredEntry(relPath));

  if (normalizedEntries.length === 0) {
    throw new Error('No source files remained after skipping ignored folders (like node_modules or build output).');
  }

  const allTextFiles: Record<string, string> = {};
  const manifests: Record<string, string> = {};
  const flatFiles: Array<{ path: string; size: number; analyzed: boolean }> = [];
  const rawTree: RawTreeItem[] = [];
  const dirSet = new Set<string>();
  const langBytes = new Map<string, number>();

  let totalDecompressed = 0;
  let readmeContent = '';
  let truncated = false;

  for (const { entry, relPath } of normalizedEntries) {
    if (flatFiles.length >= MAX_EXTRACTED_FILES) {
      truncated = true;
      break;
    }

    // Track parent directories
    const parts = relPath.split('/');
    for (let i = 1; i < parts.length; i++) {
      dirSet.add(parts.slice(0, i).join('/'));
    }

    if (!isProbablyText(relPath)) continue;

    let fileBuf: Buffer;
    let entryTooLarge = false;
    try {
      const remainingBudget = MAX_DECOMPRESSED_BYTES - totalDecompressed;
      const limit = Math.min(MAX_SINGLE_FILE_BYTES, remainingBudget);
      if (limit <= 0) {
        truncated = true;
        break;
      }
      const stream = entry.nodeStream('nodebuffer');
      const chunks: Buffer[] = [];
      let bytesRead = 0;
      fileBuf = await new Promise<Buffer>((resolve, reject) => {
        let settled = false;
        stream.on('data', (chunk: Buffer) => {
          if (settled) return;
          bytesRead += chunk.length;
          if (bytesRead > limit) {
            settled = true;
            entryTooLarge = true;
            stream.pause();
            if ('destroy' in stream && typeof stream.destroy === 'function') {
              stream.destroy();
            }
            resolve(Buffer.alloc(0));
            return;
          }
          chunks.push(chunk);
        });
        stream.on('end', () => {
          if (!settled) {
            settled = true;
            resolve(Buffer.concat(chunks));
          }
        });
        stream.on('error', (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      });
    } catch {
      continue;
    }

    if (entryTooLarge) {
      if (totalDecompressed + MAX_SINGLE_FILE_BYTES > MAX_DECOMPRESSED_BYTES) {
        truncated = true;
        break;
      }
      rawTree.push({ path: relPath, mode: '100644', type: 'blob', size: MAX_SINGLE_FILE_BYTES + 1, sha: '' });
      continue;
    }

    totalDecompressed += fileBuf.length;

    if (hasBinaryBytes(fileBuf)) continue;

    const text = fileBuf.toString('utf8');
    allTextFiles[relPath] = text;

    const size = fileBuf.length;
    flatFiles.push({ path: relPath, size, analyzed: false });
    rawTree.push({ path: relPath, mode: '100644', type: 'blob', size, sha: '' });

    const lower = relPath.toLowerCase();
    const base = lower.split('/').pop() ?? '';

    if (!readmeContent && /^readme(\.(md|mdx|rst|txt))?$/i.test(relPath)) {
      readmeContent = text.slice(0, 18000);
    }

    if (
      (MANIFEST_NAMES.has(lower) ||
        (!lower.includes('/') && MANIFEST_NAMES.has(base)) ||
        (parts.length <= 3 &&
          (base === 'package.json' ||
            base === 'pyproject.toml' ||
            base === 'cargo.toml' ||
            base === 'go.mod' ||
            base === 'jsconfig.json' ||
            base === 'tsconfig.json' ||
            base === 'tsconfig.app.json' ||
            base === 'vite.config.ts' ||
            base === 'vite.config.js'))) &&
      Object.keys(manifests).length < 20
    ) {
      manifests[relPath] = text;
    }

    const lang = detectLanguage(relPath);
    if (lang !== 'Text' && lang !== 'Markdown' && lang !== 'JSON' && lang !== 'YAML' && lang !== 'TOML') {
      langBytes.set(lang, (langBytes.get(lang) ?? 0) + size);
    }
  }

  if (flatFiles.length === 0) {
    throw new Error('No readable text or code files were found in the uploaded ZIP archive.');
  }

  // Pick up to 200 code files already extracted in memory so internal dependency edges are not dropped
  const sourceEntries = flatFiles
    .filter((f) => CODE_EXTENSIONS.has(getExtension(f.path)))
    .map((f) => ({ ...f, score: scoreFilePriority(f.path, f.size) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 200);

  const sourceFiles: Record<string, string> = {};
  const analyzedSet = new Set<string>();
  for (const item of sourceEntries) {
    sourceFiles[item.path] = allTextFiles[item.path];
    analyzedSet.add(item.path);
  }

  for (const f of flatFiles) {
    f.analyzed = analyzedSet.has(f.path);
  }

  const totalLangBytes = Array.from(langBytes.values()).reduce((sum, n) => sum + n, 0);
  const languages = Array.from(langBytes.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: totalLangBytes > 0 ? Math.round((bytes / totalLangBytes) * 1000) / 10 : 0,
    }));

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

  const tree = buildFileTree(flatFiles, analyzedSet, 500);
  const displayName = sanitizeArchiveName(sharedRoot || rawFileName);
  const shortId = crypto.randomBytes(4).toString('hex');
  const uniqueSlug = `${displayName}-${shortId}`.slice(0, 96);
  const nowIso = new Date().toISOString();

  const metadata: RepoMetadata = {
    owner: 'local',
    name: uniqueSlug,
    fullName: displayName,
    description: `Uploaded ZIP archive (${flatFiles.length} readable files extracted in memory).`,
    url: '',
    homepage: null,
    defaultBranch: 'upload',
    stars: 0,
    forks: 0,
    watchers: 0,
    openIssues: 0,
    sizeKb: Math.max(1, Math.round(buffer.length / 1024)),
    license: null,
    language: languages[0]?.name ?? null,
    topics: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    pushedAt: nowIso,
    isArchived: false,
    visibility: 'local',
    avatarUrl: null,
    languages,
    totalTreeFiles: flatFiles.length,
    totalTreeDirs: dirSet.size,
    analyzedCodeFiles: analyzedSet.size,
    treeTruncated: truncated,
    sourceType: 'zip',
  };

  return {
    metadata,
    rawTree,
    tree,
    flatFiles,
    readmeContent,
    manifests,
    sourceFiles,
    tsconfigPaths,
    allTextFiles,
  };
}
