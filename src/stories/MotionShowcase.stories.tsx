import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { motion } from 'motion/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { Plus, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const meta = {
  title: 'Design/MotionShowcase',
  parameters: {
    layout: 'centered',
  },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function randomCard(id: number) {
  const labels = ['Latency', 'Queued Tasks', 'Active Channels', 'Memory Hits', 'Token Cost'];
  return {
    id,
    label: labels[id % labels.length],
    value: `${Math.floor(Math.random() * 80) + 20}%`,
  };
}

function MotionShowcase() {
  const [items, setItems] = useState([1, 2, 3].map((id) => randomCard(id)));
  const [nextId, setNextId] = useState(4);
  const [listRef] = useAutoAnimate<HTMLDivElement>({
    duration: 240,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });

  const addMetric = () => {
    setItems((prev) => [...prev, randomCard(nextId)]);
    setNextId((id) => id + 1);
  };

  const shuffleMetric = () => {
    setItems((prev) => [...prev].sort(() => Math.random() - 0.5));
  };

  return (
    <Card className="w-[540px] border-border/70 bg-card/85 backdrop-blur">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-lg">Motion + Auto Animate</CardTitle>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={shuffleMetric}>
            <Shuffle className="mr-1 h-4 w-4" />
            Shuffle
          </Button>
          <Button size="sm" onClick={addMetric}>
            <Plus className="mr-1 h-4 w-4" />
            Add
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div ref={listRef} className="grid grid-cols-3 gap-3">
          {items.map((item) => (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              className="rounded-lg border border-border/60 bg-muted/30 px-3 py-4"
            >
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className="mt-1 text-xl font-semibold">{item.value}</p>
            </motion.div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export const Playground: Story = {
  render: () => <MotionShowcase />,
};
