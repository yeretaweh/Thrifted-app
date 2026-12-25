# Build context is the backend/ folder:
#   docker build -f services/sellers/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY services/sellers/package.json services/sellers/
COPY services/catalog/package.json services/catalog/
COPY services/orders/package.json services/orders/
RUN npm ci
COPY packages/contracts packages/contracts
COPY services/sellers services/sellers
RUN npm run build --workspace @thrifted/contracts \
 && npm run build --workspace @thrifted/sellers-service \
 && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/services/sellers/package.json ./services/sellers/package.json
COPY --from=build /app/services/sellers/dist ./services/sellers/dist
USER node
EXPOSE 3001
CMD ["node", "services/sellers/dist/main.js"]
