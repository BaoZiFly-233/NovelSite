/**
 * 兼容旧的 `pnpm preview` / 双击启动入口：
 * 统一委托给 core 的 hf CLI，不再维护第二套启停逻辑。
 */
import { runCli } from './hf-cli.mjs'

const extra = process.argv.slice(2)
const code = await runCli(['up', '--human', ...extra.filter(arg => arg !== '--human')])
process.exitCode = code
