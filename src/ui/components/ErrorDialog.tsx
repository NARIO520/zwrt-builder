import type { GameError } from '../hooks/useMahjongGame';

export interface ErrorDialogProps {
  error: GameError | null;
  onExit: () => void;
}

/**
 * 护栏兜底弹窗：引擎抛 `InvariantError` 时唯一出口。
 *
 * 展示的 `context` 与 `console.error` 里的那份是同一串（phase / stepCount / seed / 最后一条
 * action），玩家截图就能复现，不用再问「你当时点了什么」。
 *
 * @param props 错误信息与退出回调
 */
export function ErrorDialog(props: ErrorDialogProps): JSX.Element | null {
  const { error, onExit } = props;
  if (!error) {
    return null;
  }
  return (
    <div className="mj-modal" role="alertdialog" aria-modal="true" aria-label="对局异常">
      <div className="mj-modal-card">
        <header className="mj-modal-head">
          <h2 className="mj-modal-title">对局异常</h2>
          <p className="mj-modal-sub">引擎自检未通过，本局已中止（不会白屏，也不会静默流局）。</p>
        </header>
        <p className="mj-error-message">{error.message}</p>
        <pre className="mj-error-context">{error.context}</pre>
        <p className="mj-error-tip">上下文已打印到控制台（console.error），反馈时请一并附上。</p>
        <div className="mj-modal-actions">
          <button type="button" className="mj-btn mj-btn--primary" onClick={onExit}>
            返回主菜单
          </button>
        </div>
      </div>
    </div>
  );
}
