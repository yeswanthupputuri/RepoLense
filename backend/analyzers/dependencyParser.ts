import path from 'node:path';
import type {
  DependencyEdge,
  DependencyGraphData,
  DependencyNode,
  EdgeKind,
  ExternalDepStat,
  FileRole,
} from '../../shared/types/repo.ts';
import { detectLanguage } from '../services/github.ts';

interface ExtractedImport {
  specifier: string;
  kind: EdgeKind;
  /** Optional Python `from pkg import name` imported symbols for resolving submodules */
  names?: string[];
}

const JS_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs',
  '.vue', '.svelte', '.astro', '.json', '.css', '.scss', '.less',
];

const INDEX_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rs'];

function classifyRole(filePath: string): FileRole {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? '';

  if (/(\.test\.|\.spec\.|__tests__|__mocks__|\.stories\.)/.test(lower)) return 'test';
  if (/\.(css|scss|less)$/.test(lower)) return 'style';
  if (/(vite|next|tailwind|webpack|rollup|eslint|tsconfig|jsconfig|postcss)\.config|dockerfile/.test(base)) return 'config';
  if (/^(main|index|app|server|cli|mod|program|__main__)\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|php|rb|html)$/.test(base)) return 'entry';
  if (/\/(main|index|server|cli|app)\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt)$/.test(lower) && lower.split('/').length <= 3) return 'entry';
  if (/\/(routes|router|api|controllers|handlers|endpoints)\//.test(lower) || /route|controller|handler|endpoint/.test(base)) return 'api';
  if (/\/(store|state|redux|context|atoms|slices)\//.test(lower) || /store|context|provider|reducer|slice/.test(base)) return 'state';
  if (/\/(db|database|models|schemas|prisma|entities|repositories)\//.test(lower) || /schema|model|database|db\./.test(base)) return 'data';
  if (/\/(services|core|engine|lib|clients|adapters|workers)\//.test(lower) || /service|client|engine|parser/.test(base)) return 'service';
  if (/\/(components|ui|pages|views|screens|layouts|widgets)\//.test(lower) || /\.(tsx|jsx|vue|svelte|astro|html|htm)$/.test(lower)) return 'ui';
  if (/\/(utils|helpers|hooks|common|shared|constants|types)\//.test(lower) || /util|helper|hook|constant|type/.test(base)) return 'util';
  return 'module';
}

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx + 1).toLowerCase() : '';
}

function getDirectory(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(0, idx) : '(root)';
}

function normalizePosix(p: string): string {
  const norm = path.posix.normalize(p.replace(/\\/g, '/')).replace(/^(\.\/)+/, '').replace(/^\/+|\/+$/g, '');
  return norm === '.' ? '' : norm;
}

/**
 * Strip JS/TS/C-style comments while preserving string literals (avoids truncating URLs or swallowing imports).
 */
function stripCStyleComments(code: string): string {
  let out = '';
  let i = 0;
  const len = code.length;
  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];
    // String literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = code[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += code[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    // Line comment
    if (ch === '/' && next === '/') {
      while (i < len && code[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Strip Python `#` comments while preserving string literals.
 */
function stripPythonComments(code: string): string {
  return code
    .split('\n')
    .map((line) => {
      let quote: string | null = null;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quote) {
          if (c === '\\') {
            i++;
            continue;
          }
          if (c === quote) quote = null;
        } else {
          if (c === "'" || c === '"') {
            quote = c;
          } else if (c === '#') {
            return line.slice(0, i);
          }
        }
      }
      return line;
    })
    .join('\n');
}

function cleanSpecifier(raw: string): string {
  // Strip Vite/Webpack query suffixes like ?raw, ?url, ?inline and #hash
  return raw.trim().replace(/[?#].*$/, '');
}

function extractImports(content: string, ext: string): ExtractedImport[] {
  const results: ExtractedImport[] = [];
  const seen = new Set<string>();

  const push = (specifier: string, kind: EdgeKind, names?: string[]) => {
    const clean = kind === 'import' && specifier.startsWith('#') ? specifier.trim() : cleanSpecifier(specifier);
    if (!clean) return;
    const key = `${kind}:${clean}:${names?.join(',') ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ specifier: clean, kind, names });
  };

  if (['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro'].includes(ext)) {
    // For SFC files (.vue, .svelte, .astro), extract script blocks and style blocks cleanly if present
    let jsSource = content;
    if (ext === 'vue' || ext === 'svelte' || ext === 'astro') {
      const scriptBlocks: string[] = [];
      const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
      let sm: RegExpExecArray | null;
      while ((sm = scriptRe.exec(content)) !== null) {
        scriptBlocks.push(sm[1]);
      }
      // Astro frontmatter --- ... ---
      if (ext === 'astro') {
        const fmMatch = content.match(/^\s*---\r?\n([\s\S]*?)\r?\n---/);
        if (fmMatch) scriptBlocks.push(fmMatch[1]);
      }
      if (scriptBlocks.length > 0) {
        jsSource = scriptBlocks.join('\n');
      }
      const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
      while ((sm = styleRe.exec(content)) !== null) {
        const cssImportRe = /@(?:import|use|forward)\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?/g;
        let cm: RegExpExecArray | null;
        while ((cm = cssImportRe.exec(sm[1])) !== null) {
          if (!/^https?:/.test(cm[1])) push(cm[1], 'style');
        }
      }
    }

    const code = stripCStyleComments(jsSource);
    let m: RegExpExecArray | null;

    // 1. Named / default / namespace / type imports with `from '...'`
    // Explicitly prevent crossing semicolons so a side-effect import never swallows the next line
    const fromImportRe = /\bimport\s+(?:type\s+)?(?:[^;'"`()]+?\s+from\s+)['"]([^'"]+)['"]/g;
    while ((m = fromImportRe.exec(code)) !== null) {
      push(m[1], 'import');
    }

    // 2. Side-effect imports: `import './styles.css'` / `import 'dotenv/config'`
    const sideEffectRe = /(?:^|[;\n\r])[ \t]*import[ \t]+['"]([^'"]+)['"]/g;
    while ((m = sideEffectRe.exec(code)) !== null) {
      push(m[1], 'import');
    }

    // 3. Re-exports: `export { ... } from '...'`, `export * from '...'`, `export type { ... } from '...'`
    const reexportRe = /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[A-Za-z0-9_$]+)?|\{[^;}]*\})\s+from\s+['"]([^'"]+)['"]/g;
    while ((m = reexportRe.exec(code)) !== null) {
      push(m[1], 'reexport');
    }

    // 4. Dynamic imports: `import('./lazy')` or ``import(`./lazy`)``
    const dynamicImportRe = /\bimport\s*\(\s*['"`]([^'"`$]+)['"`]\s*\)/g;
    while ((m = dynamicImportRe.exec(code)) !== null) {
      push(m[1], 'dynamic');
    }

    // 5. CommonJS require: `require('./foo')` or ``require(`./foo`)``
    const requireRe = /\brequire\s*\(\s*['"`]([^'"`$]+)['"`]\s*\)/g;
    while ((m = requireRe.exec(code)) !== null) {
      push(m[1], 'require');
    }
  } else if (ext === 'py') {
    const code = stripPythonComments(content);
    let m: RegExpExecArray | null;

    // `from pkg import (a, b, c)` or `from . import foo, bar as baz`
    const fromRe = /^[ \t]*from[ \t]+(\.{0,5}[A-Za-z0-9_.]*)[ \t]+import[ \t]+(\([\s\S]*?\)|[^\n;]+)/gm;
    while ((m = fromRe.exec(code)) !== null) {
      const mod = m[1].trim();
      if (!mod || mod === '__future__') continue;
      const rawNames = m[2].replace(/[()]/g, '');
      const names = rawNames
        .split(',')
        .map((item) => item.trim().split(/\s+as\s+/)[0]?.trim() ?? '')
        .filter((n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n));
      push(mod, 'import', names);
    }

    // Single-line `import a, b as c` (using [ \t] so it never eats the next line!)
    const impRe = /^[ \t]*import[ \t]+([A-Za-z0-9_., \t]+)$/gm;
    while ((m = impRe.exec(code)) !== null) {
      const list = m[1].split(',');
      for (const item of list) {
        const mod = item.trim().split(/[ \t]+as[ \t]+/)[0]?.trim();
        if (mod && /^[A-Za-z_][A-Za-z0-9_.]*$/.test(mod)) push(mod, 'import');
      }
    }
  } else if (ext === 'go') {
    const code = stripCStyleComments(content);
    const blockRe = /\bimport\s*\(([\s\S]*?)\)/g;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(code)) !== null) {
      const lineRe = /["`]([^"`]+)["`]/g;
      let lm: RegExpExecArray | null;
      while ((lm = lineRe.exec(m[1])) !== null) {
        push(lm[1], 'import');
      }
    }
    const singleRe = /^[ \t]*import[ \t]+(?:[A-Za-z_.][A-Za-z0-9_]*[ \t]+)?["`]([^"`]+)["`]/gm;
    while ((m = singleRe.exec(code)) !== null) {
      push(m[1], 'import');
    }
  } else if (ext === 'rs') {
    const code = stripCStyleComments(content);
    let m: RegExpExecArray | null;
    const modRe = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+([A-Za-z0-9_]+)[ \t]*;/gm;
    while ((m = modRe.exec(code)) !== null) {
      push(`./${m[1]}`, 'import');
    }
    const useRe = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+(crate|super|self)::([A-Za-z0-9_:{}, \t*]+)/gm;
    while ((m = useRe.exec(code)) !== null) {
      const root = m[1];
      const body = m[2].split(';')[0]?.trim() ?? '';
      if (body.includes('{')) {
        const prefix = body.slice(0, body.indexOf('{')).replace(/::$/, '').trim();
        const inner = body.slice(body.indexOf('{') + 1, body.lastIndexOf('}'));
        for (const part of inner.split(',')) {
          const item = part.trim().split(/\s+as\s+/)[0]?.trim();
          if (!item || item === '*') continue;
          const full = prefix ? `${prefix}::${item}` : item;
          push(`${root}::${full}`, 'import');
        }
      } else {
        const cleaned = body.split(/\s+as\s+/)[0]?.trim();
        if (cleaned) push(`${root}::${cleaned}`, 'import');
      }
    }
  } else if (ext === 'java' || ext === 'kt') {
    const code = stripCStyleComments(content);
    const importRe = /^[ \t]*import[ \t]+(?:static[ \t]+)?([A-Za-z0-9_.*]+)[ \t]*;?/gm;
    let m: RegExpExecArray | null;
    while ((m = importRe.exec(code)) !== null) {
      const spec = m[1].replace(/\.\*$/, '');
      if (spec) push(spec, 'import');
    }
  } else if (ext === 'c' || ext === 'cpp' || ext === 'cc' || ext === 'h' || ext === 'hpp') {
    const code = stripCStyleComments(content);
    const incRe = /^[ \t]*#[ \t]*include[ \t]*"([^"]+)"/gm;
    let m: RegExpExecArray | null;
    while ((m = incRe.exec(code)) !== null) {
      push(m[1], 'import');
    }
  } else if (ext === 'php') {
    const code = stripCStyleComments(content);
    let m: RegExpExecArray | null;
    const reqRe = /\b(?:require|require_once|include|include_once)\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]([^'"]+)['"]\s*\)?/g;
    while ((m = reqRe.exec(code)) !== null) {
      push(m[1], 'require');
    }
    const useRe = /^[ \t]*use[ \t]+([A-Za-z0-9_\\]+)(?:[ \t]+as[ \t]+[A-Za-z0-9_]+)?[ \t]*;/gm;
    while ((m = useRe.exec(code)) !== null) {
      push(m[1], 'import');
    }
  } else if (ext === 'rb') {
    let m: RegExpExecArray | null;
    const relRe = /\brequire_relative\s*\(?\s*['"]([^'"]+)['"]\s*\)?/g;
    while ((m = relRe.exec(content)) !== null) {
      push(m[1].startsWith('.') ? m[1] : `./${m[1]}`, 'require');
    }
    const reqRe = /^[ \t]*require[ \t]*\(?\s*['"]([^'"]+)['"]\s*\)?/gm;
    while ((m = reqRe.exec(content)) !== null) {
      push(m[1], 'require');
    }
  } else if (ext === 'cs') {
    const code = stripCStyleComments(content);
    const usingRe = /^[ \t]*using[ \t]+(?:static[ \t]+)?([A-Za-z0-9_.]+)[ \t]*;/gm;
    let m: RegExpExecArray | null;
    while ((m = usingRe.exec(code)) !== null) {
      push(m[1], 'import');
    }
  } else if (ext === 'css' || ext === 'scss' || ext === 'less') {
    const cssRe = /@(?:import|use|forward)\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?/g;
    let m: RegExpExecArray | null;
    while ((m = cssRe.exec(content)) !== null) {
      if (!/^https?:|^data:/.test(m[1])) push(m[1], 'style');
    }
  } else if (ext === 'html' || ext === 'htm') {
    let m: RegExpExecArray | null;
    const scriptRe = /<script\b[^>]*\bsrc=['"]([^'"]+)['"]/gi;
    while ((m = scriptRe.exec(content)) !== null) {
      if (!/^https?:|^\/\//.test(m[1])) push(m[1], 'import');
    }
    const linkRe = /<link\b[^>]*\bhref=['"]([^'"]+\.(?:css|scss|less))['"]/gi;
    while ((m = linkRe.exec(content)) !== null) {
      if (!/^https?:|^\/\//.test(m[1])) push(m[1], 'style');
    }
  }

  return results;
}

function makeLookup(fileSet: Set<string>) {
  const lowerMap = new Map<string, string>();
  for (const fp of fileSet) {
    lowerMap.set(fp.toLowerCase(), fp);
  }
  const has = (p: string): string | null => {
    if (fileSet.has(p)) return p;
    return lowerMap.get(p.toLowerCase()) ?? null;
  };
  return has;
}

function tryMatchCandidate(
  basePath: string,
  has: (p: string) => string | null,
  ext: string,
  pkgEntryMap?: Map<string, string[]>
): string | null {
  const norm = normalizePosix(basePath);

  // Root or parent directory import (e.g. `require('..')`, `require('../..')`, `require('.')`, `import from '..'`)
  if (!norm) {
    if (pkgEntryMap?.has('')) {
      for (const entry of pkgEntryMap.get('')!) {
        const m = has(normalizePosix(entry));
        if (m) return m;
      }
    }
    for (const e of INDEX_EXTENSIONS) {
      const m = has(`index${e}`);
      if (m) return m;
    }
    if (ext === 'py') {
      const m = has('__init__.py') ?? has('__main__.py');
      if (m) return m;
    }
    if (ext === 'rs') {
      const m = has('src/lib.rs') ?? has('src/main.rs') ?? has('lib.rs') ?? has('mod.rs');
      if (m) return m;
    }
    return null;
  }

  const direct = has(norm);
  if (direct) return direct;

  // ESM TypeScript: ./foo.js -> ./foo.ts / ./foo.tsx
  if (/\.(js|jsx|mjs|cjs)$/i.test(norm)) {
    const stem = norm.replace(/\.(js|jsx|mjs|cjs)$/i, '');
    for (const candidateExt of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']) {
      const m = has(`${stem}${candidateExt}`);
      if (m) return m;
    }
  }

  if (ext === 'py') {
    const pyPath = norm.replace(/\./g, '/');
    return has(`${pyPath}.py`) ?? has(`${pyPath}/__init__.py`) ?? null;
  }

  if (ext === 'rs') {
    return has(`${norm}.rs`) ?? has(`${norm}/mod.rs`) ?? null;
  }

  if (ext === 'rb') {
    return has(`${norm}.rb`) ?? has(`${norm}/index.rb`) ?? null;
  }

  if (ext === 'php') {
    return has(`${norm}.php`) ?? has(`${norm}/index.php`) ?? null;
  }

  if (ext === 'css' || ext === 'scss' || ext === 'less') {
    const dir = path.posix.dirname(norm);
    const base = path.posix.basename(norm);
    const partial = dir === '.' ? `_${base}` : `${dir}/_${base}`;
    for (const e of ['.scss', '.css', '.less']) {
      const m = has(`${norm}${e}`) ?? has(`${partial}${e}`);
      if (m) return m;
    }
  }

  // If targeting a subfolder that has its own package.json entry
  if (pkgEntryMap?.has(norm)) {
    for (const entry of pkgEntryMap.get(norm)!) {
      const m = has(normalizePosix(entry));
      if (m) return m;
    }
  }

  for (const e of JS_EXTENSIONS) {
    const m = has(`${norm}${e}`);
    if (m) return m;
  }

  for (const e of INDEX_EXTENSIONS) {
    const m = has(`${norm}/index${e}`);
    if (m) return m;
  }

  return null;
}

interface PackageMeta {
  dir: string; // '' for root or 'packages/foo'
  name?: string;
  entries: string[];
  subpathExports: Record<string, string[]>;
  subpathImports: Record<string, string[]>;
}

function collectExportTargets(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectExportTargets(v, out);
  } else if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['import', 'default', 'require', 'module', 'types', 'browser', 'node']) {
      if (key in obj) collectExportTargets(obj[key], out);
    }
  }
}

function parsePackageManifests(manifests: Record<string, string>): PackageMeta[] {
  const list: PackageMeta[] = [];
  for (const [mPath, content] of Object.entries(manifests)) {
    if (path.posix.basename(mPath).toLowerCase() !== 'package.json') continue;
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const dir = path.posix.dirname(mPath);
      const dirClean = dir === '.' ? '' : dir;
      const prefix = dirClean ? `${dirClean}/` : '';
      const entries: string[] = [];
      const subpathExports: Record<string, string[]> = {};
      const subpathImports: Record<string, string[]> = {};

      for (const field of ['source', 'module', 'main']) {
        const val = parsed[field];
        if (typeof val === 'string' && val.trim()) {
          entries.push(`${prefix}${normalizePosix(val)}`);
        }
      }

      if (parsed.exports && typeof parsed.exports === 'object' && !Array.isArray(parsed.exports)) {
        const expObj = parsed.exports as Record<string, unknown>;
        for (const [k, v] of Object.entries(expObj)) {
          const targets: string[] = [];
          collectExportTargets(v, targets);
          const resolved = targets.map((t) => `${prefix}${normalizePosix(t)}`).filter(Boolean);
          if (k === '.' && resolved.length > 0) {
            entries.unshift(...resolved);
          } else if (k.startsWith('./') && resolved.length > 0) {
            subpathExports[k.slice(2)] = resolved;
          }
        }
      } else if (typeof parsed.exports === 'string') {
        entries.unshift(`${prefix}${normalizePosix(parsed.exports)}`);
      }

      if (parsed.imports && typeof parsed.imports === 'object' && !Array.isArray(parsed.imports)) {
        const impObj = parsed.imports as Record<string, unknown>;
        for (const [k, v] of Object.entries(impObj)) {
          if (!k.startsWith('#')) continue;
          const targets: string[] = [];
          collectExportTargets(v, targets);
          subpathImports[k] = targets.map((t) => `${prefix}${normalizePosix(t)}`).filter(Boolean);
        }
      }

      list.push({
        dir: dirClean,
        name: typeof parsed.name === 'string' ? parsed.name.trim() : undefined,
        entries: Array.from(new Set(entries)),
        subpathExports,
        subpathImports,
      });
    } catch {
      // Ignore invalid JSON
    }
  }
  return list.sort((a, b) => b.dir.length - a.dir.length);
}

function getPackageName(specifier: string, ext: string): string | null {
  if (
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('#') ||
    specifier.startsWith('node:') ||
    specifier.startsWith('crate::') ||
    specifier.startsWith('super::') ||
    specifier.startsWith('self::')
  ) {
    return null;
  }
  if (specifier.startsWith('@/') || specifier.startsWith('~/')) return null;
  if (ext === 'py') {
    const root = specifier.split('.')[0];
    return root || null;
  }
  if (ext === 'java' || ext === 'kt' || ext === 'cs') {
    const parts = specifier.split('.');
    return parts.slice(0, 2).join('.') || null;
  }
  if (ext === 'go') {
    const parts = specifier.split('/');
    if (parts.length >= 3 && parts[0].includes('.')) return parts.slice(0, 3).join('/');
    return parts[0] || null;
  }
  if (ext === 'c' || ext === 'cpp' || ext === 'cc' || ext === 'h' || ext === 'hpp') {
    return null;
  }
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0] || null;
}

interface GoModuleEntry {
  dir: string; // '' for root, or 'backend'
  moduleName: string;
}

function parseGoModules(manifests: Record<string, string>): GoModuleEntry[] {
  const entries: GoModuleEntry[] = [];
  for (const [manifestPath, content] of Object.entries(manifests)) {
    const base = path.posix.basename(manifestPath).toLowerCase();
    if (base !== 'go.mod') continue;
    const match = content.match(/^\s*module\s+([^\s]+)/m);
    if (!match) continue;
    const dir = path.posix.dirname(manifestPath);
    entries.push({
      dir: dir === '.' ? '' : dir,
      moduleName: match[1].trim(),
    });
  }
  // Prefer deepest enclosing go.mod first
  return entries.sort((a, b) => b.dir.length - a.dir.length);
}

function getCargoRoots(manifests: Record<string, string>): string[] {
  const roots: string[] = [];
  for (const manifestPath of Object.keys(manifests)) {
    if (path.posix.basename(manifestPath).toLowerCase() === 'cargo.toml') {
      const dir = path.posix.dirname(manifestPath);
      roots.push(dir === '.' ? '' : dir);
    }
  }
  return roots.sort((a, b) => b.length - a.length);
}

/**
 * Extract simple path aliases from tsconfig/jsconfig/vite.config content in manifests.
 */
export function extractAliasesFromManifests(manifests: Record<string, string>): Record<string, string[]> {
  const resolved: Record<string, string[]> = {};

  for (const [manifestPath, content] of Object.entries(manifests)) {
    const lower = manifestPath.toLowerCase();
    const base = path.posix.basename(lower);
    const dir = path.posix.dirname(manifestPath);
    const dirPrefix = dir === '.' ? '' : `${dir}/`;

    if (/^(tsconfig|jsconfig)(\..+)?\.json$/.test(base)) {
      try {
        const stripped = stripCStyleComments(content).replace(/,(\s*[}\]])/g, '$1');
        const parsed = JSON.parse(stripped) as {
          compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
        };
        const baseUrl = (parsed.compilerOptions?.baseUrl ?? '').replace(/^\.\//, '').replace(/\/$/, '');
        const rawPaths = parsed.compilerOptions?.paths ?? {};
        for (const [alias, targets] of Object.entries(rawPaths)) {
          if (!Array.isArray(targets)) continue;
          const mapped = targets.map((t) => {
            const clean = t.replace(/^\.\//, '');
            const joined = baseUrl && baseUrl !== '.' ? `${baseUrl}/${clean}` : clean;
            return `${dirPrefix}${joined}`;
          });
          resolved[alias] = [...(resolved[alias] ?? []), ...mapped];
        }
        // If baseUrl is set without paths, expose a wildcard alias prefix for bare imports
        if (baseUrl) {
          const basePrefix = baseUrl === '.' ? dirPrefix : `${dirPrefix}${baseUrl}/`;
          resolved[`__baseUrl__:${dirPrefix}`] = [basePrefix];
        }
      } catch {
        // Ignore unparseable JSONC files
      }
    } else if (/^vite\.config\.(ts|js|mjs|cjs)$/.test(base)) {
      // Catch common Vite alias patterns like '@': path.resolve(__dirname, './src') or '@': '/src'
      const aliasRe = /['"](@[^'"]*|[~$][^'"]*)['"]\s*:\s*(?:path\.resolve\([^,]+,\s*)?['"]([^'"]+)['"]/g;
      let m: RegExpExecArray | null;
      while ((m = aliasRe.exec(content)) !== null) {
        const aliasKey = m[1].endsWith('/') ? `${m[1]}*` : `${m[1]}/*`;
        const targetRaw = m[2].replace(/^\.\//, '').replace(/^\//, '').replace(/\/$/, '');
        const targetPattern = `${dirPrefix}${targetRaw}/*`;
        resolved[aliasKey] = [...(resolved[aliasKey] ?? []), targetPattern];
      }
    }
  }

  return resolved;
}

function findCycles(nodeIds: string[], edges: DependencyEdge[]): string[][] {
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) adj.set(id, []);
  for (const e of edges) {
    if (e.source !== e.target) adj.get(e.source)?.push(e.target);
  }

  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];

  function strongConnect(v: string) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);

      if (scc.length > 1) {
        cycles.push(scc.reverse());
      }
    }
  }

  for (const id of nodeIds) {
    if (!indices.has(id)) strongConnect(id);
  }

  return cycles;
}

function getAncestorPrefixes(filePath: string): string[] {
  const dir = path.posix.dirname(filePath);
  const prefixes: string[] = [''];
  if (dir === '.' || !dir) return prefixes;
  const parts = dir.split('/');
  for (let i = 1; i <= parts.length; i++) {
    prefixes.push(parts.slice(0, i).join('/'));
  }
  // Prefer deeper ancestor directories closer to the importing file first
  return prefixes.reverse();
}

export function buildDependencyGraph(
  sourceFiles: Record<string, string>,
  tsconfigPaths: Record<string, string[]>,
  manifests: Record<string, string>
): DependencyGraphData {
  const filePaths = Object.keys(sourceFiles);
  const fileSet = new Set(filePaths);
  const has = makeLookup(fileSet);

  const manifestAliases = extractAliasesFromManifests(manifests);
  const allAliases: Record<string, string[]> = { ...tsconfigPaths };
  for (const [k, vals] of Object.entries(manifestAliases)) {
    allAliases[k] = Array.from(new Set([...(allAliases[k] ?? []), ...vals]));
  }
  const baseUrlPrefixes = Object.entries(allAliases)
    .filter(([k]) => k.startsWith('__baseUrl__:'))
    .flatMap(([, vals]) => vals);

  const goModules = parseGoModules(manifests);
  const cargoRoots = getCargoRoots(manifests);
  const packages = parsePackageManifests(manifests);
  const pkgEntryMap = new Map<string, string[]>();
  const pkgByName = new Map<string, PackageMeta>();
  for (const pkg of packages) {
    if (pkg.entries.length > 0) pkgEntryMap.set(pkg.dir, pkg.entries);
    if (pkg.name) pkgByName.set(pkg.name, pkg);
  }

  // Suffix lookup index for Java/Kotlin/PHP/C#/C++ imports
  const pathBySuffix = new Map<string, string>();
  for (const fp of filePaths) {
    const parts = fp.toLowerCase().split('/');
    for (let i = 0; i < parts.length; i++) {
      const suffix = parts.slice(i).join('/');
      if (!pathBySuffix.has(suffix)) {
        pathBySuffix.set(suffix, fp);
      }
    }
  }

  const edgeMap = new Map<string, DependencyEdge>();
  const externalMap = new Map<string, Set<string>>();

  const addEdge = (source: string, target: string, kind: EdgeKind, specifier: string) => {
    if (!target || target === source) return;
    const edgeId = `${source}->${target}`;
    if (!edgeMap.has(edgeId)) {
      edgeMap.set(edgeId, { id: edgeId, source, target, kind, specifier });
    }
  };

  for (const filePath of filePaths) {
    const content = sourceFiles[filePath];
    const ext = getExtension(filePath);
    const dir = path.posix.dirname(filePath);
    const imports = extractImports(content, ext);
    const ancestors = getAncestorPrefixes(filePath);

    for (const imp of imports) {
      const spec = imp.specifier;
      let resolved: string | null = null;
      let resolvedAny = false;

      // 1. Relative imports (./foo, ../bar, .., ../.., ., .foo in Python)
      if (spec.startsWith('.')) {
        if (ext === 'py') {
          const leadingDots = spec.match(/^\.+/)?.[0].length ?? 1;
          const rest = spec.slice(leadingDots).replace(/\./g, '/');
          let baseDir = dir === '.' ? '' : dir;
          for (let i = 1; i < leadingDots; i++) {
            baseDir = baseDir.includes('/') ? path.posix.dirname(baseDir) : '';
          }
          const baseTarget = rest ? (baseDir ? `${baseDir}/${rest}` : rest) : baseDir;
          if (imp.names && imp.names.length > 0) {
            for (const sym of imp.names) {
              const symTarget = baseTarget ? `${baseTarget}/${sym}` : sym;
              const match = tryMatchCandidate(symTarget, has, ext, pkgEntryMap);
              if (match) {
                addEdge(filePath, match, imp.kind, `${spec}${rest ? '.' : ''}${sym}`);
                resolvedAny = true;
              }
            }
          }
          if (!resolvedAny) {
            resolved = tryMatchCandidate(baseTarget, has, ext, pkgEntryMap);
          }
        } else {
          resolved = tryMatchCandidate(path.posix.join(dir, spec), has, ext, pkgEntryMap);
        }
      }

      // 1b. Self-package imports & Node subpath `#imports` from package.json
      if (!resolved && !resolvedAny && !spec.startsWith('.') && ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].includes(ext)) {
        if (spec.startsWith('#')) {
          const enclosingPkg = packages.find((p) => p.dir === '' || filePath.startsWith(`${p.dir}/`));
          if (enclosingPkg) {
            for (const [pattern, targets] of Object.entries(enclosingPkg.subpathImports)) {
              const prefix = pattern.replace(/\*$/, '');
              if (pattern === spec || (pattern.endsWith('*') && spec.startsWith(prefix))) {
                const rem = pattern.endsWith('*') ? spec.slice(prefix.length) : '';
                for (const t of targets) {
                  resolved = tryMatchCandidate(t.replace(/\*$/, '') + rem, has, ext, pkgEntryMap);
                  if (resolved) break;
                }
              }
              if (resolved) break;
            }
          }
        } else {
          for (const [pkgName, pkg] of pkgByName.entries()) {
            const pfx = pkg.dir ? `${pkg.dir}/` : '';
            const remapBuildDir = (candidate: string): string[] => {
              const norm = normalizePosix(candidate);
              const stripped = norm.replace(/^(dist|distribution|build|out|esm|cjs|mjs|umd)\//i, '');
              const out = [norm];
              if (stripped !== norm) {
                out.push(`${pfx}src/${stripped}`, `${pfx}source/${stripped}`, `${pfx}lib/${stripped}`, `${pfx}${stripped}`);
              }
              return out;
            };
            if (spec === pkgName) {
              resolved = tryMatchCandidate(pkg.dir, has, ext, pkgEntryMap);
              if (!resolved) {
                for (const entry of pkg.entries) {
                  for (const cand of remapBuildDir(entry)) {
                    resolved = tryMatchCandidate(cand, has, ext, pkgEntryMap);
                    if (resolved) break;
                  }
                  if (resolved) break;
                }
              }
              if (!resolved) {
                for (const srcRoot of ['src', 'source', 'lib', 'app']) {
                  resolved = tryMatchCandidate(`${pfx}${srcRoot}`, has, ext, pkgEntryMap);
                  if (resolved) break;
                }
              }
              if (resolved) break;
            } else if (spec.startsWith(`${pkgName}/`)) {
              const sub = spec.slice(pkgName.length + 1);
              if (pkg.subpathExports[sub]) {
                for (const t of pkg.subpathExports[sub]) {
                  for (const cand of remapBuildDir(t)) {
                    resolved = tryMatchCandidate(cand, has, ext, pkgEntryMap);
                    if (resolved) break;
                  }
                  if (resolved) break;
                }
              }
              if (!resolved) {
                for (const cand of [
                  `${pfx}${sub}`,
                  `${pfx}src/${sub}`,
                  `${pfx}source/${sub}`,
                  `${pfx}lib/${sub}`,
                  `${pfx}app/${sub}`,
                ]) {
                  resolved = tryMatchCandidate(cand, has, ext, pkgEntryMap);
                  if (resolved) break;
                }
              }
              if (resolved) break;
            }
          }
        }
      }

      // 2. Root-relative imports in Vite/Next/HTML/CSS (`/src/main.tsx`, `/styles.css`)
      if (!resolved && !resolvedAny && spec.startsWith('/')) {
        const stripped = spec.replace(/^\/+/, '');
        for (const prefix of [...ancestors, 'src', 'public', 'app']) {
          const cand = prefix ? `${prefix}/${stripped}` : stripped;
          resolved = tryMatchCandidate(cand, has, ext, pkgEntryMap);
          if (resolved) break;
        }
      }

      // 3. TypeScript / JS / Vite path aliases (@/, ~/, tsconfig/jsconfig paths, baseUrl)
      if (
        !resolved &&
        !resolvedAny &&
        ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro', 'css', 'scss', 'less'].includes(ext)
      ) {
        for (const [alias, targets] of Object.entries(allAliases)) {
          if (alias.startsWith('__baseUrl__:')) continue;
          const prefix = alias.replace(/\*$/, '');
          if (!prefix) continue;
          if (spec === prefix || spec.startsWith(prefix)) {
            const remainder = spec.slice(prefix.length);
            for (const target of targets) {
              const targetPath = target.replace(/\*$/, '') + remainder;
              resolved = tryMatchCandidate(targetPath, has, ext, pkgEntryMap);
              if (resolved) break;
            }
          }
          if (resolved) break;
        }

        // Common `@/` and `~/` convention across monorepos/subfolders
        if (!resolved && (spec.startsWith('@/') || spec.startsWith('~/'))) {
          const clean = spec.slice(2);
          for (const prefix of ancestors) {
            const base = prefix ? `${prefix}/` : '';
            resolved =
              tryMatchCandidate(`${base}src/${clean}`, has, ext, pkgEntryMap) ||
              tryMatchCandidate(`${base}app/${clean}`, has, ext, pkgEntryMap) ||
              tryMatchCandidate(`${base}${clean}`, has, ext, pkgEntryMap);
            if (resolved) break;
          }
        }

        // Try baseUrl prefixes & bare src/... app/... imports
        if (!resolved && !spec.startsWith('.')) {
          for (const bu of baseUrlPrefixes) {
            resolved = tryMatchCandidate(`${bu}${spec}`, has, ext, pkgEntryMap);
            if (resolved) break;
          }
          if (!resolved && /^(src|app|lib|server|components|pages|utils|hooks|services|store|routes|shared)\//.test(spec)) {
            for (const prefix of ancestors) {
              const base = prefix ? `${prefix}/` : '';
              resolved = tryMatchCandidate(`${base}${spec}`, has, ext, pkgEntryMap);
              if (resolved) break;
            }
          }
        }
      }

      // 4. Python non-relative module imports (`from app.services import user`, `from services import auth`, `import config`)
      if (!resolved && !resolvedAny && ext === 'py' && !spec.startsWith('.')) {
        const modPath = spec.replace(/\./g, '/');
        const roots = Array.from(new Set([...ancestors, '', 'src', 'app', 'backend', 'backend/app', 'server', 'api']));

        if (imp.names && imp.names.length > 0) {
          for (const sym of imp.names) {
            for (const root of roots) {
              const cand = root ? `${root}/${modPath}/${sym}` : `${modPath}/${sym}`;
              const match = tryMatchCandidate(cand, has, ext);
              if (match) {
                addEdge(filePath, match, imp.kind, `${spec}.${sym}`);
                resolvedAny = true;
                break;
              }
            }
          }
        }

        if (!resolvedAny) {
          for (const root of roots) {
            const cand = root ? `${root}/${modPath}` : modPath;
            resolved = tryMatchCandidate(cand, has, ext);
            if (resolved) break;
          }
        }
      }

      // 5. Go internal module imports (supports nested go.mod in monorepos/subfolders)
      if (!resolved && !resolvedAny && ext === 'go') {
        const enclosing = goModules.find((gm) => gm.dir === '' || filePath.startsWith(`${gm.dir}/`));
        if (enclosing && spec.startsWith(`${enclosing.moduleName}/`)) {
          const rel = spec.slice(enclosing.moduleName.length + 1);
          const targetDir = enclosing.dir ? `${enclosing.dir}/${rel}` : rel;
          const matches = filePaths.filter((fp) => fp.endsWith('.go') && path.posix.dirname(fp) === targetDir);
          if (matches.length > 0) {
            // Link to primary package file (prefer same folder name or non-test file)
            const nonTest = matches.filter((m) => !m.endsWith('_test.go'));
            const pool = nonTest.length > 0 ? nonTest : matches;
            const preferred = pool.find((m) => path.posix.basename(m, '.go') === path.posix.basename(rel)) ?? pool[0];
            resolved = preferred;
          }
        }
      }

      // 6. Rust crate:: / super:: / self:: imports
      if (!resolved && !resolvedAny && ext === 'rs') {
        const enclosingRoot = cargoRoots.find((r) => r === '' || filePath.startsWith(`${r}/`)) ?? '';
        const srcRoot = enclosingRoot ? `${enclosingRoot}/src` : 'src';
        if (spec.startsWith('crate::')) {
          const parts = spec.slice('crate::'.length).split('::').filter(Boolean);
          for (let len = parts.length; len >= 1; len--) {
            const cand = `${srcRoot}/${parts.slice(0, len).join('/')}`;
            resolved = tryMatchCandidate(cand, has, ext);
            if (resolved) break;
          }
        } else if (spec.startsWith('super::')) {
          const parentDir = dir.includes('/') ? path.posix.dirname(dir) : '';
          const parts = spec.slice('super::'.length).split('::').filter(Boolean);
          for (let len = parts.length; len >= 1; len--) {
            const cand = parentDir ? `${parentDir}/${parts.slice(0, len).join('/')}` : parts.slice(0, len).join('/');
            resolved = tryMatchCandidate(cand, has, ext);
            if (resolved) break;
          }
        } else if (spec.startsWith('self::')) {
          const parts = spec.slice('self::'.length).split('::').filter(Boolean);
          for (let len = parts.length; len >= 1; len--) {
            const cand = dir === '.' ? parts.slice(0, len).join('/') : `${dir}/${parts.slice(0, len).join('/')}`;
            resolved = tryMatchCandidate(cand, has, ext);
            if (resolved) break;
          }
        }
      }

      // 7. Java / Kotlin package imports
      if (!resolved && !resolvedAny && (ext === 'java' || ext === 'kt')) {
        const rel = spec.replace(/\./g, '/').toLowerCase();
        const exts = ext === 'java' ? ['.java', '.kt'] : ['.kt', '.java'];
        for (const e of exts) {
          const found = pathBySuffix.get(`${rel}${e}`);
          if (found) {
            resolved = found;
            break;
          }
        }
      }

      // 8. C / C++ header includes
      if (!resolved && !resolvedAny && ['c', 'cpp', 'cc', 'h', 'hpp'].includes(ext)) {
        const clean = normalizePosix(spec);
        resolved =
          has(path.posix.join(dir, clean)) ??
          has(clean) ??
          pathBySuffix.get(clean.toLowerCase()) ??
          null;
      }

      // 9. PHP require/include & PSR-4 use
      if (!resolved && !resolvedAny && ext === 'php') {
        if (spec.includes('\\')) {
          const rel = spec.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
          resolved = pathBySuffix.get(`${rel}.php`) ?? null;
        } else {
          resolved =
            tryMatchCandidate(path.posix.join(dir, spec), has, ext) ??
            tryMatchCandidate(spec, has, ext);
        }
      }

      // 10. Ruby require
      if (!resolved && !resolvedAny && ext === 'rb' && !spec.startsWith('.')) {
        for (const prefix of [...ancestors, 'lib', 'app']) {
          const cand = prefix ? `${prefix}/${spec}` : spec;
          resolved = tryMatchCandidate(cand, has, ext);
          if (resolved) break;
        }
      }

      // 11. C# using Namespace.Sub -> best-effort folder/class match
      if (!resolved && !resolvedAny && ext === 'cs') {
        const parts = spec.split('.');
        const last = parts[parts.length - 1]?.toLowerCase();
        if (last) {
          const candidate = filePaths.find(
            (fp) => fp.endsWith('.cs') && path.posix.basename(fp, '.cs').toLowerCase() === last
          );
          if (candidate) resolved = candidate;
        }
      }

      if (resolved && resolved !== filePath) {
        addEdge(filePath, resolved, imp.kind, spec);
        resolvedAny = true;
      }

      if (!resolvedAny) {
        const pkg = getPackageName(spec, ext);
        if (pkg && !pkg.includes(':')) {
          if (!externalMap.has(pkg)) externalMap.set(pkg, new Set());
          externalMap.get(pkg)!.add(filePath);
        }
      }
    }
  }

  const edges = Array.from(edgeMap.values());
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const fp of filePaths) {
    inDegree.set(fp, 0);
    outDegree.set(fp, 0);
  }
  for (const e of edges) {
    outDegree.set(e.source, (outDegree.get(e.source) ?? 0) + 1);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  const cycles = findCycles(filePaths, edges);
  const cycleSet = new Set(cycles.flat());

  const nodes: DependencyNode[] = filePaths.map((fp) => {
    const content = sourceFiles[fp];
    return {
      id: fp,
      label: fp.split('/').pop() ?? fp,
      directory: getDirectory(fp),
      extension: getExtension(fp),
      language: detectLanguage(fp),
      role: classifyRole(fp),
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      lineCount: content.split('\n').length,
      importCount: outDegree.get(fp) ?? 0,
      importedByCount: inDegree.get(fp) ?? 0,
      inCycle: cycleSet.has(fp),
    };
  });

  const externalDependencies: ExternalDepStat[] = Array.from(externalMap.entries())
    .map(([name, files]) => ({
      name,
      count: files.size,
      files: Array.from(files),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  const directories = Array.from(new Set(nodes.map((n) => n.directory))).sort();
  let topFanIn: { id: string; count: number } | null = null;
  let topFanOut: { id: string; count: number } | null = null;
  let isolatedNodes = 0;

  for (const n of nodes) {
    if (n.importCount === 0 && n.importedByCount === 0) isolatedNodes++;
    if (!topFanIn || n.importedByCount > topFanIn.count) {
      topFanIn = { id: n.id, count: n.importedByCount };
    }
    if (!topFanOut || n.importCount > topFanOut.count) {
      topFanOut = { id: n.id, count: n.importCount };
    }
  }

  return {
    nodes,
    edges,
    cycles,
    externalDependencies,
    directories,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      isolatedNodes,
      cycleCount: cycles.length,
      topFanIn: topFanIn && topFanIn.count > 0 ? topFanIn : null,
      topFanOut: topFanOut && topFanOut.count > 0 ? topFanOut : null,
      avgConnections: nodes.length > 0 ? Math.round(((edges.length * 2) / nodes.length) * 10) / 10 : 0,
    },
  };
}
