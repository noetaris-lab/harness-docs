# Contributing to the docs

How to change this site: where code and output on a page come from, the writing rules, and the
checks to run before a commit.

## How a page gets its code

A page contains no hand-written code and no hand-written output. Everything a reader can copy was
type-checked and run by a test.

| On the page | Comes from |
|---|---|
| `<Snippet file="…" region="…" />` | A real file under `examples/` or `tutorial/`. A region is the part between `// #region name` and `// #endregion name`. |
| `<Diff from="…" to="…" hunks={[…]} />` | The difference between two real files, usually the same file in two tutorial chapters. |
| `<Output file="…" />` | A `*.out.txt` file that a test wrote. |

So a change always starts with the sample: change the code, then its test, then the page.

- Samples for concept, guide and reference pages are in `examples/<section>/<page>/`.
- The tutorial is in `tutorial/ch-NN/`. Each folder is the whole program as it stands at the end
  of that chapter.
- The API reference under `site/src/content/docs/api/` is generated from the installed packages
  during the build. It is not in git. Do not edit it.

The packages are installed from npm, not linked from the workspace. A sample can only use what is
published.

## Writing rules

- **One page, one purpose.** Tutorial: steps the reader does, with the result shown. Guide: one
  problem, the shortest path. Concept: why it works this way. Reference: complete and dry.
- **Easy to read comes first.** Simple, common words. Short sentences, one idea each, active
  voice. A reader whose first language is not English should not need a dictionary.
- **A paragraph has 4 sentences at most.** Longer: split it, or turn it into a list or a table.
  `pnpm style` checks this.
- **Explain a term** the first time a page uses it, or link to the page that does. No marketing
  words. Say limits plainly.
- **Each page starts** with one or two sentences: what it covers and who needs it.
- **Cross-link.** Tutorial to concept for "why", guide to reference for "all options".
- **Links are relative.** Never a hard-coded root path: the site may get a `base` path.
- **State the rule as it is now.** A page does not tell the history of a fix.

### Samples

- **Provider-agnostic.** Steps depend on the `LLM` type only. The model arrives through a
  `runtime()` slot, and `pickModel()` picks it from the environment. Tests use the mock adapters:
  no network, no keys.
- **Comments explain the code, never the plan.** No "chapter 3" or "phase 2" in a comment. Test
  titles describe behaviour.

### Diagrams

Mermaid for flows, sequences and state. Tables for comparisons.

- A diagram shows the real mechanism. It never decorates.
- Small: about 10 nodes at most. Split a bigger one in two.
- Short labels. Names in the diagram match the names in the text and the code.
- One sentence before the diagram says what to look at.
- Use a diagram type that `dev/mermaid-preview.mdx` shows rendering well with the site theme.

### Tutorial chapters

- A chapter goes: goal, what you build, steps, run it (real output), what happened, what's next.
- A chapter changes as little of the previous chapter's code as possible.
- **A change in one chapter goes into every later chapter too.** Otherwise the next chapter's
  diff shows it as a change of that chapter.
- **Check every `<Diff>` after a change of tutorial code.** `hunks={[1, 3]}` picks changed blocks
  by number. Adding or removing a block shifts the numbers. A number that no longer exists fails
  the build. A number that now points at another block fails nothing, and the page then shows the
  wrong change. Compare what each `<Diff>` rendered before and after: `loadDiff` in
  `site/src/lib/snippet.ts` takes a root folder, so it can run on an export of the last commit
  (`git archive HEAD tutorial`) and on the working tree.
- Read every `*.out.txt` that a test rewrote, and the page text around its `<Output>`.
- **The reader has tests from chapter 11 on.** When a later chapter changes what one of those
  tests checks, the page shows the change of the test too.
- **Say what a real run shows.** The outputs come from a scripted model. Where a real model, or a
  second run of the same command, gives the reader something else, the page says what differs.

### Conversations in samples

A tool call must always get a `tool` message. No sample ends a turn, or handles an error, with a
call left open: the next model call on that conversation would be rejected by the provider. A
test sends one more message after such an ending and checks the conversation.

## Checks

One command at the root of this repository:

```
 pnpm verify
 ├── typecheck   tsc --noEmit over examples/ and every tutorial chapter
 ├── test        vitest run (mock providers, no network, no keys)
 ├── style       no paragraph longer than 4 sentences
 └── build       astro build, then the link check
```

The build fails for a missing snippet file or region, a `<Diff>` hunk that does not exist, and a
broken internal link.

Before a commit, also read the page once more:

- Every identifier, option, default, error message and event field on the page was found in the
  package source.
- Every code block is a snippet, and every output block is a file that a test wrote.
- No sentence needs a second read.
- The page fits its purpose (tutorial, guide, concept or reference).

### Diagram check

For a page with a new or changed diagram, after `pnpm build`:

```
pnpm diagrams concepts/the-loop     # one page, or several
pnpm diagrams --all                 # every built page that has a diagram
```

It opens the page in the light and the dark theme, fails when a diagram did not render, and saves
one screenshot for each diagram and theme to `.diagrams/` (not in git). Look at each screenshot:
nothing overlaps or is cut off, every label is readable at page width, the direction of the flow
is clear, and the diagram shows what the text says.

## After a package release

1. Check that the version is on npm: `npm view @noetaris/<name> versions`.
2. Bump it in `examples/package.json` and in every `tutorial/ch-NN/package.json` that has the
   package. `pnpm install`.
3. `pnpm typecheck && pnpm test`. What fails is the list of changes that reach the samples.
4. Fix the samples and their tests, then the pages.
5. Update `reference/limitations.mdx`: remove a limit that is gone, and add one that is new.
6. `pnpm verify`.
7. Some tests are skipped in `pnpm verify`, because they need a service. After a store release,
   run them by hand: the PostgreSQL and Redis samples with `PG_URL` / `REDIS_URL` set, and
   the cluster test of the last tutorial chapter with `CLUSTER=1` (see the comment in
   `tutorial/ch-16/test/cluster.test.ts`). Their `*.out.txt` files change only then.

## Commits

- Conventional commit subject. The body is a list of bullets that say what changed and why.
- One commit does one thing: a dependency bump, a sample, a tutorial change with its pages, or
  page text.
