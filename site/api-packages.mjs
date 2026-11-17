// The packages of the generated API reference, in the order of the reference page.
// `dir` is the folder under src/content/docs/api/ that TypeDoc writes to.
export const apiPackages = [
  { name: '@noetaris/harness', dir: 'harness', about: 'The engine: harness, loop, agent, runs, observers, errors.' },
  { name: '@noetaris/harness-types', dir: 'harness-types', about: 'The model contract: LLM, messages, tools, events, runTool.' },
  { name: '@noetaris/harness-anthropic', dir: 'harness-anthropic', about: 'The Claude adapter and its mock.' },
  { name: '@noetaris/harness-openai', dir: 'harness-openai', about: 'The OpenAI adapter and its mock.' },
  { name: '@noetaris/harness-openai-models', dir: 'harness-openai-models', about: 'Facts about OpenAI models.' },
  { name: '@noetaris/harness-google', dir: 'harness-google', about: 'The Gemini adapter and its mock.' },
  { name: '@noetaris/harness-ollama', dir: 'harness-ollama', about: 'The Ollama adapter and its mock.' },
  { name: '@noetaris/harness-mcp', dir: 'harness-mcp', about: 'Tools from MCP servers.' },
  { name: '@noetaris/harness-store', dir: 'harness-store', about: 'The in-memory and local file session stores.' },
  { name: '@noetaris/harness-store-postgres', dir: 'harness-store-postgres', about: 'The PostgreSQL session store.' },
  { name: '@noetaris/harness-store-redis', dir: 'harness-store-redis', about: 'The Redis session store.' },
  { name: '@noetaris/harness-otel', dir: 'harness-otel', about: 'The OpenTelemetry bridge.' },
  { name: '@noetaris/harness-otel-genai', dir: 'harness-otel-genai', about: 'The GenAI conventions extension of the bridge.' },
  { name: '@noetaris/harness-recorder', dir: 'harness-recorder', about: 'The recorder, trace stores and playback.' },
  { name: '@noetaris/harness-testing', dir: 'harness-testing', about: 'runStep, runRoute and MockObserver.' },
  { name: '@noetaris/harness-cli', dir: 'harness-cli', about: 'defineConfig for the harness command.' },
];

/** The type declarations of a package, as installed for the examples. */
export const declarationsOf = (name) => `../examples/node_modules/${name}/dist/index.d.ts`;
