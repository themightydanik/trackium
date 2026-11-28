# syntax=docker/dockerfile:1
FROM node:22-alpine AS regional_maps
ARG TRACKIUM_MAPS_BUILD=off
COPY services/gateway/fetch-maps-build.mjs /tmp/fetch-maps-build.mjs
COPY deployment/maps/ /tmp/map-input/
RUN mkdir -m 0555 /verified-maps \
    && case "$TRACKIUM_MAPS_BUILD" in \
      off) ;; \
      on) node /tmp/fetch-maps-build.mjs /tmp/map-input /tmp/maps.tar.gz \
        && tar -xzf /tmp/maps.tar.gz -C /verified-maps \
        && find /verified-maps -type d -exec chmod 0555 {} + ;; \
      *) echo "TRACKIUM_MAPS_BUILD must be off or on" >&2; exit 1 ;; \
    esac

FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node services/gateway/package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node services/gateway/src ./src
COPY --chown=node:node services/gateway/migrations ./migrations
COPY --chown=node:node index.html mds.js icon.png /opt/trackium-ui/
COPY --chown=node:node assets/v2 /opt/trackium-ui/assets/v2/
COPY --from=regional_maps --chown=0:0 /verified-maps/ /opt/trackium-maps/
ENV WEB_ROOT=/opt/trackium-ui
USER node
# Raw TCP is never advertised as a public deployment port.
EXPOSE 8080
CMD ["node", "src/server.js"]
