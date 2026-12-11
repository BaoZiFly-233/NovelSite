/**
 * 前端 src/data 使用 `@/` 别名。后端只在灌入种子数据时读取这些模块，
 * 运行时由 server/seed-loader.mjs 解析；类型检查时用环境声明兜底，
 * 避免把整个前端工程拖进后端的 Node 类型环境。
 */
declare module '@/*'
