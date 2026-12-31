import { GoogleGenAI } from '@google/genai';
import type {
  DependencyGraphData,
  RepoAIAnalysis,
  RepoMetadata,
} from '../../shared/types/repo.ts';

interface ModelAttempt {
  model: string;
  timeoutMs: number;
  thinkingLevel?: 'low';
  delayBeforeMs?: number;
}

const ANALYSIS_ATTEMPTS: readonly ModelAttempt[] = [
  { model: 'gemini-3.5-flash-lite', timeoutMs: 45_000 },
  { model: 'gemini-3.5-flash-lite', timeoutMs: 40_000, delayBeforeMs: 1_500 },
  { model: 'gemini-3.1-flash-lite', timeoutMs: 35_000, thinkingLevel: 'low' },
  { model: 'gemini-3.8-flash', timeoutMs: 45_000, thinkingLevel: 'low' },
];

const ANALYSIS_TOTAL_BUDGET_MS = 120_000;
const ANALYSIS_ATTEMPT_TIMEOUT_MS = 45_000;

const modelCooldownUntil = new Map<string, number>();

function parseRetryDelayMs(message: string): number {
  const match = message.match(/retry\s+in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (match) {
    const hours = Number(match[1] ?? 0);
    const minutes = Number(match[2] ?? 0);
    const seconds = Number(match[3] ?? 0);
    const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    if (totalMs > 0) {
      return Math.min(totalMs, 6 * 3600 * 1000);
    }
  }
  if (/per day/i.test(message)) {
    return 60 * 60 * 1000;
  }
  return 5 * 60 * 1000;
}

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function recordModelErrorCooldown(model: string, err: unknown): void {
  const status = getErrorStatus(err);
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED') || /rate limit/i.test(msg)) {
    const cooldownMs = parseRetryDelayMs(msg);
    modelCooldownUntil.set(model, Date.now() + cooldownMs);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: ANALYSIS_ATTEMPT_TIMEOUT_MS,
      retryOptions: { attempts: 1 },
    },
  });
}

function getErrorStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    const s = (err as { status?: unknown }).status;
    if (typeof s === 'number') return s;
  }
  return undefined;
}

function isFatalAuthError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 401 || status === 403) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('GEMINI_API_KEY')
  );
}

function isTimeoutError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name);
    if (name === 'TimeoutError' || name === 'AbortError' || name === 'APIConnectionTimeoutError') {
      return true;
    }
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes('timed out') || msg.includes('timeout') || msg.includes('aborted');
}

function stripJsonCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function buildFriendlyFailureError(lastErr: unknown): Error {
  const status = getErrorStatus(lastErr);
  const rawMsg = lastErr instanceof Error ? lastErr.message : String(lastErr ?? '');
  if (isTimeoutError(lastErr) || status === 408 || status === 504) {
    return new Error(
      'Repository analysis timed out because the AI service took too long to respond. Please try again shortly.'
    );
  }
  if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
    return new Error('AI rate limit reached (429). Please wait a moment and try again.');
  }
  if (status === 503 || rawMsg.toLowerCase().includes('high demand') || rawMsg.includes('service_unavailable')) {
    return new Error(
      'Gemini models are temporarily experiencing high demand (503). Please try again in a few moments.'
    );
  }
  return new Error(rawMsg || 'Repository analysis failed unexpectedly. Please try again.');
}

async function runWithTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
      err.name = 'TimeoutError';
      controller.abort(err);
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    executiveSummary: {
      type: 'string',
      description: 'Sharp 2-3 sentence summary explaining what the repository does and why it exists.',
    },
    whatItDoes: {
      type: 'string',
      description: 'Well-structured explanation (never a single dense paragraph): start with 1 short lead sentence summarizing the purpose, then a blank line, then a short heading (e.g. "### Core workflow") followed by 3-5 concise bullet points ("- ...") explaining domain concepts, target users, and how major parts collaborate.',
    },
    keyFeatures: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          relevantFiles: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'description', 'relevantFiles'],
      },
    },
    techStack: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            description: 'One of: Core Runtime, Frontend / UI, Backend / API, Data & State, Build & Tooling, Testing, Infrastructure',
          },
          name: { type: 'string' },
          role: { type: 'string', description: 'Concise 1-sentence role this technology plays in this specific repo.' },
          evidence: { type: 'string', description: 'File or manifest confirming usage, e.g. package.json' },
        },
        required: ['category', 'name', 'role', 'evidence'],
      },
    },
    architecture: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Architectural style, e.g. Layered Monolith, Client-Server SPA, Modular Compiler Pipeline, Library Core',
        },
        overview: {
          type: 'string',
          description: 'Clear 2-4 sentence description of how components are organized and how data moves through layers.',
        },
        layers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              description: { type: 'string' },
              order: { type: 'integer' },
            },
            required: ['id', 'label', 'description', 'order'],
          },
        },
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              layerId: { type: 'string' },
              kind: {
                type: 'string',
                enum: ['client', 'api', 'service', 'data', 'infra', 'external', 'core'],
              },
              description: { type: 'string' },
              keyFiles: { type: 'array', items: { type: 'string' } },
              tech: { type: 'array', items: { type: 'string' } },
            },
            required: ['id', 'label', 'layerId', 'kind', 'description', 'keyFiles', 'tech'],
          },
        },
        edges: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              source: { type: 'string' },
              target: { type: 'string' },
              label: { type: 'string' },
              protocol: { type: 'string' },
            },
            required: ['id', 'source', 'target', 'label'],
          },
        },
        dataFlows: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              steps: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'summary', 'steps'],
          },
        },
      },
      required: ['pattern', 'overview', 'layers', 'nodes', 'edges', 'dataFlows'],
    },
    entryPoints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          purpose: { type: 'string' },
          startHere: { type: 'boolean' },
        },
        required: ['path', 'purpose', 'startHere'],
      },
    },
    strengths: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'executiveSummary',
    'whatItDoes',
    'keyFeatures',
    'techStack',
    'architecture',
    'entryPoints',
    'strengths',
  ],
};

function compactContextForAnalysis(
  metadata: RepoMetadata,
  readme: string,
  manifests: Record<string, string>,
  flatFiles: Array<{ path: string; size: number }>,
  graph: DependencyGraphData,
  sourceFiles: Record<string, string>
): string {
  const manifestSummary = Object.entries(manifests)
    .slice(0, 10)
    .map(([p, content]) => `--- MANIFEST: ${p} ---\n${content.slice(0, 2200)}`)
    .join('\n\n');

  const topHubs = [...graph.nodes]
    .sort((a, b) => (b.importedByCount + b.importCount) - (a.importedByCount + a.importCount))
    .slice(0, 18)
    .map((n) => `${n.id} [role:${n.role}, in:${n.importedByCount}, out:${n.importCount}, lines:${n.lineCount}]`)
    .join('\n');

  const keyEdges = graph.edges
    .slice(0, 50)
    .map((e) => `${e.source} -> ${e.target}`)
    .join('\n');

  // Include compact snippets of highest-priority source files
  const prioritizedSources = [...graph.nodes]
    .sort((a, b) => {
      const scoreA = (a.role === 'entry' ? 20 : 0) + a.importedByCount * 3 + a.importCount;
      const scoreB = (b.role === 'entry' ? 20 : 0) + b.importedByCount * 3 + b.importCount;
      return scoreB - scoreA;
    })
    .slice(0, 10)
    .map((n) => {
      const raw = sourceFiles[n.id] ?? '';
      return `--- FILE: ${n.id} ---\n${raw.slice(0, 1000)}`;
    })
    .join('\n\n');

  const fileList = flatFiles
    .slice(0, 180)
    .map((f) => f.path)
    .join('\n');

  const langs = metadata.languages
    .map((l) => `${l.name}: ${l.percentage}%`)
    .join(', ');

  return [
    `REPOSITORY: ${metadata.fullName}`,
    `DESCRIPTION: ${metadata.description ?? 'None provided'}`,
    `STARS: ${metadata.stars} | FORKS: ${metadata.forks} | LICENSE: ${metadata.license ?? 'Unknown'}`,
    `DEFAULT BRANCH: ${metadata.defaultBranch} | TOTAL FILES: ${metadata.totalTreeFiles} | LANGUAGES: ${langs || metadata.language || 'Unknown'}`,
    `TOPICS: ${metadata.topics.join(', ') || 'None'}`,
    `\nREADME (excerpt):\n${readme.slice(0, 4500) || '(No README found)'}`,
    `\nMANIFESTS:\n${manifestSummary || '(No standard manifests found)'}`,
    `\nEXTERNAL PACKAGES USED (from import scan):\n${graph.externalDependencies.map((d) => `${d.name} (${d.count} files)`).join(', ') || 'None detected'}`,
    `\nDEPENDENCY HUBS:\n${topHubs || 'None'}`,
    `\nSAMPLE INTERNAL DEPENDENCY EDGES:\n${keyEdges || 'None'}`,
    `\nCIRCULAR DEPENDENCIES FOUND: ${graph.cycles.length}`,
    `\nFILE TREE (sample up to 180 paths):\n${fileList}`,
    `\nKEY SOURCE FILE EXCERPTS:\n${prioritizedSources}`,
  ].join('\n');
}

function sanitizeAnalysis(raw: RepoAIAnalysis): RepoAIAnalysis {
  // Ensure every architecture edge points to valid node IDs and every node points to a valid layer
  const layers = (raw.architecture?.layers ?? [])
    .slice()
    .sort((a, b) => a.order - b.order);
  const layerIds = new Set(layers.map((l) => l.id));
  const fallbackLayerId = layers[0]?.id ?? 'core';

  const nodes = (raw.architecture?.nodes ?? []).map((n) => ({
    ...n,
    layerId: layerIds.has(n.layerId) ? n.layerId : fallbackLayerId,
    keyFiles: Array.isArray(n.keyFiles) ? n.keyFiles : [],
    tech: Array.isArray(n.tech) ? n.tech : [],
  }));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = (raw.architecture?.edges ?? []).filter(
    (e) => nodeIds.has(e.source) && nodeIds.has(e.target) && e.source !== e.target
  );

  return {
    ...raw,
    keyFeatures: Array.isArray(raw.keyFeatures) ? raw.keyFeatures.slice(0, 8) : [],
    techStack: Array.isArray(raw.techStack) ? raw.techStack.slice(0, 18) : [],
    entryPoints: Array.isArray(raw.entryPoints) ? raw.entryPoints.slice(0, 8) : [],
    strengths: Array.isArray(raw.strengths) ? raw.strengths.slice(0, 6) : [],
    architecture: {
      pattern: raw.architecture?.pattern || 'Modular Architecture',
      overview: raw.architecture?.overview || '',
      layers: layers.length > 0 ? layers : [{ id: 'core', label: 'Core System', description: 'Primary modules', order: 0 }],
      nodes,
      edges,
      dataFlows: Array.isArray(raw.architecture?.dataFlows) ? raw.architecture.dataFlows.slice(0, 5) : [],
    },
  };
}

export async function analyzeRepositoryWithAI(
  metadata: RepoMetadata,
  readme: string,
  manifests: Record<string, string>,
  flatFiles: Array<{ path: string; size: number }>,
  graph: DependencyGraphData,
  sourceFiles: Record<string, string>
): Promise<RepoAIAnalysis> {
  const ai = getClient();
  const context = compactContextForAnalysis(metadata, readme, manifests, flatFiles, graph, sourceFiles);
  const deadlineAt = Date.now() + ANALYSIS_TOTAL_BUDGET_MS;

  const systemInstruction = `You are a principal software architect analyzing a real GitHub repository.
Produce strictly accurate, grounded JSON matching the provided schema.
Rules:
- Only reference file paths, technologies, and modules actually present in the repository evidence.
- Design a crisp, meaningful layered architecture diagram with 3 to 5 horizontal layers (order 0 = top user/client layer, incrementing downward to data/infra/external) and 7 to 14 distinct module nodes connected by clear directed edges with VERY concise short labels (2 to 3 words max, e.g. "REST JSON", "verifies JWT", "queries DB", "caches state") so diagram labels stay crisp and uncluttered.
- For each node's "tech" array—especially API gateway, server, and middleware nodes—list all key technologies verified in the manifests and imports (e.g., framework, runtime, language, validation, auth, CORS, rate-limiting, ORM/SDK, caching), not just 1–2 items.
- Make sure every edge source and target matches an exact node id, and every node layerId matches an exact layer id.
- Keep prose direct, lucid, concrete, and engineer-friendly—no fluff or generic marketing claims.`;

  let lastErr: unknown;

  for (const attempt of ANALYSIS_ATTEMPTS) {
    if (isModelCoolingDown(attempt.model)) continue;

    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 5_000) break;

    if (attempt.delayBeforeMs && remainingMs > attempt.delayBeforeMs + 5_000) {
      await sleep(attempt.delayBeforeMs);
    }

    const attemptTimeoutMs = Math.min(attempt.timeoutMs, Math.max(5_000, deadlineAt - Date.now()));

    try {
      const interaction = await runWithTimeout(attemptTimeoutMs, (signal) =>
        ai.interactions.create(
          {
            model: attempt.model,
            system_instruction: systemInstruction,
            input: `Analyze this GitHub repository thoroughly:\n\n${context}`,
            ...(attempt.thinkingLevel ? { generation_config: { thinking_level: attempt.thinkingLevel } } : {}),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: ANALYSIS_SCHEMA,
            },
            automatic_continuation: false,
            store: false,
          },
          {
            timeout_ms: attemptTimeoutMs,
            maxRetries: 0,
            fetchOptions: { signal },
          }
        )
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        lastErr = new Error(`Model ${attempt.model} returned an empty response.`);
        continue;
      }

      const parsed = JSON.parse(stripJsonCodeFence(rawText)) as RepoAIAnalysis;
      return sanitizeAnalysis(parsed);
    } catch (err) {
      if (isFatalAuthError(err)) {
        throw err;
      }
      recordModelErrorCooldown(attempt.model, err);
      lastErr = err;
    }
  }

  throw buildFriendlyFailureError(lastErr);
}
