# Build stage
FROM apify/actor-node:22 AS builder
COPY package*.json ./
RUN npm ci --include=dev --audit=false
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Runtime stage
FROM apify/actor-node:22
COPY package*.json ./
RUN npm ci --omit=dev --omit=optional --audit=false && rm -rf ~/.npm
COPY --from=builder /usr/src/app/dist ./dist
COPY data ./data
COPY .actor ./.actor
CMD ["npm", "run", "start:prod", "--silent"]
