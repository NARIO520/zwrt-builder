import type { ClaimKind, MahjongAction } from '../../mahjong/types';
import { label } from '../../mahjong/tiles';

export interface ActionBarProps {
  /** `legalActions(state, 人类座位)` 的结果 —— 按钮组的唯一数据源。 */
  legal: readonly MahjongAction[];
  /** 已选中的手牌（出牌按钮的入参）。 */
  selectedTile: number | null;
  onDiscard: () => void;
  onGang: (tile: number) => void;
  onClaim: (kind: ClaimKind) => void;
}

/** 申报按钮文案（`pass` 用「过」而不是「不要」）。 */
const CLAIM_LABEL: Readonly<Record<ClaimKind, string>> = {
  hu: '胡',
  gangMing: '杠',
  peng: '碰',
  pass: '过',
};

/**
 * 操作按钮组：只渲染当前**确实合法**的动作，非法的一律不出现（比置灰更省点击）。
 *
 * @param props 合法动作与回调
 */
export function ActionBar(props: ActionBarProps): JSX.Element | null {
  const { legal, selectedTile, onDiscard, onGang, onClaim } = props;

  const canDiscard = legal.some((action) => action.type === 'DISCARD');
  const gangTiles: number[] = [];
  for (const action of legal) {
    if (action.type === 'GANG' && !gangTiles.includes(action.tile)) {
      gangTiles.push(action.tile);
    }
  }
  const claimKinds: ClaimKind[] = [];
  for (const action of legal) {
    if (action.type === 'CLAIM' && !claimKinds.includes(action.kind)) {
      claimKinds.push(action.kind);
    }
  }

  if (!canDiscard && gangTiles.length === 0 && claimKinds.length === 0) {
    return null;
  }

  // 胡在最左（最显眼、最常用），「过」在最右（避免误触）
  const order: readonly ClaimKind[] = ['hu', 'peng', 'gangMing', 'pass'];
  claimKinds.sort((a, b) => order.indexOf(a) - order.indexOf(b));

  return (
    <div className="mj-actions" role="toolbar" aria-label="操作">
      {claimKinds.map((kind) => (
        <button
          key={`claim-${kind}`}
          type="button"
          className={`mj-btn${kind === 'hu' ? ' mj-btn--gold' : ''}${kind === 'pass' ? ' mj-btn--ghost' : ''}`}
          onClick={() => onClaim(kind)}
        >
          {CLAIM_LABEL[kind]}
        </button>
      ))}

      {gangTiles.map((tile) => (
        <button
          key={`gang-${tile}`}
          type="button"
          className="mj-btn"
          onClick={() => onGang(tile)}
          title={`杠${label(tile)}`}
        >
          杠{gangTiles.length > 1 ? label(tile) : ''}
        </button>
      ))}

      {canDiscard ? (
        <button
          type="button"
          className="mj-btn mj-btn--primary"
          onClick={onDiscard}
          disabled={selectedTile === null}
        >
          出牌
        </button>
      ) : null}
    </div>
  );
}
