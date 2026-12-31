FROM eclipse-temurin:25-jre AS jre
FROM node:24-bookworm-slim
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
ENV PATH=/opt/java/openjdk/bin:$PATH
WORKDIR /engine
RUN apt-get update && apt-get install -y --no-install-recommends libfreetype6 libfontconfig1 && rm -rf /var/lib/apt/lists/*
ADD --checksum=sha256:3717990a84a503284279fa9c379994476a8dfae98e54c4549239fbc2f1e66159 https://github.com/tsunehimatoi/psd2live/releases/download/v4.1.3/PSD2Live-4.1.3-headless.jar /engine/headless.jar
RUN chmod 444 headless.jar
COPY workbench/avatar-worker/package*.json ./
RUN npm ci --no-fund --no-audit
COPY src/version.mjs /src/version.mjs
COPY src/modules/runtimes /src/modules/runtimes
COPY src/modules/avatar/motion /src/modules/avatar/motion
COPY src/modules/world/ground.mjs src/modules/world/spatial.mjs src/modules/world/draw-prop.mjs src/modules/world/route.mjs /src/modules/world/
COPY workbench/avatar-worker/*.mjs ./
ENV TMPDIR=/engine/tmp
USER node
CMD ["node","server.mjs"]
