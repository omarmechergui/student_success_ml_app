FROM node:24-alpine

WORKDIR /app
RUN npm install -g pnpm@12.6.0

COPY services/auth/package.json services/auth/pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

COPY services/auth/src ./src
COPY services/auth/scripts ./scripts

ENV NODE_ENV=production \
    AUTH_HOST=0.0.0.0 \
    AUTH_PORT=4001

USER node
EXPOSE 4001

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4001/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
