import { useEffect, useState } from 'react';

export type Orientation = 'portrait' | 'landscape';

/**
 * 屏幕方向检测（全工程唯一允许读 `window.matchMedia` 的地方）。
 *
 * 核心原则：一套 state、两套 CSS、DOM 不重建。
 * 只把 `data-orientation` 写到 `<html>` 上，CSS 变量按方向重定义，
 * 旋转时零 JS 重排、零 remount、零状态搬家。
 *
 * 返回值仅用于极少数 a11y 文案，**不进入任何 reducer**。
 */
export function useOrientation(): Orientation {
  const [orientation, setOrientation] = useState<Orientation>(() =>
    typeof window === 'undefined'
      ? 'portrait'
      : window.matchMedia('(orientation: landscape)').matches
        ? 'landscape'
        : 'portrait',
  );

  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape)');
    const apply = (): void => {
      const value: Orientation = mq.matches ? 'landscape' : 'portrait';
      document.documentElement.dataset.orientation = value;
      setOrientation(value);
    };
    apply();
    mq.addEventListener('change', apply);
    // 兜底：部分 WebView 不派发 mq change，只派发 resize。
    window.addEventListener('resize', apply);
    return () => {
      mq.removeEventListener('change', apply);
      window.removeEventListener('resize', apply);
    };
  }, []);

  return orientation;
}
