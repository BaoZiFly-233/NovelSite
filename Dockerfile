# 后端运行镜像：Node 24 原生 TypeScript + node:sqlite + sharp 图片处理
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    DB_FILE=/app/server/data/novelsite.db \
    UPLOAD_DIR=/app/server/data/uploads \
    AUTO_SEED=true \
    CORS_ORIGINS=http://localhost:5173 \
    PUBLIC_SITE_URL=http://localhost:5173 \
    PUBLIC_API_URL=http://localhost:8787 \
    SEO_ENABLED=true

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-cjk && rm -rf /var/lib/apt/lists/*

# package.json 提供 "type": "module"
COPY package.json ./
COPY pnpm-lock.yaml ./
RUN corepack enable && pnpm install --prod --frozen-lockfile --ignore-scripts
COPY server ./server
# 种子数据会读取前端 src/data / src/config（不运行前端，仅复用演示内容）
COPY src ./src
COPY shared ./shared

RUN mkdir -p /app/server/data/uploads && chown -R node:node /app/server/data

USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --retries=5 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "--import", "./server/seed-loader.mjs", "./server/src/index.ts"]
