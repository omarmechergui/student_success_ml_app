FROM node:24-alpine

WORKDIR /app
RUN npm install -g pnpm@12.6.0

COPY services/gateway/package.json services/gateway/pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

COPY services/gateway/src ./src

ENV NODE_ENV=production \
    GATEWAY_HOST=0.0.0.0 \
    GATEWAY_PORT=8080

USER node
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
