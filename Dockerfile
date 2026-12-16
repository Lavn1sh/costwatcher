FROM node:24-alpine AS build

WORKDIR /app

# Copy root config
COPY package.json package-lock.json ./

# Copy workspace package.jsons
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/

# Install dependencies (workspaces will automatically link)
RUN npm ci

# Copy full source
COPY . .

# Build web frontend
RUN npm run build --workspace=web

# Build backend server (includes compiled migrations in dist/db/migrations)
RUN npm run build --workspace=@costwatcher/server

# Remove devDependencies
RUN npm prune --production

FROM node:24-alpine AS production

WORKDIR /app

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/server/dist ./packages/server/dist
COPY --from=build /app/packages/server/package.json ./packages/server/
COPY --from=build /app/packages/web/dist ./packages/web/dist
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "packages/server/dist/index.js"]
