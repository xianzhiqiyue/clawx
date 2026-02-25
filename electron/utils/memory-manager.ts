/**
 * Memory Manager Utilities
 * Manage OpenClaw memory files and semantic search through OpenClaw CLI.
 */
import { app } from 'electron';
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { expandPath, getOpenClawConfigDir, getOpenClawEntryPath } from './paths';
import { logger } from './logger';

export interface MemoryAgent {
  id: string;
  workspace: string;
  isDefault: boolean;
}

export interface MemoryFileInfo {
  path: string;
  name: string;
  size: number;
  updatedAt: number;
  archived: boolean;
}

export interface MemorySearchResult {
  mode: 'keyword' | 'semantic';
  agentId: string;
  path: string;
  score?: number;
  snippet: string;
  startLine?: number;
  endLine?: number;
}

function parseOpenClawConfig(): Record<string, unknown> {
  const configPath = join(getOpenClawConfigDir(), 'openclaw.json');
  if (!existsSync(configPath)) return {};
  try {
    return JSON.parse(readFileSync(configPath, 'utf-8')) as Record<string, unknown>;
  } catch (error) {
    logger.warn('Failed to parse openclaw.json for memory manager:', error);
    return {};
  }
}

function resolveDefaultAgentId(config: Record<string, unknown>): string {
  const agents = (config.agents && typeof config.agents === 'object')
    ? config.agents as Record<string, unknown>
    : {};
  const fromConfig = agents.defaultId;
  return (typeof fromConfig === 'string' && fromConfig.trim()) ? fromConfig.trim() : 'main';
}

function resolveDefaultWorkspace(config: Record<string, unknown>): string {
  const agents = (config.agents && typeof config.agents === 'object')
    ? config.agents as Record<string, unknown>
    : {};
  const defaults = (agents.defaults && typeof agents.defaults === 'object')
    ? agents.defaults as Record<string, unknown>
    : {};
  const fromConfig = defaults.workspace;
  if (typeof fromConfig === 'string' && fromConfig.trim()) {
    return resolve(expandPath(fromConfig.trim()));
  }
  return resolve(join(homedir(), '.openclaw', 'workspace'));
}

function parseJsonOutput(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const firstBrace = trimmed.indexOf('{');
    const firstBracket = trimmed.indexOf('[');
    let start = -1;
    if (firstBrace === -1) start = firstBracket;
    else if (firstBracket === -1) start = firstBrace;
    else start = Math.min(firstBrace, firstBracket);
    if (start === -1) return null;
    for (let end = trimmed.length; end > start; end -= 1) {
      const fragment = trimmed.slice(start, end).trim();
      if (!fragment) continue;
      try {
        return JSON.parse(fragment);
      } catch {
        // try shorter fragment
      }
    }
    return null;
  }
}

function runOpenClawCli(args: string[], timeoutMs = 60000): Promise<{ code: number; stdout: string; stderr: string }> {
  const entryPath = getOpenClawEntryPath();
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      process.execPath,
      [entryPath, ...args],
      {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: app.isPackaged ? '1' : (process.env.ELECTRON_RUN_AS_NODE || '1'),
          NO_COLOR: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill('SIGKILL');
      rejectPromise(new Error(`OpenClaw CLI timeout after ${timeoutMs}ms: ${args.join(' ')}`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk);
    });
    child.on('error', (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      rejectPromise(error);
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

function fallbackAgentsFromConfig(): MemoryAgent[] {
  const cfg = parseOpenClawConfig();
  const defaultAgentId = resolveDefaultAgentId(cfg);
  const defaultWorkspace = resolveDefaultWorkspace(cfg);
  const agents = (cfg.agents && typeof cfg.agents === 'object')
    ? cfg.agents as Record<string, unknown>
    : {};
  const list = Array.isArray(agents.list) ? agents.list as Array<Record<string, unknown>> : [];
  const out: MemoryAgent[] = [];
  const seen = new Set<string>();

  const pushAgent = (id: string, workspace: string) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push({
      id,
      workspace: resolve(expandPath(workspace)),
      isDefault: id === defaultAgentId,
    });
  };

  pushAgent(defaultAgentId, defaultWorkspace);

  for (const entry of list) {
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id) continue;
    const workspace = typeof entry.workspace === 'string' && entry.workspace.trim()
      ? entry.workspace.trim()
      : (id === defaultAgentId ? defaultWorkspace : join(homedir(), `.openclaw-workspace-${id}`));
    pushAgent(id, workspace);
  }

  return out;
}

export async function listMemoryAgents(): Promise<MemoryAgent[]> {
  try {
    const cfg = parseOpenClawConfig();
    const defaultAgentId = resolveDefaultAgentId(cfg);
    const result = await runOpenClawCli(['memory', 'status', '--json'], 45000);
    if (result.code !== 0) {
      throw new Error(result.stderr || result.stdout || 'openclaw memory status failed');
    }
    const parsed = parseJsonOutput(result.stdout);
    if (!Array.isArray(parsed)) {
      throw new Error('Invalid openclaw memory status output');
    }

    const agents: MemoryAgent[] = [];
    const seen = new Set<string>();
    for (const item of parsed as Array<Record<string, unknown>>) {
      const agentId = typeof item.agentId === 'string' ? item.agentId.trim() : '';
      const status = (item.status && typeof item.status === 'object')
        ? item.status as Record<string, unknown>
        : {};
      const workspaceDir = typeof status.workspaceDir === 'string' ? status.workspaceDir.trim() : '';
      if (!agentId || !workspaceDir || seen.has(agentId)) continue;
      seen.add(agentId);
      agents.push({
        id: agentId,
        workspace: resolve(expandPath(workspaceDir)),
        isDefault: agentId === defaultAgentId,
      });
    }

    if (agents.length > 0) {
      agents.sort((a, b) => {
        if (a.isDefault && !b.isDefault) return -1;
        if (!a.isDefault && b.isDefault) return 1;
        return a.id.localeCompare(b.id);
      });
      return agents;
    }
  } catch (error) {
    logger.warn('Failed to list memory agents via OpenClaw CLI, using config fallback:', error);
  }

  return fallbackAgentsFromConfig();
}

async function resolveAgentWorkspace(agentId: string): Promise<string> {
  const target = agentId.trim();
  if (!target) throw new Error('agentId is required');
  const agents = await listMemoryAgents();
  const agent = agents.find((a) => a.id === target);
  if (!agent) throw new Error(`Agent not found: ${target}`);
  return resolve(agent.workspace);
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, '/');
}

function normalizeMemoryRelativePath(rawPath: string): string {
  const normalized = toPosixPath(String(rawPath || '').trim()).replace(/^\/+/, '');
  if (!normalized) {
    throw new Error('Invalid memory path');
  }
  const safe = normalized
    .split('/')
    .filter((segment) => segment.length > 0)
    .join('/');
  if (!safe) {
    throw new Error('Invalid memory path');
  }
  if (safe.includes('\0')) {
    throw new Error('Invalid memory path');
  }
  if (safe === 'MEMORY.md' || safe === 'memory.md' || safe.startsWith('memory/')) {
    if (safe.split('/').some((segment) => segment === '..')) {
      throw new Error('Path traversal is not allowed');
    }
    return safe;
  }
  throw new Error('Only MEMORY.md, memory.md or memory/* are allowed');
}

function resolveSafeMemoryPath(workspace: string, relativePath: string): { workspaceRoot: string; safeRelativePath: string; absolutePath: string } {
  const workspaceRoot = resolve(workspace);
  const safeRelativePath = normalizeMemoryRelativePath(relativePath);
  const absolutePath = resolve(workspaceRoot, safeRelativePath);
  if (absolutePath !== workspaceRoot && !absolutePath.startsWith(`${workspaceRoot}${sep}`)) {
    throw new Error('Resolved path escaped workspace');
  }
  return { workspaceRoot, safeRelativePath, absolutePath };
}

function walkFilesRecursive(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const result: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFilesRecursive(absolute));
      continue;
    }
    if (entry.isFile()) {
      result.push(absolute);
    }
  }
  return result;
}

function toMemoryFileInfo(workspaceRoot: string, absolutePath: string): MemoryFileInfo {
  const stat = statSync(absolutePath);
  const rel = toPosixPath(relative(workspaceRoot, absolutePath));
  return {
    path: rel,
    name: basename(absolutePath),
    size: stat.size,
    updatedAt: stat.mtimeMs,
    archived: rel.includes('/archive/') || rel.includes('.archived-'),
  };
}

export async function listMemoryFiles(agentId: string, includeArchived = true): Promise<MemoryFileInfo[]> {
  const workspaceRoot = await resolveAgentWorkspace(agentId);
  const files: MemoryFileInfo[] = [];

  const rootCandidates = [join(workspaceRoot, 'MEMORY.md'), join(workspaceRoot, 'memory.md')];
  for (const candidate of rootCandidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      files.push(toMemoryFileInfo(workspaceRoot, candidate));
    }
  }

  const memoryDir = join(workspaceRoot, 'memory');
  for (const absolutePath of walkFilesRecursive(memoryDir)) {
    const ext = extname(absolutePath).toLowerCase();
    if (ext && !['.md', '.markdown', '.txt', '.json', '.jsonl'].includes(ext)) continue;
    files.push(toMemoryFileInfo(workspaceRoot, absolutePath));
  }

  const deduped = new Map<string, MemoryFileInfo>();
  for (const file of files) {
    if (!includeArchived && file.archived) continue;
    deduped.set(file.path, file);
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.path.localeCompare(b.path);
  });
}

export async function readMemoryFile(agentId: string, relativePath: string): Promise<{ path: string; content: string; file: MemoryFileInfo }> {
  const workspace = await resolveAgentWorkspace(agentId);
  const { workspaceRoot, safeRelativePath, absolutePath } = resolveSafeMemoryPath(workspace, relativePath);
  if (!existsSync(absolutePath)) {
    throw new Error(`File not found: ${safeRelativePath}`);
  }
  const content = readFileSync(absolutePath, 'utf-8');
  return {
    path: safeRelativePath,
    content,
    file: toMemoryFileInfo(workspaceRoot, absolutePath),
  };
}

export async function writeMemoryFile(
  agentId: string,
  relativePath: string,
  content: string,
  mode: 'overwrite' | 'append' = 'overwrite',
): Promise<{ path: string; file: MemoryFileInfo }> {
  const workspace = await resolveAgentWorkspace(agentId);
  const { workspaceRoot, safeRelativePath, absolutePath } = resolveSafeMemoryPath(workspace, relativePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  if (mode === 'append' && existsSync(absolutePath)) {
    const prefix = content && !content.startsWith('\n') ? '\n' : '';
    writeFileSync(absolutePath, `${readFileSync(absolutePath, 'utf-8')}${prefix}${content}`, 'utf-8');
  } else {
    writeFileSync(absolutePath, content, 'utf-8');
  }
  return {
    path: safeRelativePath,
    file: toMemoryFileInfo(workspaceRoot, absolutePath),
  };
}

export async function deleteMemoryFile(agentId: string, relativePath: string): Promise<void> {
  const workspace = await resolveAgentWorkspace(agentId);
  const { absolutePath } = resolveSafeMemoryPath(workspace, relativePath);
  if (!existsSync(absolutePath)) {
    throw new Error('File not found');
  }
  rmSync(absolutePath, { force: true });
}

export async function archiveMemoryFile(agentId: string, relativePath: string): Promise<{ from: string; to: string; file: MemoryFileInfo }> {
  const workspace = await resolveAgentWorkspace(agentId);
  const { workspaceRoot, safeRelativePath, absolutePath } = resolveSafeMemoryPath(workspace, relativePath);
  if (!existsSync(absolutePath)) {
    throw new Error('File not found');
  }

  const ext = extname(absolutePath) || '.md';
  const stem = basename(absolutePath, ext);
  const archivedRelativePath = `memory/archive/${stem}.archived-${Date.now()}${ext}`;
  const archivedAbsolutePath = resolve(workspaceRoot, archivedRelativePath);
  mkdirSync(dirname(archivedAbsolutePath), { recursive: true });
  renameSync(absolutePath, archivedAbsolutePath);

  return {
    from: safeRelativePath,
    to: archivedRelativePath,
    file: toMemoryFileInfo(workspaceRoot, archivedAbsolutePath),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSnippetFromContent(content: string, query: string): { snippet: string; startLine: number; endLine: number; score: number } {
  const lines = content.split(/\r?\n/);
  const q = query.trim().toLowerCase();
  const reg = new RegExp(escapeRegExp(q), 'gi');
  let score = 0;
  let firstLine = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const count = (line.match(reg) || []).length;
    if (count > 0) {
      score += count;
      if (firstLine === -1) firstLine = i;
    }
  }
  if (firstLine === -1) {
    const compact = content.replace(/\s+/g, ' ').trim();
    return { snippet: compact.slice(0, 220), startLine: 1, endLine: 1, score: 0 };
  }
  const start = Math.max(0, firstLine - 2);
  const end = Math.min(lines.length - 1, firstLine + 2);
  const snippet = lines.slice(start, end + 1).join('\n').trim();
  return {
    snippet,
    startLine: start + 1,
    endLine: end + 1,
    score,
  };
}

export async function keywordSearchMemory(params: {
  query: string;
  agentId?: string;
  limit?: number;
  includeArchived?: boolean;
}): Promise<MemorySearchResult[]> {
  const query = params.query.trim();
  if (!query) return [];
  const limit = Math.max(1, Math.min(params.limit ?? 30, 200));
  const includeArchived = params.includeArchived !== false;
  const agents = await listMemoryAgents();
  const targetAgents = params.agentId
    ? agents.filter((a) => a.id === params.agentId)
    : agents;

  const lowered = query.toLowerCase();
  const results: Array<MemorySearchResult & { _score: number; _updatedAt: number }> = [];

  for (const agent of targetAgents) {
    const files = await listMemoryFiles(agent.id, includeArchived);
    for (const file of files) {
      const absolute = resolve(agent.workspace, file.path);
      if (!existsSync(absolute)) continue;
      const content = readFileSync(absolute, 'utf-8');
      if (!content.toLowerCase().includes(lowered)) continue;
      const snippetInfo = buildSnippetFromContent(content, query);
      results.push({
        mode: 'keyword',
        agentId: agent.id,
        path: file.path,
        snippet: snippetInfo.snippet,
        startLine: snippetInfo.startLine,
        endLine: snippetInfo.endLine,
        score: snippetInfo.score,
        _score: snippetInfo.score,
        _updatedAt: file.updatedAt,
      });
    }
  }

  return results
    .sort((a, b) => {
      if (b._score !== a._score) return b._score - a._score;
      if (b._updatedAt !== a._updatedAt) return b._updatedAt - a._updatedAt;
      return a.path.localeCompare(b.path);
    })
    .slice(0, limit)
    .map(({ _score, _updatedAt, ...item }) => item);
}

function normalizeSemanticItem(
  agent: MemoryAgent,
  raw: Record<string, unknown>,
  includeArchived: boolean,
): MemorySearchResult | null {
  const rawPath = typeof raw.path === 'string' ? raw.path : '';
  if (!rawPath) return null;
  const absolute = resolve(rawPath.startsWith('~') ? expandPath(rawPath) : rawPath);
  const relativePath = absolute.startsWith(resolve(agent.workspace))
    ? toPosixPath(relative(resolve(agent.workspace), absolute))
    : toPosixPath(rawPath);
  const archived = relativePath.includes('/archive/') || relativePath.includes('.archived-');
  if (!includeArchived && archived) return null;

  const score = typeof raw.score === 'number' ? raw.score : undefined;
  const startLineRaw = raw.startLine ?? raw.start_line;
  const endLineRaw = raw.endLine ?? raw.end_line;
  const startLine = typeof startLineRaw === 'number' ? startLineRaw : undefined;
  const endLine = typeof endLineRaw === 'number' ? endLineRaw : undefined;

  return {
    mode: 'semantic',
    agentId: agent.id,
    path: relativePath,
    score,
    snippet: String(raw.snippet ?? ''),
    startLine,
    endLine,
  };
}

export async function semanticSearchMemory(params: {
  query: string;
  agentId?: string;
  maxResults?: number;
  minScore?: number;
  includeArchived?: boolean;
}): Promise<{ results: MemorySearchResult[]; errors: string[] }> {
  const query = params.query.trim();
  if (!query) return { results: [], errors: [] };
  const maxResults = Math.max(1, Math.min(params.maxResults ?? 20, 100));
  const includeArchived = params.includeArchived !== false;
  const agents = await listMemoryAgents();
  const targetAgents = params.agentId
    ? agents.filter((a) => a.id === params.agentId)
    : agents;

  const allResults: MemorySearchResult[] = [];
  const errors: string[] = [];

  for (const agent of targetAgents) {
    try {
      const args = [
        'memory',
        'search',
        '--query',
        query,
        '--json',
        '--agent',
        agent.id,
        '--max-results',
        String(maxResults),
      ];
      if (typeof params.minScore === 'number') {
        args.push('--min-score', String(params.minScore));
      }
      const output = await runOpenClawCli(args, 60000);
      if (output.code !== 0) {
        const errMsg = output.stderr.trim() || output.stdout.trim() || `semantic search failed for ${agent.id}`;
        errors.push(`[${agent.id}] ${errMsg}`);
        continue;
      }

      const parsed = parseJsonOutput(output.stdout) as Record<string, unknown> | null;
      const rawResults = parsed && Array.isArray(parsed.results)
        ? parsed.results as Array<Record<string, unknown>>
        : [];
      for (const item of rawResults) {
        const normalized = normalizeSemanticItem(agent, item, includeArchived);
        if (normalized) allResults.push(normalized);
      }
    } catch (error) {
      errors.push(`[${agent.id}] ${String(error)}`);
    }
  }

  const sorted = allResults.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, maxResults);
  return { results: sorted, errors };
}

export async function importMemoryFile(params: {
  agentId: string;
  sourcePath: string;
  targetPath?: string;
}): Promise<{ path: string; file: MemoryFileInfo }> {
  const sourcePath = resolve(expandPath(params.sourcePath));
  if (!existsSync(sourcePath)) {
    throw new Error(`Source file not found: ${sourcePath}`);
  }
  const content = readFileSync(sourcePath, 'utf-8');
  const ext = extname(sourcePath).toLowerCase();
  const targetPath = params.targetPath && params.targetPath.trim()
    ? params.targetPath.trim()
    : `memory/imported-${Date.now()}${ext || '.md'}`;
  return writeMemoryFile(params.agentId, targetPath, content, 'overwrite');
}

export async function exportMemoryFile(params: {
  agentId: string;
  sourcePath: string;
  destinationPath: string;
}): Promise<{ destinationPath: string }> {
  const workspace = await resolveAgentWorkspace(params.agentId);
  const { absolutePath } = resolveSafeMemoryPath(workspace, params.sourcePath);
  if (!existsSync(absolutePath)) {
    throw new Error('Source memory file not found');
  }
  const destinationPath = resolve(expandPath(params.destinationPath));
  mkdirSync(dirname(destinationPath), { recursive: true });
  copyFileSync(absolutePath, destinationPath);
  return { destinationPath };
}

export function readTextFile(filePath: string): string {
  const absolutePath = resolve(expandPath(filePath));
  if (!existsSync(absolutePath)) {
    throw new Error(`File not found: ${absolutePath}`);
  }
  const stat = statSync(absolutePath);
  if (!stat.isFile()) {
    throw new Error('Not a file');
  }
  if (stat.size > 5 * 1024 * 1024) {
    throw new Error('File too large (max 5MB)');
  }
  return readFileSync(absolutePath, 'utf-8');
}

export function writeTextFile(filePath: string, content: string): { path: string } {
  const absolutePath = resolve(expandPath(filePath));
  if (Buffer.byteLength(content, 'utf-8') > 5 * 1024 * 1024) {
    throw new Error('Content too large (max 5MB)');
  }
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content, 'utf-8');
  return { path: absolutePath };
}

export async function reindexMemory(agentId?: string): Promise<{ ok: boolean; output: string }> {
  const args = ['memory', 'index'];
  if (agentId && agentId.trim()) {
    args.push('--agent', agentId.trim());
  }
  const output = await runOpenClawCli(args, 120000);
  if (output.code !== 0) {
    throw new Error(output.stderr || output.stdout || 'Memory reindex failed');
  }
  return {
    ok: true,
    output: output.stdout.trim(),
  };
}
