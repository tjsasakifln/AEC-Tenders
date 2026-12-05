# Local test image: n8n with this community node preinstalled.
#   docker build -t n8n-pncp-aec .
#   docker run -p 5678:5678 n8n-pncp-aec
# NOTE: not built in CI; the final stage deliberately needs no npm/apk (hardened n8n images).
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json README.md LICENSE.md ./
RUN npm ci --ignore-scripts
COPY tsconfig.json gulpfile.js ./
COPY nodes ./nodes
# The package has no runtime dependencies; n8n-workflow is provided by n8n (peer).
RUN npm run build \
 && npm pack --ignore-scripts --silent \
 && mkdir /out && tar -xzf n8n-nodes-pncp-aec-*.tgz -C /out

FROM n8nio/n8n:3.4.4
# Community nodes are loaded from ~/.n8n/nodes/node_modules/<package>
COPY --from=build --chown=node:node /out/package /home/node/.n8n/nodes/node_modules/n8n-nodes-pncp-aec
USER node
