FROM node:24-alpine AS build
WORKDIR /app/workbench/frontend
COPY workbench/frontend/package*.json ./
RUN npm ci --no-fund --no-audit
COPY src/skills/time/package*.json /app/src/skills/time/
RUN npm ci --prefix /app/src/skills/time --ignore-scripts --no-audit --no-fund
COPY src/modules/growth/package*.json /app/src/modules/growth/
RUN npm ci --prefix /app/src/modules/growth --ignore-scripts --no-audit --no-fund
COPY src /app/src
COPY workbench/backend /app/workbench/backend
COPY workbench/frontend ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app
RUN apk add --no-cache python3 poppler-utils antiword ffmpeg yt-dlp
RUN mkdir data tmp checkpoint && chown node:node data tmp checkpoint
COPY --from=build /app/src src
COPY workbench/backend workbench/backend
COPY --from=build /app/workbench/frontend/dist dist
USER node
EXPOSE 3322
CMD ["node","workbench/backend/server.mjs"]
