import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor 6 配置。
 * - 不锁屏幕方向（v1.1 V1 横竖自适应），方向完全交给 CSS/`useOrientation`。
 * - `androidScheme: 'https'` + bundle 内 assets：Capacitor 由 WebViewLocalServer 拦截，
 *   不开 socket，因此 AndroidManifest 可以删掉 INTERNET 权限（见 ARCHITECTURE §11.2）。
 */
const config: CapacitorConfig = {
  appId: 'com.shuma.cards',
  appName: '蜀麻牌局',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
