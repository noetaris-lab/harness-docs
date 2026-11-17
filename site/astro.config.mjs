// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import starlightThemeNord from 'starlight-theme-nord';
import { createStarlightTypeDocPlugin } from 'starlight-typedoc';
import { sidebar } from './sidebar.mjs';
import { apiPackages, declarationsOf } from './api-packages.mjs';

// One TypeDoc run for each package. The pages are written to src/content/docs/api/<package>/
// on every build, from the type declarations of the installed packages.
const apiGroups = [];
const apiPlugins = apiPackages.map(({ name, dir }) => {
  const [typeDoc, sidebarGroup] = createStarlightTypeDocPlugin();
  apiGroups.push(sidebarGroup);
  return typeDoc({
    entryPoints: [declarationsOf(name)],
    tsconfig: './tsconfig.api.json',
    output: `api/${dir}`,
    sidebar: { label: name, collapsed: true },
    typeDoc: { name, readme: 'none', disableSources: true },
  });
});

// The generated pages go into the Reference group, right after the "API" page.
const reference = sidebar.find((item) => item.label === 'Reference');
if (reference) {
  const at = reference.items.findIndex((item) => item.slug === 'reference/api');
  reference.items.splice(at + 1, 0, { label: 'API by package', collapsed: true, items: apiGroups });
}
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
      plugins: [starlightThemeNord(), ...apiPlugins],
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
      // Explicit nav from the page tree; lists only the pages that exist.
      sidebar,
    }),
  ],
});
