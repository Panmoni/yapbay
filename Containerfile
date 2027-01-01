# Build stage
FROM node:22-alpine AS builder

# Install git for version generation
RUN apk add --no-cache git

# Set working directory
WORKDIR /app

# Copy the manifest, lockfile and pnpm settings
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Retry slow registry downloads instead of failing the build
ENV npm_config_fetch_timeout=600000 \
    npm_config_fetch_retries=10 \
    npm_config_fetch_retry_mintimeout=20000 \
    npm_config_fetch_retry_maxtimeout=120000

# Corepack installs the pnpm version that package.json pins
RUN corepack enable

# Install dependencies. The cache mount keeps the pnpm store across container
# builds, so each package is downloaded once per machine.
RUN --mount=type=cache,target=/pnpm/store,sharing=shared \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

# Copy application source and environment files
COPY . .
COPY .env.production .env

# Build the application
RUN pnpm run build

# Production stage
FROM node:22-alpine

WORKDIR /app

# Install serve to serve static files
RUN npm install -g serve

# Copy built files from builder stage
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./

# Expose port 5174
EXPOSE 5174

# Start the application
CMD ["serve", "-s", "dist", "-l", "5174"]
