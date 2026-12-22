// Sidebar navigation: the page tree of the docs, in reading order.
//
// The tree lists every planned page. A page shows up in the sidebar as soon
// as its file exists under src/content/docs/, so the site builds while pages
// are still being written. Pages under dev/ are test pages and are never
// listed.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const docsDir = join(dirname(fileURLToPath(import.meta.url)), 'src', 'content', 'docs');

const group = (label, items, collapsed = false) => ({ label, items, collapsed });

/** The full page tree. Leaves are slugs; the page title is the link label. */
export const tree = [
  group('Introduction', [
    'index',
    'introduction/ecosystem',
    'introduction/comparison',
  ]),
  group('Getting started', [
    'getting-started/installation',
    'getting-started/first-agent',
    'getting-started/next-steps',
  ]),
  group('Tutorial: build a coding agent', [
    'tutorial',
    group('Part I — Coding agent on the CLI', [
      'tutorial/ch-01', 'tutorial/ch-02', 'tutorial/ch-03', 'tutorial/ch-04',
      'tutorial/ch-05', 'tutorial/ch-06', 'tutorial/ch-07',
    ]),
    group('Part II — Multiple agents', ['tutorial/ch-08', 'tutorial/ch-09']),
    group('Part III — Making it reliable', [
      'tutorial/ch-10', 'tutorial/ch-11', 'tutorial/ch-12', 'tutorial/ch-13', 'tutorial/ch-14',
    ]),
    group('Part IV — Headless in production', ['tutorial/ch-15', 'tutorial/ch-16']),
  ]),
  group('Concepts', [
    'concepts/architecture',
    'concepts/the-loop',
    'concepts/state',
    'concepts/providers-and-ctx',
    'concepts/llm-contract',
    'concepts/prompt-caching',
    'concepts/cancellation',
    'concepts/error-handling',
    'concepts/sessions-and-runs',
    'concepts/turns-and-request-id',
    'concepts/interrupts-and-replay',
    'concepts/sub-agents',
    'concepts/fork-join',
    'concepts/observers-events-lifecycle',
    'concepts/concurrency',
    'concepts/checkpoints',
    'concepts/recording-and-playback',
  ]),
  group('Guides', [
    group('LLM providers', [
      'guides/providers/anthropic',
      'guides/providers/openai',
      'guides/providers/gemini',
      'guides/providers/ollama',
      'guides/providers/switching-and-fallback',
      'guides/providers/image-input',
      'guides/providers/system-prompts',
      'guides/providers/prompt-caching',
      'guides/providers/cancel-and-timeout',
      'guides/providers/openai-model-facts',
      'guides/providers/custom-adapter',
    ], true),
    group('Tools & MCP', [
      'guides/tools/tool-loop',
      'guides/tools/progress-events',
      'guides/tools/mcp-servers',
    ], true),
    group('Persistence', [
      'guides/persistence/choosing-a-store',
      'guides/persistence/in-memory-and-local-file',
      'guides/persistence/postgres',
      'guides/persistence/redis',
      'guides/persistence/custom-store',
    ], true),
    group('Production', [
      'guides/production/serving-over-http',
      'guides/production/retry-and-recovery',
      'guides/production/idempotent-requests',
      'guides/production/running-in-a-cluster',
      'guides/production/recover-after-a-crash',
    ], true),
    group('Observability', [
      'guides/observability/opentelemetry-setup',
      'guides/observability/genai-conventions',
      'guides/observability/cache-hits-and-cost',
      'guides/observability/traces-across-pauses',
      'guides/observability/custom-observer',
    ], true),
    group('Debugging', [
      'guides/debugging/debug-sessions',
      'guides/debugging/record-and-playback',
      'guides/debugging/harness-cli',
    ], true),
    group('Testing', [
      'guides/testing/unit-test-steps-and-routes',
      'guides/testing/mock-providers-and-observers',
      'guides/testing/end-to-end-tests',
    ], true),
  ]),
  group('Reference', [
    'reference/api',
    'reference/cli',
    'reference/harness-and-loop-builder',
    'reference/run-resources-and-ctx',
    'reference/errors',
    'reference/signals-and-framework-state',
    'reference/events',
    'reference/provider-capabilities',
    'reference/store-capabilities',
    'reference/store-schemas',
    'reference/telemetry',
    'reference/environment-variables',
    'reference/limitations',
    'reference/compatibility',
  ]),
  group('Recipes', ['recipes/customer-support-agent']),
];

function pageExists(slug) {
  return ['.mdx', '.md', '/index.mdx', '/index.md'].some((ext) =>
    existsSync(join(docsDir, slug + ext)),
  );
}

/** Keeps the pages that exist, and the groups that still have a page. */
export function prune(items, exists = pageExists) {
  const out = [];
  for (const item of items) {
    if (typeof item === 'string') {
      // The home page has the empty slug in Starlight.
      if (exists(item)) out.push({ slug: item === 'index' ? '' : item });
    } else {
      const children = prune(item.items, exists);
      if (children.length > 0) {
        out.push({ label: item.label, items: children, collapsed: item.collapsed });
      }
    }
  }
  return out;
}

export const sidebar = prune(tree);
