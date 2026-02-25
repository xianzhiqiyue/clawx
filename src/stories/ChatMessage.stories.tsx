import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import type { RawMessage } from '@/stores/chat';
import { ChatMessage } from '@/pages/Chat/ChatMessage';

const meta = {
  title: 'Design/ChatMessage',
  component: ChatMessage,
  tags: ['autodocs'],
  parameters: {
    layout: 'centered',
  },
  args: {
    showThinking: true,
  },
} satisfies Meta<typeof ChatMessage>;

export default meta;
type Story = StoryObj<typeof meta>;

const assistantMarkdown: RawMessage = {
  role: 'assistant',
  timestamp: Date.now() / 1000,
  content: `### 今日进展

- 完成了 \`Memory\` 页面重构
- 给 Channels 添加了动效和状态卡片
- 修复了 Gateway 启动阶段的提示体验

\`\`\`ts
const ready = true;
console.log('UI polish ready');
\`\`\`
`,
};

const userWithAttachment: RawMessage = {
  role: 'user',
  timestamp: Date.now() / 1000 - 120,
  content: '把这个方案写进今天的记忆文件里。',
  _attachedFiles: [
    {
      fileName: 'design-spec-v2.pdf',
      mimeType: 'application/pdf',
      fileSize: 246_901,
      preview: null,
    },
  ],
};

const assistantWithTools: RawMessage = {
  role: 'assistant',
  timestamp: Date.now() / 1000 - 30,
  content: [
    { type: 'thinking', thinking: '先整理今天的改动，再把关键决策落盘。' },
    { type: 'tool_use', id: 'tool-1', name: 'memory_write', input: { path: 'memory/2026-02-25.md', mode: 'append' } },
    { type: 'text', text: '我已经把今天的设计决策追加到记忆文件，并按模块分段。' },
  ],
};

function StorySurface({ children }: { children: ReactNode }) {
  return (
    <div className="w-[840px] space-y-4 rounded-2xl border border-border/70 bg-card/72 p-5 backdrop-blur">
      {children}
    </div>
  );
}

export const AssistantMarkdown: Story = {
  args: {
    message: assistantMarkdown,
  },
  render: (args) => (
    <StorySurface>
      <ChatMessage {...args} />
    </StorySurface>
  ),
};

export const UserWithAttachment: Story = {
  args: {
    message: userWithAttachment,
  },
  render: (args) => (
    <StorySurface>
      <ChatMessage {...args} />
    </StorySurface>
  ),
};

export const ThinkingAndTools: Story = {
  args: {
    message: assistantWithTools,
  },
  render: (args) => (
    <StorySurface>
      <ChatMessage {...args} />
    </StorySurface>
  ),
};

export const StreamingWithToolStatus: Story = {
  args: {
    message: assistantWithTools,
    isStreaming: true,
    streamingTools: [
      { toolCallId: 'tool-1', name: 'memory_write', status: 'completed', durationMs: 142, summary: 'appended 1 section' },
      { toolCallId: 'tool-2', name: 'search_memory', status: 'running', summary: 'matching "界面美化"' },
    ],
  },
  render: (args) => (
    <StorySurface>
      <ChatMessage {...args} />
    </StorySurface>
  ),
};
