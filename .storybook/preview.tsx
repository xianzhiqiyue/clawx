import type { Decorator, Preview } from '@storybook/react-vite';
import '../src/styles/globals.css';

const withTheme: Decorator = (Story, context) => {
  const isDark = context.globals.theme === 'dark';
  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="min-h-screen bg-background text-foreground p-6">
        <Story />
      </div>
    </div>
  );
};

const preview: Preview = {
  parameters: {
    layout: 'centered',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
  globalTypes: {
    theme: {
      name: 'Theme',
      description: 'Global theme for components',
      defaultValue: 'light',
      toolbar: {
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
      },
    },
  },
  decorators: [withTheme],
};

export default preview;
