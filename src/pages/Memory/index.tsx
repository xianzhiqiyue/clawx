import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import {
  Archive,
  Download,
  FilePenLine,
  FileSearch,
  FolderPlus,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  archiveMemoryFile,
  archiveSessionMemory,
  buildDailyMemoryPath,
  compactSessionMemory,
  deleteMemoryFile,
  exportMemoryFile,
  exportSessionMemory,
  getSessionHistory,
  importMemoryFile,
  importSessionMemory,
  injectSessionNote,
  keywordSearchMemory,
  listMemoryAgents,
  listMemoryFiles,
  listSessionsMemory,
  patchSessionMemory,
  readMemoryFile,
  reindexMemory,
  resetSessionMemory,
  semanticSearchMemory,
  writeMemoryFile,
  type MemoryAgent,
  type MemoryFileInfo,
  type MemorySearchResult,
  type SessionMemoryEntry,
} from '@/lib/memory';
import { useChatStore } from '@/stores/chat';
import { cn, truncate } from '@/lib/utils';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ms: number): string {
  if (!Number.isFinite(ms)) return '-';
  return new Date(ms).toLocaleString('zh-CN');
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function createSessionKey(): string {
  return `agent:main:session-${Date.now()}`;
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const lines: string[] = [];
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const item = block as Record<string, unknown>;
      if (item.type === 'text' && typeof item.text === 'string' && item.text.trim()) {
        lines.push(item.text);
      }
      if (item.type === 'thinking' && typeof item.thinking === 'string' && item.thinking.trim()) {
        lines.push(`[thinking] ${item.thinking}`);
      }
    }
    if (lines.length > 0) return lines.join('\n');
  }
  try {
    return JSON.stringify(content);
  } catch {
    return String(content ?? '');
  }
}

function LongTermMemoryTab() {
  const [agents, setAgents] = useState<MemoryAgent[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [files, setFiles] = useState<MemoryFileInfo[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [fileFilter, setFileFilter] = useState('');

  const [selectedPath, setSelectedPath] = useState('');
  const [editorContent, setEditorContent] = useState('');
  const [editorDirty, setEditorDirty] = useState(false);
  const [pathDraft, setPathDraft] = useState(buildDailyMemoryPath());

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'keyword' | 'semantic'>('keyword');
  const [searchAcrossAgents, setSearchAcrossAgents] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<MemorySearchResult[]>([]);
  const [semanticErrors, setSemanticErrors] = useState<string[]>([]);
  const [searchResultsRef] = useAutoAnimate<HTMLDivElement>({
    duration: 220,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });
  const [filesRef] = useAutoAnimate<HTMLDivElement>({
    duration: 220,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });

  const [pendingOpen, setPendingOpen] = useState<{ agentId: string; path: string } | null>(null);

  const selectedAgent = useMemo(
    () => agents.find((agent) => agent.id === selectedAgentId) || null,
    [agents, selectedAgentId],
  );

  const refreshAgents = useCallback(async () => {
    try {
      const list = await listMemoryAgents();
      setAgents(list);
      setSelectedAgentId((prev) => {
        if (prev && list.some((agent) => agent.id === prev)) return prev;
        const fallback = list.find((agent) => agent.isDefault)?.id || list[0]?.id || '';
        return fallback;
      });
    } catch (error) {
      toast.error(`加载 agent 失败: ${String(error)}`);
    }
  }, []);

  const refreshFiles = useCallback(async () => {
    if (!selectedAgentId) {
      setFiles([]);
      return;
    }

    setFilesLoading(true);
    try {
      const list = await listMemoryFiles(selectedAgentId, includeArchived);
      setFiles(list);
      if (selectedPath && !list.some((file) => file.path === selectedPath)) {
        setSelectedPath('');
        setEditorContent('');
        setEditorDirty(false);
      }
    } catch (error) {
      toast.error(`加载记忆文件失败: ${String(error)}`);
    } finally {
      setFilesLoading(false);
    }
  }, [includeArchived, selectedAgentId, selectedPath]);

  useEffect(() => {
    void refreshAgents();
  }, [refreshAgents]);

  useEffect(() => {
    void refreshFiles();
  }, [refreshFiles]);

  useEffect(() => {
    if (!pendingOpen) return;
    if (pendingOpen.agentId !== selectedAgentId) return;
    if (!files.some((file) => file.path === pendingOpen.path)) return;

    const run = async () => {
      try {
        const result = await readMemoryFile(selectedAgentId, pendingOpen.path);
        setSelectedPath(result.path);
        setPathDraft(result.path);
        setEditorContent(result.content);
        setEditorDirty(false);
      } catch (error) {
        toast.error(`打开文件失败: ${String(error)}`);
      } finally {
        setPendingOpen(null);
      }
    };

    void run();
  }, [files, pendingOpen, selectedAgentId]);

  const filteredFiles = useMemo(() => {
    const query = fileFilter.trim().toLowerCase();
    if (!query) return files;
    return files.filter((file) => file.path.toLowerCase().includes(query));
  }, [fileFilter, files]);

  const handleOpenFile = useCallback(async (agentId: string, path: string) => {
    if (editorDirty && selectedPath && selectedPath !== path) {
      const confirmed = window.confirm('当前有未保存修改，确定切换文件吗？');
      if (!confirmed) return;
    }

    if (agentId !== selectedAgentId) {
      setPendingOpen({ agentId, path });
      setSelectedAgentId(agentId);
      return;
    }

    try {
      const result = await readMemoryFile(agentId, path);
      setSelectedPath(result.path);
      setPathDraft(result.path);
      setEditorContent(result.content);
      setEditorDirty(false);
    } catch (error) {
      toast.error(`读取文件失败: ${String(error)}`);
    }
  }, [editorDirty, selectedAgentId, selectedPath]);

  const handleSaveCurrent = useCallback(async () => {
    if (!selectedAgentId || !selectedPath) {
      toast.error('请先选择一个记忆文件');
      return;
    }

    try {
      await writeMemoryFile(selectedAgentId, selectedPath, editorContent, 'overwrite');
      setEditorDirty(false);
      await refreshFiles();
      toast.success('已保存记忆文件');
    } catch (error) {
      toast.error(`保存失败: ${String(error)}`);
    }
  }, [editorContent, refreshFiles, selectedAgentId, selectedPath]);

  const handleAppendCurrent = useCallback(async () => {
    if (!selectedAgentId || !selectedPath) {
      toast.error('请先选择一个记忆文件');
      return;
    }

    try {
      await writeMemoryFile(selectedAgentId, selectedPath, editorContent, 'append');
      const result = await readMemoryFile(selectedAgentId, selectedPath);
      setEditorContent(result.content);
      setEditorDirty(false);
      await refreshFiles();
      toast.success('已追加到记忆文件');
    } catch (error) {
      toast.error(`追加失败: ${String(error)}`);
    }
  }, [editorContent, refreshFiles, selectedAgentId, selectedPath]);

  const handleCreateFromDraftPath = useCallback(async () => {
    if (!selectedAgentId) {
      toast.error('当前没有可用 agent');
      return;
    }

    const path = pathDraft.trim();
    if (!path) {
      toast.error('请输入目标路径');
      return;
    }

    try {
      await writeMemoryFile(selectedAgentId, path, editorContent, 'overwrite');
      setSelectedPath(path);
      setEditorDirty(false);
      await refreshFiles();
      toast.success('已写入新记忆文件');
    } catch (error) {
      toast.error(`创建失败: ${String(error)}`);
    }
  }, [editorContent, pathDraft, refreshFiles, selectedAgentId]);

  const handleArchive = useCallback(async () => {
    if (!selectedAgentId || !selectedPath) {
      toast.error('请先选择一个记忆文件');
      return;
    }

    if (!window.confirm(`确认归档 ${selectedPath} ?`)) return;

    try {
      await archiveMemoryFile(selectedAgentId, selectedPath);
      setSelectedPath('');
      setEditorContent('');
      setEditorDirty(false);
      await refreshFiles();
      toast.success('已归档记忆文件');
    } catch (error) {
      toast.error(`归档失败: ${String(error)}`);
    }
  }, [refreshFiles, selectedAgentId, selectedPath]);

  const handleDelete = useCallback(async () => {
    if (!selectedAgentId || !selectedPath) {
      toast.error('请先选择一个记忆文件');
      return;
    }

    if (!window.confirm(`确认删除 ${selectedPath} ?`)) return;

    try {
      await deleteMemoryFile(selectedAgentId, selectedPath);
      setSelectedPath('');
      setEditorContent('');
      setEditorDirty(false);
      await refreshFiles();
      toast.success('已删除记忆文件');
    } catch (error) {
      toast.error(`删除失败: ${String(error)}`);
    }
  }, [refreshFiles, selectedAgentId, selectedPath]);

  const handleImport = useCallback(async () => {
    if (!selectedAgentId) {
      toast.error('当前没有可用 agent');
      return;
    }

    try {
      const result = await window.electron.ipcRenderer.invoke('dialog:open', {
        properties: ['openFile'],
      }) as { canceled: boolean; filePaths?: string[] };

      if (result.canceled || !result.filePaths?.[0]) return;
      const sourcePath = result.filePaths[0];

      const imported = await importMemoryFile({
        agentId: selectedAgentId,
        sourcePath,
        targetPath: pathDraft.trim() || undefined,
      });

      await refreshFiles();
      await handleOpenFile(selectedAgentId, imported.path);
      toast.success(`导入成功: ${imported.path}`);
    } catch (error) {
      toast.error(`导入失败: ${String(error)}`);
    }
  }, [handleOpenFile, pathDraft, refreshFiles, selectedAgentId]);

  const handleExport = useCallback(async () => {
    if (!selectedAgentId || !selectedPath) {
      toast.error('请先选择一个记忆文件');
      return;
    }

    try {
      const defaultName = sanitizeFileName(selectedPath.split('/').pop() || 'memory.md');
      const result = await window.electron.ipcRenderer.invoke('dialog:save', {
        defaultPath: defaultName,
      }) as { canceled: boolean; filePath?: string };

      if (result.canceled || !result.filePath) return;

      await exportMemoryFile({
        agentId: selectedAgentId,
        sourcePath: selectedPath,
        destinationPath: result.filePath,
      });
      toast.success(`已导出到: ${result.filePath}`);
    } catch (error) {
      toast.error(`导出失败: ${String(error)}`);
    }
  }, [selectedAgentId, selectedPath]);

  const handleSearch = useCallback(async () => {
    const query = searchQuery.trim();
    if (!query) {
      setSearchResults([]);
      setSemanticErrors([]);
      return;
    }

    setSearchLoading(true);
    try {
      if (searchMode === 'keyword') {
        const result = await keywordSearchMemory({
          query,
          agentId: searchAcrossAgents ? undefined : selectedAgentId,
          includeArchived,
          limit: 80,
        });
        setSearchResults(result);
        setSemanticErrors([]);
      } else {
        const result = await semanticSearchMemory({
          query,
          agentId: searchAcrossAgents ? undefined : selectedAgentId,
          includeArchived,
          maxResults: 50,
        });
        setSearchResults(result.results);
        setSemanticErrors(result.errors);
      }
    } catch (error) {
      toast.error(`搜索失败: ${String(error)}`);
    } finally {
      setSearchLoading(false);
    }
  }, [includeArchived, searchAcrossAgents, searchMode, searchQuery, selectedAgentId]);

  const handleReindex = useCallback(async () => {
    try {
      await reindexMemory(searchAcrossAgents ? undefined : selectedAgentId || undefined);
      toast.success('记忆索引重建完成');
    } catch (error) {
      toast.error(`重建索引失败: ${String(error)}`);
    }
  }, [searchAcrossAgents, selectedAgentId]);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
      <Card className="h-full border-border/70 bg-card/80 backdrop-blur-sm">
        <CardHeader className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base">长期记忆文件</CardTitle>
              <CardDescription>支持多 agent 记忆管理、归档和导入导出</CardDescription>
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                void refreshAgents();
                void refreshFiles();
              }}
              disabled={filesLoading}
            >
              <RefreshCw className={cn('h-4 w-4', filesLoading && 'animate-spin')} />
            </Button>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">当前 Agent</label>
            <Select
              value={selectedAgentId}
              onChange={(event) => setSelectedAgentId(event.target.value)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.id}{agent.isDefault ? ' (默认)' : ''}
                </option>
              ))}
            </Select>
            {selectedAgent && (
              <p className="text-[11px] text-muted-foreground break-all">
                工作区: {selectedAgent.workspace}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between rounded-md border px-3 py-2">
            <span className="text-sm">包含归档文件</span>
            <Switch checked={includeArchived} onCheckedChange={setIncludeArchived} />
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">筛选文件</label>
            <Input
              placeholder="按路径筛选"
              value={fileFilter}
              onChange={(event) => setFileFilter(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">搜索记忆</label>
            <div className="flex gap-2">
              <Input
                placeholder="关键词 / 语义查询"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void handleSearch();
                  }
                }}
              />
              <Button onClick={() => void handleSearch()} disabled={searchLoading}>
                <Search className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={searchMode === 'keyword' ? 'default' : 'outline'}
                onClick={() => setSearchMode('keyword')}
              >
                <FileSearch className="mr-1 h-4 w-4" />
                关键词
              </Button>
              <Button
                type="button"
                size="sm"
                variant={searchMode === 'semantic' ? 'default' : 'outline'}
                onClick={() => setSearchMode('semantic')}
              >
                <Sparkles className="mr-1 h-4 w-4" />
                语义
              </Button>
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span className="text-sm">跨 Agent 搜索</span>
              <Switch checked={searchAcrossAgents} onCheckedChange={setSearchAcrossAgents} />
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleReindex()}>
              <RefreshCw className="mr-1 h-4 w-4" />
              重建索引
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {searchResults.length > 0 && (
            <div className="space-y-2 rounded-md border p-2">
              <p className="text-xs text-muted-foreground">
                搜索命中 {searchResults.length} 条
              </p>
              <div ref={searchResultsRef} className="max-h-52 space-y-2 overflow-auto pr-1">
                {searchResults.map((result, index) => (
                  <button
                    key={`${result.agentId}:${result.path}:${index}`}
                    type="button"
                    className="w-full rounded-md border p-2 text-left hover:bg-accent"
                    onClick={() => {
                      void handleOpenFile(result.agentId, result.path);
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium break-all">{result.path}</span>
                      <Badge variant="secondary">{result.agentId}</Badge>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground line-clamp-3">
                      {result.snippet}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {semanticErrors.length > 0 && (
            <div className="rounded-md border border-yellow-500/30 bg-yellow-500/5 p-2 text-xs text-yellow-700 dark:text-yellow-300">
              {semanticErrors.map((error, index) => (
                <p key={`${error}-${index}`}>{error}</p>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">文件列表 ({filteredFiles.length})</p>
            <div ref={filesRef} className="max-h-[420px] space-y-1 overflow-auto pr-1">
              {filteredFiles.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    void handleOpenFile(selectedAgentId, file.path);
                  }}
                  className={cn(
                    'w-full rounded-md border px-2 py-2 text-left transition-colors hover:bg-accent',
                    selectedPath === file.path && 'bg-accent',
                  )}
                >
                  <p className="break-all text-xs font-medium">{file.path}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {formatBytes(file.size)} · {formatTime(file.updatedAt)}
                  </p>
                </button>
              ))}
              {!filesLoading && filteredFiles.length === 0 && (
                <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                  没有匹配的记忆文件
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="h-full border-border/70 bg-card/80 backdrop-blur-sm">
        <CardHeader className="space-y-3">
          <div>
            <CardTitle className="text-base">记忆编辑器</CardTitle>
            <CardDescription>支持手动编辑、新建、追加、归档、删除、导入和导出</CardDescription>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">路径（MEMORY.md / memory/*）</label>
            <Input
              value={pathDraft}
              onChange={(event) => setPathDraft(event.target.value)}
              placeholder="memory/2026-02-25.md"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Button variant="outline" size="sm" onClick={() => void handleCreateFromDraftPath()}>
              <FolderPlus className="mr-1 h-4 w-4" />
              写入新文件
            </Button>
            <Button size="sm" onClick={() => void handleSaveCurrent()} disabled={!selectedPath}>
              <Save className="mr-1 h-4 w-4" />
              覆盖保存
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleAppendCurrent()} disabled={!selectedPath}>
              <FilePenLine className="mr-1 h-4 w-4" />
              追加写入
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleImport()}>
              <Upload className="mr-1 h-4 w-4" />
              导入文件
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleExport()} disabled={!selectedPath}>
              <Download className="mr-1 h-4 w-4" />
              导出文件
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleArchive()} disabled={!selectedPath}>
              <Archive className="mr-1 h-4 w-4" />
              归档文件
            </Button>
            <Button variant="destructive" size="sm" onClick={() => void handleDelete()} disabled={!selectedPath}>
              <Trash2 className="mr-1 h-4 w-4" />
              删除文件
            </Button>
          </div>

          {selectedPath && (
            <p className="text-xs text-muted-foreground">
              当前文件: {selectedPath}
              {editorDirty ? '（有未保存修改）' : ''}
            </p>
          )}
        </CardHeader>

        <CardContent>
          <Textarea
            value={editorContent}
            onChange={(event) => {
              setEditorContent(event.target.value);
              setEditorDirty(true);
            }}
            placeholder="在这里编辑记忆内容..."
            className="min-h-[520px] font-mono text-sm"
          />
        </CardContent>
      </Card>
    </div>
  );
}

function SessionMemoryTab() {
  const navigate = useNavigate();
  const switchSession = useChatStore((state) => state.switchSession);
  const loadChatSessions = useChatStore((state) => state.loadSessions);

  const [sessions, setSessions] = useState<SessionMemoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  const [selectedKey, setSelectedKey] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState<Array<{ role: string; text: string; timestamp?: number }>>([]);
  const [sessionsRef] = useAutoAnimate<HTMLDivElement>({
    duration: 220,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });
  const [historyRef] = useAutoAnimate<HTMLDivElement>({
    duration: 220,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });

  const [newSessionKey, setNewSessionKey] = useState('');
  const [newSessionLabel, setNewSessionLabel] = useState('');
  const [importTargetKey, setImportTargetKey] = useState('');

  const refreshSessions = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listSessionsMemory({ limit: 1000, includeLastMessage: true });
      setSessions(list);
      setSelectedKey((prev) => {
        if (prev && list.some((session) => session.key === prev)) return prev;
        return list[0]?.key || '';
      });
    } catch (error) {
      toast.error(`加载会话失败: ${String(error)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  const filteredSessions = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return sessions;

    return sessions.filter((session) => {
      const haystack = [
        session.key,
        session.label,
        session.displayName,
        session.lastMessage,
      ]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [query, sessions]);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.key === selectedKey) || null,
    [selectedKey, sessions],
  );

  useEffect(() => {
    setLabelDraft(selectedSession?.label || '');
  }, [selectedSession]);

  useEffect(() => {
    if (!selectedKey) {
      setHistory([]);
      return;
    }

    const run = async () => {
      setHistoryLoading(true);
      try {
        const messages = await getSessionHistory(selectedKey, 120);
        const normalized = messages.map((message) => ({
          role: message.role,
          text: extractMessageText(message.content),
          timestamp: message.timestamp,
        }));
        setHistory(normalized);
      } catch (error) {
        toast.error(`加载会话历史失败: ${String(error)}`);
      } finally {
        setHistoryLoading(false);
      }
    };

    void run();
  }, [selectedKey]);

  const openSessionInChat = useCallback(async (key: string) => {
    switchSession(key);
    navigate('/');
    await loadChatSessions();
  }, [loadChatSessions, navigate, switchSession]);

  const handleCreateSession = useCallback(async () => {
    const key = newSessionKey.trim() || createSessionKey();
    const label = newSessionLabel.trim();

    try {
      if (label) {
        try {
          await patchSessionMemory(key, { label });
        } catch {
          // ignore patch failure for new key
        }
      }

      await openSessionInChat(key);
      toast.success(`已创建并打开会话: ${key}`);
      setNewSessionKey('');
      setNewSessionLabel('');
      await refreshSessions();
      setSelectedKey(key);
    } catch (error) {
      toast.error(`创建会话失败: ${String(error)}`);
    }
  }, [newSessionKey, newSessionLabel, openSessionInChat, refreshSessions]);

  const handleSaveLabel = useCallback(async () => {
    if (!selectedKey) {
      toast.error('请先选择会话');
      return;
    }

    try {
      await patchSessionMemory(selectedKey, {
        label: labelDraft.trim() || null,
      });
      toast.success('会话标签已保存');
      await refreshSessions();
    } catch (error) {
      toast.error(`保存标签失败: ${String(error)}`);
    }
  }, [labelDraft, refreshSessions, selectedKey]);

  const handleReset = useCallback(async () => {
    if (!selectedKey) {
      toast.error('请先选择会话');
      return;
    }

    if (!window.confirm(`确认重置会话 ${selectedKey} ?`)) return;

    try {
      await resetSessionMemory(selectedKey, 'reset');
      toast.success('会话已重置');
      await refreshSessions();
    } catch (error) {
      toast.error(`重置失败: ${String(error)}`);
    }
  }, [refreshSessions, selectedKey]);

  const handleCompact = useCallback(async () => {
    if (!selectedKey) {
      toast.error('请先选择会话');
      return;
    }

    try {
      await compactSessionMemory(selectedKey, 300);
      toast.success('会话已压缩');
      await refreshSessions();
    } catch (error) {
      toast.error(`压缩失败: ${String(error)}`);
    }
  }, [refreshSessions, selectedKey]);

  const handleArchive = useCallback(async (hardDelete: boolean) => {
    if (!selectedKey) {
      toast.error('请先选择会话');
      return;
    }

    const message = hardDelete
      ? `确认彻底删除会话 ${selectedKey}（包含转录）?`
      : `确认归档会话 ${selectedKey} ?`;

    if (!window.confirm(message)) return;

    try {
      await archiveSessionMemory(selectedKey, hardDelete);
      toast.success(hardDelete ? '会话已彻底删除' : '会话已归档');
      await refreshSessions();
    } catch (error) {
      toast.error(`会话删除失败: ${String(error)}`);
    }
  }, [refreshSessions, selectedKey]);

  const handleExportSession = useCallback(async () => {
    if (!selectedKey) {
      toast.error('请先选择会话');
      return;
    }

    try {
      const suggestedName = `${sanitizeFileName(selectedKey)}.json`;
      const result = await window.electron.ipcRenderer.invoke('dialog:save', {
        defaultPath: suggestedName,
      }) as { canceled: boolean; filePath?: string };

      if (result.canceled || !result.filePath) return;

      const exported = await exportSessionMemory({
        key: selectedKey,
        destinationPath: result.filePath,
        limit: 1500,
      });

      toast.success(`会话导出成功（${exported.messageCount} 条）`);
    } catch (error) {
      toast.error(`导出失败: ${String(error)}`);
    }
  }, [selectedKey]);

  const handleImportSession = useCallback(async () => {
    try {
      const openResult = await window.electron.ipcRenderer.invoke('dialog:open', {
        properties: ['openFile'],
      }) as { canceled: boolean; filePaths?: string[] };

      if (openResult.canceled || !openResult.filePaths?.[0]) return;

      const imported = await importSessionMemory({
        filePath: openResult.filePaths[0],
        targetSessionKey: importTargetKey.trim() || undefined,
      });

      setImportTargetKey(imported.sessionKey);
      await refreshSessions();
      setSelectedKey(imported.sessionKey);
      toast.success(`导入完成：${imported.messageCount} 条消息，${imported.injectedChunks} 段`);
    } catch (error) {
      toast.error(`导入失败: ${String(error)}`);
    }
  }, [importTargetKey, refreshSessions]);

  const handleInjectNote = useCallback(async () => {
    if (!selectedKey) {
      toast.error('请先选择会话');
      return;
    }

    const note = noteDraft.trim();
    if (!note) {
      toast.error('请输入备注内容');
      return;
    }

    try {
      await injectSessionNote(selectedKey, note, '手动编辑');
      setNoteDraft('');
      toast.success('已写入会话备注');
      await refreshSessions();
      const messages = await getSessionHistory(selectedKey, 120);
      const normalized = messages.map((message) => ({
        role: message.role,
        text: extractMessageText(message.content),
        timestamp: message.timestamp,
      }));
      setHistory(normalized);
    } catch (error) {
      toast.error(`写入失败: ${String(error)}`);
    }
  }, [noteDraft, refreshSessions, selectedKey]);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
      <Card className="h-full border-border/70 bg-card/80 backdrop-blur-sm">
        <CardHeader className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base">会话记忆管理</CardTitle>
              <CardDescription>搜索、编辑、重置、压缩、归档、导入导出会话</CardDescription>
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                void refreshSessions();
              }}
              disabled={loading}
            >
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            </Button>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">会话搜索</label>
            <Input
              placeholder="按会话 key / 标签 / 最后消息过滤"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          <div className="space-y-2 rounded-md border p-2">
            <label className="text-xs text-muted-foreground">新会话</label>
            <Input
              placeholder="会话 key（留空自动生成）"
              value={newSessionKey}
              onChange={(event) => setNewSessionKey(event.target.value)}
            />
            <Input
              placeholder="会话标签（可选）"
              value={newSessionLabel}
              onChange={(event) => setNewSessionLabel(event.target.value)}
            />
            <Button size="sm" onClick={() => void handleCreateSession()}>
              <MessageSquare className="mr-1 h-4 w-4" />
              创建并打开聊天
            </Button>
          </div>

          <div className="space-y-2 rounded-md border p-2">
            <label className="text-xs text-muted-foreground">导入会话（JSON）</label>
            <Input
              placeholder="目标会话 key（可选）"
              value={importTargetKey}
              onChange={(event) => setImportTargetKey(event.target.value)}
            />
            <Button variant="outline" size="sm" onClick={() => void handleImportSession()}>
              <Upload className="mr-1 h-4 w-4" />
              导入会话
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          <div ref={sessionsRef} className="max-h-[570px] space-y-1 overflow-auto pr-1">
            {filteredSessions.map((session) => (
              <button
                key={session.key}
                type="button"
                onClick={() => setSelectedKey(session.key)}
                className={cn(
                  'w-full rounded-md border p-2 text-left hover:bg-accent',
                  selectedKey === session.key && 'bg-accent',
                )}
              >
                <p className="break-all text-xs font-medium">{session.key}</p>
                <p className="text-[11px] text-muted-foreground">
                  {session.label || session.displayName || '无标签'}
                </p>
                {session.lastMessage && (
                  <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">
                    {truncate(session.lastMessage, 100)}
                  </p>
                )}
              </button>
            ))}
            {!loading && filteredSessions.length === 0 && (
              <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                没有匹配会话
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="h-full border-border/70 bg-card/80 backdrop-blur-sm">
        <CardHeader className="space-y-3">
          <div>
            <CardTitle className="text-base">会话详情</CardTitle>
            <CardDescription>支持标签编辑、手动注入、导出、重置和归档</CardDescription>
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">会话 Key</label>
            <Input value={selectedSession?.key || ''} readOnly placeholder="选择会话后显示" />
          </div>

          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">会话标签</label>
            <div className="flex gap-2">
              <Input
                value={labelDraft}
                onChange={(event) => setLabelDraft(event.target.value)}
                placeholder="会话标签"
                disabled={!selectedSession}
              />
              <Button onClick={() => void handleSaveLabel()} disabled={!selectedSession}>
                <Save className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Button variant="outline" size="sm" disabled={!selectedSession} onClick={() => void openSessionInChat(selectedKey)}>
              <MessageSquare className="mr-1 h-4 w-4" />
              打开聊天
            </Button>
            <Button variant="outline" size="sm" disabled={!selectedSession} onClick={() => void handleExportSession()}>
              <Download className="mr-1 h-4 w-4" />
              导出会话
            </Button>
            <Button variant="outline" size="sm" disabled={!selectedSession} onClick={() => void handleReset()}>
              <RotateCcw className="mr-1 h-4 w-4" />
              重置会话
            </Button>
            <Button variant="outline" size="sm" disabled={!selectedSession} onClick={() => void handleCompact()}>
              <Scissors className="mr-1 h-4 w-4" />
              压缩会话
            </Button>
            <Button variant="outline" size="sm" disabled={!selectedSession} onClick={() => void handleArchive(false)}>
              <Archive className="mr-1 h-4 w-4" />
              归档会话
            </Button>
            <Button variant="destructive" size="sm" disabled={!selectedSession} onClick={() => void handleArchive(true)}>
              <Trash2 className="mr-1 h-4 w-4" />
              彻底删除
            </Button>
          </div>

          <div className="space-y-2 rounded-md border p-2">
            <label className="text-xs text-muted-foreground">手动编辑（写入会话备注）</label>
            <Textarea
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              rows={4}
              placeholder="输入需要写入会话的备注内容"
              disabled={!selectedSession}
            />
            <Button size="sm" onClick={() => void handleInjectNote()} disabled={!selectedSession}>
              <FilePenLine className="mr-1 h-4 w-4" />
              写入会话备注
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">最近消息预览</p>
            {historyLoading && <Badge variant="secondary">加载中...</Badge>}
          </div>

          <div ref={historyRef} className="max-h-[360px] space-y-2 overflow-auto rounded-md border p-2">
            {history.map((message, index) => (
              <div key={`${message.role}-${message.timestamp || 0}-${index}`} className="rounded-md border p-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline">{message.role}</Badge>
                  <span className="text-[11px] text-muted-foreground">
                    {message.timestamp ? new Date((message.timestamp > 1000000000000 ? message.timestamp : message.timestamp * 1000)).toLocaleString('zh-CN') : '-'}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                  {truncate(message.text || '', 600)}
                </p>
              </div>
            ))}
            {!historyLoading && history.length === 0 && (
              <p className="text-xs text-muted-foreground">当前会话暂无消息</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function Memory() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      className="space-y-4"
    >
      <Card className="border-border/70 bg-card/80 backdrop-blur-sm">
        <CardHeader>
          <CardTitle>记忆管理</CardTitle>
          <CardDescription>
            管理所有长期记忆与会话记忆，支持关键词/语义搜索、手动编辑、导入导出。
          </CardDescription>
        </CardHeader>
      </Card>

      <Tabs defaultValue="long-term" className="space-y-4">
        <TabsList className="border border-border/70 bg-background/60 backdrop-blur-sm">
          <TabsTrigger value="long-term">长期记忆</TabsTrigger>
          <TabsTrigger value="sessions">会话记忆</TabsTrigger>
        </TabsList>

        <TabsContent value="long-term">
          <LongTermMemoryTab />
        </TabsContent>

        <TabsContent value="sessions">
          <SessionMemoryTab />
        </TabsContent>
      </Tabs>
    </motion.div>
  );
}

export default Memory;
