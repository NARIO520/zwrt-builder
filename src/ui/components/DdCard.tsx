import { isJoker, suitOf, valueLabel, valueOf } from '../../doudizhu/cards';

export interface DdCardProps {
  /** 牌 id（0..53）。 */
  card: number;
  /** 选中态（朱砂描边 + 上滑）。 */
  selected?: boolean;
  /** 灰化（不可选）。 */
  dim?: boolean;
  /** 显示牌背。 */
  faceDown?: boolean;
  /** 点击回调；不传则渲染成静态元素。 */
  onClick?: () => void;
  /** 扇形偏移索引（用于斗地手持牌扇形展开）。 */
  index?: number;
}

const SUIT_SYMBOL = ['♠', '♥', '♣', '♦'] as const;

/**
 * 斗地主扑克牌的纯 CSS/SVG 绘制。
 *
 * 牌 id → 点数/花色 → 渲染：
 * - 0..51：4 花色 × 13 点数（3..A, 2）
 * - 52/53：小王/大王
 *
 * 红心/方块用朱砂色，黑桃/梅花用墨黑色。
 */
export function DdCard(props: DdCardProps): JSX.Element {
  const { card, selected = false, dim = false, faceDown = false, onClick, index } = props;

  const classes = ['dd-card'];
  if (selected) classes.push('is-selected');
  if (dim) classes.push('is-dim');
  if (faceDown) classes.push('is-back');
  if (index !== undefined) classes.push('has-index');

  const style = index !== undefined ? ({ '--i': index } as React.CSSProperties) : undefined;

  if (faceDown) {
    return (
      <span
        className={classes.join(' ')}
        role="img"
        aria-label="牌背"
        style={style}
        onClick={onClick}
      >
        <span className="dd-card-back-mark" aria-hidden="true" />
      </span>
    );
  }

  const value = valueOf(card);
  const suit = suitOf(card);
  const isRed = suit === 1 || suit === 3; // ♥ ♦
  const label = valueLabel(value);

  if (isJoker(card)) {
    const isBig = value === 17;
    return (
      <span
        className={classes.join(' ')}
        role="img"
        aria-label={isBig ? '大王' : '小王'}
        style={style}
        onClick={onClick}
      >
        <span className={`dd-joker dd-joker--${isBig ? 'big' : 'small'}`} aria-hidden="true">
          {isBig ? 'JOKER' : 'joker'}
        </span>
        <span className="dd-card-rank dd-card-rank--joker">{isBig ? '大王' : '小王'}</span>
      </span>
    );
  }

  return (
    <span
      className={classes.join(' ')}
      role="img"
      aria-label={`${label}${SUIT_SYMBOL[suit] ?? ''}`}
      style={style}
      onClick={onClick}
    >
      <span className="dd-card-corner dd-card-corner--tl">
        <b className="dd-card-rank">{label}</b>
        <b className="dd-card-suit" data-red={isRed ? 'true' : undefined}>
          {SUIT_SYMBOL[suit] ?? ''}
        </b>
      </span>
      <span className="dd-card-center" data-red={isRed ? 'true' : undefined}>
        {SUIT_SYMBOL[suit] ?? ''}
      </span>
      <span className="dd-card-corner dd-card-corner--br">
        <b className="dd-card-rank">{label}</b>
        <b className="dd-card-suit" data-red={isRed ? 'true' : undefined}>
          {SUIT_SYMBOL[suit] ?? ''}
        </b>
      </span>
    </span>
  );
}
