# ─── Build stage ──────────────────────────────────────────────────────────────
FROM node:18-alpine AS base

# Set working directory
WORKDIR /app

# Copy package files first (layer-cache trick: only re-installs when deps change)
COPY package*.json ./

# Install production dependencies only
RUN npm install --omit=dev

# Copy application source
COPY app.js ./

# ─── Runtime ──────────────────────────────────────────────────────────────────
# Expose the application port
EXPOSE 3000

# Health check for Docker (Kubernetes uses its own probes)
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# Run as non-root user for security
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser

# Start the server
CMD ["node", "app.js"]
