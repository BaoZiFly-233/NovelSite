/** 种子数据只用到 src/lib/utils 里的纯函数；`cn` 依赖在前端运行时才需要。 */
export function cn(...values: unknown[]): string {
  return values.filter(Boolean).join(' ')
}
