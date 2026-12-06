FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY web ./web
COPY server ./server
COPY tests ./tests
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000
COPY package.json ./
COPY server ./server
# The server uses the same account and sign-up rules as the page.
COPY web/src/account.ts web/src/authRules.ts web/src/journey.ts ./web/src/
COPY --from=build /app/dist ./dist
# The demo database lives here.
RUN mkdir data && chown node data
USER node
EXPOSE 3000
CMD ["node", "server/index.ts"]
