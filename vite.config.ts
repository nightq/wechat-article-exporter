// Vitest 配置用于客户端逻辑测试
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'happy-dom',
    exclude: [
      'node_modules',
      'tests/e2e/**',
      '.data',
      '.output',
      'dist',
    ],
    setupFiles: ['tests/setup.ts'],
  },
})
