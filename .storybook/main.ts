import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';
import { mergeConfig } from 'vite';

const storybookDir = dirname(fileURLToPath(import.meta.url));

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: [
    '@storybook/addon-links',
    '@storybook/addon-docs',
    '@storybook/addon-a11y',
  ],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  viteFinal: async (config) => {
    const plugins = (config.plugins ?? []).filter((plugin) => {
      if (!plugin || typeof plugin === 'boolean') return Boolean(plugin);
      const name = 'name' in plugin ? String(plugin.name ?? '') : '';
      return !name.toLowerCase().includes('electron');
    });

    return mergeConfig(config, {
      plugins,
      resolve: {
        alias: {
          '@': resolve(storybookDir, '../src'),
          '@electron': resolve(storybookDir, '../electron'),
        },
      },
    });
  },
};

export default config;
