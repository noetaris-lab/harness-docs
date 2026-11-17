import { createAgent, createHarness, field, type SessionStore } from '@noetaris/harness';

/** Searches two sources at the same time, then joins what they found. */
export function createResearchAgent(store: SessionStore) {
  const harness = createHarness()({
    topic: field<string>({ default: () => '' }),
    web: field<string>({ default: () => '' }),
    papers: field<string>({ default: () => '' }),
    summary: field<string>({ default: () => '' }),
  })
    .store({ session: store })
    .loop((l) =>
      l
        .start()
        .fork('search')
        .branch('web', (b) =>
          b
            .start()
            .step('searchWeb', { run: (state) => ({ web: `web pages about ${state.topic}` }), route: () => 'found' })
            .on('found')
            .end(),
        )
        .branch('papers', (b) =>
          b
            .start()
            .step('searchPapers', { run: (state) => ({ papers: `papers about ${state.topic}` }), route: () => 'found' })
            .on('found')
            .end(),
        )
        .join('combine', { run: (state) => ({ summary: `${state.web} + ${state.papers}` }), route: () => 'done' })
        .on('done')
        .end(),
    );
  return createAgent('research', harness, {});
}
