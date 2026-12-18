import path from 'node:path'

/** 后端运行配置。全部可用环境变量覆盖，便于本地 / 容器部署。 */
const serverDir = path.resolve(import.meta.dirname, '..')
const mailKey = process.env.RESEND_API_KEY?.trim()
const mailFrom = process.env.MAIL_FROM?.trim()
const mailEnabled = Boolean(mailKey && mailFrom)
const emailPolicy = process.env.EMAIL_VERIFICATION_REQUIRED?.trim().toLowerCase()
if (emailPolicy && emailPolicy !== 'true' && emailPolicy !== 'false') {
  throw new Error('EMAIL_VERIFICATION_REQUIRED 只能设为 true、false 或留空')
}

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  host: process.env.HOST ?? '0.0.0.0',
  port: Number(process.env.PORT ?? 8787),
  /** SQLite 文件位置 */
  dbFile: process.env.DB_FILE ?? path.join(serverDir, 'data', 'novelsite.db'),
  /** 上传文件目录 */
  uploadDir: process.env.UPLOAD_DIR ?? path.join(serverDir, 'data', 'uploads'),
  /** 允许的前端来源，逗号分隔；* 表示全部允许 */
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  /** 登录会话有效期（天） */
  sessionDays: Number(process.env.SESSION_DAYS ?? 30),
  trustProxy: process.env.TRUST_PROXY === 'true',
  mailKey,
  mailFrom,
  mailEnabled,
  emailRequired: emailPolicy ? emailPolicy === 'true' : mailEnabled,
  /** 对外站点地址（用于 canonical / sitemap / RSS） */
  siteUrl: (process.env.PUBLIC_SITE_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  /** 对外 API 地址（用于 OG 图 / RSS 等资源） */
  apiUrl: (process.env.PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/+$/, ''),
  /** 关闭 SEO 输出（默认开启） */
  seoEnabled: (process.env.SEO_ENABLED ?? 'true') !== 'false',
  /** 演示账号统一密码 */
  demoPassword: process.env.DEMO_PASSWORD ?? 'demo1234',
  /** 请求体上限（字节） */
  bodyLimit: Number(process.env.BODY_LIMIT ?? 8 * 1024 * 1024),
  /** 简单限流：窗口（毫秒）与窗口内请求上限 */
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? 240),
  sseMaxConnections: Math.max(1, Math.min(100_000, Math.floor(Number(process.env.SSE_MAX_CONNECTIONS) || 5000))),
  /** 是否在数据库为空时自动灌入演示数据 */
  autoSeed: process.env.NODE_ENV !== 'production' && (process.env.AUTO_SEED ?? 'true') === 'true',
}
