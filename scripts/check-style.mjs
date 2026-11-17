// Style check for pages (plan §5): no paragraph longer than 4 sentences.
// Prints the paragraphs that break the rule and exits 1 when there are any.
//   node scripts/check-style.mjs [folder under site/src/content/docs]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'site', 'src', 'content', 'docs');
const MAX_SENTENCES = 4;

function walk(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, found);
    else if (/\.mdx?$/.test(name)) found.push(path);
  }
  return found;
}

/** Counts sentence ends, ignoring code spans and common abbreviations. */
export function countSentences(paragraph) {
  const text = paragraph
    .replace(/`[^`]*`/g, 'code')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\b(e\.g|i\.e|etc|vs)\./g, '$1');
  return (text.match(/[.!?](?=\s|$|\*|")/g) ?? []).length;
}

export function longParagraphs(source) {
  const body = source.replace(/^---[\s\S]*?---/, '').replace(/^(```|~~~)[\s\S]*?^\1.*$/gm, '');
  const problems = [];
  for (const block of body.split(/\n\s*\n/)) {
    const text = block.trim();
    // Only prose: skip headings, lists, tables, components, imports, asides and images.
    if (text === '' || /^(#|[-*] |\d+\. |\||<|import |:::|!\[)/.test(text)) continue;
    const sentences = countSentences(text.replace(/\n/g, ' '));
    if (sentences > MAX_SENTENCES) problems.push({ sentences, text: text.replace(/\s+/g, ' ').slice(0, 110) });
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(docs, process.argv[2] ?? '');
  let count = 0;
  for (const file of walk(dir).sort()) {
    // The API pages are generated from the packages' own comments. They are not ours to restyle.
    if (relative(docs, file).startsWith(`api${sep}`)) continue;
    if (relative(docs, file).startsWith('dev/')) continue;
    for (const problem of longParagraphs(readFileSync(file, 'utf8'))) {
      count += 1;
      console.log(`${relative(docs, file)}: ${problem.sentences} sentences: ${problem.text}…`);
    }
  }
  if (count > 0) {
    console.error(`${count} paragraph(s) longer than ${MAX_SENTENCES} sentences`);
    process.exit(1);
  }
  console.log('style check: no paragraph longer than 4 sentences');
}
