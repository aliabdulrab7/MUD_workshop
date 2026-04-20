FROM node:20-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

FROM base AS deps
COPY server/package.json ./server/
COPY database ./database
WORKDIR /app/server
RUN npm install --omit=dev

FROM deps AS build
RUN npx prisma generate --schema=../database/prisma/schema.prisma

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/server/node_modules ./server/node_modules
COPY --from=build /app/database ./database
COPY server/package.json ./server/
COPY server/src ./server/src
WORKDIR /app/server
RUN mkdir -p uploads
EXPOSE 4000
CMD ["sh","-c","npx prisma migrate deploy --schema=../database/prisma/schema.prisma && node src/index.js"]
