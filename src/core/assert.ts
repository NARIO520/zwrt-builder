/**
 * 引擎内部不变量断言。
 *
 * 语义分工（ARCHITECTURE §9.1-5）：
 * - **用户行为导致的非法** → reducer 返回 `{type:'rejected'}` 事件，不抛异常；
 * - **逻辑不可达 / 数据自相矛盾** → 用本文件的断言立刻炸掉（这是 bug，宁可崩也不要静默错账）。
 *
 * 本文件零 DOM。
 */

/** 逻辑不可达 / 状态自相矛盾时抛出的错误。 */
export class InvariantError extends Error {
  readonly code = 'INVARIANT_VIOLATION';

  constructor(message: string) {
    super(message);
    this.name = 'InvariantError';
  }
}

/**
 * 断言条件成立，否则抛出 `InvariantError`。
 *
 * @param condition 期望为 true 的条件
 * @param message 断言失败时的可读说明（中文，直接用于日志/单测断言）
 */
export function assertLegal(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new InvariantError(message);
  }
}

/**
 * 标记「理论上不可能走到这里」的分支。
 *
 * @param value 期望为 `never` 的值
 * @param message 额外说明
 */
export function unreachable(value: never, message = '不可达分支'): never {
  throw new InvariantError(`${message}：${describe(value)}`);
}

/** 断言数值在闭区间内（用于分数/张数等敏感量）。 */
export function assertRange(
  value: number,
  min: number,
  max: number,
  label: string,
): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new InvariantError(`${label} 越界：期望 [${min}, ${max}]，实际 ${value}`);
  }
}

/** 把未知值转成可读字符串（避免 `JSON.stringify(undefined)` 返回 undefined）。 */
function describe(value: unknown): string {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text;
  } catch {
    return String(value);
  }
}
