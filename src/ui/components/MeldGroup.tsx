import type { Meld } from '../../mahjong/types';
import { MahjongTile } from './MahjongTile';

/** 副露种类中文（碰 / 直杠 / 暗杠 / 补杠）。 */
const MELD_LABEL: Readonly<Record<Meld['kind'], string>> = {
  peng: '碰',
  gangMing: '直杠',
  gangAn: '暗杠',
  gangBu: '补杠',
};

export interface MeldGroupProps {
  melds: readonly Meld[];
  size?: 'small' | 'mini';
  /** 横向排布（自己）/ 纵向排布（左右两家）。 */
  layout?: 'row' | 'column';
}

/**
 * 一组副露：碰 = 3 张，杠 = 4 张；牌面全部亮出（单机无需藏牌）。
 *
 * @param props 副露列表与尺寸
 */
export function MeldGroup(props: MeldGroupProps): JSX.Element | null {
  const { melds, size = 'mini', layout = 'row' } = props;
  if (melds.length === 0) {
    return null;
  }
  return (
    <div className={`mj-melds mj-melds--${layout}`} aria-label="副露">
      {melds.map((meld, index) => {
        const count = meld.kind === 'peng' ? 3 : 4;
        return (
          <div className="mj-meld" key={`meld-${meld.tile}-${index}`}>
            <span className="mj-meld-caption">{MELD_LABEL[meld.kind]}</span>
            <span className="mj-meld-tiles">
              {Array.from({ length: count }, (_, tileIndex) => (
                <MahjongTile key={`${meld.tile}-${tileIndex}`} tile={meld.tile} size={size} />
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}
