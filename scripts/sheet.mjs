// Builds contact sheets from the screenshots in .diagrams/ so a reviewer can
// look at many diagrams (light next to dark) in a few images.
//   node scripts/sheet.mjs [perSheet]
import { readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.diagrams');
const perSheet = Number(process.argv[2] ?? 4);
const light = readdirSync(dir).filter((f) => f.endsWith('--light.png')).sort((a, b) =>
  a.localeCompare(b, undefined, { numeric: true }));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 800 } });
for (let i = 0, n = 1; i < light.length; i += perSheet, n += 1) {
  const rows = light.slice(i, i + perSheet).map((f) => {
    const dark = f.replace('--light.png', '--dark.png');
    return `<h3>${f.replace('--light.png', '')}</h3><div class="row">
      <img src="${pathToFileURL(join(dir, f))}"><img src="${pathToFileURL(join(dir, dark))}"></div>`;
  });
  const html = join(dir, `sheet-${n}.html`);
  writeFileSync(html, `<style>body{font:14px sans-serif;margin:8px;background:#888}
    h3{margin:6px 0 2px;color:#fff}.row{display:flex;gap:8px;align-items:flex-start}
    img{max-width:890px}</style>${rows.join('')}`);
  await page.goto(pathToFileURL(html).href);
  await page.screenshot({ path: join(dir, `sheet-${n}.png`), fullPage: true });
  console.log(join(dir, `sheet-${n}.png`));
}
await browser.close();
