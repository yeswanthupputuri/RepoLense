import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  fetchGitHubRepositoryBundle,
  fetchRawFileContent,
  parseGitHubUrl,
} from './backend/services/github.ts';
import { buildDependencyGraph } from './backend/analyzers/dependencyParser.ts';
import { extractZipRepositoryBundle } from './backend/services/zipExtractor.ts';
import { analyzeRepositoryWithAI } from './backend/services/gemini.ts';
import { runSecurityScan, SECURITY_LOCKFILE_NAMES } from './backend/analyzers/securityScanner.ts';
import type { AnalyzedRepoPayload, SecurityScanReport } from './shared/types/repo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface CachedRepo {
  payload: AnalyzedRepoPayload;
  sourceFiles: Record<string, string>;
  manifests: Record<string, string>;
  allTextFiles?: Record<string, string>;
  securityReport?: SecurityScanReport;
  cachedAt: number;
}

const repoCache = new Map<string, CachedRepo>();
const MAX_CACHE_ENTRIES = 12;

function saveToCache(key: string, entry: CachedRepo) {
  if (repoCache.has(key)) repoCache.delete(key);
  repoCache.set(key, entry);
  if (repoCache.size > MAX_CACHE_ENTRIES) {
    const oldest = repoCache.keys().next().value;
    if (oldest) repoCache.delete(oldest);
  }
}

const AnalyzeSchema = z.object({
  url: z.string().min(3).max(400),
  forceRefresh: z.boolean().optional(),
});

const FileSchema = z.object({
  owner: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  branch: z.string().regex(/^[A-Za-z0-9._/-]{1,100}$/),
  path: z.string().min(1).max(500),
});

const SecurityScanSchema = z.object({
  repoId: z.string().min(3).max(220),
  forceRescan: z.boolean().optional(),
});

function extractApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'Unexpected server error.';
  const errName = err instanceof Error ? err.name : '';
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('GEMINI_API_KEY')) {
    return { status: 400, message: 'Gemini API key issue detected. Check GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: msg };
  }
  if (
    errName === 'TimeoutError' ||
    errName === 'AbortError' ||
    msg.toLowerCase().includes('timed out') ||
    msg.includes('504')
  ) {
    return {
      status: 504,
      message: msg.includes('Repository analysis timed out')
        ? msg
        : 'Analysis timed out while waiting for an external service. Please try again.',
    };
  }
  if (
    msg.includes('503') ||
    msg.toLowerCase().includes('high demand') ||
    msg.includes('service_unavailable')
  ) {
    return {
      status: 503,
      message: msg.includes('Gemini models are temporarily')
        ? msg
        : 'Gemini models are temporarily experiencing high demand (503). Please try again shortly.',
    };
  }
  if (msg.includes('not found') || msg.includes('404')) {
    return { status: 404, message: msg };
  }
  if (
    msg.includes('Invalid') ||
    msg.includes('Only public github.com') ||
    msg.includes('Please enter') ||
    msg.includes('ZIP') ||
    msg.includes('No readable') ||
    msg.includes('No source files')
  ) {
    return { status: 400, message: msg };
  }
  return { status: 500, message: msg };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/analyze', async (req, res) => {
    const parsed = AnalyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid GitHub repository URL.' });
      return;
    }

    try {
      const ref = parseGitHubUrl(parsed.data.url);
      const cacheKey = `${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}${ref.branch ? `@${ref.branch}` : ''}`;

      if (!parsed.data.forceRefresh && repoCache.has(cacheKey)) {
        const cached = repoCache.get(cacheKey)!;
        res.json(cached.payload);
        return;
      }

      const bundle = await fetchGitHubRepositoryBundle(ref);
      const dependencyGraph = buildDependencyGraph(
        bundle.sourceFiles,
        bundle.tsconfigPaths,
        bundle.manifests
      );

      const analysis = await analyzeRepositoryWithAI(
        bundle.metadata,
        bundle.readmeContent,
        bundle.manifests,
        bundle.flatFiles,
        dependencyGraph,
        bundle.sourceFiles
      );

      const payload: AnalyzedRepoPayload = {
        id: cacheKey,
        analyzedAt: new Date().toISOString(),
        metadata: bundle.metadata,
        tree: bundle.tree,
        flatFiles: bundle.flatFiles,
        dependencyGraph,
        analysis,
        readmePreview: bundle.readmeContent.slice(0, 12000),
      };

      const fullKey = `${bundle.metadata.owner.toLowerCase()}/${bundle.metadata.name.toLowerCase()}@${bundle.metadata.defaultBranch}`;
      const entry: CachedRepo = {
        payload,
        sourceFiles: bundle.sourceFiles,
        manifests: bundle.manifests,
        cachedAt: Date.now(),
      };
      saveToCache(cacheKey, entry);
      if (fullKey !== cacheKey) saveToCache(fullKey, entry);

      res.json(payload);
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post(
    '/api/analyze-zip',
    express.raw({
      type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      limit: '25mb',
    }),
    async (req, res) => {
      const fileBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (fileBuffer.length === 0) {
        res.status(400).json({ error: 'Please select a valid .zip archive to upload.' });
        return;
      }

      const rawName = typeof req.query.name === 'string' ? req.query.name : 'uploaded-codebase.zip';

      try {
        const bundle = await extractZipRepositoryBundle(fileBuffer, rawName);
        const dependencyGraph = buildDependencyGraph(
          bundle.sourceFiles,
          bundle.tsconfigPaths,
          bundle.manifests
        );

        const analysis = await analyzeRepositoryWithAI(
          bundle.metadata,
          bundle.readmeContent,
          bundle.manifests,
          bundle.flatFiles,
          dependencyGraph,
          bundle.sourceFiles
        );

        const cacheKey = `local/${bundle.metadata.name.toLowerCase()}@${bundle.metadata.defaultBranch}`;
        const payload: AnalyzedRepoPayload = {
          id: cacheKey,
          analyzedAt: new Date().toISOString(),
          metadata: bundle.metadata,
          tree: bundle.tree,
          flatFiles: bundle.flatFiles,
          dependencyGraph,
          analysis,
          readmePreview: bundle.readmeContent.slice(0, 12000),
        };

        saveToCache(cacheKey, {
          payload,
          sourceFiles: bundle.sourceFiles,
          manifests: bundle.manifests,
          allTextFiles: bundle.allTextFiles,
          cachedAt: Date.now(),
        });

        res.json(payload);
      } catch (err) {
        const { status, message } = extractApiError(err);
        res.status(status).json({ error: message });
      }
    }
  );

  app.get('/api/file', async (req, res) => {
    const parsed = FileSchema.safeParse({
      owner: req.query.owner,
      repo: req.query.repo,
      branch: req.query.branch,
      path: req.query.path,
    });

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid file request parameters.' });
      return;
    }

    const { owner, repo, branch, path: filePath } = parsed.data;
    if (filePath.includes('..') || filePath.startsWith('/') || branch.includes('..')) {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }

    const cacheKey = `${owner.toLowerCase()}/${repo.toLowerCase()}@${branch}`;
    const fallbackKey = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
    const cached = repoCache.get(cacheKey) ?? repoCache.get(fallbackKey);

    if (cached?.sourceFiles[filePath]) {
      res.json({ path: filePath, content: cached.sourceFiles[filePath], cached: true });
      return;
    }
    if (cached?.manifests[filePath]) {
      res.json({ path: filePath, content: cached.manifests[filePath], cached: true });
      return;
    }
    if (cached?.allTextFiles?.[filePath]) {
      res.json({ path: filePath, content: cached.allTextFiles[filePath], cached: true });
      return;
    }

    if (owner === 'local' || cached?.payload.metadata.sourceType === 'zip') {
      res.status(404).json({ error: `File "${filePath}" is not available from the uploaded ZIP archive.` });
      return;
    }

    try {
      const content = await fetchRawFileContent(owner, repo, branch, filePath);
      if (cached) {
        cached.sourceFiles[filePath] = content;
      }
      res.json({ path: filePath, content, cached: false });
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/security-scan', async (req, res) => {
    const parsed = SecurityScanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid security scan request.' });
      return;
    }

    const { repoId, forceRescan } = parsed.data;
    const normalizedId = repoId.toLowerCase();
    const cached = repoCache.get(normalizedId);

    if (!cached) {
      res.status(404).json({ error: 'Repository session expired. Please re-analyze the repository.' });
      return;
    }

    if (!forceRescan && cached.securityReport) {
      res.json(cached.securityReport);
      return;
    }

    try {
      const extraManifests: Record<string, string> = {};

      // For GitHub repos, fetch missing lockfiles/manifests so OSV checks exact versions
      if (cached.payload.metadata.sourceType !== 'zip') {
        const missingManifests = cached.payload.flatFiles
          .filter((f) => {
            if (cached.manifests[f.path] || cached.sourceFiles[f.path]) return false;
            if (f.size > 1_200_000) return false;
            const depth = f.path.split('/').length - 1;
            if (depth > 3) return false;
            const base = (f.path.split('/').pop() ?? '').toLowerCase();
            return (
              SECURITY_LOCKFILE_NAMES.has(base) ||
              (base.startsWith('requirements') && base.endsWith('.txt')) ||
              base.endsWith('.csproj')
            );
          })
          .slice(0, 10);

        await Promise.allSettled(
          missingManifests.map(async (f) => {
            const content = await fetchRawFileContent(
              cached.payload.metadata.owner,
              cached.payload.metadata.name,
              cached.payload.metadata.defaultBranch,
              f.path
            );
            extraManifests[f.path] = content;
          })
        );
      }

      const report = await runSecurityScan({
        repoId: cached.payload.id,
        sourceFiles: cached.sourceFiles,
        manifests: cached.manifests,
        allTextFiles: cached.allTextFiles,
        extraManifests,
      });

      cached.securityReport = report;
      res.json(report);
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProduction) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`RepoLens server listening on http://localhost:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start RepoLens server:', err);
  process.exit(1);
});
