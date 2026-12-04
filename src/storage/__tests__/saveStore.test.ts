import { describe, expect, it } from 'vitest';

import { DOUDIZHU_DEFAULT, MAHJONG_DEFAULT, normalizeBaseScore } from '../../game/config';
import { DEFAULT_SAVE, normalizeSave, SAVE_VERSION } from '../schema';
import type { SaveData } from '../schema';
import {
  applyDoudizhu,
  applyMahjong,
  clearStats,
  load,
  SAVE_KEY,
  save,
  updateSettings,
} from '../saveStore';
import type { StorageLike } from '../saveStore';

/**
 * T01.4 验收：存档层在空 / 脏 / 缺字段 / 非法枚举四种输入下都不抛异常。
 * 对应用例组 G10 的 c4–c8、c9–c11。
 */
function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump(): Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

describe('storage/schema', () => {
  it('DEFAULT_SAVE 结构完整', () => {
    expect(DEFAULT_SAVE.version).toBe(SAVE_VERSION);
    expect(DEFAULT_SAVE.coins).toBe(0);
    expect(DEFAULT_SAVE.mahjong).toEqual({ rounds: 0, wins: 0, maxFan: 0 });
    expect(DEFAULT_SAVE.doudizhu).toEqual({ rounds: 0, wins: 0, maxMultiplier: 0 });
    expect(DEFAULT_SAVE.settings.speed).toBe('normal');
    expect(DEFAULT_SAVE.settings.mahjong).toEqual({ ...MAHJONG_DEFAULT });
    expect(DEFAULT_SAVE.settings.doudizhu).toEqual({ ...DOUDIZHU_DEFAULT });
  });

  it('normalizeSave 对非对象输入返回默认值', () => {
    expect(normalizeSave('garbage')).toEqual(DEFAULT_SAVE);
    expect(normalizeSave(null)).toEqual(DEFAULT_SAVE);
    expect(normalizeSave([])).toEqual(DEFAULT_SAVE);
    expect(normalizeSave(42)).toEqual(DEFAULT_SAVE);
  });

  it('normalizeSave 对空对象补齐全部字段', () => {
    expect(normalizeSave({})).toEqual(DEFAULT_SAVE);
  });

  it('normalizeSave 对部分字段只回退缺失项', () => {
    const merged = normalizeSave({ coins: 120, mahjong: { rounds: 3, wins: 2 } });
    expect(merged.coins).toBe(120);
    expect(merged.mahjong.rounds).toBe(3);
    expect(merged.mahjong.wins).toBe(2);
    expect(merged.mahjong.maxFan).toBe(0);
    expect(merged.doudizhu).toEqual(DEFAULT_SAVE.doudizhu);
  });

  it('normalizeSave 对非法枚举与类型回退默认值（speed:xx / baseScore:3）', () => {
    const dirty = normalizeSave({
      coins: 'many',
      settings: { speed: 'xx', aiLevel: 'nightmare', sound: 'yes', mahjong: { baseScore: 3 } },
    });
    expect(dirty.coins).toBe(0);
    expect(dirty.settings.speed).toBe('normal');
    expect(dirty.settings.aiLevel).toBe('normal');
    expect(dirty.settings.sound).toBe(true);
    expect(dirty.settings.mahjong.baseScore).toBe(1);
  });

  it('normalizeBaseScore 只接受 1/2/5', () => {
    expect(normalizeBaseScore(1)).toBe(1);
    expect(normalizeBaseScore(2)).toBe(2);
    expect(normalizeBaseScore(5)).toBe(5);
    expect(normalizeBaseScore(3)).toBe(1);
    expect(normalizeBaseScore('5')).toBe(1);
  });

  it('默认配置与文档 §15.6 一致', () => {
    expect(MAHJONG_DEFAULT).toMatchObject({
      baseScore: 1,
      enableKongScore: true,
      enableDrawPenalty: true,
      enableSurviveBonus: true,
      enableAddedKongPay: true,
      claimTimeoutMs: 3000,
    });
    expect(DOUDIZHU_DEFAULT).toMatchObject({
      baseScore: 1,
      enableDoubling: true,
      enableSpring: true,
      enableHint: true,
      maxRedeal: 3,
      // v1.2 D-11：斗地主倍数封顶默认 64（配对数乘），不再默认 null
      capMultiplier: 64,
    });
  });
});

describe('storage/saveStore', () => {
  it('localStorage 为空时 load 返回默认存档', () => {
    const store = createMemoryStorage();
    expect(load(store)).toEqual(DEFAULT_SAVE);
  });

  it('存 "garbage" / "{}" 时不抛异常且返回完整存档', () => {
    expect(() => load(createMemoryStorage({ [SAVE_KEY]: 'garbage' }))).not.toThrow();
    expect(load(createMemoryStorage({ [SAVE_KEY]: 'garbage' }))).toEqual(DEFAULT_SAVE);
    expect(load(createMemoryStorage({ [SAVE_KEY]: '{}' }))).toEqual(DEFAULT_SAVE);
    expect(load(createMemoryStorage({ [SAVE_KEY]: '"[]"' }))).toEqual(DEFAULT_SAVE);
  });

  it('store 不可用（null）时 load/save 都不抛', () => {
    expect(load(null)).toEqual(DEFAULT_SAVE);
    expect(save(DEFAULT_SAVE, null)).toBe(false);
  });

  it('save 后 key 内字段齐全，且可被 load 读回', () => {
    const store = createMemoryStorage();
    const data: SaveData = {
      ...DEFAULT_SAVE,
      coins: 42,
      mahjong: { rounds: 8, wins: 3, maxFan: 9 },
    };
    expect(save(data, store)).toBe(true);

    const parsed = JSON.parse(store.dump()[SAVE_KEY]) as SaveData;
    expect(Object.keys(parsed).sort()).toEqual([
      'coins',
      'doudizhu',
      'mahjong',
      'settings',
      'version',
    ]);
    expect(Object.keys(parsed.settings).sort()).toEqual([
      'aiLevel',
      'doudizhu',
      'mahjong',
      'sound',
      'speed',
      'vibrate',
    ]);
    expect(load(store).coins).toBe(42);
    expect(load(store).mahjong.maxFan).toBe(9);
  });

  it('applyMahjong 累加金币并统计局数/胜场/最高番', () => {
    const store = createMemoryStorage();
    applyMahjong({ won: true, fan: 4, delta: 8 }, store);
    applyMahjong({ won: false, fan: 2, delta: -3 }, store);
    const data = load(store);
    expect(data.coins).toBe(5);
    expect(data.mahjong).toEqual({ rounds: 2, wins: 1, maxFan: 4 });
  });

  it('applyDoudizhu 累加金币并统计最高倍数', () => {
    const store = createMemoryStorage();
    applyDoudizhu({ won: true, multiplier: 24, delta: 48 }, store);
    applyDoudizhu({ won: false, multiplier: 12, delta: -6 }, store);
    const data = load(store);
    expect(data.coins).toBe(42);
    expect(data.doudizhu).toEqual({ rounds: 2, wins: 1, maxMultiplier: 24 });
  });

  it('clearStats 清零金币与统计但保留 settings', () => {
    const store = createMemoryStorage();
    save(
      {
        ...DEFAULT_SAVE,
        coins: 100,
        mahjong: { rounds: 8, wins: 5, maxFan: 7 },
        doudizhu: { rounds: 4, wins: 2, maxMultiplier: 32 },
        settings: { ...DEFAULT_SAVE.settings, speed: 'fast', sound: false },
      },
      store,
    );

    const cleared = clearStats(store);
    expect(cleared.coins).toBe(0);
    expect(cleared.mahjong).toEqual({ rounds: 0, wins: 0, maxFan: 0 });
    expect(cleared.doudizhu).toEqual({ rounds: 0, wins: 0, maxMultiplier: 0 });
    expect(cleared.settings.speed).toBe('fast');
    expect(cleared.settings.sound).toBe(false);
    expect(load(store).settings.speed).toBe('fast');
  });

  it('updateSettings 只改设置不影响金币', () => {
    const store = createMemoryStorage();
    save({ ...DEFAULT_SAVE, coins: 9 }, store);
    const next = updateSettings({ speed: 'slow', vibrate: false }, store);
    expect(next.coins).toBe(9);
    expect(next.settings.speed).toBe('slow');
    expect(next.settings.vibrate).toBe(false);
  });

  it('save 对 NaN delta 兜底为 0（金币不会被写成 NaN）', () => {
    const store = createMemoryStorage();
    const next = applyMahjong({ won: false, fan: Number.NaN, delta: Number.NaN }, store);
    expect(next.coins).toBe(0);
    expect(next.mahjong.maxFan).toBe(0);
    expect(Number.isNaN(load(store).coins)).toBe(false);
  });
});
