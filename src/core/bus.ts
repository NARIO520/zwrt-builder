/**
 * 极简事件总线。
 *
 * 用途：UI 侧消费引擎事件做「震动 / 飘字 / 音效 / 存档写回」这类副作用，
 * 避免把回调一层层透传到组件树底部。
 *
 * 设计取舍：同步派发、无优先级、单个监听器抛错不影响其他监听器（错误被收集后重抛）。
 * 本文件零 DOM。
 */

export type BusListener<T> = (event: T) => void;

export interface EventBus<T> {
  /** 订阅，返回取消订阅函数。 */
  on(listener: BusListener<T>): () => void;
  /** 只触发一次。 */
  once(listener: BusListener<T>): () => void;
  /** 同步派发。 */
  emit(event: T): void;
  /** 当前监听器数量（调试/单测用）。 */
  size(): number;
  /** 清空所有监听器（组件卸载 / 换局时用）。 */
  clear(): void;
}

/**
 * 创建一条事件总线。
 *
 * @param name 可选名字，仅用于报错信息
 */
export function createEventBus<T>(name = 'bus'): EventBus<T> {
  const listeners = new Set<BusListener<T>>();

  const on = (listener: BusListener<T>): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const once = (listener: BusListener<T>): (() => void) => {
    const wrapped: BusListener<T> = (event) => {
      listeners.delete(wrapped);
      listener(event);
    };
    return on(wrapped);
  };

  const emit = (event: T): void => {
    // 先快照再遍历：监听器内部退订不应影响本轮派发。
    const snapshot = Array.from(listeners);
    const errors: unknown[] = [];
    for (const listener of snapshot) {
      try {
        listener(event);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      const first = errors[0];
      throw first instanceof Error
        ? first
        : new Error(`[${name}] 监听器抛出了非 Error 值`);
    }
  };

  return {
    on,
    once,
    emit,
    size: () => listeners.size,
    clear: () => listeners.clear(),
  };
}

/** 应用级共享总线：UI 副作用统一走这里（引擎不 import 它）。 */
export const appBus = createEventBus<unknown>('appBus');
