import { useOrientation } from './ui/hooks/useOrientation';
import { AppRouter } from './ui/AppRouter';

/**
 * 应用根：挂载方向检测 + 路由，不持有任何游戏状态。
 *
 * `useOrientation` 只在 `<html>` 上写 `data-orientation` 属性，
 * CSS 据此切换布局 —— 零 remount、零状态搬家。
 */
export function App(): JSX.Element {
  useOrientation();
  return <AppRouter />;
}

export default App;
