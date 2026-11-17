// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import starlightThemeNord from 'starlight-theme-nord';
import { sidebar } from './sidebar.mjs';
import { defaultLocale, locales } from './locales.mjs';

export default defineConfig({
  integrations: [
    // must come before starlight() — astro-mermaid hooks the markdown pipeline
    // that Starlight otherwise owns, so it needs first refusal on ```mermaid fences.
    mermaid({
      // Disable client-side theme switching — MermaidTheme.astro owns all
      // client-side rendering and handles light/dark switching itself.
      autoTheme: false,
      enableLog: false,
    }),
    starlight({
      title: 'Noetaris Harness',
      description: 'The TypeScript agent framework. agent = llm + harness.',
      plugins: [starlightThemeNord()],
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
