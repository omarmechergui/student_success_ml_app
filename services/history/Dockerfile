FROM node:24-alpine

WORKDIR /app
RUN npm install -g pnpm@12.6.0

COPY services/history/package.json services/history/pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

COPY services/history/src ./src
COPY services/history/scripts ./scripts

ENV NODE_ENV=production \
    HISTORY_HOST=0.0.0.0 \
    HISTORY_PORT=4002

USER node
EXPOSE 4002

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4002/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
