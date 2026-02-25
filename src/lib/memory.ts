import { truncate } from '@/lib/utils';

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

export interface SessionMemoryEntry {
  key: string;
  label?: string;
  displayName?: string;
  model?: string;
  thinkingLevel?: string;
  updatedAt?: number;
  createdAt?: number;
  lastMessage?: string;
  lastRole?: string;
  sendPolicy?: 'allow' | 'deny' | null;
  groupActivation?: 'mention' | 'always' | null;
}

export interface SessionExportPayload {
  version: 1;
  exportedAt: string;
  session: {
    key: string;
    label?: string;
    displayName?: string;
  };
  messages: Array<{
    role: string;
    content: unknown;
    timestamp?: number;
    id?: string;
  }>;
}

interface GatewayRpcResponse<T> {
  success: boolean;
  result?: T;
  error?: string;
}

async function gatewayRpc<T>(method: string, params?: unknown): Promise<T> {
  const response = await window.electron.ipcRenderer.invoke(
    'gateway:rpc',
    method,
    params,
  ) as GatewayRpcResponse<T>;

  if (!response.success) {
    throw new Error(response.error || `Gateway RPC failed: ${method}`);
  }

  return response.result as T;
}

function safeTrim(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractContentText(content: unknown): string {
  if (typeof content === 'string') return content;

  if (Array.isArray(content)) {
    const textParts: string[] = [];
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const obj = block as Record<string, unknown>;
      if (obj.type === 'text' && typeof obj.text === 'string' && obj.text.trim()) {
        textParts.push(obj.text);
      }
      if (obj.type === 'thinking' && typeof obj.thinking === 'string' && obj.thinking.trim()) {
        textParts.push(`[thinking] ${obj.thinking}`);
      }
    }
    if (textParts.length > 0) {
      return textParts.join('\n');
    }
  }

  try {
    return JSON.stringify(content, null, 2);
  } catch {
    return String(content ?? '');
  }
}

function normalizeSession(raw: Record<string, unknown>): SessionMemoryEntry {
  const key = safeTrim(raw.key) || '';
  const label = safeTrim(raw.label);
  const displayName = safeTrim(raw.displayName);
  const model = safeTrim(raw.model);
  const thinkingLevel = safeTrim(raw.thinkingLevel);

  const updatedAtRaw = raw.updatedAt;
  const createdAtRaw = raw.createdAt;

  return {
    key,
    label,
    displayName,
    model,
    thinkingLevel,
    updatedAt: typeof updatedAtRaw === 'number' ? updatedAtRaw : undefined,
    createdAt: typeof createdAtRaw === 'number' ? createdAtRaw : undefined,
    lastMessage: safeTrim(raw.lastMessage),
    lastRole: safeTrim(raw.lastRole),
    sendPolicy: (raw.sendPolicy === 'allow' || raw.sendPolicy === 'deny' || raw.sendPolicy === null)
      ? raw.sendPolicy
      : undefined,
    groupActivation: (raw.groupActivation === 'mention' || raw.groupActivation === 'always' || raw.groupActivation === null)
      ? raw.groupActivation
      : undefined,
  };
}

export function getAgentIdFromSessionKey(sessionKey: string): string {
  if (typeof sessionKey !== 'string') return 'main';
  const parts = sessionKey.split(':');
  if (parts.length >= 2 && parts[0] === 'agent' && parts[1]) {
    return parts[1];
  }
  return 'main';
}

export function buildDailyMemoryPath(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `memory/${yyyy}-${mm}-${dd}.md`;
}

export async function listMemoryAgents(): Promise<MemoryAgent[]> {
  return window.electron.ipcRenderer.invoke('memory:listAgents') as Promise<MemoryAgent[]>;
}

export async function listMemoryFiles(agentId: string, includeArchived = true): Promise<MemoryFileInfo[]> {
  return window.electron.ipcRenderer.invoke('memory:listFiles', { agentId, includeArchived }) as Promise<MemoryFileInfo[]>;
}

export async function readMemoryFile(agentId: string, path: string): Promise<{ path: string; content: string; file: MemoryFileInfo }> {
  return window.electron.ipcRenderer.invoke('memory:readFile', { agentId, path }) as Promise<{ path: string; content: string; file: MemoryFileInfo }>;
}

export async function writeMemoryFile(
  agentId: string,
  path: string,
  content: string,
  mode: 'overwrite' | 'append' = 'overwrite',
): Promise<{ path: string; file: MemoryFileInfo }> {
  return window.electron.ipcRenderer.invoke('memory:writeFile', {
    agentId,
    path,
    content,
    mode,
  }) as Promise<{ path: string; file: MemoryFileInfo }>;
}

export async function deleteMemoryFile(agentId: string, path: string): Promise<void> {
  await window.electron.ipcRenderer.invoke('memory:deleteFile', { agentId, path });
}

export async function archiveMemoryFile(agentId: string, path: string): Promise<{ from: string; to: string; file: MemoryFileInfo }> {
  return window.electron.ipcRenderer.invoke('memory:archiveFile', { agentId, path }) as Promise<{ from: string; to: string; file: MemoryFileInfo }>;
}

export async function keywordSearchMemory(params: {
  query: string;
  agentId?: string;
  limit?: number;
  includeArchived?: boolean;
}): Promise<MemorySearchResult[]> {
  return window.electron.ipcRenderer.invoke('memory:keywordSearch', params) as Promise<MemorySearchResult[]>;
}

export async function semanticSearchMemory(params: {
  query: string;
  agentId?: string;
  maxResults?: number;
  minScore?: number;
  includeArchived?: boolean;
}): Promise<{ results: MemorySearchResult[]; errors: string[] }> {
  return window.electron.ipcRenderer.invoke('memory:semanticSearch', params) as Promise<{ results: MemorySearchResult[]; errors: string[] }>;
}

export async function importMemoryFile(params: {
  agentId: string;
  sourcePath: string;
  targetPath?: string;
}): Promise<{ path: string; file: MemoryFileInfo }> {
  return window.electron.ipcRenderer.invoke('memory:importFile', params) as Promise<{ path: string; file: MemoryFileInfo }>;
}

export async function exportMemoryFile(params: {
  agentId: string;
  sourcePath: string;
  destinationPath: string;
}): Promise<{ destinationPath: string }> {
  return window.electron.ipcRenderer.invoke('memory:exportFile', params) as Promise<{ destinationPath: string }>;
}

export async function reindexMemory(agentId?: string): Promise<{ ok: boolean; output: string }> {
  return window.electron.ipcRenderer.invoke('memory:reindex', { agentId }) as Promise<{ ok: boolean; output: string }>;
}

export async function listSessionsMemory(params: {
  search?: string;
  limit?: number;
  includeLastMessage?: boolean;
  agentId?: string;
} = {}): Promise<SessionMemoryEntry[]> {
  const result = await gatewayRpc<{ sessions?: Array<Record<string, unknown>> }>('sessions.list', {
    limit: params.limit ?? 500,
    includeLastMessage: params.includeLastMessage ?? true,
    includeDerivedTitles: true,
    search: params.search,
    agentId: params.agentId,
  });

  const sessions = Array.isArray(result.sessions)
    ? result.sessions.map(normalizeSession).filter((session) => session.key)
    : [];

  sessions.sort((a, b) => {
    const aUpdated = a.updatedAt ?? 0;
    const bUpdated = b.updatedAt ?? 0;
    if (bUpdated !== aUpdated) return bUpdated - aUpdated;
    return a.key.localeCompare(b.key);
  });

  return sessions;
}

export async function patchSessionMemory(
  key: string,
  patch: {
    label?: string | null;
    model?: string | null;
    thinkingLevel?: string | null;
    sendPolicy?: 'allow' | 'deny' | null;
    groupActivation?: 'mention' | 'always' | null;
  },
): Promise<void> {
  await gatewayRpc('sessions.patch', {
    key,
    ...patch,
  });
}

export async function resetSessionMemory(key: string, reason: 'new' | 'reset' = 'reset'): Promise<void> {
  await gatewayRpc('sessions.reset', { key, reason });
}

export async function compactSessionMemory(key: string, maxLines?: number): Promise<void> {
  await gatewayRpc('sessions.compact', { key, maxLines });
}

export async function archiveSessionMemory(key: string, deleteTranscript = false): Promise<void> {
  await gatewayRpc('sessions.delete', {
    key,
    deleteTranscript,
  });
}

export async function getSessionHistory(
  key: string,
  limit = 1000,
): Promise<Array<{ role: string; content: unknown; timestamp?: number; id?: string }>> {
  const result = await gatewayRpc<{ messages?: Array<Record<string, unknown>> }>('chat.history', {
    sessionKey: key,
    limit,
  });

  if (!Array.isArray(result.messages)) return [];

  return result.messages
    .map((message) => ({
      role: safeTrim(message.role) || 'unknown',
      content: message.content,
      timestamp: typeof message.timestamp === 'number' ? message.timestamp : undefined,
      id: safeTrim(message.id),
    }));
}

export async function exportSessionMemory(params: {
  key: string;
  destinationPath: string;
  limit?: number;
}): Promise<{ destinationPath: string; messageCount: number }> {
  const sessions = await listSessionsMemory({ limit: 1000, includeLastMessage: false });
  const session = sessions.find((entry) => entry.key === params.key);
  const messages = await getSessionHistory(params.key, params.limit ?? 1000);

  const payload: SessionExportPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    session: {
      key: params.key,
      label: session?.label,
      displayName: session?.displayName,
    },
    messages,
  };

  await window.electron.ipcRenderer.invoke('memory:writeTextFile', {
    filePath: params.destinationPath,
    content: JSON.stringify(payload, null, 2),
  });

  return {
    destinationPath: params.destinationPath,
    messageCount: messages.length,
  };
}

function safeDateString(timestamp: number | undefined): string {
  if (!timestamp) return 'unknown-time';
  const normalized = timestamp > 1000000000000 ? timestamp : timestamp * 1000;
  return new Date(normalized).toLocaleString('zh-CN');
}

function toImportLines(
  messages: Array<{ role: string; content: unknown; timestamp?: number }>,
): string[] {
  const lines: string[] = [];

  for (const message of messages) {
    const role = message.role || 'unknown';
    const text = extractContentText(message.content).trim();
    if (!text) continue;

    lines.push(`角色: ${role}`);
    lines.push(`时间: ${safeDateString(message.timestamp)}`);
    lines.push(text);
    lines.push('');
  }

  return lines;
}

function chunkLines(lines: string[], maxChars = 8000): string[] {
  if (lines.length === 0) return [];

  const chunks: string[] = [];
  let current = '';

  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = line;
      continue;
    }

    // Single line exceeds maxChars.
    chunks.push(truncate(line, maxChars));
    current = '';
  }

  if (current) chunks.push(current);
  return chunks;
}

export async function importSessionMemory(params: {
  filePath: string;
  targetSessionKey?: string;
  targetLabel?: string;
}): Promise<{ sessionKey: string; injectedChunks: number; messageCount: number }> {
  const raw = await window.electron.ipcRenderer.invoke('memory:readTextFile', params.filePath) as string;
  const parsed = JSON.parse(raw) as Partial<SessionExportPayload>;

  const rawMessages = Array.isArray(parsed.messages) ? parsed.messages : [];
  const messages = rawMessages.map((message) => ({
    role: safeTrim(message.role) || 'unknown',
    content: message.content,
    timestamp: typeof message.timestamp === 'number' ? message.timestamp : undefined,
  }));

  const importedKey = safeTrim(parsed.session?.key);
  const targetSessionKey = safeTrim(params.targetSessionKey) || importedKey || `agent:main:import-${Date.now()}`;
  const targetLabel = safeTrim(params.targetLabel)
    || safeTrim(parsed.session?.label)
    || `导入会话-${new Date().toLocaleString('zh-CN')}`;

  // sessions.patch may fail for new sessions, but chat.inject below will still create transcript entries.
  try {
    await patchSessionMemory(targetSessionKey, { label: targetLabel });
  } catch {
    // ignore session patch failures for brand-new keys
  }

  const header = [
    `导入来源: ${params.filePath}`,
    `导入时间: ${new Date().toLocaleString('zh-CN')}`,
    `原始会话: ${importedKey || 'unknown'}`,
    '',
  ];
  const chunks = chunkLines([...header, ...toImportLines(messages)]);

  const effectiveChunks = chunks.length > 0 ? chunks : ['导入会话为空。'];
  for (let i = 0; i < effectiveChunks.length; i += 1) {
    await gatewayRpc('chat.inject', {
      sessionKey: targetSessionKey,
      message: effectiveChunks[i],
      label: `导入片段 ${i + 1}/${effectiveChunks.length}`,
    });
  }

  if (targetLabel) {
    try {
      await patchSessionMemory(targetSessionKey, { label: targetLabel });
    } catch {
      // ignore
    }
  }

  return {
    sessionKey: targetSessionKey,
    injectedChunks: effectiveChunks.length,
    messageCount: messages.length,
  };
}

export async function injectSessionNote(
  key: string,
  message: string,
  label?: string,
): Promise<void> {
  await gatewayRpc('chat.inject', {
    sessionKey: key,
    message,
    label,
  });
}
