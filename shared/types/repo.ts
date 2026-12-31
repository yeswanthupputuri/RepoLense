export interface RepoMetadata {
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  url: string;
  homepage: string | null;
  defaultBranch: string;
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  sizeKb: number;
  license: string | null;
  language: string | null;
  topics: string[];
  createdAt: string;
  updatedAt: string;
  pushedAt: string;
  isArchived: boolean;
  visibility: string;
  avatarUrl: string | null;
  languages: Array<{ name: string; bytes: number; percentage: number }>;
  totalTreeFiles: number;
  totalTreeDirs: number;
  analyzedCodeFiles: number;
  treeTruncated: boolean;
  sourceType?: 'github' | 'zip';
}

export interface FileTreeNode {
  path: string;
  name: string;
  type: 'blob' | 'tree';
  size?: number;
  language?: string;
  analyzed?: boolean;
  children?: FileTreeNode[];
}

export type FileRole =
  | 'entry'
  | 'ui'
  | 'api'
  | 'service'
  | 'state'
  | 'data'
  | 'util'
  | 'config'
  | 'style'
  | 'test'
  | 'module';

export interface DependencyNode {
  id: string;
  label: string;
  directory: string;
  extension: string;
  language: string;
  role: FileRole;
  sizeBytes: number;
  lineCount: number;
  importCount: number;
  importedByCount: number;
  inCycle: boolean;
}

export type EdgeKind = 'import' | 'reexport' | 'dynamic' | 'require' | 'style';

export interface DependencyEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  specifier: string;
}

export interface ExternalDepStat {
  name: string;
  count: number;
  files: string[];
}

export interface DependencyGraphData {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  cycles: string[][];
  externalDependencies: ExternalDepStat[];
  directories: string[];
  stats: {
    totalNodes: number;
    totalEdges: number;
    isolatedNodes: number;
    cycleCount: number;
    topFanIn: { id: string; count: number } | null;
    topFanOut: { id: string; count: number } | null;
    avgConnections: number;
  };
}

export interface TechStackItem {
  category: string;
  name: string;
  role: string;
  evidence: string;
}

export interface KeyFeature {
  title: string;
  description: string;
  relevantFiles: string[];
}

export interface ArchitectureLayer {
  id: string;
  label: string;
  description: string;
  order: number;
}

export interface ArchitectureNode {
  id: string;
  label: string;
  layerId: string;
  kind: 'client' | 'api' | 'service' | 'data' | 'infra' | 'external' | 'core';
  description: string;
  keyFiles: string[];
  tech: string[];
}

export interface ArchitectureEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  protocol?: string;
}

export interface DataFlow {
  title: string;
  summary: string;
  steps: string[];
}

export interface ArchitectureSpec {
  pattern: string;
  overview: string;
  layers: ArchitectureLayer[];
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  dataFlows: DataFlow[];
}

export interface EntryPointInfo {
  path: string;
  purpose: string;
  startHere: boolean;
}

export interface RepoAIAnalysis {
  executiveSummary: string;
  whatItDoes: string;
  keyFeatures: KeyFeature[];
  techStack: TechStackItem[];
  architecture: ArchitectureSpec;
  entryPoints: EntryPointInfo[];
  strengths: string[];
}

export interface AnalyzedRepoPayload {
  id: string;
  analyzedAt: string;
  metadata: RepoMetadata;
  tree: FileTreeNode[];
  flatFiles: Array<{ path: string; size: number; analyzed: boolean }>;
  dependencyGraph: DependencyGraphData;
  analysis: RepoAIAnalysis;
  readmePreview: string;
}

export interface RecentRepoSummary {
  fullName: string;
  description: string | null;
  language: string | null;
  stars: number;
  analyzedAt: string;
  url: string;
}

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low';

export type SecurityEngine = 'code' | 'dependency' | 'secret';

export interface SecurityFinding {
  id: string;
  engine: SecurityEngine;
  severity: SecuritySeverity;
  title: string;
  explanation: string;
  file: string;
  line?: number;
  snippet?: string;
  category: string;
  referenceId?: string;
  packageName?: string;
  packageVersion?: string;
  ecosystem?: string;
}

export interface SecurityScanReport {
  repoId: string;
  scannedAt: string;
  filesScanned: number;
  manifestsScanned: number;
  dependenciesChecked: number;
  ecosystemsDetected: string[];
  osvStatus: 'ok' | 'partial' | 'unavailable' | 'none';
  osvMessage?: string;
  counts: {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    code: number;
    dependency: number;
    secret: number;
  };
  findings: SecurityFinding[];
}
