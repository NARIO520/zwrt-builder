import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Vite + Vitest 单文件配置。
 * - `base: './'`：Capacitor 用 `https://localhost/` 拦截 assets，相对路径最省心。
 * - Vitest 默认 `environment: 'node'`（纯逻辑单测，跑得快）；
 *   只有组件用例在文件头写 `// @vitest-environment jsdom`，
 *   `vitest.setup.ts` 内部再判断 `window` 是否存在，从而「只在 jsdom 用例生效」。
 */
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2019',
    sourcemap: false,
    cssCodeSplit: false,
  },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    globals: false,
    css: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
