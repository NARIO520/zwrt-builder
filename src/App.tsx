import { AppRouter } from './ui/AppRouter';

/**
 * 应用根：只负责挂载路由，不持有任何游戏状态。
 *
 * 各屏幕（主菜单 / 麻将桌 / 后续斗地主桌）由 `ui/AppRouter.tsx` 管理；
 * 存档读写统一走 `ui/hooks/useSave.ts`，localStorage 只在 `storage/saveStore.ts` 出现。
 */
export function App(): JSX.Element {
  return <AppRouter />;
}

export default App;
