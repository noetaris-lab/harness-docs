FROM node:22-slim
RUN npm install --global pnpm@10
WORKDIR /app

# Install the dependencies first, so this layer is reused when only the code changes.
COPY package.json ./
# No package here needs its install script, so none is run.
RUN pnpm install --ignore-scripts

COPY . .

# The repository the agent works on: a copy of the sample project.
RUN cp -r test/fixtures/project /workspace

CMD ["pnpm", "worker"]
