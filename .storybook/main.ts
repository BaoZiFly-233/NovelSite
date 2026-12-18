import type { StorybookConfig } from '@storybook/react-vite'
import { resolve } from 'node:path'

const config: StorybookConfig = {
  stories: ['./*.stories.tsx'],
  framework: {
    name: '@storybook/react-vite',
    options: { builder: { viteConfigPath: resolve(import.meta.dirname, 'vite.config.ts') } },
  },
  core: { disableTelemetry: true },
  typescript: { reactDocgen: false },
}

export default config
