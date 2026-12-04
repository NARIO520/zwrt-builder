import { label, rankOf, suitOf, SUIT_TIAO, SUIT_WAN } from '../../mahjong/tiles';

/**
 * 牌面尺寸档（宽度为主，高度由 4:3 推出，全部由 `--w` 派生）。
 *
 * | 档 | 用途 |
 * |---|---|
 * | `hand` | 自己手牌（可点选上滑） |
 * | `small` | 副露 / 他家座位上的最近弃牌 |
 * | `river` | 中央牌河 |
 * | `mini` | 结算弹窗、按钮旁的小尺寸 |
 */
export type TileSize = 'hand' | 'small' | 'river' | 'mini';

export interface MahjongTileProps {
  /** 牌 id（0..26）。 */
  tile: number;
  size?: TileSize;
  /** 选中态（上滑 + 朱砂描边）。 */
  selected?: boolean;
  /** 金边光晕（可碰/可杠/可胡 / 最近一张弃牌）。 */
  highlight?: boolean;
  /** 灰化（已打完的缺门牌、不可用）。 */
  dim?: boolean;
  /** 显示牌背。 */
  faceDown?: boolean;
  /** 点击回调；不传则渲染成静态元素。 */
  onClick?: () => void;
  /** 无障碍标题，默认取牌面文字。 */
  title?: string;
}

/** 9 种点数的点位（0..100 坐标系，渲染时 y 轴按 1.3 拉长）。 */
const PIP_LAYOUT: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[50, 50]],
  2: [
    [50, 30],
    [50, 70],
  ],
  3: [
    [28, 26],
    [50, 50],
    [72, 74],
  ],
  4: [
    [30, 30],
    [70, 30],
    [30, 70],
    [70, 70],
  ],
  5: [
    [28, 26],
    [72, 26],
    [50, 50],
    [28, 74],
    [72, 74],
  ],
  6: [
    [30, 22],
    [70, 22],
    [30, 50],
    [70, 50],
    [30, 78],
    [70, 78],
  ],
  7: [
    [28, 20],
    [50, 20],
    [72, 20],
    [28, 50],
    [72, 50],
    [28, 80],
    [72, 80],
  ],
  8: [
    [30, 20],
    [70, 20],
    [30, 40],
    [70, 40],
    [30, 60],
    [70, 60],
    [30, 80],
    [70, 80],
  ],
  9: [
    [26, 22],
    [50, 22],
    [74, 22],
    [26, 50],
    [50, 50],
    [74, 50],
    [26, 78],
    [50, 78],
    [74, 78],
  ],
};

/**
 * 点数 → 圆点半径（viewBox 单位）。
 *
 * 上限由「邻点只能相切不能相咬」决定：3 列布局列距 24、4 行布局行距 26，
 * 所以 9 点必须收在 10，1 点可以放到 21。手牌尺寸（≈40px）下 10 单位 ≈ 4px，
 * 是这套牌面能保持可辨的下限 —— 再小就退化成小圆点，读不出点数。
 */
function pipRadius(count: number): number {
  if (count === 1) {
    return 21;
  }
  if (count === 2) {
    return 17;
  }
  if (count === 3) {
    return 16;
  }
  if (count === 4) {
    return 14;
  }
  if (count === 5) {
    return 13;
  }
  if (count === 6) {
    return 12;
  }
  if (count === 8) {
    return 11;
  }
  return 10;
}

/**
 * 筒子：黛青圆环 + 朱砂圆心（§15.5 的 5 色制，纯 SVG，无外部图片）。
 *
 * @param count 点数 1..9
 */
function TongFace({ count }: { count: number }): JSX.Element {
  const pips = PIP_LAYOUT[count] ?? PIP_LAYOUT[1];
  const r = pipRadius(count);
  return (
    <svg className="mj-face-svg" viewBox="0 0 100 133" aria-hidden="true" focusable="false">
      {pips.map(([cx, cy], index) => (
        <g key={`tong-${index}`}>
          <circle
            cx={cx}
            cy={cy * 1.3}
            r={r}
            fill="none"
            stroke="var(--c-suit-tong)"
            strokeWidth={Math.max(2.4, r * 0.36)}
          />
          <circle cx={cx} cy={cy * 1.3} r={Math.max(2.6, r * 0.4)} fill="var(--c-suit-tong-dot)" />
        </g>
      ))}
    </svg>
  );
}

/**
 * 条子：黛青竹身 + 朱砂竹节；一张时画一根整竹（更接近实体牌）。
 *
 * @param count 点数 1..9
 */
function TiaoFace({ count }: { count: number }): JSX.Element {
  const pips = PIP_LAYOUT[count] ?? PIP_LAYOUT[1];
  const tall = count === 1;
  // 竹身尺寸：一张时画整根竹；2–3 点最粗，点数越多越细（否则 9 点会连成一片）
  const width = tall ? 34 : count <= 3 ? 28 : count <= 6 ? 22 : 18;
  const height = tall ? 72 : count <= 3 ? 40 : count <= 6 ? 32 : 24;
  return (
    <svg className="mj-face-svg" viewBox="0 0 100 133" aria-hidden="true" focusable="false">
      {pips.map(([cx, cy], index) => (
        <g key={`tiao-${index}`}>
          <rect
            x={cx - width / 2}
            y={cy * 1.3 - height / 2}
            width={width}
            height={height}
            rx={width / 2}
            fill="var(--c-suit-tiao)"
          />
          <rect
            x={cx - width / 2}
            y={cy * 1.3 - 1.6}
            width={width}
            height={3.2}
            fill="var(--c-suit-tiao-node)"
          />
        </g>
      ))}
    </svg>
  );
}

/**
 * 一张麻将牌（纯 CSS/SVG 绘制，不引任何图片资源）。
 *
 * @param props 牌与交互
 */
export function MahjongTile(props: MahjongTileProps): JSX.Element {
  const {
    tile,
    size = 'hand',
    selected = false,
    highlight = false,
    dim = false,
    faceDown = false,
    onClick,
    title,
  } = props;

  const classes = ['mj-tile', `mj-tile--${size}`];
  if (selected) {
    classes.push('is-selected');
  }
  if (highlight) {
    classes.push('is-highlight');
  }
  if (dim) {
    classes.push('is-dim');
  }
  if (faceDown) {
    classes.push('is-back');
  }

  const text = title ?? label(tile);
  const suit = suitOf(tile);
  const rank = rankOf(tile);

  const content = faceDown ? (
    <span className="mj-tile-back-mark" aria-hidden="true" />
  ) : suit === SUIT_WAN ? (
    <span className="mj-face-wan" aria-hidden="true">
      <b className="mj-wan-num">{rank}</b>
      <i className="mj-wan-char">萬</i>
    </span>
  ) : suit === SUIT_TIAO ? (
    <TiaoFace count={rank} />
  ) : (
    <TongFace count={rank} />
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`${classes.join(' ')} mj-tile--button`}
        onClick={onClick}
        aria-label={text}
        aria-pressed={selected}
        title={text}
      >
        {content}
      </button>
    );
  }

  return (
    <span className={classes.join(' ')} role="img" aria-label={text} title={text}>
      {content}
    </span>
  );
}
