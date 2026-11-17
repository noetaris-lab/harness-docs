// Link check, run after `astro build`.
//
// 1. Page sources must not hard-code a root path (`](/…)` or `href="/…"`):
//    the site may later be served under a base path. Use relative links.
// 2. Every internal link in the built HTML must point to a file that exists,
//    and every `#anchor` to an id on the target page.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'site', 'dist');
const pagesDir = join(root, 'site', 'src', 'content', 'docs');

function walk(dir, test, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, test, found);
    else if (test(name)) found.push(path);
  }
  return found;
}

/** Removes fenced code blocks so sample code is not read as page links. */
function withoutCode(text) {
  return text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
}

export function findRootPathLinks(source) {
  const hits = [];
  const text = withoutCode(source);
  for (const match of text.matchAll(/\]\((\/[^)\s]*)\)|href=["'](\/[^"']*)["']/g)) {
    const link = match[1] ?? match[2];
    if (!link.startsWith('//')) hits.push(link);
  }
  return hits;
}

const idCache = new Map();
function idsOf(file) {
  if (!idCache.has(file)) {
    const html = readFileSync(file, 'utf8');
    idCache.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  return idCache.get(file);
}

function targetFile(pathname) {
  const path = join(dist, decodeURIComponent(pathname));
  if (!path.startsWith(dist)) return undefined;
  if (existsSync(path) && statSync(path).isFile()) return path;
  if (existsSync(join(path, 'index.html'))) return join(path, 'index.html');
  if (existsSync(`${path}.html`)) return `${path}.html`;
  return undefined;
}

export function checkBuiltLinks() {
  const problems = [];
  let count = 0;
  for (const file of walk(dist, (name) => name.endsWith('.html'))) {
    const page = relative(dist, file).split(sep).join('/');
    const pageUrl = new URL(`http://site/${page.replace(/index\.html$/, '')}`);
    const html = readFileSync(file, 'utf8');
    for (const match of html.matchAll(/<a\s[^>]*?href="([^"]*)"/g)) {
      const href = match[1].replace(/&amp;/g, '&');
      if (href === '' || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
      count += 1;
      const url = new URL(href, pageUrl);
      const target = targetFile(url.pathname);
      if (!target) {
        problems.push(`${page}: broken link "${href}"`);
      } else if (url.hash.length > 1 && target.endsWith('.html')) {
        const id = decodeURIComponent(url.hash.slice(1));
        if (!idsOf(target).has(id)) problems.push(`${page}: missing anchor "${href}"`);
      }
    }
  }
  return { problems, count };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = [];
  for (const file of walk(pagesDir, (name) => /\.mdx?$/.test(name))) {
    for (const link of findRootPathLinks(readFileSync(file, 'utf8'))) {
      problems.push(`${relative(root, file)}: root path link "${link}" (use a relative link)`);
    }
  }
  const built = checkBuiltLinks();
  problems.push(...built.problems);
  if (problems.length > 0) {
    console.error(`Link check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`link check: ${built.count} internal link(s) ok`);
}
