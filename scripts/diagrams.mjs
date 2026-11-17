// Diagram check: opens built pages in light and dark theme, fails when a
// Mermaid diagram did not render, and saves one screenshot per diagram and
// theme for a visual review.
//
//   pnpm diagrams <page> [<page> …]   e.g. pnpm diagrams concepts/the-loop
//   pnpm diagrams --all               every built page that has a diagram
//
// Needs a fresh `pnpm build`. Screenshots go to .diagrams/ (not in git).
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'site', 'dist');
const outDir = join(root, '.diagrams');
const THEMES = ['light', 'dark'];
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

function pagesWithDiagrams(dir = dist, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) pagesWithDiagrams(path, found);
    else if (name === 'index.html' && readFileSync(path, 'utf8').includes('class="mermaid"')) {
      found.push(relative(dist, dirname(path)).split(sep).join('/'));
    }
  }
  return found.sort();
}

function serve() {
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = normalize(join(dist, urlPath));
    if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function checkPage(browser, base, page, theme) {
  const problems = [];
  const context = await browser.newContext({
    // Tall enough that no diagram is higher than the window: a taller element is cut in its screenshot.
    viewport: { width: 1280, height: 2400 },
    colorScheme: theme,
  });
  await context.addInitScript((t) => {
    try { localStorage.setItem('starlight-theme', t); } catch {}
  }, theme);
  const tab = await context.newPage();
  tab.on('console', (msg) => {
    if (msg.type() === 'error' && /mermaid/i.test(msg.text())) {
      problems.push(`console: ${msg.text().slice(0, 200)}`);
    }
  });
  tab.on('pageerror', (err) => problems.push(`page error: ${String(err).slice(0, 200)}`));

  const response = await tab.goto(`${base}/${page}/`.replace(/\/+$/, '/'), { waitUntil: 'load' });
  if (!response || !response.ok()) {
    await context.close();
    return { count: 0, problems: [`page did not load (${response?.status()})`], shots: [] };
  }
  const actual = await tab.evaluate(() => document.documentElement.getAttribute('data-theme'));
  if (actual !== theme) problems.push(`theme is "${actual}", wanted "${theme}"`);

  const diagrams = tab.locator('pre.mermaid');
  const count = await diagrams.count();
  if (count === 0) problems.push('no diagram on the page');
  try {
    await tab.waitForFunction(
      () => [...document.querySelectorAll('pre.mermaid')].every((el) =>
        ['true', 'error'].includes(el.getAttribute('data-processed') ?? '')),
      undefined,
      { timeout: 30_000 },
    );
  } catch {
    problems.push('timed out waiting for Mermaid to finish');
  }

  // Let fonts and edge drawing settle before the screenshots.
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(400);

  const shots = [];
  const slug = page.replace(/\//g, '__') || 'index';
  for (let i = 0; i < count; i += 1) {
    const el = diagrams.nth(i);
    const info = await el.evaluate((node) => {
      const svg = node.querySelector('svg');
      return {
        state: node.getAttribute('data-processed'),
        hasSvg: Boolean(svg),
        errorGraphic: Boolean(svg && (svg.querySelector('.error-icon') || svg.getAttribute('aria-roledescription') === 'error')),
        width: svg ? svg.getBoundingClientRect().width : 0,
        overflow: node.scrollWidth > node.clientWidth + 1,
        svgHeight: svg ? Math.round(svg.getBoundingClientRect().height) : 0,
        boxHeight: Math.round(node.getBoundingClientRect().height),
        viewBox: svg ? svg.getAttribute('viewBox') : null,
      };
    });
    const label = `diagram ${i + 1}`;
    if (info.state !== 'true') problems.push(`${label}: render state is "${info.state}"`);
    if (!info.hasSvg) problems.push(`${label}: no SVG`);
    if (info.errorGraphic) problems.push(`${label}: Mermaid error graphic`);
    if (info.hasSvg && info.width < 40) problems.push(`${label}: SVG has no size`);
    if (info.overflow) problems.push(`${label}: wider than the page column (scrolls sideways)`);
    if (info.svgHeight > info.boxHeight + 1) {
      problems.push(`${label}: cut off at the bottom (SVG ${info.svgHeight}px in a box of ${info.boxHeight}px)`);
    }
    if (process.env.DIAGRAM_DEBUG) console.log(`       ${label}: svg ${info.svgHeight}px, box ${info.boxHeight}px, viewBox ${info.viewBox}`);
    await el.scrollIntoViewIfNeeded();
    const file = join(outDir, `${slug}--${i + 1}--${theme}.png`);
    await el.screenshot({ path: file });
    shots.push(file);
  }
  await context.close();
  return { count, problems, shots };
}

const args = process.argv.slice(2);
if (!existsSync(dist)) {
  console.error('site/dist is missing: run `pnpm build` first.');
  process.exit(2);
}
const pages = args.includes('--all')
  ? pagesWithDiagrams()
  : args.map((a) => a.replace(/^\/+|\/+$/g, ''));
if (pages.length === 0) {
  console.error('usage: pnpm diagrams <page> [<page> …] | --all');
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch (err) {
  console.error(`Playwright is not available: ${err.message}`);
  process.exit(3);
}
let browser;
try {
  browser = await chromium.launch();
} catch (err) {
  // Exit code 3 tells the caller to fall back to a syntax-only check.
  console.error(`Chromium cannot start: ${String(err.message).split('\n')[0]}`);
  process.exit(3);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
let failed = false;
try {
  for (const page of pages) {
    for (const theme of THEMES) {
      const { count, problems, shots } = await checkPage(browser, base, page, theme);
      const status = problems.length === 0 ? 'ok  ' : 'FAIL';
      console.log(`${status} ${page || '(home)'} [${theme}] ${count} diagram(s)`);
      for (const p of problems) console.log(`       - ${p}`);
      for (const s of shots) console.log(`       ${relative(root, s)}`);
      if (problems.length > 0) failed = true;
    }
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
