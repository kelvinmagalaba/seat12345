FROM node:24-alpine AS compiler
WORKDIR /app
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web .
ARG VITE_LOCAL_AUTH=false
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_SUPPORT_EMAIL
RUN npm run build
FROM nginx:1.28-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=compiler /app/dist /usr/share/nginx/html
