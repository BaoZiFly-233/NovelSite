/**
 * 等级（仅作展示）
 * ─ 站点人人平等：等级不带来任何权限、额度或功能差异
 * ─ 没有任务、签到、经验明细；这里只把后端给的累计经验换算成 LV 数字
 */

/** 达到各等级所需的累计经验（与后端保持一致） */
const NEED = [0, 50, 200, 1500, 4500, 10800, 28800]

export const MAX_LEVEL = NEED.length - 1

/** 累计经验 → 等级数字 0–6 */
export function levelOf(exp: number | undefined | null): number {
  const e = Number(exp) || 0
  let level = 0
  for (let i = 0; i < NEED.length; i++) if (e >= NEED[i]!) level = i
  return level
}
