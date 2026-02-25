import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowUpRight, Clock3 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

const meta = {
  title: 'UI/Card',
  component: Card,
  tags: ['autodocs'],
  parameters: {
    layout: 'centered',
  },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StatusPanel: Story = {
  render: () => (
    <Card className="w-[440px] border-border/60 bg-card/80 backdrop-blur">
      <CardHeader className="space-y-2">
        <CardDescription className="flex items-center gap-2 text-xs uppercase tracking-[0.18em]">
          <Clock3 className="h-3.5 w-3.5" />
          Runtime Monitor
        </CardDescription>
        <CardTitle className="text-xl">Gateway Stable</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center justify-between">
        <p className="max-w-[260px] text-sm text-muted-foreground">
          Heartbeat healthy, queue length normal, and memory search latency under target.
        </p>
        <Button size="sm">
          Details
          <ArrowUpRight className="ml-1 h-4 w-4" />
        </Button>
      </CardContent>
    </Card>
  ),
};
