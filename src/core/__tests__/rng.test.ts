import { describe, expect, it } from 'vitest';

import {
  advanceSeat,
  AI_LEVELS,
  allSeats,
  isAiLevel,
  isSpeed,
  seatDistance,
  SEAT_COUNT,
  SPEED_DELAY,
  SPEEDS,
} from '../types';
import { nextInt, nextRandom, normalizeSeed, shuffle, shuffleWithState, weightedIndex } from '../rng';
import { assertLegal, assertRange, InvariantError, unreachable } from '../assert';
import { createEventBus } from '../bus';

/**
 * T01.3 验收：种子随机 / 断言 / 总线 / 基础类型。
 * 对应用例组 G10 的 c1–c3（rng 确定性）。
 */
describe('core/types', () => {
  it('SPEED_DELAY 三档为 1200/700/350', () => {
    expect(SPEED_DELAY.slow).toBe(1200);
    expect(SPEED_DELAY.normal).toBe(700);
    expect(SPEED_DELAY.fast).toBe(350);
  });

  it('座位常量与逆时针距离正确', () => {
    expect(SEAT_COUNT.mahjong).toBe(4);
    expect(SEAT_COUNT.doudizhu).toBe(3);
    expect(advanceSeat(3, 4)).toBe(0);
    expect(advanceSeat(0, 3, -1)).toBe(2);
    expect(seatDistance(1, 0, 4)).toBe(3);
    expect(seatDistance(2, 0, 4)).toBe(2);
    expect(allSeats(3)).toEqual([0, 1, 2]);
  });

  it('枚举守卫只接受合法值', () => {
    expect(isSpeed('fast')).toBe(true);
    expect(isSpeed('xx')).toBe(false);
    expect(isSpeed(1)).toBe(false);
    expect(isAiLevel('hard')).toBe(true);
    expect(isAiLevel('nightmare')).toBe(false);
    expect(SPEEDS).toHaveLength(3);
    expect(AI_LEVELS).toHaveLength(3);
  });
});

describe('core/rng', () => {
  it('同一 state 两次洗牌结果逐项相等', () => {
    const input = Array.from({ length: 108 }, (_, i) => i);
    expect(shuffle(input, 12345)).toEqual(shuffle(input, 12345));
  });

  it('不同 state 洗牌结果不同', () => {
    const input = Array.from({ length: 108 }, (_, i) => i);
    expect(shuffle(input, 1)).not.toEqual(shuffle(input, 2));
  });

  it('洗牌不修改入参数组', () => {
    const input = [1, 2, 3, 4, 5, 6];
    const snapshot = input.slice();
    shuffle(input, 999);
    expect(input).toEqual(snapshot);
  });

  it('洗牌保持元素集合不变（不重不漏）', () => {
    const input = Array.from({ length: 54 }, (_, i) => i);
    const out = shuffle(input, 7);
    expect(out).toHaveLength(input.length);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it('nextRandom 推进种子且值落在 [0,1)', () => {
    const first = nextRandom(42);
    expect(first.state).not.toBe(42);
    expect(first.value).toBeGreaterThanOrEqual(0);
    expect(first.value).toBeLessThan(1);
    expect(shuffleWithState([1, 2, 3], 42).state).toBe(
      shuffleWithState([1, 2, 3], 42).state,
    );
  });

  it('nextInt 落在 [0, maxExclusive)', () => {
    let state = 2026;
    for (let i = 0; i < 200; i += 1) {
      const step = nextInt(state, 27);
      state = step.state;
      expect(step.value).toBeGreaterThanOrEqual(0);
      expect(step.value).toBeLessThan(27);
      expect(Number.isInteger(step.value)).toBe(true);
    }
  });

  it('normalizeSeed 归一化非法输入', () => {
    expect(normalizeSeed(Number.NaN)).toBe(1);
    expect(normalizeSeed(-7)).toBe(7);
    expect(normalizeSeed(3.9)).toBe(3);
  });

  it('weightedIndex 全 0 权重退化为下标 0', () => {
    expect(weightedIndex(5, [0, 0, 0]).value).toBe(0);
    expect(weightedIndex(5, []).value).toBe(0);
  });
});

describe('core/assert', () => {
  it('assertLegal 在条件为 false 时抛 InvariantError', () => {
    expect(() => assertLegal(false, '不该发生')).toThrow(InvariantError);
    expect(() => assertLegal(true, '不该发生')).not.toThrow();
  });

  it('unreachable 与 assertRange 覆盖边界', () => {
    expect(() => unreachable('x' as never)).toThrow(InvariantError);
    expect(() => assertRange(5, 0, 4, '番数')).toThrow(InvariantError);
    expect(() => assertRange(2, 0, 4, '番数')).not.toThrow();
  });
});

describe('core/bus', () => {
  it('on/emit/once/clear 行为正确', () => {
    const bus = createEventBus<number>();
    const seen: number[] = [];
    const off = bus.on((n) => seen.push(n));
    bus.once(() => seen.push(99));

    bus.emit(1);
    bus.emit(2);
    expect(seen).toEqual([1, 99, 2]);
    expect(bus.size()).toBe(1);

    off();
    bus.emit(3);
    expect(seen).toEqual([1, 99, 2]);
    expect(bus.size()).toBe(0);

    bus.on(() => seen.push(4));
    bus.clear();
    bus.emit(5);
    expect(seen).toEqual([1, 99, 2]);
  });
});
