// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAHJONG_DEFAULT } from '../../game/config';
import { createMahjongState } from '../../mahjong/types';
import type { MahjongState } from '../../mahjong/types';
import { createDefaultSave } from '../../storage/schema';
import { ErrorDialog } from '../components/ErrorDialog';
import { SettleDialog } from '../components/SettleDialog';
import { MahjongScreen } from '../screens/MahjongScreen';
import { MainMenu } from '../screens/MainMenu';

/**
 * T05.1 界面用例：主菜单入口、定缺 → 出牌、结算弹窗、异常弹窗。
 *
 * 只断言「玩家能看到/能点到什么」，不复制引擎的算番与结算逻辑。
 */
afterEach(() => {
  vi.useRealTimers();
});

/** 造一个「第 2 局已结算」的状态。 */
function settledState(): MahjongState {
  const base = createMahjongState({ ...MAHJONG_DEFAULT });
  return {
    ...base,
    phase: 'RoundOver',
    matchRound: 2,
    roundDelta: [12, -6, -6, 0],
    matchScores: [
      [10, -5, -5, 0],
      [12, -6, -6, 0],
    ],
    winOrder: [0],
    huFlags: [true, false, false, false],
  };
}

describe('T05.1 · 主菜单', () => {
  it('展示金币与两个玩法入口，斗地主可点', () => {
    const save = createDefaultSave();
    render(
      <MainMenu
        save={save}
        onStartMahjong={vi.fn()}
        onStartDoudizhu={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(screen.getByText('蜀麻牌局')).toBeInTheDocument();
    // 金币数值用类名锁定：战绩区也有 '0' 文本，getByText 会撞多元素。
    expect(screen.getByText(String(save.coins), { selector: '.mm-coins-value' })).toBeInTheDocument();

    const mahjong = screen.getByRole('button', { name: /血战麻将/ });
    expect(mahjong).toBeEnabled();

    const doudizhu = screen.getByRole('button', { name: /斗地主/ });
    expect(doudizhu).toBeEnabled();
  });

  it('点「血战麻将」触发进入回调', () => {
    const onStart = vi.fn();
    render(
      <MainMenu
        save={createDefaultSave()}
        onStartMahjong={onStart}
        onStartDoudizhu={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /血战麻将/ }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('点「斗地主」触发进入回调', () => {
    const onStart = vi.fn();
    render(
      <MainMenu
        save={createDefaultSave()}
        onStartMahjong={vi.fn()}
        onStartDoudizhu={onStart}
        onOpenSettings={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /斗地主/ }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});

describe('T05.1 · 麻将桌', () => {
  it('开局先出定缺面板，选定一门后消失并进入出牌', () => {
    vi.useFakeTimers();
    render(
      <MahjongScreen
        config={{ ...MAHJONG_DEFAULT }}
        speed="fast"
        onRoundEnd={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByRole('dialog', { name: '定缺' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^万/ }));

    // 推进 AI 的定缺与首轮出牌（fast = 350ms，四次动作留足余量）
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.queryByRole('dialog', { name: '定缺' })).toBeNull();
    // 手牌区一定存在（14 张里至少能渲染出牌面）
    expect(screen.getByLabelText('我的手牌')).toBeInTheDocument();
  });
});

describe('T05.1 · 结算与异常弹窗', () => {
  it('结算弹窗展示每家分数、番型明细与累计总分', () => {
    const state = settledState();
    const onNext = vi.fn();
    render(
      <SettleDialog
        open
        state={state}
        roundHu={[
          { seat: 0, from: 1, tile: 0, names: ['自摸', '平胡'], totalFan: 2, score: 2 },
        ]}
        matchOver={false}
        onNextRound={onNext}
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByText('第 2 局结算')).toBeInTheDocument();
    expect(screen.getByText('+12')).toBeInTheDocument();
    // 座位 1、2 各显示一次 -6，用 AllBy 断言条数。
    expect(screen.getAllByText('-6', { selector: '.mj-settle-delta' })).toHaveLength(2);
    expect(screen.getByText(/自摸、平胡/)).toBeInTheDocument();
    expect(screen.getByText(/胡牌顺序：我/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一局' }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('整场结束时只给「返回主菜单」，不再给「下一局」', () => {
    const onExit = vi.fn();
    render(
      <SettleDialog
        open
        state={{ ...settledState(), phase: 'MatchSettled', matchRound: 8 }}
        roundHu={[]}
        matchOver
        onNextRound={vi.fn()}
        onExit={onExit}
      />,
    );
    expect(screen.getByText('本场结束')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一局' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '返回主菜单' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('异常弹窗把复现上下文原样展示（phase / stepCount / seed / action）', () => {
    const context = 'phase=Discard stepCount=42 rev=43 seed=123 round=3 lastAction={"type":"DISCARD"}';
    render(<ErrorDialog error={{ message: '单局步数超过护栏 2000', context }} onExit={vi.fn()} />);
    expect(screen.getByText('对局异常')).toBeInTheDocument();
    expect(screen.getByText('单局步数超过护栏 2000')).toBeInTheDocument();
    expect(screen.getByText(context)).toBeInTheDocument();
  });
});
