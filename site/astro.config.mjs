// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import { sidebar } from './sidebar.mjs';
import { defaultLocale, locales } from './locales.mjs';

export default defineConfig({
  integrations: [
    // must come before starlight() — astro-mermaid hooks the markdown pipeline
    // that Starlight otherwise owns, so it needs first refusal on ```mermaid fences.
    mermaid({
      // Disable autoTheme — MermaidTheme.astro handles per-theme rendering
      // with separate palettes for light and dark.
      autoTheme: false,
      enableLog: false,
    }),
    starlight({
      title: 'Noetaris Harness',
      description: 'The TypeScript agent framework. agent = llm + harness.',
      defaultLocale,
      locales,
      // Wider layout + Mermaid zoom lightbox styles.
      customCss: ['./src/styles/harness-docs.css'],
      // Prev/Next pager that captions each link with its section label.
      components: {
        Head: './src/components/Head.astro',
        Pagination: './src/components/Pagination.astro',
      },
      // Click-to-zoom for Mermaid diagrams (self-contained, offline).
      head: [
        {
          tag: 'script',
          attrs: { src: '/mermaid-zoom.js', defer: true },
        },
      ],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/noetaris-lab',
        },
      ],
      // Explicit nav from the outline; falls back to autogeneration
      // (Starlight's default) while `sidebar` is still undefined.
      ...(sidebar ? { sidebar } : {}),
    }),
  ],
});
