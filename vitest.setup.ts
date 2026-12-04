import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * 全局测试准备。
 *
 * 默认测试环境是 `node`（见 vite.config.ts）。下面这些 DOM 打桩只在
 * `// @vitest-environment jsdom` 的用例里真正生效 —— 通过 `typeof window`
 * 守卫实现「setupFiles 只在 jsdom 用例起作用」，而不必引入 workspace 配置。
 */
const isDomEnvironment = typeof window !== 'undefined' && typeof document !== 'undefined';

if (isDomEnvironment) {
  // RTL 的自动清理依赖全局 afterEach；本仓 `globals: false`，必须手动注册，
  // 否则组件用例之间 DOM 残留（getByText 撞多元素、queryByRole 误判存在）。
  afterEach(() => {
    cleanup();
  });

  // jsdom 25 未实现 matchMedia；方向检测（useOrientation）与响应式组件都依赖它。
  if (typeof window.matchMedia !== 'function') {
    window.matchMedia = (query: string): MediaQueryList => {
      const list = {
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      };
      return list as unknown as MediaQueryList;
    };
  }

  // 存档测试需要一个可用的 localStorage（jsdom 自带，但个别环境被禁用）。
  if (typeof globalThis.localStorage === 'undefined') {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string): string | null => memory.get(key) ?? null,
      setItem: (key: string, value: string): void => void memory.set(key, String(value)),
      removeItem: (key: string): void => void memory.delete(key),
      clear: (): void => void memory.clear(),
      key: (index: number): string | null => Array.from(memory.keys())[index] ?? null,
      get length(): number {
        return memory.size;
      },
    };
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  }
}

export {};
